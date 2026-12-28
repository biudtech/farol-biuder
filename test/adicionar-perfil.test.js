// Adicionar perfil pela tela e a conta em uso agora (pedido do dono de 28/12/2026: "faz o botão
// de adicionar perfil na tela, deixa evidente qual conta está ativa no momento").
//
// A rota POST /api/claude/profile-add só ACRESCENTA um perfil de assinatura: o corpo traz o nome
// e mais nada, o id nasce no motor e a gravação parte da lista que o motor tem em memória. Os
// perfis que já existem (a chave do perfil de chave, a pasta do perfil de assinatura) não passam
// pela tela, então não há como perdê-los. `claudePerfis.emUso` diz qual perfil a próxima sessão
// usa; o porquê de uma troca a tela tira de `claudePerfis.limites`.
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import http from 'node:http';

const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'farol-adicionar-perfil-'));
process.env.FAROL_HOME = HOME;

import { test, after } from 'node:test';
import assert from 'node:assert/strict';

const { Engine } = await import('../server.js');
const { startServer } = await import('../lib/http-server.js');
const { CONFIG_FILE, CLAUDE_PERFIS_DIR, LIMITE_PLANO_FILE } = await import('../lib/paths.js');
const { adicionarPerfil } = await import('../lib/engine/adicionar-perfil.js');
const { ID_DE_PASTA } = await import('../lib/engine/pasta-do-perfil.js');
const { perfisParaTela } = await import('../lib/engine/perfil-claude.js');
const { registrarLimite } = await import('../lib/engine/limite-plano.js');
const { classeDaRota } = await import('../lib/local-auth/inventario.js');

after(() => { try { fs.rmSync(HOME, { recursive: true, force: true }); } catch { /* best-effort */ } });

const CHAVE = 'sk-ant-CHAVEFALSA-do-adicionar-0123456789';
const PASTA = path.join(HOME, 'claude-do-arquivo');
const CHAVEADO = { id: 'k1', label: 'Chave', kind: 'apikey', apiKey: CHAVE, baseUrl: '' };
const PLANO = { id: 's1', label: 'Plano', kind: 'dir', dir: PASTA };
const HORA = 3600e3;

function engineCom(perfis = [CHAVEADO, PLANO], padrao = 'k1') {
  try { fs.rmSync(LIMITE_PLANO_FILE, { force: true }); } catch { /* best-effort */ }
  const e = new Engine();
  e.logs = [];
  e.log = (nivel, texto) => { e.logs.push([nivel, texto]); };
  e.doctor = async () => ({});
  e.config.port = 0;
  e.updateSettings({ claudeProfiles: perfis, claudeProfileId: padrao }, 'teste');
  return e;
}
const noDisco = () => JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
const travar = (e, perfil, ate, opcoes = {}) => registrarLimite(e, 'eu', ate, Date.now(), { ...opcoes, auth: { kind: perfil.kind, id: perfil.id } });

test('acrescenta por último, sem mexer nos perfis que já existem nem no padrão', () => {
  const e = engineCom();
  const r = adicionarPerfil(e, { label: '  Conta   da  Sana ' }, 'teste');
  assert.equal(r.ok, true);
  assert.deepEqual(r.ignoradas, []);
  assert.match(r.id, /^perfil-[0-9a-f]{8}$/);
  assert.match(r.id, ID_DE_PASTA);
  assert.deepEqual(e.config.claudeProfiles, [CHAVEADO, PLANO, { id: r.id, label: 'Conta da Sana', kind: 'dir', dir: '' }]);
  assert.equal(e.config.claudeProfileId, 'k1');
  // no arquivo também: a chave e a pasta dos outros continuam lá
  assert.deepEqual(noDisco().claudeProfiles, e.config.claudeProfiles);
  assert.equal(noDisco().claudeProfileId, 'k1');
  // a resposta é a config como sai do motor: do perfil de chave, só temChave
  assert.equal(JSON.stringify(r).includes('CHAVEFALSA'), false, 'a chave não sai na resposta');
  assert.deepEqual(r.config.claudeProfiles.map((p) => p.id), ['k1', 's1', r.id]);
  assert.equal(r.config.claudeProfiles[0].temChave, true);
  assert.deepEqual(r.config.claudeProfiles[2], { id: r.id, label: 'Conta da Sana', kind: 'dir', dir: '' });
  // a pasta não nasce aqui: quem cria é o login
  assert.equal(fs.existsSync(path.join(CLAUDE_PERFIS_DIR, r.id)), false);
  assert.equal(e.logs.some(([nivel, texto]) => nivel === 'INFO' && texto.includes(r.id) && texto.includes('Conta da Sana')), true);
});

