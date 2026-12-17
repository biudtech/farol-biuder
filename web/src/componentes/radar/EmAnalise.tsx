'use client';

// A seção "Em análise": uma linha que abre por sessão em curso (o cartão único, src/componentes/cartao).
// Fechada, a linha diz a etapa atual (o ícone), o PR, o autor, o que a sessão faz, a mini barra com a
// porcentagem e quanto falta. Aberta, as etapas do motor em passo a passo (nunca recuam), o que a
// sessão faz agora com o arquivo da vez e o tempo decorrido, e um rodapé só: o estado do card num
// chip e o tamanho do PR à esquerda, "Abrir no GitHub" e "Cancelar" (texto vermelho) à direita. Depois das sessões vêm as que sumiram sem resultado
// e cujo PR não está mais na fila (com o PR na fila, a falha aparece no cartão da fila).
import { memo, useState } from 'react';
import { SaindoDaLista, useComSaida } from '@/movimento/saida';
import type { LinhaDoFeed, SessaoAtiva } from '@/contratos/radar';
import { Botao, Secao, ui } from '@/componentes/ui';
import { Badge, useTweenNumber } from '@biudtech/ui';
import { AtSign, FileCode, Info, ScanSearch, Ticket } from 'lucide-react';
import {
  andamentoDaFalha, andamentoDaSessao, andamentoIniciando, contextoDaSessao, etapaDoProgresso, faltaCurto,
  SEM_SINAL_MS, tempoDecorrido, ultimoEvento,
} from '@/radar/cartao';
import type { Falha } from '@/radar/falhas';
import { nomeDoPr } from '@/radar/formato';
import { AcoesDoItem } from './AcoesDoItem';
import { AbrirNoGitHub, BotaoOcupado, Cartao, estilosDoCartao, Faixa, ICONE_DA_ETAPA, useAgora, usePassou } from '@/componentes/cartao/Cartao';
import type { ControleDeAcoes } from './useAcoes';
import estilos from './Radar.module.css';

const CARD = 1;
const POSTAGEM = 4;
const CODIGO = 2;
const CONFERENCIA = 3;

interface PropsDaFaixaDaSessao {
  sessao: SessaoAtiva;
  etapa: number;
  ultimo: number | undefined;
  outras: number;
  desvio: number;
  de: string;
}

// A faixa da sessão: o único pedaço do cartão com o relógio de 1 s. O tempo e o "sem sinal"
// contam na hora do motor (a do navegador menos o desvio), porque as horas da sessão são dele.
function FaixaDaSessao({ sessao: s, etapa, ultimo, outras, desvio, de }: PropsDaFaixaDaSessao) {
  const agora = useAgora() - desvio;
  const andamento = andamentoDaSessao({
    etapa, progresso: s.progresso, ultimoEvento: ultimo, agora, outras,
    costumaMs: s.estimativa?.ateOFimMs ?? s.estimativa?.tipicoMs, conta: s.pr?.account,
  });
  // A barra com a porcentagem e quando termina é a medida do progresso; ao lado fica só o tempo
  // decorrido. O "típico" competia com a barra e saiu (a conta que posta continua na postagem).
  const tempo = s.startedAt ? tempoDecorrido(agora - s.startedAt) : '';
  const apoio = andamento.apoio.startsWith('típico') ? '' : andamento.apoio;
  return <Faixa andamento={{ ...andamento, apoio }} de={de} tempo={tempo} />;
}

// O resumo da linha fechada: a mini barra (decorativa), a porcentagem e quanto falta. Sem relógio: só
// muda quando o motor manda progresso novo.
function ResumoDaSessao({ sessao: s }: { sessao: SessaoAtiva }) {
  const p = s.progresso;
  // o número e a barra contam até o valor novo com a curva do DS (useTweenNumber), em vez de pular;
  // com movimento reduzido o hook troca na hora
  const andando = useTweenNumber(p ? p.percentual : 0, 600);
  if (!p) return null;
  const pct = Math.round(andando);
  const falta = faltaCurto(p.restanteEstimadoMs);
  return (
    <>
      <span className={estilosDoCartao.miniBarra} aria-hidden="true">
        <svg viewBox="0 0 100 10" preserveAspectRatio="none" focusable="false">
          <rect className={estilosDoCartao.cheio} x={0} y={0} width={andando} height={10} />
        </svg>
      </span>
      <span className={estilosDoCartao.numero}>{pct}%</span>
      {falta ? <span className={estilosDoCartao.falta}>{falta}<span className={ui.soLeitor}> para terminar</span></span> : null}
    </>
  );
}

