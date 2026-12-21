// Uso do plano e validade do login do Claude (12/11/2026): o que o `/usage` do CLI vira, o
// aviso de login que vence, a leitura com cache e fila, e o que a tela mostra.
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
process.env.FAROL_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'farol-uso-plano-'));

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
const { TEMPOS } = await import('../lib/constants.js');
const uso = await import('../lib/engine/uso-do-plano.js');
const { perfisParaTela } = await import('../lib/engine/perfil-claude.js');

after(() => { try { fs.rmSync(process.env.FAROL_HOME, { recursive: true, force: true }); } catch { /* best-effort */ } });

const AGORA = Date.parse('2026-11-12T04:30:00Z');
const VENCE = '2026-12-04T11:45:01.476Z';
// a saída real do Claude Code 2.1.322, medida em 12/11/2026
const TEXTO = [
  'You are currently using your subscription to power your Claude Code usage',
  '',
  'Current session: 29% used · resets Nov 12, 5:59am (America/Sao_Paulo)',
  'Current week (all models): 81% used · resets Nov 12, 4:59am (America/Sao_Paulo)',
  'Current week (Fable): 10% used · resets Nov 12, 5am (America/Sao_Paulo)',
  '',
  "What's contributing to your usage?",
].join('\n');

function saida(result, extra = {}) {
  return { ok: true, code: 0, stdout: JSON.stringify({ type: 'result', is_error: false, num_turns: 0, result, ...extra }), stderr: '' };
}

// A pasta do perfil mora dentro do HOME do motor (lib/engine/pasta-do-perfil.js): fora dele o
// perfil não resolve, porque no container só esse volume persiste.
const pasta = (nome) => path.join(process.env.FAROL_HOME, 'claude', nome);
const PERFIL = { id: 'p1', label: 'BIUD-EX-5X', kind: 'dir', dir: pasta('biud') };
const engineCom = (perfis = [PERFIL]) => ({ config: { claudeProfiles: perfis } });

test('resumirUso: as três janelas da saída real, com o reset no fuso do CLI', () => {
  const janelas = uso.resumirUso(TEXTO, AGORA);
  assert.deepEqual(janelas.map((j) => [j.id, j.nome, j.usado]), [['sessao', 'Sessão', 0.29], ['semana', 'Semana', 0.81], ['semana:fable', 'Semana Fable', 0.1]]);
  assert.equal(new Date(janelas[0].reset).toISOString(), '2026-11-12T08:59:00.000Z');
  assert.equal(new Date(janelas[2].reset).toISOString(), '2026-11-12T08:00:00.000Z');
});

test('resumirUso: linha que não casa fica de fora, e texto de outro formato não vira número', () => {
  assert.deepEqual(uso.resumirUso('Total cost: $0.0000\nUsage: 0 input, 0 output', AGORA), []);
  assert.deepEqual(uso.resumirUso('Current session: 140% used', AGORA), []);
  assert.deepEqual(uso.resumirUso(null, AGORA), []);
  const semReset = uso.resumirUso('Current session: 7% used', AGORA);
  assert.deepEqual([semReset[0].usado, semReset[0].reset, semReset[0].resetTexto], [0.07, 0, '']);
});

test('resetEmMs: sem data é a próxima vez da hora; virada do ano; fuso ou texto desconhecido = 0', () => {
  assert.equal(new Date(uso.resetEmMs('6am (America/Sao_Paulo)', AGORA)).toISOString(), '2026-11-12T09:00:00.000Z');
  assert.equal(new Date(uso.resetEmMs('1am (America/Sao_Paulo)', AGORA)).toISOString(), '2026-11-13T04:00:00.000Z');
  const dezembro = Date.parse('2026-12-30T00:00:00Z');
  assert.equal(new Date(uso.resetEmMs('Jan 2, 1pm (America/Sao_Paulo)', dezembro)).toISOString(), '2027-01-02T16:00:00.000Z');
  assert.equal(new Date(uso.resetEmMs('Nov 12, 12pm (UTC)', AGORA)).toISOString(), '2026-11-12T12:00:00.000Z');
  assert.equal(new Date(uso.resetEmMs('Nov 12, 12am (UTC)', AGORA)).toISOString(), '2026-11-12T00:00:00.000Z');
  assert.equal(uso.resetEmMs('6am (Marte/Olimpo)', AGORA), 0);
  assert.equal(uso.resetEmMs('amanhã cedo', AGORA), 0);
});

