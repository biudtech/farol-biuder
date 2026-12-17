import { describe, expect, it } from 'vitest';
import { paresDaAuditoria } from './auditoria';

const soValores = (pares: ReturnType<typeof paresDaAuditoria>) => pares.map((p) => [p.nome, p.valor]);

describe('a auditoria do registro inteiro', () => {
  const parte = (sessions: number, costUsd: number) => ({ sessions, costUsd });

  it('sem perda nem estimativa, só o total', () => {
    expect(soValores(paresDaAuditoria({ total: parte(1, 2), perdido: parte(0, 0), estimado: parte(0, 0), desconhecido: parte(0, 0) }))).toEqual([['Registro inteiro', 'US$ 2,00 em 1 sessão']]);
  });

  it('diz o que não virou resultado, o que o motor calculou e o que ficou desconhecido', () => {
    expect(soValores(paresDaAuditoria({ total: parte(42, 900), util: parte(39, 810), perdido: parte(3, 90), medido: parte(40, 880), estimado: parte(1, 20), desconhecido: parte(1, 0) }))).toEqual([
      ['Registro inteiro', 'US$ 900,00 em 42 sessões'],
      ['Sem resultado', 'US$ 90,00 em 3 sessões · 10%'],
      ['Calculado pelo motor', 'US$ 20,00 em 1 sessão'],
      ['Custo desconhecido', '1 sessão'],
    ]);
  });

  it('cada termo tem a explicação, e o custo é dito estimado, não cobrança', () => {
    const pares = paresDaAuditoria({ total: parte(42, 900), perdido: parte(3, 90), estimado: parte(1, 20), desconhecido: parte(1, 0) });
    expect(pares.every((p) => p.dica.length > 0)).toBe(true);
    expect(pares[0]?.dica).toContain('não uma cobrança');
    expect(pares[1]?.dica).toContain('erro, cancelada, parcial, descartada ou interrompida');
  });

  it('total zero não vira participação', () => {
    expect(paresDaAuditoria({ total: parte(1, 0), perdido: parte(1, 0) })[1]?.valor).toBe('US$ 0,00 em 1 sessão');
  });
});
