'use client';

// As sessões mais recentes do registro, como o snapshot as traz (até 100, a mais nova
// primeiro). Chegam pelo fluxo de eventos, sem pedido: é a parte da tela que anda sozinha. A
// tela mostra as primeiras e deixa abrir o resto; não filtra nem reordena. Fechadas numa linha,
// com a contagem no resumo; abertas, a lista agrupada do Radar (o Cartao em linha: o tipo, o PR,
// a hora e o modelo, o custo e os tokens à direita, o resto na gaveta). A explicação longa fica
// no (i) do pé da lista.
import { Ban, CircleCheck, CircleDashed, CircleX, Clock, Cpu, Info, TriangleAlert } from 'lucide-react';
import { memo, useMemo, useState, type ReactNode } from 'react';
import type { Execucao } from '@/contratos/consumo';
import { dolar, inteiro, rotuloDoDesfecho, rotuloDoModelo, rotuloDoTipo, textoDoCusto, tokens, tokensCurtos, urlDoPr } from '@/consumo/formato';
import { dataComAno } from '@/radar/formato';
import { Cartao } from '../cartao/Cartao';
import { Dica, Linha, ui } from '../ui';
import estilos from './Consumo.module.css';

// quantas aparecem antes de alguém pedir o resto
export const SESSOES_A_VISTA = 10;

interface LinhaDaLista {
  chave: string;
  sessao: Execucao;
}

// A chave de cada linha: a hora e a ordem entre as de mesma hora. Não usa a posição na lista,
// que muda a cada sessão nova.
function linhasDasSessoes(sessoes: readonly Execucao[]): LinhaDaLista[] {
  const vistas = new Map<number, number>();
  return sessoes.map((sessao) => {
    const ordem = vistas.get(sessao.at) ?? 0;
    vistas.set(sessao.at, ordem + 1);
    return { chave: `${sessao.at}:${ordem}`, sessao };
  });
}

// o ícone da coluna da esquerda e o tom do cartão, pelo desfecho (o texto vai na gaveta e no nome
// acessível da linha)
type Desfecho = { icone: ReactNode; inicio?: 'ok' | 'falha' | 'aviso'; tom: 'ok' | 'falha' | 'aviso' | 'fila' };
function desfechoDa(status: string | undefined): Desfecho {
  if (status === 'ok') return { icone: <CircleCheck aria-hidden="true" />, inicio: 'ok', tom: 'ok' };
  if (status === 'erro' || status === 'interrompida' || status === 'parcial') return { icone: <CircleX aria-hidden="true" />, inicio: 'falha', tom: 'falha' };
  if (status === 'cancelada' || status === 'descartada') return { icone: <Ban aria-hidden="true" />, inicio: 'aviso', tom: 'aviso' };
  return { icone: <CircleDashed aria-hidden="true" />, tom: 'fila' };
}

function Par({ nome, children }: { nome: string; children: string }) {
  return (
    <div className={estilos.parDoGrupo}>
      <dt>{nome}</dt>
      <dd>{children}</dd>
    </div>
  );
}

const LinhaDaSessao = memo(function LinhaDaSessao({ sessao: e }: { sessao: Execucao }) {
  const desfecho = desfechoDa(e.status);
  const quando = dataComAno(e.at) || 'Sem data registrada';
  // o custo curto à direita; "calculado pelo motor" e a origem crua ficam na gaveta
  const custoCurto = e.costSource === 'desconhecido' || e.costSource === 'sem-base' || e.costUsd === undefined ? textoDoCusto(e) : dolar(e.costUsd);
  return (
    <Cartao
      linha
      expansivel
      tom={desfecho.tom}
      chave={e.ref ?? 'Sem referência'}
      url={urlDoPr(e.ref)}
      titulo={rotuloDoTipo(e.kind)}
      contexto={[
        { icone: <Clock aria-hidden="true" />, texto: quando },
        { icone: <Cpu aria-hidden="true" />, texto: rotuloDoModelo(e.model) },
      ]}
      estado={`${rotuloDoDesfecho(e.status)}, ${quando}`}
      inicio={desfecho.icone}
      tomDoInicio={desfecho.inicio}
      resumo={(
        <span className={estilos.custoDaLinha}>
          <b>{custoCurto}</b>
          <span>{tokensCurtos(e.inputTokens)} entrada · {tokensCurtos(e.outputTokens)} saída</span>
        </span>
      )}
    >
      <dl className={`${estilos.listaDoGrupo} ${estilos.gavetaDaRecente}`}>
        <Par nome="Desfecho">{rotuloDoDesfecho(e.status)}</Par>
        <Par nome="Custo estimado">{textoDoCusto(e)}</Par>
        <Par nome="Entrada">{tokens(e.inputTokens)}</Par>
        <Par nome="Saída">{tokens(e.outputTokens)}</Par>
        {e.thinkingTokens !== undefined ? <Par nome="Pensamento">{tokens(e.thinkingTokens)}</Par> : null}
        <Par nome="Cache lido">{tokens(e.cacheReadTokens)}</Par>
        <Par nome="Cache criado">{tokens(e.cacheCreationTokens)}</Par>
      </dl>
    </Cartao>
  );
});

