'use client';

// As peças comuns do Sistema: o par rótulo e valor (uma linha com o nome à esquerda e o valor à
// direita), e o pé de cada formulário, que diz o estado da edição (sem alteração, salvo,
// bloqueada, com erro, ou com N alterações por salvar) e oferece o Descartar e o Salvar.
import type { ReactNode } from 'react';
import { Botao, Chip, ui } from '@/componentes/ui';
import type { Acao } from '@/radar/acoes';
import type { ControleDeAcoes } from '../radar/useAcoes';
import { AcaoComPergunta } from './AcaoComPergunta';
import { Explicacao } from './Ajustes';
import estilos from './Sistema.module.css';

// `explicacao`: o texto longo do par, no (i) ao lado do nome
export function Par({ nome, explicacao, children }: { nome: string; explicacao?: string; children: ReactNode }) {
  return (
    <div className={estilos.par}>
      <dt className={explicacao ? estilos.tituloComExplicacao : undefined}>{nome}{explicacao ? <Explicacao sobre={nome}>{explicacao}</Explicacao> : null}</dt>
      <dd>{children}</dd>
    </div>
  );
}

// O desfecho do último salvar desta seção, para o pé dizer "Salvo às" ou o erro.
export interface UltimoSalvar {
  ok: boolean;
  // hora do aceite, já escrita ("14:31")
  hora: string;
}

interface Props {
  // como a tela chama o que está sendo editado: "a conta e a política", "a automação"
  oQue: string;
  alterado: boolean;
  // quantos campos o salvar leva
  alteracoes: number;
  mudouNoMotor: boolean;
  // os campos que a pessoa e o motor mudaram, cada um para um valor, já por extenso
  conflitos?: readonly string[];
  aoDescartar(): void;
  // por que o salvar está fechado (conexão, estado que não chegou), ou null
  impedimento: string | null;
  // o que no formulário não dá para mandar, ou null
  erro: string | null;
  // a ação de salvar, montada do rascunho; null quando não há o que mandar
  acao: Acao | null;
  controle: ControleDeAcoes;
  // o que o salvar manda, dito antes do botão
  nota?: string;
  ultimo?: UltimoSalvar | null;
}

export function PeDoFormulario({ oQue, alterado, alteracoes, mudouNoMotor, conflitos = [], aoDescartar, impedimento, erro, acao, controle, nota, ultimo }: Props) {
  const contagem = alteracoes === 1 ? '1 alteração por salvar.' : `${alteracoes} alterações por salvar.`;
  return (
    <div className={estilos.pe}>
      {mudouNoMotor ? (
        <div className={ui.nota} role="status">
          <p>
            Aviso: {oQue} mudou no motor enquanto você editava. O salvar leva só o que você alterou, e o que a outra pessoa mudou não é desfeito.
          </p>
          {conflitos.length ? (
            <ul>
              {conflitos.map((conflito) => <li key={conflito}>{conflito}</li>)}
            </ul>
          ) : null}
        </div>
      ) : null}
      {alterado && erro ? <p className={ui.erro} role="alert">Erro: {erro}</p> : null}
      {alterado && impedimento ? <p className={ui.nota}>Bloqueado: {impedimento}</p> : null}
      {alterado && ultimo && !ultimo.ok ? (
        <p className={ui.erro}>Erro ao salvar: o motor não gravou esta edição. Tente de novo.</p>
      ) : null}
      {alterado && !erro && !impedimento && acao && nota ? <p className={ui.mini}>{nota}</p> : null}
      {/* O pé fica sempre à vista (correção de 16/12/2026): sem alteração, Descartar e Salvar
          aparecem desabilitados, para quem chega saber que a troca só vale depois de salvar. O
          Salvar que envia, com o nome do que salva, só existe com a ação montada. */}
      <div className={estilos.rodape} data-alterado={alterado ? 'sim' : undefined}>
        <span className={ui.mini}>
          {alterado ? (alteracoes ? contagem : 'Alteração que o motor não aceita.') : null}
          {!alterado && ultimo?.ok ? <Chip tom="ok" pequeno>Salvo às {ultimo.hora}</Chip> : null}
          {!alterado && !ultimo?.ok ? 'Sem alteração.' : null}
        </span>
        <div className={ui.fila}>
          <button type="button" className={`${ui.botao} ${ui.fantasma}`} aria-label={`Descartar a edição de ${oQue}`} disabled={!alterado} onClick={aoDescartar}>Descartar</button>
          {alterado && !erro && !impedimento && acao
            ? <AcaoComPergunta acao={acao} controle={controle} ocupado="Salvando…" primario rotulo="Salvar" />
            : <Botao primario disabled>Salvar</Botao>}
        </div>
      </div>
    </div>
  );
}
