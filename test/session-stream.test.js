// Robustez do stream headless (runClaudeStream): decodificação utf8 (M4), exit code != 0
// com stream parcial (M3), handler de error no stdin (B4) e timeout vs cancelamento (B3).
// Mesmo padrão dos vizinhos: FAROL_HOME temporário e mock de child_process.spawn ANTES
// do require de lib/engine/session (que captura `spawn` no load do módulo).
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

const FAROL_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'farol-test-stream-'));
process.env.FAROL_HOME = FAROL_HOME;

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';

import childProcess from 'node:child_process';
const realSpawn = childProcess.spawn;
let spawnImpl = null;
childProcess.spawn = function mockableSpawn(...args) {
  if (spawnImpl) return spawnImpl(...args);
  return realSpawn(...args);
};

const { runClaudeStream, cancelSession, parseEnvelope } = await import('../lib/engine/session.js');
const io = (await import('../lib/io.js')).default;
const { armarLabelTardia, liberaALabel } = await import('../lib/engine/label-tardia.js');

after(() => {
  childProcess.spawn = realSpawn;
  try { fs.rmSync(FAROL_HOME, { recursive: true, force: true }); } catch { /* best-effort */ }
});

// filho falso com stdout de STREAM REAL (PassThrough): o teste de multibyte precisa da
// maquinaria de verdade (StringDecoder via setEncoding), senão testaria o próprio fake.
// stdin é EventEmitter com write/end porque runClaudeStream registra handler de 'error'.
function filhoStream() {
  const child = new EventEmitter();
  child.stdout = new PassThrough();
  child.stderr = new EventEmitter();
  child.stdin = Object.assign(new EventEmitter(), { write() { }, end() { } });
  child.pid = 4242;
  return child;
}

function engineFalso() {
  return {
    config: {},
    ghEnv: () => ({ PATH: process.env.PATH }),
    running: new Map(),
    killTree() { },
    recordUsage() { },
    // padrão: sem chave de API (claude de mentira), authProfileId fica vazio
    resolveClaudeAuth: () => ({ kind: 'apikey', id: '', apiKey: '', baseUrl: '' }),
    toolSummary: () => '',
    parseEnvelope(raw) { return parseEnvelope(this, raw); },
  };
}

test('Claude com eventos úteis segue além de 30min; ruído e api_retry não sustentam sessão parada', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const child = filhoStream();
  const engine = engineFalso();
  const killed = [];
  engine.killTree = pid => killed.push(pid);
  spawnImpl = () => child;
  const p = runClaudeStream(engine, 'prompt', { id: 'progresso' });
  spawnImpl = null;
  const rejected = assert.rejects(p, err => {
    assert.match(err.message, /sem progresso/);
    assert.equal(err.sessionId, 'sessao-retomavel');
    return true;
  });
  child.stdout.write('{"type":"system","subtype":"init","session_id":"sessao-retomavel"}\n');
  for (let i = 0; i < 3; i++) {
    t.mock.timers.tick(15 * 60 * 1000);
    child.stdout.write('{"type":"assistant","message":{"content":[{"type":"text","text":"lendo"}]}}\n');
    assert.equal(killed.length, 0);
  }
  t.mock.timers.tick(15 * 60 * 1000);
  child.stderr.emit('data', 'ruído de rede');
  child.stdout.write('{"type":"system","subtype":"api_retry","attempt":1,"max_retries":3}\n');
  child.stdout.write('linha inválida\n');
  t.mock.timers.tick(15 * 60 * 1000);
  await rejected;
  assert.deepEqual(killed, [child.pid]);
  child.emit('close', null);
});

