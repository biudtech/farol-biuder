// Regra que a ferramenta não executou por falta de declaração do repositório (22/12/2026) não é
// pendência de ninguém: a sessão não a recebe como pergunta, o veredito técnico não fica
// inconclusivo por ela e a publicação não recusa. É o caso do repositório sem declaração
// (`semDeclaracao`) na granularidade de uma regra. Medido em produção com a ferramenta 0.19.0:
// duas regras de schema sem `schemaDirs` deixavam a análise incompleta e o motor relançava a
// revisão no mesmo commit até o teto de rodadas.
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

const FAROL_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'farol-test-regra-sem-declaracao-'));
process.env.FAROL_HOME = FAROL_HOME;

import { test, after } from 'node:test';
import assert from 'node:assert/strict';

const { TOOL, technicalGap, technicalSummary, relatorioComViolacao, pendentesQueBloqueiam, naoExecutadaPorFaltaDeDeclaracao,
  naoRodouSemPendencia } = await import('../lib/technical-review/verdict.js');
const { technicalPrompt } = await import('../lib/technical-review/prompt.js');
const { approvalGaps, VERSAO_DAS_REGRAS } = await import('../lib/technical-review/evidence.js');
const busca = (await import('../lib/engine/busca-da-prova.js')).default;
const { avaliacoesPendentes } = await import('../lib/engine/recuperacao-resultado.js');
const { tecnicaSoNosHerdados } = await import('../lib/engine/sync-sem-sessao.js');
const { technicalRuntime, vereditoComADivida } = await import('../lib/technical-review/runtime.js');
const { approvalRefusal } = await import('../lib/technical-review/publication.js');
const { PROFILE_FILE, profileFor } = await import('../lib/technical-review/profiles.js');

const originais = { ...technicalRuntime };
after(() => {
  Object.assign(technicalRuntime, originais);
  try { fs.rmSync(FAROL_HOME, { recursive: true, force: true }); } catch { /* limpeza best-effort do temporário */ }
});

const HEAD = 'a'.repeat(40);
const BASE = 'b'.repeat(40);
// o formato real gravado no relatório técnico (engine-ai, 22/12/2026)
const semDeclarar = (rule) => ({ rule, verdict: 'not-run', causa: 'sem-declaracao', materialFingerprint: '', conhecidos: 0 });
const COLUNA = 'backend.schema.column-contract-declared';
const FATO = 'backend.schema.one-home-per-fact';
const NAO_DECLARADAS = [semDeclarar(COLUNA), semDeclarar(FATO)];
const pass = (rule) => ({ rule, verdict: 'pass', materialFingerprint: 'f'.repeat(8), conhecidos: 0 });
const coverage = { naoExecutadas: NAO_DECLARADAS.map(({ rule, causa }) => ({ rule, causa,
  motivo: 'o repositorio nao declarou schemaDirs, de que esta regra depende' })) };
const relatorio = (rules, extra = {}) => ({
  schema: 1, version: TOOL.version, toolCommit: TOOL.commit, repo: 'o/r', base: BASE, head: HEAD, profile: 'p',
  humanReviewFingerprint: 'h', catalogFingerprint: 'c', verdict: 'not-run', rules, findings: [], coverage, ...extra,
});

test('a função única reconhece só o not-run com causa sem-declaracao', () => {
  assert.equal(naoExecutadaPorFaltaDeDeclaracao(semDeclarar(COLUNA)), true);
  assert.equal(naoExecutadaPorFaltaDeDeclaracao({ rule: COLUNA, verdict: 'not-run' }), false, 'sem causa');
  assert.equal(naoExecutadaPorFaltaDeDeclaracao({ rule: COLUNA, verdict: 'not-run', causa: 'sem-avaliacao' }), false, 'outra causa');
  assert.equal(naoExecutadaPorFaltaDeDeclaracao({ rule: COLUNA, verdict: 'fail', causa: 'sem-declaracao' }), false, 'reprovada não é not-run');
  assert.equal(naoExecutadaPorFaltaDeDeclaracao({ rule: COLUNA, verdict: 'pass', causa: 'sem-declaracao' }), false);
  for (const torto of [null, undefined, 'x', {}]) assert.equal(naoExecutadaPorFaltaDeDeclaracao(torto), false);
});

