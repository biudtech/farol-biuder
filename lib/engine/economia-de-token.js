// A chave `economiaDeToken` (24/12/2026, pedido do dono): em período de adaptação o Farol não
// segura revisão de PR pedido à conta por motivo de economia, revisa mesmo assim. Desligada
// (o padrão), caem só cinco travas: a espera do conflito com a base antes da sessão
// (espera-conflito.js), o conflito declarado só pela sessão virando pendência muda
// (desfecho-da-revisao.js), o rascunho segurando o round automático, a espera longa depois de
// rodadas presas e a espera de head quieto antes da rodada de commit novo (review.js, e o ciclo
// que o aviso do GitHub agenda, webhook-github.js). Ligada, as cinco valem como antes. O resto
// não lê esta chave: dedup e âncora por head, pedido de revisão retirado, regra manual,
// estacionamento, limite do plano, PR próprio, PR fechado e os tetos de rodadas.
// Só `true` liga: chave ausente ou valor torto é desligada (o saneador de lib/settings.js).
const economiaLigada = (engine) => engine?.config?.economiaDeToken === true;

export { economiaLigada };
export default { economiaLigada };
