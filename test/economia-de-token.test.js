// A chave `economiaDeToken` de ponta a ponta no motor (24/12/2026, pedido do dono): em período
// de adaptação o Farol não segura revisão de PR pedido à conta por economia. A chave nasce
// desligada, muda por POST /api/settings, persiste no config.json, sobrevive ao reinício e, ao
// mudar, dispara um ciclo na hora (mesmo com uma checagem em curso). Desligada, a marca de
// conflito gravada antes não segura a fila nem vai ao snapshot. As travas em si estão provadas em test/espera-conflito.test.js,
// test/decisao-sem-mesa.test.js, test/rereview-estado-novo.test.js e test/rereview.test.js.
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'farol-economia-de-token-'));
process.env.FAROL_HOME = HOME;

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const { Engine } = await import('../server.js');
const { startServer } = await import('../lib/http-server.js');
const { CONFIG_FILE } = await import('../lib/paths.js');
const { readJson } = await import('../lib/io.js');
const reviewMod = (await import('../lib/engine/review.js')).default;
const { marcarConflito } = await import('../lib/engine/espera-conflito.js');

let server, base, engine, ciclos;

before(async () => {
  engine = new Engine();
  engine.config.port = 0;
  engine.check = async () => { ciclos += 1; };
  ciclos = 0;
  await new Promise((resolve, reject) => {
    server = startServer(engine, (url, err) => (err ? reject(err) : resolve()));
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  try { server.closeAllConnections(); await new Promise((r) => server.close(() => r())); } catch { /* ok */ }
  try { fs.rmSync(HOME, { recursive: true, force: true }); } catch { /* best-effort */ }
});

async function gravar(corpo) {
  const res = await fetch(`${base}/api/settings`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-farol': '1', Connection: 'close' }, body: JSON.stringify(corpo),
  });
  return { status: res.status, json: await res.json() };
}

test('instalação nova: a economia de token nasce desligada, no motor e no snapshot', () => {
  assert.equal(engine.config.economiaDeToken, false);
  assert.equal(engine.snapshot().config.economiaDeToken, false);
});

test('POST /api/settings liga, persiste, dispara um ciclo na hora e sobrevive ao reinício', async () => {
  ciclos = 0;
  const r = await gravar({ economiaDeToken: true });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.ignoradas, []);
  assert.equal(r.json.config.economiaDeToken, true);
  assert.equal(engine.config.economiaDeToken, true);
  assert.equal(readJson(CONFIG_FILE, {}).economiaDeToken, true, 'gravada no config.json');
  assert.equal(ciclos, 1, 'a mudança não espera o polling');
  assert.equal(new Engine().config.economiaDeToken, true, 'o boot seguinte lê a mesma coisa');
});

test('gravar o mesmo valor, ou outra preferência, não dispara ciclo', async () => {
  ciclos = 0;
  await gravar({ economiaDeToken: true });
  await gravar({ reviewFast: !engine.config.reviewFast });
  assert.equal(ciclos, 0);
});

test('desligar também persiste e dispara o ciclo; valor torto vale como desligada', async () => {
  ciclos = 0;
  const r = await gravar({ economiaDeToken: false });
  assert.equal(r.json.config.economiaDeToken, false);
  assert.equal(readJson(CONFIG_FILE, {}).economiaDeToken, false);
  assert.equal(ciclos, 1);
  for (const torto of ['true', 1]) {
    const t = await gravar({ economiaDeToken: torto });
    assert.deepEqual(t.json.ignoradas, []);
    assert.equal(t.json.config.economiaDeToken, false, JSON.stringify(torto));
  }
  assert.equal(ciclos, 1, 'valor torto não mudou nada: sem ciclo novo');
  assert.equal(new Engine().config.economiaDeToken, false);
});

test('a marca de conflito só vai ao snapshot com a economia ligada', async () => {
  const KEY = 'acme/r#1';
  await gravar({ economiaDeToken: true });
  marcarConflito(engine, KEY, 'a'.repeat(40), 5, '2026-12-24T10:00:00.000Z');
  assert.deepEqual(engine.snapshot().esperaConflito, { [KEY]: { at: 5, head: 'a'.repeat(40), updatedAt: '2026-12-24T10:00:00.000Z' } });
  await gravar({ economiaDeToken: false });
  assert.deepEqual(engine.snapshot().esperaConflito, {}, 'o Radar não mostra a espera de uma trava desligada');
  delete engine.esperaConflito[KEY];
});

