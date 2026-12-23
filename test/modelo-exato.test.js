// O modelo exato (23/12/2026). Pedido do dono: "precisamos deixar disponível qual é o modelo
// exato sendo usado; agora tem o Opus 5.6 e eu desejo que o Farol use esse modelo".
//
// Duas metades, travadas aqui:
// - ESCOLHER: o catálogo passa a ter versões exatas (Opus 5.6 e Opus 5.5) ao lado dos apelidos,
//   e a versão exata atravessa a config, a regra de família e de esforço e chega à flag --model;
// - VER: o snapshot leva em `modelos.emUso` o modelo que a última sessão de revisão concluída
//   mediu (o id que o CLI reportou), e não o que a config pede.
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'farol-test-modelo-exato-'));
process.env.FAROL_HOME = HOME;

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
const M = (await import('../lib/modelos.js')).default;
const { sanitizeClaudeModel, effortForModel } = await import('../lib/parse.js');
const { escolheModelo } = (await import('../lib/engine/model-router.js')).default;
const { buildModelFlags } = await import('../lib/engine/session.js');
const { modelLabel } = await import('../lib/format.js');
const { modeloEmUso } = await import('../lib/engine/modelo-em-uso.js');
const { Engine } = await import('../server.js');
const { diario } = await import('../lib/engine/usage-diario.js');

after(() => { try { fs.rmSync(HOME, { recursive: true, force: true }); } catch { /* best-effort */ } });

const OPUS_56 = 'claude-opus-5-6';
const OPUS_55 = 'claude-opus-5-5';

/* ---------- escolher a versão exata ---------- */

test('o catálogo tem o Opus 5.6 e o Opus 5.5 como versões exatas, ao lado dos apelidos', () => {
  for (const [valor, nome] of [[OPUS_56, 'Opus 5.6'], [OPUS_55, 'Opus 5.5']]) {
    const s = M.selecaoClaude(valor);
    assert.ok(s, `${valor} não está no catálogo`);
    assert.equal(s.modelo, valor, 'o que vai no --model é o id exato');
    assert.equal(s.exato, true);
    assert.equal(s.aceitaEsforco, true);
    assert.match(s.rotulo, new RegExp(`^${nome.replace('.', '\\.')} `));
    assert.match(s.rotulo, new RegExp(valor), 'o rótulo diz o id');
  }
  for (const apelido of ['opus', 'sonnet', 'fable', 'best', 'auto', '']) assert.ok(M.selecaoClaude(apelido), `o apelido ${apelido || '(vazio)'} continua`);
  assert.ok(M.SELECOES_CLAUDE.findIndex((s) => s.valor === OPUS_56) < M.SELECOES_CLAUDE.findIndex((s) => s.valor === OPUS_55), 'a mais nova primeiro');
});

test('o rótulo do apelido de família diz que quem decide a versão é o Claude Code instalado', () => {
  for (const s of M.SELECOES_CLAUDE.filter((x) => x.familia)) assert.match(s.rotulo, /versão que o Claude Code instalado decide/, s.valor);
  for (const s of M.SELECOES_CLAUDE.filter((x) => x.exato)) assert.doesNotMatch(s.rotulo, /Claude Code instalado decide/, s.valor);
});

test('a tela recebe a marca de versão exata de cada seleção', () => {
  const c = M.catalogoParaTela();
  assert.equal(c.claude.find((s) => s.valor === OPUS_56).exato, true);
  assert.equal(c.claude.find((s) => s.valor === 'opus').exato, false);
  assert.equal(c.emUso, null, 'sem medição, nulo');
});

test('a versão exata é da família Opus em toda regra que reconhece família', () => {
  for (const valor of [OPUS_56, OPUS_55]) {
    assert.equal(M.familiaDe(valor).nome, 'Opus', valor);
    assert.equal(M.aceitaEsforco(valor), true, valor);
    assert.equal(M.modeloFraco(valor), false, valor);
    assert.equal(effortForModel(valor, 'xhigh'), 'xhigh', valor);
  }
  assert.equal(modelLabel(OPUS_56), 'Opus 5.6');
  assert.equal(modelLabel(OPUS_55), 'Opus 5.5');
  // as famílias do rótulo continuam uma entrada por família: a versão exata não vira família
  assert.equal(M.FAMILIAS_DO_ROTULO.filter(([, nome]) => nome === 'Opus').length, 1);
});