test('só regras não executadas por falta de declaração, com o resto aprovado, não é lacuna', () => {
  const r = relatorio([pass('backend.output.sanitized'), ...NAO_DECLARADAS]);
  assert.equal(technicalGap(r), '');
  assert.deepEqual(pendentesQueBloqueiam(r), []);
  assert.equal(relatorioComViolacao(r), false);
  assert.equal(naoRodouSemPendencia(r), true);
});

test('junto de regra de organização reprovada ou pendente também não é lacuna', () => {
  const ORGANIZACAO = 'core.javascript.no-nested-ternary';
  assert.equal(technicalGap(relatorio([{ rule: ORGANIZACAO, verdict: 'fail' }, ...NAO_DECLARADAS], { verdict: 'fail' })), '');
  const misto = relatorio([pass('backend.output.sanitized'), { rule: ORGANIZACAO, verdict: 'not-run' }, ...NAO_DECLARADAS]);
  assert.equal(technicalGap(misto), '');
  // quem lê o veredito geral como falha responde igual ao technicalGap: uma pergunta só
  assert.equal(naoRodouSemPendencia(misto), true);
});

test('o not-run geral aceito é uma pergunta só, e recusa erro, falha, regra torta e relatório sem regra parada', () => {
  const regras = [pass('backend.output.sanitized'), ...NAO_DECLARADAS];
  assert.equal(naoRodouSemPendencia(relatorio(regras)), true);
  assert.equal(naoRodouSemPendencia(relatorio(regras, { error: 'x' })), false);
  assert.equal(naoRodouSemPendencia(relatorio(regras, { failure: 'assessment' })), false);
  assert.equal(naoRodouSemPendencia(relatorio(regras, { verdict: 'fail' })), false);
  assert.equal(naoRodouSemPendencia(relatorio([pass('backend.output.sanitized')])), false, 'not-run sem regra que explique');
  assert.equal(naoRodouSemPendencia(relatorio([...regras, null])), false, 'regra torta conta como pendente');
  for (const torto of [null, undefined, {}, { verdict: 'not-run' }]) assert.equal(naoRodouSemPendencia(torto), false);
});

test('dívida anterior agravada segue violação quando o not-run geral vem só de regra sem declaração', () => {
  const regras = [pass('backend.output.sanitized'), ...NAO_DECLARADAS];
  // o que a ferramenta devolve nesses repositórios, e o relatório que o runtime monta dele
  const comDivida = (debt, error) => relatorio(regras, { verdict: vereditoComADivida({ verdict: 'not-run', rules: regras }, debt), error });
  assert.equal(vereditoComADivida({ verdict: 'not-run', rules: regras }, 'fail'), 'fail');
  const agravada = comDivida('fail', 'dívida anterior agravada pela entrega');
  assert.equal(technicalGap(agravada), 'violação técnica confirmada');
  assert.equal(relatorioComViolacao(agravada), true);
  assert.equal(technicalSummary(agravada, [], { provaEsgotada: true, evidenceVersion: VERSAO_DAS_REGRAS }).state, 'violation', 'não sai como ressalva');
  // comparação não comprovada segue inconclusiva, e dívida limpa não muda nada
  assert.equal(technicalGap(comDivida('not-run', 'comparação com a dívida anterior não comprovada')), 'avaliação técnica inconclusiva');
  assert.equal(technicalGap(comDivida('pass')), '');
  // o `pass` segue como era, e o not-run com pendência de verdade não é trocado pela dívida
  assert.equal(vereditoComADivida({ verdict: 'pass', rules: [pass('core.x')] }, 'fail'), 'fail');
  assert.equal(vereditoComADivida({ verdict: 'pass', rules: [pass('core.x')] }, 'pass'), 'pass');
  assert.equal(vereditoComADivida({ verdict: 'fail', rules: [{ rule: 'core.x', verdict: 'fail' }] }, 'not-run'), 'fail');
  const pendente = [pass('core.x'), { rule: 'backend.input.checked-before-effect', verdict: 'not-run', causa: 'sem-avaliacao' }, ...NAO_DECLARADAS];
  assert.equal(vereditoComADivida({ verdict: 'not-run', rules: pendente }, 'fail'), 'not-run');
});

