'use client';

// "De fora da fila" (redesenho de 19/11/2026): os PRs pedidos à conta que o motor não vai revisar
// sozinho (`deFora`, lib/engine/de-fora.js). Eles não aparecem na Fila nem na contagem dela; aqui
// ficam três peças que abrem o mesmo painel:
// - a pílula ao lado do título da Fila, com o número;
// - o painel lateral: a lista inteira, com os PRs do mesmo motivo juntos, um cartão por PR com o
//   motivo em destaque acima do título (em frase,
//   src/radar/de-fora.ts), quando volta à fila e "Revisar mesmo assim", que é o mesmo pedido do
//   Revisar de hoje (POST /api/review com a URL do PR).
// Com zero PRs de fora, o botão e a pílula não aparecem. O painel é um diálogo modal: fecha no X,
// no Esc e no fundo, prende o foco enquanto aberto e devolve o foco a quem o abriu. O resultado
// das ações (`resultado`, o anúncio discreto do Radar) vai dentro dele enquanto está aberto,
// para ser visto e anunciado no modal; e quando o cartão com o foco sai (o PR foi para a revisão),
// o foco vai ao cartão seguinte, ou ao X, e nunca fica solto na página.
import { CircleX, EyeOff, MousePointerClick, PowerOff, RotateCcw, UserCheck, UserMinus, Users, type LucideIcon } from 'lucide-react';
import { SaindoDaLista, useComSaida } from '@/movimento/saida';
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import type { PrDeFora } from '@/contratos/de-fora';
import { agruparPorMotivo, fraseDoMotivo } from '@/radar/de-fora';
import { nomeDoPr } from '@/radar/formato';
import { SetaDeIr, ui } from '@/componentes/ui';
import { AbrirNoGitHub, Cartao } from '@/componentes/cartao/Cartao';
import { AcoesDoItem } from './AcoesDoItem';
import type { ControleDeAcoes } from './useAcoes';
import estilos from './DeFora.module.css';

// O estado do painel e a volta do foco: guarda quem abriu, e devolve o foco a ele ao fechar (ou
// ao conteúdo principal, se ele saiu da tela enquanto o painel estava aberto).
export function usePainelDeFora() {
  const [aberto, setAberto] = useState(false);
  const origem = useRef<HTMLElement | null>(null);
  const abrir = useCallback((evento: MouseEvent<HTMLElement>) => {
    origem.current = evento.currentTarget;
    setAberto(true);
  }, []);
  const fechar = useCallback(() => {
    setAberto(false);
    const alvo = origem.current?.isConnected ? origem.current : document.getElementById('conteudo');
    alvo?.focus();
  }, []);
  return { aberto, abrir, fechar };
}

const quantos = (n: number): string => (n === 1 ? '1 PR' : `${n} PRs`);

interface PropsDoAbrir {
  n: number;
  aoAbrir: (evento: MouseEvent<HTMLElement>) => void;
  aberto?: boolean;
}

// O link ao lado do título da Fila: é ele que abre o painel. Texto com a contagem e a seta, sem
// contorno: é navegação para um detalhe, e não pode pesar como um botão. (O botão flutuante do
// canto saiu no redesenho do DS 1.0: cobria o conteúdo e repetia este link.)
export function PilulaDeFora({ n, aoAbrir, aberto }: PropsDoAbrir) {
  if (n < 1) return null;
  return (
    <button type="button" className={`${ui.link} ${estilos.linkDeFora}`} onClick={aoAbrir} aria-haspopup="dialog" aria-expanded={aberto ?? false}>
      <span>{n} de fora da fila<span className={ui.soLeitor}>, ver os PRs e o motivo de cada um</span></span>
      <SetaDeIr />
    </button>
  );
}

// O ícone de cada motivo, na coluna da esquerda da linha: o motivo nunca vai só pela cor.
const ICONE_DO_MOTIVO: Record<PrDeFora['motivo'], LucideIcon> = {
  decisao_de_gente: UserCheck,
  outra_conta: Users,
  estacionado: CircleX,
  pedido_retirado: UserMinus,
  regra_manual: MousePointerClick,
  auto_desligado: PowerOff,
  ignorado: EyeOff,
};



