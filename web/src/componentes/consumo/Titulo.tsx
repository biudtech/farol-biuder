'use client';

// O título de cada bloco do Consumo: o ícone na cor de apoio, o texto e, quando o bloco tem uma
// explicação, o (i) com a Dica do DS no lugar do parágrafo que ficava embaixo. O nome acessível
// do (i) diz de que bloco ele fala; a frase inteira está na dica.
import { Info } from 'lucide-react';
import type { ReactNode, Ref } from 'react';
import { Dica } from '../ui';
import estilos from './Consumo.module.css';

interface Props {
  id: string;
  icone: ReactNode;
  children: string;
  // a explicação do bloco, que vira dica
  dica?: string;
  // o que fica à direita do título (Baixar CSV)
  extra?: ReactNode;
  // o h2 recebe o foco quando a página das sessões muda
  refDoTitulo?: Ref<HTMLHeadingElement>;
  nivel?: 2 | 3;
}

export function Titulo({ id, icone, children, dica, extra, refDoTitulo, nivel = 2 }: Props) {
  const H = nivel === 3 ? 'h3' : 'h2';
  return (
    <div className={estilos.cabecaDoPainel}>
      <span className={estilos.iconeDoTitulo} aria-hidden="true">{icone}</span>
      <H id={id} ref={refDoTitulo} tabIndex={refDoTitulo ? -1 : undefined} className={estilos.tituloDoPainel}>{children}</H>
      {dica ? (
        <Dica aoToque rotulo={dica}>
          <button type="button" className={estilos.botaoDaDica} aria-label={`Sobre ${children}`}>
            <Info aria-hidden="true" />
          </button>
        </Dica>
      ) : null}
      {extra ? <span className={estilos.extraDoTitulo}>{extra}</span> : null}
    </div>
  );
}