// O começo do rodapé da gaveta: o chip diz só o estado do card (lido, lendo, nenhum); a chave do
// card e o tamanho do PR são informação, e vão como meta, com o ícone.
function EstadoDaSessao({ sessao: s, etapa }: { sessao: SessaoAtiva; etapa: number }) {
  const lido = Boolean(s.card) && etapa > CARD;
  return (
    <span className={estilos.chips}>
      <Badge variant={lido ? 'success' : 'neutral'}>{lido ? 'Card lido' : (etapa > CARD ? 'Nenhum card lido' : 'Lendo o card')}</Badge>
      {lido ? <span className={estilos.metaDaGaveta}><Ticket aria-hidden="true" />card {s.card}</span> : null}
      {s.arquivosPr ? <span className={estilos.metaDaGaveta}><FileCode aria-hidden="true" />{s.arquivosPr} {s.arquivosPr === 1 ? 'arquivo' : 'arquivos'}</span> : null}
    </span>
  );
}

interface PropsDaSessao {
  sessao: SessaoAtiva;
  // o último sinal de vida da sessão, na hora do motor (ultimoEvento: a linha mais nova do feed, o
  // modelo escrevendo ou o começo): número, para a linha nova do feed de uma sessão não redesenhar
  // o cartão das outras
  ultimo: number | undefined;
  outras: number;
  // a diferença entre o relógio do navegador e o do motor, em ms
  desvio: number;
  controle: ControleDeAcoes;
}

// Com memo: a linha nova do feed de uma sessão não redesenha as outras. O cabeçalho, o avatar e
// as pílulas não têm relógio: só a faixa redesenha a cada segundo, e a borda do "sem sinal" vira
// com um disparo só, na hora (usePassou).
const CartaoDaSessao = memo(function CartaoDaSessao({ sessao: s, ultimo, outras, desvio, controle }: PropsDaSessao) {
  const chave = s.pr?.key ?? s.keys?.[0] ?? '';
  const de = chave ? nomeDoPr(chave) : (s.label ?? `Sessão ${s.id}`);
  const doMotor = etapaDoProgresso(s.progresso);
  // A etapa nunca recua: um estado atrasado (a reconexão, um patch fora de ordem) não faz a faixa
  // voltar. Ajuste de estado no desenho, como o React prevê para estado que depende de propriedade.
  const [piso, setPiso] = useState(doMotor);
  if (doMotor > piso) setPiso(doMotor);
  const etapa = Math.max(piso, doMotor);
  // o "sem sinal" só vale com o modelo trabalhando; o prazo vai para o relógio do navegador
  const comModelo = etapa === CODIGO || etapa === CONFERENCIA;
  const mudo = usePassou(comModelo && ultimo !== undefined ? ultimo + desvio + SEM_SINAL_MS + 1 : undefined);
  let acao = null;
  if (s.cancelled) acao = <Botao pequeno fantasma ocupado="Cancelando…" aria-label={`Cancelando a sessão de ${de}`}>Cancelar</Botao>;
  else if (s.cancellable === true) {
    acao = (
      <AcoesDoItem
        pequeno
        botoes={[{ acao: { tipo: 'cancelar', id: s.id, alvo: `sessao:${s.id}`, nome: `a sessão de ${de}` }, fantasma: true, perigo: true, ocupado: 'Cancelando…' }]}
        controle={controle}
      />
    );
  }
  const Icone = ICONE_DA_ETAPA[etapa] ?? ICONE_DA_ETAPA[0];
  return (
    <Cartao
      linha
      expansivel
      tom={mudo ? 'aviso' : 'rodando'}
      chave={chave || de}
      url={s.pr?.url}
      autor={s.pr?.author}
      titulo={s.pr?.title || de}
      contexto={s.pedido?.por ? [{ icone: <AtSign aria-hidden="true" />, texto: contextoDaSessao({ pedido: s.pedido }) }] : []}
      estado={mudo ? 'em análise, sem sinal do modelo' : 'em análise'}
      inicio={Icone ? <Icone aria-hidden="true" /> : undefined}
      tomDoInicio={mudo ? 'aviso' : 'marca'}
      resumo={<ResumoDaSessao sessao={s} />}
      botoes={<BotaoOcupado texto={etapa >= POSTAGEM ? 'Postando' : 'Revisando'} de={de} chave={chave || undefined} />}
    >
      {/* a gaveta, numa ordem só: as etapas e o que a sessão faz agora, o aviso e o rodapé único */}
      <FaixaDaSessao sessao={s} etapa={etapa} ultimo={ultimo} outras={outras} desvio={desvio} de={de} />
      {!s.cancelled && s.cancellable === false ? <p className={estilos.notaDaGaveta}><Info aria-hidden="true" />A revisão já está sendo concluída e não pode mais ser cancelada.</p> : null}
      <div className={estilos.rodapeDaGaveta}>
        <EstadoDaSessao sessao={s} etapa={etapa} />
        <div className={estilos.acoesDaGaveta}>
          {chave ? <AbrirNoGitHub chave={chave} url={s.pr?.url} /> : null}
          {acao}
        </div>
      </div>
    </Cartao>
  );
});

