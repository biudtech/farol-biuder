'use client';

// As peças do Sistema no jeito dos Ajustes do iOS: o grupo (título curto acima, uma superfície
// só com traço fino entre as linhas e uma nota curta abaixo) e a linha de ajuste (rótulo e, no
// máximo, uma linha curta à esquerda, valor ou controle à direita). A explicação longa não fica
// à vista: vai num (i) ao lado do rótulo (a Dica do DS) e, para o leitor de tela, num texto
// escondido que o controle aponta por aria-describedby. No celular o controle largo (select,
// campo) desce para baixo do rótulo. Só arranjo: os controles são os do DS 1.0.
import { Info } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { Dica, ui } from '@/componentes/ui';
import estilos from './Sistema.module.css';

interface PropsDaExplicacao {
  // do que a explicação fala, para o nome do botão ("Sobre Revisão automática")
  sobre: string;
  // o id do texto escondido, para o controle apontar por aria-describedby
  id?: string;
  children: string;
}

// O (i) com a explicação longa: a Dica no passar do mouse e no foco, e o mesmo texto escondido
// para o leitor de tela.
export function Explicacao({ sobre, id, children }: PropsDaExplicacao) {
  return (
    <>
      <Dica aoToque rotulo={children}>
        <button type="button" className={estilos.explicacao} aria-label={`Sobre ${sobre}`}>
          <Info aria-hidden="true" focusable="false" />
        </button>
      </Dica>
      <span id={id} className={ui.soLeitor}>{children}</span>
    </>
  );
}

interface PropsDoGrupo {
  titulo?: string;
  // ícone lucide do título, decorativo
  icone?: ReactNode;
  // a explicação do grupo, no (i) ao lado do título
  explicacao?: string;
  // o que fica à direita do título (uma ação secundária)
  extra?: ReactNode;
  rodape?: ReactNode;
  // `section` com o título como nome (região), para os grupos que o teste e o leitor acham pelo nome
  regiao?: boolean;
  // a lista dentro da superfície já é a lista (ul/ol/dl): o grupo não embrulha de novo
  children: ReactNode;
}

export function Grupo({ titulo, icone, explicacao, extra, rodape, regiao, children }: PropsDoGrupo) {
  const id = useId();
  const Raiz = regiao ? 'section' : 'div';
  return (
    <Raiz className={estilos.grupo} aria-labelledby={regiao && titulo ? id : undefined}>
      {titulo ? (
        <div className={estilos.cabecaDoGrupo}>
          <span className={estilos.tituloComExplicacao}>
            <h3 id={id} className={estilos.tituloDoGrupo}>{icone}{titulo}</h3>
            {explicacao ? <Explicacao sobre={titulo}>{explicacao}</Explicacao> : null}
          </span>
          {extra ? <div className={estilos.extraDoGrupo}>{extra}</div> : null}
        </div>
      ) : null}
      <div className={estilos.superficie}>{children}</div>
      {rodape ? <div className={estilos.rodapeDoGrupo}>{rodape}</div> : null}
    </Raiz>
  );
}

interface PropsDaLinha {
  rotulo: string;
  // o id do controle, para o rótulo virar <label>; sem ele o rótulo é texto
  htmlFor?: string;
  // uma linha curta à vista, só quando informa algo que o controle não diz
  descricao?: ReactNode;
  // a explicação longa, no (i) e no texto escondido de id `idDaDescricao`
  explicacao?: string;
  idDaDescricao?: string;
  // o controle é largo (select, campo): no celular desce para baixo do rótulo
  largo?: boolean;
  children?: ReactNode;
}

export function LinhaDeAjuste({ rotulo, htmlFor, descricao, explicacao, idDaDescricao, largo, children }: PropsDaLinha) {
  // sem explicação, a linha curta é a descrição que o controle aponta; com ela, a curta tem o id
  // próprio (`-curta`), para o controle poder apontar para as duas
  const idDaCurta = explicacao && idDaDescricao ? `${idDaDescricao}-curta` : idDaDescricao;
  return (
    <div className={estilos.ajusteLinha} data-largo={largo ? 'sim' : undefined}>
      <div className={estilos.textoDaLinha}>
        <span className={estilos.tituloComExplicacao}>
          {htmlFor ? <label className={estilos.rotuloDaLinha} htmlFor={htmlFor}>{rotulo}</label> : <span className={estilos.rotuloDaLinha}>{rotulo}</span>}
          {explicacao ? <Explicacao sobre={rotulo} id={idDaDescricao}>{explicacao}</Explicacao> : null}
        </span>
        {descricao ? <p id={idDaCurta} className={estilos.descricaoDaLinha}>{descricao}</p> : null}
      </div>
      {children !== undefined ? <div className={estilos.controleDaLinha}>{children}</div> : null}
    </div>
  );
}
