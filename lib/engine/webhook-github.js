// O aviso do GitHub (webhook) de que um PR mudou, para o motor não esperar o próximo ciclo de
// monitoramento para perceber (pedido do dono de 23/12/2026). Até aqui o commit novo só era
// visto no ciclo seguinte, até três minutos depois do push, e só então começava a espera de
// head quieto.
//
// O aviso é só um despertador, nunca fonte de dado: nada do corpo vira decisão. O que ele faz:
//   - commit novo (`synchronize`) num PR do panorama: carimba o relógio de head quieto na hora
//     do aviso (o carimbo só vale se o ciclo ler o mesmo head no GitHub, review.js) e agenda um
//     ciclo para quando a espera vencer;
//   - PR aberto, reaberto, pronto para revisão ou com revisão pedida: adianta o próximo ciclo.
// Quem lê o PR, decide e posta continua sendo o ciclo, com os mesmos gates.
//
// A rota é pública (o GitHub não tem como parear), e por isso só responde com o segredo
// configurado e a assinatura HMAC do corpo conferida. Sem o arquivo do segredo a rota não
// existe (404). Sem log de propósito (invariante 3): a rota recebe lixo da internet, e quem
// confere a entrega é a tela de entregas do GitHub.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { HOME } from '../paths.js';
import { TEMPOS } from '../constants.js';
import { parseJson } from '../io.js';
import { observarHead, salvarHeadQuieto } from './head-novo.js';

const ROTA = '/api/webhook/github';
// O segredo fica fora do config.json (que trafega para a tela) e fora do workspace (que a
// sessão de IA lê), como a credencial do Jira.
const arquivoDoSegredo = () => path.join(HOME, 'webhook-github.json');
const CORPO_MAXIMO = 1024 * 1024;
const SEGREDO_MINIMO = 32;
// Entre dois ciclos puxados pelo aviso: o ciclo consulta a busca do GitHub, que tem limite.
const INTERVALO_MINIMO_MS = 60 * 1000;
const ESPERA_CURTA_MS = 5 * 1000;
const FOLGA_DO_RELOGIO_MS = 2 * 1000;
const ACOES_QUE_ADIANTAM = new Set(['opened', 'reopened', 'ready_for_review', 'review_requested']);
const REPO = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/;
const SHA = /^[0-9a-f]{40}$/;

function segredoConfigurado() {
  let texto;
  try { texto = fs.readFileSync(arquivoDoSegredo(), 'utf8'); } catch { return ''; }
  const dados = parseJson(texto);
  const s = dados && typeof dados.secret === 'string' ? dados.secret : '';
  return s.length >= SEGREDO_MINIMO ? s : '';
}

// `sha256=<64 hex>` sobre os bytes exatos do corpo, comparado em tempo constante.
function assinaturaConfere(segredo, corpo, cabecalho) {
  const m = /^sha256=([0-9a-f]{64})$/.exec(typeof cabecalho === 'string' ? cabecalho : '');
  if (!m || !segredo) return false;
  const esperado = crypto.createHmac('sha256', segredo).update(corpo).digest();
  return crypto.timingSafeEqual(esperado, Buffer.from(m[1], 'hex'));
}

// O corpo em bytes, com teto. Devolve null quando passa do teto ou a leitura falha.
function lerCorpo(req) {
  return new Promise((resolve) => {
    const declarado = Number(req.headers['content-length']);
    if (Number.isFinite(declarado) && declarado > CORPO_MAXIMO) { req.resume(); return resolve(null); }
    const partes = []; let total = 0; let fim = false;
    const acabar = (v) => { if (!fim) { fim = true; resolve(v); } };
    req.on('data', (c) => {
      total += c.length;
      if (total > CORPO_MAXIMO) { partes.length = 0; req.destroy(); return acabar(null); }
      partes.push(c);
    });
    req.on('end', () => acabar(Buffer.concat(partes)));
    req.on('error', () => acabar(null));
    req.on('close', () => acabar(null));
  });
}

// O PR do aviso, só com a forma conferida: `dono/repo#n`, a ação e o head.
function prDoAviso(corpo) {
  const dados = parseJson(corpo.toString('utf8'));
  const pr = dados && dados.pull_request;
  const repo = dados && dados.repository && dados.repository.full_name;
  const numero = pr && pr.number;
  if (typeof (dados && dados.action) !== 'string' || typeof repo !== 'string' || !REPO.test(repo)) return null;
  if (!Number.isSafeInteger(numero) || numero <= 0) return null;
  const head = pr.head && typeof pr.head.sha === 'string' && SHA.test(pr.head.sha) ? pr.head.sha : '';
  return { acao: dados.action, key: `${repo}#${numero}`, head };
}

