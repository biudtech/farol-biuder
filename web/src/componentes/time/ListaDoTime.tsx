'use client';

// O Time em cartões de perfil (16/12/2026), na ordem em que o motor mandou: cada pessoa é uma
// entidade, não um item de fila. No topo do cartão a foto (Avatar do DS), o nome, o login e o papel
// em texto (só o "Sem papel" vai num Chip âmbar, porque é estado), com o Editar papel (ícone com Dica) e a seta que abre o dossiê;
// embaixo, os números de 30 dias que o motor manda (GET /api/team, `numeros`) em destaque, o número
// grande e o rótulo pequeno. Nada aqui é calculado: sem os números do motor, o cartão diz isso em
// vez de mostrar zero. O cartão inteiro abre o dossiê pelo mouse; o teclado e o leitor de tela usam
// a seta.
import { Avatar as AvatarDoDs, AvatarFallback, AvatarImage } from '@biudtech/ui';
import { History, Pencil } from 'lucide-react';
import { memo, useId, type MouseEvent, type ReactNode } from 'react';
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

// Os números de 30 dias em destaque: o número grande e o rótulo embaixo, sem ícone (o número é o
// destaque, e o ícone tirava a largura do rótulo). O texto de cada
// um, lido em sequência, continua uma frase só ("14 PRs em 30 dias", "64% de primeira"). Sem os
// números do motor, uma frase curta no lugar.
function Numero({ valor, rotulo, extra }: { valor: string; rotulo: string; extra?: ReactNode }) {
  return (
    <span className={estilos.numeroDaPessoa}>
      <strong className={estilos.valorDoNumero}>{valor}</strong>
      <span className={estilos.rotuloDoNumero}> {rotulo}{extra}</span>
    </span>
  );
}

function NumerosDaPessoa({ autor }: { autor: Autor | undefined }) {
  const n = autor?.numeros;
  if (!autor) return <span className={estilos.semNumeros}>sem dossiê ainda</span>;
  if (!n) return <span className={estilos.semNumeros}>sem PR nos últimos 30 dias</span>;
  return (
    <>
      <Numero valor={String(n.prs)} rotulo={n.prs === 1 ? 'PR' : 'PRs'} extra={<span className={ui.soLeitor}> em {n.janelaDias} dias</span>} />
      <Numero valor={taxaDePrimeira(n)} rotulo="de primeira" />
      <Numero valor={rodadasPorPr(n)} rotulo="rodada por PR" />
      {n.bloqueios !== undefined ? (
        <Numero valor={String(n.bloqueios)} rotulo={n.bloqueios === 1 ? 'bloqueio' : 'bloqueios'} />
      ) : null}
      {n.historicoNoTeto ? (
        <span className={estilos.parcial}><History aria-hidden="true" />parcial<span className={ui.soLeitor}>: {FRASE_DO_TETO}</span></span>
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
        <div className={estilos.topoDaPessoa}>
          <Avatar login={login} nome={nome} grande />
          <div className={estilos.corpoDaPessoa}>
            <h2 id={idDoNome} className={estilos.nome}>{nome}</h2>
            <span className={estilos.login}>@{login}</span>
            <span className={estilos.papel} data-sem-papel={semPapel ? 'sim' : undefined}>
              <span className={ui.soLeitor}>Papel: </span>
              {/* chip só para estado (decisão do dono): o papel é texto; "Sem papel" é o perfil incompleto */}
              {semPapel ? <Chip tom="aviso" pequeno>{papelCurto(perfil)}</Chip> : <span className={estilos.papelTexto}>{papelCurto(perfil)}</span>}
            </span>
          </div>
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
        </div>
        <p className={estilos.meta}><NumerosDaPessoa autor={autor} /></p>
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
