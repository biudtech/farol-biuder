// PR em conflito com a base não abre sessão automática (C2, 05/11/2026). A sessão paga
// revisava o PR e o modelo pedia mudanças em público por causa do conflito, que quem abriu
// o PR resolve de graça. Antes de abrir a sessão automática, UMA leitura de `mergeable`:
// só 'CONFLICTING' segura (falta de dado, 'UNKNOWN' e null nunca seguram), o clique manual
// atravessa e 'MERGEABLE' apaga a marca. A leitura é cacheada por key + updatedAt, então custa
// uma chamada por mudança do PR. A marca `engine.esperaConflito[key] = { at, head }` vai ao
// snapshot e sustenta o motivo `conflito` da máquina de estados e a nota do card.
// O retry pós-transitório (review-retry.js) passa pelo mesmo gate. `marcarConflito` e `limparConflito` são a via de quem detecta o conflito por outro caminho.
// Desde 24/12/2026 (pedido do dono) a espera só vale com a economia de token ligada
// (`economiaDeToken`, economia-de-token.js), que nasce desligada: sem ela o PR em conflito é
// revisado como qualquer outro, nada é marcado e a marca antiga não segura nem vai ao snapshot
// (`marcasParaFora`). `aguardarMergeavelParaRevisar: false`, só de arquivo, segue desligando a
// espera mesmo com a economia ligada; a marca que o desfecho grava continua indo ao snapshot,
// como ia antes dessa data.
import { mergeavelDoPr } from './gh-queries.js';
import { economiaLigada } from './economia-de-token.js';

const ligado = (engine) => economiaLigada(engine) && engine.config?.aguardarMergeavelParaRevisar !== false;
// segura (travaDoRound): marca presente e PR ainda no updatedAt lido
function marcaSegura(engine, pr) {
  const m = (engine.esperaConflito || {})[pr.key];
  return !!m && !!m.updatedAt && ligado(engine) && String(pr.updatedAt || '') === m.updatedAt;
}
const marcas = (engine) => (engine.esperaConflito ||= {});

function limparConflito(engine, key) {
  if (engine.esperaConflito) delete engine.esperaConflito[key];
}

// Grava a marca e avisa UMA vez por PR e head (memória em processo: errar custa um toast).
// `updatedAt` é o do PR no momento da leitura: a trava síncrona (travaDoRound) só segura enquanto
// o PR segue com ele; quando muda, o PR chega ao gate assíncrono, que relê e regrava ou limpa.
// Sem `updatedAt` (item do prFromUrl: admin, comando, distribuição) a marca não teria como caducar,
// então só o aviso sai: quem segura é a leitura do próprio ciclo.
function marcarConflito(engine, key, head, agora = Date.now(), updatedAt = '') {
  if (updatedAt) marcas(engine)[key] = { at: agora, head: String(head || ''), updatedAt: String(updatedAt) };
  const avisados = (engine.conflitoAvisado ||= new Set());
  const chave = `${key}@${head || ''}`;
  if (avisados.has(chave)) return;
  avisados.add(chave);
  engine.emit('toast', { kind: 'info', text: `⏸ ${key}: em conflito com a base; a revisão automática abre quando o conflito for resolvido.` });
}

async function seguraPorConflito(engine, pr, { agora = Date.now(), ler = mergeavelDoPr } = {}) {
  if (!pr || pr.manual || !ligado(engine)) return false;
  const cache = (engine.conflitoLido ||= new Map());
  const visto = cache.get(pr.key);
  let estado;
  if (visto && pr.updatedAt && visto.updatedAt === pr.updatedAt) estado = visto.estado;
  else {
    // leitura que lança (engine sem gh) é falta de dado: nunca segura
    try { estado = await ler(engine, pr); } catch { estado = null; }
    // falta de dado não é cacheada: tenta de novo no próximo ciclo, e nunca segura; sem
    // updatedAt também não, porque nada diria quando a leitura envelheceu
    if (pr.updatedAt && (estado === 'CONFLICTING' || estado === 'MERGEABLE')) cache.set(pr.key, { updatedAt: pr.updatedAt, estado });
  }
  if (estado === 'CONFLICTING') {
    let head = String(pr.headSha || pr.knownHead || '');
    if (!head && typeof engine.headSha === 'function') head = String((await engine.headSha(pr)) || '');
    marcarConflito(engine, pr.key, head, agora, pr.updatedAt);
    return true;
  }
  if (estado === 'MERGEABLE') limparConflito(engine, pr.key);
  return false;
}

// As marcas que vão ao snapshot (a nota do card no Radar). Com a economia de token desligada não
// vai nenhuma: a marca gravada antes não pode dizer que o PR espera o conflito (24/12/2026). Só a
// economia decide: `aguardarMergeavelParaRevisar: false` nunca escondeu a nota do conflito que o
// desfecho da revisão marca.
function marcasParaFora(engine) {
  if (!economiaLigada(engine)) return {};
  return Object.fromEntries(Object.entries(engine.esperaConflito || {}).map(([k, v]) => [k, { at: v.at, head: v.head, updatedAt: v.updatedAt }]));
}

export { marcaSegura, seguraPorConflito, marcarConflito, limparConflito, ligado, marcasParaFora };
export default { seguraPorConflito, marcarConflito, limparConflito, ligado, marcasParaFora };