// biudtech/biud-frontend#1627 (30/10/2026): a recuperação reescrevia o envelope inteiro
// e o stream ficou mudo por mais de 5 minutos; o prazo matou a sessão no meio da escrita.
test('Claude escrevendo (stream_event) renova o prazo da recuperação; silêncio ainda encerra', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const child = filhoStream();
  const engine = engineFalso();
  const killed = [];
  engine.killTree = pid => killed.push(pid);
  let cmd = '';
  spawnImpl = (...args) => { cmd = JSON.stringify(args); return child; };
  const p = runClaudeStream(engine, 'prompt', { id: 'recuperacao', recovery: true });
  spawnImpl = null;
  assert.match(cmd, /--include-partial-messages/, 'sem a flag o CLI não emite stream_event');
  const rejected = assert.rejects(p, err => { assert.match(err.message, /5min sem progresso/); return true; });
  child.stdout.write('{"type":"system","subtype":"init","session_id":"s-rec"}\n');
  for (let i = 0; i < 6; i++) {
    t.mock.timers.tick(2 * 60 * 1000);
    child.stdout.write('{"type":"stream_event","session_id":"s-rec","event":{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"{"}}}\n');
    assert.equal(killed.length, 0, 'modelo escrevendo há 12 minutos não é sessão parada');
  }
  t.mock.timers.tick(5 * 60 * 1000);
  await rejected;
  assert.deepEqual(killed, [child.pid]);
  child.emit('close', null);
});

test('runClaudeStream: multibyte cortado no limite do chunk não vira U+FFFD (M4)', async () => {
  const child = filhoStream();
  spawnImpl = () => child;
  const p = runClaudeStream(engineFalso(), 'prompt', {});
  spawnImpl = null;

  const texto = 'revisão aprovada: atenção na validação do módulo de sessão';
  const linha = Buffer.from(JSON.stringify({ type: 'result', result: texto, session_id: 's1' }) + '\n', 'utf8');
  const corte = linha.findIndex(b => b >= 0x80) + 1; // corta DENTRO do primeiro caractere multibyte
  assert.ok(corte > 0, 'o texto de teste precisa ter caractere multibyte');

  // duas metades em DOIS eventos data separados: em flowing mode, escritas enfileiradas
  // no mesmo tick seriam concatenadas num Buffer só e o corte sumiria
  const primeiroChunk = new Promise(r => child.stdout.once('data', r));
  child.stdout.write(linha.slice(0, corte));
  await primeiroChunk;
  child.stdout.once('end', () => child.emit('close', 0));
  child.stdout.write(linha.slice(corte));
  child.stdout.end();

  const res = await p;
  assert.doesNotMatch(res.text, /�/, 'U+FFFD = chunk decodificado como Buffer isolado');
  assert.equal(res.text, texto);
  assert.equal(res.sessionId, 's1');
});

test('runClaudeStream: onSession dispara UMA vez, assim que session_id chega, não só no fim (Task 2)', async () => {
  const child = filhoStream();
  spawnImpl = () => child;
  const chamadas = [];
  const p = runClaudeStream(engineFalso(), 'prompt', { onSession: (sid) => chamadas.push(sid) });
  spawnImpl = null;

  child.stdout.write('{"type":"system","subtype":"init","model":"claude-opus-5","session_id":"s1"}\n');
  // sid repetido em evento seguinte (comportamento real do CLI) não dispara de novo
  child.stdout.write(JSON.stringify({ type: 'result', result: 'ok', session_id: 's1' }) + '\n');
  child.stdout.once('end', () => child.emit('close', 0));
  child.stdout.end();

  const res = await p;
  assert.equal(res.sessionId, 's1');
  assert.deepEqual(chamadas, ['s1'], 'onSession chamado uma única vez, com o sid');
});

test('runClaudeStream: exit != 0 com stream parcial (sem evento result) é ERRO, não sucesso (M3)', async () => {
  const child = filhoStream();
  spawnImpl = () => child;
  const p = runClaudeStream(engineFalso(), 'prompt', {});
  spawnImpl = null;

  // o claude morre DEPOIS de emitir NDJSON e ANTES do evento result
  child.stdout.write('{"type":"system","subtype":"init","model":"claude-opus-5","session_id":"s1"}\n');
  child.stdout.write('{"type":"assistant","message":{"content":[{"type":"text","text":"analisando o diff"}]}}\n');
  child.stderr.emit('data', 'FATAL ERROR: JavaScript heap out of memory');
  child.stdout.once('end', () => child.emit('close', 134));
  child.stdout.end();

  await assert.rejects(p, (err) => {
    assert.match(err.message, /saiu com código 134/, 'o exit code real tem que aparecer');
    assert.match(err.message, /heap out of memory/, 'o stderr real tem que aparecer');
    assert.doesNotMatch(err.message, /"type":"system"/, 'NDJSON cru não é mensagem de erro');
    return true;
  });
});

