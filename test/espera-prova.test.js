import { criteriaFixture } from './helpers/criteria-fixture.js';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

const FAROL_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'farol-test-espera-prova-'));
process.env.FAROL_HOME = FAROL_HOME;

import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const HEAD = '1f18057f09f3cef5043ec47e5eebbc5e8c44eb9c';
const HEAD_NOVO = 'b8722a3f09f3cef5043ec47e5eebbc5e8c44eb9c';

// o gh é a fronteira de rede: `gh` guarda o que o GitHub responderia AGORA
const io = (await import('../lib/io.js')).default;
const { decisoesResolvidas } = await import('../lib/engine/historico-decisoes.js');
const runReal = io.run;
let envios = [];
let leiturasDoPr = 0;
let leiturasDeDependencia = 0;
let gh;
io.run = async (_cmd, args) => {
  const sub = (args || []).join(' ');
  if (/pulls\/\d+\/reviews --input/.test(sub)) {
    envios.push(JSON.parse(fs.readFileSync(args[args.indexOf('--input') + 1], 'utf8')));
    return { ok: true, code: 0, stdout: '{"id":1}', stderr: '' };
  }
  if (sub.includes('--json state,headRefOid,author')) {
    leiturasDoPr++;
    if (gh.leituraFalha) return { ok: false, code: 1, stdout: '', stderr: 'HTTP 502' };
    return { ok: true, code: 0, stderr: '', stdout: JSON.stringify({ state: gh.state, headRefOid: gh.head, author: { login: 'dev' } }) };
  }
  if (sub.startsWith('pr view 7 --repo acme/lib --json state')) {
    leiturasDeDependencia++;
    return { ok: true, code: 0, stdout: JSON.stringify({ state: gh.dependencia }), stderr: '' };
  }
  if (/pulls\/\d+\/reviews/.test(sub)) return { ok: true, code: 0, stdout: '[]', stderr: '' };
  if (sub.includes('--json headRefOid')) return { ok: true, code: 0, stdout: gh.head, stderr: '' };
  if (sub.includes('--json state')) return { ok: true, code: 0, stdout: JSON.stringify({ state: gh.state }), stderr: '' };
  return { ok: true, code: 0, stdout: '', stderr: '' };
};

const { Engine } = await import('../server.js');
const { isolateTechnicalTool } = await import('./helpers/technical-proof.js');
isolateTechnicalTool();
const esperaProva = (await import('../lib/engine/espera-prova.js')).default;
const reviewMod = (await import('../lib/engine/review.js')).default;
const { technicalRuntime } = await import('../lib/technical-review/runtime.js');
const { technicalPublication } = await import('../lib/technical-review/publication.js');
const { technicalReport } = await import('./helpers/technical-proof.js');
const { intervaloDaProva } = await import('../lib/engine/recuperacao-prova.js');
const { VERSAO_DAS_REGRAS } = await import('../lib/technical-review/verdict.js');
const { MAX_TENTATIVAS_POR_HEAD } = await import('../lib/engine/busca-da-prova.js');
const semMesa = (await import('../lib/engine/desfecho-sem-mesa.js')).default;
const finishReal = technicalRuntime.finishTechnicalReview;
const publicationReal = technicalPublication.approvalRefusal;

after(() => {
  io.run = runReal;
  try { fs.rmSync(FAROL_HOME, { recursive: true, force: true }); } catch { /* limpeza best-effort do temporário */ }
});
beforeEach(() => {
  technicalRuntime.finishTechnicalReview = finishReal;
  technicalPublication.approvalRefusal = publicationReal;
  envios = []; leiturasDoPr = 0; leiturasDeDependencia = 0;
  gh = { state: 'OPEN', head: HEAD, updatedAt: '2026-10-17T12:00:00Z', reviewDecision: 'REVIEW_REQUIRED', reviews: [], dependencia: 'OPEN', leituraFalha: false };
});

// A política é a da conta, gravada por extenso como a tela de Contas grava, e lida pelos métodos
// reais do motor (contas-config.js), sem substituí-los.
function conta(e, politica) {
  Object.assign(e.config.conta, politica);
  return e;
}

// `politica` = [limpo, com ressalvas]
function motor(politica = ['approve', 'approve']) {
  const e = new Engine();
  e.token = 'token-falso';
  // a conta não reprova sozinha: com ela reprovando, a parte do card deste PR dita não
  // entregue (COM_DEPENDENCIA) vira REQUEST_CHANGES na hora (test/decisao-sem-mesa.test.js)
  e.config.conta = { user: 'eu', owners: ['acme'], autoReview: true, onClean: politica[0], onCaveats: politica[1], onReject: 'wait' };
  e.decisions = { pending: [], resolved: [] };
  e.salvas = 0;
  e.saveDecisions = () => { e.salvas++; };
  e.saveReReviewLaunched = () => { };
  e.pushState = () => { };
  e.refreshTokens = async () => { };
  e.writeMemory = () => { };
  e.log = () => { };
  e.toasts = [];
  e.eventos = [];
  e.on('toast', (t) => e.toasts.push(t.text));
  e.on('needs-decision', (p) => e.eventos.push(['needs-decision', p.item.key]));
  e.on('auto-approved', (p) => e.eventos.push(['auto-approved', p.result.key]));
  e.bloqueadoPorChecks = async () => ({ faltando: [] });
  return e;
}

function sessao(e, extra) {
  e.runClaudeStream = async () => ({
    text: JSON.stringify({
      protocolo: { prReviewer: 'rodou' }, ...criteriaFixture(extra?.verdict || 'approve'), analysisStatus: 'complete', verdict: 'approve', decision: 'auto_approve', cardMet: true, reasons: [],
      coverage: { total: 0, reviewed: [], missing: [] },
      payloads: { approve: { event: 'APPROVE', body: 'Leitura completa, sem bloqueios.' } },
      reportMarkdown: '# ok', ...extra,
    }),
    sessionId: 's1',
  });
}

const PR = { key: 'acme/app#1', repo: 'acme/app', number: 1, url: 'https://github.com/acme/app/pull/1', title: 'PR', author: 'dev', requested: true, account: 'eu' };
const pendente = (e) => e.decisions.pending.find((x) => x.key === PR.key);
const textos = (d) => (d.reasons || []).map((r) => r.text || r);
// lacuna que a própria sessão preenche ao revisar de novo (envelope). Desde 06/11/2026 ela não
// arma a recuperação: vira ressalva na própria rodada (test/busca-da-prova.test.js).
const SEM_PROTOCOLO = { protocolo: { prReviewer: 'pulado' } };
// o que segue exigido e se recupera no mesmo commit: o veículo da recuperação nestes testes
const INCOMPLETA = { analysisStatus: 'incomplete' };
// lacuna que só o mundo resolve (estado). Desde 17/10/2026 a dependência sozinha é ressalva;
// a lacuna é a sessão dizendo que a parte do card deste PR não foi entregue, e a dependência
// citada segue sendo lida a cada ciclo, porque ela fechar é estado novo para revisar de novo.
const COM_DEPENDENCIA = { card: 'CARD-1', cardMet: false, cardParteDestePr: false, dependenciasAbertas: ['acme/lib#7 precisa entrar antes deste PR'] };

