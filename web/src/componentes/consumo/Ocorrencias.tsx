'use client';

// "Revisões que não publicaram" (24/11/2026): as revisões do período que terminaram sem publicar
// nada no PR e sem decisão no histórico, com o motivo que o motor registrou (o PR mergeado antes
// de a sessão abrir, o commit novo durante ela, a queda da sessão, o cancelamento...). Servem para
// remontar o que aconteceu sem achar que foi falha do Farol. A frase é do motor e vai como veio;
// a tela só formata a hora (no fuso de Brasília, o do dia do relatório) e o rótulo da origem.
import { CircleSlash, Clock, MousePointerClick, Terminal } from 'lucide-react';
import { memo } from 'react';
import type { Ocorrencia } from '@/contratos/consumo';
import { urlDoPr } from '@/consumo/formato';
import { FUSO_DO_HISTORICO } from '@/historico/dias';
import { dataComAno } from '@/radar/formato';
import { Cartao } from '../cartao/Cartao';
import { ui } from '../ui';
import { Titulo } from './Titulo';
import estilos from './Consumo.module.css';

const ORIGENS: Record<string, string> = {
  clique: 'Clique seu',
  lote: 'Revisar tudo',
  retentativa: 'Nova tentativa automática',
  commit_novo: 'Commit novo',
  rodada_extra: 'Rodada extra',
  fila: 'Pedido de revisão',
};

export function rotuloDaOrigem(origem: string | undefined): string {
  return origem !== undefined && Object.hasOwn(ORIGENS, origem) ? ORIGENS[origem] as string : 'Sem registro';
}

// A chave de cada linha: a hora, o PR e a ordem entre as iguais. Não usa a posição na lista.
function chaves(lista: readonly Ocorrencia[]): string[] {
  const vistas = new Map<string, number>();
  return lista.map((o) => {
    const base = `${o.at}:${o.ref}`;
    const n = vistas.get(base) ?? 0;
    vistas.set(base, n + 1);
    return `${base}:${n}`;
  });
}

export const Ocorrencias = memo(function Ocorrencias({ ocorrencias }: { ocorrencias: readonly Ocorrencia[] }) {
  const ids = chaves(ocorrencias);
  return (
    <section className={estilos.bloco} aria-labelledby="consumo-ocorrencias">
      <Titulo
        id="consumo-ocorrencias"
        icone={<CircleSlash />}
        dica="Revisões deste período que terminaram sem publicar nada no PR e sem decisão no Histórico, com o motivo que o motor registrou: o PR que mudou ou foi mergeado, a revisão cancelada, a sessão que caiu. A mais recente primeiro (até 200), na hora de Brasília."
      >
        Revisões que não publicaram
      </Titulo>
      {ocorrencias.length === 0 ? <p className={ui.vazio}>Nenhuma revisão terminou sem publicar no período.</p> : (
        <div className={estilos.grupo} role="list" aria-label="Lista das revisões que não publicaram">
          {ocorrencias.map((o, i) => {
            const quando = dataComAno(o.at, FUSO_DO_HISTORICO) || 'Sem data registrada';
            return (
              <div key={ids[i]} role="listitem">
                <Cartao
                  linha
                  tom="aviso"
                  chave={o.ref}
                  url={urlDoPr(o.ref)}
                  titulo={o.texto}
                  estado={`não publicou, ${quando}`}
                  inicio={<CircleSlash aria-hidden="true" />}
                  tomDoInicio="aviso"
                  contexto={[
                    { icone: <Clock aria-hidden="true" />, texto: quando },
                    { icone: <MousePointerClick aria-hidden="true" />, texto: rotuloDaOrigem(o.origem) },
                    { icone: <Terminal aria-hidden="true" />, texto: o.sessao ? `sessão ${o.sessao}` : 'Sem sessão' },
                  ]}
                />
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
});
