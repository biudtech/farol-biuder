'use client';

// A explicação longa do Time fora da vista (decisão do dono: explicação vai para o (i)). Fica
// um rótulo curto com o ícone Info, igual ao (i) do Consumo e do Sistema; a frase inteira abre na
// Dica do DS no passar do mouse e no foco, e vai escrita, escondida, para o leitor de tela.
import { Info } from 'lucide-react';
import { useId } from 'react';
import { Dica, ui } from '../ui';
import estilos from './Time.module.css';

export function ComoFunciona({ rotulo, children }: { rotulo: string; children: string }) {
  const id = useId();
  return (
    <p className={estilos.comoFunciona}>
      <Dica aoToque rotulo={children}>
        <button type="button" className={estilos.botaoComoFunciona} aria-describedby={id}>
          <Info aria-hidden="true" />
          {rotulo}
        </button>
      </Dica>
      <span id={id} className={ui.soLeitor}>{children}</span>
    </p>
  );
}