async function revisado(e, extra) {
  sessao(e, extra);
  await e.runHeadlessReview({ ...PR });
  return pendente(e);
}

// Uma pendência de uma revisão limpa: até 17/11/2026 vinha da conta em espera (`wait`), que saiu.
// Agora vem da postagem que falhou por instabilidade, com o reenvio tirado, como a pendência
// que os casos de reconferência partem.
async function pendenteDeRevisaoLimpa(e) {
  const postar = e.postReview.bind(e);
  e.postReview = async () => ({ ok: false, attempted: true, error: 'HTTP 502: Bad Gateway' });
  const d = await revisado(e, {});
  e.postReview = postar;
  d.postRetry = null;
  return d;
}

test('mudança de regras preserva recuo, não relança fora dele e só conta a sessão que conclui', async () => {
  const e = motor();
  const d = await revisado(e, { analysisStatus: 'incomplete', decision: 'needs_decision' });
  d.esperaProva.regras = VERSAO_DAS_REGRAS - 1;
  d.esperaProva.tentativas = 4;
  const proximaEm = Date.now() + intervaloDaProva(5);
  d.esperaProva.proximaEm = proximaEm;
  assert.equal(await esperaProva.reverQuandoAProvaMudar(e), 0);
  assert.equal(d.esperaProva.proximaEm, proximaEm);
  assert.equal(d.esperaProva.tentativas, 4);
  assert.equal(d.esperaProva.regras, VERSAO_DAS_REGRAS - 1, 'não carimba prova antiga como recalculada');
  d.esperaProva.proximaEm = Date.now() - 1;
  assert.equal(await esperaProva.reverQuandoAProvaMudar(e), 1);
  assert.equal(d.esperaProva.regras, VERSAO_DAS_REGRAS);
  assert.equal(d.esperaProva.tentativas, 4, 'agendar não conta: conta a rodada que conclui (armar)');
  assert.equal(await esperaProva.reverQuandoAProvaMudar(e), 0);
  assert.deepEqual(envios, [], 'a atualização agenda análise, nunca publica evidência antiga');
  const depois = await revisado(e, { analysisStatus: 'incomplete', decision: 'needs_decision' });
  assert.equal(depois.esperaProva.tentativas, 5, 'a rodada relançada pela regra conta ao concluir, como qualquer outra');
});

test('atualização retoma uma pendência antiga uma vez, sem interromper rodada ativa ou esperar o recuo velho', async () => {
  const e = motor();
  const d = await revisado(e, { analysisStatus: 'incomplete', decision: 'needs_decision' });
  d.esperaProva.recuperacao = 1;
  d.esperaProva.proximaEm = Date.now() + intervaloDaProva(5);
  const attempts = d.esperaProva.tentativas;
  e.activeReviews.set('ativa', { keys: [PR.key] });
  assert.equal(await esperaProva.reverQuandoAProvaMudar(e), 0);
  assert.equal(d.esperaProva.recuperacao, 1);
  e.activeReviews.delete('ativa');
  assert.equal(await esperaProva.reverQuandoAProvaMudar(e), 1);
  assert.equal(d.esperaProva.recuperacao, 2);
  assert.equal(d.esperaProva.tentativas, attempts);
  assert.equal(d.blockedKind, 'stale_head');
  assert.equal(await esperaProva.reverQuandoAProvaMudar(e), 0);
  assert.equal(envios.length, 0, 'retomar não fabrica um parecer nem publica');
});

test('aprovável com análise incompleta: nada é postado, e a pendência RECUPERA A ANÁLISE, sem pedir você', async () => {
  const e = motor();
  const d = await revisado(e, INCOMPLETA);
  assert.deepEqual(envios, [], 'nenhum APPROVE com lacuna (invariante 4)');
  assert.ok(d && d.esperaProva, 'a marca durável está no decisions.json');
  assert.equal(d.esperaProva.tentativas, 0);
  assert.equal(d.esperaProva.soEnvelope, true);
  assert.ok(d.esperaProva.lacunas.includes('análise incompleta'), d.esperaProva.lacunas.join(' | '));
  assert.equal(d.reasons[0].espera, true, 'o motivo da espera é marcado, como na espera do CI');
  assert.deepEqual(e.eventos, [], 'sem needs-decision');
  assert.ok(e.toasts.some(t => /recuperação continua automaticamente/.test(t)), e.toasts.join(' | '));
  assert.equal(e.toasts.some((t) => /precisa da sua atenção/.test(t)), false);
  const tela = e.decisionForUi(d);
  assert.equal(tela.esperaProva.tentativas, 0, 'a tela sabe que é espera');
  assert.notEqual(tela.esperaProva.pedeVoce, true, 'fora de Precisa de você: a recuperação é automática');
  assert.ok(!tela.esperaProva.impedimento, 'recuperação agendada, sem impedimento');
  assert.ok(!tela.esperaProva.aguardandoCi);
  assert.equal(tela.esperaCi, undefined);
  assert.equal(e.reviewActions()[PR.key].esperaProva, true, 'o Panorama também');
});

test('recuperação entrega as 44 lacunas completas após persistir a marca, sem cortar caminhos', async () => {
  const e = motor();
  const { coverageGap } = await import('../lib/engine/file-proof.js');
  const { blocoDaTentativa } = await import('../lib/engine/busca-da-prova.js');
  const arquivos = Array.from({ length: 44 }, (_, i) => `src/components/design-system/foundations/arquivo-muito-longo-${i}.ts`);
  const result = { headSha: HEAD, verdict: 'approve', ...criteriaFixture('approve'), analysisStatus: 'complete',
    coverage: { total: 44, reviewed: arquivos, missing: [] }, diffMedido: arquivos, alcance: [],
    approvalEvidence: ['a cobertura da leitura tem 44 pendências'], technicalReview: { semDeclaracao: true } };
  const espera = esperaProva.armar(e, PR, 'prova_tecnica_incompleta', result, []);
  const marca = JSON.parse(JSON.stringify(espera.extra.esperaProva));
  assert.deepEqual(marca.pendenciasCobertura, coverageGap(result));
  e.decisions.pending = [{ key: PR.key, headSha: HEAD, esperaProva: marca }];
  const bloco = blocoDaTentativa(e, PR);
  for (const arquivo of arquivos) assert.ok(bloco.includes(arquivo), arquivo);
});

