'use client';

// A auditoria do registro inteiro de sessões: quanto do custo estimado não virou resultado,
// quanto o motor calculou e quanto ficou desconhecido. Vem da chave `usage` do snapshot, que o
// motor recalcula quando grava sessão. É só leitura do que foi medido: o motor não tem teto
// de gasto, e nada aqui pausa revisão. Fechada numa linha, com o total do registro no resumo;
// aberta, um grupo como os Ajustes do iOS (rótulo curto à esquerda, valor à direita) e a
// explicação de cada termo no (i).
import { Info } from 'lucide-react';
import { memo } from 'react';
import type { Auditoria } from '@/contratos/consumo';
import { paresDaAuditoria } from '@/consumo/auditoria';
import { dolar, inteiro } from '@/consumo/formato';
import { Dica, Linha, ui } from '../ui';
import estilos from './Consumo.module.css';

interface Props {
  // ausente enquanto o snapshot não trouxe a auditoria
  auditoria: Auditoria | undefined;
}

export const AuditoriaDoRegistro = memo(function AuditoriaDoRegistro({ auditoria }: Props) {
  const total = auditoria?.total;
  const destaque = total
    ? `${dolar(total.costUsd)} em ${inteiro(total.sessions)} ${total.sessions === 1 ? 'sessão' : 'sessões'}`
    : 'ainda não chegou';
  const resumo = (
    <>
      <span className={ui.t}>Auditoria do registro</span>
      <span className={`${ui.r} ${ui.empurra}`}>{destaque}</span>
    </>
  );
  return (
    <Linha resumo={resumo}>
      {auditoria ? (
        <dl className={`${estilos.listaDoGrupo} ${estilos.listaDaAuditoria}`} aria-label="Auditoria do registro inteiro">
          {paresDaAuditoria(auditoria).map((par) => (
            <div key={par.nome} className={estilos.parDoGrupo}>
              <dt className={estilos.termoComDica}>
                {par.nome}
                <Dica aoToque rotulo={par.dica}>
                  <button type="button" className={estilos.botaoDaDica} aria-label={`Sobre ${par.nome}`}>
                    <Info aria-hidden="true" />
                  </button>
                </Dica>
              </dt>
              <dd>{par.valor}</dd>
            </div>
          ))}
        </dl>
      ) : <p className={ui.mini}>A auditoria do registro ainda não chegou do motor.</p>}
    </Linha>
  );
});
