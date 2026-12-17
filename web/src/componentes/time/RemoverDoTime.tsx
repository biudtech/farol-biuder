'use client';

// Remover a pessoa do Time: um botão em texto vermelho, discreto, que pergunta no popup comum antes de enviar. A
// pergunta é a de confirmacaoDa (src/radar/acoes.ts), que diz as três coisas apagadas, o que
// continua e que não se desfaz. Enquanto a remoção está no ar o botão diz "Removendo…"; com o
// salvar da mesma pessoa no ar (mesmo alvo), ele fica desabilitado.
import { Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { confirmacaoDa, idDa, type Acao } from '@/radar/acoes';
import type { ControleDeAcoes } from '../radar/useAcoes';
import { Confirmacao, Spinner, ui } from '../ui';
import estilos from './Time.module.css';
import { ResultadoNoItem } from '../radar/ResultadoNoItem';

interface Props {
  acao: Extract<Acao, { tipo: 'removerAutor' }>;
  controle: ControleDeAcoes;
}

export function RemoverDoTime({ acao, controle }: Props) {
  const [perguntando, setPerguntando] = useState(false);
  // a pergunta fechou sem enviar: o foco volta ao botão
  const devolverFoco = useRef(false);
  const voltar = useRef<HTMLButtonElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const confirmacao = confirmacaoDa(acao);
  const enviando = controle.emCurso(acao.alvo);
  const removendo = enviando === idDa(acao);

  useEffect(() => {
    if (perguntando) {
      voltar.current?.focus();
      return;
    }
    if (devolverFoco.current) {
      devolverFoco.current = false;
      area.current?.querySelector('button')?.focus();
    }
  }, [perguntando]);

  const fechar = (): void => {
    devolverFoco.current = true;
    setPerguntando(false);
  };

  return (
    <div ref={area} className={estilos.remover}>
      {/* a ação destrutiva é texto vermelho, discreto, no fim do dossiê; pergunta antes de enviar */}
      <button
        type="button"
        className={`${ui.botao} ${ui.pequeno} ${ui.fantasma} ${ui.textoDePerigo}`}
        disabled={enviando !== null}
        onClick={() => setPerguntando(true)}
        aria-label={removendo ? undefined : `Remover ${acao.nome} do Time`}
      >
        {removendo ? <><Spinner tamanho="p" />Removendo…</> : <><Trash2 aria-hidden="true" className={estilos.iconeDaAcao} />Remover do Time</>}
      </button>
      <ResultadoNoItem resultado={controle.resultadoDe(acao.alvo)} />
      <Confirmacao
        aberta={perguntando && confirmacao !== null}
        titulo={confirmacao?.titulo ?? ''}
        texto={confirmacao?.texto ?? ''}
        confirmar={confirmacao?.confirmar ?? ''}
        rotuloDoConfirmar={confirmacao ? `${confirmacao.confirmar}: ${acao.nome}` : ''}
        voltar={voltar}
        aoVoltar={fechar}
        aoConfirmar={() => {
          // enviou: o botão de remover fica ocupado, e o foco vai ao anúncio da tela
          setPerguntando(false);
          controle.focarResultado();
          void controle.disparar(acao);
        }}
      />
    </div>
  );
}
