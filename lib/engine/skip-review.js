/* Quem mais está revisando o PR, e o gate do automático (o pedido de revisão).

   REGRA VIGENTE (22/12/2026, decisão do dono): o Farol DESCONSIDERA a revisão de
   terceiros. Se a conta revisora foi marcada (pedido de revisão a ela), ela faz a
   revisão dela, independente:
   - aprovação ou pedido de mudanças de OUTRA pessoa no head não segura a revisão
     automática, a rodada de commit novo, a retentativa nem o Revisar tudo, e não
     encerra o desfecho sem mesa nem o reenvio;
   - a label `<conta>:revisando` de OUTRA conta não tira o Farol de cena.
   O que segura o automático aqui é só o pedido de revisão retirado
   (`bloqueiaAutomatico` e `registrarRecusaNaBoca`, com pedido-de-revisao.js): conta
   que não está mais marcada não revisa sozinha. PR da própria conta, instância
   isolada, dedup por head da própria conta, head que andou, PR fechado, regras por
   organização e autor, `autoReview` e os portões de `postReview` moram em outros
   arquivos e não mudaram.

   O QUE HAVIA ANTES, para quem lê o histórico e os testes:
   - "UM Farol por PR" (v2.50.1, 20/08/2026): a label de outra pessoa fazia o Farol
     SAIR DE CENA naquele head, de forma durável (âncora em `skip-comentado.json`,
     `engine.skipComentado`), com caducidade quando a sessão do colega morria sem
     review. Saiu inteiro em 22/12/2026. O `skip-comentado.json` que já existir no
     disco não é mais carregado nem lido por ninguém: âncora antiga não segura PR.
   - o gate de consciência (28/08/2026 e 05/11/2026): aprovação ou reprovação de
     gente no head segurava o automático (`bloqueadoPorHistorico`), com o registro
     `decisao_de_gente` em `engine.seguradoPorGente`. Saiu na mesma data; o registro
     que fica é só o `pedido_retirado`, e ele é memória (o reinício zera).

   O QUE FICA COMO INFORMAÇÃO: a label `<login>:revisando` continua sendo o sinal
   ESCRITO por esta conta (lib/engine/review.js; desde 28/08/2026 a label visível é
   desejada, "deixa os demais membros cientes da revisão") e LIDO das outras contas
   só para a tela dizer quem mais está revisando (`pr.outrosRevisando`, e
   `outrosRevisando` em `activeSessions`). Nenhum gate lê essa lista. O texto
   público não-humanizado segue proibido (o firewall de linguagem dos reviews). */
import { TEMPOS } from '../constants.js';
import { seguradoPeloPedido } from './pedido-de-revisao.js';
import { gravarSegurado, soltarSegurado } from './segurado-por-gente.js';
import { pausaDaObservacao } from './relogio-da-label.js';
import { registrarOcorrencia } from './ocorrencias-da-revisao.js';

const SUFIXO = ':revisando';

// Contas que carregam label no formato de pessoa mas NÃO são pessoas: a lista de quem
// mais está revisando é de gente, e a label de ferramenta não entra nela.
// A grafia aqui é a do PREFIXO DA LABEL (`acrity:approved`), que é curto; o login
// da mesma ferramenta na API de reviews é outro e mais longo, e é `ehFerramenta`
// quem faz as duas grafias se encontrarem.
const NAO_SAO_PESSOAS = new Set(['acrity']);

/* É ferramenta, e não gente? Três provas independentes, de propósito.

   INCIDENTE QUE ORIGINOU (biudtech/engine-ai#108, 29/08/2026): a lista acima
   guarda `acrity`, que é o prefixo da LABEL. Na API de reviews o mesmo Acrity
   aparece como `acrity-advesarial-code-review[bot]`, então o `has()` cru dava
   falso, a reprovação dele contou como reprovação de gente e o gate de
   consciência da época segurou a revisão automática do time num PR inteiro, em
   silêncio. (O gate saiu em 22/12/2026; a função segue servindo a lista da tela.)

   As três provas:
   1. `type` do autor igual a `Bot` (a API do GitHub diz na letra; vale pra
      QUALQUER ferramenta, inclusive as que ninguém cadastrou nesta lista);
   2. login terminado em `[bot]` (a mesma verdade sem depender da projeção do
      jq, pra cópia velha do Farol e pra chamador que só tem o login);
   3. o nome, ou um login que COMEÇA com o nome mais hífen (`acrity` casa
      `acrity-advesarial-code-review`), que é o caso da ferramenta rodando sob
      conta comum, onde o GitHub não marca `Bot` nenhum.
   PURA. `tipo` é opcional: quem só tem o login passa um argumento só. */