test('regra que não rodou por outra causa, ou sem causa, segue inconclusiva', () => {
  for (const causa of ['sem-avaliacao', 'material-alterado', '', undefined]) {
    const r = relatorio([pass('backend.output.sanitized'), { rule: 'backend.input.checked-before-effect', verdict: 'not-run', causa }, ...NAO_DECLARADAS]);
    assert.equal(technicalGap(r), 'avaliação técnica inconclusiva', String(causa));
    assert.equal(pendentesQueBloqueiam(r).length, 1, String(causa));
    assert.equal(naoRodouSemPendencia(r), false, String(causa));
  }
});

test('violação confirmada, achado não resolvido e erro do relatório seguem como estão', () => {
  const violada = relatorio([{ rule: 'backend.output.sanitized', verdict: 'fail' }, ...NAO_DECLARADAS]);
  assert.equal(technicalGap(violada), 'violação técnica confirmada');
  assert.equal(technicalGap({ ...violada, verdict: 'fail' }), 'violação técnica confirmada');
  assert.equal(relatorioComViolacao(violada), true);
  assert.equal(technicalSummary(violada).state, 'violation');
  const comAchado = relatorio([pass('backend.output.sanitized'), ...NAO_DECLARADAS], { findings: [{ rule: 'backend.output.sanitized', file: 'a.js' }] });
  assert.equal(technicalGap(comAchado), 'achados técnicos não resolvidos');
  const regras = [pass('backend.output.sanitized'), ...NAO_DECLARADAS];
  assert.notEqual(technicalGap(relatorio(regras, { error: 'comparação com a dívida anterior não comprovada' })), '');
  assert.notEqual(technicalGap(relatorio(regras, { failure: 'desconhecida' })), '');
  assert.equal(technicalGap(relatorio(regras, { failure: 'assessment', error: 'x' })), 'execução da avaliação técnica não concluída');
  assert.equal(technicalGap(relatorio(regras), { head: 'c'.repeat(40) }), 'avaliação técnica de outro commit');
});

test('o resumo técnico não fica pendente e continua dizendo quantas regras não rodaram', () => {
  const resumo = technicalSummary(relatorio([pass('backend.output.sanitized'), ...NAO_DECLARADAS]), []);
  assert.equal(resumo.state, 'pass');
  assert.equal(resumo.pending, 0);
  assert.equal(resumo.naoDeclaradas, 2);
  assert.match(resumo.message, /2 regra\(s\) não rodaram por falta de declaração do repositório, sem bloquear/);
  const comum = technicalSummary(relatorio([pass('backend.output.sanitized')], { verdict: 'pass' }), []);
  assert.equal(comum.message, 'Critérios técnicos comprovados.');
  assert.equal(comum.naoDeclaradas, 0);
  const outra = technicalSummary(relatorio([{ rule: 'backend.output.sanitized', verdict: 'not-run' }, ...NAO_DECLARADAS]), []);
  assert.equal(outra.state, 'pending');
  assert.equal(outra.pending, 1);
});

test('quando nenhuma regra rodou, o resumo não diz que comprovou critérios', () => {
  const soElas = relatorio(NAO_DECLARADAS);
  assert.equal(technicalGap(soElas), '', 'segue sem lacuna, como o repositório sem declaração');
  const resumo = technicalSummary(soElas, []);
  assert.equal(resumo.state, 'pass');
  assert.equal(resumo.naoDeclaradas, 2);
  assert.doesNotMatch(resumo.message, /comprovad/);
  assert.equal(resumo.message, 'Nenhuma regra técnica rodou neste commit: 2 regra(s) dependem de declaração que o repositório não fez, sem bloquear.');
});

