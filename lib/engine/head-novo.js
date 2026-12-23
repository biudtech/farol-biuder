// O que um head novo, visto pela primeira vez num PR, destrava (02/10/2026): o relógio de PR
// quieto do round automático recomeça. Até 22/12/2026 ele também largava a saída de cena de um
// commit anterior; a saída de cena saiu com a decisão do dono de desconsiderar a revisão de
// terceiros (skip-review.js). Folha: só recebe o engine.
//
// Desde 23/12/2026 o relógio é gravado em disco (`head-quieto.json`). Antes era só memória, e
// cada reinício do motor recomeçava a espera de todos os PRs que estavam nela: medido no
// beast#47, em que a troca de versão levou a rodada do commit novo de 5 a 8 minutos para 17.
// O reinício não ameaça o debounce: o carimbo vale só para o head gravado, e o head que andou
// com o motor parado é carimbado de novo na primeira observação.
import path from 'node:path';
import { STATE_DIR } from '../paths.js';
import { readJson, writeJsonAtomic } from '../io.js';

const arquivo = () => path.join(STATE_DIR, 'head-quieto.json');

// Carimba QUANDO este head foi visto pela primeira vez (debounce do round automático). Head
// vazio nunca carimba nem apaga: falta de dado não mexe em relógio. Saiu do
// refreshStaleStates (rereview-stale.js), que segue sendo quem chama e quem grava no fim do ciclo.
function observarHead(engine, key, head, agora = Date.now()) {
  if (!head) return;
  const atual = (engine.headQuietoDesde || {})[key];
  if (!atual || atual.head !== head) {
    engine.headQuietoDesde[key] = { head, at: agora };
    engine.headQuietoMudou = true;
  }
}

// Só o que tem forma de carimbo volta do disco: head em texto e hora positiva que não está no
// futuro (carimbo adiantado seguraria a rodada além da janela). O resto é descartado, e o PR
// espera um ciclo, como sempre foi sem carimbo.
function lerHeadQuieto(agora = Date.now(), log) {
  const cru = readJson(arquivo(), {}, log);
  const out = {};
  if (!cru || typeof cru !== 'object' || Array.isArray(cru)) return out;
  for (const [key, v] of Object.entries(cru)) {
    const at = Number(v && v.at);
    if (v && typeof v.head === 'string' && v.head && Number.isFinite(at) && at > 0 && at <= agora) out[key] = { head: v.head, at };
  }
  return out;
}

// No máximo uma gravação por ciclo, e só quando algo mudou. Perder a gravação custa o que
// custava antes: um reinício recomeça a espera daquele PR.
function salvarHeadQuieto(engine) {
  if (!engine.headQuietoMudou) return;
  try {
    writeJsonAtomic(arquivo(), engine.headQuietoDesde || {});
    engine.headQuietoMudou = false;
  } catch { /* best-effort: ver o comentário acima */ }
}

export default { observarHead, lerHeadQuieto, salvarHeadQuieto };
export { observarHead, lerHeadQuieto, salvarHeadQuieto };