// O revisor nunca espera o CI (17/11/2026): o CI vermelho não pausa nem adia a recuperação.
test('recuperação com CI obrigatório vermelho agenda na hora, sem consultar os checks', async () => {
  const e = motor();
  const d = await revisado(e, INCOMPLETA);
  e.config.aguardarCiParaRevisar = true;
  e.bloqueadoPorChecks = async () => { throw new Error('a recuperação não consulta os checks'); };
  assert.equal(await esperaProva.reverQuandoAProvaMudar(e), 1);
  assert.equal(d.esperaProva.impedimento || '', '');
  assert.equal(d.esperaProva.tentativas, 0, 'relançar não conta: a tentativa conta quando a rodada conclui');
});

for (const headAtual of [HEAD, HEAD_NOVO]) {
test(`retomada pela fila normal substitui a recuperação sem knownHead, no head ${headAtual.slice(0, 7)}`, async () => {
  const e = motor();
  const d = await revisado(e, INCOMPLETA);
  e.processHeadless = () => {};
  await esperaProva.reverQuandoAProvaMudar(e);
  await e.launchReReviews();
  e.headlessQueue.shift();
  const marcaAnterior = d.esperaProva;
  e.prState = async () => 'OPEN';
  sessao(e, {});
  gh.head = headAtual;
  // o CI vermelho não segura a sessão nem a aprovação
  e.bloqueadoPorChecks = async () => ({ bloqueado: true, faltando: [{ nome: 'ci', estado: 'vermelho' }], verifiedHead: headAtual });
  await e.runOneHeadless({ ...PR }, 'eu');
  assert.equal(pendente(e), undefined, 'recordDecision real remove a recuperação anterior');
  assert.deepEqual(envios.map(x => [x.event, x.commit_id]), [['APPROVE', headAtual]]);
  assert.equal(marcaAnterior.tentativas, 0, 'nem o agendamento nem a rodada que aprovou consomem tentativa');
  assert.equal(await esperaProva.reverQuandoAProvaMudar(e), 0, 'não agenda outra rodada depois da aprovação');
});
}

test('a marca de espera do CI no início, gravada antes de 17/11/2026, não segura a recuperação', async () => {
  const e = motor();
  const d = await revisado(e, INCOMPLETA);
  e.processHeadless = () => {};
  d.esperaProva.aguardandoCi = true;
  assert.equal(await esperaProva.reverQuandoAProvaMudar(e), 1, 'relança no ciclo, sem olhar o CI');
  assert.equal(d.esperaProva.aguardandoCi, undefined, 'a marca antiga sai');
  await e.launchReReviews();
  assert.equal(e.headlessQueue.length, 1);
});

test('head não confirmado entra na recuperação e só publica após uma nova análise ancorada', async () => {
  const e = motor();
  gh.head = '';
  const d = await revisado(e, SEM_PROTOCOLO);
  assert.ok(d.esperaProva);
  assert.equal(d.headSha || '', '');
  assert.deepEqual(e.eventos, []);
  assert.deepEqual(envios, []);
  assert.equal(await esperaProva.reverQuandoAProvaMudar(e), 0, 'não relança sem ler o head');
  gh.head = HEAD;
  assert.equal(await esperaProva.reverQuandoAProvaMudar(e), 1);
  assert.equal(d.blockedHead, HEAD);
  assert.equal(d.headSha || '', '', 'o alvo novo não altera o commit da análise anterior');
  assert.equal(e.reReviewTargets(new Set()).length, 1);
  assert.ok(e.decisionForUi(d).esperaProva, 'a projeção segue em recuperação da análise');
  assert.notEqual(e.decisionForUi(d).esperaProva.pedeVoce, true);
  await revisado(e, {});
  assert.equal(pendente(e), undefined);
  assert.deepEqual(envios.map(x => [x.event, x.commit_id]), [['APPROVE', HEAD]]);
  assert.deepEqual(e.eventos, [['auto-approved', PR.key]]);
});

test('recuperação sem head original preserva prazo e detecta rodada órfã após reinício', async () => {
  const e = motor();
  gh.head = '';
  const d = await revisado(e, SEM_PROTOCOLO);
  delete d.esperaProva;
  gh.head = HEAD;
  assert.equal(await esperaProva.reverQuandoAProvaMudar(e), 1, 'migra a pendência antiga');
  e.reReviewLaunched[PR.key] = { head: HEAD, at: 1 };
  assert.equal(await esperaProva.reverQuandoAProvaMudar(e), 1, 'reagenda órfã mesmo sem head original');
  assert.equal(d.blockedKind, undefined);
  assert.equal(d.esperaProva.tentativas, 0, 'a rodada interrompida não gasta tentativa');
  assert.equal(d.esperaProva.interrupcoes, 1);
  assert.equal(await esperaProva.reverQuandoAProvaMudar(e), 0, 'prazo continua respeitado');
  d.esperaProva.proximaEm = Date.now() - 1;
  assert.equal(await esperaProva.reverQuandoAProvaMudar(e), 1);
  assert.equal(d.esperaProva.tentativas, 0);
  assert.equal(d.blockedHead, HEAD);
  assert.deepEqual(envios, []);
  assert.deepEqual(e.eventos, []);
});

test('pendência antiga com lista vazia não esconde a prova técnica ausente', async () => {
  const e = motor();
  const d = await revisado(e, INCOMPLETA);
  // gravada antes da marca da rodada (sem provaEsgotada), com a análise concluída
  delete d.esperaProva;
  delete d.provaEsgotada;
  delete d.technicalReview;
  d.analysisStatus = 'complete';
  d.approvalEvidence = [];
  assert.equal(await esperaProva.reverQuandoAProvaMudar(e), 1);
  assert.ok(d.esperaProva);
  assert.ok(d.esperaProva.lacunas.includes('avaliação técnica atual ausente'));
  assert.deepEqual(e.eventos, []);
  assert.deepEqual(envios, []);
  await revisado(e, {});
  assert.deepEqual(envios.map(x => x.event), ['APPROVE']);
});

test('análise incompleta se recupera mesmo com lista de lacunas vazia', async () => {
  const e = motor();
  const d = await revisado(e, { analysisStatus: 'incomplete' });
  delete d.esperaProva;
  d.approvalEvidence = [];
  assert.equal(await esperaProva.reverQuandoAProvaMudar(e), 1);
  assert.ok(d.esperaProva.lacunas.some(x => /análise incompleta/.test(x)));
  assert.deepEqual(e.eventos, []);
  assert.deepEqual(envios, []);
});