const contexto = (rules) => ({ repo: 'org/repo', base: BASE, head: HEAD, toolHome: '/f', snapshot: '/m', profile: {}, objections: [],
  initial: { rules, findings: [], excerpt: '', changeSet: {} } });
const pergunta = (rule) => ({ rule, type: 'judgment', verdict: 'not-run', causa: 'sem-avaliacao', materialFingerprint: 'abc123', ruleVersion: '0.1.0' });

test('o prompt não entrega a regra sem declaração como pergunta e diz o que fazer com ela', () => {
  const p = technicalPrompt(contexto([pergunta('backend.input.checked-before-effect'),
    { ...semDeclarar(COLUNA), type: 'judgment', ruleVersion: '0.19.0' }, { ...semDeclarar(FATO), type: 'hard', ruleVersion: '0.19.0' }]));
  const identidades = p.slice(p.indexOf('As identidades abaixo foram medidas pelo engine:'), p.indexOf('Regras não executadas por falta de declaração'));
  assert.match(identidades, /backend\.input\.checked-before-effect/);
  assert.doesNotMatch(identidades, /backend\.schema\./, 'a regra sem declaração não vai como pergunta');
  assert.doesNotMatch(identidades, /"materialFingerprint":""/);
  assert.match(p, /Regras não executadas por falta de declaração do repositório: backend\.schema\.column-contract-declared, backend\.schema\.one-home-per-fact\./);
  assert.match(p, /não inclua technicalAssessments para elas/);
  assert.match(p, /não tornam a análise incompleta/);
  assert.match(p, /não são motivo de ressalva nem de bloqueio/);
});

test('sem regra nessa situação o prompt não muda', () => {
  const p = technicalPrompt(contexto([pergunta('backend.input.checked-before-effect')]));
  assert.doesNotMatch(p, /falta de declaração do repositório/);
});

test('a rodada de recuperação não devolve a regra sem declaração como avaliação pendente', () => {
  assert.deepEqual(avaliacoesPendentes(relatorio([pass('backend.output.sanitized'), ...NAO_DECLARADAS])), []);
  assert.deepEqual(avaliacoesPendentes(relatorio([{ rule: 'backend.output.sanitized', verdict: 'not-run', causa: 'sem-avaliacao' },
    { rule: 'core.x', verdict: 'not-run' }, ...NAO_DECLARADAS])),
  ['Avaliação pendente: backend.output.sanitized; sem-avaliacao', 'Avaliação pendente: core.x; faltou evidência válida']);
  assert.deepEqual(avaliacoesPendentes({ schema: 1, verdict: 'not-run', semDeclaracao: true }), []);
});

const resultado = (technicalReview, extra = {}) => ({ headSha: HEAD, checksVerifiedHead: HEAD, diffMedido: [], analysisStatus: 'complete',
  protocolo: { prReviewer: 'rodou' }, verificationCheckpoint: { total: 0, conflicts: [] }, technicalReview, ...extra });

test('as lacunas da rodada não exigem nem dispensam nada por causa delas', () => {
  const limpo = resultado(relatorio([pass('backend.output.sanitized'), ...NAO_DECLARADAS]));
  const referencia = resultado(relatorio([pass('backend.output.sanitized')], { verdict: 'pass' }));
  assert.deepEqual(approvalGaps(limpo), approvalGaps(referencia), 'as mesmas lacunas do relatório aprovado');
  assert.ok(!approvalGaps(limpo).some((g) => /técnic/.test(g)), approvalGaps(limpo).join('; '));
  assert.deepEqual(busca.lacunasDaRodada(null, null, limpo), busca.lacunasDaRodada(null, null, referencia));
  assert.equal(limpo.approvalEvidenceVersion, VERSAO_DAS_REGRAS);
  assert.ok(!busca.pontosDaProvaEsgotada(limpo).some((p) => /inconclusiva/.test(p.text)), 'não vira ressalva');
  const outra = resultado(relatorio([{ rule: 'backend.output.sanitized', verdict: 'not-run' }, ...NAO_DECLARADAS]));
  assert.ok(approvalGaps(outra).includes('avaliação técnica inconclusiva'));
  const violada = resultado(relatorio([{ rule: 'backend.output.sanitized', verdict: 'fail' }, ...NAO_DECLARADAS]));
  assert.ok(busca.lacunasDaRodada(null, null, violada).includes('violação técnica confirmada'));
  // a análise incompleta continua lacuna dura: o que muda é a sessão não ter mais motivo para declará-la
  assert.ok(busca.lacunasDaRodada(null, null, { ...limpo, analysisStatus: 'incomplete' }).includes('análise incompleta'));
});