test('a versão exata gravada pela tela chega inteira à flag --model', () => {
  const engine = new Engine();
  const r = engine.updateSettings({ reviewModel: OPUS_56, reviewEffort: 'high' });
  assert.deepEqual(r.ignoradas || [], []);
  assert.equal(engine.config.reviewModel, OPUS_56, 'settings.js e sanitizeClaudeModel não descartam');
  assert.equal(sanitizeClaudeModel(` ${OPUS_56.toUpperCase()} `), OPUS_56);
  assert.equal(buildModelFlags(engine.config), ` --model ${OPUS_56} --effort high`);
  const rota = escolheModelo({ lines: 50, changedFiles: 2 }, engine.config, {});
  assert.equal(rota.model, OPUS_56);
  assert.equal(rota.origem, 'config', 'modelo fixado não passa pelo roteador do Auto');
  assert.equal(buildModelFlags(engine.config, { model: rota.model, effort: rota.effort }), ` --model ${OPUS_56} --effort high`);
});

test('o modo Auto não muda: continua na seleção opus', () => {
  for (const f of [M.AUTO_POR_CONTEXTO, ...Object.values(M.AUTO_POR_FAIXA)]) assert.equal(f.selecao, 'opus');
  assert.equal(escolheModelo({ lines: 50, changedFiles: 2 }, { reviewModel: 'auto' }, {}).model, 'opus');
  assert.equal(M.rotuloDoAuto(), 'Auto (qualidade primeiro: Opus em todo PR, com raciocínio extra quando o contexto pede)');
});

/* ---------- ver o modelo exato em uso ---------- */

const sessao = (extra) => ({ id: 'a1', at: 1000, kind: 'review', status: 'ok', model: 'Opus 5.5', provider: 'claude',
  modelUsage: { 'claude-sonnet-5': { outputTokens: 3 }, [OPUS_55]: { outputTokens: 9 } }, ...extra });

test('o modelo em uso é o da sessão de revisão concluída mais recente, com rótulo, id e hora', () => {
  // a lista vem da mais nova para a mais antiga (recentes do diário)
  const lista = [
    sessao({ id: 'pb1', at: 5000, kind: 'pushback', model: 'Sonnet 5' }),
    sessao({ id: 'a4', at: 4000, status: 'erro', model: 'Fable 5.1' }),
    sessao({ id: 'a3', at: 3000, model: 'desconhecido' }),
    sessao({ id: 'a2', at: 2000 }),
    sessao({ id: 'a1', at: 1000, model: 'Opus 5.6', modelUsage: { [OPUS_56]: {} } }),
  ];
  assert.deepEqual(modeloEmUso(lista), { id: OPUS_55, rotulo: 'Opus 5.5', em: 2000 });
});

test('sem sessão de revisão concluída, o modelo em uso é nulo', () => {
  assert.equal(modeloEmUso([]), null);
  assert.equal(modeloEmUso(undefined), null);
  assert.equal(modeloEmUso([sessao({ status: 'parcial' }), sessao({ kind: 'chat' }), null]), null);
});

test('sessão antiga sem a conta por modelo sai só com o rótulo; id fora do formato não passa', () => {
  assert.deepEqual(modeloEmUso([sessao({ modelUsage: undefined })]), { id: '', rotulo: 'Opus 5.5', em: 1000 });
  // a chave tem o rótulo da sessão (modelLabel dá "Opus 5.5") e só o formato a barra
  assert.equal(modelLabel('CLAUDE-OPUS-5-5'), 'Opus 5.5');
  assert.deepEqual(modeloEmUso([sessao({ modelUsage: { 'CLAUDE-OPUS-5-5': {} } })]), { id: '', rotulo: 'Opus 5.5', em: 1000 });
  assert.deepEqual(modeloEmUso([sessao({ modelUsage: undefined, modelId: 'CLAUDE-OPUS-5-5' })]), { id: '', rotulo: 'Opus 5.5', em: 1000 });
});

test('sessão de outro provedor, mesmo mais nova, não é o modelo em uso do Claude', () => {
  const lista = [sessao({ id: 'a9', at: 9000, provider: 'agy', model: 'Gemini', modelUsage: undefined }), sessao({ at: 2000 })];
  assert.deepEqual(modeloEmUso(lista), { id: OPUS_55, rotulo: 'Opus 5.5', em: 2000 });
  assert.equal(modeloEmUso([lista[0]]), null);
});

test('o id gravado do init vale sem a conta por modelo (retomada sem base), e só com o rótulo da sessão', () => {
  assert.deepEqual(modeloEmUso([sessao({ model: 'Opus 5.6', modelUsage: undefined, modelId: OPUS_56 })]), { id: OPUS_56, rotulo: 'Opus 5.6', em: 1000 });
  assert.deepEqual(modeloEmUso([sessao({ modelUsage: undefined, modelId: OPUS_56 })]), { id: '', rotulo: 'Opus 5.5', em: 1000 });
});

