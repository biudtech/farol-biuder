// As peças comuns das telas: uma linha por item, o detalhe sob demanda, estado por bolinha e chip
// com texto e um carregamento próprio para cada processo. Botão, chip, spinner e esqueleto são os
// do Design System 1.0 (@biudtech/ui); a página, a seção, a linha que abre, a bolinha e a barra
// do topo não têm par no DS e ficam aqui, com os tokens dele. Estilo só por classe: a CSP de
// produção recusa o atributo style escrito no HTML (src/proxy.ts).
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, Badge, Button, Skeleton, Spinner as SpinnerDoDs, Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@biudtech/ui';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useId, useState, type ReactElement, type ReactNode, type RefObject, type SyntheticEvent } from 'react';
import estilos from './ui.module.css';

export { estilos as ui };

export type Tom = 'ok' | 'aviso' | 'ruim' | 'neutro' | 'marca';

function classes(...nomes: Array<string | false | undefined | null>): string {
  return nomes.filter(Boolean).join(' ');
}

// ---------- setas ----------

// A seta de abrir e fechar, igual em todo o app: o chevron do lucide, de 20 px na cor de apoio, que
// gira meia volta quando o botão que a contém está com aria-expanded="true". O botão só de ícone usa
// a classe ui.botaoDeAbrir (círculo de 40 px sem borda, fundo só no hover).
export function SetaDeAbrir() {
  return <ChevronDown className={estilos.setaDeAbrir} aria-hidden="true" focusable="false" />;
}

// A seta de ir para outro lugar (abre um painel ou outra tela): o mesmo traço, sem girar.
export function SetaDeIr() {
  return <ChevronRight className={estilos.setaDeAbrir} aria-hidden="true" focusable="false" data-ir="frente" />;
}

// ---------- dica ----------

