// Troca de perfil do Claude quando o login ou a credencial do perfil é recusada (pedido do dono
// de 16/12/2026: "se a primeira falhar por qualquer motivo que seja já puxa a segunda").
//
// Medido no servidor no mesmo dia: o login do perfil padrão chegou ao prazo às 11:23 e dez
// revisões caíram nele até 15:19, cada uma estacionada, com o segundo perfil livre e pronto.
// Só o limite do plano fazia trocar.
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

const FAROL_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'farol-test-troca-login-'));
process.env.FAROL_HOME = FAROL_HOME;
delete process.env.FAROL_HEADLESS_CMD;

import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
const { Engine } = await import('../server.js');
const { LIMITE_PLANO_FILE } = await import('../lib/paths.js');
const { aposFalhaDoPerfil, carregarLimites, liberarLimite, limitesParaTela, registrarLimite } = await import('../lib/engine/limite-plano.js');
const { classify } = await import('../lib/log-taxonomy.js');

after(() => { try { fs.rmSync(FAROL_HOME, { recursive: true, force: true }); } catch { /* best-effort */ } });
beforeEach(() => {
  for (const f of [LIMITE_PLANO_FILE, path.join(FAROL_HOME, 'workspace', 'state', 'auto-review-parked.json'), path.join(FAROL_HOME, 'workspace', 'state', 'inflight.json')]) {
    try { fs.rmSync(f, { force: true }); } catch { /* best-effort */ }
  }
});

const MSG = 'sessão retornou erro: Failed to authenticate: this login reached its time limit and cannot be renewed. Run `claude auth login` to sign in again, or use `claude setup-token` and set CLAUDE_CODE_OAUTH_TOKEN for unattended jobs';
const A = { id: 'biud', label: 'BIUD equipe', kind: 'apikey', apiKey: 'sk-fixture-a', baseUrl: '' };
const B = { id: 'biud-2', label: 'BIUD 2', kind: 'apikey', apiKey: 'sk-fixture-b', baseUrl: '' };
const prDe = (key) => ({ key, url: `https://github.com/${key.replace('#', '/pull/')}` });
const usouA = () => Object.assign(new Error(MSG), { perfilDaSessao: { kind: 'apikey', id: 'biud' } });

function engineCom(perfis = [A, B], padrao = 'biud') {
  try { fs.rmSync(LIMITE_PLANO_FILE, { force: true }); } catch { /* best-effort */ }
  const e = new Engine();
  e.logs = [];
  e.log = (nivel, texto) => { e.logs.push([nivel, texto]); };
  e.pushState = () => { };
  e.doctor = async () => ({});
  e.saveConfig = () => { };
  e.accountForPr = () => 'eu';
  e.config.conta = { user: 'eu', owners: ['o'] };
  e.config.claudeProfiles = perfis;
  e.config.claudeProfileId = padrao;
  return e;
}

test('a frase real do login vencido é falha de credencial, não desconhecida', () => {
  const c = classify(MSG);
  assert.equal(c.id, 'oauth-expirado');
  assert.equal(c.grupo, 'credencial');
});

test('login recusado no padrão com outro perfil livre: troca, sem estacionar e sem gastar tentativa', async () => {
  const e = engineCom();
  const toasts = [];
  e.on('toast', (t) => toasts.push(t.text));
  const pr = prDe('o/r#1');
  e.retryAfterNet.set(pr.key, { tries: 2, pr, notBefore: null });
  e.runHeadlessReview = async () => { throw usouA(); };
  await e.runOneHeadless(pr, 'eu');
  assert.equal(e.autoReviewParked.has(pr.key), false, 'não estaciona: o outro perfil está livre');
  const guardado = e.retryAfterNet.get(pr.key);
  assert.equal(guardado.tries, 2, 'a troca não gasta tentativa');
  assert.equal(guardado.notBefore, null, 'relança no próximo ciclo');
  assert.equal(e.resolveClaudeAuth('eu').id, 'biud-2', 'a conta passa a resolver para o BIUD 2');
  assert.match(toasts.at(-1), /"BIUD equipe" teve o login recusado.*"BIUD 2"/);
  assert.ok(e.logs.some(([n, t]) => n === 'WARN' && /login recusado/.test(t)));
});