// 22/12/2026: o veredito geral `not-run` que vem só de regra sem declaração do repositório (ou
// de organização sem rodar) não é falha da avaliação. Lido como falha, a rodada sem aprovação
// virava 'envelope de publicação incompleto' e a revisão era relançada no mesmo commit até o teto.
test('armar: o not-run geral que o veredito técnico aceita não relança a revisão; outra causa relança', () => {
  const e = motor();
  const semDeclarar = { rule: 'backend.schema.one-home-per-fact', verdict: 'not-run', causa: 'sem-declaracao', materialFingerprint: '', conhecidos: 0 };
  const passou = { rule: 'fixture', verdict: 'pass' };
  const rodada = (rules) => ({ headSha: HEAD, verdict: 'request_changes', analysisStatus: 'complete', approvalEvidence: [], reasons: [],
    technicalReview: { ...technicalReport(HEAD, PR.repo), verdict: 'not-run', rules } });
  const arma = (rules) => esperaProva.armar(e, PR, 'nao_aprovavel', rodada(rules), []);
  assert.equal(arma([passou, semDeclarar]), null, 'só regra sem declaração');
  assert.equal(arma([semDeclarar]), null, 'nenhuma regra rodou');
  assert.equal(arma([passou, { rule: 'core.javascript.no-nested-ternary', verdict: 'not-run' }, semDeclarar]), null, 'junto de organização sem rodar');
  const outra = arma([passou, { rule: 'backend.input.checked-before-effect', verdict: 'not-run', causa: 'sem-avaliacao' }, semDeclarar]);
  assert.ok(outra, 'regra que não rodou por outra causa segue relançando');
  assert.deepEqual(outra.extra.esperaProva.lacunasCompletas, ['avaliação técnica inconclusiva']);
  const comErro = esperaProva.armar(e, PR, 'nao_aprovavel', { ...rodada([passou, semDeclarar]),
    technicalReview: { ...rodada([passou, semDeclarar]).technicalReview, error: 'comparação com a dívida anterior não comprovada' } }, []);
  assert.ok(comErro, 'erro no relatório segue falha da avaliação');
});

test('armar: só prova_tecnica_incompleta, sem violação confirmada, com a política aprovando', () => {
  const e = motor();
  const base = { headSha: HEAD, approvalEvidence: ['protocolo de revisão não comprovado'], reasons: [] };
  assert.ok(esperaProva.armar(e, PR, 'prova_tecnica_incompleta', base, []));
  assert.equal(esperaProva.armar(e, PR, 'politica', base, []), null);
  // decisão do dono de 19/10/2026: defeito do PR não é recuperação (o desfecho pede mudanças ou a mesa decide)
  assert.equal(esperaProva.armar(e, PR, 'prova_tecnica_incompleta', { ...base, approvalEvidence: ['violação técnica confirmada'] }, []), null, 'violação não arma recuo');
  assert.ok(esperaProva.armar(e, PR, 'prova_tecnica_incompleta', { ...base, headSha: '' }, []), 'a recuperação consulta o head antes de relançar');
  assert.equal(esperaProva.armar(e, { ...PR, url: '' }, 'prova_tecnica_incompleta', { ...base, headSha: '' }, []), null, 'sem head nem endereço não há alvo verificável');
  assert.ok(esperaProva.armar(e, PR, 'prova_tecnica_incompleta', { ...base, technicalRecheck: true }, []));
  assert.ok(esperaProva.armar(motor(['approve', 'wait']), PR, 'prova_tecnica_incompleta', base, [{ text: 'ressalva', kind: 'content' }]), 'a análise precisa terminar antes de classificar a publicação');
  // o revisor nunca espera o CI (17/11/2026): motivo do CI não arma espera nenhuma no funil
  assert.equal(esperaProva.armarEspera(e, PR, 'ci_em_andamento', { checksObrigatorios: [] }, []), null, 'o funil não arma espera do CI');
});

test('ciclo: commit novo larga a espera e carimba stale_head', async () => {
  const e = motor();
  await revisado(e, INCOMPLETA);
  gh.head = HEAD_NOVO;
  assert.equal(await esperaProva.reverQuandoAProvaMudar(e), 1);
  const d = pendente(e);
  assert.equal(d.blockedKind, 'stale_head');
  assert.equal(d.blockedHead, HEAD_NOVO);
  assert.equal(d.esperaProva, null, 'a espera foi largada: quem age é o round do commit novo');
  assert.equal(d.reasons.some((r) => r && r.espera === true), false);
  assert.match(textos(d)[0], /commit novo/);
  assert.deepEqual(envios, []);
  assert.deepEqual(e.eventos, []);
});

// Revisão do Codex no PR #245 (17/10/2026): três furos, cada um provado aqui antes da correção.

test('execução estacionada por falha transitória é reagendada sem decisão manual', async () => {
  const e = motor();
  await revisado(e, INCOMPLETA);
  await esperaProva.reverQuandoAProvaMudar(e);
  e.autoReviewParked.add(PR.key);
  e.parkedMotivos = { [PR.key]: { tipo: 'falha', motivo: 'saiu com código 1' } };
  await esperaProva.reverQuandoAProvaMudar(e);
  const d = pendente(e);
  assert.ok(d.esperaProva.proximaEm > Date.now());
  assert.equal(d.blockedKind, undefined);
  assert.deepEqual(e.eventos, []);
  const tela = e.decisionForUi(d);
  assert.equal(tela.esperaProva.proximaEm, d.esperaProva.proximaEm, 'a projeção leva a hora da próxima tentativa');
  assert.ok(tela.esperaProva.proximaEm > Date.now());
  assert.notEqual(tela.esperaProva.pedeVoce, true, 'reagendada sem decisão manual');
  assert.equal(await esperaProva.reverQuandoAProvaMudar(e), 0, 'não relança antes da hora');
  d.esperaProva.proximaEm = Date.now() - 1;
  assert.equal(await esperaProva.reverQuandoAProvaMudar(e), 1);
  assert.equal(e.autoReviewParked.has(PR.key), false);
});

test('execução órfã é reagendada, sobrevive ao reinício e conclui sem clique', async () => {
  const e = motor();
  await revisado(e, INCOMPLETA);
  await esperaProva.reverQuandoAProvaMudar(e);
  e.reReviewLaunched[PR.key] = { head: HEAD, at: Date.now() - 3600 * 1000 };
  await esperaProva.reverQuandoAProvaMudar(e);
  assert.ok(pendente(e).esperaProva);
  assert.deepEqual(e.eventos, []);
  e.decisions = JSON.parse(JSON.stringify(e.decisions));
  assert.equal(await esperaProva.reverQuandoAProvaMudar(e), 0);
  pendente(e).esperaProva.proximaEm = Date.now() - 1;
  assert.equal(await esperaProva.reverQuandoAProvaMudar(e), 1);
  assert.equal(reviewMod.explicaReRound(e, PR, new Set()).estado, 'relanca');
  await revisado(e, {});
  assert.equal(pendente(e), undefined);
  assert.equal(envios.length, 1);
  assert.equal(envios[0].event, 'APPROVE');
  assert.equal(e.eventos.some(x => x[0] === 'needs-decision'), false);
});

