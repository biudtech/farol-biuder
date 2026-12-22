// Revisão independente de terceiros (22/12/2026, decisão do dono).
//
// O Farol desconsidera a revisão de terceiros: se a conta revisora foi marcada (pedido de revisão
// a ela), ela faz a revisão dela, independente. O que se prova aqui, caminho por caminho:
//   - a aprovação ou o pedido de mudanças de OUTRA pessoa no head, a label `<conta>:revisando` de
//     OUTRA conta e a âncora de saída de cena que uma versão anterior deixou no disco
//     (`skip-comentado.json`) não seguram a fila automática, a rodada de commit novo, a
//     retentativa, o desfecho sem mesa nem o reenvio, e nenhum desses caminhos lê os reviews de
//     outras contas (a conferência de objeções da avaliação técnica na publicação é portão do
//     postReview, não mudou e tem o teste dela, test/objecoes-novas.test.js);
//   - o pedido de revisão retirado continua segurando a fila, o commit novo e a retentativa (conta
//     que não está mais marcada não revisa sozinha);
//   - no desfecho sem mesa e no reenvio, o cancelamento e o head que andou continuam valendo.
// Este arquivo substitui test/consciencia-historico.test.js e
// test/saida-de-cena-estrangulamento.test.js, que provavam a regra anterior (o gate de consciência
// de 28/08/2026 e o "um Farol por PR" de 20/08/2026).
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

const FAROL_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'farol-test-independente-'));
process.env.FAROL_HOME = FAROL_HOME;

import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const HEAD = '5d0c7e91a2b34f6687766554433221100ffeedd1';
const HEAD_NOVO = '6e1d8fa2b3c45f7798877665544332211ffeedd2';
const KEY = 'acme/app#1';

// A âncora que a versão anterior gravava, no disco ANTES de o motor subir: tem de ficar inerte.
const { STATE_DIR } = await import('../lib/paths.js');
fs.mkdirSync(STATE_DIR, { recursive: true });
fs.writeFileSync(path.join(STATE_DIR, 'skip-comentado.json'), JSON.stringify({ [KEY]: { head: HEAD, quem: ['ana'], at: 1 } }));

const io = (await import('../lib/io.js')).default;
const runReal = io.run;
let gh;
let leiturasAlheias;
io.run = async (_cmd, args) => {
  const sub = (args || []).join(' ');
  if (sub.includes('--json reviewRequests,reviews')) {
    return { ok: true, code: 0, stderr: '', stdout: JSON.stringify({ reviewRequests: gh.pedidos, reviews: gh.alheios.map((r) => ({ author: { login: r.quem }, state: r.state })) }) };
  }
  if (/pulls\/\d+\/reviews/.test(sub) && sub.includes('!= "eu"')) {
    leiturasAlheias += 1;
    return { ok: true, code: 0, stdout: JSON.stringify(gh.alheios), stderr: '' };
  }
  if (sub.includes('--json state,labels')) return { ok: true, code: 0, stdout: JSON.stringify({ state: gh.state, labels: gh.labels.map((name) => ({ name })) }), stderr: '' };
  if (sub.includes('--json headRefOid')) return { ok: true, code: 0, stdout: gh.head, stderr: '' };
  if (sub.includes('--json state')) return { ok: true, code: 0, stdout: JSON.stringify({ state: gh.state }), stderr: '' };
  return { ok: true, code: 0, stdout: '', stderr: '' };
};

const { Engine } = await import('../server.js');
const semMesa = (await import('../lib/engine/desfecho-sem-mesa.js')).default;
const { deForaParaTela } = await import('../lib/engine/de-fora.js');
const { TEMPOS } = await import('../lib/constants.js');

after(() => {
  io.run = runReal;
  try { fs.rmSync(FAROL_HOME, { recursive: true, force: true }); } catch { /* limpeza best-effort do temporário */ }
});

const TERCEIROS = [
  { quem: 'ana', tipo: 'User', state: 'APPROVED', commit_id: HEAD },
  { quem: 'bia', tipo: 'User', state: 'CHANGES_REQUESTED', commit_id: HEAD },
];
beforeEach(() => {
  leiturasAlheias = 0;
  // o cenário de todo caso: marcada, com aprovação e pedido de mudanças de terceiros no head e a
  // label de outra conta no PR
  gh = { pedidos: [{ __typename: 'User', login: 'eu' }], alheios: TERCEIROS, labels: ['ana:revisando'], state: 'OPEN', head: HEAD };
});

