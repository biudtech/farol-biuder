// Os cenários do motor de mentira (só com NEXT_PUBLIC_FAROL_MOCK=1; veja o README desta pasta).
// O cenário vem de `?cenario=` na URL, lido uma vez, e fica guardado na sessionStorage desta aba
// para sobreviver à troca de aba do Farol (a navegação do Next tira a query do endereço).

export const CENARIOS = ['cheio', 'vazio', 'erro', 'sem-motor', 'pareamento'] as const;
export type Cenario = (typeof CENARIOS)[number];

export const CENARIO_PADRAO: Cenario = 'cheio';

export const ROTULO_DO_CENARIO: Record<Cenario, string> = {
  cheio: 'Cheio (dia comum)',
  vazio: 'Vazio (primeiro uso)',
  erro: 'Erro no motor',
  'sem-motor': 'Conexão caindo',
  pareamento: 'Pareamento',
};

export const CHAVE_DO_CENARIO = 'farol-mock-cenario';

export function ehCenario(valor: unknown): valor is Cenario {
  return typeof valor === 'string' && (CENARIOS as readonly string[]).includes(valor);
}

interface JanelaDoCenario {
  location: { search: string };
  sessionStorage: Pick<Storage, 'getItem' | 'setItem'>;
}

// A URL manda; sem ela, o que esta aba guardou; sem nada, o padrão. Armazenamento bloqueado não
// impede nada: o cenário só não sobrevive à navegação.
export function lerCenario(janela: JanelaDoCenario | undefined = typeof window === 'undefined' ? undefined : window): Cenario {
  if (!janela) return CENARIO_PADRAO;
  const pedido = new URLSearchParams(janela.location.search).get('cenario');
  if (ehCenario(pedido)) {
    try { janela.sessionStorage.setItem(CHAVE_DO_CENARIO, pedido); } catch { /* fica só nesta carga */ }
    return pedido;
  }
  try {
    const guardado = janela.sessionStorage.getItem(CHAVE_DO_CENARIO);
    if (ehCenario(guardado)) return guardado;
  } catch { /* sem armazenamento, vale o padrão */ }
  return CENARIO_PADRAO;
}