// Pedido do dono de 22/12/2026: a rodada concluída que volta incompleta relança na hora, em toda
// tentativa até o teto por commit. O recuo crescente fica só para o que é de ambiente.
test('recuo só pelas interrupções: 15 minutos, dobrando até seis horas', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7, 999].map(n => intervaloDaProva(n) / 60_000), [0, 15, 30, 60, 120, 240, 360, 360, 360]);
});

test('rodada concluída que volta incompleta relança na hora em toda tentativa, até o teto do commit', async () => {
  const e = motor();
  let d = await revisado(e, INCOMPLETA);
  let relancadas = 0;
  while (d && relancadas < 2 * MAX_TENTATIVAS_POR_HEAD) {
    assert.ok(d.esperaProva.proximaEm <= Date.now(), `depois de ${relancadas} rodada(s) complementar(es) não há recuo`);
    assert.equal(d.esperaProva.tentativas, relancadas, 'só a rodada que conclui conta');
    assert.equal(await esperaProva.reverQuandoAProvaMudar(e), 1, 'o ciclo seguinte relança, sem esperar');
    assert.equal(reviewMod.explicaReRound(e, PR, new Set()).estado, 'relanca');
    assert.deepEqual(envios, [], 'antes do teto a análise incompleta não vira ressalva nem parecer');
    relancadas++;
    d = await revisado(e, INCOMPLETA);
  }
  assert.equal(relancadas, MAX_TENTATIVAS_POR_HEAD, 'o teto por commit não mudou');
  assert.equal(pendente(e), undefined, 'no teto a análise incompleta vira ressalva e o parecer sai');
  assert.deepEqual(envios.map(x => x.event), ['APPROVE']);
});

test('rodada que conclui depois de interrupções relança na hora; a interrupção seguinte recua mais', async () => {
  const e = motor();
  const d = await revisado(e, INCOMPLETA);
  await esperaProva.reverQuandoAProvaMudar(e);
  e.reReviewLaunched[PR.key] = { head: HEAD, at: 1 };
  assert.equal(await esperaProva.reverQuandoAProvaMudar(e), 1, 'a rodada órfã é reagendada');
  assert.equal(d.esperaProva.interrupcoes, 1);
  const espera1 = d.esperaProva.proximaEm - Date.now();
  assert.ok(espera1 > 14 * 60_000 && espera1 <= 15 * 60_000, 'a interrupção recua 15 minutos');
  const depois = await revisado(e, INCOMPLETA);
  assert.equal(depois.esperaProva.interrupcoes, 1, 'a contagem das interrupções do commit continua');
  assert.ok(depois.esperaProva.proximaEm <= Date.now(), 'a sessão concluiu: o ambiente voltou, e a lacuna de análise não espera');
  await esperaProva.reverQuandoAProvaMudar(e);
  e.reReviewLaunched[PR.key] = { head: HEAD, at: 1 };
  assert.equal(await esperaProva.reverQuandoAProvaMudar(e), 1);
  assert.equal(depois.esperaProva.interrupcoes, 2);
  const espera2 = depois.esperaProva.proximaEm - Date.now();
  assert.ok(espera2 > 29 * 60_000 && espera2 <= 30 * 60_000, 'a segunda interrupção recua 30 minutos');
});

// 23/12/2026, sustainability-trails#65 (motor 3.2.2): com a aquisição Git do repositório presa, a
// avaliação técnica não rodou em nenhuma rodada, a sessão concluiu com análise incompleta e o
// relançamento na hora gastou 6 sessões em 36 minutos por commit; no teto saiu APPROVE com ressalva.
const NAO_RODOU = { schema: 1, verdict: 'not-run', failure: 'material', error: 'Término de processo Git anterior não confirmado; nova aquisição adiada.' };
const passarORecuo = async (e, d) => { d.esperaProva.proximaEm = Date.now() - 1; return esperaProva.reverQuandoAProvaMudar(e); };
const minutosAte = (d) => (d.esperaProva.proximaEm - Date.now()) / 60_000;

test('avaliação técnica que não rodou por ambiente é interrupção: recua e não gasta o teto do commit', async () => {
  const e = motor();
  technicalRuntime.finishTechnicalReview = async () => NAO_RODOU;
  let d = await revisado(e, INCOMPLETA);
  assert.equal(d.esperaProva.interrupcoes, 1, 'a rodada sem avaliação técnica por ambiente conta como interrupção');
  assert.ok(minutosAte(d) > 14 && minutosAte(d) <= 15, 'a primeira recua 15 minutos');
  assert.equal(await esperaProva.reverQuandoAProvaMudar(e), 0, 'dentro do recuo nada relança');
  for (const [interrupcoes, minutos] of [[2, 30], [3, 60], [4, 120]]) {
    assert.equal(await passarORecuo(e, d), 1, 'passado o recuo, relança sozinho');
    d = await revisado(e, INCOMPLETA);
    assert.equal(d.esperaProva.interrupcoes, interrupcoes);
    assert.equal(d.esperaProva.tentativas, 0, 'rodada sem avaliação técnica por ambiente não é rodada de análise');
    assert.ok(minutosAte(d) > minutos - 1 && minutosAte(d) <= minutos, `o recuo dobra: ${minutos} minutos`);
  }
  assert.deepEqual(envios, [], 'nada é publicado enquanto o ambiente não deixa avaliar');
  // o ambiente voltou e a sessão ainda não fechou a análise: é lacuna de análise, relança na hora
  technicalRuntime.finishTechnicalReview = finishReal;
  assert.equal(await passarORecuo(e, d), 1);
  d = await revisado(e, INCOMPLETA);
  assert.equal(d.esperaProva.tentativas, 1, 'a rodada de análise de verdade conta');
  assert.equal(d.esperaProva.interrupcoes, 4);
  assert.ok(d.esperaProva.proximaEm <= Date.now(), 'lacuna de análise segue sem recuo');
});

test('ambiente que não volta: as rodadas param no teto conjunto de sessões e sai o comentário neutro, nunca aprovação', async () => {
  const e = motor();
  technicalRuntime.finishTechnicalReview = async () => NAO_RODOU;
  let d = await revisado(e, INCOMPLETA), sessoes = 0;
  while (d?.esperaProva && sessoes < 2 * MAX_TENTATIVAS_POR_HEAD) {
    await passarORecuo(e, d);
    if (!pendente(e)?.esperaProva || pendente(e).blockedKind !== 'stale_head') break;
    sessoes++;
    d = await revisado(e, INCOMPLETA);
  }
  assert.equal(sessoes, MAX_TENTATIVAS_POR_HEAD, 'o teto próprio das rodadas de ambiente segura os relançamentos');
  assert.deepEqual(envios.map(x => x.event), ['COMMENT'], 'sem avaliação técnica por ambiente sai só o comentário neutro');
  assert.equal(pendente(e), undefined, 'a pendência é encerrada');
  assert.equal(semMesa.sessoesExtras(e, PR.key, HEAD), 0, 'rodada de ambiente não gasta o teto conjunto de sessões do commit');
});

