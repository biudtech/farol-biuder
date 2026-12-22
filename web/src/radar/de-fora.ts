// O painel "De fora da fila" em frases. Sem React. O motor manda cada PR com o motivo e o
// detalhe (lib/engine/de-fora.js); aqui só se escreve: o motivo em destaque, o que aconteceu, e
// quando o PR volta à fila. Quando volta é a regra que o motor já tem para cada motivo (o
// destrave por commit ou pedido novo, a regra e o liga e desliga do Sistema), dita em texto, sem
// relógio e sem decidir nada. As frases de "outra conta está revisando" e de "uma pessoa já
// revisou este commit" saíram em 22/12/2026, com a regra: o Farol desconsidera a revisão de
// terceiros e revisa esses PRs sozinho.
import { MOTIVOS_DE_FORA, type PrDeFora } from '@/contratos/de-fora';
import { dataHora, fraseDaParada } from './formato';

// A cor do destaque, que repete o título em texto: falha é perigo, o que depende de alguém mexer
// é aviso, e o resto é neutro (`ok` ficou sem motivo que o use desde 22/12/2026).
export type TomDoMotivo = 'ok' | 'aviso' | 'falha' | 'neutro';

export interface FraseDoMotivo {
  tom: TomDoMotivo;
  titulo: string;
  detalhe: string;
  volta: string;
}

// Os tipos de parada que o destrave do motor não devolve sozinho (lib/engine/destrava.js): a
// sessão cancelada é decisão de alguém, e a parada sem motivo gravado não diz se foi cancelamento.
const PARADA_QUE_NAO_VOLTA = new Set(['cancelado', 'legado']);

const quando = (instante: number | string | undefined, fuso?: string): string => {
  const texto = dataHora(instante, fuso);
  return texto ? ` em ${texto}` : '';
};

// `source` é a origem que o motor manda (regraDoPr, lib/engine/review-scope.js).
function regraManual(item: PrDeFora): string {
  const { source, organization, author } = item.detalhe;
  if (source === 'autor' && author) return `A regra do autor ${author} manda revisar só no clique.`;
  if (source === 'escopo_desconhecido') return 'Há regra de revisão na conta, mas não deu para saber a organização deste PR. Na dúvida, só no clique.';
  if (source === 'autor_desconhecido') return 'A organização deste PR tem regra por autor, mas não deu para saber o autor deste PR. Na dúvida, só no clique.';
  if (organization) return `A regra da organização ${organization} manda revisar só no clique.`;
  return 'Uma regra da conta manda revisar só no clique.';
}

// O motivo em destaque, o que aconteceu e quando volta. `fuso` existe para o teste: a tela usa o
// do navegador.
export function fraseDoMotivo(item: PrDeFora, fuso?: string): FraseDoMotivo {
  switch (item.motivo) {
    case 'estacionado': {
      const frase = fraseDaParada(item.detalhe.tipo, item.detalhe.motivo);
      // "falhou várias vezes seguidas" já é o verbo; o resto pede o "parou"
      const comeco = item.detalhe.tipo === 'esgotado' ? 'A revisão automática' : 'A revisão automática parou:';
      const detalhe = `${comeco} ${frase}${quando(item.desde, fuso)}.`;
      const volta = PARADA_QUE_NAO_VOLTA.has(item.detalhe.tipo ?? 'legado')
        ? 'Não volta sozinho: Revisar mesmo assim abre a revisão.'
        : 'Volta sozinho com commit novo ou pedido novo de revisão.';
      return { tom: 'falha', titulo: 'Parado por falha', detalhe, volta };
    }
    case 'pedido_retirado':
      return {
        tom: 'aviso', titulo: 'Pedido de revisão retirado',
        detalhe: `O pedido de revisão à conta foi retirado${quando(item.desde, fuso)}.`,
        volta: 'Volta quando a revisão for pedida de novo.',
      };
    case 'regra_manual':
      return { tom: 'aviso', titulo: 'Regra: só no clique', detalhe: regraManual(item), volta: 'Não volta sozinho: a regra muda no Sistema.' };
    case 'auto_desligado':
      return {
        tom: 'aviso', titulo: 'Revisar sozinho está desligado',
        detalhe: 'A conta revisora está com o revisar sozinho desligado.',
        volta: 'Volta quando o revisar sozinho for ligado no Sistema.',
      };
    case 'ignorado':
      return {
        tom: 'neutro', titulo: 'Ignorado',
        detalhe: 'Alguém pediu para o Farol ignorar este PR.',
        volta: 'Não volta sozinho: Revisar mesmo assim abre a revisão.',
      };
  }
}

// A lista do painel, sempre inteira: os PRs do mesmo motivo juntos, na ordem de precedência do
// motor (MOTIVOS_DE_FORA); dentro do mesmo motivo, a ordem em que chegaram.
export function agruparPorMotivo(itens: readonly PrDeFora[]): readonly PrDeFora[] {
  return MOTIVOS_DE_FORA.flatMap((motivo) => itens.filter((i) => i.motivo === motivo));
}
