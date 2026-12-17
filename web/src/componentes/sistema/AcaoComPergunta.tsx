'use client';

// O botão de uma ação do Sistema (salvar uma seção, encerrar uma sessão), com a pergunta antes
// do envio quando a ação pede (confirmacaoDa) e o próprio processo no botão enquanto ela está no
// ar ("Salvando…", "Encerrando…"). A pergunta abre no popup comum (Confirmacao, o AlertDialog do
// DS): o foco vai ao "Voltar sem enviar" ao abrir, volta ao botão ao cancelar e vai ao anúncio da
// tela ao enviar.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { confirmacaoDa, idDa, nomeDa, rotuloDa, type Acao } from '@/radar/acoes';
import { Botao, Confirmacao, Dica, Spinner, ui } from '@/componentes/ui';
import type { ControleDeAcoes } from '../radar/useAcoes';
import estilos from './Sistema.module.css';
import { ResultadoNoItem } from '../radar/ResultadoNoItem';

interface Props {
  acao: Acao;
  controle: ControleDeAcoes;
  // o que o botão diz enquanto a ação está no ar
  ocupado: string;
  primario?: boolean;
  pequeno?: boolean;
  // secundária em texto; `perigo` pinta o texto de vermelho (remover, revogar)
  fantasma?: boolean;
  perigo?: boolean;
  // o texto do botão, quando não é o rótulo da ação
  rotulo?: string;
  // só na ação de perigo: o botão vira só o ícone, com a Dica dizendo o rótulo (o Remover da linha)
  icone?: ReactNode;
}

export function AcaoComPergunta({ acao, controle, ocupado, primario, pequeno, fantasma, perigo, rotulo, icone }: Props) {
  const [perguntando, setPerguntando] = useState(false);
  const voltar = useRef<HTMLButtonElement>(null);
  const botao = useRef<HTMLDivElement>(null);
  // depois de cancelar, o foco volta ao botão da ação
  const devolverFoco = useRef(false);
  const confirmacao = confirmacaoDa(acao);
  // a ação mudou com a pergunta aberta e não pede mais confirmação: a pergunta fecha
  const aberta = perguntando && confirmacao !== null;
  if (perguntando && !confirmacao) setPerguntando(false);

  useEffect(() => {
    if (aberta) voltar.current?.focus();
    else if (devolverFoco.current) {
      devolverFoco.current = false;
      botao.current?.querySelector('button')?.focus();
    }
  }, [aberta]);

  const enviando = controle.emCurso(acao.alvo);
  const esteEnvia = enviando === idDa(acao);

  const fecharSemEnviar = (): void => { devolverFoco.current = true; setPerguntando(false); };
  const popup = (
    <Confirmacao
      aberta={aberta}
      titulo={confirmacao?.titulo ?? ''}
      texto={confirmacao?.texto ?? ''}
      confirmar={confirmacao?.confirmar ?? ''}
      rotuloDoConfirmar={confirmacao ? `${confirmacao.confirmar}: ${acao.nome}` : ''}
      perigo={Boolean(perigo)}
      voltar={voltar}
      aoVoltar={fecharSemEnviar}
      aoConfirmar={() => {
        setPerguntando(false);
        controle.focarResultado();
        void controle.disparar(acao);
      }}
    />
  );

  const aoClicar = (): void => {
    if (confirmacao) {
      setPerguntando(true);
      return;
    }
    void controle.disparar(acao);
  };

  // a ação que remove ou encerra: o texto em vermelho, como as do Radar (AcoesDoItem)
  if (perigo && icone) {
    return (
      <div ref={botao} className={estilos.botaoDaAcao}>
        <Dica rotulo={esteEnvia ? ocupado : rotulo ?? rotuloDa(acao)}>
          <button
            type="button"
            className={`${ui.botao} ${ui.fantasma} ${ui.textoDePerigo} ${estilos.iconeDePerigo}`}
            disabled={enviando !== null}
            aria-label={esteEnvia ? `${ocupado} ${nomeDa(acao)}` : nomeDa(acao)}
            onClick={aoClicar}
          >
            {esteEnvia ? <Spinner tamanho="p" /> : icone}
          </button>
        </Dica>
        <ResultadoNoItem resultado={controle.resultadoDe(acao.alvo)} />
        {popup}
      </div>
    );
  }

  if (perigo) {
    return (
      <div ref={botao} className={estilos.botaoDaAcao}>
        <button
          type="button"
          className={`${ui.botao} ${ui.fantasma} ${ui.textoDePerigo}${pequeno ? ` ${ui.pequeno}` : ''}`}
          disabled={enviando !== null}
          aria-label={esteEnvia ? `${ocupado} ${nomeDa(acao)}` : nomeDa(acao)}
          onClick={aoClicar}
        >
          {esteEnvia ? ocupado : rotulo ?? rotuloDa(acao)}
        </button>
        <ResultadoNoItem resultado={controle.resultadoDe(acao.alvo)} />
        {popup}
      </div>
    );
  }

  return (
    <div ref={botao} className={estilos.botaoDaAcao}>
      <Botao
        primario={primario}
        pequeno={pequeno}
        fantasma={fantasma}
        ocupado={esteEnvia ? ocupado : false}
        disabled={enviando !== null}
        aria-label={esteEnvia ? `${ocupado} ${nomeDa(acao)}` : nomeDa(acao)}
        onClick={aoClicar}
      >
        {rotulo ?? rotuloDa(acao)}
      </Botao>
      <ResultadoNoItem resultado={controle.resultadoDe(acao.alvo)} />
      {popup}
    </div>
  );
}