test('runClaudeStream: envelope do stub com exit 0 continua valendo (regressão do fallback)', async () => {
  const child = filhoStream();
  spawnImpl = () => child;
  const p = runClaudeStream(engineFalso(), 'prompt', {});
  spawnImpl = null;

  child.stdout.once('end', () => child.emit('close', 0));
  child.stdout.write('{"result":"envelope do stub","is_error":false}\n');
  child.stdout.end();

  const res = await p;
  assert.equal(res.text, 'envelope do stub', 'contrato do FAROL_HEADLESS_CMD: envelope + exit 0');
});

test('runClaudeStream: timeout de 30min não engole cancelamento em andamento (B3)', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const engine = engineFalso();
  const child = filhoStream();
  spawnImpl = () => child;
  const p = runClaudeStream(engine, 'prompt', { id: 'sess-1' });
  spawnImpl = null;

  // o usuário cancela: killTree disparado, mas o close do processo ainda não chegou
  assert.equal(cancelSession(engine, 'sess-1').ok, true);
  // o timer de 30min vence NESSA janela, antes do close
  t.mock.timers.tick(30 * 60 * 1000);
  child.emit('close', null); // processo morto pelo killTree do cancelamento

  await assert.rejects(p, (err) => {
    assert.equal(err.cancelled, true, 'cancelamento do usuário virou outra coisa');
    assert.match(err.message, /cancelada por você/);
    return true;
  });
});

test('runClaudeStream: chama recordUsage mesmo quando a sessão termina em erro (achado do incidente de 04/08)', async () => {
  const chamadas = [];
  const engine = engineFalso();
  engine.recordUsage = (id, account, resultEvent, model, profileId) => {
    chamadas.push({ id, account, resultEvent, model, profileId });
  };
  // conta 'bob' resolve pra um perfil de chave de API: o authProfileId tem que chegar
  // em recordUsage mesmo no caminho de erro
  engine.resolveClaudeAuth = (account) => account === 'bob'
    ? { kind: 'apikey', id: 'chave-bob' }
    : { kind: 'apikey', id: '' };
  // FAROL_HEADLESS_CMD (stub) precisa devolver um envelope com is_error:true E usage
  // preenchido, simulando uma sessão que gastou token nos turnos anteriores e falhou
  // só no evento final (o cenário real do incidente).
  process.env.FAROL_HEADLESS_CMD = `node -e "console.log(JSON.stringify({type:'result', is_error:true, result:'erro simulado', usage:{input_tokens:100,output_tokens:20}, total_cost_usd:0.05}))"`;
  // este teste é o único do arquivo que faz spawn de verdade (os outros usam
  // spawnImpl falso): precisa que o WORKSPACE (cwd do spawn) exista de fato
  fs.mkdirSync(path.join(FAROL_HOME, 'workspace'), { recursive: true });
  try {
    await assert.rejects(() => runClaudeStream(engine, '/pr-review x', { account: 'bob', id: 'a1' }));
  } finally {
    delete process.env.FAROL_HEADLESS_CMD;
  }
  assert.equal(chamadas.length, 1, 'recordUsage foi chamado mesmo com is_error:true');
  assert.equal(chamadas[0].resultEvent.is_error, true);
  assert.equal(chamadas[0].resultEvent.usage.input_tokens, 100);
  assert.equal(chamadas[0].profileId, 'chave-bob', 'authProfileId do perfil apikey resolvido chega em recordUsage');
});

