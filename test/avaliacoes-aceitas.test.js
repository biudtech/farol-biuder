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
const { reaproveitaveis, guardarAceitas, juntar, arquivoDasAceitas } = await import('../lib/technical-review/avaliacoes-aceitas.js');
const { technicalPrompt } = await import('../lib/technical-review/prompt.js');
const { finishTechnicalReview, audit, anexarReaproveitadas } = await import('../lib/technical-review/runtime.js');
const { raizDoPacote } = await import('../lib/technical-review/toolchain.js');
after(() => fs.rmSync(root, { recursive: true, force: true }));

const HEAD = 'a'.repeat(40);
const BASE = 'b'.repeat(40);
const PR = 'org/repo#7';
const regra = (rule, extra = {}) => ({ rule, type: 'judgment', verdict: 'not-run', causa: 'sem-avaliacao', materialFingerprint: `fp-${rule}`, ruleVersion: '0.1.0', ...extra });
const avaliacao = (rule, extra = {}) => ({ schemaVersion: 2, repositoryId: 'org/repo', rule, ruleVersion: '0.1.0', materialFingerprint: `fp-${rule}`,
  head: HEAD, verdict: 'conforme', confidence: 'alta', evidence: [{ file: 'a.js', line: 1, observation: 'lido' }], rationale: 'lido', author: 'sessão', date: '2026-12-22', ...extra });
function contexto(rules, extra = {}) {
  return { repo: 'org/repo', base: BASE, head: HEAD, toolHome: '/tmp/ferramenta', snapshot: '/tmp/copia', chaveDoPr: PR,
    profile: { fingerprint: 'perfil-1', baselines: [] }, objections: [],
    initial: { catalogFingerprint: 'catalogo-1', rules, findings: [], excerpt: 'regras' }, ...extra };
}
const relatorio = (rules, extra = {}) => ({ schema: 1, version: TOOL.version, toolCommit: TOOL.commit, repo: 'org/repo', base: BASE, head: HEAD,
  profile: 'perfil-1', catalogFingerprint: 'catalogo-1', verdict: 'not-run', rules, findings: [], ...extra });

test('guarda só a avaliação que o audit aceitou, e a devolve na mesma identidade', () => {
  const ctx = contexto([regra('core.a'), regra('core.b'), regra('core.c')], { chaveDoPr: 'org/repo#1' });
  guardarAceitas(ctx, [avaliacao('core.a'), avaliacao('core.b', { verdict: 'nao-avaliado' }), avaliacao('core.c', { verdict: 'violacao' })],
    relatorio([{ rule: 'core.a', verdict: 'pass' }, { rule: 'core.b', verdict: 'not-run', causa: 'avaliacao-nao-autoriza' }, { rule: 'core.c', verdict: 'fail' }]));
  assert.deepEqual(reaproveitaveis(ctx).map(a => [a.rule, a.verdict]), [['core.a', 'conforme'], ['core.c', 'violacao']],
    'a que o audit não aceitou (not-run) fica de fora: a sessão refaz; a violação aceita continua violação');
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
  assert.deepEqual(reaproveitaveis(ctx).map(a => [a.rule, a.verdict]).sort(), [['core.a', 'violacao'], ['core.b', 'conforme']],
    'a desta rodada substitui a guardada da mesma regra');
  guardarAceitas({ ...ctx, head: 'c'.repeat(40), initial: ctx.initial }, [avaliacao('core.b', { head: 'c'.repeat(40) })],
    relatorio([{ rule: 'core.b', verdict: 'pass' }], { head: 'c'.repeat(40) }));
  assert.deepEqual(reaproveitaveis(ctx), [], 'commit novo recomeça: as do commit anterior não se somam');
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
  const material = { toolHome, snapshot: repo, repo: 'org/consumer', base, head, profile, objections: {} };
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
