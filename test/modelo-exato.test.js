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
  assert.deepEqual(modeloEmUso([sessao({ modelUsage: { 'Opus 5.5; rm -rf': {} } })]), { id: '', rotulo: 'Opus 5.5', em: 1000 });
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
});
