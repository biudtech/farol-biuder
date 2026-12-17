'use client';

// Três conceitos do cartão da revisão em andamento, para o dono votar. Dados fictícios e estáticos,
// com os tokens e os componentes do DS 1.0. Sem estilo em linha: a largura da barra é atributo do
// SVG. Este arquivo sai do código depois da escolha.
import { Badge, Button, Spinner } from '@biudtech/ui';
import { Check, Clock, Code, ExternalLink, FileCode, FolderDown, GitPullRequest, Send, ShieldCheck, Ticket, User } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { definirTema } from '@/tema/tema';
import estilos from './OpcoesDoCartao.module.css';

interface Sessao {
  titulo: string;
  repo: string;
  numero: number;
  autor: string;
  arquivos: number;
  card: string;
  pct: number;
  etapa: number;
  faz: string;
  arquivo: string;
  restante: string;
  decorrido: string;
}

const SESSOES: Sessao[] = [
  { titulo: 'Adiciona filtro por período no relatório de vendas', repo: 'api-pagamentos', numero: 157, autor: 'diego-mock', arquivos: 10, card: 'PAG-197', pct: 65, etapa: 2, faz: 'Lendo o código', arquivo: 'src/clientes/validar-cnpj.ts', restante: 'cerca de 5 min', decorrido: '6 min' },
  { titulo: 'Troca o envio de e-mail por fila assíncrona', repo: 'app-mobile', numero: 194, autor: 'gabi-teste', arquivos: 7, card: 'APP-234', pct: 32, etapa: 1, faz: 'Lendo o card no Jira', arquivo: '', restante: 'cerca de 10 min', decorrido: '1 min' },
];

const ETAPAS: Array<{ nome: string; icone: ReactNode }> = [
  { nome: 'Fontes', icone: <FolderDown aria-hidden="true" /> },
  { nome: 'Card', icone: <Ticket aria-hidden="true" /> },
  { nome: 'Código', icone: <Code aria-hidden="true" /> },
  { nome: 'Conferência', icone: <ShieldCheck aria-hidden="true" /> },
  { nome: 'Postagem', icone: <Send aria-hidden="true" /> },
];

function Barra({ pct, fina }: { pct: number; fina?: boolean }) {
  return (
    <span className={fina ? estilos.barraFina : estilos.barra} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      <svg viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true" focusable="false">
        <rect className={estilos.cheio} x={0} y={0} width={pct} height={10} />
      </svg>
    </span>
  );
}

function Meta({ icone, children }: { icone: ReactNode; children: ReactNode }) {
  return <span className={estilos.meta}>{icone}{children}</span>;
}

// A: o formato de hoje, com cada metadado num ícone e espaço no lugar dos pontos.
function OpcaoA({ s }: { s: Sessao }) {
  return (
    <article className={estilos.cartao}>
      <div className={estilos.topo}>
        <h3 className={estilos.titulo}>{s.titulo}</h3>
        <div className={estilos.acoes}>
          <Badge variant="info"><Spinner size="sm" label={null} />Revisando</Badge>
          <button type="button" className={estilos.icone} aria-label="Abrir no GitHub"><ExternalLink aria-hidden="true" /></button>
        </div>
      </div>
      <div className={estilos.metas}>
        <Meta icone={<GitPullRequest aria-hidden="true" />}>{s.repo} #{s.numero}</Meta>
        <Meta icone={<User aria-hidden="true" />}>{s.autor}</Meta>
        <Meta icone={<FileCode aria-hidden="true" />}>{s.arquivos} arquivos</Meta>
        <Meta icone={<Ticket aria-hidden="true" />}>{s.card}</Meta>
      </div>
      <div className={estilos.progresso}>
        <Barra pct={s.pct} />
        <span className={estilos.pct}>{s.pct}%</span>
      </div>
      <div className={estilos.rodape}>
        <span className={estilos.faz}><Code aria-hidden="true" />{s.faz}{s.arquivo ? <code>{s.arquivo}</code> : null}</span>
        <span className={estilos.lado}>
          <span className={estilos.tempo}><Clock aria-hidden="true" />termina em {s.restante}</span>
          <Button variant="ghost" size="sm">Cancelar</Button>
        </span>
      </div>
    </article>
  );
}

