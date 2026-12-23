'use client';

// O bloco de modelo e sessões do assunto Claude: revisões ao mesmo tempo, modelo, esforço e
// modo rápido. Os modelos vêm do catálogo do motor (`modelos` do snapshot), e junto do ajuste
// Modelo vai o modelo exato que a última sessão de revisão mediu (`modelos.emUso`); os níveis de
// esforço e a faixa do paralelismo são cópia conferida por teste contra o motor
// (src/sistema/automacao.ts). O salvar manda a POST /api/settings só as chaves que a pessoa
// alterou nesta edição, e a resposta é conferida. A espera do CI antes de aprovar não está
// aqui: o revisor é autônomo e nunca espera (desenho de 17/11/2026), e a chave só muda pelo
// arquivo ou pela API.
import { NativeSelect, Switch } from '@biudtech/ui';
import { useEffect, useId } from 'react';
import { ui } from '@/componentes/ui';
import type { ConfigDoSistema, Modelos } from '@/contratos/sistema';
import type { Acao } from '@/radar/acoes';
import {
  EFEITO_DO_ESFORCO, EFEITO_DO_MODELO, EFEITO_DO_MODO_RAPIDO, EFEITO_DO_PARALELO, ESFORCOS, NOME_DO_CAMPO_DE_ESFORCO, PARALELO_MAXIMO, PARALELO_MINIMO, aceitaEsforco,
  automacaoDe, conflitosDaAutomacao, corpoDaAutomacao, divergenciaDoModelo, marcaDaAutomacao, notaDoLimiteTotal, paraleloValido, rotuloDoEsforco, rotuloDoModelo, selecaoDe, textoDoModeloEmUso,
  type Automacao as Chaves,
} from '@/sistema/automacao';
import { refazerCampos } from '@/sistema/rascunho';
import type { ControleDeAcoes } from '../radar/useAcoes';
import { LinhaDeAjuste } from './Ajustes';
import { PeDoFormulario, type UltimoSalvar } from './Formulario';
import { useRascunho } from './useRascunho';
import estilos from './Sistema.module.css';

export const ALVO_DA_AUTOMACAO = 'sistema:automacao';
const PARALELOS = Array.from({ length: PARALELO_MAXIMO - PARALELO_MINIMO + 1 }, (_, i) => PARALELO_MINIMO + i);
const igual = (chaves: Chaves): Chaves => chaves;
const refazer = (partida: Chaves, rascunho: Chaves, nova: Chaves) => refazerCampos(partida, rascunho, nova);

interface PropsDoEditor {
  chaves: Chaves;
  modelos: Modelos | undefined;
  limiteTotal: number | undefined;
  controle: ControleDeAcoes;
  impedimento: string | null;
  aoMudar(alterado: boolean): void;
  ultimo: UltimoSalvar | null;
}

