import { describe, expect, it } from 'vitest';
import type { PrDeFora } from '@/contratos/de-fora';
import { agruparPorMotivo, fraseDoMotivo } from './de-fora';

const FUSO = 'UTC';
// 19/11/2026 18:30 em UTC
const AS_18_30 = Date.UTC(2026, 10, 19, 18, 30);

function item(extra: Partial<PrDeFora> & Pick<PrDeFora, 'motivo'>): PrDeFora {
  return { key: 'dono/repo#12', detalhe: {}, ...extra };
}

describe('a frase de cada motivo de De fora', () => {
  it('parado por falha: o motivo do motor, e volta sozinho com commit ou pedido novo', () => {
    const f = fraseDoMotivo(item({ motivo: 'estacionado', desde: AS_18_30, detalhe: { tipo: 'esgotado', motivo: 'card BT-848 ilegível.' } }), FUSO);
    expect(f).toEqual({
      tom: 'falha',
      titulo: 'Parado por falha',
      detalhe: 'A revisão automática falhou várias vezes seguidas (último erro: card BT-848 ilegível) em 19/11, 18:30.',
      volta: 'Volta sozinho com commit novo ou pedido novo de revisão.',
    });
    expect(fraseDoMotivo(item({ motivo: 'estacionado', detalhe: { tipo: 'autenticacao' } }), FUSO).volta).toBe('Volta sozinho com commit novo ou pedido novo de revisão.');
    expect(fraseDoMotivo(item({ motivo: 'estacionado', detalhe: {} }), FUSO).detalhe).toBe('A revisão automática parou: falhou.');
  });

  it('parado por cancelamento ou sem motivo gravado (legado) não volta sozinho, como no destrave do motor', () => {
    const NAO_VOLTA = 'Não volta sozinho: Revisar mesmo assim abre a revisão.';
    const cancelado = fraseDoMotivo(item({ motivo: 'estacionado', detalhe: { tipo: 'cancelado' } }), FUSO);
    expect(cancelado.detalhe).toBe('A revisão automática parou: a última sessão foi cancelada.');
    expect(cancelado.volta).toBe(NAO_VOLTA);
    const legado = fraseDoMotivo(item({ motivo: 'estacionado', detalhe: { tipo: 'legado' } }), FUSO);
    expect(legado.detalhe).toBe('A revisão automática parou: parou sem motivo registrado.');
    expect(legado.volta).toBe(NAO_VOLTA);
  });

  it('pedido retirado, regra só no clique, revisar sozinho desligado e ignorado', () => {
    expect(fraseDoMotivo(item({ motivo: 'pedido_retirado', desde: AS_18_30 }), FUSO)).toEqual({
      tom: 'aviso',
      titulo: 'Pedido de revisão retirado',
      detalhe: 'O pedido de revisão à conta foi retirado em 19/11, 18:30.',
      volta: 'Volta quando a revisão for pedida de novo.',
    });
    expect(fraseDoMotivo(item({ motivo: 'regra_manual', detalhe: { source: 'organizacao', organization: 'acme' } }), FUSO)).toEqual({
      tom: 'aviso',
      titulo: 'Regra: só no clique',
      detalhe: 'A regra da organização acme manda revisar só no clique.',
      volta: 'Não volta sozinho: a regra muda no Sistema.',
    });
    expect(fraseDoMotivo(item({ motivo: 'regra_manual', detalhe: { source: 'autor', organization: 'acme', author: 'ana' } }), FUSO).detalhe).toBe('A regra do autor ana manda revisar só no clique.');
    expect(fraseDoMotivo(item({ motivo: 'regra_manual', detalhe: { source: 'escopo_desconhecido' } }), FUSO).detalhe)
      .toBe('Há regra de revisão na conta, mas não deu para saber a organização deste PR. Na dúvida, só no clique.');
    expect(fraseDoMotivo(item({ motivo: 'regra_manual', detalhe: { source: 'autor_desconhecido' } }), FUSO).detalhe)
      .toBe('A organização deste PR tem regra por autor, mas não deu para saber o autor deste PR. Na dúvida, só no clique.');
    expect(fraseDoMotivo(item({ motivo: 'regra_manual', detalhe: {} }), FUSO).detalhe).toBe('Uma regra da conta manda revisar só no clique.');
    expect(fraseDoMotivo(item({ motivo: 'auto_desligado' }), FUSO)).toEqual({
      tom: 'aviso',
      titulo: 'Revisar sozinho está desligado',
      detalhe: 'A conta revisora está com o revisar sozinho desligado.',
      volta: 'Volta quando o revisar sozinho for ligado no Sistema.',
    });
    expect(fraseDoMotivo(item({ motivo: 'ignorado' }), FUSO)).toEqual({
      tom: 'neutro',
      titulo: 'Ignorado',
      detalhe: 'Alguém pediu para o Farol ignorar este PR.',
      volta: 'Não volta sozinho: Revisar mesmo assim abre a revisão.',
    });
  });
});

describe('a lista agrupada por motivo', () => {
  const itens = [
    item({ key: 'a#1', motivo: 'pedido_retirado' }),
    item({ key: 'a#2', motivo: 'ignorado' }),
    item({ key: 'a#3', motivo: 'pedido_retirado' }),
    item({ key: 'a#4', motivo: 'estacionado' }),
  ];

  it('junta os PRs do mesmo motivo, na ordem de precedência do motor, e mantém a ordem dentro do motivo', () => {
    expect(agruparPorMotivo(itens).map((i) => i.key)).toEqual(['a#4', 'a#1', 'a#3', 'a#2']);
    expect(agruparPorMotivo([])).toEqual([]);
  });
});
