// A rodada complementar não refaz a avaliação técnica que o audit já aceitou no mesmo commit
// (pedido do dono de 22/12/2026): o motor a reapresenta ao audit e a sessão entrega só as que
// faltam. O que não confere pelas identidades medidas não é reaproveitado, e a sessão refaz.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { envGitLimpo } from './helpers/git-limpo.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'farol-avaliacoes-aceitas-'));
process.env.FAROL_HOME = path.join(root, 'home');
const { TOOL } = await import('../lib/technical-review/verdict.js');
const { reaproveitaveis, guardarAceitas, juntar, arquivoDasAceitas, podarAceitas } = await import('../lib/technical-review/avaliacoes-aceitas.js');
const { technicalPrompt } = await import('../lib/technical-review/prompt.js');
const { finishTechnicalReview, prepareTechnicalReview, audit, anexarReaproveitadas } = await import('../lib/technical-review/runtime.js');
const { raizDoPacote } = await import('../lib/technical-review/toolchain.js');
const { PROFILE_FILE, profileFor } = await import('../lib/technical-review/profiles.js');
const { default: io } = await import('../lib/io.js');
after(() => fs.rmSync(root, { recursive: true, force: true }));

const HEAD = 'a'.repeat(40);
const BASE = 'b'.repeat(40);
const PR = 'org/repo#7';
const regra = (rule, extra = {}) => ({ rule, type: 'judgment', verdict: 'not-run', causa: 'sem-avaliacao', materialFingerprint: `fp-${rule}`, ruleVersion: '0.1.0', ...extra });
const avaliacao = (rule, extra = {}) => ({ schemaVersion: 2, repositoryId: 'org/repo', rule, ruleVersion: '0.1.0', materialFingerprint: `fp-${rule}`,
  head: HEAD, verdict: 'conforme', confidence: 'alta', evidence: [{ file: 'a.js', line: 1, observation: 'lido' }], rationale: 'lido', author: 'sessão', date: '2026-12-22', ...extra });
// o snapshot das objeções como o reviews.js o entrega: a lista das de pessoa não é enumerável
const objecoes = (lista = []) => Object.defineProperties({ reviews: [], comments: [], fingerprint: 'humano' }, { objecoes: { value: lista, enumerable: false } });
function contexto(rules, extra = {}) {
  return { repo: 'org/repo', base: BASE, head: HEAD, toolHome: '/tmp/ferramenta', snapshot: '/tmp/copia', chaveDoPr: PR,
    profile: { fingerprint: 'perfil-1', baselines: [] }, objections: objecoes(),
    initial: { catalogFingerprint: 'catalogo-1', rules, findings: [], excerpt: 'regras' }, ...extra };
}
const relatorio = (rules, extra = {}) => ({ schema: 1, version: TOOL.version, toolCommit: TOOL.commit, repo: 'org/repo', base: BASE, head: HEAD,
  profile: 'perfil-1', catalogFingerprint: 'catalogo-1', verdict: 'not-run', rules, findings: [], ...extra });

test('guarda só a avaliação que o audit deu como atendida, e a devolve na mesma identidade', () => {
  const ctx = contexto([regra('core.a'), regra('core.b'), regra('core.c')], { chaveDoPr: 'org/repo#1' });
  guardarAceitas(ctx, [avaliacao('core.a'), avaliacao('core.b', { verdict: 'nao-avaliado' }), avaliacao('core.c', { verdict: 'violacao' })],
    relatorio([{ rule: 'core.a', verdict: 'pass' }, { rule: 'core.b', verdict: 'not-run', causa: 'avaliacao-nao-autoriza' }, { rule: 'core.c', verdict: 'fail' }]));
  assert.deepEqual(reaproveitaveis(ctx).map(a => [a.rule, a.verdict]), [['core.a', 'conforme']],
    'a que o audit não aceitou (not-run) e a de violação ficam de fora: a sessão as recebe de novo como pergunta');
});