const PR = (extra = {}) => ({
  key: KEY, repo: 'acme/app', number: 1, url: 'https://github.com/acme/app/pull/1', title: 'PR', author: 'dev',
  updatedAt: '2026-12-22T10:00:00Z', labels: ['ana:revisando'], mine: true, account: 'eu', requested: true, isDraft: false, ...extra,
});

function motor() {
  const e = new Engine();
  e.token = 'token-falso';
  e.config.conta = { user: 'eu', owners: ['acme'], autoReview: true };
  e.decisions = { pending: [], resolved: [] };
  e.headSha = async () => gh.head;
  e.prState = async () => gh.state;
  e.pushState = () => { };
  e.saveDecisions = () => { };
  e.saveSeen = () => { };
  e.saveAutoReviewParked = () => { };
  e.saveReReviewLaunched = () => { };
  e.writeInflight = () => { };
  e.refreshTokens = async () => { };
  e.fetchPrFiles = async () => [];
  e.log = () => { };
  e.on('toast', () => { });
  e.enfileirados = [];
  e.enqueueHeadless = (pr) => { e.enfileirados.push(pr.key); return { ok: true }; };
  // o registro que a versão anterior gravava ao segurar por decisão de gente
  e.seguradoPorGente = new Map([[KEY, { head: HEAD, updatedAt: PR().updatedAt, motivo: 'decisao_de_gente', decisivos: [{ quem: 'ana', estado: 'APPROVED', em: '' }], desde: 1 }]]);
  return e;
}

function comFila(e, pr = PR()) {
  e.queue = [pr];
  e.panorama = [{ ...pr }];
  return e;
}

function comCommitNovo(e, pr = PR({ reviewedByMe: true })) {
  e.queue = [];
  e.panorama = [{ ...pr }];
  e.staleInfo = { [KEY]: { stale: true, head: HEAD, lastState: 'CHANGES_REQUESTED' } };
  e.headQuietoDesde = { [KEY]: { head: HEAD, at: Date.now() - TEMPOS.HEAD_QUIETO_MS - 1000 } };
  return e;
}

function comRetentativa(e, pr = PR()) {
  e.queue = [];
  e.panorama = [{ ...pr }];
  e.retryAfterNet.set(KEY, { tries: 1, pr });
  return e;
}

/* ---------- a subida: o que a versão anterior deixou não segura ---------- */

test('a âncora de saída de cena do disco não é carregada, e a label de outra conta só informa', () => {
  const e = comFila(motor());
  assert.equal(e.skipComentado, undefined);
  assert.deepEqual(e.outrosRevisando(PR()), ['ana'], 'a tela continua sabendo quem mais revisa');
  assert.deepEqual(deForaParaTela(e), [], 'e o PR não aparece em De fora: o motor o revisa');
});

/* ---------- fila automática ---------- */

test('fila automática: o filtro do ciclo manda o PR para a revisão', async () => {
  const e = comFila(motor());
  const lancados = [];
  e.launchReview = async (urls) => { lancados.push(...urls); return { ok: true }; };
  await e._dispararAutomacoes([]);
  assert.deepEqual(lancados, [PR().url]);
});

test('fila automática: com aprovação de terceiro no head e pedido à conta, o PR é revisado', async () => {
  const e = comFila(motor());
  const r = await e.launchReview([PR().url], 'auto');
  assert.equal(r.ok, true, r.error || '');
  assert.deepEqual(e.enfileirados, [KEY]);
  assert.equal(leiturasAlheias, 0, 'os reviews de outras contas nem são lidos');
  assert.equal(e.seguradoPorGente.has(KEY), false, 'o registro antigo de decisão de gente sai quando o gate segue');
});

test('fila automática: o pedido de revisão retirado continua segurando', async () => {
  gh.pedidos = [];
  const e = comFila(motor());
  const r = await e.launchReview([PR().url], 'auto');
  assert.equal(r.ok, false);
  assert.match(r.error, /pedido de revisão foi retirado/);
  assert.deepEqual(e.enfileirados, []);
  assert.equal(e.queue.length, 1, 'o card continua na fila, com o Revisar valendo');
  assert.deepEqual(deForaParaTela(e).map((i) => i.motivo), ['pedido_retirado']);
});

test('fila automática: o clique atravessa o pedido retirado', async () => {
  gh.pedidos = [];
  const e = comFila(motor());
  const r = await e.launchReview([PR().url], 'auto', 'clique');
  assert.equal(r.ok, true, r.error || '');
  assert.deepEqual(e.enfileirados, [KEY]);
});

/* ---------- commit novo ---------- */