// O clique em Revisar ou Tentar de novo, antes de o motor abrir a sessão: "Iniciando a revisão.",
// com o tempo desde o clique (as duas horas são do navegador, sem desvio).
export function FaixaIniciando({ desde, de }: { desde: number; de: string }) {
  const agora = useAgora();
  return <Faixa andamento={andamentoIniciando()} de={de} tempo={tempoDecorrido(agora - desde)} />;
}

interface PropsDaFalha {
  falha: Falha & { motivo: string };
  iniciadaEm?: number;
  controle: ControleDeAcoes;
}

// A falha some sozinha (useFalhas): com sessão ou decisão nova do PR, ou depois de um tempo curto.
export function CartaoDaFalha({ falha: f, iniciadaEm, controle }: PropsDaFalha) {
  const de = nomeDoPr(f.chave);
  const andamento = andamentoDaFalha(f.etapa, f.motivo);
  const tempo = f.inicio ? tempoDecorrido(f.fimNoMotor - f.inicio) : '';
  const botoes = (
    <>
      {iniciadaEm !== undefined ? <BotaoOcupado texto="Revisando" de={de} chave={f.chave} /> : null}
      {iniciadaEm === undefined && f.url ? (
        <AcoesDoItem pequeno botoes={[{ acao: { tipo: 'revisar', url: f.url, falhou: true, alvo: f.chave, nome: de } }]} controle={controle} />
      ) : null}
      <AbrirNoGitHub icone chave={f.chave} url={f.url} />
    </>
  );
  return (
    <Cartao
      tom={iniciadaEm !== undefined ? 'rodando' : 'falha'}
      chave={f.chave}
      url={f.url}
      autor={f.autor}
      titulo={f.titulo || de}
      contexto=""
      estado={iniciadaEm !== undefined ? 'iniciando a revisão' : 'a sessão terminou sem resultado'}
      botoes={botoes}
    >
      {iniciadaEm !== undefined ? <FaixaIniciando desde={iniciadaEm} de={de} /> : (
        <Faixa andamento={andamento} de={de} tempo={tempo} />
      )}
    </Cartao>
  );
}

interface Props {
  sessoes: readonly SessaoAtiva[];
  // o feed de cada sessão, por id (a chave `activity` do snapshot)
  feeds: Readonly<Record<string, LinhaDoFeed[]>>;
  // as sessões que sumiram sem resultado e cujo PR não está na fila
  falhas?: ReadonlyArray<Falha & { motivo: string }>;
  // os PRs com o Revisar clicado e a sessão ainda não aberta, com a hora do clique
  iniciadas?: ReadonlyMap<string, number>;
  // a diferença entre o relógio do navegador e o do motor, em ms (0 sem medida)
  desvio?: number;
  controle: ControleDeAcoes;
}

const NENHUMA_FALHA: ReadonlyArray<Falha & { motivo: string }> = [];
const NENHUMA_INICIADA: ReadonlyMap<string, number> = new Map<string, number>();

export const EmAnalise = memo(function EmAnalise({ sessoes, feeds, falhas = NENHUMA_FALHA, iniciadas = NENHUMA_INICIADA, desvio = 0, controle }: Props) {
  const vazio = !sessoes.length && !falhas.length;
  // a sessão que terminou fica um instante saindo, antes de aparecer nas postadas
  const sessoesComSaida = useComSaida(sessoes, (s) => s.id);
  return (
    <Secao titulo="Em análise" icone={<ScanSearch />} contagem={sessoes.length ? { n: sessoes.length, rotulo: sessoes.length === 1 ? 'sessão' : 'sessões' } : undefined}>
      {vazio ? <p className={ui.vazio}>Nenhuma sessão em curso.</p> : (
        <div className={estilos.listaDaSecao}>
          {sessoes.length ? (
            <div className={estilos.linhas}>
              {sessoesComSaida.map(({ item: s, saindo }) => (
            <SaindoDaLista.Provider key={s.id} value={saindo}>
            <CartaoDaSessao
              sessao={s}
              ultimo={ultimoEvento(Object.hasOwn(feeds, s.id) ? (feeds[s.id] ?? []) : [], s.startedAt, s.ultimoSinalEm)}
              outras={sessoes.length - 1}
              desvio={desvio}
              controle={controle}
            />
            </SaindoDaLista.Provider>
              ))}
            </div>
          ) : null}
          {falhas.map((f) => (
            <CartaoDaFalha key={`falha:${f.chave}`} falha={f} iniciadaEm={iniciadas.get(f.chave)} controle={controle} />
          ))}
        </div>
      )}
    </Secao>
  );
});