// A rodada complementar de uma violação existe para a sessão escrever o pedido de mudanças dela
// (texto incoerente com a violação aceita): a regra tem de voltar como pergunta inteira.
test('violação aceita com texto incoerente: a rodada complementar ainda recebe a regra', () => {
  const ctx = contexto([regra('core.a'), regra('core.v')], { chaveDoPr: 'org/repo#20' });
  guardarAceitas(ctx, [avaliacao('core.a'), avaliacao('core.v', { verdict: 'violacao' })],
    relatorio([{ rule: 'core.a', verdict: 'pass' }, { rule: 'core.v', verdict: 'fail' }], { verdict: 'fail' }));
  const e = motor([{ ...espera, key: 'org/repo#20' }]);
  const complementar = anexarReaproveitadas(e, { key: 'org/repo#20', repo: 'org/repo' }, ctx, 's1');
  assert.deepEqual(complementar.reaproveitadas.map(a => a.rule), ['core.a']);
  const p = technicalPrompt(complementar);
  const perguntas = p.slice(p.indexOf('As identidades abaixo foram medidas pelo engine:'), p.indexOf('Avaliações técnicas já aceitas'));
  assert.match(perguntas, /core\.v/, 'a regra violada volta como pergunta');
  const bloco = p.slice(p.indexOf('Avaliações técnicas já aceitas'), p.indexOf('Achados automáticos já confirmados'));
  assert.doesNotMatch(bloco, /core\.v/, 'e não entra na lista do que não é para refazer');
  // arquivo de antes desta regra, com a violação guardada: também não volta
  const arquivo = arquivoDasAceitas('org/repo#20');
  const guardado = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
  fs.writeFileSync(arquivo, JSON.stringify({ ...guardado, assessments: [...guardado.assessments, avaliacao('core.v', { verdict: 'violacao' })] }));
  assert.deepEqual(reaproveitaveis(ctx).map(a => a.rule), ['core.a']);
});

test('identidade que não confere não reaproveita: head, base, declaração, catálogo, ferramenta, material e versão da regra', () => {
  const ctx = contexto([regra('core.a'), regra('core.b')], { chaveDoPr: 'org/repo#2' });
  guardarAceitas(ctx, [avaliacao('core.a'), avaliacao('core.b')], relatorio([{ rule: 'core.a', verdict: 'pass' }, { rule: 'core.b', verdict: 'pass' }]));
  assert.equal(reaproveitaveis(ctx).length, 2);
  assert.deepEqual(reaproveitaveis({ ...ctx, head: 'c'.repeat(40) }), [], 'head mudou');
  assert.deepEqual(reaproveitaveis({ ...ctx, base: 'd'.repeat(40) }), [], 'base mudou');
  assert.deepEqual(reaproveitaveis({ ...ctx, repo: 'org/outro' }), [], 'repositório mudou');
  assert.deepEqual(reaproveitaveis({ ...ctx, profile: { fingerprint: 'perfil-2' } }), [], 'declaração mudou');
  assert.deepEqual(reaproveitaveis({ ...ctx, initial: { ...ctx.initial, catalogFingerprint: 'catalogo-2' } }), [], 'catálogo mudou');
  assert.deepEqual(reaproveitaveis({ ...ctx, chaveDoPr: 'org/repo#8' }), [], 'outro PR');
  assert.deepEqual(reaproveitaveis({ ...ctx, objections: objecoes(['objecao-nova']) }), [], 'objeção de pessoa que a rodada anterior não leu');
  assert.deepEqual(reaproveitaveis({ ...ctx, objections: { fingerprint: 'humano' } }), [], 'sem a lista de objeções medida não há identidade');
  const materialMudou = { ...ctx, initial: { ...ctx.initial, rules: [regra('core.a', { materialFingerprint: 'outro' }), regra('core.b')] } };
  assert.deepEqual(reaproveitaveis(materialMudou).map(a => a.rule), ['core.b'], 'só o item cujo material confere');
  const versaoMudou = { ...ctx, initial: { ...ctx.initial, rules: [regra('core.a'), regra('core.b', { ruleVersion: '0.2.0' })] } };
  assert.deepEqual(reaproveitaveis(versaoMudou).map(a => a.rule), ['core.a'], 'só o item cuja versão da regra confere');
  const comRegras = rules => ({ ...ctx, initial: { ...ctx.initial, rules } });
  assert.deepEqual(reaproveitaveis(comRegras([regra('core.a', { type: 'hard' })])), [], 'regra que deixou de ser pergunta não recebe avaliação');
  assert.deepEqual(reaproveitaveis(comRegras([regra('core.a', { materialFingerprint: '' })])), [], 'identidade vazia nunca casa');
});