// B: as cinco etapas viram um passo a passo com ícones; o progresso se lê pelos passos.
function OpcaoB({ s }: { s: Sessao }) {
  return (
    <article className={estilos.cartao}>
      <div className={estilos.topo}>
        <div className={estilos.cabecaB}>
          <h3 className={estilos.titulo}>{s.titulo}</h3>
          <span className={estilos.sub}>{s.repo} #{s.numero} · {s.autor}</span>
        </div>
        <button type="button" className={estilos.icone} aria-label="Abrir no GitHub"><ExternalLink aria-hidden="true" /></button>
      </div>
      <ol className={estilos.passos}>
        {ETAPAS.map((e, i) => {
          const estado = i < s.etapa ? 'feita' : i === s.etapa ? 'agora' : 'falta';
          return (
            <li key={e.nome} className={estilos.passo} data-estado={estado} aria-current={estado === 'agora' ? 'step' : undefined}>
              <span className={estilos.bolinhaDoPasso}>{estado === 'feita' ? <Check aria-hidden="true" /> : e.icone}</span>
              <span className={estilos.nomeDoPasso}>{e.nome}</span>
            </li>
          );
        })}
      </ol>
      <div className={estilos.rodape}>
        <span className={estilos.faz}>{s.faz}{s.arquivo ? <code>{s.arquivo}</code> : null}</span>
        <span className={estilos.lado}>
          <span className={estilos.tempo}>{s.pct}% · termina em {s.restante}</span>
          <Button variant="ghost" size="sm">Cancelar</Button>
        </span>
      </div>
    </article>
  );
}

// C: uma linha por revisão, como as listas de deploy: ícone de estado, título, mini barra e tempo.
function OpcaoC({ sessoes }: { sessoes: Sessao[] }) {
  return (
    <div className={estilos.lista}>
      {sessoes.map((s) => (
        <article key={s.numero} className={estilos.linha}>
          <span className={estilos.estado}><Spinner size="md" label={null} /></span>
          <div className={estilos.corpoC}>
            <h3 className={estilos.tituloC}>{s.titulo}</h3>
            <span className={estilos.sub}>
              {s.repo} #{s.numero} · {s.autor} · <span className={estilos.agora}>{s.faz}</span>
            </span>
          </div>
          <div className={estilos.progressoC}>
            <Barra pct={s.pct} fina />
            <span className={estilos.pct}>{s.pct}%</span>
          </div>
          <span className={estilos.tempoC}>~{s.restante.replace('cerca de ', '')}</span>
          <Button variant="ghost" size="sm">Cancelar</Button>
          <button type="button" className={estilos.icone} aria-label="Abrir no GitHub"><ExternalLink aria-hidden="true" /></button>
        </article>
      ))}
    </div>
  );
}

function Opcao({ letra, nome, ideia, children }: { letra: string; nome: string; ideia: string; children: ReactNode }) {
  return (
    <section className={estilos.opcao} aria-labelledby={`opcao-${letra}`}>
      <header className={estilos.cabecaDaOpcao}>
        <span className={estilos.letra}>{letra}</span>
        <div>
          <h2 id={`opcao-${letra}`} className={estilos.nomeDaOpcao}>{nome}</h2>
          <p className={estilos.ideia}>{ideia}</p>
        </div>
      </header>
      {children}
    </section>
  );
}

export function OpcoesDoCartao() {
  // ?tema=dark ou ?tema=light: para os prints do protótipo nos dois temas
  useEffect(() => {
    const tema = new URLSearchParams(window.location.search).get('tema');
    if (tema === 'dark' || tema === 'light') definirTema(tema);
  }, []);
  return (
    <div className={estilos.pagina}>
      <h1 className={estilos.h1}>Cartão da revisão em andamento</h1>
      <p className={estilos.intro}>Três caminhos com os mesmos dados. Troque o tema no menu para ver no escuro e diga qual fica.</p>
      <Opcao letra="A" nome="Meta com ícones" ideia="O formato de hoje: cada informação ganha ícone e espaço no lugar dos pontos.">
        <div className={estilos.pilha}>{SESSOES.map((s) => <OpcaoA key={s.numero} s={s} />)}</div>
      </Opcao>
      <Opcao letra="B" nome="Etapas com ícones" ideia="As cinco etapas viram um passo a passo: dá para ver de longe onde a revisão está.">
        <div className={estilos.pilha}>{SESSOES.map((s) => <OpcaoB key={s.numero} s={s} />)}</div>
      </Opcao>
      <Opcao letra="C" nome="Linha compacta" ideia="Uma linha por revisão, como uma lista de deploys: mais revisões cabem na tela.">
        <OpcaoC sessoes={SESSOES} />
      </Opcao>
    </div>
  );
}
