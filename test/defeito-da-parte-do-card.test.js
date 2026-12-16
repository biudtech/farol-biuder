// A linha genérica da parte do card no pedido de mudanças (16/12/2026). Ela saía na frente do texto
// da própria revisão, que já dizia o que faltava e onde, em três pedidos seguidos (waba#98,
// api#415 e api#422): ruído sem nada concreto. Sai só quando a sessão pediu mudanças com texto
// próprio e declarou um bloqueio de card; sem isso, ela continua sendo a única explicação e fica.
import test from 'node:test';
import assert from 'node:assert/strict';
import { payloadDoDefeito, payloadsComDefeito } from '../lib/engine/desfecho-automatico.js';
import { GAP_DA_PARTE_DO_CARD, LACUNA_DE_VIOLACAO } from '../lib/technical-review/verdict.js';

const LINHA = /a parte do card que cabe a este PR ainda não foi entregue/;
const TEXTO = 'A paginação do `template_analytics` é ignorada em `src/coleta.ts:40`: a coleta sai parcial com 200.';
const COMENTARIO = { path: 'src/coleta.ts', line: 40, body: 'Aqui a próxima página nunca é lida.' };

const bloqueio = (causa) => ({ severity: 'blocking', causa, title: 'Paginação ignorada', summary: 'A coleta sai parcial.', file: 'src/coleta.ts', line: 40, evidence: 'src/coleta.ts:40' });

function resultado(verdict, gaps, body = TEXTO, causa = 'card') {
  return {
    verdict,
    approvalEvidence: gaps,
    findings: causa ? [bloqueio(causa)] : [],
    payloads: {
      approve: { event: 'APPROVE', body: 'Aprovo.', comments: [] },
      request_changes: { event: 'REQUEST_CHANGES', body, comments: body ? [COMENTARIO] : [] },
    },
  };
}

test('a sessão pediu mudanças com texto: a linha genérica do card não entra', () => {
  const r = resultado('request_changes', [GAP_DA_PARTE_DO_CARD]);
  const p = payloadDoDefeito(r, [GAP_DA_PARTE_DO_CARD]);
  assert.equal(p.event, 'REQUEST_CHANGES');
  assert.equal(p.body, TEXTO);
  assert.doesNotMatch(p.body, LINHA);
  assert.deepEqual(p.comments, [COMENTARIO]);
});

test('a sessão concluiu aprovar e o card deste PR não foi entregue: a linha fica, é a única explicação', () => {
  const r = resultado('approve', [GAP_DA_PARTE_DO_CARD]);
  assert.match(payloadDoDefeito(r, [GAP_DA_PARTE_DO_CARD]).body, LINHA);
});

test('sem texto da sessão, ou na reconstrução, a linha fica', () => {
  const sem = resultado('request_changes', [GAP_DA_PARTE_DO_CARD], '');
  assert.match(payloadDoDefeito(sem, [GAP_DA_PARTE_DO_CARD]).body, LINHA);
  const r = resultado('request_changes', [GAP_DA_PARTE_DO_CARD]);
  assert.match(payloadDoDefeito(r, [GAP_DA_PARTE_DO_CARD], { soDefeito: true }).body, LINHA);
});

test('a sessão pediu mudanças só por CI ou conflito: o texto dela não fala do card e a linha fica', () => {
  for (const causa of ['ci', 'conflito', null]) {
    const r = resultado('request_changes', [GAP_DA_PARTE_DO_CARD], TEXTO, causa);
    const p = payloadDoDefeito(r, [GAP_DA_PARTE_DO_CARD]);
    assert.match(p.body, LINHA, `causa ${causa}`);
    assert.ok(p.body.endsWith(TEXTO));
  }
});

test('violação confirmada junto: a seção fica só com a violação, e o texto da sessão vem depois', () => {
  const gaps = [LACUNA_DE_VIOLACAO, GAP_DA_PARTE_DO_CARD];
  const r = resultado('request_changes', gaps);
  const p = payloadDoDefeito(r, gaps);
  assert.match(p.body, /^Antes do merge, isto precisa ser resolvido:/);
  assert.match(p.body, /violação confirmada de um padrão técnico/);
  assert.doesNotMatch(p.body, LINHA);
  assert.ok(p.body.endsWith(TEXTO));
});

test('aplicar duas vezes não muda o pedido', () => {
  for (const gaps of [[GAP_DA_PARTE_DO_CARD], [LACUNA_DE_VIOLACAO, GAP_DA_PARTE_DO_CARD]]) {
    const r = resultado('request_changes', gaps);
    const uma = payloadsComDefeito(r);
    const duas = payloadsComDefeito({ ...r, payloads: uma });
    assert.deepEqual(duas.request_changes, uma.request_changes);
  }
});
