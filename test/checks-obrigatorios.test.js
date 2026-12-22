// A régua dos checks OBRIGATÓRIOS verdes. Nasceu como gate de entrada (a revisão automática só
// começava com 100% dos obrigatórios verdes), que saiu em 17/11/2026: o revisor nunca espera o
// CI para começar a revisar. A régua ficou para a leitura informativa dos checks.
//
// PEDIDO DE UM COLEGA (31/08/2026), com dois desperdícios medidos por ele em campo:
// (1) o Farol começa a revisar, alguém clica em "Update branch", entra commit novo e a
// sessão inteira vira lixo; (2) o Farol aprova e a pipe quebra depois, e o ciclo de
// correção custa outra revisão. Decisão do dono: a régua é 100% dos obrigatórios
// verdes, e quem tem pressa continua tendo o botão Revisar, que atravessa sem esperar.
//
// OBRIGATÓRIOS, e não todos: o `sonar` do engine-ai é cronicamente vermelho e não é
// exigido. Exigir tudo verde nunca revisaria aquele repositório.
import { test } from 'node:test';
import assert from 'node:assert/strict';
const { checksExigidosVerdes } = await import('../lib/engine/checks-exigidos.js');

const run = (name, conclusion, over = {}) => ({
  name, conclusion, status: 'COMPLETED', startedAt: '2026-08-31T10:00:00Z', ...over,
});

// Os `await` de topo vêm ANTES do primeiro caso: com `--test-force-exit`, o processo
// encerra quando os casos já registrados terminam, e um `await` que só volta depois
// disso deixa os casos seguintes CANCELADOS, numa rodada que ainda diz "0 falhas".
const skip = (await import('../lib/engine/skip-review.js')).default;

test('todos os obrigatórios verdes libera', () => {
  const rollup = [run('lint', 'SUCCESS'), run('test', 'SUCCESS'), run('sonar', 'FAILURE')];
  const r = checksExigidosVerdes(rollup, ['lint', 'test']);
  assert.equal(r.pronto, true, 'o sonar e vermelho e nao e exigido: nao segura');
  assert.deepEqual(r.faltando, []);
});

test('obrigatório vermelho segura, e diz qual', () => {
  const r = checksExigidosVerdes([run('lint', 'SUCCESS'), run('test', 'FAILURE')], ['lint', 'test']);
  assert.equal(r.pronto, false);
  assert.deepEqual(r.faltando, [{ nome: 'test', estado: 'vermelho' }]);
});

test('obrigatório ainda rodando segura', () => {
  const rollup = [run('lint', null, { status: 'IN_PROGRESS', conclusion: null })];
  const r = checksExigidosVerdes(rollup, ['lint']);
  assert.deepEqual(r.faltando, [{ nome: 'lint', estado: 'rodando' }]);
});

test('obrigatório que nem começou segura: é o caso do Update branch', () => {
  const r = checksExigidosVerdes([run('lint', 'SUCCESS')], ['lint', 'build']);
  assert.deepEqual(r.faltando, [{ nome: 'build', estado: 'ausente' }]);
});

test('skipped e neutral contam como verde, igual ao GitHub', () => {
  const rollup = [run('lint', 'SKIPPED'), run('test', 'NEUTRAL')];
  assert.equal(checksExigidosVerdes(rollup, ['lint', 'test']).pronto, true);
});

/* ---------- o mesmo check aparece mais de uma vez, e isso é o caso comum ---------- */
// Medido no biud-frontend#860: `deploy` aparece DUAS vezes no rollup, FAILURE de 28/08
// e SUCCESS de 31/08, porque o job foi relançado. Contar as duas manteria o PR travado
// para sempre por uma falha que já foi corrigida.

test('rodada mais recente vence a antiga do mesmo check', () => {
  const rollup = [
    run('deploy', 'FAILURE', { startedAt: '2026-08-28T02:35:32Z' }),
    run('deploy', 'SUCCESS', { startedAt: '2026-08-31T13:29:55Z' }),
  ];
  assert.equal(checksExigidosVerdes(rollup, ['deploy']).pronto, true);
});

test('e o contrário também: verde velho não salva vermelho novo', () => {
  const rollup = [
    run('deploy', 'SUCCESS', { startedAt: '2026-08-28T02:35:32Z' }),
    run('deploy', 'FAILURE', { startedAt: '2026-08-31T13:29:55Z' }),
  ];
  assert.deepEqual(checksExigidosVerdes(rollup, ['deploy']).faltando, [{ nome: 'deploy', estado: 'vermelho' }]);
});

test('sem horário, a última entrada da lista vale (ordem do gh)', () => {
  const rollup = [
    run('deploy', 'FAILURE', { startedAt: null }),
    run('deploy', 'SUCCESS', { startedAt: null }),
  ];
  assert.equal(checksExigidosVerdes(rollup, ['deploy']).pronto, true);
});

/* ---------- falta de dado NUNCA segura ---------- */

test('repositório sem check obrigatório revisa na hora, como sempre', () => {
  assert.equal(checksExigidosVerdes([], []).pronto, true);
  assert.equal(checksExigidosVerdes(null, null).pronto, true);
});