// Uma linha que abre por PR: fechada, o ícone do motivo à esquerda, o motivo em sobretítulo e o
// título; aberta, o que aconteceu, quando volta e as ações (Abrir no GitHub, Restaurar, Revisar
// mesmo assim). A cor do motivo é a mesma nos dois temas: vermelho só na parada por falha, verde
// quando uma pessoa já revisou, e o resto no tom de apoio (o ícone e o texto dizem o motivo).
const CartaoDeFora = memo(function CartaoDeFora({ item, controle }: { item: PrDeFora; controle: ControleDeAcoes }) {
  const nome = nomeDoPr(item.key);
  const frase = fraseDoMotivo(item);
  // o ignorado ganha o Restaurar, o mesmo da seção Ignorados do Radar
  const restaurar = item.motivo === 'ignorado' ? [{ acao: { tipo: 'restaurar' as const, chave: item.key, alvo: item.key, nome } }] : [];
  const revisar = item.url ? [{ acao: { tipo: 'revisar' as const, url: item.url, mesmoAssim: true as const, alvo: item.key, nome } }] : [];
  const botoes = [...restaurar, ...revisar];
  const Icone = ICONE_DO_MOTIVO[item.motivo];
  const tom = frase.tom === 'falha' || frase.tom === 'ok' ? frase.tom : undefined;
  return (
    <Cartao
      linha
      expansivel
      tom="fila"
      chave={item.key}
      url={item.url}
      autor={item.author}
      titulo={item.title || nome}
      contexto=""
      sobretitulo={frase.titulo}
      tomDoSobretitulo={tom}
      inicio={Icone ? <Icone aria-hidden="true" /> : undefined}
      tomDoInicio={tom}
      estado={`de fora da fila: ${frase.titulo}`}
    >
      <p className={estilos.detalheDoMotivo}>{frase.detalhe}</p>
      <p className={estilos.volta}><RotateCcw aria-hidden="true" />{frase.volta}</p>
      <div className={estilos.acoesDoMotivo}>
        <AbrirNoGitHub chave={item.key} url={item.url} />
        {botoes.length ? <AcoesDoItem pequeno botoes={botoes} controle={controle} /> : null}
      </div>
    </Cartao>
  );
});

// Os elementos que recebem o foco pelo Tab dentro do painel.
const FOCAVEIS = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface PropsDoPainel {
  itens: readonly PrDeFora[];
  aberto: boolean;
  aoFechar: () => void;
  controle: ControleDeAcoes;
  // o anúncio discreto das ações, que vem para dentro do painel enquanto ele está aberto
  resultado?: ReactNode;
}

