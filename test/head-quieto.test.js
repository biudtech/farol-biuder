import test, { after } from 'node:test';
import assert from 'node:assert';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';

process.env.FAROL_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'farol-quieto-'));
const { Engine } = await import('../server.js');
const { lerHeadQuieto, salvarHeadQuieto } = await import('../lib/engine/head-novo.js');
const { STATE_DIR } = await import('../lib/paths.js');

// O FAROL_HOME de teste e apagado no fim. Sem isto cada rodada da suite deixa um
// diretorio para tras: medido em 6 por rodada, somando mais de mil na maquina.
after(() => {
  fs.rmSync(process.env.FAROL_HOME, { recursive: true, force: true });
});


const H1 = 'a'.repeat(40), H2 = 'b'.repeat(40);
function engineComPanorama(infoPorKey) {
  const e = Object.create(Engine.prototype);
  e.panorama = Object.keys(infoPorKey).map(key => ({ key, reviewedByMe: true }));
  e.reviewActions = () => ({});
  e.staleForReview = async (pr) => infoPorKey[pr.key];
  e.headQuietoDesde = {};
  return e;
}

test('head novo carimba o momento da primeira observação', async () => {
  const e = engineComPanorama({ 'acme/r#1': { stale: true, head: H1, lastState: 'APPROVED' } });
  await e.refreshStaleStates(1000);
  assert.deepEqual(e.headQuietoDesde['acme/r#1'], { head: H1, at: 1000 });
});

test('mesmo head em ciclo seguinte PRESERVA o carimbo (é isso que faz o tempo passar)', async () => {
  const e = engineComPanorama({ 'acme/r#1': { stale: true, head: H1, lastState: 'APPROVED' } });
  await e.refreshStaleStates(1000);
  await e.refreshStaleStates(5000);
  assert.equal(e.headQuietoDesde['acme/r#1'].at, 1000);
});

test('head que mudou re-carimba: rajada de pushes nunca acumula quietude', async () => {
  const info = { 'acme/r#1': { stale: true, head: H1, lastState: 'APPROVED' } };
  const e = engineComPanorama(info);
  await e.refreshStaleStates(1000);
  info['acme/r#1'] = { stale: true, head: H2, lastState: 'APPROVED' };
  await e.refreshStaleStates(2000);
  assert.deepEqual(e.headQuietoDesde['acme/r#1'], { head: H2, at: 2000 });
});

test('head vazio (indeterminado) não carimba nem apaga o carimbo anterior', async () => {
  const info = { 'acme/r#1': { stale: true, head: H1, lastState: 'APPROVED' } };
  const e = engineComPanorama(info);
  await e.refreshStaleStates(1000);
  info['acme/r#1'] = { stale: false, head: '', lastState: '' };
  await e.refreshStaleStates(2000);
  assert.deepEqual(e.headQuietoDesde['acme/r#1'], { head: H1, at: 1000 });
});

// O relógio gravado em disco (23/12/2026): o reinício do motor não recomeça a espera.
const ARQUIVO = path.join(STATE_DIR, 'head-quieto.json');
const gravado = () => JSON.parse(fs.readFileSync(ARQUIVO, 'utf8'));

test('o ciclo grava o carimbo, e o motor que sobe de novo lê o mesmo relógio', async () => {
  fs.mkdirSync(STATE_DIR, { recursive: true });
  const e = engineComPanorama({ 'acme/r#1': { stale: true, head: H1, lastState: 'APPROVED' } });
  await e.refreshStaleStates(1000);
  assert.deepEqual(gravado(), { 'acme/r#1': { head: H1, at: 1000 } });
  assert.deepEqual(lerHeadQuieto(5000), { 'acme/r#1': { head: H1, at: 1000 } });
  assert.deepEqual(new Engine().headQuietoDesde, { 'acme/r#1': { head: H1, at: 1000 } });
});

test('depois do reinício o mesmo head segue contando, e o head que andou recomeça', async () => {
  const info = { 'acme/r#1': { stale: true, head: H1, lastState: 'APPROVED' } };
  const e = engineComPanorama(info);
  e.headQuietoDesde = lerHeadQuieto(5000);
  await e.refreshStaleStates(6000);
  assert.equal(e.headQuietoDesde['acme/r#1'].at, 1000);
  info['acme/r#1'] = { stale: true, head: H2, lastState: 'APPROVED' };
  await e.refreshStaleStates(7000);
  assert.deepEqual(gravado(), { 'acme/r#1': { head: H2, at: 7000 } });
});

test('ciclo sem carimbo novo não regrava o arquivo', async () => {
  const e = engineComPanorama({ 'acme/r#1': { stale: true, head: H2, lastState: 'APPROVED' } });
  e.headQuietoDesde = lerHeadQuieto(8000);
  fs.writeFileSync(ARQUIVO, '{"marca":1}');
  await e.refreshStaleStates(9000);
  assert.deepEqual(gravado(), { marca: 1 });
});

test('a leitura descarta o que não tem forma de carimbo, e hora no futuro', () => {
  fs.writeFileSync(ARQUIVO, JSON.stringify({
    'acme/r#1': { head: H1, at: 1000 }, 'acme/r#2': { head: H1, at: 9999 }, 'acme/r#3': { head: '', at: 1000 },
    'acme/r#4': { head: H1, at: 'x' }, 'acme/r#5': 'texto', 'acme/r#6': null, 'acme/r#7': { head: 7, at: 1000 }, 'acme/r#8': { head: H1, at: 0 },
  }));
  assert.deepEqual(lerHeadQuieto(5000), { 'acme/r#1': { head: H1, at: 1000 } });
  for (const lixo of ['[]', '"x"', 'null', '{quebrado']) {
    fs.writeFileSync(ARQUIVO, lixo);
    assert.deepEqual(lerHeadQuieto(5000), {});
  }
  fs.rmSync(ARQUIVO, { force: true }); fs.rmSync(ARQUIVO + '.bad', { force: true });
  assert.deepEqual(lerHeadQuieto(5000), {});
});

test('gravação que falha não derruba o ciclo e fica para o próximo', () => {
  const e = { headQuietoDesde: { 'acme/r#1': { head: H1, at: 1000 } }, headQuietoMudou: true };
  fs.rmSync(ARQUIVO, { force: true });
  fs.mkdirSync(ARQUIVO);
  assert.doesNotThrow(() => salvarHeadQuieto(e));
  assert.equal(e.headQuietoMudou, true);
  fs.rmSync(ARQUIVO, { recursive: true, force: true });
  salvarHeadQuieto(e);
  assert.deepEqual(gravado(), e.headQuietoDesde);
  assert.equal(e.headQuietoMudou, false);
});
