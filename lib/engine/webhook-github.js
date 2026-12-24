// O aviso do GitHub (webhook) de que um PR mudou, para o motor não esperar o próximo ciclo de
// monitoramento para perceber (pedido do dono de 23/12/2026). Até aqui o commit novo só era
// visto no ciclo seguinte, até três minutos depois do push, e só então começava a espera de
// head quieto.
//
// O aviso é só um despertador, nunca fonte de dado: nada do corpo vira decisão. O que ele faz:
//   - commit novo (`synchronize`) num PR do panorama: carimba o relógio de head quieto na hora
//     do aviso (o carimbo só vale se o ciclo ler o mesmo head no GitHub, review.js) e agenda um
//     ciclo para quando a espera vencer. Com a economia de token desligada não há espera de
//     head quieto (24/12/2026, pedido do dono), e o ciclo é adiantado como nos outros avisos;
//   - PR aberto, reaberto, pronto para revisão ou com revisão pedida: adianta o próximo ciclo,
//     com uma segunda tentativa um minuto depois.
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
import { esquecer } from './leitura-por-mudanca.js';
import { economiaLigada } from './economia-de-token.js';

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
const PEDIDOS_MAXIMOS = 64;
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
  const antes = typeof dados.before === 'string' && SHA.test(dados.before) ? dados.before : '';
  return { acao: dados.action, key: `${repo}#${numero}`, head, antes };
}

// A key como o panorama a escreve (o GitHub não diferencia caixa em dono e repositório).
function keyNoPanorama(engine, key) {
  const alvo = key.toLowerCase();
  const pr = (engine.panorama || []).find(p => String(p.key || '').toLowerCase() === alvo);
  return pr ? pr.key : '';
}

// Os ciclos puxados pelo aviso. Cada pedido é um horário; o timer fica armado para o mais cedo,
// nunca a menos de INTERVALO_MINIMO_MS do ciclo anterior, e ao disparar consome os pedidos já
// vencidos e se arma para o seguinte. Pedido mais tarde não some: o fim da espera de um commit
// continua agendado quando outro aviso adianta um ciclo antes dele.
function armar(engine, agora) {
  if (engine.webhookCiclo) clearTimeout(engine.webhookCiclo.timer);
  engine.webhookCiclo = null;
  const pedidos = engine.webhookPedidos || [];
  if (!pedidos.length) return;
  const alvo = Math.max(Math.min(...pedidos), (Number(engine.webhookUltimoCiclo) || 0) + INTERVALO_MINIMO_MS, agora);
  ligar(engine, alvo, agora);
}

function ligar(engine, alvo, agora) {
  const timer = setTimeout(() => disparar(engine), alvo - agora);
  if (typeof timer.unref === 'function') timer.unref();
  engine.webhookCiclo = { em: alvo, timer };
}

function disparar(engine) {
  const agora = Date.now();
  engine.webhookCiclo = null;
  // ciclo em curso: o checkNow não faria nada. O pedido fica e tenta de novo logo depois.
  if (engine.checking) return ligar(engine, agora + ESPERA_CURTA_MS, agora);
  // o timer do Node pode disparar 1 ms antes da hora: o pedido que vence já é o deste ciclo (24/12/2026)
  engine.webhookPedidos = (engine.webhookPedidos || []).filter(q => q > agora + 50);
  engine.webhookUltimoCiclo = agora;
  engine.checkNow();
  armar(engine, agora);
}

function agendarCiclo(engine, quando, agora = Date.now()) {
  const pedidos = Array.isArray(engine.webhookPedidos) ? engine.webhookPedidos : [];
  const alvo = Math.max(quando, agora);
  // pedido colado em outro (menos de 1 s) é o mesmo ciclo; o teto protege de tempestade de avisos
  if (!pedidos.some(q => Math.abs(q - alvo) < 1000) && pedidos.length < PEDIDOS_MAXIMOS) pedidos.push(alvo);
  engine.webhookPedidos = pedidos;
  armar(engine, agora);
}

// Adianta o ciclo, com uma segunda tentativa: a busca do GitHub que monta o panorama vem de um
// índice com atraso, e o primeiro ciclo pode rodar antes de o PR ou o pedido aparecerem nela.
function adiantar(engine, agora) {
  agendarCiclo(engine, agora + ESPERA_CURTA_MS, agora);
  agendarCiclo(engine, agora + ESPERA_CURTA_MS + INTERVALO_MINIMO_MS, agora);
}

function tratarPullRequest(engine, aviso, agora) {
  if (aviso.acao !== 'synchronize') {
    if (ACOES_QUE_ADIANTAM.has(aviso.acao)) adiantar(engine, agora);
    return;
  }
  const key = keyNoPanorama(engine, aviso.key);
  // PR fora do panorama: o ciclo é quem o descobre, e não há relógio a carimbar
  if (!key || !aviso.head) return adiantar(engine, agora);
  if (!engine.headQuietoDesde || typeof engine.headQuietoDesde !== 'object') engine.headQuietoDesde = {};
  // o ciclo relê o head no GitHub em vez de confiar na leitura guardada
  esquecer(engine, 'stale', key);
  // Só carimba o commit que sucede o head já visto (o `before` do aviso), ou o primeiro que o
  // motor vê: aviso atrasado, fora de ordem ou reentregue não reinicia a espera de um head mais novo.
  const atual = engine.headQuietoDesde[key];
  if (!atual || atual.head === aviso.antes) { observarHead(engine, key, aviso.head, agora); salvarHeadQuieto(engine); }
  const carimbo = engine.headQuietoDesde[key];
  if (!carimbo || carimbo.head !== aviso.head || !economiaLigada(engine)) return adiantar(engine, agora);
  agendarCiclo(engine, carimbo.at + TEMPOS.HEAD_QUIETO_MS + FOLGA_DO_RELOGIO_MS, agora);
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
  engine.webhookPedidos = [];
}

export default { ROTA, receberWebhook, assinaturaConfere, agendarCiclo, cancelarCicloDoWebhook, arquivoDoSegredo };
export { ROTA, receberWebhook, assinaturaConfere, agendarCiclo, cancelarCicloDoWebhook, arquivoDoSegredo, INTERVALO_MINIMO_MS, ESPERA_CURTA_MS, FOLGA_DO_RELOGIO_MS, CORPO_MAXIMO };