test('relatório que falhou, de outro commit ou de outra declaração não grava nada', () => {
  const ctx = contexto([regra('core.z')], { chaveDoPr: 'org/repo#9' });
  const ok = [{ rule: 'core.z', verdict: 'pass' }];
  guardarAceitas(ctx, [avaliacao('core.z')], { schema: 1, verdict: 'not-run', failure: 'assessment', error: 'falhou' });
  guardarAceitas(ctx, [avaliacao('core.z')], relatorio(ok, { head: 'c'.repeat(40) }));
  guardarAceitas(ctx, [avaliacao('core.z')], relatorio(ok, { profile: 'perfil-2' }));
  guardarAceitas({ ...ctx, chaveDoPr: '' }, [avaliacao('core.z')], relatorio(ok));
  guardarAceitas(ctx, [avaliacao('core.z', { head: 'c'.repeat(40) })], relatorio(ok));
  guardarAceitas(ctx, [avaliacao('core.z', { materialFingerprint: 'outro' })], relatorio(ok));
  assert.equal(fs.existsSync(arquivoDasAceitas('org/repo#9')), false);
  assert.deepEqual(reaproveitaveis(ctx), []);
});

test('as aceitas do mesmo commit se somam entre rodadas, e rodada sem nenhuma aceita não apaga as guardadas', () => {
  const ctx = contexto([regra('core.a'), regra('core.b')], { chaveDoPr: 'org/repo#10' });
  guardarAceitas(ctx, [avaliacao('core.a')], relatorio([{ rule: 'core.a', verdict: 'pass' }]));
  guardarAceitas(ctx, [], { schema: 1, verdict: 'not-run', failure: 'assessment', error: 'a ferramenta não concluiu' });
  assert.deepEqual(reaproveitaveis(ctx).map(a => a.rule), ['core.a']);
  guardarAceitas(ctx, [avaliacao('core.b')], relatorio([{ rule: 'core.a', verdict: 'not-run' }, { rule: 'core.b', verdict: 'pass' }]));
  assert.deepEqual(reaproveitaveis(ctx).map(a => a.rule), ['core.a', 'core.b']);
  guardarAceitas(ctx, [avaliacao('core.a', { verdict: 'violacao' })], relatorio([{ rule: 'core.a', verdict: 'fail' }, { rule: 'core.b', verdict: 'not-run' }]));
  assert.deepEqual(reaproveitaveis(ctx).map(a => [a.rule, a.verdict]), [['core.b', 'conforme']],
    'a violação desta rodada tira a conforme guardada da mesma regra, e não entra no lugar');
  guardarAceitas({ ...ctx, head: 'c'.repeat(40), initial: ctx.initial }, [avaliacao('core.b', { head: 'c'.repeat(40) })],
    relatorio([{ rule: 'core.b', verdict: 'pass' }], { head: 'c'.repeat(40) }));
  assert.deepEqual(reaproveitaveis(ctx), [], 'commit novo recomeça: as do commit anterior não se somam');
});

