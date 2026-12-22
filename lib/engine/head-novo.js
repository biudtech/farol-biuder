// O que um head novo, visto pela primeira vez num PR, destrava (02/10/2026): o relógio de PR
// quieto do round automático recomeça. Até 22/12/2026 ele também largava a saída de cena de um
// commit anterior; a saída de cena saiu com a decisão do dono de desconsiderar a revisão de
// terceiros (skip-review.js). Folha: só recebe o engine.

// Carimba QUANDO este head foi visto pela primeira vez (debounce do round automático,
// mapa em memória de propósito: reinício zera e o debounce recomeça, lado seguro). Head
// vazio nunca carimba nem apaga: falta de dado não mexe em relógio. Saiu do
// refreshStaleStates (rereview-stale.js), que segue sendo quem chama.
function observarHead(engine, key, head, agora = Date.now()) {
  if (!head) return;
  const atual = (engine.headQuietoDesde || {})[key];
  if (!atual || atual.head !== head) engine.headQuietoDesde[key] = { head, at: agora };
}

export default { observarHead };
export { observarHead };
