'use client';

// O seletor discreto do cenário do mock, no canto da tela. Só existe com
// NEXT_PUBLIC_FAROL_MOCK=1: a casca o carrega sob demanda (src/componentes/Casca.tsx). Trocar o
// cenário recarrega a página, porque o motor de mentira nasce uma vez por carga.
import { useId, useState } from 'react';
import { CENARIOS, CHAVE_DO_CENARIO, ROTULO_DO_CENARIO, ehCenario, lerCenario, type Cenario } from './cenario';
import estilos from './SeletorDeCenario.module.css';

export function SeletorDeCenario() {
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
    </aside>
  );
}