test('revisão concluída fora das sessões recentes é buscada no diário inteiro', () => {
  const recentes = Array.from({ length: 100 }, (_, i) => sessao({ id: `pb${i}`, at: 9000 + i, kind: 'pushback' }));
  assert.deepEqual(modeloEmUso(recentes, () => sessao({ at: 500 })), { id: OPUS_55, rotulo: 'Opus 5.5', em: 500 });
  // o que a busca devolve passa pela mesma régua
  assert.equal(modeloEmUso([...recentes], () => sessao({ status: 'erro' })), null);
  assert.equal(modeloEmUso([...recentes], () => null), null);
  // o diário em arquivo responde pela mesma interface do banco
  const noArquivo = diario({ usageSessions: { sessions: [sessao({ at: 500 }), sessao({ at: 700, provider: 'agy' }), sessao({ at: 800, status: 'erro' })] } });
  assert.equal(noArquivo.ultimaRevisao().at, 500);
  assert.equal(diario({}).ultimaRevisao(), null);
});

test('o formato do id é o MODEL_FULL_RE da config: uma fonte só no motor', async () => {
  const { MODEL_FULL_RE } = await import('../lib/parse.js');
  assert.ok(MODEL_FULL_RE.test(OPUS_56) && !MODEL_FULL_RE.test('CLAUDE-OPUS-5-5'));
  assert.doesNotMatch(fs.readFileSync(new URL('../lib/engine/modelo-em-uso.js', import.meta.url), 'utf8'), /\/\^claude-/);
});

test('o snapshot leva em modelos.emUso o que a última revisão mediu, e não o que a config pede', () => {
  const engine = new Engine();
  engine.updateSettings({ reviewModel: OPUS_56 });
  assert.equal(engine.snapshot().modelos.emUso, null, 'antes da primeira sessão medida');
  const conta = { inputTokens: 10, outputTokens: 100, cacheReadInputTokens: 1000, cacheCreationInputTokens: 20, costUSD: 1 };
  const resultado = { session_id: 's1', total_cost_usd: 1, usage: { output_tokens: 100 }, modelUsage: { [OPUS_55]: conta } };
  engine.recordUsage('a1', 'dev', resultado, OPUS_55, 'perfil', 'biudtech/app#1');
  const { emUso } = engine.snapshot().modelos;
  assert.equal(emUso.id, OPUS_55);
  assert.equal(emUso.rotulo, 'Opus 5.5');
  assert.ok(Number.isSafeInteger(emUso.em) && emUso.em > 0);
  // contestação depois não troca o modelo da revisão
  engine.recordUsage('pb1', 'dev', { ...resultado, session_id: 's2', modelUsage: { 'claude-sonnet-5': conta } }, 'claude-sonnet-5', 'perfil');
  assert.equal(engine.snapshot().modelos.emUso.id, OPUS_55);
  // nem cem delas: a revisão sai da janela das sessões recentes e continua sendo a última medida
  for (let i = 0; i < 100; i++) engine.recordUsage(`pb${i + 2}`, 'dev', { ...resultado, session_id: `p${i}`, modelUsage: { 'claude-sonnet-5': conta } }, 'claude-sonnet-5', 'perfil');
  assert.equal(engine.usageSummary().recentSessions.some((s) => s.kind === 'review'), false);
  assert.equal(engine.snapshot().modelos.emUso.id, OPUS_55);
});

test('retomada sem base: a sessão fica sem a conta por modelo, e o id do init continua no registro', () => {
  const engine = new Engine();
  // --resume de sessão que o diário não conhece: a contabilidade sai incerta (missing-baseline)
  engine.recordUsage('a7', 'dev', { session_id: 'sem-base', farol_resumed: true, total_cost_usd: 1, usage: { output_tokens: 100 }, modelUsage: { [OPUS_56]: { outputTokens: 100, costUSD: 1 } } }, OPUS_56, 'perfil', 'biudtech/app#7');
  const linha = engine.usageSummary().recentSessions[0];
  assert.equal(linha.modelUsage, undefined, 'o caso do achado: sem a conta por modelo');
  assert.equal(linha.modelId, OPUS_56);
  assert.deepEqual({ ...engine.snapshot().modelos.emUso, em: 0 }, { id: OPUS_56, rotulo: 'Opus 5.6', em: 0 });
});