test('leituraDaSaida: uso e validade; login vencido responde sem janela e sem validade', () => {
  const boa = uso.leituraDaSaida(saida(TEXTO, { credential_expires_at: VENCE }), AGORA);
  assert.equal(boa.ok, true);
  assert.equal(boa.erro, '');
  assert.equal(boa.janelas.length, 3);
  assert.equal(boa.venceEm, Date.parse(VENCE));

  const vencido = uso.leituraDaSaida(saida('Total cost:            $0.0000\nUsage: 0 input'), AGORA);
  assert.deepEqual([vencido.ok, vencido.semLogin, vencido.venceEm, vencido.erro], [false, true, 0, 'sem login válido nesta pasta']);

  // o texto mudou, a validade continua saindo do campo próprio
  const mudou = uso.leituraDaSaida(saida('Sessão: 29%', { credential_expires_at: VENCE }), AGORA);
  assert.deepEqual([mudou.ok, mudou.venceEm, mudou.erro], [false, Date.parse(VENCE), 'o Claude Code mudou o formato do uso']);
});

test('leituraDaSaida: sem JSON e prazo estourado têm motivo próprio; aviso antes do JSON não atrapalha', () => {
  assert.equal(uso.leituraDaSaida({ ok: false, code: 1, stdout: 'erro qualquer', stderr: '' }, AGORA).erro, 'o Claude Code não devolveu o uso');
  assert.equal(uso.leituraDaSaida({ ok: false, code: null, stdout: '', stderr: '' }, AGORA).erro, 'o Claude Code não respondeu a tempo');
  const comAviso = saida(TEXTO, { credential_expires_at: VENCE });
  comAviso.stdout = `aviso de atualização\n${comAviso.stdout}\n`;
  assert.equal(uso.leituraDaSaida(comAviso, AGORA).ok, true);
});

test('pastaDoUso: só assinatura do Claude por pasta; sem pasta informada, a do próprio perfil sob o HOME', () => {
  assert.deepEqual(uso.pastaDoUso(PERFIL), { dir: pasta('biud') });
  assert.deepEqual(uso.pastaDoUso({ id: 'novo', kind: 'dir' }), { dir: pasta('novo') });
  for (const p of [{ id: 'a', kind: 'apikey', apiKey: 'k' }, { id: 'm', kind: 'maquina' }, { id: 'o', kind: 'openrouter', apiKey: 'k' }, { id: 'c', kind: 'codex' }, { id: 'g', kind: 'agy' }, { id: 'f', kind: 'dir', dir: '/fora/do/home' }, null]) {
    assert.equal(uso.pastaDoUso(p), null);
  }
});

test('avisoDeVencimento: longe não avisa; cada faixa tem chave própria; login renovado volta a avisar', () => {
  const vence = AGORA + 10 * TEMPOS.DIA_MS;
  assert.equal(uso.avisoDeVencimento(PERFIL, vence, AGORA), null);
  assert.equal(uso.avisoDeVencimento(PERFIL, 0, AGORA), null);
  const perto = uso.avisoDeVencimento(PERFIL, vence, vence - 2 * TEMPOS.DIA_MS);
  const ultimo = uso.avisoDeVencimento(PERFIL, vence, vence - TEMPOS.HORA_MS);
  const vencido = uso.avisoDeVencimento(PERFIL, vence, vence + 1);
  assert.equal(new Set([perto.chave, ultimo.chave, vencido.chave]).size, 3);
  assert.match(perto.texto, /BIUD-EX-5X vence em/);
  assert.match(vencido.texto, /BIUD-EX-5X venceu em/);
  assert.match(perto.texto, /Renove fazendo o login da assinatura de novo, pela API do motor/);
  assert.doesNotMatch(perto.texto + vencido.texto, /Plano e chaves|Sistema >/, 'não aponta para tela que saiu');
  const renovado = uso.avisoDeVencimento(PERFIL, vence + 28 * TEMPOS.DIA_MS, vence + 26 * TEMPOS.DIA_MS);
  assert.notEqual(renovado.chave, perto.chave);
});

