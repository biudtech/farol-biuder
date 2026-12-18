'use client';

// "Cada sessão" (redesenho, lote 5; lista agrupada no padrão do Radar desde 16/12/2026): uma página
// de GET /api/usage, uma linha por operação (o Cartao em linha, com o ícone do desfecho à esquerda,
// o custo e o desfecho à direita), cuja gaveta abre com os tokens por tipo, o tempo por etapa, as
// tentativas, os arquivos lidos e o card. Quem
// busca, filtra e pagina é o motor. A linha mostra a tentativa mais recente da operação (os campos
// de topo que o motor manda); a operação com retomada diz quantas tentativas teve e, aberta,
// mostra cada uma com o custo e os tokens dela: nada é somado entre tentativas. "Baixar CSV" pede
// o mesmo recorte em `formato=csv`, pelo cliente (que leva o Bearer, ou passa pelo portão).
import Link from 'next/link';
import { Ban, CircleCheck, CircleDashed, CircleX, Clock, Cpu, Download, Info, ListOrdered, OctagonAlert, RotateCw, Timer, TriangleAlert } from 'lucide-react';
import { memo, useState, type ReactNode, type RefObject } from 'react';
import { CABECALHOS_DO_CSV, lerCsvDoConsumo, type Operacao, type PaginaDoDiario } from '@/contratos/consumo';
import { caminhoDoCsv, mensagemDaFalha, nomeDoCsv, type Consulta } from '@/consumo/consulta';
import { dolar, duracao, inteiro, rotuloDoDesfecho, rotuloDoGatilho, rotuloDoModelo, rotuloDoTipo, textoDoCusto, tokensCurtos, urlDoPr } from '@/consumo/formato';
import { barrasDasEtapas, partesDosTokens, somaDosTokens, textoDasTentativas } from '@/consumo/sessao';
import { dataComAno } from '@/radar/formato';
import type { Cliente } from '@/transporte/cliente';
import { Cartao } from '../cartao/Cartao';
import { Botao, Chip, Dica, ui, type Tom } from '../ui';
import { BarraHorizontal } from './Quebras';
import { Titulo } from './Titulo';
import estilos from './Consumo.module.css';

const BOM = '﻿';