export function PainelDeFora({ itens, aberto, aoFechar, controle, resultado }: PropsDoPainel) {
  const idDoTitulo = useId();
  const idDaFrase = useId();
  const caixa = useRef<HTMLDivElement>(null);
  const fechar = useRef<HTMLButtonElement>(null);
  const visiveis = useMemo(() => agruparPorMotivo(itens), [itens]);
  const visiveisComSaida = useComSaida(visiveis, (item) => item.key);
  const lista = useRef<HTMLDivElement>(null);
  // a posição do cartão que tem o foco, para saber aonde ir quando ele sai
  const posicaoDoFoco = useRef<number | null>(null);

  // ao abrir, o foco vai ao fechar, o primeiro controle do painel
  useEffect(() => {
    if (aberto) fechar.current?.focus();
  }, [aberto]);

  // O cartão com o foco saiu da lista: o foco vai ao cartão que ficou no lugar dele (o seguinte),
  // ou ao último, ou ao X quando a lista esvaziou.
  useLayoutEffect(() => {
    const posicao = posicaoDoFoco.current;
    if (!aberto || posicao === null || !caixa.current) return;
    // O cartão que sai ainda fica um instante na tela, inerte, para a animação de saída
    // (src/movimento/saida.ts): o foco dentro dele já está perdido, e ele não é destino.
    const ativo = document.activeElement;
    if (ativo instanceof Element && ativo !== document.body && caixa.current.contains(ativo) && !ativo.closest('[inert]')) return;
    posicaoDoFoco.current = null;
    const cartoes = [...(lista.current?.querySelectorAll<HTMLElement>('article:not([inert])') ?? [])];
    const alvo = cartoes[Math.min(posicao, cartoes.length - 1)];
    const focavel = alvo?.querySelector<HTMLElement>(FOCAVEIS);
    (focavel ?? fechar.current)?.focus();
  }, [aberto, visiveis]);

  // guarda a posição do cartão que recebeu o foco; o foco fora dos cartões apaga a posição
  const aoFocar = (evento: FocusEvent<HTMLDivElement>) => {
    const cartao = evento.target instanceof Element ? evento.target.closest('article') : null;
    // a mesma conta do destino do foco: sem o cartão inerte que ainda está saindo
    const cartoes = [...(lista.current?.querySelectorAll('article:not([inert])') ?? [])];
    const posicao = cartao ? cartoes.indexOf(cartao) : -1;
    posicaoDoFoco.current = posicao >= 0 ? posicao : null;
  };

  if (!aberto) return null;

  // Esc fecha; Tab e Shift+Tab giram dentro do painel
  const teclas = (evento: KeyboardEvent<HTMLDivElement>) => {
    if (evento.key === 'Escape') {
      evento.preventDefault();
      aoFechar();
      return;
    }
    if (evento.key !== 'Tab' || !caixa.current) return;
    const focaveis = [...caixa.current.querySelectorAll<HTMLElement>(FOCAVEIS)].filter((el) => el.getAttribute('aria-hidden') !== 'true' && !el.closest('[inert]'));
    const primeiro = focaveis[0];
    const ultimo = focaveis[focaveis.length - 1];
    if (!primeiro || !ultimo) return;
    const ativo = document.activeElement;
    const dentro = ativo instanceof Node && caixa.current.contains(ativo);
    if (evento.shiftKey && (ativo === primeiro || !dentro)) {
      evento.preventDefault();
      ultimo.focus();
    } else if (!evento.shiftKey && (ativo === ultimo || !dentro)) {
      evento.preventDefault();
      primeiro.focus();
    }
  };

  return (
    <div className={estilos.camada}>
      {/* o fundo escurecido: clicar nele fecha, como o X (o teclado usa o X e o Esc) */}
      <div className={estilos.fundo} aria-hidden="true" onClick={aoFechar} />
      <div
        ref={caixa}
        className={estilos.painel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={idDoTitulo}
        aria-describedby={idDaFrase}
        onKeyDown={teclas}
        onFocus={aoFocar}
      >
        <div className={estilos.cabecaDoPainel}>
          <div>
            <h2 id={idDoTitulo} className={estilos.tituloDoPainel}>De fora da fila</h2>
            <p id={idDaFrase} className={estilos.fraseDoPainel}>
              {`${quantos(itens.length)} que o Farol não revisa sozinho. Dá para revisar qualquer um mesmo assim.`}
            </p>
          </div>
          <button ref={fechar} type="button" className={estilos.fechar} onClick={aoFechar} aria-label="Fechar o painel e voltar à fila">
            <svg aria-hidden="true" focusable="false" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
              <path d="M6 6l12 12" /><path d="M18 6L6 18" />
            </svg>
          </button>
        </div>

        <div ref={lista} className={estilos.lista}>
          {visiveis.length ? <div className={estilos.linhasDoPainel}>{visiveisComSaida.map(({ item, saindo }) => <SaindoDaLista.Provider key={item.key} value={saindo}><CartaoDeFora item={item} controle={controle} /></SaindoDaLista.Provider>)}</div> : (
            <p className={ui.vazio}>Nenhum PR de fora da fila agora.</p>
          )}
        </div>
        {resultado ? <div className={estilos.peDoPainel}>{resultado}</div> : null}
      </div>
    </div>
  );
}
