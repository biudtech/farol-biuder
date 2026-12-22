// O registro de "o motor segurou o automático porque o pedido de revisão saiu" (redesenho de
// 19/11/2026). A tela "De fora da fila" (lib/engine/de-fora.js) precisa dizer por que e desde
// quando, e por isso o motor grava aqui, nos pontos em que decide segurar: o pedido retirado na
// fila (pedido-de-revisao.js) e a recusa na boca da sessão (skip-review.js). Nada aqui decide: é
// só registro.
//
// Até 22/12/2026 o registro guardava também o motivo `decisao_de_gente` (quem aprovou ou pediu
// mudanças no head, com `decisivos`). A decisão do dono daquele dia tirou a regra: o Farol
// desconsidera a revisão de terceiros, e o motivo que fica é só `pedido_retirado`.
//
// `engine.seguradoPorGente`: Map key -> { head, updatedAt, motivo, desde }. `desde` é a primeira
// vez que o motor segurou por aquele motivo (o ciclo seguinte que segura de novo não mexe nele).
// O gate do pedido não lê head, e ele fica vazio (a tela recebe null). `updatedAt` é o do PR quando o motor segurou: commit novo, pedido novo ou
// review novo mudam o updatedAt, e a projeção (de-fora.js) deixa de usar o registro mesmo que o
// gate não tenha rodado de novo (limite do plano, conta sem token).
// Memória de propósito: o reinício zera, e o próximo ciclo que segura grava de novo. Some
// quando o motor deixa de segurar o PR (o gate respondeu que segue) e quando o PR sai do
// panorama (a poda do ciclo, server.js). Sem IO e sem log.

function mapa(engine) {
  if (!(engine.seguradoPorGente instanceof Map)) engine.seguradoPorGente = new Map();
  return engine.seguradoPorGente;
}

function gravarSegurado(engine, pr, { motivo, head = '' } = {}, agora = Date.now()) {
  if (!pr || !pr.key || !motivo) return;
  const m = mapa(engine);
  const antes = m.get(pr.key);
  const h = String(head || '');
  const mesmo = antes && antes.motivo === motivo && antes.head === h && antes.updatedAt === String(pr.updatedAt || '');
  m.set(pr.key, {
    head: h,
    updatedAt: String(pr.updatedAt || ''),
    motivo,
    desde: mesmo ? antes.desde : agora,
  });
}

// Quem solta é o caminho em que o gate respondeu "segue".
function soltarSegurado(engine, key) {
  if (engine.seguradoPorGente instanceof Map) engine.seguradoPorGente.delete(key);
}

function podarSegurados(engine, abertos) {
  if (!(engine.seguradoPorGente instanceof Map)) return;
  for (const key of [...engine.seguradoPorGente.keys()]) if (!abertos.has(key)) engine.seguradoPorGente.delete(key);
}

export { gravarSegurado, soltarSegurado, podarSegurados };