// Entrega o texto ao navegador como arquivo. A leitura do texto tira a marca de ordem de bytes que
// o motor põe no começo (para a planilha não trocar os acentos), e ela volta aqui.
function baixar(texto: string, nome: string): void {
  const url = URL.createObjectURL(new Blob([texto.startsWith(BOM) ? texto : BOM + texto], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = nome;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

// `esperando`: a tela carrega um pedido novo, e o recorte na tela ainda não é o do endereço. O
// botão espera junto, para o arquivo não sair de um recorte que a pessoa não está vendo.
export function BaixarCsv({ cliente, consulta, esperando = false }: { cliente: Pick<Cliente, 'get'>; consulta: Consulta; esperando?: boolean }) {
  const [baixando, setBaixando] = useState(false);
  const [erro, setErro] = useState('');
  async function pedir() {
    if (baixando) return;
    setBaixando(true);
    setErro('');
    const r = await cliente.get(caminhoDoCsv(consulta), lerCsvDoConsumo, { texto: true, cabecalhos: CABECALHOS_DO_CSV });
    setBaixando(false);
    // O nome é o do Content-Disposition do motor. nomeDoCsv é só a reserva para quando o cabeçalho
    // não chega: o motor em outra origem não o expõe (o CORS dele não tem Expose-Headers), e aí o
    // navegador o esconde. Pelo portão, na mesma origem, ele chega.
    if (r.ok) {
      const lido = r.dados;
      if (lido.ok) baixar(lido.csv, lido.nome ?? nomeDoCsv());
      else setErro(`o motor não entregou o arquivo. O que ele disse: ${lido.motivo}`);
    } else if (r.falha !== 'cancelado') setErro(mensagemDaFalha(r) || 'O arquivo não foi baixado.');
  }
  return (
    <>
      <Botao fantasma pequeno ocupado={baixando ? 'Baixando…' : false} disabled={esperando} aria-label="Baixar CSV deste recorte" onClick={() => { void pedir(); }}>
        <Download aria-hidden="true" className={estilos.iconeDoBotao} />Baixar CSV
      </Botao>
      {erro ? <p className={ui.alerta} data-tom="erro" role="alert"><OctagonAlert aria-hidden="true" /><span><strong>Erro:</strong> {erro}</span></p> : null}
    </>
  );
}

// o desfecho como pílula, com o tom
function tomDoDesfecho(status: string | undefined): Tom {
  if (status === 'ok') return 'ok';
  if (status === 'erro' || status === 'interrompida' || status === 'parcial') return 'ruim';
  if (status === 'cancelada' || status === 'descartada') return 'aviso';
  return 'neutro';
}

// o ícone da coluna da esquerda e o tom dele, pelo desfecho (o texto está no chip)
const INICIO: Record<Tom, { icone: ReactNode; tom?: 'ok' | 'falha' | 'aviso' }> = {
  ok: { icone: <CircleCheck aria-hidden="true" />, tom: 'ok' },
  ruim: { icone: <CircleX aria-hidden="true" />, tom: 'falha' },
  aviso: { icone: <Ban aria-hidden="true" />, tom: 'aviso' },
  neutro: { icone: <CircleDashed aria-hidden="true" /> },
  marca: { icone: <CircleDashed aria-hidden="true" /> },
};
const TOM_DO_CARTAO = { ok: 'ok', ruim: 'falha', aviso: 'aviso', neutro: 'fila', marca: 'fila' } as const;

// O desfecho curto da pílula; a frase inteira (rotuloDoDesfecho) fica no nome dela e na linha aberta.
const DESFECHO_CURTO: Record<string, string> = { parcial: 'Parcial', interrompida: 'Interrompida', descartada: 'Descartada' };

function desfechoCurto(status: string | undefined): string {
  return status !== undefined && Object.hasOwn(DESFECHO_CURTO, status) ? DESFECHO_CURTO[status] as string : rotuloDoDesfecho(status);
}

function tipoDa(op: Operacao): string {
  return op.gatilho !== undefined ? rotuloDoGatilho(op.gatilho) : rotuloDoTipo(op.kind);
}

function modeloEPerfil(op: Operacao, rotuloDoPerfil: (id: string) => string): string {
  return op.profile ? `${rotuloDoModelo(op.model)} · ${rotuloDoPerfil(op.profile)}` : rotuloDoModelo(op.model);
}

// Quantas fatias da barra de tokens levam cor: as duas maiores, em azul e em cinza escuro; as outras
// ficam no trilho e aparecem só em texto, sem marca (cinco cores próximas não se distinguem).
const FATIAS_COM_COR = 2;

// O que a gaveta da linha mostra: em cima, os tokens e o tempo de cada etapa; embaixo, os dados da
// sessão em pares de rótulo e valor, as tentativas em linhas e as ações no rodapé, à direita.
function DetalheDaSessao({ op, modeloEPerfil: modelo }: { op: Operacao; modeloEPerfil: string }) {
  const partes = partesDosTokens(op);
  const etapas = op.etapas ? barrasDasEtapas(op.etapas) : [];
  // onde cada faixa começa: a soma das fatias anteriores da mesma tentativa
  const faixas: Array<{ chave: string; x: number; largura: number }> = [];
  for (const p of partes.slice(0, FATIAS_COM_COR)) faixas.push({ chave: p.chave, x: (faixas.at(-1)?.x ?? 0) + (faixas.at(-1)?.largura ?? 0), largura: p.fracao });
  const ref = op.pr ?? op.ref;
  const url = urlDoPr(op.pr) ?? urlDoPr(op.ref);
  const pares: Array<[string, string]> = [
    ['Modelo e perfil', modelo],
    // com mais de uma, o número; cada uma vem embaixo, em linhas
    ['Tentativas', op.attempts.length > 1 ? inteiro(op.attempts.length) : textoDasTentativas(op.attempts)],
    ['Arquivos lidos', op.arquivosLidos === undefined ? 'o motor não informou' : inteiro(op.arquivosLidos)],
    ['Card', op.card ?? 'nenhum card lido'],
    ['Autor do PR', op.author ?? 'não informado'],
    ['Desfecho', rotuloDoDesfecho(op.status)],
  ];
  return (
    <div className={estilos.gavetaDaSessao}>
      <div className={estilos.blocosDaSessao}>
        <div className={estilos.blocoDaSessao}>
          <div className={estilos.cabecaDoBloco}>
            <h4 className={estilos.tituloDoBlocoDaSessao}>Para onde foram os tokens{op.attempts.length > 1 ? ' (última tentativa)' : ''}</h4>
            {partes.length ? (
              <Dica aoToque rotulo={`O custo é o da sessão inteira, ${textoDoCusto(op)}: o motor não tem preço por tipo de token.`}>
                <button type="button" className={estilos.botaoDaDica} aria-label="Sobre os tokens">
                  <Info aria-hidden="true" />
                </button>
              </Dica>
            ) : null}
          </div>
          {partes.length ? (
            <>
              <span className={estilos.faixas} aria-hidden="true">
                <svg viewBox="0 0 100 10" preserveAspectRatio="none" focusable="false">
                  {faixas.map((f, i) => (f.largura > 0 ? <rect key={f.chave} className={estilos.faixa} data-ordem={i} x={f.x} y={0} width={f.largura} height={10} /> : null))}
                </svg>
              </span>
              <ul className={estilos.partes}>
                {partes.map((p, i) => (
                  <li key={p.chave} className={estilos.parte}>
                    <span className={estilos.marca} data-ordem={i < FATIAS_COM_COR ? i : undefined} aria-hidden="true" />
                    <span>{p.nome}</span>
                    <b>{inteiro(p.valor)}</b>
                  </li>
                ))}
              </ul>
            </>
          ) : <p className={ui.mini}>O motor não mandou os tokens desta sessão.</p>}
        </div>
        <div className={estilos.blocoDaSessao}>
          <h4 className={estilos.tituloDoBlocoDaSessao}>Tempo em cada etapa</h4>
          {etapas.length ? etapas.map((e) => (
            <div key={e.id} className={estilos.etapa}>
              <span>{e.nome}</span>
              <BarraHorizontal fina tom={e.fracao === 100 ? 'destaque' : 'neutro'} fracao={e.fracao} />
              <span>{e.tempo}</span>
            </div>
          )) : <p className={ui.mini}>Sem etapas: a rodada ainda não decidiu, ou a sessão não é de revisão.</p>}
        </div>
      </div>
      <div className={estilos.blocoDaSessao}>
        <h4 className={estilos.tituloDoBlocoDaSessao}>A sessão</h4>
        <dl className={estilos.paresDaSessao}>
          {pares.map(([rotulo, valor]) => (
            <div key={rotulo} className={estilos.parDaSessao}>
              <dt>{rotulo}<span className={ui.soLeitor}>: </span></dt>
              <dd>{valor}</dd>
            </div>
          ))}
        </dl>
        {op.attempts.length > 1 ? (
          <ol className={estilos.tentativas} aria-label="Cada tentativa">
            {op.attempts.map((t, i) => (
              <li key={`${t.at}-${i}`} className={estilos.tentativa}>
                <span className={estilos.numeroDaTentativa}>Tentativa {i + 1}</span>
                <span>{dataComAno(t.at) || 'sem data'} · {rotuloDoDesfecho(t.status)}</span>
                <span className={estilos.custoDaTentativa}>{textoDoCusto(t)} · {tokensCurtos(somaDosTokens(t))} tokens</span>
              </li>
            ))}
          </ol>
        ) : null}
      </div>
      {ref || url ? (
        <div className={estilos.links}>
          {ref ? <Link className={`${ui.botao} ${ui.fantasma} ${ui.pequeno}`} href={`/historico?q=${encodeURIComponent(ref)}`}>Ver no Histórico</Link> : null}
          {url ? <a className={`${ui.botao} ${ui.fantasma} ${ui.pequeno}`} href={url} target="_blank" rel="noopener noreferrer">Abrir o PR</a> : null}
        </div>
      ) : null}
    </div>
  );
}

// Uma operação: o tipo (pelo gatilho) como título, a chave do PR, a hora, o modelo e a duração na
// meta; o custo, os tokens e o desfecho à direita; o detalhe na gaveta.
function LinhaDaSessao({ op, rotuloDoPerfil }: { op: Operacao; rotuloDoPerfil(id: string): string }) {
  // o custo curto à direita; "calculado pelo motor" e a origem crua descem para a linha de baixo
  const custoCurto = op.costSource === 'desconhecido' || op.costSource === 'sem-base' || op.costUsd === undefined ? textoDoCusto(op) : dolar(op.costUsd);
  const apoioDoCusto = [op.costSource === 'estimado' ? 'calculado' : '', `${tokensCurtos(somaDosTokens(op))} tokens`].filter(Boolean).join(' · ');
  const tom = tomDoDesfecho(op.status);
  const ref = op.ref ?? op.pr;
  const quando = dataComAno(op.at) || 'Sem data registrada';
  const meta = [
    { icone: <Clock aria-hidden="true" />, texto: quando },
    { icone: <Cpu aria-hidden="true" />, texto: rotuloDoModelo(op.model) },
    { icone: <Timer aria-hidden="true" />, texto: duracao(op.duracaoMs) },
    ...(op.attempts.length > 1 ? [{ icone: <RotateCw aria-hidden="true" />, texto: `${op.attempts.length} tentativas` }] : []),
  ];
  return (
    <Cartao
      linha
      expansivel
      tom={TOM_DO_CARTAO[tom]}
      chave={ref ?? 'Sem referência'}
      url={urlDoPr(op.pr) ?? urlDoPr(op.ref)}
      titulo={tipoDa(op)}
      contexto={meta}
      estado={`${rotuloDoDesfecho(op.status)}, ${quando}`}
      inicio={INICIO[tom].icone}
      tomDoInicio={INICIO[tom].tom}
      resumo={(
        <>
          <span className={estilos.custoDaLinha}>
            <b>{custoCurto}</b>
            <span>{apoioDoCusto}</span>
          </span>
          {/* o desfecho normal (Concluída) fica só no ícone e no nome da linha; o chip aparece
              quando foge disso (Erro, Interrompida, Cancelada...) */}
          {op.status === 'ok' ? null : <Chip pequeno tom={tom}>{desfechoCurto(op.status)}</Chip>}
        </>
      )}
    >
      <DetalheDaSessao op={op} modeloEPerfil={modeloEPerfil(op, rotuloDoPerfil)} />
    </Cartao>
  );
}

interface Props {
  diario: PaginaDoDiario;
  // a frase do vazio (com ou sem filtro)
  vazio: string;
  // uma carga está no ar: os botões esperam
  ocupado: boolean;
  aoIr(pagina: number): void;
  // o título da seção, que recebe o foco quando a página muda
  refDoTitulo: RefObject<HTMLHeadingElement | null>;
  // o botão de baixar, montado por quem tem o cliente
  baixar: ReactNode;
  // o nome do perfil do Claude pelo id
  rotuloDoPerfil(id: string): string;
}

export const Sessoes = memo(function Sessoes({ diario, vazio, ocupado, aoIr, refDoTitulo, baixar: botaoDeBaixar, rotuloDoPerfil }: Props) {
  // no motor a página começa em zero; na tela e no endereço, em um
  const pagina = diario.page + 1;
  const ir = (para: number) => {
    aoIr(para);
    // quem estava no pé da lista volta ao começo dela
    refDoTitulo.current?.focus();
  };
  return (
    <section className={estilos.bloco} aria-labelledby="consumo-sessoes">
      <Titulo
        id="consumo-sessoes"
        icone={<ListOrdered />}
        refDoTitulo={refDoTitulo}
        dica="Sessões do período, a mais recente primeiro. A hora é a do fim da última tentativa, no fuso deste navegador. Abra uma linha para ver os tokens, as etapas e as tentativas."
        extra={botaoDeBaixar}
      >
        Cada sessão
      </Titulo>
      {diario.descartados ? (
        <p className={ui.nota}><TriangleAlert aria-hidden="true" /><span>Atenção: {diario.descartados} operação(ões) desta página chegaram em formato que esta tela não lê e ficaram de fora.</span></p>
      ) : null}
      {diario.total === 0 ? <p className={ui.mini}>{vazio}</p> : null}
      {diario.rows.length ? (
        <div className={estilos.grupo} role="list" aria-label="Lista das sessões">
          {diario.rows.map((op) => (
            <div key={op.key} role="listitem">
              <LinhaDaSessao op={op} rotuloDoPerfil={rotuloDoPerfil} />
            </div>
          ))}
        </div>
      ) : null}
      {diario.total > 0 ? (
        <nav className={estilos.paginacao} aria-label="Páginas das sessões">
          <span>{inteiro(diario.total)} {diario.total === 1 ? 'operação' : 'operações'} · página {pagina} de {diario.pages}</span>
          <span className={estilos.botoesDaPagina}>
            <Botao pequeno fantasma disabled={ocupado || pagina <= 1} aria-label="Página anterior das sessões" onClick={() => ir(pagina - 1)}>Anterior</Botao>
            <Botao pequeno fantasma disabled={ocupado || pagina >= diario.pages} aria-label="Próxima página das sessões" onClick={() => ir(pagina + 1)}>Próxima</Botao>
          </span>
        </nav>
      ) : null}
    </section>
  );
});
