// Quando a tela acabou de carregar. A tela que se vê o dia inteiro não anima a carga: só o item que
// chega depois dela (o PR novo na fila, a revisão que acabou de ser postada) entra com movimento.
// Sem React: a casca marca a carga a cada troca de aba e a cada estado inteiro que chega do motor, e
// o cartão pergunta, ao nascer, se é novo.
const JANELA_DA_CARGA_MS = 800;

let ultimaCarga = 0;

export function marcarCarga(agora: number = Date.now()): void {
  ultimaCarga = agora;
}

export function ehNovo(agora: number = Date.now()): boolean {
  return agora - ultimaCarga > JANELA_DA_CARGA_MS;
}