test('runClaudeStream: cancelamento DEPOIS do result ainda registra o consumo (auditoria 10/08)', async () => {
  // o kill pode chegar na janela entre a última linha do stdout (o result) e o close
  // do processo: o gasto está em mãos e tem que entrar no registro, mesmo com a
  // sessão terminando como cancelada. Antes o branch de cancelled vinha primeiro e
  // descartava o resultEvent inteiro.
  const chamadas = [];
  const engine = engineFalso();
  engine.recordUsage = (id, account, resultEvent) => { chamadas.push({ id, resultEvent }); };
  const child = filhoStream();
  spawnImpl = () => child;
  const p = runClaudeStream(engine, 'prompt', { id: 'sess-c1', account: 'trabalho' });
  spawnImpl = null;

  child.stdout.write(JSON.stringify({ type: 'result', is_error: false, result: 'ok', usage: { input_tokens: 50, output_tokens: 9 }, total_cost_usd: 0.02 }) + '\n');
  assert.equal(cancelSession(engine, 'sess-c1').ok, true);
  child.stdout.end();
  child.emit('close', null);

  await assert.rejects(p, (err) => {
    assert.equal(err.cancelled, true, 'a sessão continua terminando como cancelada');
    return true;
  });
  assert.equal(chamadas.length, 1, 'o consumo já parseado não pode ser descartado pelo cancelamento');
  assert.equal(chamadas[0].resultEvent.usage.input_tokens, 50);
  assert.equal(chamadas[0].resultEvent.farol_cancelled, true, 'a linha do log tem que sair como cancelada, não ok');
});

test('runClaudeStream: repassa opts.ref pra recordUsage (Task 4, plumbing PR/chat/ferramenta)', async () => {
  const chamadas = [];
  const engine = engineFalso();
  engine.recordUsage = (id, account, resultEvent, model, profileId, ref) => {
    chamadas.push({ id, account, resultEvent, model, profileId, ref });
  };
  process.env.FAROL_HEADLESS_CMD = `node -e "console.log(JSON.stringify({type:'result', is_error:false, result:'ok', usage:{input_tokens:1,output_tokens:1}, total_cost_usd:0.01}))"`;
  fs.mkdirSync(path.join(FAROL_HOME, 'workspace'), { recursive: true });
  try {
    const res = await runClaudeStream(engine, 'prompt', { id: 'a1', account: 'trabalho', ref: 'biudtech/farol#88' });
    assert.equal(res.text, 'ok');
  } finally {
    delete process.env.FAROL_HEADLESS_CMD;
  }
  assert.equal(chamadas.length, 1);
  assert.equal(chamadas[0].ref, 'biudtech/farol#88', 'opts.ref precisa chegar em recordUsage');
});

test('runClaudeStream: erro após api_retry ganha sufixo de reconexão e err.sessionId (Task 1)', async () => {
  const child = filhoStream();
  spawnImpl = () => child;
  const p = runClaudeStream(engineFalso(), 'prompt', {});
  spawnImpl = null;

  child.stdout.write(JSON.stringify({ type: 'system', subtype: 'init', session_id: 'abc-123' }) + '\n');
  child.stdout.write(JSON.stringify({ type: 'system', subtype: 'api_retry', attempt: 1, max_retries: 10 }) + '\n');
  child.stdout.write(JSON.stringify({ type: 'system', subtype: 'api_retry', attempt: 2, max_retries: 10 }) + '\n');
  child.stdout.write(JSON.stringify({ type: 'result', is_error: true, result: 'API Error: Connection error' }) + '\n');
  child.stdout.once('end', () => child.emit('close', 1));
  child.stdout.end();

  await assert.rejects(p, (err) => {
    assert.match(err.message, /após 2 tentativa\(s\) de reconexão/);
    assert.equal(err.sessionId, 'abc-123');
    return true;
  });
});

test('runClaudeStream: sem api_retry, a mensagem de erro NÃO ganha o sufixo (Task 1)', async () => {
  const child = filhoStream();
  spawnImpl = () => child;
  const p = runClaudeStream(engineFalso(), 'prompt', {});
  spawnImpl = null;

  child.stdout.write(JSON.stringify({ type: 'system', subtype: 'init', session_id: 'abc-123' }) + '\n');
  child.stdout.write(JSON.stringify({ type: 'result', is_error: true, result: 'API Error: Connection error' }) + '\n');
  child.stdout.once('end', () => child.emit('close', 1));
  child.stdout.end();

  await assert.rejects(p, (err) => {
    assert.doesNotMatch(err.message, /tentativa\(s\) de reconexão/);
    assert.equal(err.sessionId, 'abc-123');
    return true;
  });
});

