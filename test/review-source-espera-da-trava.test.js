// A writer.lock do escopo é disputada entre processos (o motor e a consulta às fontes de cada sessão).
// Até a 3.2.4 a recusa era imediata; agora a transação espera até `writerLockWaitMs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';
import { SourceStore } from '../lib/review-source/store.js';
import { DEFAULTS } from '../lib/review-source/contract.js';
import { lockMemo } from '../lib/review-source/lock-file.js';
import { recoveryBoot } from '../lib/review-source/recovery-boot.js';
import { processProbe } from '../lib/technical-review/material-process.js';

const scope = { host: 'github.com', repo: 'org/repo', account: 'one', repositoryId: 1 };
const OCUPADO = /Cache ocupado ou com escritor interrompido; preparação adiada com segurança\./;
const original = { boot: recoveryBoot.read, probe: processProbe.read };
async function fixture(t, limits = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'farol-espera-da-trava-'));
  lockMemo.clear();
  t.after(async () => {
    lockMemo.clear();
    recoveryBoot.read = original.boot; processProbe.read = original.probe;
    await fs.rm(root, { recursive: true, force: true });
  });
  const store = await new SourceStore(scope, { root, limits: { reserveBytes: 1, ...limits } }).initialize();
  return { root, store, trava: path.join(store.root, 'writer.lock') };
}
// Outro processo de verdade segurando a trava: adquire, avisa pelo stdout e solta depois de `ms`.
async function outroProcesso(t, trava, ms) {
  const lib = pathToFileURL(path.resolve('lib/review-source/lock-file.js')).href;
  const codigo = `import { acquireLock, releaseLock } from ${JSON.stringify(lib)};
    const lock = await acquireLock(${JSON.stringify(trava)});
    if (!lock) process.exit(3);
    process.stdout.write('pronto\\n');
    setTimeout(async () => { await releaseLock(lock); process.exit(0); }, ${ms});`;
  const filho = spawn(process.execPath, ['--input-type=module', '-e', codigo], { stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(() => { filho.kill('SIGKILL'); });
  const [saida] = await once(filho.stdout, 'data');
  assert.match(String(saida), /pronto/);
  return filho;
}
// Dono vivo de outra instância, sem processo real: a prova do SO responde "vivo" para sempre.
async function donoVivo(trava) {
  const startedAt = Date.now() - 60000;
  recoveryBoot.read = async () => 1;
  processProbe.read = async () => ({ status: 'found', birth: new Date(startedAt).toISOString() });
  const raw = JSON.stringify({ schema: 1, instance: 'outra', pid: 4242, startedAt, at: Date.now(), nonce: 'fixture' });
  await fs.writeFile(trava, raw);
  return raw;
}

test('o limite da espera da writer.lock é campo próprio dos limites', () => {
  assert.ok(Number.isSafeInteger(DEFAULTS.writerLockWaitMs) && DEFAULTS.writerLockWaitMs > DEFAULTS.lockWaitMs);
});

test('transação curta espera a writer.lock de outro processo e conclui quando ele solta', async t => {
  const { store, trava } = await fixture(t);
  const filho = await outroProcesso(t, trava, 500);
  const inicio = Date.now();
  const lease = await store.acquire({ H: 'fixture' });
  assert.ok(Date.now() - inicio >= 300, 'esperou o dono soltar');
  assert.equal((await store.lease(lease)).state, 'active');
  await store.put('fonte', { code: 'ok' }, lease);
  assert.deepEqual(await store.get('fonte', lease), { code: 'ok' });
  await store.release(lease);
  const [codigo] = filho.exitCode === null ? await once(filho, 'exit') : [filho.exitCode];
  assert.equal(codigo, 0, 'o dono vivo soltou a própria trava: ninguém a tomou');
  await assert.rejects(fs.access(trava), { code: 'ENOENT' });
});

test('além do limite a transação falha com a mensagem de sempre, sem tomar a trava do dono vivo', async t => {
  const { store, trava } = await fixture(t, { writerLockWaitMs: 300 });
  const raw = await donoVivo(trava);
  const inicio = Date.now();
  await assert.rejects(store.acquire({}), OCUPADO);
  const levou = Date.now() - inicio;
  assert.ok(levou >= 100 && levou < 5000, `esperou perto do limite (${levou} ms)`);
  assert.equal(await fs.readFile(trava, 'utf8'), raw);
  assert.deepEqual(await fs.readdir(path.join(store.root, 'leases')), []);
});

test('cancelamento interrompe a espera da writer.lock', async t => {
  const { store, trava } = await fixture(t, { writerLockWaitMs: 60000 });
  const raw = await donoVivo(trava);
  const controller = new AbortController(), inicio = Date.now();
  setTimeout(() => controller.abort(), 150);
  await assert.rejects(store.acquire({}, controller.signal), /Preparação de fontes cancelada\./);
  assert.ok(Date.now() - inicio < 5000, 'não esperou o limite inteiro');
  assert.equal(await fs.readFile(trava, 'utf8'), raw);
});

test('trava de dono encerrado continua retomada na hora, sem esperar o limite', async t => {
  const { store, trava } = await fixture(t, { writerLockWaitMs: 60000 });
  recoveryBoot.read = async () => 1;
  processProbe.read = async () => ({ status: 'absent' });
  await fs.writeFile(trava, JSON.stringify({ schema: 1, instance: 'outra', pid: 999999, startedAt: 1, at: Date.now() }));
  const inicio = Date.now();
  await store.acquire({});
  assert.ok(Date.now() - inicio < 5000);
  assert.equal(JSON.parse(await fs.readFile(`${trava}-recovered.json`, 'utf8')).proof, 'owner-ended');
});

test('a fila do próprio processo não vira espera de trava: transações simultâneas concluem em ordem', async t => {
  const { store } = await fixture(t, { writerLockWaitMs: 1 });
  const leases = await Promise.all([store.acquire({}), store.acquire({}), store.acquire({})]);
  assert.equal(new Set(leases).size, 3);
});

test('a soma das esperas de um store com total não passa do total: gasto, a transação seguinte não espera', async t => {
  const { root } = await fixture(t);
  const store = await new SourceStore(scope, { root, limits: { reserveBytes: 1, writerLockWaitMs: 400 }, esperaTotalMs: 500 }).initialize();
  await donoVivo(path.join(store.root, 'writer.lock'));
  const inicio = Date.now();
  await assert.rejects(store.acquire({}), OCUPADO);
  await assert.rejects(store.acquire({}), OCUPADO);
  await assert.rejects(store.release('sem-consumidor'), OCUPADO);
  const levou = Date.now() - inicio;
  assert.ok(levou >= 100 && levou < 1000, `três transações somaram ${levou} ms, dentro do total`);
  await assert.rejects(fs.access(path.join(store.root, 'writer.lock.espera')), { code: 'ENOENT' });
});

// Outro processo com a fila do escopo cheia, como o motor com várias revisões do mesmo repositório:
// solta e retoma a trava em milissegundos, `vezes` seguidas.
async function rajadaDeOutroProcesso(t, root, vezes, ms) {
  const lib = pathToFileURL(path.resolve('lib/review-source/store.js')).href;
  const codigo = `import { SourceStore } from ${JSON.stringify(lib)};
    import { setTimeout as delay } from 'node:timers/promises';
    const store = await new SourceStore(${JSON.stringify(scope)}, { root: ${JSON.stringify(root)}, limits: { reserveBytes: 1 } }).initialize();
    const fila = [];
    for (let i = 0; i < ${vezes}; i++) fila.push(store.transaction(async () => { if (!i) process.stdout.write('pronto\\n'); await delay(${ms}); }));
    await Promise.all(fila); process.exit(0);`;
  const filho = spawn(process.execPath, ['--input-type=module', '-e', codigo], { stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(() => { filho.kill('SIGKILL'); });
  const [saida] = await once(filho.stdout, 'data');
  assert.match(String(saida), /pronto/);
  return filho;
}

test('quem espera de fora entra no meio da rajada de outro processo, sem esperar a fila dele esvaziar', async t => {
  const { root, store } = await fixture(t, { writerLockWaitMs: 4000 });
  const filho = await rajadaDeOutroProcesso(t, root, 60, 100);
  const inicio = Date.now();
  const lease = await store.acquire({ H: 'fixture' });
  assert.ok(Date.now() - inicio < 4000);
  assert.equal(filho.exitCode, null, 'a rajada do outro processo ainda estava em curso');
  await store.release(lease);
  const [codigo] = filho.exitCode === null ? await once(filho, 'exit') : [filho.exitCode];
  assert.equal(codigo, 0, 'a rajada concluiu inteira depois de ceder a vez');
  await assert.rejects(fs.access(path.join(store.root, 'writer.lock.espera')), { code: 'ENOENT' });
});
