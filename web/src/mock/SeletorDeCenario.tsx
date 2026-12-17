'use client';

// O seletor discreto do cenário do mock, no canto da tela. Só existe com
// NEXT_PUBLIC_FAROL_MOCK=1: a porta de entrada o carrega sob demanda (src/componentes/Aplicacao.tsx),
// em toda tela, inclusive no pareamento. Trocar o cenário recarrega a página, porque o motor de
// mentira nasce uma vez por carga. No pareamento, ele mostra um código que o mock aceita.
import { useId, useState } from 'react';
import { CENARIOS, CHAVE_DO_CENARIO, ROTULO_DO_CENARIO, ehCenario, lerCenario, type Cenario } from './cenario';
import estilos from './SeletorDeCenario.module.css';

// Um código no formato que a tela aceita (10 caracteres, A a Z e 2 a 7); o mock aceita qualquer um.
export const CODIGO_DE_TESTE = 'ABCDEFGH23';

export function SeletorDeCenario({ pareando }: { pareando?: boolean }) {
  const id = useId();
  const [cenario] = useState<Cenario>(() => lerCenario());

  function trocar(valor: string): void {
    if (!ehCenario(valor) || valor === cenario) return;
    try { window.sessionStorage.setItem(CHAVE_DO_CENARIO, valor); } catch { /* a URL leva o cenário */ }
    const destino = new URL(window.location.href);
    destino.searchParams.set('cenario', valor);
    window.location.assign(destino.href);
  }

  return (
    <aside className={estilos.seletor} aria-label="Motor de mentira">
      <span className={estilos.selo}>Mock</span>
      <label className={estilos.rotulo} htmlFor={id}>Cenário</label>
      <select id={id} className={estilos.campo} value={cenario} onChange={(e) => trocar(e.target.value)}>
        {CENARIOS.map((c) => <option key={c} value={c}>{ROTULO_DO_CENARIO[c]}</option>)}
      </select>
      {pareando ? <span className={estilos.rotulo}>Código de teste: <code>{CODIGO_DE_TESTE}</code></span> : null}
    </aside>
  );
}