test('runClaudeStream: stdin tem handler de error (EPIPE de processo morto não derruba o engine) (B4)', async () => {
  const child = filhoStream();
  spawnImpl = () => child;
  const p = runClaudeStream(engineFalso(), 'x'.repeat(128 * 1024), {}); // prompt maior que o pipe de 64KB
  spawnImpl = null;

  const handlers = child.stdin.listenerCount('error');
  // só emite se tem quem ouça: sem handler, o emit derrubaria o PROCESSO do teste
  // (uncaughtException), que é exatamente o modo de falha do achado
  if (handlers > 0) {
    child.stdin.emit('error', Object.assign(new Error('write EPIPE'), { code: 'EPIPE', syscall: 'write' }));
  }
  child.stderr.emit('data', 'morreu antes de ler o prompt');
  child.stdout.once('end', () => child.emit('close', 1));
  child.stdout.end();
  await assert.rejects(p, /saiu com código 1/, 'a causa real da morte vem pelo close, não pelo EPIPE');

  assert.ok(handlers >= 1, 'child.stdin sem handler de error: EPIPE assíncrono vira uncaughtException e mata o engine');
});

test('runClaudeStream: quatro Reads na mesma mensagem só contam após cada conteúdo completo retornar', async () => {
  const scopeRoot = fs.mkdtempSync(path.join(FAROL_HOME, 'scope-'));
  const review = { scopeRoot, filesRead: new Set() };
  const engine = engineFalso(); engine.config.reviewBatchedReads = true; engine.activeReviews = new Map([['batch', review]]);
  const names = ['a.js', 'b.js', 'c.js', 'd.js'];
  for (const name of names) fs.writeFileSync(path.join(scopeRoot, name), 'one\ntwo\n');
  const child = filhoStream(); spawnImpl = () => child;
  const pending = runClaudeStream(engine, 'prompt', { id: 'batch' }); spawnImpl = null;
  const send = event => child.stdout.write(JSON.stringify(event) + '\n');
  send({ type: 'assistant', message: { content: names.map(name => ({ type: 'tool_use', name: 'Read', id: name, input: { file_path: path.join(scopeRoot, name) } })) } });
  assert.equal(review.filesRead.size, 0);
  for (const name of names.slice(0, 3)) send({ type: 'user',
    tool_use_result: { type: 'text', file: { filePath: path.join(scopeRoot, name), content: 'one\ntwo\n', startLine: 1, numLines: 2, totalLines: 2 } },
    message: { content: [{ type: 'tool_result', tool_use_id: name, content: ' 1→one\n 2→two' }] } });
  send({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'd.js', is_error: true, content: 'Read failed' }] } });
  send({ type: 'result', result: 'done' });
  child.stdout.once('end', () => child.emit('close', 0)); child.stdout.end(); await pending;
  assert.deepEqual([...review.filesRead].sort(), names.slice(0, 3));
});