interface Props {
  // ausente enquanto o snapshot não trouxe a lista
  sessoes: readonly Execucao[] | undefined;
  descartadas: number;
  // a hora da primeira sessão do registro individual
  desde: number | undefined;
}

export const SessoesRecentes = memo(function SessoesRecentes({ sessoes, descartadas, desde }: Props) {
  const [todas, setTodas] = useState(false);
  const linhas = useMemo(() => linhasDasSessoes(sessoes ?? []), [sessoes]);
  const mostradas = todas ? linhas : linhas.slice(0, SESSOES_A_VISTA);
  const primeira = dataComAno(desde);
  let contagem = 'ainda não chegaram';
  if (sessoes !== undefined) contagem = linhas.length ? inteiro(linhas.length) : 'nenhuma';
  const resumo = (
    <>
      <span className={ui.t}>Sessões recentes</span>
      <span className={`${ui.r} ${ui.empurra}`}>{contagem}</span>
    </>
  );
  const explicacao = `As mais recentes que o motor registrou, a mais nova primeiro. A hora é a do fim de cada sessão, no fuso deste navegador. O motor manda no máximo as 100 mais recentes; o registro inteiro fica nele, sem poda${primeira ? `, e começa em ${primeira}` : ''}. Para ver as mais antigas, use Cada sessão, acima.`;
  return (
    <Linha resumo={resumo}>
      {sessoes === undefined ? <p className={ui.mini}>As sessões recentes ainda não chegaram do motor.</p> : null}
      {sessoes !== undefined && linhas.length === 0 && !descartadas ? <p className={ui.mini}>Nenhuma sessão registrada ainda.</p> : null}
      {descartadas ? (
        <p className={ui.nota}>
          <TriangleAlert aria-hidden="true" />
          <span>Atenção: {descartadas} sessão(ões) chegaram em formato que esta tela não lê e ficaram de fora.</span>
        </p>
      ) : null}
      {mostradas.length ? (
        <div className={estilos.grupo} role="list" aria-label="Lista das sessões recentes">
          {mostradas.map((l) => (
            <div key={l.chave} role="listitem">
              <LinhaDaSessao sessao={l.sessao} />
            </div>
          ))}
        </div>
      ) : null}
      {linhas.length ? (
        <div className={estilos.peDaLista}>
          <span className={estilos.textoDoPe}>
            A mais nova primeiro, atualiza sozinha
            <Dica aoToque rotulo={explicacao}>
              <button type="button" className={estilos.botaoDaDica} aria-label="Sobre as sessões recentes">
                <Info aria-hidden="true" />
              </button>
            </Dica>
          </span>
          {linhas.length > SESSOES_A_VISTA ? (
            <button type="button" className={`${ui.botao} ${ui.fantasma} ${ui.pequeno}`} aria-expanded={todas} onClick={() => setTodas((v) => !v)}>
              {todas ? `Mostrar só ${SESSOES_A_VISTA}` : `Mostrar as ${inteiro(linhas.length)}`}
            </button>
          ) : null}
        </div>
      ) : null}
    </Linha>
  );
});