test('avisar: um toast por faixa, não um por leitura', () => {
  const toasts = [];
  const engine = { ...engineCom(), emit: (ev, dado) => toasts.push([ev, dado]) };
  const leitura = { venceEm: AGORA + TEMPOS.DIA_MS * 2 };
  uso.avisar(engine, PERFIL, leitura, AGORA);
  uso.avisar(engine, PERFIL, leitura, AGORA + TEMPOS.HORA_MS);
  // a validade lida de novo com segundos de diferença é a mesma validade
  uso.avisar(engine, PERFIL, { venceEm: leitura.venceEm + 1500 }, AGORA + 2 * TEMPOS.HORA_MS);
  assert.equal(toasts.length, 1);
  assert.deepEqual([toasts[0][0], toasts[0][1].kind], ['toast', 'info']);
  uso.avisar(engine, PERFIL, leitura, leitura.venceEm - TEMPOS.HORA_MS);
  assert.equal(toasts.length, 2);
  assert.equal(toasts[1][1].kind, 'error', 'no último dia o aviso é de erro');
});

test('lerUso: cache curto, leitura única por perfil e uma de cada vez na máquina', async () => {
  const engine = engineCom([PERFIL, { id: 'p2', label: 'Outro', kind: 'dir', dir: pasta('outro') }]);
  const chamadas = [];
  let abertas = 0;
  let pico = 0;
  const rodar = async (dir, comando, opts) => {
    chamadas.push({ dir, comando, opts });
    abertas += 1;
    pico = Math.max(pico, abertas);
    await new Promise((r) => setTimeout(r, 5));
    abertas -= 1;
    return saida(TEXTO, { credential_expires_at: VENCE });
  };
  const [a, b, c] = await Promise.all([
    uso.lerUso(engine, PERFIL, { rodar }),
    uso.lerUso(engine, PERFIL, { rodar }),
    uso.lerUso(engine, engine.config.claudeProfiles[1], { rodar }),
  ]);
  assert.equal(a, b, 'quem chega no meio espera a mesma leitura');
  assert.equal(c.ok, true);
  assert.equal(chamadas.length, 2);
  assert.equal(pico, 1, 'nunca dois CLIs ao mesmo tempo');
  assert.equal(chamadas[0].comando, uso.COMANDO);
  assert.match(chamadas[0].comando, /^claude -p "\/usage" --output-format json/);
  assert.equal(chamadas[0].opts.timeout, TEMPOS.CLAUDE_USO_LIMITE_MS);

  await uso.lerUso(engine, PERFIL, { rodar });
  assert.equal(chamadas.length, 2, 'dentro do cache não abre o CLI');
  await uso.lerUso(engine, PERFIL, { rodar, agora: Date.now() + TEMPOS.CLAUDE_USO_CACHE_MS + 1 });
  assert.equal(chamadas.length, 3, 'cache vencido lê de novo');
  await uso.lerUso(engine, PERFIL, { rodar, forcar: true });
  assert.equal(chamadas.length, 4);
});

test('lerUso: perfil que não é assinatura não abre o CLI, e o CLI que lança vira leitura com erro', async () => {
  const engine = engineCom([{ id: 'k', kind: 'apikey', apiKey: 'x' }, PERFIL]);
  let chamou = 0;
  assert.equal(await uso.lerUso(engine, engine.config.claudeProfiles[0], { rodar: async () => { chamou += 1; } }), null);
  assert.equal(chamou, 0);
  // a mensagem da exceção traz caminho da máquina: vai ao log uma vez, nunca à tela
  const logs = [];
  engine.log = (nivel, texto) => logs.push([nivel, texto]);
  const lanca = async () => { throw new Error("EACCES: copyfile 'C:\\Users\\alguem\\.claude-x\\.claude.json'"); };
  const l = await uso.lerUso(engine, PERFIL, { rodar: lanca });
  assert.deepEqual([l.ok, l.erro, l.janelas.length], [false, uso.ERRO_DE_LEITURA, 0]);
  await uso.lerUso(engine, PERFIL, { rodar: lanca, forcar: true });
  assert.equal(logs.length, 1);
  assert.match(logs[0][1], /BIUD-EX-5X: EACCES/);
  assert.equal(JSON.stringify(uso.usoParaTela(engine, PERFIL, AGORA)).includes('alguem'), false);
});

