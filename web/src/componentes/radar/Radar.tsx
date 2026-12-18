'use client';

// A tela Radar: o que o revisor autônomo está fazendo agora. No topo, o "Checar agora" (ícone) e o
// "Revisar um PR", que é o principal e fica à direita (sem subtítulo: as seções já trazem as
// contagens); depois "Em análise", "Fila", "Revisadas hoje" e os ignorados
// desta aba. Não há mesa: o front não aprova, não pede mudanças e não pula pendência. As
// pendências (`decisions.pending`) viram uma linha só, "N sem nada postado", com o link para o
// Histórico, que mostra cada uma; com pendência a tela não diz "Tudo revisado". A tela não recalcula regra do motor e não muda nada por conta própria depois
// de um POST: quem muda a tela é o snapshot que chega pelo fluxo.
//
// Cada chave do snapshot é lida por um seletor próprio, e as seções são `memo`: a seção só é
// redesenhada quando a fatia dela muda de referência. Uma linha nova de feed troca só
// `activity`, e não redesenha a fila nem as postadas.
import { OctagonAlert, TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { useId, useMemo, type ReactNode } from 'react';
import { Simbolo } from '@/componentes/Logo';
import { Esqueleto, Pagina, SetaDeAbrir, Spinner, ui } from '@/componentes/ui';
import type { App } from '@/estado/app';
import { app as appDoNavegador, useApp } from '@/estado/instancia';
import { avisosDoMotor, chavesAusentes, fatiarFila, textoDaChecagem, textoDaChecagemEmCurso, textoDaFilaVazia, textoDasPendencias, textoDoPrimeiroUso, textoDoTudoEmDia, type AvisoDoMotor } from '@/radar/fatias';
import { ChecarAgora } from './ChecarAgora';
import { PainelDeFora, PilulaDeFora, usePainelDeFora } from './DeFora';
import { EmAnalise } from './EmAnalise';
import { Fila } from './Fila';
import { Ignorados } from './Ignorados';
import { PostadasHoje } from './PostadasHoje';
import { AnuncioDaTela } from './AnuncioDaTela';
import { RevisarUmPr } from './RevisarUmPr';
import { useAcoes } from './useAcoes';
import { useDesvio } from './useDesvio';
import { useFalhas } from './useFalhas';
import { useIniciadas } from './useIniciadas';
import estilos from './Radar.module.css';

interface Props {
  // existe para o teste trocar a instância
  app?: App;
}

// Listas vazias de referência fixa, para a chave ausente não virar lista nova a cada desenho.
const NENHUM: readonly never[] = Object.freeze([]);
const SEM_FEEDS = Object.freeze({});

// O que diferencia erro de informação não é só a cor: o ícone diz o tipo à vista, e o rótulo
// ("Erro:", "Aviso:") fica para o leitor de tela.
const ROTULO_DO_AVISO = { erro: 'Erro:', info: 'Aviso:' } as const;

// Um aviso do motor. O primeiro (o mais grave) é o alerta de fundo cheio; os outros vêm logo
// abaixo como nota discreta, para dois fundos cheios não brigarem no topo da tela.
function AvisoDoTopo({ aviso, principal }: { aviso: AvisoDoMotor; principal: boolean }) {
  const Icone = aviso.tom === 'erro' ? OctagonAlert : TriangleAlert;
  const classe = principal ? `${ui.alerta} ${estilos.alertaDoMotor}` : `${ui.nota} ${estilos.notaDoMotor}`;
  return (
    <li className={classe} data-tom={principal ? (aviso.tom === 'erro' ? 'erro' : 'aviso') : aviso.tom}>
      <Icone aria-hidden="true" />
      <span className={estilos.textoDoAviso}>
        <span><strong className={ui.soLeitor}>{ROTULO_DO_AVISO[aviso.tom]} </strong>{aviso.texto}</span>
        {aviso.detalhe ? (
          <details className={estilos.detalheDoAviso}>
            <summary>Ver o erro técnico<SetaDeAbrir /></summary>
            <code>{aviso.detalhe}</code>
          </details>
        ) : null}
      </span>
    </li>
  );
}

export function Radar({ app = appDoNavegador }: Props) {
  const temEstado = useApp((e) => e.snapshot !== null, app);
  const status = useApp((e) => e.snapshot?.status, app);
  const erro = useApp((e) => e.snapshot?.error, app);
  const conta = useApp((e) => e.snapshot?.account, app);
  const ultimaChecagem = useApp((e) => e.snapshot?.lastCheckAt, app);
  const proximaChecagem = useApp((e) => e.snapshot?.nextCheckAt, app);
  const checagem = useApp((e) => e.snapshot?.checagem, app);
  const buscasPausadas = useApp((e) => e.snapshot?.buscasPausadas, app);
  const decisoes = useApp((e) => e.snapshot?.decisions, app);
  const sessoes = useApp((e) => e.snapshot?.activeSessions, app);
  const feeds = useApp((e) => e.snapshot?.activity, app);
  const filaDoMotor = useApp((e) => e.snapshot?.queue, app);
  const emEsperaDoMotor = useApp((e) => e.snapshot?.headlessWaitingPrs, app);
  const detalhes = useApp((e) => e.snapshot?.headlessWaitingDetails, app);
  const estacionados = useApp((e) => e.snapshot?.parked, app);
  const inicioAutomatico = useApp((e) => e.snapshot?.inicioAutomatico, app);
  const emConflito = useApp((e) => e.snapshot?.esperaConflito, app);
  const deFora = useApp((e) => e.snapshot?.deFora, app);
  const emRetentativa = useApp((e) => e.snapshot?.emRetentativa, app);
  const recados = useApp((e) => e.recados, app);
  // a diferença entre o relógio do navegador e o do motor, medida a cada retrato
  const desvio = useDesvio(useApp((e) => e.snapshot?.agora, app));

  const { controle: controleDasAcoes, resultado, ignorados, regiao } = useAcoes(app.cliente);
  const idDoTudoEmDia = useId();
  // o painel De fora da fila: aberto pela pílula ao lado do título da Fila
  const painelDeFora = usePainelDeFora();
  const nDeFora = deFora?.length ?? 0;
  // a pílula vai à Fila, que é memo: o elemento só muda quando o número ou o estado do painel muda
  const { abrir: abrirDeFora, aberto: deForaAberto } = painelDeFora;
  const pilulaDeFora = useMemo(() => <PilulaDeFora n={nDeFora} aoAbrir={abrirDeFora} aberto={deForaAberto} />, [nDeFora, abrirDeFora, deForaAberto]);

  const { fila, emEspera } = useMemo(
    () => fatiarFila(filaDoMotor ?? NENHUM, emEsperaDoMotor ?? NENHUM, sessoes ?? NENHUM, deFora ?? NENHUM),
    [filaDoMotor, emEsperaDoMotor, sessoes, deFora],
  );
  // o clique em Revisar vira "Iniciando a revisão." na hora, antes do motor
  const { iniciadas, controle } = useIniciadas(controleDasAcoes, sessoes ?? NENHUM, emEspera);
  // a sessão que some sem resultado: no cartão da fila quando o PR está nela, senão em Em análise
  const chavesDaFila = useMemo(() => new Set((filaDoMotor ?? NENHUM).map((pr) => pr.key)), [filaDoMotor]);
  const { falhas } = useFalhas({
    sessoes: sessoes ?? NENHUM, feeds: feeds ?? SEM_FEEDS, pendentes: decisoes?.pending ?? NENHUM, resolvidas: decisoes?.resolved ?? NENHUM, estacionados, desvio, fila: chavesDaFila,
  });
  const { falhasDaFila, falhasSoltas } = useMemo(() => {
    const naFila = new Set(fila.map((pr) => pr.key));
    const daFila = new Map(falhas.filter((f) => naFila.has(f.chave)).map((f) => [f.chave, f] as const));
    return { falhasDaFila: daFila, falhasSoltas: falhas.filter((f) => !naFila.has(f.chave) && !emEspera.some((pr) => pr.key === f.chave)) };
  }, [falhas, fila, emEspera]);
  // o PR que voltou para a fila não é mais um ignorado
  const ignoradosFora = useMemo(
    () => ignorados.filter((i) => !(filaDoMotor ?? NENHUM).some((pr) => pr.key === i.chave)),
    [ignorados, filaDoMotor],
  );

  const doTopo = { status, error: erro, account: conta, lastCheckAt: ultimaChecagem, nextCheckAt: proximaChecagem, checagem, buscasPausadas };
  const ausentes = temEstado ? chavesAusentes({ activeSessions: sessoes, queue: filaDoMotor, decisions: decisoes }) : [];
  // os erros primeiro (o mais grave vira o alerta de fundo cheio), depois os avisos
  const avisos: AvisoDoMotor[] = temEstado ? [
    ...avisosDoMotor(doTopo),
    ...(ausentes.length ? [{ tom: 'erro' as const, texto: `O estado do motor chegou sem ${ausentes.join(', ')}, ou com forma inesperada: a seção aparece vazia até o próximo estado.` }] : []),
  ].sort((a, b) => Number(a.tom !== 'erro') - Number(b.tom !== 'erro')) : [];
  // um erro do motor pede a checagem: o Checar agora do cabeçalho ganha o texto
  const pedeChecagem = avisos.some((a) => a.tom === 'erro');
  const emAnalise = sessoes?.length ?? 0;
  const naFila = fila.length + emEspera.length;
  const pendentes = decisoes?.pending.length ?? 0;
  // Tudo em dia: a primeira checagem já terminou, o estado chegou inteiro e não há nada em
  // análise, na fila nem guardado sem publicar.
  const tudoEmDia = temEstado && !ausentes.length && Boolean(ultimaChecagem) && emAnalise === 0 && naFila === 0 && pendentes === 0 && !falhasSoltas.length;
  // "Hoje" é lido quando a próxima checagem muda: a tela não tem relógio próprio.
  // Primeiro uso: nada revisado ainda (nenhuma postada no retrato). Aí a tela não diz "Tudo
  // revisado": diz o que fazer.
  const primeiroUso = (decisoes?.resolved.length ?? 0) === 0;
  const fraseDoTudoEmDia = useMemo(
    () => (primeiroUso ? textoDoPrimeiroUso({ nextCheckAt: proximaChecagem }) : textoDoTudoEmDia({ nextCheckAt: proximaChecagem })),
    [proximaChecagem, primeiroUso],
  );
  const tituloDoTudoEmDia = primeiroUso ? 'Nenhum PR revisado ainda' : 'Tudo revisado';
  const acoesDoTopo: ReactNode = temEstado ? (
    <>
      <ChecarAgora checagem={textoDaChecagem(doTopo)} controle={controle} comTexto={pedeChecagem} />
      <RevisarUmPr controle={controle} />
    </>
  ) : undefined;
  const elementoDaFila = (
    <Fila
      fila={fila}
      emEspera={emEspera}
      detalhes={detalhes}
      estacionados={estacionados}
      inicioAutomatico={inicioAutomatico}
      emConflito={emConflito}
      emRetentativa={emRetentativa}
      extra={pilulaDeFora}
      vazio={textoDaFilaVazia(doTopo)}
      checando={status === 'checking' && !ultimaChecagem}
      falhas={falhasDaFila}
      iniciadas={iniciadas}
      controle={controle}
    />
  );
  // O anúncio discreto das ações: dentro do painel De fora enquanto ele está aberto (o modal
  // esconde o resto da página do leitor de tela), no pé da página fora dele. Some sozinho.
  const regiaoDeResultado = <AnuncioDaTela regiao={regiao} resultado={resultado} recados={recados} />;
  const painelAberto = temEstado && painelDeFora.aberto;

  return (
    <Pagina
      titulo="Radar"
      acoes={acoesDoTopo}
    >
      {temEstado ? (
        <>
          {avisos.length ? (
            <ul className={`${ui.lista} ${estilos.semMarcador}`} aria-label="Avisos do motor">
              {avisos.map((aviso, i) => <AvisoDoTopo key={aviso.texto} aviso={aviso} principal={i === 0} />)}
            </ul>
          ) : null}

          {/* a checagem em curso, com a contagem do motor; sem região viva: muda a cada segundo */}
          {status === 'checking' && checagem ? (
            <p className={`${ui.mini} ${estilos.checagemEmCurso}`}>
              <Spinner tamanho="p" />
              <span>{textoDaChecagemEmCurso(checagem)}</span>
            </p>
          ) : null}

          {pendentes > 0 ? (
            <p className={`${ui.nota} ${estilos.pendentes}`}>
              <span>{textoDasPendencias(pendentes)}</span>
              <Link className={ui.link} href="/historico">Ver no Histórico</Link>
            </p>
          ) : null}

          {tudoEmDia ? (
            <>
              <section className={`${ui.cartao} ${estilos.tudoEmDia}`} aria-labelledby={idDoTudoEmDia}>
                <Simbolo />
                <h2 id={idDoTudoEmDia} className={estilos.tituloDoTudoEmDia}>{tituloDoTudoEmDia}</h2>
                <p className={ui.mini}>{fraseDoTudoEmDia}</p>
              </section>
              {/* com PR de fora, a Fila vazia fica, com a pílula: é por ela que o painel abre */}
              {nDeFora ? elementoDaFila : null}
            </>
          ) : (
            <>
              <EmAnalise
                sessoes={sessoes ?? NENHUM}
                feeds={feeds ?? SEM_FEEDS}
                falhas={falhasSoltas}
                iniciadas={iniciadas}
                desvio={desvio}
                controle={controle}
              />
              {elementoDaFila}
            </>
          )}
          <PostadasHoje resolvidas={decisoes?.resolved ?? NENHUM} cliente={app.cliente} controle={controle} iniciadas={iniciadas} />
          <Ignorados ignorados={ignoradosFora} controle={controle} />
          <PainelDeFora
            itens={deFora ?? NENHUM}
            aberto={painelDeFora.aberto}
            aoFechar={painelDeFora.fechar}
            controle={controle}
            resultado={painelAberto ? regiaoDeResultado : undefined}
          />
        </>
      ) : (
        <Esqueleto texto="Carregando o estado do motor." linhas={3} bloco />
      )}

      {painelAberto ? null : regiaoDeResultado}
    </Pagina>
  );
}