test('rollup ilegível com exigência conhecida não bloqueia: sem prova, não segura', () => {
  assert.equal(checksExigidosVerdes(null, ['lint']).pronto, true);
});

test('check de status legado (context em vez de name) é entendido', () => {
  const rollup = [{ context: 'ci/legado', state: 'SUCCESS' }];
  assert.equal(checksExigidosVerdes(rollup, ['ci/legado']).pronto, true);
  const vermelho = [{ context: 'ci/legado', state: 'FAILURE' }];
  assert.deepEqual(checksExigidosVerdes(vermelho, ['ci/legado']).faltando, [{ nome: 'ci/legado', estado: 'vermelho' }]);
});

/* ---------- o gate de entrada pelo CI saiu (17/11/2026) ---------- */

const PR = { key: 'o/r#1', repo: 'o/r', number: 1, url: 'https://github.com/o/r/pull/1' };

function engineFalso(extra = {}) {
  return {
    config: {},
    toasts: [],
    emit(_, p) { this.toasts.push(p); },
    bloqueadoPorChecks: async () => { throw new Error('o lançamento automático não consulta os checks'); },
    ...extra,
  };
}

test('o automático nem consulta os checks e revisa na hora, com qualquer config', async () => {
  for (const config of [{}, { aguardarCiParaRevisar: false }, { aguardarCiParaRevisar: true }]) {
    const e = engineFalso({ config });
    assert.equal(await skip.bloqueiaAutomatico(e, { ...PR }), false, JSON.stringify(config));
    assert.equal(e.toasts.length, 0);
  }
});

test('a preferência de esperar o CI para revisar saiu da tabela', async () => {
  const { SETTINGS, EDITAVEIS } = await import('../lib/settings.js');
  assert.equal(SETTINGS.some(x => x.key === 'aguardarCiParaRevisar'), false);
  assert.equal(EDITAVEIS.has('aguardarCiParaRevisar'), false);
});

test('clique manual atravessa sem consultar nada', async () => {
  const e = engineFalso({
    accountForPr: () => { throw new Error('clique não podia consultar nada'); },
  });
  assert.equal(await skip.bloqueiaAutomatico(e, { ...PR, manual: true }), false);
});

// Até 22/12/2026 o histórico decisivo de outra pessoa no head segurava o automático. A decisão
// do dono daquele dia tirou a regra; o que segura é o pedido de revisão retirado.
test('o pedido de revisão retirado continua segurando o automático', async (t) => {
  const io = (await import('../lib/io.js')).default;
  const original = io.run;
  t.after(() => { io.run = original; });
  io.run = async () => ({ ok: true, code: 0, stderr: '', stdout: JSON.stringify({ reviewRequests: [], reviews: [{ author: { login: 'ana' }, state: 'APPROVED' }] }) });
  const e = engineFalso({ accountForPr: () => 'eu', tokenFor: () => 'tok', ghEnv: () => ({}), log() {} });
  assert.equal(await skip.bloqueiaAutomatico(e, { ...PR }), true);
  io.run = async () => ({ ok: true, code: 0, stderr: '', stdout: JSON.stringify({ reviewRequests: [{ login: 'eu' }], reviews: [{ author: { login: 'ana' }, state: 'APPROVED' }] }) });
  assert.equal(await skip.bloqueiaAutomatico(e, { ...PR }), false, 'marcada, com aprovação de outra pessoa: revisa');
});

/* ---------- veredito de review não é sinal de pipe (16/09/2026) ---------- */
// Medido no engine-ai#203: `acrity/review` é check OBRIGATÓRIO na `development` e fica
// vermelho enquanto o bot não aprovar. Esperar por ele fecha um laço: o PR nunca é
// revisado porque falta a revisão que o próprio Farol faria.

test('veredito de review vermelho não segura, mesmo sendo obrigatório', () => {
  const rollup = [run('lint', 'SUCCESS'), run('acrity/review', 'FAILURE')];
  const r = checksExigidosVerdes(rollup, ['lint', 'acrity/review']);
  assert.equal(r.pronto, true, 'o Farol tem que poder revisar um PR que o bot reprovou');
  assert.deepEqual(r.faltando, []);
});

test('veredito de review ausente ou rodando também não segura', () => {
  const rodando = [run('outro/review', null, { status: 'IN_PROGRESS', conclusion: null })];
  assert.equal(checksExigidosVerdes(rodando, ['outro/review']).pronto, true);
  assert.equal(checksExigidosVerdes([run('lint', 'SUCCESS')], ['lint', 'bot/review']).pronto, true);
});

test('job do Actions com barra continua segurando: a barra dele tem espaços', () => {
  const r = checksExigidosVerdes([run('build / build', 'FAILURE')], ['build / build']);
  assert.equal(r.pronto, false);
  assert.deepEqual(r.faltando, [{ nome: 'build / build', estado: 'vermelho' }]);
});

test('check de pipe cujo nome termina em review sem namespace continua segurando', () => {
  const r = checksExigidosVerdes([run('review', 'FAILURE')], ['review']);
  assert.equal(r.pronto, false, 'sem namespace não é status de app de review');
});
