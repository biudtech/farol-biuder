// Outra pessoa revisando: o aviso na fila (02/10/2026).
//
// Pedido do dono: "Se caso tiver alguém já com a label de revisando no GitHub, precisamos
// indicar pra quem vê a fila que já tem alguém revisando". Até 22/12/2026 valia junto o "um
// Farol por PR": quem estava revisando segurava o automático. A decisão do dono daquele dia
// tirou o gate (o Farol desconsidera a revisão de terceiros); a lista segue indo para a tela.
//
// No mesmo dia apareceu o segundo silêncio da fila: a assinatura do Claude no limite do
// plano segurava a revisão automática até o reset, e o card não dizia nada. O motor passou
// a entregar as duas coisas para a tela; o desenho do card vem do Claude Design.
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

const FAROL_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'farol-test-revisar-junto-'));
process.env.FAROL_HOME = FAROL_HOME;

import { test, after } from 'node:test';
import assert from 'node:assert/strict';

const skip = await import('../lib/engine/skip-review.js');
const { Engine } = await import('../server.js');
const contasConfig = (await import('../lib/engine/contas-config.js')).default;

after(() => {
  try { fs.rmSync(FAROL_HOME, { recursive: true, force: true }); } catch { /* limpeza best-effort do temporário */ }
});

function motor(config = {}) {
  const e = new Engine();
  e.config = { ...e.config, ...config };
  e.outrosRevisando = () => ['ana'];
  return e;
}

test('quem está revisando não segura mais nada: os gates saíram do motor', () => {
  const e = motor();
  for (const nome of ['_registraPulo', 'resolvePulos', 'saiDeCena', 'seguirForaDeCena', 'bloqueadoPorHistorico']) {
    assert.equal(typeof e[nome], 'undefined', nome);
  }
  assert.equal(e.skipComentado, undefined, 'a âncora de saída de cena não é mais carregada');
  for (const nome of ['outrosQueSeguram', 'registraPulo', 'saiDeCena', 'seguirForaDeCena', 'bloqueadoPorHistorico']) {
    assert.equal(typeof skip[nome], 'undefined', nome);
  }
});

test('nenhum gate lê a lista de quem mais revisa: review.js, review-retry.js, lote.js e o filtro da fila', () => {
  const ler = (...p) => fs.readFileSync(path.join(import.meta.dirname, '..', ...p), 'utf8');
  for (const arquivo of [['lib', 'engine', 'review.js'], ['lib', 'engine', 'review-retry.js'], ['lib', 'engine', 'lote.js'], ['lib', 'engine', 'desfecho-sem-mesa.js']]) {
    assert.doesNotMatch(ler(...arquivo), /outrosRevisando|outrosQueSeguram|skipComentado|:revisando'/, arquivo.join('/'));
  }
  const filtro = ler('server.js').split('const toReview = this.queue.filter(')[1].split('if (fresh.length > 0)')[0];
  assert.doesNotMatch(filtro, /outrosRevisando|skipComentado|_registraPulo/);
});

test('cada PR leva a lista de quem mais está revisando', () => {
  const e = motor();
  e.outrosRevisando = (pr) => (pr.key === 'o/r#1' ? ['ana', 'bia'] : []);
  const um = { key: 'o/r#1' };
  const dois = { key: 'o/r#2' };
  e.skipComentado = { 'o/r#2': { quem: ['carla'], at: 5, head: 'abc' } };
  skip.anotarOutrosRevisando(e, [um, dois, um, null]);
  assert.deepEqual(um.outrosRevisando, ['ana', 'bia']);
  assert.deepEqual(dois.outrosRevisando, []);
  assert.equal('foraDeCena' in um || 'foraDeCena' in dois, false, 'a saída de cena saiu: a âncora antiga não vai para a tela');
});

test('a conta que a tela recebe diz até quando a assinatura dela está no limite do plano', () => {
  const e = motor();
  e.accountList = () => [{ user: 'eu', owners: [] }];
  e.limiteDoPlanoAte = (conta) => (conta === 'eu' ? 1790985600000 : 0);
  const contas = contasConfig.contasParaTela(e);
  assert.deepEqual(contas.map((a) => [a.user, a.limitePlanoAte]), [['eu', 1790985600000]]);
  assert.deepEqual(e.snapshot().accounts.map((a) => a.limitePlanoAte), [1790985600000], 'e é isso que o snapshot leva');
});