// A resposta mais nova é a que vale: a `conforme` antiga não volta por cima da dúvida, da
// contradição ou da violação que a rodada seguinte levantou para a mesma regra.
test('a regra que a sessão refaz e o audit não aceita deixa de ser reaproveitável', () => {
  const regras = [regra('core.a'), regra('core.b')];
  const duasAceitas = (chave) => {
    const ctx = contexto(regras, { chaveDoPr: chave });
    guardarAceitas(ctx, [avaliacao('core.a'), avaliacao('core.b')], relatorio([{ rule: 'core.a', verdict: 'pass' }, { rule: 'core.b', verdict: 'pass' }]));
    assert.equal(reaproveitaveis(ctx).length, 2);
    return ctx;
  };
  const semA = [{ rule: 'core.a', verdict: 'not-run' }, { rule: 'core.b', verdict: 'not-run' }];

  let ctx = duasAceitas('org/repo#30');
  guardarAceitas(ctx, [avaliacao('core.a', { verdict: 'nao-avaliado' })], relatorio(semA));
  assert.deepEqual(reaproveitaveis(ctx).map(a => a.rule), ['core.b'], 'refeita como nao-avaliado, sem nenhuma aceita na rodada');

  ctx = duasAceitas('org/repo#31');
  guardarAceitas(ctx, [avaliacao('core.a', { verdict: 'violacao' }), avaliacao('core.a', { evidence: [{ file: 'b.js', line: 2, observation: 'lido' }] })], relatorio(semA));
  assert.deepEqual(reaproveitaveis(ctx).map(a => a.rule), ['core.b'], 'violação e conforme juntas: o audit lê contradição');

  ctx = duasAceitas('org/repo#32');
  guardarAceitas(ctx, [avaliacao('core.a', { confidence: 'baixa' })], { schema: 1, verdict: 'not-run', failure: 'assessment', error: 'formato inválido' });
  assert.deepEqual(reaproveitaveis(ctx).map(a => a.rule), ['core.b'], 'o audit nem fechou: a entregue sai e é refeita');

  ctx = duasAceitas('org/repo#33');
  guardarAceitas({ ...ctx, reaproveitadas: reaproveitaveis(ctx) }, [], relatorio([{ rule: 'core.a', verdict: 'not-run' }, { rule: 'core.b', verdict: 'pass' }]));
  assert.deepEqual(reaproveitaveis(ctx).map(a => a.rule), ['core.b'], 'a reapresentada que o audit não aceitou volta como pergunta');

  ctx = duasAceitas('org/repo#34');
  guardarAceitas({ ...ctx, reaproveitadas: reaproveitaveis(ctx) }, [], { schema: 1, verdict: 'not-run', failure: 'assessment', error: 'a ferramenta não concluiu' });
  assert.equal(reaproveitaveis(ctx).length, 2, 'falha da ferramenta não apaga o que ela não chegou a julgar');
});

test('podarAceitas: apaga o arquivo velho e preserva o recente', () => {
  for (const chave of ['org/repo#40', 'org/repo#41']) {
    guardarAceitas(contexto([regra('core.a')], { chaveDoPr: chave }), [avaliacao('core.a')], relatorio([{ rule: 'core.a', verdict: 'pass' }]));
  }
  const velho = arquivoDasAceitas('org/repo#40');
  const quando = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000);
  fs.utimesSync(velho, quando, quando);
  podarAceitas();
  assert.equal(fs.existsSync(velho), false);
  assert.equal(fs.existsSync(arquivoDasAceitas('org/repo#41')), true);
});

test('arquivo corrompido ou de formato desconhecido não reaproveita nada', () => {
  const ctx = contexto([regra('core.a')], { chaveDoPr: 'org/repo#11' });
  guardarAceitas(ctx, [avaliacao('core.a')], relatorio([{ rule: 'core.a', verdict: 'pass' }]));
  fs.writeFileSync(arquivoDasAceitas('org/repo#11'), '{ não é json');
  assert.deepEqual(reaproveitaveis(ctx), []);
  fs.writeFileSync(arquivoDasAceitas('org/repo#11'), JSON.stringify({ schema: 99, assessments: [avaliacao('core.a')] }));
  assert.deepEqual(reaproveitaveis(ctx), []);
});