test('só o nome é lido do corpo: id, tipo, pasta, chave e endereço vindos da tela são ignorados', () => {
  const e = engineCom();
  const r = adicionarPerfil(e, { label: 'Outra', id: 'k1', kind: 'apikey', dir: '/tmp/fora', apiKey: 'sk-da-tela', baseUrl: 'https://x.exemplo.com', claudeProfileId: 'outra' }, 'teste');
  assert.equal(r.ok, true);
  assert.notEqual(r.id, 'k1');
  assert.deepEqual(e.config.claudeProfiles[2], { id: r.id, label: 'Outra', kind: 'dir', dir: '' });
  assert.deepEqual(e.config.claudeProfiles.slice(0, 2), [CHAVEADO, PLANO]);
  assert.equal(e.config.claudeProfileId, 'k1');
});

test('cada recusa diz o motivo e deixa a configuração intocada', () => {
  const e = engineCom();
  const antes = fs.readFileSync(CONFIG_FILE, 'utf8');
  const emMemoria = structuredClone(e.config);
  const casos = [
    [undefined, 'nome_vazio'], [null, 'nome_vazio'], [{}, 'nome_vazio'], [{ label: '' }, 'nome_vazio'], [{ label: '   ' }, 'nome_vazio'],
    [{ label: 42 }, 'nome_vazio'], [{ label: ['Plano 2'] }, 'nome_vazio'],
    [{ label: 'x'.repeat(41) }, 'nome_longo'],
    [{ label: 'Conta\u0000nula' }, 'nome_invalido'], [{ label: 'Duas\nlinhas' }, 'nome_invalido'], [{ label: 'Com\u007fdel' }, 'nome_invalido'],
    [{ label: 'plano' }, 'nome_repetido'], [{ label: '  CHAVE ' }, 'nome_repetido'],
  ];
  for (const [corpo, code] of casos) {
    const r = adicionarPerfil(e, corpo, 'teste');
    assert.equal(r.ok, false, JSON.stringify(corpo));
    assert.equal(r.code, code, JSON.stringify(corpo));
    assert.equal(typeof r.erro === 'string' && r.erro.length > 10, true);
    assert.equal('config' in r, false);
  }
  assert.deepEqual(e.config, emMemoria);
  assert.equal(fs.readFileSync(CONFIG_FILE, 'utf8'), antes);
  // 40 caracteres cabem, e o nome é contado depois de aparado
  assert.equal(adicionarPerfil(e, { label: `  ${'y'.repeat(40)}  ` }, 'teste').ok, true);
});

test('perfil sem nome é reconhecido pelo id: nome igual ao id de um perfil sem rótulo é repetido', () => {
  const e = engineCom([{ id: 'sem-rotulo', label: '', kind: 'dir', dir: '' }], 'sem-rotulo');
  assert.equal(adicionarPerfil(e, { label: 'Sem-Rotulo' }, 'teste').code, 'nome_repetido');
});

test('o teto é de 12 perfis', () => {
  const doze = Array.from({ length: 12 }, (_, i) => ({ id: `p${i}`, label: `Perfil ${i}`, kind: 'dir', dir: '' }));
  const e = engineCom(doze, 'p0');
  const r = adicionarPerfil(e, { label: 'O décimo terceiro' }, 'teste');
  assert.equal(r.ok, false);
  assert.equal(r.code, 'limite_de_perfis');
  assert.equal(e.config.claudeProfiles.length, 12);
  const onze = engineCom(doze.slice(0, 11), 'p0');
  assert.equal(adicionarPerfil(onze, { label: 'O décimo segundo' }, 'teste').ok, true);
});