test('runClaudeStream: no modo padrão o Read parcial credita como antes e a divergência vai ao arquivo próprio ao fim da sessão', async () => {
  const scopeRoot = fs.mkdtempSync(path.join(FAROL_HOME, 'scope-'));
  const review = { scopeRoot, filesRead: new Set(), keys: ['o/r#3'] };
  const linhas = [];
  const { ARQUIVO_DE_MEDICOES } = await import('../lib/engine/medicoes-leitura.js');
  fs.rmSync(ARQUIVO_DE_MEDICOES, { force: true });
  const lidas = () => (fs.existsSync(ARQUIVO_DE_MEDICOES) ? fs.readFileSync(ARQUIVO_DE_MEDICOES, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) : []);
  const engine = engineFalso(); engine.activeReviews = new Map([['sombra', review]]);
  engine.log = (nivel, texto) => linhas.push(`${nivel} ${texto}`);
  fs.writeFileSync(path.join(scopeRoot, 'a.js'), 'one\ntwo\nthree\n');
  const child = filhoStream(); spawnImpl = () => child;
  const pending = runClaudeStream(engine, 'prompt', { id: 'sombra' }); spawnImpl = null;
  const send = event => child.stdout.write(JSON.stringify(event) + '\n');
  send({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read', id: 'r', input: { file_path: path.join(scopeRoot, 'a.js'), limit: 1 } }] } });
  send({ type: 'user',
    tool_use_result: { type: 'text', file: { filePath: path.join(scopeRoot, 'a.js'), content: 'one', startLine: 1, numLines: 1, totalLines: 3 } },
    message: { content: [{ type: 'tool_result', tool_use_id: 'r', content: ' 1→one' }] } });
  send({ type: 'result', result: 'done' });
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(lidas().length, 0, 'antes do fim a leitura ainda pode se completar');
  child.stdout.once('end', () => child.emit('close', 0)); child.stdout.end(); await pending;
  assert.deepEqual([...review.filesRead], ['a.js']);
  const [m] = lidas();
  assert.deepEqual([m.pr, m.arquivo, m.entregues, m.faltantes], ['o/r#3', 'a.js', [[1, 1]], [[2, 3]]]);
  assert.equal(linhas.filter(l => /sombra|a\.js/.test(l)).length, 0, 'nada de medição no log');
});

// A label <conta>:revisando espera o primeiro conteúdo do modelo (21/11/2026). Medido no código:
// o CLI emite o `init` antes de chamar a API, e a recusa por limite do plano chega depois dele,
// como mensagem sintética do próprio CLI (modelo "<synthetic>", campo `error`), seguida do
// `result` de erro. A label entrava no init e saía na morte. O feed é montado como no review.js.
function labelDoFeed() {
  const timers = [];
  const r = { adicoes: 0, linhas: [] };
  r.tardia = armarLabelTardia({ adicionar: async () => { r.adicoes += 1; return 'eu:revisando'; }, esperaMs: 15000, setTimer: (fn) => timers.push(fn), clearTimer: () => { } });
  r.onEvent = (e) => { if (liberaALabel(e)) r.tardia.aoEvento(); r.linhas.push(e.text); };
  return r;
}

test('label: a sessão que morre por limite antes de conteúdo do modelo não põe a label', async () => {
  const child = filhoStream();
  spawnImpl = () => child;
  const feed = labelDoFeed();
  const p = runClaudeStream(engineFalso(), 'prompt', { onEvent: feed.onEvent });
  spawnImpl = null;
  feed.tardia.aoAdmitir();
  const limite = "You've hit your limit · resets 5:50pm";
  child.stdout.write(JSON.stringify({ type: 'system', subtype: 'init', model: 'claude-opus-5', session_id: 's-lim' }) + '\n');
  child.stdout.write(JSON.stringify({ type: 'assistant', error: 'rate_limit', isApiErrorMessage: true, message: { model: '<synthetic>', content: [{ type: 'text', text: limite }] }, session_id: 's-lim' }) + '\n');
  child.stdout.write(JSON.stringify({ type: 'result', is_error: true, result: limite, session_id: 's-lim' }) + '\n');
  child.stdout.once('end', () => child.emit('close', 1));
  child.stdout.end();
  await assert.rejects(p, /hit your limit/);
  feed.tardia.cancelar();
  assert.equal(await feed.tardia.promessa(), '');
  assert.equal(feed.adicoes, 0, 'nem o init nem a mensagem sintética liberam a label');
  assert.ok(feed.linhas.includes(limite), 'a mensagem do limite continua no feed');
});

test('label: o primeiro texto ou ferramenta do modelo libera a label', async () => {
  const child = filhoStream();
  spawnImpl = () => child;
  const feed = labelDoFeed();
  const p = runClaudeStream(engineFalso(), 'prompt', { onEvent: feed.onEvent });
  spawnImpl = null;
  feed.tardia.aoAdmitir();
  child.stdout.write(JSON.stringify({ type: 'system', subtype: 'init', session_id: 's-ok' }) + '\n');
  assert.equal(feed.adicoes, 0, 'o init sozinho não libera');
  child.stdout.write(JSON.stringify({ type: 'assistant', message: { model: 'claude-opus-5', content: [{ type: 'tool_use', name: 'Read', input: {} }] } }) + '\n');
  child.stdout.write(JSON.stringify({ type: 'result', result: 'ok', session_id: 's-ok' }) + '\n');
  child.stdout.once('end', () => child.emit('close', 0));
  child.stdout.end();
  await p;
  assert.equal(await feed.tardia.promessa(), 'eu:revisando');
  assert.equal(feed.adicoes, 1);
});

test('label: o modelo que só pensa recebe a label pelo prazo de 15 s, sem conteúdo', async () => {
  const child = filhoStream();
  spawnImpl = () => child;
  const timers = [];
  let adicoes = 0;
  const tardia = armarLabelTardia({ adicionar: async () => { adicoes += 1; return 'eu:revisando'; }, esperaMs: 15000, setTimer: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimer: () => { } });
  const p = runClaudeStream(engineFalso(), 'prompt', { onEvent: (e) => { if (liberaALabel(e)) tardia.aoEvento(); } });
  spawnImpl = null;
  tardia.aoAdmitir();
  child.stdout.write(JSON.stringify({ type: 'system', subtype: 'init', session_id: 's-pensa' }) + '\n');
  child.stdout.write(JSON.stringify({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: 'pensando' } } }) + '\n');
  assert.equal(adicoes, 0, 'nem o init nem o pensamento liberam a label');
  assert.deepEqual(timers.map((t) => t.ms), [15000]);
  timers[0].fn();
  assert.equal(await tardia.promessa(), 'eu:revisando');
  assert.equal(adicoes, 1, 'o prazo põe a label na sessão viva que ainda não escreveu');
  child.stdout.write(JSON.stringify({ type: 'result', result: 'ok', session_id: 's-pensa' }) + '\n');
  child.stdout.once('end', () => child.emit('close', 0));
  child.stdout.end();
  await p;
});