test('perfil único com login recusado: estaciona como antes, sem travar a fila', async () => {
  const e = engineCom([A]);
  const pr = prDe('o/r#2');
  e.runHeadlessReview = async () => { throw usouA(); };
  await e.runOneHeadless(pr, 'eu');
  assert.equal(e.autoReviewParked.has(pr.key), true);
  assert.equal(e.limitesDePlano.size, 0, 'sem para onde trocar, a marca não fica');
  assert.equal(e.limiteDoPlanoAte('eu'), 0);
});

test('os dois com login recusado: o segundo não troca de volta e estaciona', () => {
  const e = engineCom();
  assert.equal(aposFalhaDoPerfil(e, prDe('o/r#3'), usouA()).trocou, true);
  const r = aposFalhaDoPerfil(e, prDe('o/r#3'), Object.assign(new Error(MSG), { perfilDaSessao: { kind: 'apikey', id: 'biud-2' } }));
  assert.equal(r, null);
  assert.equal(e.limitesDePlano.has('apikey:biud-2'), false, 'a marca do B é desfeita');
  assert.equal(e.limitesDePlano.has('apikey:biud'), true);
});

test('falha que não é de credencial não troca de perfil', async () => {
  const e = engineCom();
  const pr = prDe('o/r#4');
  e.runHeadlessReview = async () => { throw Object.assign(new Error('sessão retornou erro: algo que ninguém conhece'), { perfilDaSessao: { kind: 'apikey', id: 'biud' } }); };
  await e.runOneHeadless(pr, 'eu');
  assert.equal(e.limitesDePlano.size, 0);
  assert.equal(e.autoReviewParked.has(pr.key), true);
});

test('a marca sobrevive ao reinício com a origem, vai à tela e sai com o login refeito', () => {
  const e = engineCom();
  aposFalhaDoPerfil(e, prDe('o/r#5'), usouA());
  carregarLimites(e);
  assert.equal(e.limitesDePlano.get('apikey:biud').origem, 'credencial');
  assert.equal(limitesParaTela(e, [{ ...A, kind: 'apikey' }]).biud.origem, 'credencial');
  liberarLimite(e, '', { kind: 'apikey', id: 'biud' });
  assert.equal(e.resolveClaudeAuth('eu').id, 'biud', 'o padrão volta');
});

test('login recusado no A e o B depois no limite do plano: a fila espera o reset do B, não a marca do A', () => {
  const e = engineCom();
  const agora = Date.now();
  aposFalhaDoPerfil(e, prDe('o/r#6'), usouA(), agora);
  registrarLimite(e, 'eu', agora + 48 * 3600e3, agora, { auth: { kind: 'apikey', id: 'biud-2' } });
  assert.equal(e.resolveClaudeAuth('eu').id, 'biud-2', 'o perfil no limite vem antes do de login recusado');
  assert.equal(e.limiteDoPlanoAte('eu'), agora + 48 * 3600e3);
});

test('a marca de login recusado sozinha não segura a fila', () => {
  const e = engineCom();
  const agora = Date.now();
  e.limitesDePlano.set('apikey:biud', { ate: agora + 3600e3, em: agora, estimado: false, origem: 'credencial' });
  e.config.claudeProfiles = [A];
  assert.equal(e.limiteDoPlanoAte('eu'), 0);
});

test('login refeito libera só a marca de login recusado, nunca o limite do plano', () => {
  const e = engineCom();
  const agora = Date.now();
  registrarLimite(e, 'eu', agora + 3600e3, agora, { auth: { kind: 'apikey', id: 'biud' } });
  liberarLimite(e, '', { kind: 'apikey', id: 'biud' }, { soCredencial: true });
  assert.equal(e.limitesDePlano.has('apikey:biud'), true);
  registrarLimite(e, 'eu', agora + 3600e3, agora, { auth: { kind: 'apikey', id: 'biud', }, origem: 'uso', janela: 'Semana' });
  liberarLimite(e, '', { kind: 'apikey', id: 'biud' }, { soCredencial: true });
  assert.equal(e.limitesDePlano.has('apikey:biud'), true);
});

test('frase parecida de outra origem não vira login recusado', () => {
  assert.notEqual(classify('the lease cannot be renewed').grupo, 'credencial');
});