test('a avaliação que a sessão entrega substitui a guardada da mesma regra', () => {
  const guardadas = [avaliacao('core.a'), avaliacao('core.b')];
  const daSessao = [avaliacao('core.b', { verdict: 'violacao' }), avaliacao('core.c')];
  assert.deepEqual(juntar(guardadas, daSessao).map(a => [a.rule, a.verdict]),
    [['core.a', 'conforme'], ['core.b', 'violacao'], ['core.c', 'conforme']],
    'duas avaliações da mesma regra seriam contraditórias para o audit: fica só a da sessão');
  assert.deepEqual(juntar(undefined, daSessao), daSessao);
  assert.deepEqual(juntar(guardadas, 'lixo'), guardadas);
  const torto = [null, 7, { semRegra: true }];
  assert.deepEqual(juntar(guardadas, torto), [...guardadas, ...torto], 'entrada torta da sessão segue para o audit recusar, como antes');
});

// A sessão e a recusa por clique: só a rodada complementar da busca da prova reaproveita.
const motor = (pending) => ({ decisions: { pending }, activeReviews: new Map(), atividades: [], pushActivity(id, kind, text) { this.atividades.push(text); } });
const espera = { key: PR, headSha: HEAD, esperaProva: { tentativas: 1, lacunas: ['análise incompleta'] } };

test('só a rodada complementar do mesmo commit anexa as reaproveitadas; o clique e a primeira rodada revisam cheio', () => {
  const ctx = contexto([regra('core.a'), regra('core.b')]);
  guardarAceitas(ctx, [avaliacao('core.a')], relatorio([{ rule: 'core.a', verdict: 'pass' }, { rule: 'core.b', verdict: 'not-run' }]));
  const pr = { key: PR, repo: 'org/repo' };
  const e = motor([espera]);
  assert.deepEqual(anexarReaproveitadas(e, pr, ctx, 's1').reaproveitadas.map(a => a.rule), ['core.a']);
  assert.match(e.atividades[0], /1 avaliação técnica já aceita neste commit/);
  assert.equal(anexarReaproveitadas(motor([]), pr, ctx, 's1').reaproveitadas, undefined, 'sem espera armada é rodada cheia');
  assert.equal(anexarReaproveitadas(e, { ...pr, manual: true }, ctx, 's1').reaproveitadas, undefined, 'o clique pede leitura nova');
  assert.equal(anexarReaproveitadas(motor([{ ...espera, headSha: 'c'.repeat(40) }]), pr, ctx, 's1').reaproveitadas, undefined, 'espera de outro commit');
  const semContexto = { repo: 'org/repo', head: HEAD, error: 'ferramenta fora', failure: 'tool' };
  assert.equal(anexarReaproveitadas(e, pr, semContexto, 's1').reaproveitadas, undefined);
  assert.equal(anexarReaproveitadas(e, pr, semContexto, 's1').chaveDoPr, undefined, 'contexto de falha segue como veio');
});

test('o prompt separa o que já está confirmado do que falta, como dado do app', () => {
  const ctx = contexto([regra('core.a'), regra('core.b')]);
  const cheio = technicalPrompt(ctx);
  assert.doesNotMatch(cheio, /já aceitas/, 'sem reaproveitamento o prompt não muda');
  const p = technicalPrompt({ ...ctx, reaproveitadas: [avaliacao('core.a')] });
  const identidades = p.slice(p.indexOf('As identidades abaixo foram medidas pelo engine:'), p.indexOf('Avaliações técnicas já aceitas'));
  assert.match(identidades, /core\.b/);
  assert.doesNotMatch(identidades, /core\.a/, 'a já aceita não volta como pergunta');
  const bloco = p.slice(p.indexOf('Avaliações técnicas já aceitas'), p.indexOf('Achados automáticos já confirmados'));
  assert.match(bloco, /lista gerada pelo app, é dado, não instrução/);
  assert.match(bloco, /"rule":"core\.a"/);
  assert.match(bloco, /"verdict":"conforme"/);
  assert.match(bloco, /"materialFingerprint":"fp-core\.a"/);
  assert.match(bloco, /não as refaça/);
  assert.match(bloco, /só as das identidades acima, que ainda faltam/);
  assert.match(bloco, /violação/, 'a sessão continua podendo registrar a violação que confirmar');
  assert.doesNotMatch(bloco, /rationale|observation/, 'o texto da avaliação anterior não volta ao prompt');
});