// Revisão de 23/12/2026: o teto do commit tinha duas contas. A busca da prova somava a rodada de
// ambiente e, com cinco rodadas de análise antes, dispensava a análise incompleta como ressalva:
// saía APPROVE sem avaliação técnica nenhuma, e a espera (que não soma) nem era armada.
test('rodada de ambiente depois de cinco rodadas de análise não chega ao teto: recua, sem aprovação', async () => {
  const e = motor();
  let d = await revisado(e, INCOMPLETA);
  for (let n = 1; n < MAX_TENTATIVAS_POR_HEAD; n++) {
    await esperaProva.reverQuandoAProvaMudar(e);
    d = await revisado(e, INCOMPLETA);
  }
  assert.equal(d.esperaProva.tentativas, MAX_TENTATIVAS_POR_HEAD - 1);
  technicalRuntime.finishTechnicalReview = async () => NAO_RODOU;
  await esperaProva.reverQuandoAProvaMudar(e);
  d = await revisado(e, INCOMPLETA);
  assert.deepEqual(envios, [], 'a rodada sem avaliação técnica por ambiente não vira ressalva do teto');
  assert.equal(d.esperaProva.tentativas, MAX_TENTATIVAS_POR_HEAD - 1, 'ela não soma no teto do commit');
  assert.equal(d.esperaProva.interrupcoes, 1);
  assert.notEqual(d.provaNoTeto, true);
  assert.ok(minutosAte(d) > 14 && minutosAte(d) <= 15, 'e recua como interrupção');
  // o ambiente voltou: a sexta rodada de análise é a do teto, com a ressalva de sempre
  technicalRuntime.finishTechnicalReview = finishReal;
  assert.equal(await passarORecuo(e, d), 1);
  await revisado(e, INCOMPLETA);
  assert.equal(pendente(e), undefined);
  assert.deepEqual(envios.map(x => x.event), ['APPROVE']);
});

test('rodadas de ambiente antes da análise não tiram rodada de análise do commit: as 6 seguem e o teto sai em ressalva', async () => {
  const e = motor();
  technicalRuntime.finishTechnicalReview = async () => NAO_RODOU;
  let d = await revisado(e, INCOMPLETA);
  for (let n = 0; n < 2; n++) { assert.equal(await passarORecuo(e, d), 1); d = await revisado(e, INCOMPLETA); }
  assert.equal(d.esperaProva.interrupcoes, 3);
  technicalRuntime.finishTechnicalReview = finishReal;
  let analises = 0;
  while (d?.esperaProva && analises < 2 * MAX_TENTATIVAS_POR_HEAD) {
    assert.equal(await passarORecuo(e, d), 1, `relança depois de ${analises} rodada(s) de análise`);
    analises++;
    d = await revisado(e, INCOMPLETA);
    if (d) assert.equal(d.esperaProva.tentativas, analises);
  }
  assert.equal(analises, MAX_TENTATIVAS_POR_HEAD, 'as rodadas de ambiente não gastaram rodada de análise');
  assert.equal(pendente(e), undefined);
  assert.deepEqual(envios.map(x => x.event), ['APPROVE'], 'no teto de análise, a ressalva de sempre');
});

test('sessão que cai depois de uma rodada de ambiente volta a contar no teto conjunto', async () => {
  const e = motor();
  technicalRuntime.finishTechnicalReview = async () => NAO_RODOU;
  const d = await revisado(e, INCOMPLETA);
  assert.equal(await passarORecuo(e, d), 1);
  assert.equal(semMesa.sessoesExtras(e, PR.key, HEAD), 0, 'o relançamento da rodada de ambiente não conta');
  // a sessão relançada não concluiu: rodada órfã, reagendada como interrupção de execução
  e.reReviewLaunched[PR.key] = { head: HEAD, at: 1 };
  assert.equal(await esperaProva.reverQuandoAProvaMudar(e), 1);
  assert.equal(await passarORecuo(e, d), 1);
  assert.equal(semMesa.sessoesExtras(e, PR.key, HEAD), 1, 'a isenção vale só para o relançamento que a rodada de ambiente pediu');
});

test('armar: só a falha de ambiente da avaliação técnica recua; declaração, sem declaração e lacuna de análise não', () => {
  const e = motor();
  const rodada = (technicalReview) => ({ headSha: HEAD, verdict: 'approve', analysisStatus: 'incomplete', approvalEvidence: [], reasons: [], technicalReview });
  const marca = (technicalReview) => esperaProva.armar(e, PR, 'analise_incompleta', rodada(technicalReview), []).extra.esperaProva;
  for (const failure of ['profile', 'tool', 'target', 'material', 'objections', 'assessment']) {
    const m = marca({ schema: 1, verdict: 'not-run', failure, error: 'x', assessmentIssues: [] });
    assert.equal(m.interrupcoes, 1, failure);
    assert.ok(m.proximaEm - Date.now() > 14 * 60_000, `${failure} recua`);
  }
  for (const [nome, report] of [
    // a sessão entregou a avaliação fora do formato: o ambiente está são, é lacuna de análise
    ['avaliação entregue em formato inválido', { schema: 1, verdict: 'not-run', failure: 'assessment', error: 'formato das avaliações técnicas inválido', assessmentIssues: ['technicalAssessments[0]: ruleVersion ausente'] }],
    ['falha de declaração', { schema: 1, verdict: 'not-run', failure: 'declaration', error: 'x' }],
    ['repositório sem declaração', { schema: 1, verdict: 'not-run', error: 'x', semDeclaracao: true }],
    ['avaliação que rodou', technicalReport(HEAD, PR.repo)],
  ]) {
    const m = marca(report);
    assert.equal(m.interrupcoes, 0, nome);
    assert.ok(m.proximaEm <= Date.now(), `${nome} segue sem recuo`);
  }
});

test('análise incompleta por falha do verificador se recupera e aprova sem decisão humana', async () => {
  const e = motor();
  technicalRuntime.finishTechnicalReview = async () => ({ schema: 1, verdict: 'not-run', failure: 'assessment', error: 'detalhe privado' });
  const d = await revisado(e, { analysisStatus: 'incomplete' });
  assert.ok(d.esperaProva);
  assert.deepEqual(e.eventos, []);
  assert.deepEqual(envios, []);
  assert.match(e.decisionForUi(d).technical.message, /execução.*não concluiu/);
  assert.doesNotMatch(e.decisionForUi(d).technical.message, /detalhe privado/);
  await esperaProva.reverQuandoAProvaMudar(e);
  technicalRuntime.finishTechnicalReview = finishReal;
  await revisado(e, {});
  assert.equal(pendente(e), undefined);
  assert.equal(envios.length, 1);
  assert.equal(envios[0].event, 'APPROVE');
  assert.equal(e.eventos.some(x => x[0] === 'needs-decision'), false);
});

