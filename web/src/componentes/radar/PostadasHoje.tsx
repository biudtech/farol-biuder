'use client';

// A seção "Postadas hoje": das revisões resolvidas que o snapshot traz, as publicadas hoje, no
// fuso do navegador (postadasDeHoje, src/radar/postadas.ts). Uma linha por revisão, numa lista só:
// o título, quando foi postada, o parecer num chip e o Ver resultado; o bloqueio que pediu mudanças
// aparece embaixo. Os checks, os critérios do card e a execução ficam no resultado (o Histórico com
// a revisão aberta). A rodada e o parecer vêm de GET /api/decision: a linha busca o detalhe de cada
// revisão uma vez e, sem ele, diz o que o snapshot sabe. O snapshot traz só as 30
// mais recentes: num dia cheio, as mais antigas do dia ficam só no Histórico, e o link do
// cabeçalho leva para lá.
import Link from 'next/link';
import { SaindoDaLista, useComSaida } from '@/movimento/saida';
import { CircleCheck, CircleDashed, CircleX, Clock, MessageCircle, RotateCw, Send, Ticket } from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { lerDetalheDaRevisao, type Revisao } from '@/contratos/historico';
import { Chip, Secao, ui, type Tom } from '@/componentes/ui';
import { caminhoDoDetalhe } from '@/historico/consulta';
import { pedacosDaPostada, pilulasDaPostada, type TomDaPilula } from '@/radar/cartao';
import { nomeDoPr } from '@/radar/formato';
import { postadasDeHoje, type Postada } from '@/radar/postadas';
import type { Cliente } from '@/transporte/cliente';
import { AcoesDoItem } from './AcoesDoItem';
import { AbrirNoGitHub, BotaoOcupado, Cartao, Pilulas } from '@/componentes/cartao/Cartao';
import { FaixaIniciando } from './EmAnalise';
import type { ControleDeAcoes } from './useAcoes';
import estilos from './Radar.module.css';

// undefined: ainda buscando; null: a busca falhou ou o motor não achou a revisão
type Detalhes = ReadonlyMap<string, Revisao | null>;

// O detalhe de cada postada, buscado uma vez por id. A busca que falha não se repete nesta aba:
// o cartão fica com as pílulas sem dado, sem inventar.
function useDetalhes(postadas: readonly Postada[], cliente: Pick<Cliente, 'get'> | undefined): Detalhes {
  const [detalhes, setDetalhes] = useState<Detalhes>(() => new Map());
  const pedidos = useRef(new Set<string>());
  useEffect(() => {
    if (!cliente) return undefined;
    const controle = new AbortController();
    const feitos = pedidos.current;
    // os pedidos desta rodada que ainda não voltaram: se a rodada acabar antes, saem da lista na
    // hora, para a próxima pedir de novo
    const emCurso = new Set<string>();
    for (const p of postadas) {
      if (feitos.has(p.id)) continue;
      feitos.add(p.id);
      emCurso.add(p.id);
      void cliente.get(caminhoDoDetalhe(p.chave, p.id), lerDetalheDaRevisao, { sinal: controle.signal }).then((r) => {
        if (controle.signal.aborted) return;
        emCurso.delete(p.id);
        const revisao = r.ok && r.dados.encontrada && r.dados.revisao.id === p.id ? r.dados.revisao : null;
        setDetalhes((antes) => new Map(antes).set(p.id, revisao));
      });
    }
    return () => {
      controle.abort();
      for (const id of emCurso) feitos.delete(id);
    };
  }, [postadas, cliente]);
  return detalhes;
}

// O desfecho na cor do que saiu (aprovado verde, pediu mudanças vermelho, comentado âmbar): o ícone na
// coluna da esquerda e o chip à direita. A cor nunca vai sozinha.
const TOM_DO_PARECER: Record<TomDaPilula, 'ok' | 'falha' | 'aviso' | undefined> = { ok: 'ok', falha: 'falha', aviso: 'aviso', neutro: undefined };
const CHIP_DO_PARECER: Record<TomDaPilula, Tom> = { ok: 'ok', falha: 'ruim', aviso: 'aviso', neutro: 'neutro' };
const ICONE_DO_PARECER: Record<TomDaPilula, ReactNode> = {
  ok: <CircleCheck aria-hidden="true" />,
  falha: <CircleX aria-hidden="true" />,
  aviso: <MessageCircle aria-hidden="true" />,
  neutro: <CircleDashed aria-hidden="true" />,
};

const ICONE_DO_PEDACO = {
  hora: <Clock aria-hidden="true" />,
  rodada: <RotateCw aria-hidden="true" />,
  card: <Ticket aria-hidden="true" />,
} as const;