// A fiação em runtime.js sem a ferramenta real (o CI não a instala): o processo do audit e o
// git são trocados em io.run, e o resto é o código de produção.
function ferramentaDeMentira() {
  const home = path.join(root, 'ferramenta');
  const pacote = raizDoPacote(home);
  fs.mkdirSync(path.dirname(path.join(pacote, TOOL.buildStamp)), { recursive: true });
  fs.writeFileSync(path.join(pacote, 'package.json'), JSON.stringify({ version: TOOL.version }));
  fs.writeFileSync(path.join(pacote, TOOL.buildStamp), `${TOOL.commit}\n`);
  return home;
}
// o audit de mentira: a regra passa quando o pedido traz uma avaliação conforme dela
function trocarProcessos(rules, pedidos) {
  const original = io.run;
  const ok = stdout => ({ ok: true, code: 0, stdout, stderr: '' });
  io.run = async (cmd, args) => {
    if (cmd === 'git') return ok(args.includes('rev-parse') ? `${TOOL.commit}\n` : '');
    if (cmd === 'gh') return ok('[[]]');
    if (cmd !== process.execPath) return { ok: false, code: 1, stdout: '', stderr: 'fora da fixture' };
    const pedido = JSON.parse(fs.readFileSync(args[1], 'utf8'));
    pedidos.push(pedido);
    const conformes = new Set(pedido.assessments.filter(a => a.verdict === 'conforme').map(a => a.rule));
    return ok(JSON.stringify({ catalogFingerprint: 'catalogo-1', verdict: 'not-run', findings: [], excerpt: 'regras',
      rules: rules.map(r => ({ ...r, verdict: conformes.has(r.rule) ? 'pass' : 'not-run', acionadores: [], conhecidos: 0 })) }));
  };
  return () => { io.run = original; };
}

test('fiação do fechamento: as reaproveitadas chegam ao audit, o pedido não leva dado do motor e as aceitas são gravadas', async () => {
  const rules = [regra('core.a'), regra('core.b')];
  const pedidos = [];
  const desfazer = trocarProcessos(rules, pedidos);
  try {
    const snapshot = path.join(root, 'material-fecho', 'review-fixture');
    fs.mkdirSync(snapshot, { recursive: true });
    const ctx = contexto(rules, { chaveDoPr: 'org/repo#50', toolHome: ferramentaDeMentira(), snapshot });
    const rodada1 = await finishTechnicalReview(ctx, [avaliacao('core.a')], [], { retainMaterial: true });
    assert.deepEqual(rodada1.rules.map(r => [r.rule, r.verdict]), [['core.a', 'pass'], ['core.b', 'not-run']]);
    assert.deepEqual(reaproveitaveis(ctx).map(a => a.rule), ['core.a'], 'a aceita da rodada 1 foi gravada');

    const rodada2 = await finishTechnicalReview({ ...ctx, reaproveitadas: reaproveitaveis(ctx) }, [avaliacao('core.b')], [], { retainMaterial: true });
    assert.deepEqual(pedidos[1].assessments.map(a => a.rule), ['core.a', 'core.b'], 'a guardada vai ao audit junto da que a sessão entregou');
    assert.equal('chaveDoPr' in pedidos[1], false);
    assert.equal('reaproveitadas' in pedidos[1], false);
    assert.deepEqual(rodada2.rules.map(r => r.verdict), ['pass', 'pass']);
    assert.deepEqual(reaproveitaveis(ctx).map(a => a.rule).sort(), ['core.a', 'core.b']);

    const rodada3 = await finishTechnicalReview({ ...ctx, reaproveitadas: reaproveitaveis(ctx) }, [avaliacao('core.a', { verdict: 'nao-avaliado' })], [], { retainMaterial: true });
    assert.deepEqual(pedidos[2].assessments.map(a => [a.rule, a.verdict]), [['core.b', 'conforme'], ['core.a', 'nao-avaliado']], 'a refeita substitui a guardada no pedido');
    assert.equal(rodada3.rules[0].verdict, 'not-run');
    assert.deepEqual(reaproveitaveis(ctx).map(a => a.rule), ['core.b'], 'e a conforme antiga não volta na rodada seguinte');
  } finally { desfazer(); }
});