function EditorDaAutomacao({ chaves, modelos, limiteTotal, controle, impedimento, aoMudar, ultimo }: PropsDoEditor) {
  const { valor: rascunho, partida, alterado, mudouNoMotor, conflitos, editar, descartar } = useRascunho<Chaves, Chaves>(chaves, igual, marcaDaAutomacao, refazer);
  const idDoParalelo = useId();
  const idDoModelo = useId();
  const idDoEsforco = useId();
  const idDoRapido = useId();
  useEffect(() => {
    aoMudar(alterado);
    return () => aoMudar(false);
  }, [alterado, aoMudar]);

  const selecoes = modelos?.claude ?? [];
  // o que a pessoa alterou: a diferença contra o valor que ela viu ao começar a editar
  const corpo = corpoDaAutomacao(partida, rascunho);
  const acao: Acao | null = Object.keys(corpo).length ? { tipo: 'automacao', alvo: ALVO_DA_AUTOMACAO, nome: 'a automação', corpo } : null;
  const comEsforco = aceitaEsforco(selecoes, rascunho.reviewModel);
  const nota = notaDoLimiteTotal(limiteTotal);
  // o que o motor mediu contra a seleção GRAVADA (não o rascunho): é ela que as sessões usam
  const divergencia = divergenciaDoModelo(selecoes, chaves.reviewModel, modelos?.emUso);
  // sem o catálogo o motor não mandou `modelos`: não há o que afirmar sobre a sessão medida
  const emUso = modelos?.emUso || selecoes.length ? <>{textoDoModeloEmUso(modelos?.emUso)}{divergencia ? <><br /><span>{divergencia}</span></> : null}</> : undefined;

  return (
    <>
      <div className={estilos.superficie}>
        <LinhaDeAjuste rotulo="Revisões ao mesmo tempo" htmlFor={idDoParalelo} explicacao={nota ? `${EFEITO_DO_PARALELO} ${nota}` : EFEITO_DO_PARALELO} idDaDescricao={`${idDoParalelo}-efeito`} largo>
          <NativeSelect id={idDoParalelo} size="sm" value={String(rascunho.parallelReviews)} aria-describedby={`${idDoParalelo}-efeito`} onChange={(evento) => editar({ ...rascunho, parallelReviews: Number(evento.target.value) })}>
            {PARALELOS.map((n) => <option key={n} value={n}>{n}</option>)}
            {!paraleloValido(rascunho.parallelReviews) ? <option value={rascunho.parallelReviews}>{rascunho.parallelReviews} (fora da faixa que esta tela conhece)</option> : null}
          </NativeSelect>
        </LinhaDeAjuste>

        <LinhaDeAjuste rotulo="Modelo" htmlFor={idDoModelo} descricao={emUso} explicacao={EFEITO_DO_MODELO} idDaDescricao={`${idDoModelo}-efeito`} largo>
          <NativeSelect id={idDoModelo} size="sm" value={rascunho.reviewModel} aria-describedby={`${idDoModelo}-efeito${emUso ? ` ${idDoModelo}-efeito-curta` : ''}`} onChange={(evento) => editar({ ...rascunho, reviewModel: evento.target.value })}>
            {selecoes.map((s) => <option key={s.valor} value={s.valor}>{rotuloDoModelo(selecoes, s.valor)}</option>)}
            {!selecaoDe(selecoes, rascunho.reviewModel) ? <option value={rascunho.reviewModel}>{rotuloDoModelo(selecoes, rascunho.reviewModel)}</option> : null}
          </NativeSelect>
        </LinhaDeAjuste>

        <LinhaDeAjuste rotulo={NOME_DO_CAMPO_DE_ESFORCO} htmlFor={idDoEsforco} descricao={comEsforco ? undefined : 'Aviso: com o modelo escolhido o motor não usa este valor.'} explicacao={EFEITO_DO_ESFORCO} idDaDescricao={`${idDoEsforco}-efeito`} largo>
          <NativeSelect id={idDoEsforco} size="sm" value={rascunho.reviewEffort} aria-describedby={`${idDoEsforco}-efeito`} onChange={(evento) => editar({ ...rascunho, reviewEffort: evento.target.value })}>
            <option value="">{rotuloDoEsforco('')}</option>
            {ESFORCOS.map((nivel) => <option key={nivel} value={nivel}>{rotuloDoEsforco(nivel)}</option>)}
            {rascunho.reviewEffort !== '' && !(ESFORCOS as readonly string[]).includes(rascunho.reviewEffort) ? <option value={rascunho.reviewEffort}>{rotuloDoEsforco(rascunho.reviewEffort)}</option> : null}
          </NativeSelect>
        </LinhaDeAjuste>

        <LinhaDeAjuste
          rotulo="Modo rápido"
          htmlFor={idDoRapido}
          descricao={rascunho.reviewFast === null ? 'O motor não mandou este campo.' : undefined}
          explicacao={EFEITO_DO_MODO_RAPIDO}
          idDaDescricao={`${idDoRapido}-efeito`}
        >
          <Switch
            id={idDoRapido}
            checked={rascunho.reviewFast === true}
            disabled={rascunho.reviewFast === null}
            aria-describedby={`${idDoRapido}-efeito`}
            onCheckedChange={(ligado) => editar({ ...rascunho, reviewFast: ligado })}
          />
        </LinhaDeAjuste>
      </div>
      {!selecoes.length ? <p className={ui.nota}>O motor não mandou o catálogo de modelos: não há outra opção aqui.</p> : null}

      <PeDoFormulario
        oQue="a automação"
        alterado={alterado}
        alteracoes={Object.keys(corpo).length}
        mudouNoMotor={mudouNoMotor}
        conflitos={conflitosDaAutomacao(conflitos, chaves, rascunho)}
        aoDescartar={descartar}
        impedimento={impedimento}
        erro={null}
        acao={acao}
        controle={controle}
        ultimo={ultimo}
      />
    </>
  );
}

interface Props {
  config: ConfigDoSistema | undefined;
  modelos: Modelos | undefined;
  controle: ControleDeAcoes;
  impedimento: string | null;
  aoMudar(alterado: boolean): void;
  ultimo: UltimoSalvar | null;
}

export function Automacao({ config, modelos, controle, impedimento, aoMudar, ultimo }: Props) {
  const chaves = automacaoDe(config);
  if (!chaves) {
    return <p className={ui.nota}>Atenção: o motor não mandou as chaves de automação a esta tela.</p>;
  }
  return <EditorDaAutomacao chaves={chaves} modelos={modelos} limiteTotal={config?.globalParallelReviews} controle={controle} impedimento={impedimento} aoMudar={aoMudar} ultimo={ultimo} />;
}