// 21/12/2026: o uso do plano chega no `rate_limit_event` de cada chamada ao modelo (Claude Code
// 2.1.353), e a sessão o entrega ao perfil que a atendeu, sem abrir o CLI só para ler o uso.
test('runClaudeStream: o rate_limit_event da sessão vira o uso do plano do perfil que a atendeu', async () => {
  const child = filhoStream();
  const engine = engineFalso();
  const dir = path.join(FAROL_HOME, 'claude', 'assinatura');
  // login de mentira: a sessão de assinatura sem credencial nem abre
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, '.credentials.json'), '{}');
  engine.config = { claudeProfiles: [{ id: 'assinatura', kind: 'dir', dir }] };
  engine.resolveClaudeAuth = () => ({ kind: 'dir', id: 'assinatura', dir });
  spawnImpl = () => child;
  const p = runClaudeStream(engine, 'prompt', { id: 'uso' });
  spawnImpl = null;
  const info = { unifiedWindows: { five_hour: { utilization: 0.4, resetsAt: 1797894000, status: 'allowed' } } };
  child.stdout.write(JSON.stringify({ type: 'system', subtype: 'init', session_id: 's-uso' }) + '\n');
  child.stdout.write(JSON.stringify({ type: 'rate_limit_event', rate_limit_info: info, session_id: 's-uso' }) + '\n');
  child.stdout.write(JSON.stringify({ type: 'result', is_error: false, result: '{}' }) + '\n');
  child.stdout.once('end', () => child.emit('close', 0));
  child.stdout.end();
  await p.catch(() => { /* o desfecho da sessão não é o assunto */ });
  const evento = engine.eventosDoPlano?.get('assinatura');
  assert.ok(evento, 'o evento ficou guardado para o perfil');
  assert.deepEqual(evento.janelas.map((j) => [j.id, j.usado]), [['sessao', 0.4]]);
});