test('análise parcial com avaliação técnica executada também é concluída automaticamente', async () => {
  const e = motor(['approve', 'wait']);
  const d = await revisado(e, { analysisStatus: 'incomplete' });
  assert.ok(d.esperaProva, 'falha de execução não deve ser confundida com ressalva do código');
  assert.deepEqual(envios, []);
  assert.deepEqual(e.eventos, []);
  await esperaProva.reverQuandoAProvaMudar(e);
  await revisado(e, {});
  assert.equal(envios.length, 1);
  assert.equal(pendente(e), undefined);
});

// Decisão sem mesa (v2.73.2) com a do dono de 19/10/2026: o achado confirmado vira pedido de
// mudanças na hora, com o texto que a revisão escreveu, sem nada do catálogo privado.
test('achado confirmado se transforma em pedido de mudanças fundamentado, sem recuo', async () => {
  const e = motor();
  conta(e, { onReject: 'request_changes' });
  technicalRuntime.finishTechnicalReview = async ctx => ({ ...technicalReport(ctx.head, ctx.repo), verdict: 'fail', rules: [{ rule: 'privada', verdict: 'fail' }] });
  await revisado(e, { payloads: {
    approve: { event: 'APPROVE', body: 'Leitura completa, sem bloqueios.' },
    request_changes: { event: 'REQUEST_CHANGES', body: 'A remoção da validação permite gravar valores inválidos. Preserve a validação antes da gravação.' } } });
  assert.equal(pendente(e), undefined);
  assert.equal(envios.length, 1);
  assert.equal(envios[0].event, 'REQUEST_CHANGES');
  assert.doesNotMatch(envios[0].body, /privada/);
  assert.deepEqual(e.eventos, []);
});

test('recusa técnica durante a publicação entra na recuperação única e não publica', async () => {
  const e = motor();
  technicalPublication.approvalRefusal = async () => ({ ok: false, attempted: false, blocked: 'technical_review', error: 'a base mudou depois da avaliação técnica', needsReview: true });
  const d = await revisado(e, {});
  assert.ok(d.esperaProva);
  assert.equal(d.technicalRecheck, false);
  assert.deepEqual(envios, []);
  assert.deepEqual(e.eventos, []);
  await esperaProva.reverQuandoAProvaMudar(e);
  technicalPublication.approvalRefusal = publicationReal;
  await revisado(e, {});
  assert.equal(pendente(e), undefined);
  assert.equal(envios.length, 1);
});

for (const origem of ['fila', 'sessao', 'retry']) {
  test(`reconferência em ${origem} preserva a substituição da decisão antiga`, async () => {
    const e = motor();
    const d = await pendenteDeRevisaoLimpa(e);
    d.technicalRecheck = false;
    d.blockedKind = 'technical_recheck';
    if (origem === 'fila') e.headlessQueue.push(PR);
    if (origem === 'sessao') e.activeReviews.set('outra', { keys: [PR.key] });
    if (origem === 'retry') e.retryAfterNet.set(PR.key, { at: Date.now() });
    assert.equal(await esperaProva.reverQuandoAProvaMudar(e), 0);
    assert.equal(d.blockedKind, 'technical_recheck');
    assert.ok(d.esperaProva, 'a recuperação acompanha a rodada já aceita sem lançar outra');
    e.headlessQueue = [];
    e.activeReviews.clear();
    e.retryAfterNet.clear();
    conta(e, { onClean: 'approve', onCaveats: 'approve' });
    await revisado(e, {});
    assert.equal(pendente(e), undefined, 'a nova decisão substitui a antiga');
    assert.ok(decisoesResolvidas(e).some(x => x.id === d.id && x.status === 'superseded'));
    assert.equal(envios.length, 1);
    assert.equal(await esperaProva.reverQuandoAProvaMudar(e), 0, 'não inicia outra rodada órfã');
  });
}

test('sessão aparece durante a recuperação e ainda substitui a decisão anterior', async () => {
  const e = motor();
  const d = await pendenteDeRevisaoLimpa(e);
  d.technicalRecheck = false;
  d.blockedKind = 'technical_recheck';
  const recuperando = esperaProva.reverQuandoAProvaMudar(e);
  // A preparação já saiu da fila; a sessão torna-se visível durante o await da recuperação.
  e.activeReviews.set('preparando', { keys: [PR.key] });
  assert.equal(await recuperando, 0);
  e.activeReviews.clear();
  conta(e, { onClean: 'approve', onCaveats: 'approve' });
  await revisado(e, {});
  assert.equal(pendente(e), undefined, 'a sessão em preparação precisa substituir a decisão antiga');
  assert.ok(decisoesResolvidas(e).some(x => x.id === d.id && x.status === 'superseded'));
  assert.equal(envios.length, 1);
});

test('falha de rede sem reconferência mantém o reenvio e não inicia análise nova', async () => {
  const e = motor();
  const d = await pendenteDeRevisaoLimpa(e);
  d.postRetry = { event: 'approve', attempts: 1 };
  assert.equal(await esperaProva.reverQuandoAProvaMudar(e), 0);
  assert.deepEqual(d.postRetry, { event: 'approve', attempts: 1 });
  assert.equal(d.esperaProva, undefined);
  assert.deepEqual(envios, []);
});

for (const retry of [null, { event: 'approve', attempts: 3, exhausted: true }]) {
  test(`reconferência consumida pela fila retoma após reinício, com retry ${retry ? 'esgotado' : 'ausente'}`, async () => {
    const e = motor();
    const d = await pendenteDeRevisaoLimpa(e);
    d.technicalRecheck = false;
    d.blockedKind = 'technical_recheck';
    d.postRetry = retry;
    e.decisions = JSON.parse(JSON.stringify(e.decisions));
    e.eventos = [];
    const tela = e.decisionForUi(pendente(e));
    assert.equal(tela.technical.state, 'pending', 'a prova anterior não continua verde');
    assert.equal(tela.blockedKind, 'technical_recheck', 'a projeção diz que é reconferência: clicar de novo não publica a análise antiga');
    assert.equal(await esperaProva.reverQuandoAProvaMudar(e), 1);
    assert.ok(pendente(e).esperaProva, 'o motivo durável recupera a marca já consumida pela fila');
    assert.equal(pendente(e).postRetry, null, 'a reconferência substitui o reenvio do texto antigo');
    assert.deepEqual(envios, []);
    await revisado(e, {});
    assert.equal(pendente(e), undefined);
    assert.equal(envios.length, 1, 'só a nova análise pode produzir a aprovação');
  });
}