test('o id nunca coincide com uma pasta que já existe: pasta órfã daria login herdado', () => {
  const e = engineCom();
  // o sorteio vem de fora só aqui: o primeiro tem pasta em disco, o segundo já está na lista
  fs.mkdirSync(path.join(CLAUDE_PERFIS_DIR, 'perfil-aaaaaaaa'), { recursive: true });
  e.updateSettings({ claudeProfiles: [...e.config.claudeProfiles, { id: 'perfil-bbbbbbbb', label: 'Já existe', kind: 'dir', dir: '' }] }, 'teste');
  const sorteios = ['aaaaaaaa', 'bbbbbbbb', 'cccccccc'];
  const r = adicionarPerfil(e, { label: 'Nova' }, 'teste', () => sorteios.shift());
  assert.equal(r.ok, true);
  assert.equal(r.id, 'perfil-cccccccc');
  assert.deepEqual(sorteios, []);
});

test('saneamento que descarta o perfil vira recusa, não aceite mudo', () => {
  const e = engineCom();
  const original = e.sanearPreferencia.bind(e);
  e.sanearPreferencia = (k, v, ...resto) => (k === 'claudeProfiles' ? original(k, v, ...resto).slice(0, 2) : original(k, v, ...resto));
  const r = adicionarPerfil(e, { label: 'Some' }, 'teste');
  assert.equal(r.ok, false);
  assert.equal(r.code, 'nao_gravado');
  assert.equal(e.config.claudeProfiles.length, 2);
});

test('sem perfil nenhum: o novo passa a ser o perfil resolvido, e o padrão segue vazio', () => {
  const e = engineCom([], '');
  assert.equal(perfisParaTela(e).emUso, '');
  const r = adicionarPerfil(e, { label: 'Primeira' }, 'teste');
  assert.equal(r.ok, true);
  assert.equal(e.config.claudeProfileId, '');
  assert.equal(e.resolveClaudeAuth().id, r.id);
  assert.equal(perfisParaTela(e).emUso, r.id);
});

test('a rota está no inventário, na classe de quem altera configuração', () => {
  assert.equal(classeDaRota('/api/claude/profile-add'), 'demais');
  assert.equal(classeDaRota('/api/claude/profile-add'), classeDaRota('/api/settings'));
});