// A dica do botão só de ícone: o Tooltip do DS 1.0 (cápsula azul com seta, entra com o movimento
// dele, depois de 300 ms com o ponteiro parado ou no foco do teclado). O nome acessível continua no
// próprio botão; a dica é para quem enxerga. Leva o provedor junto, para valer em qualquer lugar.
//
// `aoToque` é para o botão que só informa (o (i) ao lado de um título): o Tooltip não abre no
// toque, e sem isto quem está no celular não tem como ler a explicação. Com ele o clique abre a
// dica, que fecha quando o foco sai, no toque fora dela, no Esc ou na rolagem. Não serve ao botão que faz algo.
export function Dica({ rotulo, aoToque = false, children }: { rotulo: string; aoToque?: boolean; children: ReactElement }) {
  const [aberta, setAberta] = useState(false);
  const id = useId();
  if (!aoToque) {
    return (
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>{children}</TooltipTrigger>
          <TooltipContent>{rotulo}</TooltipContent>
        </Tooltip>
      </TooltipProvider>
    );
  }
  // O Tooltip fecha no toque sobre o próprio gatilho, por dois caminhos (o pointerdown do gatilho e
  // o toque "fora" do balão). Os dois ficam seguros aqui: senão o segundo toque fecharia e reabriria
  // a dica, piscando.
  const doGatilho = (alvo: EventTarget | null): boolean => alvo instanceof Element && alvo.closest('[data-dica]')?.getAttribute('data-dica') === id;
  return (
    <TooltipProvider>
      <Tooltip open={aberta} onOpenChange={setAberta}>
        <TooltipTrigger
          asChild
          data-dica={id}
          onPointerDown={(evento) => { evento.preventDefault(); }}
          onClick={(evento) => { evento.preventDefault(); setAberta(true); }}
        >
          {children}
        </TooltipTrigger>
        <TooltipContent onPointerDownOutside={(evento) => { if (doGatilho(evento.target)) evento.preventDefault(); }}>{rotulo}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

// ---------- confirmação ----------

// A pergunta antes de uma ação que joga trabalho fora, apaga ou muda a política: o AlertDialog do
// DS 1.0, igual em todo o app (Radar, Histórico, Time e Sistema). Centrado no computador; no
// celular, uma folha de largura inteira presa embaixo. Esc e Voltar fecham sem enviar.
// O botão de confirmar é vermelho na ação destrutiva e o principal nas outras. O foco abre no
// Voltar (quem usa passa `voltar`) e quem abriu decide para onde ele volta.
interface PropsDaConfirmacao {
  aberta: boolean;
  titulo: string;
  texto: ReactNode;
  // o texto do botão de confirmar e o nome acessível dele
  confirmar: string;
  rotuloDoConfirmar: string;
  perigo?: boolean;
  voltar?: RefObject<HTMLButtonElement | null>;
  aoVoltar(): void;
  aoConfirmar(): void;
}

export function Confirmacao({ aberta, titulo, texto, confirmar, rotuloDoConfirmar, perigo = true, voltar, aoVoltar, aoConfirmar }: PropsDaConfirmacao) {
  const idDoTitulo = useId();
  const idDoTexto = useId();
  return (
    <AlertDialog open={aberta} onOpenChange={(abrir) => { if (!abrir) aoVoltar(); }}>
      {aberta ? (
        <AlertDialogContent className={estilos.popupDeConfirmacao} aria-labelledby={idDoTitulo} aria-describedby={idDoTexto}>
          <AlertDialogHeader>
            <AlertDialogTitle id={idDoTitulo} className={estilos.tituloDaConfirmacao}>{titulo}</AlertDialogTitle>
            <AlertDialogDescription id={idDoTexto}>{texto}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <button ref={voltar} type="button" className={classes(estilos.botao, estilos.fantasma)} onClick={aoVoltar}>Voltar</button>
            <button type="button" className={classes(estilos.botao, perigo ? estilos.perigo : estilos.primario)} aria-label={rotuloDoConfirmar} onClick={aoConfirmar}>
              {confirmar}
            </button>
          </AlertDialogFooter>
        </AlertDialogContent>
      ) : null}
    </AlertDialog>
  );
}

// ---------- página ----------

interface PropsDaPagina {
  titulo: ReactNode;
  sub?: ReactNode;
  acoes?: ReactNode;
  estreita?: boolean;
  tituloMenor?: boolean;
  // id do h1, para quem leva o foco ao título
  idDoTitulo?: string;
  children: ReactNode;
}

// O título da tela, a frase de resumo logo abaixo e as ações à direita.
export function Pagina({ titulo, sub, acoes, estreita, tituloMenor, idDoTitulo, children }: PropsDaPagina) {
  return (
    <div className={classes(estilos.pagina, estreita && estilos.paginaEstreita)}>
      <div className={estilos.cabecalho}>
        <div className={estilos.cabecalhoTexto}>
          <h1 className={classes(estilos.titulo, tituloMenor && estilos.tituloMenor)} id={idDoTitulo} tabIndex={idDoTitulo ? -1 : undefined}>{titulo}</h1>
          {sub ? <p className={estilos.sub}>{sub}</p> : null}
        </div>
        {acoes ? <div className={estilos.cabecalhoAcoes}>{acoes}</div> : null}
      </div>
      {children}
    </div>
  );
}

// O nível de um título de seção. O padrão é 2 (a seção da página); dentro de um cartão, o título
// fica abaixo do título do cartão.
export type NivelDoTitulo = 2 | 3 | 4 | 5 | 6;

export function TituloDeNivel({ nivel, className, id, children }: { nivel: NivelDoTitulo; className?: string; id?: string; children: ReactNode }) {
  const Titulo = `h${nivel}` as const;
  return <Titulo id={id} className={className}>{children}</Titulo>;
}

interface PropsDaSecao {
  // o ícone lucide ao lado do título (o mesmo cabeçalho de seção em todas as telas)
  icone?: ReactNode;
  titulo: string;
  nivel?: NivelDoTitulo;
  // o que fica à direita do título (um link, uma pílula)
  extra?: ReactNode;
  // a contagem logo depois do título, numa pílula (a marca, na seção que roda agora)
  contagem?: { n: number; tom?: 'marca'; rotulo: string };
  children: ReactNode;
  rotulo?: string;
}

export function Secao({ titulo, nivel = 2, extra, contagem, children, rotulo, icone }: PropsDaSecao) {
  return (
    <section className={estilos.secao} aria-label={rotulo ?? titulo}>
      <div className={estilos.secaoCabecalho}>
        <div className={estilos.secaoTituloEContagem}>
          {icone ? <span className={estilos.secaoIcone} aria-hidden="true">{icone}</span> : null}
          <TituloDeNivel nivel={nivel} className={estilos.secaoTitulo}>{titulo}</TituloDeNivel>
          {contagem ? (
            <span className={estilos.secaoContagem} data-tom={contagem.tom}>
              {contagem.n}<span className={estilos.soLeitor}> {contagem.rotulo}</span>
            </span>
          ) : null}
        </div>
        {extra}
      </div>
      {children}
    </section>
  );
}

// ---------- a linha que abre ----------

interface PropsDaLinha {
  // o que aparece fechado: só texto e marcação de frase (nada clicável dentro)
  resumo: ReactNode;
  children: ReactNode;
  aberta?: boolean;
  aoAlternar?: (aberta: boolean) => void;
  className?: string;
  rotulo?: string;
  // para quem precisa abrir a linha de fora (o "Ver o review postado" do Histórico)
  id?: string;
}

// Uma linha por item e o detalhe num clique. É o <details> do navegador: o teclado (Enter e
// espaço no resumo) e o leitor de tela (expandido ou recolhido) vêm de graça, e nada some da
// árvore quando fecha. `aberta` é só o estado inicial.
export function Linha({ resumo, children, aberta, aoAlternar, className, rotulo, id }: PropsDaLinha) {
  const alternar = aoAlternar
    ? (evento: SyntheticEvent<HTMLDetailsElement>) => aoAlternar(evento.currentTarget.open)
    : undefined;
  return (
    <details id={id} className={classes(estilos.linha, className)} open={aberta} onToggle={alternar} aria-label={rotulo}>
      <summary className={estilos.resumo}>{resumo}<SetaDeAbrir /></summary>
      <div className={estilos.corpo}>{children}</div>
    </details>
  );
}

// ---------- estado ----------

// A bolinha é decorativa: o estado vai escrito ao lado, ou no texto escondido.
export function Bolinha({ tom, rotulo }: { tom: Tom; rotulo?: string }) {
  return (
    <>
      <span className={estilos.bolinha} data-tom={tom} aria-hidden="true" />
      {rotulo ? <span className={estilos.soLeitor}>{rotulo}</span> : null}
    </>
  );
}

// O tom do Farol no variant do Badge do DS.
const VARIANTE_DO_TOM = { ok: 'success', aviso: 'warning', ruim: 'destructive', neutro: 'neutral', marca: 'info' } as const;

export function Chip({ tom = 'neutro', pequeno, children }: { tom?: Tom; pequeno?: boolean; children: ReactNode }) {
  return <Badge variant={VARIANTE_DO_TOM[tom]} size={pequeno ? 'sm' : 'md'} data-tom={tom}>{children}</Badge>;
}

// ---------- carregamento ----------

export type TamanhoDoSpinner = 'p' | 'm' | 'g';

// Pequeno dentro de chip e botão, médio em bloco, grande em página. Com rótulo vira região
// de status; sem rótulo é decorativo (o texto ao lado diz o que acontece).
const TAMANHO_NO_DS = { p: 'sm', m: 'md', g: 'lg' } as const;

export function Spinner({ tamanho = 'm', rotulo }: { tamanho?: TamanhoDoSpinner; rotulo?: string }) {
  return <SpinnerDoDs size={TAMANHO_NO_DS[tamanho]} label={rotulo ?? null} data-tamanho={tamanho} />;
}

// A página que ainda não tem nada: blocos no lugar do conteúdo, e a frase para o leitor.
export function Esqueleto({ texto, linhas = 4, bloco }: { texto: string; linhas?: number; bloco?: boolean }) {
  return (
    <div className={estilos.esqueletos} aria-busy="true">
      <p className={estilos.mini} role="status">{texto}</p>
      {bloco ? <Skeleton className={estilos.esqueletoBloco} aria-hidden="true" /> : null}
      {Array.from({ length: linhas }, (_, i) => (
        <Skeleton key={i} className={estilos.esqueletoLinha} aria-hidden="true" />
      ))}
    </div>
  );
}

// A barra sem fim do topo da lista: troca de filtro ou de página, com a lista anterior apagada.
export function BarraDeCarga({ rotulo }: { rotulo: string }) {
  return (
    <div className={estilos.barra} role="progressbar" aria-label={rotulo} aria-busy="true">
      <i />
    </div>
  );
}

interface PropsDoBotao {
  children: ReactNode;
  // o que o botão diz enquanto a ação está no ar ("Salvando…"); com ele, o botão fica desabilitado
  ocupado?: string | false;
  primario?: boolean;
  fantasma?: boolean;
  pequeno?: boolean;
  disabled?: boolean;
  type?: 'button' | 'submit';
  onClick?: () => void;
  className?: string;
  'aria-describedby'?: string;
  'aria-label'?: string;
}

// O botão do Farol é o Button do DS: primário (a única ação cheia da tela), contorno (o padrão)
// ou fantasma. Com `ocupado`, mostra o spinner e o texto do processo, e fica desabilitado.
export function Botao({ children, ocupado, primario, fantasma, pequeno, disabled, type = 'button', onClick, className, ...aria }: PropsDoBotao) {
  return (
    <Button
      type={type}
      // o botão comum é o primary do DS (azul no claro, branco no escuro, sem borda), o mesmo de
      // ui.botao; a secundária é o ghost (texto). O outline do DS não entra: era o segundo desenho.
      variant={fantasma && !primario ? 'ghost' : 'primary'}
      size="sm"
      className={classes(pequeno && estilos.botaoPequeno, className)}
      loading={Boolean(ocupado)}
      disabled={disabled}
      onClick={onClick}
      {...aria}
    >
      {ocupado || children}
    </Button>
  );
}
