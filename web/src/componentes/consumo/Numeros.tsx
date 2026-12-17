'use client';

// Os números do período (redesenho, lote 5; faixa do KpiStrip do DS desde 16/12/2026) e o plano de cada perfil do Claude. Os números são os
// que o motor somou em GET /api/usage; a tela não divide nem soma: custo médio por revisão seria
// conta dela, e não entra (lacuna no web/README.md). O plano vem do snapshot (src/consumo/plano.ts).
import { KpiStrip, TooltipProvider } from '@biudtech/ui';
import { CircleCheckBig, CircleDollarSign, Cpu, Gauge, Sparkles } from 'lucide-react';
import { memo, type ReactNode } from 'react';
import type { Relatorio } from '@/contratos/consumo';
import { dolar, inteiro, tokensCurtos } from '@/consumo/formato';
import type { PerfilNoPlano } from '@/consumo/plano';
import { Chip, ui } from '../ui';
import { BarraHorizontal } from './Quebras';
import { Titulo } from './Titulo';
import estilos from './Consumo.module.css';

interface Numero {
  id: string;
  rotulo: string;
  valor: string;
  // a linha curta embaixo do número
  apoio: string;
  // a frase inteira, que vai na dica do (i)
  nota: string;
  icone: ReactNode;
}

export function numerosDoPeriodo(relatorio: Relatorio): Numero[] {
  const { totals, completed, retries } = relatorio;
  const calculado = totals.estimatedUsd !== undefined && totals.estimatedUsd > 0 ? `, ${dolar(totals.estimatedUsd)} calculados pelo motor` : '';
  const desconhecido = totals.unknownCost !== undefined && totals.unknownCost > 0 ? `; ${inteiro(totals.unknownCost)} de custo desconhecido fora da soma` : '';
  return [
    {
      id: 'custo',
      rotulo: 'Custo estimado',
      valor: dolar(totals.costUsd),
      apoio: 'Estimativa, não é cobrança',
      nota: `O valor que cada sessão informa, não cobrança${calculado}${desconhecido}. Só mede: nada aqui segura revisão.`,
      icone: <CircleDollarSign />,
    },
    {
      id: 'revisoes',
      rotulo: 'Revisões concluídas',
      valor: completed ? inteiro(completed.reviews) : 'sem dado',
      apoio: completed ? `Em ${inteiro(completed.prs)} ${completed.prs === 1 ? 'PR' : 'PRs'}` : 'O motor não mandou',
      nota: completed ? 'Revisão concluída é a operação cuja última execução terminou bem. Concluída não quer dizer publicada.' : 'O motor não mandou a contagem.',
      icone: <CircleCheckBig />,
    },
    {
      id: 'execucoes',
      rotulo: 'Execuções de IA',
      valor: inteiro(totals.attempts),
      apoio: retries === undefined ? 'Cada tentativa conta' : `${inteiro(retries)} ${retries === 1 ? 'retentativa' : 'retentativas'}`,
      nota: retries === undefined ? 'Cada tentativa conta.' : `Cada tentativa conta: ${inteiro(retries)} ${retries === 1 ? 'é retentativa' : 'são retentativas'} de uma operação.`,
      icone: <Cpu />,
    },
    {
      id: 'tokens',
      rotulo: 'Tokens de saída',
      valor: tokensCurtos(totals.outputTokens),
      apoio: `Mais ${tokensCurtos(totals.thinkingTokens)} de pensamento`,
      nota: `Mais ${tokensCurtos(totals.thinkingTokens)} de pensamento e ${tokensCurtos(totals.inputTokens)} de entrada.`,
      icone: <Sparkles />,
    },
  ];
}

// Os quatro números numa faixa só (KpiStrip do DS): cartões da mesma altura por construção.
export const Numeros = memo(function Numeros({ relatorio }: { relatorio: Relatorio }) {
  const itens = numerosDoPeriodo(relatorio).map((n) => ({
    id: n.id,
    label: n.rotulo,
    value: n.valor,
    support: n.apoio,
    info: n.nota,
    icon: <span className={estilos.iconeDoNumero}>{n.icone}</span>,
  }));
  return (
    <div className={estilos.numeros}>
      <TooltipProvider>
        <KpiStrip items={itens} ariaLabel="Números do período" />
      </TooltipProvider>
    </div>
  );
});

interface PropsDoPlano {
  perfis: PerfilNoPlano[];
  // o snapshot ainda não chegou
  semSnapshot: boolean;
}

export const PlanoDosPerfis = memo(function PlanoDosPerfis({ perfis, semSnapshot }: PropsDoPlano) {
  return (
    <section className={estilos.bloco} aria-labelledby="consumo-plano">
      <Titulo
        id="consumo-plano"
        icone={<Gauge />}
        dica={perfis.length ? 'O uso de cada janela é o que o motor leu do plano. Só informa: o motor troca de perfil no limite do plano, e o gasto não segura revisão.' : undefined}
      >
        Plano de cada perfil do Claude
      </Titulo>
      {semSnapshot ? <p className={ui.mini}>O estado do motor ainda não chegou.</p> : null}
      {!semSnapshot && !perfis.length ? <p className={ui.mini}>O motor não mandou nenhum perfil do Claude.</p> : null}
      {perfis.length ? (
        <ul className={estilos.perfis}>
          {perfis.map((perfil) => (
            <li key={perfil.id} className={`${estilos.painel} ${estilos.perfil}`} data-tom={perfil.selo.tom}>
              <div className={estilos.topoDoPerfil}>
                <h3 className={estilos.nomeDoPerfil}>{perfil.nome}</h3>
                <Chip pequeno tom={perfil.selo.tom}>{perfil.selo.texto}</Chip>
              </div>
              {perfil.janelas.map((janela) => (
                <div key={janela.nome} className={estilos.janela}>
                  <div className={estilos.textoDaJanela}><span>{janela.nome}</span><span>{janela.texto}</span></div>
                  <BarraHorizontal fracao={janela.fracao} />
                </div>
              ))}
              {perfil.aviso ? <p className={ui.mini}>{perfil.aviso}</p> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
});
