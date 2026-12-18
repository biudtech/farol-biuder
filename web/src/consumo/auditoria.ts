// A auditoria do registro inteiro de sessões, como os Ajustes do iOS: um rótulo curto, o valor e a
// explicação do termo (que a tela põe no (i)). As somas são do motor (auditoriaDeConsumo,
// lib/engine/usage-desfechos.js, na raiz); a participação é só para exibir. O custo é sempre dito
// estimado: é o valor que a sessão do Claude Code informa, não uma cobrança. Nada daqui pausa
// revisão: o motor não tem teto de gasto. Balde vazio não aparece.
import type { Auditoria } from '@/contratos/consumo';
import { dolar, inteiro, participacao } from './formato';

const sessoes = (n: number): string => `${inteiro(n)} ${n === 1 ? 'sessão' : 'sessões'}`;

export interface ParDaAuditoria {
  nome: string;
  valor: string;
  dica: string;
}

export function paresDaAuditoria(auditoria: Auditoria): ParDaAuditoria[] {
  const { total, perdido, estimado, desconhecido } = auditoria;
  const pares: ParDaAuditoria[] = [{
    nome: 'Registro inteiro',
    valor: `${dolar(total.costUsd)} em ${sessoes(total.sessions)}`,
    dica: 'Todo o registro de sessões do motor, sem período nem filtro. O custo é estimado: é o valor que cada sessão informa ao terminar, não uma cobrança.',
  }];
  if (perdido && perdido.sessions > 0) {
    const fatia = participacao(perdido.costUsd, total.costUsd);
    pares.push({
      nome: 'Sem resultado',
      valor: `${dolar(perdido.costUsd)} em ${sessoes(perdido.sessions)}${fatia ? ` · ${fatia}` : ''}`,
      dica: `Sessões que não viraram resultado: erro, cancelada, parcial, descartada ou interrompida.${fatia ? ' A porcentagem é a parte delas no custo do registro.' : ''}`,
    });
  }
  if (estimado && estimado.sessions > 0) {
    pares.push({
      nome: 'Calculado pelo motor',
      valor: `${dolar(estimado.costUsd)} em ${sessoes(estimado.sessions)}`,
      dica: 'Custo que o motor calculou para a sessão que morreu antes de informar o valor.',
    });
  }
  if (desconhecido && desconhecido.sessions > 0) {
    pares.push({
      nome: 'Custo desconhecido',
      valor: sessoes(desconhecido.sessions),
      dica: 'Sessões sem custo informado nem calculado: ficam fora de todo valor em dólar.',
    });
  }
  return pares;
}