test('falha de passagem mantém a última leitura boa, marcada; depois de uma hora ela sai', async () => {
  const engine = engineCom();
  const boa = await uso.lerUso(engine, PERFIL, { rodar: async () => saida(TEXTO, { credential_expires_at: VENCE }) });
  const semResposta = async () => ({ ok: false, code: null, stdout: '', stderr: '' });
  const l = await uso.lerUso(engine, PERFIL, { rodar: semResposta, forcar: true });
  assert.deepEqual([l.ok, l.desatualizado, l.janelas.length, l.venceEm, l.lidaEm], [true, true, 3, boa.venceEm, boa.em]);
  assert.equal(l.erro, 'o Claude Code não respondeu a tempo');
  const tela = uso.usoParaTela(engine, PERFIL, AGORA);
  assert.deepEqual([tela.desatualizado, tela.lidaEm], [true, boa.em]);
  assert.deepEqual(tela.janelas, l.janelas, 'a última leitura boa segue na projeção, com as janelas dela');
  assert.equal(tela.janelas[0].usado, 0.29);

  const velha = { ...boa, em: boa.em - TEMPOS.HORA_MS - 1 };
  const nova = { ok: false, respondeu: false, erro: 'x', semLogin: false, janelas: [], venceEm: 0, em: boa.em };
  assert.equal(uso.comAnterior(nova, velha), nova, 'leitura boa com mais de uma hora não é mantida');
});

test('login que venceu continua dizendo quando venceu; validade no futuro não é herdada', () => {
  const semLogin = { ok: false, respondeu: true, semLogin: true, erro: 'sem login válido nesta pasta', janelas: [], venceEm: 0, em: AGORA };
  const vencida = uso.comAnterior(semLogin, { ok: true, venceEm: AGORA - TEMPOS.HORA_MS, em: AGORA - 2 * TEMPOS.HORA_MS });
  assert.equal(vencida.venceEm, AGORA - TEMPOS.HORA_MS);
  assert.equal(uso.faixaDoVencimento(vencida.venceEm, AGORA), 'vencido');
  assert.equal(uso.comAnterior(semLogin, { ok: true, venceEm: AGORA + TEMPOS.DIA_MS, em: AGORA - TEMPOS.HORA_MS }).venceEm, 0, 'logout antes do prazo não vira vencimento');
});

test('agendarLeitura: só o engine ligado no boot lê, e a leitura avisa e atualiza a tela', async () => {
  const eventos = [];
  let abriu = 0;
  const rodar = async () => { abriu += 1; return saida(TEXTO, { credential_expires_at: new Date(Date.now() + TEMPOS.DIA_MS * 2).toISOString() }); };
  // um engine de teste com ghEnv e tudo, como o `new Engine()` da suíte: sem a chave, nada abre
  const engine = { ...engineCom(), ghEnv: () => ({}), emit: (ev, d) => eventos.push([ev, d.kind]), pushState: () => eventos.push(['pushState']) };
  uso.agendarLeitura(engine, PERFIL, Date.now(), rodar);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(abriu, 0);

  engine.usoDoPlanoLigado = true;
  uso.agendarLeitura(engine, PERFIL, Date.now(), rodar);
  uso.agendarLeitura(engine, PERFIL, Date.now(), rodar);
  await engine.filaDoUsoDoPlano;
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(abriu, 1, 'leitura em andamento não agenda outra');
  assert.deepEqual(eventos, [['toast', 'info'], ['pushState']]);
  uso.agendarLeitura(engine, PERFIL, Date.now(), rodar);
  assert.equal(abriu, 1, 'leitura fresca não reagenda: o pushState não vira laço');
});

