'use client';

// As peças do Sistema no jeito dos Ajustes do iOS: o grupo (título curto acima, uma superfície
// só com traço fino entre as linhas e uma nota curta abaixo) e a linha de ajuste (rótulo e
// descrição curta à esquerda, valor ou controle à direita). No celular o controle largo (select,
// campo) desce para baixo do rótulo. Só arranjo: os controles são os do DS 1.0.
import { useId, type ReactNode } from 'react';
import estilos from './Sistema.module.css';

interface PropsDoGrupo {
  titulo?: ReactNode;
  // ícone lucide do título, decorativo
  icone?: ReactNode;
  // o que fica à direita do título (uma ação secundária)
  extra?: ReactNode;
  rodape?: ReactNode;
  // `section` com o título como nome (região), para os grupos que o teste e o leitor acham pelo nome
  regiao?: boolean;
  // a lista dentro da superfície já é a lista (ul/ol/dl): o grupo não embrulha de novo
  children: ReactNode;
}

export function Grupo({ titulo, icone, extra, rodape, regiao, children }: PropsDoGrupo) {
  const id = useId();
  const Raiz = regiao ? 'section' : 'div';
  return (
    <Raiz className={estilos.grupo} aria-labelledby={regiao && titulo ? id : undefined}>
      {titulo ? (
        <div className={estilos.cabecaDoGrupo}>
          <h3 id={id} className={estilos.tituloDoGrupo}>{icone}{titulo}</h3>
          {extra ? <div className={estilos.extraDoGrupo}>{extra}</div> : null}
        </div>
      ) : null}
      <div className={estilos.superficie}>{children}</div>
      {rodape ? <div className={estilos.rodapeDoGrupo}>{rodape}</div> : null}
    </Raiz>
  );
}

interface PropsDaLinha {
  rotulo: ReactNode;
  // o id do controle, para o rótulo virar <label>; sem ele o rótulo é texto
  htmlFor?: string;
  descricao?: ReactNode;
  idDaDescricao?: string;
  // o controle é largo (select, campo): no celular desce para baixo do rótulo
  largo?: boolean;
  children?: ReactNode;
}

export function LinhaDeAjuste({ rotulo, htmlFor, descricao, idDaDescricao, largo, children }: PropsDaLinha) {
  return (
    <div className={estilos.ajusteLinha} data-largo={largo ? 'sim' : undefined}>
      <div className={estilos.textoDaLinha}>
        {htmlFor ? <label className={estilos.rotuloDaLinha} htmlFor={htmlFor}>{rotulo}</label> : <span className={estilos.rotuloDaLinha}>{rotulo}</span>}
        {descricao ? <p id={idDaDescricao} className={estilos.descricaoDaLinha}>{descricao}</p> : null}
      </div>
      {children !== undefined ? <div className={estilos.controleDaLinha}>{children}</div> : null}
    </div>
  );
}
