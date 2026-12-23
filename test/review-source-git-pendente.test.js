// Aquisição Git presa com o motor vivo (23/12/2026, motor 3.2.2): a lease ficou horas com
// `gitProcessPending`, sem marcador, sem processo Git no sistema e com a reserva do mesmo dono no
// livro global. O dono era o próprio motor, então a recuperação de órfãos (dono encerrado) nunca
// soltava, e toda aquisição do repositório era adiada até reiniciar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import io from '../lib/io.js';
import { SourceStore } from '../lib/review-source/store.js';
import { GitSource } from '../lib/review-source/git.js';
import { recoveryProcesses } from '../lib/review-source/recovery-owner.js';
import { orphanMemo } from '../lib/review-source/recovery-orphans.js';
import { processProbe } from '../lib/technical-review/material-process.js';
import { gitProprio } from '../lib/review-source/git-proprio.js';

const OUTRO_PID = 4242, INICIO_DO_OUTRO = Date.now() - 3600e3;

async function fixture(t, limits = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'farol-git-pendente-'));
  const original = { run: io.run, list: recoveryProcesses.list, read: processProbe.read };
  orphanMemo.clear();
  // SO simulado: o outro processo (uma consulta às fontes em curso) está vivo, e não há Git no sistema.
  recoveryProcesses.list = async () => [];
  processProbe.read = async pid => (pid === OUTRO_PID
    ? { status: 'found', birth: new Date(INICIO_DO_OUTRO - 25).toISOString() } : { status: 'absent' });
  t.after(async () => {
    io.run = original.run; recoveryProcesses.list = original.list; processProbe.read = original.read;
    await fs.rm(root, { recursive: true, force: true });
  });
  const materialRoot = path.join(root, 'materials'); await fs.mkdir(materialRoot);
  const options = { root: path.join(root, 'cache'), materialRoot,
    limits: { globalMaxBytes: 500000, maxBytes: 400000, reserveBytes: 1, globalReserveBytes: 1,
      acquisitionReserveBytes: 10000, monitorIntervalMs: 60000, lockWaitMs: 2000, ...limits } };
  const scope = { host: 'github.com', account: 'fixture', repo: 'org/repo', repositoryId: 1 };
  const store = await new SourceStore(scope, options).initialize(), lease = await store.acquire({});
  const git = new GitSource({ ghEnv: () => ({}) }, store, lease, {}, {});
  const trava = path.join(store.base, 'storage-budget.lock');
  // A trava global nas mãos de outro processo vivo, como a consulta às fontes de uma sessão.
  const ocupar = () => fs.writeFile(trava, JSON.stringify({ schema: 1, instance: 'outra', pid: OUTRO_PID,
    startedAt: INICIO_DO_OUTRO, at: Date.now(), nonce: 'consulta' }));
  const soltar = () => fs.rm(trava, { force: true });
  const fetch = () => store.withBudget('git-acquisition', 10000, undefined, signal => git.run(['fetch'], { signal }));
  const reservas = async () => Object.keys((await store.budget.state()).reservations).length;
  return { store, lease, git, ocupar, soltar, fetch, reservas };
}

test('trava da quota ocupada por outro processo ao fim do fetch: a marca do Git sai e a reserva fecha', async t => {
  const f = await fixture(t);
  io.run = async () => { await f.ocupar(); setTimeout(f.soltar, 150); return { ok: true, code: 0, stdout: '', stderr: '' }; };
  await f.fetch();
  assert.equal((await f.store.lease(f.lease)).gitProcessPending, false);
  assert.equal(await f.reservas(), 0);
});

// A trava que não solta dentro do prazo deixa o estado medido em produção: é ele que a autocura trata.
async function prender(f) {
  io.run = async () => { await f.ocupar(); return { ok: true, code: 0, stdout: '', stderr: '' }; };
  await assert.rejects(f.fetch(), /Quota global ocupada/);
  await f.soltar();
  const lease = await f.store.lease(f.lease);
  assert.equal(lease.gitProcessPending, true);
  assert.equal(lease.terminationUnconfirmed, undefined);
  assert.equal(await f.reservas(), 1);
}