test('esquecerPasta: login refeito apaga a leitura guardada dos perfis daquela pasta', async () => {
  const outro = { id: 'p2', label: 'Outro', kind: 'dir', dir: pasta('outro') };
  const engine = engineCom([PERFIL, outro]);
  for (const p of engine.config.claudeProfiles) await uso.lerUso(engine, p, { rodar: async () => saida(TEXTO, { credential_expires_at: VENCE }) });
  uso.esquecerPasta(engine, PERFIL.dir);
  assert.deepEqual([...engine.usosDoPlano.keys()], ['p2']);
});

test('pasta do perfil editada: o uso da conta anterior não aparece no perfil, nem o de uma leitura em curso', async () => {
  const engine = engineCom();
  await uso.lerUso(engine, PERFIL, { rodar: async () => saida(TEXTO, { credential_expires_at: VENCE }) });
  assert.equal(uso.usoParaTela(engine, PERFIL, AGORA).lido, true);

  // a tela troca a pasta e o id continua o mesmo
  const editado = { ...PERFIL, dir: pasta('outra-conta') };
  engine.config.claudeProfiles = [editado];
  assert.deepEqual(uso.usoParaTela(engine, editado, AGORA), { lido: false });
  const pastas = [];
  const nova = await uso.lerUso(engine, editado, { rodar: async (dir) => { pastas.push(dir); return saida('Current session: 5% used', { credential_expires_at: VENCE }); } });
  assert.deepEqual(pastas, [pasta('outra-conta')], 'o cache da pasta antiga não atende a nova');
  assert.equal(nova.janelas[0].usado, 0.05);

  // leitura em curso quando a pasta muda de novo: o resultado não entra no perfil
  let soltar;
  const lenta = uso.lerUso(engine, editado, { forcar: true, rodar: () => new Promise((r) => { soltar = () => r(saida(TEXTO, { credential_expires_at: VENCE })); }) });
  await new Promise((r) => setTimeout(r, 0));
  const terceiro = { ...PERFIL, dir: pasta('terceira') };
  engine.config.claudeProfiles = [terceiro];
  soltar();
  await lenta;
  assert.deepEqual(uso.usoParaTela(engine, terceiro, AGORA), { lido: false });
  assert.equal(engine.usosDoPlano.has(PERFIL.id), false);
});

test('resetEmMs: troca de horário de verão e leitura na virada do ano', () => {
  // 1/11/2026 02:00 em Nova York o relógio volta uma hora; 8/3/2026 02:00 ele adianta
  assert.equal(new Date(uso.resetEmMs('Nov 1, 3am (America/New_York)', Date.parse('2026-10-31T12:00:00Z'))).toISOString(), '2026-11-01T08:00:00.000Z');
  assert.equal(new Date(uso.resetEmMs('Mar 8, 4am (America/New_York)', Date.parse('2026-03-07T12:00:00Z'))).toISOString(), '2026-03-08T08:00:00.000Z');
  // reset sem data que cai amanhã, atravessando a troca: a hora do relógio é a pedida
  assert.equal(new Date(uso.resetEmMs('6am (America/New_York)', Date.parse('2026-10-31T12:00:00Z'))).toISOString(), '2026-11-01T11:00:00.000Z');
  assert.equal(new Date(uso.resetEmMs('6am (America/New_York)', Date.parse('2026-03-07T12:00:00Z'))).toISOString(), '2026-03-08T10:00:00.000Z');
  // reset de 31/12 lido já em 1/1: é o de ontem, não o do fim do ano que começa
  assert.equal(new Date(uso.resetEmMs('Dec 31, 11pm (UTC)', Date.parse('2027-01-01T00:30:00Z'))).toISOString(), '2026-12-31T23:00:00.000Z');
});

test('leituraDaSaida: processo que não abriu (ENOENT) não é prazo estourado', () => {
  assert.equal(uso.leituraDaSaida({ ok: false, code: 'ENOENT', stdout: '', stderr: '' }, AGORA).erro, 'o Claude Code não devolveu o uso');
});