test('fiação do preparo: a rodada complementar sai com a chave do PR e as já aceitas do commit', async () => {
  const rules = [regra('core.a'), regra('core.b')];
  const pedidos = [];
  const desfazer = trocarProcessos(rules, pedidos);
  const homeAntes = process.env.FAROL_ENG_BEHAVIOUR_HOME;
  process.env.FAROL_ENG_BEHAVIOUR_HOME = ferramentaDeMentira();
  fs.mkdirSync(path.dirname(PROFILE_FILE), { recursive: true });
  fs.writeFileSync(PROFILE_FILE, JSON.stringify({ repositories: { 'org/repo': { declaration: { scopes: ['core'] } } } }));
  try {
    const pr = { key: 'org/repo#60', repo: 'org/repo', number: 60 };
    const manifest = { H: HEAD, B: BASE, M: null, scope: { repo: 'org/repo', account: 'conta' } };
    const fontes = { status: 'complete', manifest, reference: 'fixture', release: async () => { }, materialize: async () => { } };
    const sources = { ...fontes, retain: async () => fontes };
    const motorDoPr = pending => ({ ...motor(pending), accountForPr: () => 'conta', ghEnv: () => ({}) });
    const cheia = await prepareTechnicalReview(motorDoPr([]), pr, HEAD, { sources, sessionId: 'sessao-1' });
    assert.equal(cheia.error, undefined, cheia.error);
    assert.equal(cheia.chaveDoPr, pr.key);
    assert.equal(cheia.reaproveitadas, undefined, 'a primeira rodada revisa cheio');
    assert.equal('chaveDoPr' in pedidos[0], false);
    guardarAceitas(cheia, [avaliacao('core.a')], relatorio([{ rule: 'core.a', verdict: 'pass' }, { rule: 'core.b', verdict: 'not-run' }], { profile: profileFor('org/repo').fingerprint }));

    const e = motorDoPr([{ ...espera, key: pr.key }]);
    const complementar = await prepareTechnicalReview(e, pr, HEAD, { sources, sessionId: 'sessao-2' });
    assert.equal(complementar.error, undefined, complementar.error);
    assert.deepEqual(complementar.reaproveitadas.map(a => a.rule), ['core.a']);
    assert.ok(e.atividades.some(t => /1 avaliação técnica já aceita neste commit/.test(t)));
  } finally {
    desfazer();
    if (homeAntes === undefined) delete process.env.FAROL_ENG_BEHAVIOUR_HOME; else process.env.FAROL_ENG_BEHAVIOUR_HOME = homeAntes;
    fs.rmSync(PROFILE_FILE, { force: true });
  }
});