// A key como o panorama a escreve (o GitHub não diferencia caixa em dono e repositório).
function keyNoPanorama(engine, key) {
  const alvo = key.toLowerCase();
  const pr = (engine.panorama || []).find(p => String(p.key || '').toLowerCase() === alvo);
  return pr ? pr.key : '';
}

// Um ciclo puxado pelo aviso, nunca antes de `quando` e nunca a menos de INTERVALO_MINIMO_MS
// do anterior. Fica só o pedido mais cedo: o ciclo lê tudo, então um basta, e o commit que
// vence depois é pego pelo ciclo normal ou pelo aviso seguinte.
function agendarCiclo(engine, quando, agora = Date.now()) {
  const alvo = Math.max(quando, (Number(engine.webhookUltimoCiclo) || 0) + INTERVALO_MINIMO_MS, agora);
  const vez = engine.webhookCiclo;
  if (vez && vez.em <= alvo) return;
  if (vez) clearTimeout(vez.timer);
  const timer = setTimeout(() => {
    engine.webhookCiclo = null;
    engine.webhookUltimoCiclo = Date.now();
    engine.checkNow();
  }, alvo - agora);
  if (typeof timer.unref === 'function') timer.unref();
  engine.webhookCiclo = { em: alvo, timer };
}

function tratarPullRequest(engine, aviso, agora) {
  if (aviso.acao === 'synchronize') {
    const key = keyNoPanorama(engine, aviso.key);
    // PR fora do panorama: o ciclo é quem o descobre, e não há relógio a carimbar
    if (!key || !aviso.head) return agendarCiclo(engine, agora + ESPERA_CURTA_MS, agora);
    if (!engine.headQuietoDesde || typeof engine.headQuietoDesde !== 'object') engine.headQuietoDesde = {};
    observarHead(engine, key, aviso.head, agora);
    salvarHeadQuieto(engine);
    const desde = engine.headQuietoDesde[key].at;
    return agendarCiclo(engine, desde + TEMPOS.HEAD_QUIETO_MS + FOLGA_DO_RELOGIO_MS, agora);
  }
  if (ACOES_QUE_ADIANTAM.has(aviso.acao)) agendarCiclo(engine, agora + ESPERA_CURTA_MS, agora);
}

const NAO_EXISTE = { status: 404, body: { error: 'not found' } };
const RECUSADO = { status: 401, body: { error: 'unauthorized' } };
const ACEITO = { status: 200, body: { ok: true } };

// Devolve { status, body }. Nunca lança e nunca ecoa nada do pedido.
async function receberWebhook(engine, req, agora = Date.now()) {
  const segredo = segredoConfigurado();
  if (!segredo) { req.resume(); return NAO_EXISTE; }
  // navegador não é o GitHub: pedido com Origin ou cookie nem é lido
  if (req.headers.origin || req.headers.cookie) { req.resume(); return RECUSADO; }
  const corpo = await lerCorpo(req);
  if (!corpo) return { status: 413, body: { error: 'payload too large' } };
  if (!assinaturaConfere(segredo, corpo, req.headers['x-hub-signature-256'])) return RECUSADO;
  if (req.headers['x-github-event'] !== 'pull_request') return ACEITO; // ping e o que mais vier assinado
  const aviso = prDoAviso(corpo);
  if (aviso) tratarPullRequest(engine, aviso, agora);
  return ACEITO;
}

function cancelarCicloDoWebhook(engine) {
  if (engine.webhookCiclo) clearTimeout(engine.webhookCiclo.timer);
  engine.webhookCiclo = null;
}

export default { ROTA, receberWebhook, assinaturaConfere, agendarCiclo, cancelarCicloDoWebhook, arquivoDoSegredo };
export { ROTA, receberWebhook, assinaturaConfere, agendarCiclo, cancelarCicloDoWebhook, arquivoDoSegredo, INTERVALO_MINIMO_MS, ESPERA_CURTA_MS, FOLGA_DO_RELOGIO_MS, CORPO_MAXIMO };