test('usoParaTela: allowlist sem pasta nem conta, com a faixa do login; fora da assinatura é null', async () => {
  const engine = engineCom();
  assert.deepEqual(uso.usoParaTela(engine, PERFIL, AGORA), { lido: false });
  await uso.lerUso(engine, PERFIL, { rodar: async () => saida(TEXTO, { credential_expires_at: VENCE }) });
  const tela = uso.usoParaTela(engine, PERFIL, Date.parse(VENCE) - TEMPOS.DIA_MS * 2);
  assert.deepEqual(Object.keys(tela).sort(), ['desatualizado', 'em', 'erro', 'faixaDoLogin', 'janelas', 'lidaEm', 'lido', 'ok', 'venceEm']);
  assert.equal(tela.faixaDoLogin, 'perto');
  assert.equal(JSON.stringify(tela).includes('biud'), false);
  assert.equal(uso.usoParaTela(engine, { id: 'g', kind: 'agy' }, AGORA), null);
});

test('perfisParaTela: todo perfil de assinatura leva o uso; o de chave de API não', async () => {
  const perfis = [PERFIL, { id: 'p2', label: 'Outra', kind: 'dir', dir: pasta('dois') }, { id: 'k', label: 'Chave', kind: 'apikey', apiKey: 'sk-x' }];
  const engine = { config: { claudeProfiles: perfis, claudeProfileId: 'p1', accounts: [] } };
  await uso.lerUso(engine, perfis[1], { rodar: async () => saida(TEXTO, { credential_expires_at: VENCE }) });
  const tela = perfisParaTela(engine, AGORA);
  assert.deepEqual(tela.problemas, []);
  assert.deepEqual(Object.keys(tela.uso).sort(), ['p1', 'p2']);
  assert.deepEqual(tela.uso.p1, { lido: false });
  assert.equal(tela.uso.p2.janelas.length, 3);
  assert.equal(JSON.stringify(tela).includes(process.env.FAROL_HOME), false, 'a pasta não vai para a tela');
});

// O Claude Code 2.1.353 (medido em 21/12/2026) devolve o `/usage` sem janelas e manda o uso no
// `rate_limit_event` de toda chamada ao modelo. Este é o evento real, com os ids trocados.
const NOVO = 'You are currently using your subscription to power your Claude Code usage';
const EVENTO = {
  status: 'allowed', resetsAt: 1797894000, rateLimitType: 'five_hour', overageStatus: 'rejected', isUsingOverage: false,
  unifiedWindows: {
    five_hour: { utilization: 0.12, resetsAt: 1797894000, status: 'allowed' },
    seven_day: { utilization: 0.17, resetsAt: 1798099200, status: 'allowed' },
  },
  usageScopes: { others: { abc: { utilization: 0, resets_at: 1798099200, at_limit: false } } },
};
const streamCom = (info) => ({
  ok: true, code: 0, stderr: '',
  stdout: [{ type: 'system', subtype: 'init' }, { type: 'assistant', message: { content: [] } }, { type: 'rate_limit_event', rate_limit_info: info }, { type: 'result' }]
    .map((e) => JSON.stringify(e)).join('\n'),
});

test('janelasDoEvento: as duas janelas do evento real, com o reset em ms e o texto para a tela', () => {
  const janelas = uso.janelasDoEvento(EVENTO);
  assert.deepEqual(janelas.map((j) => [j.id, j.nome, j.usado, j.reset]), [['sessao', 'Sessão', 0.12, 1797894000000], ['semana', 'Semana', 0.17, 1798099200000]]);
  assert.ok(janelas.every((j) => j.resetTexto.length > 0));
});

test('janelasDoEvento: recusada vale cheia, semana de um modelo tem id próprio, forma estranha não vira número', () => {
  const janelas = uso.janelasDoEvento({ unifiedWindows: {
    five_hour: { utilization: 0.97, resetsAt: 10, status: 'rejected' },
    seven_day_opus: { utilization: 1.4, resetsAt: 20 },
    overage: { utilization: 0.5 },
    seven_day: { utilization: 'muito' },
  } });
  assert.deepEqual(janelas.map((j) => [j.id, j.nome, j.usado]), [['sessao', 'Sessão', 1], ['semana:opus', 'Semana Opus', 1]]);
  assert.deepEqual(uso.janelasDoEvento(null), []);
  assert.deepEqual(uso.janelasDoEvento({ unifiedWindows: 'x' }), []);
  assert.deepEqual(uso.janelasDoEvento({ unifiedWindows: { five_hour: { utilization: -1 } } }), []);
});