test('o sync sem sessão não abre sessão só por causa delas', () => {
  const inicial = (initial) => tecnicaSoNosHerdados({ initial }, ['docs/a.md']);
  assert.equal(inicial({ verdict: 'not-run', rules: [pass('core.x'), ...NAO_DECLARADAS], findings: [] }), true);
  assert.equal(inicial({ verdict: 'not-run', rules: [pass('core.x'), { rule: 'core.y', verdict: 'not-run' }, ...NAO_DECLARADAS], findings: [] }), false,
    'julgamento pendente segue abrindo a sessão');
  assert.equal(inicial({ verdict: 'not-run', error: 'falhou', rules: [pass('core.x'), ...NAO_DECLARADAS], findings: [] }), false);
  assert.equal(inicial({ verdict: 'fail', rules: [pass('core.x'), ...NAO_DECLARADAS], findings: [] }), false);
  assert.equal(inicial({ verdict: 'not-run', rules: [pass('core.x')], findings: [] }), false, 'veredito not-run sem a causa');
  // a mesma resposta do technicalGap: junto de organização sem rodar, e quando nenhuma regra rodou
  assert.equal(inicial({ verdict: 'not-run', rules: [pass('core.x'), { rule: 'core.javascript.no-nested-ternary', verdict: 'not-run' }, ...NAO_DECLARADAS], findings: [] }), true);
  assert.equal(inicial({ verdict: 'not-run', rules: NAO_DECLARADAS, findings: [] }), true);
});

test('a publicação do APPROVE não recusa por causa delas, e segue recusando o resto', async () => {
  const repo = 'org/declarado';
  fs.mkdirSync(path.dirname(PROFILE_FILE), { recursive: true });
  fs.writeFileSync(PROFILE_FILE, JSON.stringify({ repositories: { [repo]: { declaration: { scopes: ['core'] } } } }));
  try {
    const pr = { key: `${repo}#1`, repo };
    const base = { repo, profile: profileFor(repo).fingerprint };
    const limpo = relatorio([pass('backend.output.sanitized'), ...NAO_DECLARADAS], base);
    technicalRuntime.requireTool = async () => 'fixture';
    technicalRuntime.targetFor = async () => ({ base: BASE, head: HEAD });
    technicalRuntime.reviewSnapshot = async () => ({ fingerprint: 'h' });
    const motorDe = (report, provaEsgotada) => ({ config: {}, decisions: { pending: [] }, saveDecisions: () => { },
      technicalApprovals: new Map([[pr.key, { report, evidence: [], provaEsgotada, evidenceVersion: VERSAO_DAS_REGRAS }]]) });
    const payload = { event: 'APPROVE', commit_id: HEAD };
    for (const provaEsgotada of [true, false]) {
      assert.equal(await approvalRefusal(motorDe(limpo, provaEsgotada), pr, payload), null, `provaEsgotada ${provaEsgotada}`);
    }
    const outra = relatorio([{ rule: 'backend.output.sanitized', verdict: 'not-run' }, ...NAO_DECLARADAS], base);
    assert.equal((await approvalRefusal(motorDe(outra, false), pr, payload)).error, 'avaliação técnica inconclusiva');
    const violada = relatorio([{ rule: 'backend.output.sanitized', verdict: 'fail' }, ...NAO_DECLARADAS], base);
    assert.equal((await approvalRefusal(motorDe(violada, true), pr, payload)).error, 'violação técnica confirmada');
  } finally { fs.rmSync(PROFILE_FILE, { force: true }); }
});
