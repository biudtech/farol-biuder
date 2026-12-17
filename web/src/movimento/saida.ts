'use client';

// A saída das listas: o item que some (o PR que saiu da fila, a sessão que terminou, o recado que
// venceu) fica um instante na tela, marcado como saindo, para a animação de saída rodar; depois
// sai de vez. Sem mexer no DOM das listas (os traços e a cascata dependem de o cartão ser filho
// direto): quem marca o cartão é o contexto SaindoDaLista. Nos testes e com movimento reduzido a
// saída é instantânea, como antes.
import { createContext, useEffect, useState } from 'react';

export const SaindoDaLista = createContext(false);

// o tempo do item na tela depois de sair da lista: um pouco mais que --dur-saida
export const TEMPO_DE_SAIDA_MS = 220;

function semAnimacao(): boolean {
  if (process.env.NODE_ENV === 'test') return true;
  return typeof window === 'undefined' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
}

export interface ItemComSaida<T> { item: T; saindo: boolean }

interface Saindo<T> { item: T; posicao: number }

export function useComSaida<T>(itens: readonly T[], chave: (item: T) => string): ItemComSaida<T>[] {
  const [desligada] = useState(semAnimacao);
  const [estado, setEstado] = useState<{ anteriores: readonly T[]; saindo: Saindo<T>[] }>({ anteriores: itens, saindo: [] });

  // a lista mudou: quem estava e não está mais entra em saída (ajuste de estado no desenho, como
  // o React prevê para estado que depende de propriedade); quem voltou deixa de sair
  if (estado.anteriores !== itens) {
    const agora = new Set(itens.map(chave));
    const jaSaindo = new Set(estado.saindo.map((s) => chave(s.item)));
    const novos = desligada ? [] : estado.anteriores
      .map((item, posicao) => ({ item, posicao }))
      .filter((s) => !agora.has(chave(s.item)) && !jaSaindo.has(chave(s.item)));
    setEstado({ anteriores: itens, saindo: [...estado.saindo.filter((s) => !agora.has(chave(s.item))), ...novos] });
  }

  // depois do tempo da animação, quem estava saindo sai de vez
  const { saindo } = estado;
  useEffect(() => {
    if (!saindo.length) return undefined;
    const id = window.setTimeout(() => setEstado((e) => ({ ...e, saindo: e.saindo.filter((s) => !saindo.includes(s)) })), TEMPO_DE_SAIDA_MS);
    return () => window.clearTimeout(id);
  }, [saindo]);

  const lista: ItemComSaida<T>[] = itens.map((item) => ({ item, saindo: false }));
  for (const { item, posicao } of [...saindo].sort((a, b) => a.posicao - b.posicao)) {
    lista.splice(Math.min(posicao, lista.length), 0, { item, saindo: true });
  }
  return lista;
}