test('eventoDaSaida: o último evento de limite do stream; sem ele, null', () => {
  assert.deepEqual(uso.eventoDaSaida(streamCom(EVENTO).stdout), EVENTO);
  assert.equal(uso.eventoDaSaida('{"type":"result"}\nnão é json'), null);
  assert.equal(uso.eventoDaSaida(null), null);
});

test('lerUso com o CLI novo: a validade vem do /usage e as janelas, da sonda', async () => {
  const engine = engineCom();
  const comandos = [];
  const rodar = async (dir, comando) => {
    comandos.push(comando);
    return comando === uso.SONDA ? streamCom(EVENTO) : saida(NOVO, { credential_expires_at: VENCE });
  };
  const l = await uso.lerUso(engine, PERFIL, { rodar });
  assert.deepEqual(comandos, [uso.COMANDO, uso.SONDA]);
  assert.match(uso.SONDA, /--model haiku/);
  assert.match(uso.SONDA, /--tools ""/);
  assert.deepEqual([l.ok, l.erro, l.venceEm], [true, '', Date.parse(VENCE)]);
  assert.deepEqual(l.janelas.map((j) => [j.id, j.usado]), [['sessao', 0.12], ['semana', 0.17]]);
  assert.equal(uso.usoParaTela(engine, PERFIL).janelas.length, 2);

  // dentro do cache a leitura forçada usa o evento que a sonda deixou, sem chamar o modelo de novo
  await uso.lerUso(engine, PERFIL, { rodar, forcar: true });
  assert.deepEqual(comandos, [uso.COMANDO, uso.SONDA, uso.COMANDO]);
});

test('o evento de uma revisão atualiza a tela na hora e dispensa a sonda', async () => {
  const engine = engineCom();
  const comandos = [];
  const rodar = async (dir, comando) => {
    comandos.push(comando);
    return comando === uso.SONDA ? streamCom(EVENTO) : saida(NOVO, { credential_expires_at: VENCE });
  };
  assert.equal(uso.registrarEvento(engine, PERFIL.id, EVENTO), true);
  const l = await uso.lerUso(engine, PERFIL, { rodar });
  assert.deepEqual(comandos, [uso.COMANDO], 'evento recente: a sonda não roda');
  assert.equal(l.janelas[1].usado, 0.17);

  const cheia = { unifiedWindows: { ...EVENTO.unifiedWindows, five_hour: { utilization: 1, resetsAt: 1797894000, status: 'rejected' } } };
  uso.registrarEvento(engine, PERFIL.id, cheia);
  assert.equal(uso.usoParaTela(engine, PERFIL).janelas[0].usado, 1, 'a leitura guardada ganha as janelas novas');

  assert.equal(uso.registrarEvento(engine, 'nao-existe', EVENTO), false);
  assert.equal(uso.registrarEvento(engine, PERFIL.id, { semJanelas: true }), false);
});

test('lerUso com o CLI novo: sonda sem evento diz o motivo, e login vencido não chama o modelo', async () => {
  const engine = engineCom();
  const semEvento = await uso.lerUso(engine, PERFIL, {
    rodar: async (dir, comando) => (comando === uso.SONDA ? { ok: true, code: 0, stdout: '{"type":"result"}', stderr: '' } : saida(NOVO, { credential_expires_at: VENCE })),
  });
  assert.deepEqual([semEvento.ok, semEvento.erro], [false, 'o Claude Code não informou o uso do plano']);

  const outro = engineCom();
  const comandos = [];
  const vencido = await uso.lerUso(outro, PERFIL, { rodar: async (dir, comando) => { comandos.push(comando); return saida(NOVO); } });
  assert.deepEqual(comandos, [uso.COMANDO]);
  assert.equal(vencido.semLogin, true);
});
