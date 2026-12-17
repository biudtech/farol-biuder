'use client';

// "Checar agora", no cabeçalho do Radar, ao lado do "Revisar um PR" (antes morava dentro do
// painel do Revisar um PR, que é outra tarefa). Normalmente é só o ícone, com a Dica dizendo a
// última e a próxima checagem; quando um aviso do motor pede a checagem (a checagem falhou, a
// conta ficou sem token), vira botão de texto, ainda secundário: o principal da tela continua
// sendo o "Revisar um PR", à direita. Enquanto a checagem está no ar, desabilitado com o spinner.
// O que o motor respondeu aparece flutuando logo abaixo do ícone, sem empurrar o cabeçalho, e some
// sozinho (ResultadoNoItem); para o
// leitor de tela, quem fala é o anúncio da tela (AnuncioDaTela).
import { RefreshCw } from 'lucide-react';
import { memo, useId } from 'react';
import { Dica, Spinner, ui } from '@/componentes/ui';
import { CHECAR } from '@/radar/acoes';
import { ResultadoNoItem } from './ResultadoNoItem';
import type { ControleDeAcoes } from './useAcoes';
import estilos from './Radar.module.css';

interface Props {
  // o estado da checagem numa linha ("Última checagem: 16/12, 23:34. Próxima: 16/12, 23:39.")
  checagem: string;
  controle: ControleDeAcoes;
  // um aviso do motor pede a checagem: o botão ganha o texto
  comTexto?: boolean;
}

export const ChecarAgora = memo(function ChecarAgora({ checagem, controle, comTexto }: Props) {
  const idDaChecagem = useId();
  const enviando = controle.emCurso(CHECAR.alvo) !== null;
  const botao = (
    <button
      type="button"
      className={`${ui.botao} ${ui.fantasma} ${comTexto ? '' : estilos.botaoDeIcone}`}
      disabled={enviando}
      aria-label={enviando ? 'Enviando: Checar agora' : 'Checar agora'}
      aria-describedby={checagem ? idDaChecagem : undefined}
      onClick={() => { void controle.disparar(CHECAR); }}
    >
      {enviando ? <Spinner tamanho="p" /> : <RefreshCw aria-hidden="true" />}
      {comTexto ? (enviando ? 'Checando…' : 'Checar agora') : null}
    </button>
  );
  return (
    <span className={estilos.checarAgora}>
      {comTexto || !checagem ? botao : <Dica rotulo={checagem}>{botao}</Dica>}
      {checagem ? <span id={idDaChecagem} className={ui.soLeitor}>{checagem}</span> : null}
      <span className={estilos.resultadoDoChecar}>
        <ResultadoNoItem resultado={controle.resultadoDe(CHECAR.alvo)} />
      </span>
    </span>
  );
});
