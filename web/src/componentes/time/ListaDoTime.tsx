'use client';

// A lista do Time (redesenho no padrão do Radar, 16/12/2026): uma superfície só, com uma linha por
// pessoa, na ordem em que o motor mandou. Cada linha diz a foto (Avatar do DS), o nome, o login e
// os números de 30 dias que o motor manda (GET /api/team, `numeros`), cada um com o ícone dele, e
// à direita o papel num Chip ("Sem papel", em âmbar), o Editar papel (só ícone, com Dica) e a seta
// que abre o dossiê, onde fica o detalhe e a edição. Nada aqui é calculado: sem os números do
// motor, a linha diz isso em vez de mostrar zero. A linha inteira abre o dossiê pelo mouse; o
// teclado e o leitor de tela usam a seta.
import { Avatar as AvatarDoDs, AvatarFallback, AvatarImage } from '@biudtech/ui';
import { CircleCheck, GitPullRequest, History, OctagonX, Pencil, Repeat } from 'lucide-react';
import { memo, useId, type MouseEvent } from 'react';
import type { Autor, Pessoa, Pessoas } from '@/contratos/time';
import { urlDoAvatar } from '@/radar/cartao';
import { FRASE_DO_TETO, iniciais, nomeDaPessoa, papelCurto, perfilDe, rodadasPorPr, taxaDePrimeira } from '@/time/time';
import { Chip, Dica, SetaDeIr, ui } from '../ui';
import estilos from './Time.module.css';

// O id do botão Ver dossiê: é para ele que o foco volta quando o dossiê fecha.
export function idDoBotao(login: string): string {
  return `ver-dossie-${encodeURIComponent(login.toLowerCase())}`;
}

// A foto do GitHub no Avatar do DS, com as iniciais enquanto ela não chega ou quando falha. É
// enfeite: o nome vai escrito ao lado.
export function Avatar({ login, nome, grande }: { login: string; nome: string; grande?: boolean }) {
  const url = urlDoAvatar(login);
  return (
    <AvatarDoDs size={grande ? 'lg' : 'md'} className={estilos.avatar} aria-hidden="true">
      {url ? <AvatarImage src={url} alt="" referrerPolicy="no-referrer" /> : null}
      <AvatarFallback>{iniciais(nome)}</AvatarFallback>
    </AvatarDoDs>
  );
}

// Os números de 30 dias como pedaços da meta, cada um com o ícone. Sem os números do motor, uma
// frase curta no lugar. No celular a linha mostra só os PRs e a taxa de primeira: as rodadas e os
// bloqueios ficam no dossiê.
function MetaDosNumeros({ autor }: { autor: Autor | undefined }) {
  const n = autor?.numeros;
  if (!autor) return <span className={estilos.pedaco}>sem dossiê ainda</span>;
  if (!n) return <span className={estilos.pedaco}>sem PR nos últimos 30 dias</span>;
  return (
    <>
      <span className={estilos.pedaco}><GitPullRequest aria-hidden="true" />{n.prs === 1 ? '1 PR' : `${n.prs} PRs`}<span className={ui.soLeitor}> em {n.janelaDias} dias</span></span>
      <span className={estilos.pedaco}><CircleCheck aria-hidden="true" />{taxaDePrimeira(n)} de primeira</span>
      <span className={`${estilos.pedaco} ${estilos.pedacoExtra}`}><Repeat aria-hidden="true" />{rodadasPorPr(n)} rodada por PR</span>
      {n.bloqueios !== undefined ? (
        <span className={`${estilos.pedaco} ${estilos.pedacoExtra}`}><OctagonX aria-hidden="true" />{n.bloqueios === 1 ? '1 bloqueio' : `${n.bloqueios} bloqueios`}</span>
      ) : null}
      {n.historicoNoTeto ? (
        <span className={`${estilos.pedaco} ${estilos.pedacoExtra}`}><History aria-hidden="true" />parcial<span className={ui.soLeitor}>: {FRASE_DO_TETO}</span></span>
      ) : null}
    </>
  );
}

// O clique na linha abre o dossiê, menos quando cai num botão ou quando a pessoa seleciona texto.
function cliqueAbre(evento: MouseEvent<HTMLElement>): boolean {
  if ((evento.target as HTMLElement).closest('a, button')) return false;
  const selecao = typeof window === 'undefined' ? null : window.getSelection();
  return !selecao || selecao.isCollapsed;
}

interface PropsDaLinha {
  login: string;
  // ausente em quem só tem perfil gravado
  autor?: Autor;
  perfil: Pessoa | undefined;
  aoAbrir(login: string): void;
  aoEditar(login: string): void;
}

const LinhaDaPessoa = memo(function LinhaDaPessoa({ login, autor, perfil, aoAbrir, aoEditar }: PropsDaLinha) {
  const idDoNome = useId();
  const nome = nomeDaPessoa(login, autor);
  const semPapel = !perfil?.papel;
  return (
    <li>
      {/* o clique na linha é atalho do mouse; o teclado e o leitor de tela usam a seta */}
      <article className={estilos.pessoa} aria-labelledby={idDoNome} onClick={(e) => { if (cliqueAbre(e)) aoAbrir(login); }}>
        <Avatar login={login} nome={nome} />
        <div className={estilos.corpoDaPessoa}>
          <h2 id={idDoNome} className={estilos.nome}>{nome}</h2>
          <p className={estilos.meta}>
            <span className={estilos.pedaco}>@{login}</span>
            <MetaDosNumeros autor={autor} />
          </p>
        </div>
        <span className={estilos.papel} data-sem-papel={semPapel ? 'sim' : undefined}>
          <span className={ui.soLeitor}>Papel: </span>
          <Chip tom={semPapel ? 'aviso' : 'neutro'} pequeno>{papelCurto(perfil)}</Chip>
        </span>
        <div className={estilos.acoesDaPessoa}>
          <Dica rotulo="Editar papel">
            <button type="button" className={ui.botaoDeAbrir} aria-label={`Editar papel de ${nome}`} onClick={() => aoEditar(login)}>
              <Pencil aria-hidden="true" className={estilos.iconeDaAcao} />
            </button>
          </Dica>
          <button id={idDoBotao(login)} type="button" className={ui.botaoDeAbrir} aria-label={`Ver dossiê de ${nome}`} onClick={() => aoAbrir(login)}>
            <SetaDeIr />
          </button>
        </div>
      </article>
    </li>
  );
});

interface Props {
  autores: readonly Autor[];
  // logins com perfil gravado e sem dossiê
  soComPerfil: readonly string[];
  pessoas: Pessoas | undefined;
  aoAbrir(login: string): void;
  aoEditar(login: string): void;
}

export const ListaDoTime = memo(function ListaDoTime({ autores, soComPerfil, pessoas, aoAbrir, aoEditar }: Props) {
  return (
    <ul className={estilos.linhas} aria-label="Pessoas do Time">
      {autores.map((autor) => <LinhaDaPessoa key={`d:${autor.login}`} login={autor.login} autor={autor} perfil={perfilDe(pessoas, autor.login)} aoAbrir={aoAbrir} aoEditar={aoEditar} />)}
      {soComPerfil.map((login) => <LinhaDaPessoa key={`p:${login}`} login={login} perfil={perfilDe(pessoas, login)} aoAbrir={aoAbrir} aoEditar={aoEditar} />)}
    </ul>
  );
});