test('lease desta instância com o Git já encerrado é solta na aquisição seguinte, sem reiniciar', async t => {
  const f = await fixture(t, { lockWaitMs: 30 });
  await prender(f);
  const seguinte = await f.store.budget.reserve('git-acquisition', 1);
  const lease = await f.store.lease(f.lease);
  assert.equal(lease.gitProcessPending, false);
  assert.equal(lease.recovered.proof, 'own-git-ended');
  assert.equal(lease.state, 'active', 'a lease segue ativa: só a pendência sai');
  assert.deepEqual(Object.keys((await f.store.budget.state()).reservations), [seguinte], 'a reserva que sobrou saiu do livro');
  assert.equal(gitProprio.estado(f.lease), 'sem-registro', 'a lease solta sai do registro em memória');
  await f.store.release(f.lease);
});

test('Git encerrado com código de saída dispensa a lista do SO; a reserva que sobrou espera a lista', async t => {
  const f = await fixture(t, { lockWaitMs: 30 });
  await prender(f);
  // o fetch de outro repositório em curso não segura a lease cujo Git este processo viu terminar
  recoveryProcesses.list = async () => [{ name: 'git', born: Date.now() }];
  await f.store.budget.reserve('git-acquisition', 1);
  assert.equal((await f.store.lease(f.lease)).gitProcessPending, false);
  assert.equal(await f.reservas(), 2, 'reserva sem prova de que nenhum Git grava continua contada');
});

test('Git desta instância ainda em curso: a pendência fica e a aquisição segue adiada', async t => {
  const f = await fixture(t);
  let durante;
  io.run = async () => {
    durante = await f.store.budget.reserve('git-acquisition', 1).then(() => 'admitida', error => error.message);
    assert.equal((await f.store.lease(f.lease)).gitProcessPending, true);
    return { ok: true, code: 0, stdout: '', stderr: '' };
  };
  await f.fetch();
  assert.match(durante, /não confirmado/);
  assert.equal((await f.store.lease(f.lease)).gitProcessPending, false);
});

test('término incerto sem marcador gravado: só solta quando não há Git posterior vivo', async t => {
  const f = await fixture(t);
  io.run = async () => ({ ok: false, code: 'ABORT_ERR', stdout: '', stderr: '' });
  f.store.markUnconfirmed = async () => { throw new Error('fixture: marcador não gravado'); };
  await assert.rejects(f.fetch(), /não confirmado/);
  recoveryProcesses.list = async () => [{ name: 'git-remote-https', born: Date.now() }];
  await assert.rejects(f.store.budget.reserve('git-acquisition', 1), /não confirmado/);
  assert.equal((await f.store.lease(f.lease)).gitProcessPending, true);
  recoveryProcesses.list = async () => null;
  await assert.rejects(f.store.budget.reserve('git-acquisition', 1), /não confirmado/, 'sem a lista do SO não há prova');
  recoveryProcesses.list = async () => [];
  await f.store.budget.reserve('git-acquisition', 1);
  assert.equal((await f.store.lease(f.lease)).recovered.proof, 'own-interruption-without-git');
});

test('lease com Git pendente de outra instância viva nunca é solta', async t => {
  const f = await fixture(t, { lockWaitMs: 30 });
  await prender(f);
  const file = path.join(f.store.root, 'leases', f.lease + '.json');
  await fs.writeFile(file, JSON.stringify({ ...await f.store.lease(f.lease), instance: 'outra', pid: OUTRO_PID, startedAt: INICIO_DO_OUTRO }));
  await assert.rejects(f.store.budget.reserve('git-acquisition', 1), /não confirmado/);
  assert.equal((await f.store.lease(f.lease)).gitProcessPending, true);
});

// `io.run` não lança por contrato, mas o `execFile` recusa opção inválida antes de criar o filho.
// Sem a baixa, a lease ficaria "em curso" neste processo para sempre e a autocura nunca a soltaria.
test('Git que nem chegou a ser lançado não fica em curso: a lease sai pela lista do SO', async t => {
  const f = await fixture(t);
  io.run = async () => { throw new Error('fixture: spawn recusado'); };
  await assert.rejects(f.fetch(), /spawn recusado/);
  assert.equal(gitProprio.estado(f.lease), 'incerto');
  assert.equal((await f.store.lease(f.lease)).gitProcessPending, true);
  await f.store.budget.reserve('git-acquisition', 1);
  assert.equal((await f.store.lease(f.lease)).recovered.proof, 'own-interruption-without-git');
});

test('marca que não pôde ser ligada não deixa entrada no registro em memória', async t => {
  const f = await fixture(t);
  f.store.protectedGit = async () => { throw new Error('fixture: marca recusada'); };
  await assert.rejects(f.git.run(['fetch']), /marca recusada/);
  assert.equal(gitProprio.estado(f.lease), 'sem-registro');
});