test('HTTP: POST acrescenta e devolve a config sem a chave; GET é 405', async () => {
  const e = engineCom();
  const server = await new Promise((resolve, reject) => {
    const srv = startServer(e, (url, err) => (err ? reject(err) : resolve(srv)));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  // node:http, não fetch: o agente com keep-alive do fetch segura socket e derruba o processo
  const pedir = (metodo, corpo) => new Promise((resolve, reject) => {
    const dados = metodo === 'POST' ? JSON.stringify(corpo) : '';
    const headers = { Connection: 'close' };
    if (metodo === 'POST') Object.assign(headers, { 'Content-Type': 'application/json', 'x-farol': '1', 'Content-Length': Buffer.byteLength(dados) });
    const req = http.request(`${base}/api/claude/profile-add`, { method: metodo, headers }, (res) => {
      let d = '';
      res.on('data', (c) => { d += c; });
      res.on('end', () => resolve({ status: res.statusCode, corpo: d }));
    });
    req.on('error', reject);
    req.end(dados);
  });
  try {
    const r = await pedir('POST', { label: 'Pela rota' });
    assert.equal(r.status, 200);
    const json = JSON.parse(r.corpo);
    assert.equal(json.ok, true);
    assert.match(json.id, ID_DE_PASTA);
    assert.equal(r.corpo.includes('CHAVEFALSA'), false, 'a chave nunca sai pela rota');
    assert.deepEqual(json.config.claudeProfiles.map((p) => p.label), ['Chave', 'Plano', 'Pela rota']);
    assert.equal(e.config.claudeProfiles[0].apiKey, CHAVE);
    assert.equal(e.config.claudeProfiles[1].dir, PASTA);
    const recusa = await pedir('POST', { label: 'pela ROTA' });
    assert.equal(recusa.status, 200);
    assert.equal(JSON.parse(recusa.corpo).code, 'nome_repetido');
    assert.equal(e.config.claudeProfiles.length, 3);
    assert.equal((await pedir('GET')).status, 405);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(() => resolve()));
  }
});

/* ---------- a conta em uso agora ---------- */

const A = { id: 'biud', label: 'BIUD', kind: 'apikey', apiKey: 'sk-fixture-a', baseUrl: '' };
const B = { id: 'biud-2', label: 'BIUD 2', kind: 'apikey', apiKey: 'sk-fixture-b', baseUrl: '' };

test('emUso, tudo livre: é o perfil padrão, e não há limite a mostrar', () => {
  const e = engineCom([A, B], 'biud');
  const tela = perfisParaTela(e);
  assert.equal(tela.emUso, 'biud');
  assert.deepEqual(tela.limites, {});
  assert.equal(e.snapshot().claudePerfis.emUso, 'biud', 'e vai no snapshot');
  // o padrão não precisa ser o primeiro da lista
  assert.equal(perfisParaTela(engineCom([A, B], 'biud-2')).emUso, 'biud-2');
});

test('emUso, primeiro no limite do plano: é a alternativa, e o limite do primeiro explica a troca', () => {
  const e = engineCom([A, B], 'biud');
  const ate = Date.now() + HORA;
  travar(e, A, ate);
  const tela = perfisParaTela(e);
  assert.equal(tela.emUso, 'biud-2');
  assert.equal(tela.limites.biud.ate, ate);
  assert.equal('origem' in tela.limites.biud, false);
  assert.equal('biud-2' in tela.limites, false);
  // uma linha de troca no log por mudança, por mais que a tela peça o estado
  perfisParaTela(e); e.snapshot(); e.snapshot();
  assert.equal(e.logs.filter(([nivel, texto]) => nivel === 'WARN' && texto.includes('usando o perfil')).length, 1);
});

test('emUso, primeiro com o login recusado: é a alternativa, e a origem do limite é a credencial', () => {
  const e = engineCom([A, B], 'biud');
  travar(e, A, Date.now() + HORA, { origem: 'credencial' });
  const tela = perfisParaTela(e);
  assert.equal(tela.emUso, 'biud-2');
  assert.equal(tela.limites.biud.origem, 'credencial');
});

test('emUso, todos parados: é o de volta mais cedo, e ele também aparece nos limites', () => {
  const e = engineCom([A, B], 'biud');
  const agora = Date.now();
  travar(e, A, agora + 3 * HORA);
  travar(e, B, agora + HORA);
  const tela = perfisParaTela(e);
  assert.equal(tela.emUso, 'biud-2');
  assert.equal(tela.limites['biud-2'].ate, agora + HORA);
  assert.equal(tela.limites.biud.ate, agora + 3 * HORA);
});

test('emUso, sem perfil utilizável: vazio; e sem a fachada do motor cai no perfil da conta', () => {
  assert.equal(perfisParaTela(engineCom([], '')).emUso, '');
  assert.equal(perfisParaTela({ config: { claudeProfiles: [A, B], claudeProfileId: 'biud-2' } }).emUso, 'biud-2');
  assert.equal(perfisParaTela({ config: { claudeProfiles: [] } }).emUso, '');
});

test('emUso, o limite vence sem evento nenhum: o motor empurra o estado na hora da volta, uma vez', async () => {
  const e = engineCom([A, B], 'biud');
  travar(e, A, Date.now() + 60);
  let empurradas = 0;
  e.pushState = () => { empurradas += 1; };
  assert.equal(perfisParaTela(e).emUso, 'biud-2');
  // pedir o estado de novo não arma outro aviso para a mesma hora
  perfisParaTela(e); perfisParaTela(e);
  assert.equal(empurradas, 0);
  await new Promise((ok) => setTimeout(ok, 200));
  assert.equal(empurradas, 1, 'a tela recebe o estado novo sem esperar o próximo ciclo');
  assert.equal(perfisParaTela(e).emUso, 'biud', 'e o padrão voltou');
  // sem limite não há aviso armado
  assert.equal(e.voltaDoLimite, null);
});
