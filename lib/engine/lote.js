// O Revisar tudo (`lote`) é clique sem escolha por PR (05/11/2026): atravessa a política da conta
// como o clique, mas o que segura a revisão automática segura também o lote.
import { pedidoSaiu } from './pedido-de-revisao.js';

// Revisar tudo não escolhe PR: o estacionado segue valendo (só o clique por PR o desfaz), e o
// pedido removido segura como no automático. Desde 22/12/2026 (decisão do dono) a aprovação ou o
// pedido de mudanças de outra pessoa no head e a label de outra conta não seguram o lote.
export async function seguraNoLote(engine, pr) {
  return !!engine.autoReviewParked?.has(pr.key) || await pedidoSaiu(engine, pr);
}