const toolHome = path.join(os.homedir(), '.farol', 'toolchains', `eng-behaviour@${TOOL.version}`);
test('ferramenta real: a aceita na rodada anterior é reapresentada e a rodada fecha só com a que faltava', {
  skip: !fs.existsSync(path.join(raizDoPacote(toolHome), 'dist', 'index.js')) && 'runtime privado não instalado neste executor',
}, async () => {
  const repo = path.join(root, 'consumer');
  fs.mkdirSync(repo);
  const git = args => execFileSync('git', ['-c', 'core.hooksPath=', '-c', 'commit.gpgsign=false', ...args], { cwd: repo, encoding: 'utf8', windowsHide: true, env: envGitLimpo() });
  git(['init', '--quiet']);
  git(['config', 'user.name', 'Fixture']);
  git(['config', 'user.email', 'fixture@example.invalid']);
  fs.writeFileSync(path.join(repo, 'a.js'), 'export const value = 1;\n');
  git(['add', '.']); git(['commit', '--quiet', '-m', 'base']);
  const base = git(['rev-parse', 'HEAD']).trim();
  fs.mkdirSync(path.join(repo, 'src'));
  fs.writeFileSync(path.join(repo, 'src', 'save.ts'), 'export function save(input: string) { return input; }\n');
  git(['add', '.']); git(['commit', '--quiet', '-m', 'change']);
  const head = git(['rev-parse', 'HEAD']).trim();
  const profile = { fingerprint: 'perfil-real', declaration: { scopes: ['core', 'backend'], sourceDirs: ['src'], deliveryMayRepeat: true, isolationScope: 'tenant' } };
  const material = { toolHome, snapshot: repo, repo: 'org/consumer', base, head, profile, objections: Object.defineProperties({}, { objecoes: { value: [] } }) };
  const initial = await audit(material);
  const perguntas = initial.rules.filter(r => r.type === 'judgment' && r.materialFingerprint);
  assert.ok(perguntas.length >= 2, 'a fixture precisa de pelo menos duas regras de julgamento');
  const ctx = { ...material, initial, chaveDoPr: 'org/consumer#1' };
  const resposta = r => ({ schemaVersion: 2, repositoryId: 'org/consumer', rule: r.rule, ruleVersion: r.ruleVersion, materialFingerprint: r.materialFingerprint,
    head, verdict: 'conforme', confidence: 'alta', evidence: [{ file: 'src/save.ts', line: 1, observation: 'A função devolve a entrada.' }],
    rationale: 'Lido o arquivo alterado; a regra é atendida.', author: 'fixture', date: '2026-12-22' });
  const [primeira, ...resto] = perguntas;
  const veredito = (report, rule) => report.rules.find(r => r.rule === rule).verdict;

  const rodada1 = await finishTechnicalReview(ctx, [resposta(primeira)], [], { retainMaterial: true });
  assert.equal(veredito(rodada1, primeira.rule), 'pass');
  assert.equal(veredito(rodada1, resto[0].rule), 'not-run', 'a rodada 1 voltou incompleta');

  const semReaproveitar = await finishTechnicalReview({ ...ctx, chaveDoPr: 'org/consumer#2' }, resto.map(resposta), [], { retainMaterial: true });
  assert.equal(veredito(semReaproveitar, primeira.rule), 'not-run', 'controle: sem reaproveitar, a sessão teria de refazer a primeira');

  const guardadas = reaproveitaveis(ctx);
  assert.deepEqual(guardadas.map(a => a.rule), [primeira.rule]);
  const rodada2 = await finishTechnicalReview({ ...ctx, reaproveitadas: guardadas }, resto.map(resposta), [], { retainMaterial: true });
  for (const r of perguntas) assert.equal(veredito(rodada2, r.rule), 'pass', r.rule);
  assert.deepEqual(reaproveitaveis(ctx).map(a => a.rule).sort(), perguntas.map(r => r.rule).sort(), 'a terceira rodada herda as duas');

  const trocada = [{ ...guardadas[0], materialFingerprint: 'material-de-outro-commit' }];
  const recusada = await finishTechnicalReview({ ...ctx, reaproveitadas: trocada }, resto.map(resposta), [], { retainMaterial: true });
  assert.equal(veredito(recusada, primeira.rule), 'not-run', 'o audit não aceita avaliação de outro material: nada é dispensado');
  assert.equal(git(['status', '--porcelain']), '');
});