function CartaoDaPostada({ p, detalhe, carregando, iniciadaEm, controle }: {
  p: Postada;
  detalhe: Revisao | undefined;
  carregando: boolean;
  iniciadaEm?: number;
  controle?: ControleDeAcoes;
}) {
  const nome = nomeDoPr(p.chave);
  const [checks, card, parecer] = pilulasDaPostada(p.acao, p.card, detalhe, carregando);
  const bloqueios = p.acao === 'request_changes' ? (detalhe?.achados ?? []).filter((a) => a.severidade === 'blocking') : [];
  const iniciando = iniciadaEm !== undefined;
  return (
    <Cartao
      linha
      expansivel
      tom={iniciando ? 'rodando' : 'fila'}
      chave={p.chave}
      url={p.url ?? undefined}
      autor={p.autor}
      titulo={p.titulo}
      contexto={pedacosDaPostada(p, detalhe).map((x) => ({ icone: ICONE_DO_PEDACO[x.tipo], texto: x.texto }))}
      estado={iniciadaEm !== undefined ? 'iniciando a revisão' : p.desfecho}
      hrefDoTitulo={p.endereco}
      rotuloDoLink={`ver o resultado de ${p.chave}`}
      inicio={parecer ? ICONE_DO_PARECER[parecer.tom] : undefined}
      tomDoInicio={parecer ? TOM_DO_PARECER[parecer.tom] : undefined}
      botoes={iniciando
        ? <BotaoOcupado texto="Revisando" de={nome} chave={p.chave} />
        : (parecer ? <Chip tom={CHIP_DO_PARECER[parecer.tom]}>{parecer.texto}</Chip> : null)}
    >
      {iniciando ? <FaixaIniciando desde={iniciadaEm} de={nome} /> : null}
      {!iniciando && bloqueios.length ? (
        // o que impede a aprovação, num bloco próprio: o título curto e cada bloqueio com o arquivo
        <section className={estilos.bloqueios} aria-label="O que impede a aprovação">
          <p className={estilos.tituloDosBloqueios}>
            <CircleX aria-hidden="true" />
            {bloqueios.length === 1 ? 'O que impede a aprovação' : `${bloqueios.length} pontos impedem a aprovação`}
          </p>
          <ul className={estilos.listaDeBloqueios}>
            {bloqueios.map((b, i) => (
              <li key={`${b.titulo}-${i}`}>
                <span className={estilos.textoDoBloqueio}>{b.titulo}</span>
                {b.arquivo ? <code className={estilos.arquivoDoBloqueio}>{b.linha ? `${b.arquivo}:${b.linha}` : b.arquivo}</code> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {/* o rodapé da gaveta: os chips do que foi conferido à esquerda, as ações à direita */}
      <div className={estilos.rodapeDaGaveta}>
        {checks && card ? <Pilulas pilulas={[checks, card]} /> : <span />}
        <div className={estilos.acoesDaGaveta}>
          {/* o link vem antes; o botão principal fica sempre à direita */}
          <AbrirNoGitHub chave={p.chave} url={p.url} />
          {!iniciando && p.url && controle ? (
            <AcoesDoItem pequeno botoes={[{ acao: { tipo: 'revisar', url: p.url, deNovo: true, alvo: p.chave, nome } }]} controle={controle} />
          ) : null}
        </div>
      </div>
    </Cartao>
  );
}

interface Props {
  // `decisions.resolved` do snapshot, como veio
  resolvidas: readonly unknown[];
  // quem busca o detalhe de cada revisão (GET /api/decision); sem ele, as pílulas ficam sem dado
  cliente?: Pick<Cliente, 'get'>;
  controle?: ControleDeAcoes;
  iniciadas?: ReadonlyMap<string, number>;
  // o instante que conta como agora; existe para o teste
  agora?: number;
}

const NENHUMA: ReadonlyMap<string, never> = new Map<string, never>();

export const PostadasHoje = memo(function PostadasHoje({ resolvidas, cliente, controle, iniciadas = NENHUMA, agora }: Props) {
  // "Hoje" é lido quando a lista muda: a tela não tem relógio próprio. Uma aba aberta da
  // véspera troca de dia quando chega a próxima revisão resolvida.
  const { postadas, ilegiveis } = useMemo(() => postadasDeHoje(resolvidas, agora), [resolvidas, agora]);
  const detalhes = useDetalhes(postadas, cliente);
  const postadasComSaida = useComSaida(postadas, (p) => p.id);
  return (
    <Secao titulo="Postadas hoje" icone={<Send />} contagem={postadas.length ? { n: postadas.length, rotulo: postadas.length === 1 ? 'revisão' : 'revisões' } : undefined} extra={<Link className={ui.link} href="/historico">Ver histórico</Link>}>
      {ilegiveis ? (
        <p className={ui.nota}>
          {ilegiveis === 1
            ? '1 revisão recente chegou do motor numa forma que esta tela não lê e ficou de fora da lista.'
            : `${ilegiveis} revisões recentes chegaram do motor numa forma que esta tela não lê e ficaram de fora da lista.`}
        </p>
      ) : null}
      {postadas.length ? (
        <div className={estilos.linhas}>
          {postadasComSaida.map(({ item: p, saindo }) => (
            <SaindoDaLista.Provider key={p.id} value={saindo}>
            <CartaoDaPostada
              p={p}
              detalhe={detalhes.get(p.id) ?? undefined}
              carregando={Boolean(cliente) && !detalhes.has(p.id)}
              iniciadaEm={iniciadas.get(p.chave)}
              controle={controle}
            />
            </SaindoDaLista.Provider>
          ))}
        </div>
      ) : (
        <p className={ui.vazio}>Nenhuma revisão postada hoje.</p>
      )}
    </Secao>
  );
});