test('commit novo: a rodada automática relança com terceiro decidido no head e label de outra conta', async () => {
  const e = comCommitNovo(motor());
  assert.equal(e.reReviewTargets(new Set()).length, 1, 'nenhuma trava do round');
  await e.launchReReviews();
  assert.deepEqual(e.enfileirados, [KEY]);
  assert.equal(leiturasAlheias, 0);
});

test('commit novo: o pedido de revisão retirado continua segurando, sem queimar a âncora', async () => {
  gh.pedidos = [];
  const e = comCommitNovo(motor());
  await e.launchReReviews();
  assert.deepEqual(e.enfileirados, []);
  assert.equal(e.reReviewLaunched[KEY], undefined);
});

/* ---------- retentativa ---------- */

test('retentativa: volta sozinha com terceiro decidido no head e label de outra conta', async () => {
  const e = comRetentativa(motor());
  assert.equal(e.retryTargets(new Set(), new Set()).length, 1);
  await e._repescarRetry([], new Set());
  assert.deepEqual(e.enfileirados, [KEY]);
  assert.equal(leiturasAlheias, 0);
});

test('retentativa: o pedido de revisão retirado continua segurando, e a entrada morre com a ocorrência', async () => {
  gh.pedidos = [];
  const e = comRetentativa(motor());
  await e._repescarRetry([], new Set());
  assert.deepEqual(e.enfileirados, []);
  assert.equal(e.retryAfterNet.has(KEY), false);
  assert.deepEqual((e.ocorrenciasEmMemoria || []).map((o) => o.motivo), ['pedido_retirado']);
});

/* ---------- desfecho sem mesa e reenvio ---------- */

test('desfecho sem mesa: decisão de terceiro no head e label de outra conta não impedem o COMMENT neutro', async () => {
  const e = motor();
  assert.equal(semMesa.gentePorPerto(e, PR()), null);
  assert.equal(await semMesa.conferirAntesDoComentario(e, PR(), HEAD), null);
  assert.equal(leiturasAlheias, 0);
});

test('desfecho sem mesa: cancelamento, PR fechado e head que andou continuam valendo', async () => {
  const e = motor();
  gh.state = 'MERGED';
  assert.equal((await semMesa.conferirAntesDoComentario(e, PR(), HEAD)).encerra, 'already_merged');
  gh.state = 'OPEN';
  gh.head = HEAD_NOVO;
  assert.deepEqual(await semMesa.conferirAntesDoComentario(e, PR(), HEAD), { andou: HEAD_NOVO });
  e.autoReviewParked.add(KEY);
  e.parkedMotivos[KEY] = { tipo: 'cancelado' };
  assert.equal(semMesa.gentePorPerto(e, PR()).encerra, 'not_posted');
});

const pendenteDoReenvio = () => ({
  id: 'd1', key: KEY, pr: PR(), headSha: HEAD, status: 'pending', reasons: [],
  postRetry: { event: 'comment', attempts: 0, statusAoPublicar: 'commented_inconclusive' }, payloads: { comment: { event: 'COMMENT', body: 'x' } },
});

test('reenvio: decisão de terceiro no head e label de outra conta não barram o reenvio do COMMENT neutro', async () => {
  const e = motor();
  const d = pendenteDoReenvio();
  e.decisions.pending.push(d);
  assert.equal(await semMesa.barrarReenvio(e, d), false);
  assert.ok(d.postRetry, 'o reenvio segue armado');
  assert.equal(e.decisions.pending.length, 1);
});

test('reenvio: o cancelamento continua barrando', async () => {
  const e = motor();
  const d = pendenteDoReenvio();
  e.decisions.pending.push(d);
  e.autoReviewParked.add(KEY);
  e.parkedMotivos[KEY] = { tipo: 'cancelado' };
  assert.equal(await semMesa.barrarReenvio(e, d), true);
  assert.equal(e.decisions.pending.length, 0);
});

/* ---------- o gate em si ---------- */

test('bloqueiaAutomatico: manual atravessa sem chamada; marcada segue; pedido retirado segura', async () => {
  const e = motor();
  const run = io.run;
  let chamadas = 0;
  io.run = async (c, a) => { chamadas += 1; return run(c, a); };
  try {
    assert.equal(await e.bloqueiaAutomatico(PR({ manual: true })), false);
    assert.equal(chamadas, 0, 'o clique não consulta nada');
    assert.equal(await e.bloqueiaAutomatico(PR()), false);
    assert.equal(chamadas, 1, 'só a leitura do pedido');
    gh.pedidos = [];
    assert.equal(await e.bloqueiaAutomatico(PR({ updatedAt: '2026-12-22T11:00:00Z' })), true);
  } finally { io.run = run; }
});
