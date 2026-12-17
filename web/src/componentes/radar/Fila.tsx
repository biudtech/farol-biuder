'use client';

// A seção "Fila": um cartão por PR, no molde do cartão da autoanálise, com a borda neutra. O
// canto diz a posição; o rodapé, o que segura o PR (a parada, o conflito, o limite do plano, a
// retentativa automática, o início que espera o clique), com Revisar agora, Ignorar e Abrir no
// GitHub. Primeiro vêm os PRs da fila, na
// ordem do motor; depois os que já saíram dela e esperam vaga de execução. Esses não têm botão,
// porque um segundo disparo abriria duas revisões do mesmo commit. Quem tira daqui o PR que já
// está em "Em análise", e o de De fora da fila, é fatiarFila (src/radar/fatias.ts), antes de a
// lista chegar.
//
// Um botão cheio só: o "Revisar agora" do 1º da fila, quando nada o segura. Nos outros, e no PR
// que está seguro (conflito, limite do plano, parada), ele vira texto, ao lado do Ignorar. O que
// segura o PR vai numa frase com o ícone do tipo (nunca só a cor).
//
// Ao clicar em Revisar agora o cartão vira "Iniciando a revisão." na hora, antes do motor; e o
// PR cuja última sessão sumiu sem resultado mostra a falha no próprio cartão, com Tentar de novo;
// ela some sozinha (useFalhas), sem botão de dispensar.
import { CircleX, Clock, Hourglass, Info, ListOrdered, TriangleAlert } from 'lucide-react';
import { SaindoDaLista, useComSaida } from '@/movimento/saida';
import { memo, type ReactNode } from 'react';
import type { Retentativa } from '@/contratos/de-fora';
import type { DetalheDaEspera, EsperaConflito, Estacionado, InicioAutomatico, ItemDaFila, PrEmEspera } from '@/contratos/radar';
import { Chip, Secao, Spinner, ui } from '@/componentes/ui';
import { andamentoDaFalha, contextoDaFila, pilulasDaFalha, tempoDecorrido, textoDaFila, tomDaFila } from '@/radar/cartao';
import type { Falha } from '@/radar/falhas';
import { nomeDoPr, textoDaEspera, textoDoEstacionado } from '@/radar/formato';
import { AcoesDoItem } from './AcoesDoItem';
import { AbrirNoGitHub, BotaoOcupado, Cartao, Faixa } from '@/componentes/cartao/Cartao';
import { FaixaIniciando } from './EmAnalise';
import type { ControleDeAcoes } from './useAcoes';
import estilos from './Radar.module.css';

// Lê um mapa do motor pela chave do PR, só como propriedade própria.
function de<T>(mapa: Readonly<Record<string, T>> | undefined, chave: string): T | undefined {
  return mapa && Object.hasOwn(mapa, chave) ? mapa[chave] : undefined;
}

interface Props {
  fila: readonly ItemDaFila[];
  emEspera: readonly PrEmEspera[];
  detalhes?: Readonly<Record<string, DetalheDaEspera>>;
  estacionados?: Readonly<Record<string, Estacionado>>;
  inicioAutomatico?: Readonly<InicioAutomatico>;
  emConflito?: Readonly<EsperaConflito>;
  // a retentativa automática por PR (emRetentativa), com o limite do plano
  emRetentativa?: Readonly<Record<string, Retentativa>>;
  // a pílula de De fora da fila, ao lado do título (só quando há PR de fora)
  extra?: ReactNode;
  // a linha de quando não há nada (depende de a primeira checagem já ter terminado)
  vazio: string;
  // a primeira checagem está em curso: a linha de vazio ganha o spinner
  checando?: boolean;
  // as sessões que sumiram sem resultado, por chave do PR
  falhas?: ReadonlyMap<string, Falha & { motivo: string }>;
  // os PRs com o Revisar clicado e a sessão ainda não aberta, com a hora do clique
  iniciadas?: ReadonlyMap<string, number>;
  controle: ControleDeAcoes;
}

const NENHUMA: ReadonlyMap<string, never> = new Map<string, never>();

// ok: informação neutra (espera o clique, espera vaga); aviso e falha: o que segura o PR
const ICONE_DO_AVISO = { ok: Info, aviso: TriangleAlert, falha: CircleX } as const;

// O que segura o PR (ou o que ele espera), numa frase só, com o ícone do tipo antes.
function AvisoDaFila({ texto, tom = 'ok' }: { texto: string; tom?: 'ok' | 'aviso' | 'falha' }) {
  const Icone = ICONE_DO_AVISO[tom];
  return (
    <p className={estilos.avisoDaFila} data-tom={tom}>
      <Icone aria-hidden="true" />
      <span>{texto}</span>
    </p>
  );
}