test('pendência antiga esgotada volta à recuperação sem perder o bloqueio técnico', async () => {
  const e = motor();
  const d = await revisado(e, INCOMPLETA);
  delete d.esperaProva;
  d.provaEsgotada = true;
  e.decisions = JSON.parse(JSON.stringify(e.decisions));
  assert.equal(await esperaProva.reverQuandoAProvaMudar(e), 1);
  assert.ok(pendente(e).esperaProva);
  assert.equal(pendente(e).blockedKind, 'stale_head');
  assert.deepEqual(envios, []);
  assert.deepEqual(e.eventos, []);
});

// 17/11/2026 (o revisor nunca espera decisão de gente): o cancelamento explícito encerra a
// recuperação sem postar; ninguém mais vai mover esta pendência.
test('cancelamento explícito encerra a recuperação sem postar e sem pendência', async () => {
  const e = motor();
  await revisado(e, INCOMPLETA);
  e.autoReviewParked.add(PR.key);
  e.parkedMotivos[PR.key] = { tipo: 'cancelado', motivo: 'cancelada por você' };
  assert.equal(await esperaProva.reverQuandoAProvaMudar(e), 1);
  assert.equal(e.autoReviewParked.has(PR.key), true, 'o cancelamento não é desfeito');
  assert.equal(pendente(e), undefined);
  assert.equal(decisoesResolvidas(e).find((x) => x.key === PR.key).status, 'not_posted', 'o cancelamento encerra sem postar e sem relançar');
  assert.deepEqual(envios, []);
  assert.deepEqual(e.eventos, []);
});

test('autenticação vencida pausa a execução e segue recuperável após restabelecer o perfil', async () => {
  const e = motor();
  const d = await revisado(e, INCOMPLETA);
  e.autoReviewParked.add(PR.key);
  e.parkedMotivos[PR.key] = { tipo: 'falha', motivo: 'OAuth access token has expired' };
  assert.equal(await esperaProva.reverQuandoAProvaMudar(e), 0);
  assert.match(d.esperaProva.impedimento, /OAuth|login/);
  e.autoReviewParked.delete(PR.key); // O fluxo de login existente libera o estacionamento.
  assert.equal(await esperaProva.reverQuandoAProvaMudar(e), 1);
  assert.equal(d.esperaProva.impedimento, '');
  assert.deepEqual(e.eventos, [], 'a pausa pelo login não pede ninguém: segue sozinha quando o login volta');
});

test('fila, sessão e retry existentes impedem uma recuperação concorrente', async () => {
  for (const origem of ['fila', 'sessao', 'retry']) {
    const e = motor();
    await revisado(e, INCOMPLETA);
    if (origem === 'fila') e.headlessQueue.push(PR);
    if (origem === 'sessao') e.activeReviews.set('outra', { keys: [PR.key] });
    if (origem === 'retry') e.retryAfterNet.set(PR.key, { at: Date.now() });
    assert.equal(await esperaProva.reverQuandoAProvaMudar(e), 0, origem);
    assert.equal(pendente(e).esperaProva.tentativas, 0);
    assert.deepEqual(envios, []);
  }
});

// Automação desligada para o PR (17/11/2026): a recuperação encerra sem postar, porque o
// monitoramento desse PR está desligado e ninguém mais vai mover a pendência.
test('automação desligada: a recuperação encerra sem postar e sem pendência', async () => {
  const e = motor();
  const antes = await revisado(e, INCOMPLETA);
  assert.match(antes.reasons[0].text, /concluo a revisão sozinho/, 'com a automação ligada a promessa vale');
  conta(e, { autoReview: false });
  assert.equal(await esperaProva.reverQuandoAProvaMudar(e), 1);
  assert.equal(pendente(e), undefined);
  const r = decisoesResolvidas(e).find((x) => x.key === PR.key);
  assert.equal(r.status, 'not_posted');
  assert.equal(r.action, 'skip');
  assert.deepEqual(envios, []);
  assert.deepEqual(e.eventos, []);
});

test('revisão que termina com a automação já desligada nasce pausada, sem promessa no card nem no aviso', async () => {
  const e = motor();
  conta(e, { autoReview: false });
  const d = await revisado(e, INCOMPLETA);
  assert.match(d.esperaProva.impedimento, /desativada/);
  assert.doesNotMatch(d.reasons[0].text, /sozinho/);
  const avisos = e.toasts.join(' | ');
  assert.match(avisos, /desativada/);
  assert.doesNotMatch(avisos, /continua automaticamente/);
});

test('pendência com caminho protegido não rearma na varredura: segue com a pessoa, sem nova sessão', async () => {
  const e = motor();
  const d = await revisado(e, INCOMPLETA);
  delete d.esperaProva;
  d.analysisStatus = 'incomplete';
  d.inventarioDiff = { status: 'complete', files: [{ path: 'secrets/a.json' }] };
  d.reasons = [{ text: 'decisão da pessoa', kind: 'gate' }];
  assert.equal(await esperaProva.reverQuandoAProvaMudar(e), 0);
  assert.equal(d.esperaProva, undefined);
  assert.deepEqual(d.reasons, [{ text: 'decisão da pessoa', kind: 'gate' }]);
  d.inventarioDiff = { status: 'complete', files: [{ path: 'src/a.js' }] };
  await esperaProva.reverQuandoAProvaMudar(e);
  assert.ok(d.esperaProva, 'sem caminho protegido a mesma pendência volta a recuperar');
});

test('clique avulso e PR da própria conta não ganham recuperação com publicação automática', () => {
  const e = motor();
  const r = { headSha: HEAD, approvalEvidence: ['avaliação técnica atual ausente'] };
  assert.equal(esperaProva.armar(e, { ...PR, requested: false }, 'prova_tecnica_incompleta', r, []), null);
  assert.equal(esperaProva.armar(e, { ...PR, author: 'eu' }, 'prova_tecnica_incompleta', r, []), null);
});

test('reprovação automática também recupera a análise', async () => {
  const e = motor();
  conta(e, { onReject: 'request_changes' });
  const d = await revisado(e, INCOMPLETA);
  assert.ok(d.esperaProva);
  assert.deepEqual(e.eventos, []);
  await esperaProva.reverQuandoAProvaMudar(e);
  await revisado(e, { verdict: 'request_changes', payloads: { request_changes: { event: 'REQUEST_CHANGES', body: 'A alteração remove a validação antes da gravação. Preserve essa validação.' } } });
  assert.equal(envios.length, 1);
  assert.equal(envios[0].event, 'REQUEST_CHANGES');
  assert.equal(pendente(e), undefined);
});