function ehFerramenta(login, tipo) {
  if (String(tipo || '').trim().toLowerCase() === 'bot') return true;
  const bruto = String(login || '').trim().toLowerCase();
  if (!bruto) return false;
  if (bruto.endsWith('[bot]')) return true;
  if (NAO_SAO_PESSOAS.has(bruto)) return true;
  for (const nome of NAO_SAO_PESSOAS) if (bruto.startsWith(`${nome}-`)) return true;
  return false;
}


/* ---------- leitura dos sinais (PURA) ---------- */

// Quem MAIS está revisando agora SEGUNDO AS LABELS, tirando a minha conta e as
// ferramentas. É só informação para a tela (22/12/2026): nenhum gate lê esta lista.
// Ordem estável porque a lista entra em texto visível, que não pode variar por sorte
// do gh. Comparação sem caixa: o GitHub preserva a caixa do login.
function revisandoPorOutros(labels, minhaConta, vistas, agora, ttlMs) {
  const me = String(minhaConta || '').trim().toLowerCase();
  const relogio = (vistas && typeof vistas === 'object') ? vistas : null;
  const ttl = Number(ttlMs) > 0 ? Number(ttlMs) : 0;
  const t = Number(agora) || 0;
  const achados = new Set();
  for (const nome of Array.isArray(labels) ? labels : []) {
    const texto = String(nome || '');
    if (!texto.toLowerCase().endsWith(SUFIXO)) continue;
    const login = texto.slice(0, -SUFIXO.length).trim();
    if (!login) continue;
    const chave = login.toLowerCase();
    if (chave === me || ehFerramenta(login)) continue;
    if (labelOrfa(relogio, chave, t, ttl)) continue;
    achados.add(login);
  }
  return [...achados].sort((a, b) => a.localeCompare(b));
}

/* A label deste login já passou da validade? PURA. Sem relógio, sem TTL ou sem
   carimbo devolve false: a label vale. O carimbo do FUTURO (relógio da máquina
   andou pra trás) também não expira. */
function labelOrfa(vistas, chaveLogin, agora, ttlMs) {
  if (!vistas || !ttlMs || !agora) return false;
  const desde = Number(vistas[chaveLogin]);
  if (!Number.isFinite(desde) || desde <= 0) return false;
  return (agora - desde) >= ttlMs;
}

/* Carimba, por PR, desde quando ESTE Farol vê cada label `<login>:revisando` de
   outra pessoa. A label não carrega hora nenhuma, e perguntar ao GitHub quando ela
   entrou custaria uma chamada por PR por ciclo; sem o relógio, a label presa de uma
   sessão morta ficaria na tela para sempre como "fulano está revisando".
   O carimbo é local, monotônico e auto-limpante:
   - primeira observação carimba `agora`;
   - observação seguinte da MESMA label PRESERVA o carimbo (é isso que faz o
     tempo passar);
   - label que sumiu do PR perde o carimbo, então uma sessão nova do colega
     recomeça o relógio do zero;
   - PR que saiu do panorama perde tudo, mesmo critério de poda do resto.
   Roda uma vez por ciclo de polling, sobre os labels que a busca já trouxe. */
// Os dois retratos de carimbo são iguais? PURA. Serve só pra decidir se vale
// gravar em disco; nada de decisão de revisão passa por aqui.
function mesmosCarimbos(antes, depois) {
  if (!antes || typeof antes !== 'object') return false;
  const a = Object.keys(antes), d = Object.keys(depois);
  if (a.length !== d.length) return false;
  return d.every(k => antes[k] === depois[k]);
}

function marcarLabelsVistas(engine, panorama, agora = Date.now()) {
  if (!engine.labelVistaDesde || typeof engine.labelVistaDesde !== 'object') engine.labelVistaDesde = {};
  const pausa = pausaDaObservacao(engine, agora);
  const mapa = engine.labelVistaDesde;
  const vivos = new Set();
  let mudou = false;
  for (const pr of Array.isArray(panorama) ? panorama : []) {
    if (!pr || !pr.key) continue;
    vivos.add(pr.key);
    const minha = String(engine.accountForPr(pr) || '').trim().toLowerCase();
    const agoraNoPr = {};
    for (const nome of Array.isArray(pr.labels) ? pr.labels : []) {
      const texto = String(nome || '');
      if (!texto.toLowerCase().endsWith(SUFIXO)) continue;
      const chave = texto.slice(0, -SUFIXO.length).trim().toLowerCase();
      if (!chave || chave === minha || ehFerramenta(chave)) continue;
      const anterior = Number((mapa[pr.key] || {})[chave]);
      agoraNoPr[chave] = Number.isFinite(anterior) && anterior > 0 ? Math.min(anterior + pausa, agora) : agora;
    }
    const tem = Object.keys(agoraNoPr).length > 0;
    if (!tem) {
      if (mapa[pr.key] !== undefined) { delete mapa[pr.key]; mudou = true; }
      continue;
    }
    if (mesmosCarimbos(mapa[pr.key], agoraNoPr)) continue;
    mapa[pr.key] = agoraNoPr;
    mudou = true;
  }
  for (const key of Object.keys(mapa)) {
    if (!vivos.has(key)) { delete mapa[key]; mudou = true; }
  }
  if (mudou && typeof engine.saveLabelVistaDesde === 'function') engine.saveLabelVistaDesde();
}