function CartaoDaFila({ pr, posicao, parada, conflito, manual, retentativa, falha, iniciadaEm, controle }: {
  pr: ItemDaFila;
  posicao: number;
  parada?: Estacionado;
  conflito: boolean;
  manual: boolean;
  retentativa?: Retentativa;
  falha?: Falha & { motivo: string };
  iniciadaEm?: number;
  controle: ControleDeAcoes;
}) {
  const nome = nomeDoPr(pr.key);
  const base = { alvo: pr.key, nome };
  // um sinal por estado: a parada e o conflito estão na frase de baixo, sem chip repetindo; só o
  // rascunho, que não tem frase, ganha marca
  const marcas = pr.isDraft ? <Chip pequeno>rascunho</Chip> : undefined;
  const comum = {
    chave: pr.key, url: pr.url, autor: pr.author, titulo: pr.title || nome, marcas, linha: true,
    contexto: contextoDaFila(pr) ? [{ icone: <Clock aria-hidden="true" />, texto: contextoDaFila(pr) }] : [],
    inicio: <span aria-hidden="true">{posicao}º</span>,
  };
  const github = <AbrirNoGitHub icone chave={pr.key} url={pr.url} />;

  if (iniciadaEm !== undefined) {
    return (
      <Cartao {...comum} tom="rodando" estado="iniciando a revisão" botoes={<>{github}<BotaoOcupado texto="Revisando" de={nome} chave={pr.key} /></>}>
        <FaixaIniciando desde={iniciadaEm} de={nome} />
      </Cartao>
    );
  }
  if (falha) {
    return (
      <Cartao
        {...comum}
        tom="falha"
        estado="a última sessão terminou sem resultado"
        pilulas={pilulasDaFalha(falha.etapa)}
        botoes={(
          <>
            {github}
            <AcoesDoItem
              pequeno
              botoes={[{ acao: { ...base, tipo: 'ignorar', chave: pr.key }, fantasma: true }, { acao: { ...base, tipo: 'revisar', url: pr.url, falhou: true }, fantasma: posicao !== 1 }]}
              controle={controle}
            />
          </>
        )}
      >
        <Faixa
          andamento={andamentoDaFalha(falha.etapa, falha.motivo)}
          de={nome}
          tempo={falha.inicio ? tempoDecorrido(falha.fimNoMotor - falha.inicio) : ''}
        />
      </Cartao>
    );
  }
  const espera = { parada: parada ? textoDoEstacionado(parada) : undefined, conflito, manual, retentativa };
  const texto = textoDaFila(posicao, espera);
  // o único botão cheio da Fila: o do 1º, quando nada o segura (o "só no clique" não segura: é
  // justamente o clique que ele espera)
  const seguro = Boolean(espera.parada || espera.conflito || espera.retentativa);
  const destaque = posicao === 1 && !seguro;
  // Uma linha só: a posição, o PR e as ações à direita. O rodapé aparece só quando há algo
  // segurando o PR (seguir na vez dele é o normal, e a posição já diz isso).
  return (
    <Cartao
      {...comum}
      tom="fila"
      estado={`${posicao}º na fila`}
      botoes={(
        <>
          {github}
          <AcoesDoItem
            pequeno
            botoes={[{ acao: { ...base, tipo: 'ignorar', chave: pr.key }, fantasma: true }, { acao: { ...base, tipo: 'revisar', url: pr.url }, fantasma: !destaque }]}
            controle={controle}
          />
        </>
      )}
    >
      {texto ? <AvisoDaFila texto={texto} tom={seguro ? tomDaFila(espera) : 'ok'} /> : null}
    </Cartao>
  );
}

export const Fila = memo(function Fila({
  fila, emEspera, detalhes, estacionados, inicioAutomatico, emConflito, emRetentativa, extra, vazio, checando, falhas = NENHUMA, iniciadas = NENHUMA, controle,
}: Props) {
  // o PR que sai da fila (foi para a revisão, saiu de cena) fica um instante saindo
  const filaComSaida = useComSaida(fila, (pr) => pr.key);
  if (!fila.length && !emEspera.length) {
    return (
      <Secao titulo="Fila" icone={<ListOrdered />} extra={extra}>
        <p className={ui.vazio}>{checando ? <><Spinner tamanho="p" /> </> : null}{vazio}</p>
      </Secao>
    );
  }
  return (
    <Secao titulo="Fila" icone={<ListOrdered />} extra={extra} contagem={{ n: fila.length + emEspera.length, rotulo: fila.length + emEspera.length === 1 ? 'PR na fila' : 'PRs na fila' }}>
      <div className={estilos.linhas}>
        {filaComSaida.map(({ item: pr, saindo }, i) => (
          <SaindoDaLista.Provider key={pr.key} value={saindo}>
          <CartaoDaFila
            pr={pr}
            posicao={i + 1}
            parada={de(estacionados, pr.key)}
            conflito={de(emConflito, pr.key) !== undefined}
            manual={de(inicioAutomatico, pr.key) === false}
            retentativa={de(emRetentativa, pr.key)}
            falha={falhas.get(pr.key)}
            iniciadaEm={iniciadas.get(pr.key)}
            controle={controle}
          />
          </SaindoDaLista.Provider>
        ))}
        {emEspera.map((pr) => {
          const nome = nomeDoPr(pr.key);
          // já saiu da fila e espera vaga de execução: sem botão (um segundo disparo abriria duas
          // revisões do mesmo commit), com a ampulheta na coluna da esquerda e o motivo embaixo,
          // dito uma vez só (a meta não repete "esperando vaga")
          return (
            <Cartao
              key={`espera:${pr.key}`}
              linha
              tom="fila"
              chave={pr.key}
              url={pr.url}
              autor={pr.author}
              titulo={pr.title || nome}
              contexto=""
              estado="esperando vaga de execução"
              inicio={<Hourglass aria-hidden="true" />}
              tomDoInicio="aviso"
              botoes={<AbrirNoGitHub icone chave={pr.key} url={pr.url} />}
            >
              <AvisoDaFila texto={textoDaEspera(de(detalhes, pr.key))} />
            </Cartao>
          );
        })}
      </div>
    </Secao>
  );
});