// O espelho de test/label-retirada-e-conflito-na-fila.test.js: lá, com a economia ligada, a
// marca segura antes dos gates que leem o GitHub. Aqui, desligada, o PR segue para eles.
test('economia desligada: PR com marca de conflito antiga não fica segurado na fila', async () => {
  const KEY = 'acme/r#2';
  const U1 = '2026-12-24T11:30:00.000Z';
  const e = new Engine();
  e.token = 'tok';
  e.config.conta = { user: 'revisora', owners: ['acme'] };
  e.autoReviewFor = () => true;
  e.saveDecisions = () => {};
  e.pushState = () => {};
  e.log = () => {};
  e.on('toast', () => {});
  const pr = { key: KEY, repo: 'acme/r', number: 2, url: 'https://github.com/acme/r/pull/2', account: 'revisora', requested: true, updatedAt: U1, headRefOid: 'b'.repeat(40) };
  marcarConflito(e, KEY, pr.headRefOid, Date.now(), U1);
  let consultas = 0;
  // o gate seguinte segura de propósito: a prova é o PR ter chegado até ele
  e.bloqueiaAutomatico = async () => { consultas += 1; return true; };
  e.queue = [pr];
  assert.equal(e.config.economiaDeToken, false);
  await reviewMod.launchReview(e, [pr.url], 'auto', 'auto');
  assert.equal(consultas, 1, 'a marca antiga não segurou antes do gate seguinte');
});

// O ciclo na hora não se perde (24/12/2026): com uma checagem em curso o check() volta na
// primeira linha, e o efeito da chave só vinha no polling seguinte. O pedido fica marcado e o
// fim da checagem em curso roda outro ciclo, uma vez.
function motorDeCiclos() {
  const e = new Engine();
  e.log = () => {};
  e.pushState = () => {};
  e.coletas = [];
  // a coleta é o primeiro passo do ciclo: fica presa até o teste soltar, e falha de propósito
  // para o ciclo terminar ali (o finally é o que interessa)
  e._coletarPanorama = () => new Promise((_, falhar) => e.coletas.push(() => falhar(new Error('coleta de teste'))));
  return e;
}
const umInstante = (ms = 30) => new Promise((r) => setTimeout(r, ms));

test('checkNow com checagem em curso: o pedido fica marcado e roda outro ciclo quando ela termina', async () => {
  const e = motorDeCiclos();
  try {
    const primeiro = e.check('timer');
    assert.equal(e.checking, true);
    e.checkNow();
    e.checkNow();
    assert.equal(e.coletas.length, 1, 'nenhum ciclo paralelo');
    assert.equal(e.cicloPedido, true);
    e.coletas[0]();
    await primeiro;
    await umInstante();
    assert.equal(e.coletas.length, 2, 'dois pedidos durante a checagem viram um ciclo só, logo depois dela');
    assert.equal(e.cicloPedido, false);
    e.coletas[1]();
    await umInstante();
    assert.equal(e.coletas.length, 2, 'sem pedido novo não há terceiro ciclo: volta ao polling');
    assert.equal(e.checking, false);
    assert.ok(e.nextCheckAt > Date.now() + 60_000, 'o próximo é o do intervalo');
  } finally { clearTimeout(e.timer); }
});

test('checkNow sem checagem em curso roda o ciclo na hora, e o ciclo sem pedido só agenda o polling', async () => {
  const e = motorDeCiclos();
  try {
    e.checkNow();
    assert.equal(e.coletas.length, 1);
    assert.notEqual(e.cicloPedido, true);
    e.coletas[0]();
    await umInstante();
    assert.equal(e.coletas.length, 1);
    assert.ok(e.nextCheckAt > Date.now() + 60_000);
  } finally { clearTimeout(e.timer); }
});

test('mudar a economia de token com checagem em curso não perde o ciclo', async () => {
  const e = motorDeCiclos();
  try {
    const primeiro = e.check('timer');
    e.updateSettings({ economiaDeToken: e.config.economiaDeToken !== true });
    assert.equal(e.coletas.length, 1);
    e.coletas[0]();
    await primeiro;
    await umInstante();
    assert.equal(e.coletas.length, 2, 'o ciclo da mudança roda assim que o em curso termina');
    e.coletas[1]();
    await umInstante();
    e.updateSettings({ economiaDeToken: false });
  } finally { clearTimeout(e.timer); }
});