// SÍNCRONA e sem IO. Lê só o que os ciclos anteriores já trouxeram: as labels do
// gh search prs. É a resposta de "quem está revisando" que a tela mostra.
function outrosRevisando(engine, pr) {
  return revisandoPorOutros(pr && pr.labels, engine.accountForPr(pr),
    (engine.labelVistaDesde || {})[pr && pr.key], Date.now(), TEMPOS.SINAL_REVISAO_TTL_MS);
}

// Anota em cada PR quem MAIS está revisando, para a tela avisar no card (label viva,
// sem a minha conta e sem ferramenta), nunca uma releitura das labels do lado da tela.
function anotarOutrosRevisando(engine, prs) {
  for (const pr of new Set(prs || [])) {
    if (!pr || typeof pr !== 'object') continue;
    pr.outrosRevisando = engine.outrosRevisando(pr);
  }
}

// O passo de sinais do ciclo: o relógio das labels alheias (marcarLabelsVistas) carimba
// ANTES de a lista ser lida, e cada PR leva a lista para a tela.
function lerSinaisDoCiclo(engine, panorama, queue) {
  marcarLabelsVistas(engine, panorama);
  anotarOutrosRevisando(engine, [...(panorama || []), ...(queue || [])]);
}

/* ---------- o gate do automático: só o pedido de revisão (22/12/2026) ---------- */

// A recusa na boca da sessão (recusaNaBoca, review.js): devolve se recusa. Quando o gate segue,
// solta o registro; quando o pedido saiu, registra o motivo.
function registrarRecusaNaBoca(engine, pr, saiu) {
  if (!saiu) {
    soltarSegurado(engine, pr.key);
    return false;
  }
  // o gate do pedido não lê o head: o registro vai sem ele (a tela recebe null)
  gravarSegurado(engine, pr, { motivo: 'pedido_retirado' });
  // a revisão não abre: fica a ocorrência, com o motivo (ocorrencias-da-revisao.js)
  registrarOcorrencia(engine, { pr, tipo: 'nao_iniciada', motivo: 'pedido_retirado', etapa: 'fila' });
  return true;
}

// A boca ÚNICA do gate do automático. O clique manual atravessa sem nenhuma chamada gh.
// Devolve true = não enfileire (o pedido de revisão não está mais com esta conta, e o PR
// não some da tela); false = siga. Até 22/12/2026 também segurava por decisão de gente no
// head; hoje a revisão de terceiros não entra na conta. Os três caminhos automáticos
// aguardam esta função antes do enqueueHeadless: launchReview e launchReReviews
// (lib/engine/review.js) e o retry pós-transitório (review-retry.js).
async function bloqueiaAutomatico(engine, pr) {
  if (!pr || pr.manual) return false;
  if (await seguradoPeloPedido(engine, pr)) return true;
  // o gate de estabilidade pelo CI (`aguardarCiParaRevisar`) saiu em 17/11/2026: o revisor
  // nunca espera o CI para começar a revisar. O gate segue: o registro da tela sai junto.
  soltarSegurado(engine, pr.key);
  return false;
}

const skipMod = {
  NAO_SAO_PESSOAS, ehFerramenta, labelOrfa, marcarLabelsVistas, revisandoPorOutros, outrosRevisando,
  anotarOutrosRevisando, lerSinaisDoCiclo, registrarRecusaNaBoca, bloqueiaAutomatico,
};
export default skipMod;
export {
  NAO_SAO_PESSOAS, ehFerramenta, labelOrfa, marcarLabelsVistas, revisandoPorOutros, outrosRevisando,
  anotarOutrosRevisando, lerSinaisDoCiclo, registrarRecusaNaBoca, bloqueiaAutomatico,
};
