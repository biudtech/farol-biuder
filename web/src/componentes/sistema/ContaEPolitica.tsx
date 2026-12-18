'use client';

// A seção Conta revisora e política: quem é a conta, se o token do GitHub está presente (só
// a presença: o token nunca sai do motor), as organizações monitoradas e a política de
// aprovação. É só o miolo: a linha que abre é do Sistema.tsx. A política decide o que o motor
// PUBLICA sozinho no GitHub, e o revisor nunca espera: os seletores não oferecem `wait`, e a
// conta que chega com `wait` (posto por arquivo ou API) o mostra numa opção desabilitada. O
// salvar manda a POST /api/accounts/edit só os campos que a pessoa alterou nesta edição (a diferença entre o
// rascunho e o valor que ela viu ao começar), e toda mudança que amplia a publicação
// automática pergunta antes, dizendo o efeito exato contra o valor atual do motor
// (confirmacaoDoSistema).
import { Input, NativeSelect, Switch } from '@biudtech/ui';
import { Building2, SlidersHorizontal, UserCheck } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { Botao, Linha, ui } from '@/componentes/ui';
import type { ContaRevisora } from '@/contratos/sistema';
import type { Acao } from '@/radar/acoes';
import { dataHora } from '@/radar/formato';
import { rotaDoAssunto } from '@/sistema/assuntos';
import {
  OPCOES_DA_TELA, REGRAS_FIXAS, ROTULO_DO_DESFECHO, ampliacoesDaConta, camposAlterados, efeitoDaRevisaoAutomatica, efeitoDoDesfecho, fraseDaPolitica, marcaDaConta,
  notaDasRessalvasTravadas, organizacaoValida, rascunhoDaConta, refazerConta, rotuloDoValor, temOrganizacao, textoDoToken, textosDosConflitos,
  type Desfecho, type RascunhoDaConta,
} from '@/sistema/politica';
import type { ControleDeAcoes } from '../radar/useAcoes';
import { Grupo, LinhaDeAjuste } from './Ajustes';
import { Par, PeDoFormulario, type UltimoSalvar } from './Formulario';
import { useRascunho } from './useRascunho';
import estilos from './Sistema.module.css';

export const ALVO_DA_CONTA = 'sistema:conta';
const DESFECHOS: readonly Desfecho[] = ['onClean', 'onCaveats', 'onReject'];
const TETO_DA_ORGANIZACAO = 39;

interface PropsDoEditor {
  conta: ContaRevisora;
  controle: ControleDeAcoes;
  impedimento: string | null;
  aoMudar(alterado: boolean): void;
  ultimo: UltimoSalvar | null;
}

function EditorDaConta({ conta, controle, impedimento, aoMudar, ultimo }: PropsDoEditor) {
  const { valor: rascunho, partida, alterado, mudouNoMotor, conflitos, editar, descartar } = useRascunho<ContaRevisora, RascunhoDaConta>(conta, rascunhoDaConta, marcaDaConta, refazerConta);
  const [nova, setNova] = useState('');
  const [erroDaNova, setErroDaNova] = useState('');
  const campoDaNova = useRef<HTMLInputElement>(null);
  const idDaNova = useId();
  const idDoErroDaNova = useId();
  const idDaRevisao = useId();
  const idDosDesfechos = useId();
  useEffect(() => {
    aoMudar(alterado);
    return () => aoMudar(false);
  }, [alterado, aoMudar]);

  const campos = camposAlterados(partida, rascunho, conta);
  const temCampo = Object.keys(campos).length > 0;
  const acao: Acao | null = temCampo
    ? { tipo: 'conta', alvo: ALVO_DA_CONTA, nome: `@${conta.user}`, user: conta.user, campos, ampliacoes: ampliacoesDaConta(conta, campos) }
    : null;
  const limpoEspera = rascunho.onClean === 'wait';

  function adicionar(): void {
    const org = nova.trim();
    if (!organizacaoValida(org)) {
      setErroDaNova('Use o nome da organização como aparece no GitHub: letras, dígitos e hífen, sem hífen nas pontas.');
      return;
    }
    if (temOrganizacao(rascunho.owners, org)) {
      setErroDaNova(`${org} já está na lista.`);
      return;
    }
    editar({ ...rascunho, owners: [...rascunho.owners, org] });
    setNova('');
    setErroDaNova('');
  }

  function tirar(org: string): void {
    editar({ ...rascunho, owners: rascunho.owners.filter((outra) => outra !== org) });
    // o botão clicado sai da tela: o foco vai ao campo de acrescentar, que fica sempre
    campoDaNova.current?.focus();
  }

  return (
    <>
      <Grupo titulo="Organizações monitoradas" icone={<Building2 aria-hidden="true" focusable="false" />} explicacao="O motor só busca os PRs pedidos à conta nestas organizações.">
        {rascunho.owners.length ? (
          <ul className={estilos.listaDoGrupo} aria-label="Organizações monitoradas">
            {rascunho.owners.map((org) => (
              <li key={org} className={estilos.ajusteLinha}>
                <span className={estilos.rotuloDaLinha}>{org}</span>
                <button type="button" className={`${ui.botao} ${ui.pequeno} ${ui.fantasma} ${ui.textoDePerigo}`} aria-label={`Tirar ${org} das organizações monitoradas`} onClick={() => tirar(org)}>
                  Tirar
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className={estilos.linhaDeAviso}>Atenção: sem organização monitorada o motor não faz busca nenhuma.</p>
        )}
        <LinhaDeAjuste rotulo="Nova organização" htmlFor={idDaNova} largo>
          <div className={estilos.campoComBotao}>
            <Input
              id={idDaNova}
              ref={campoDaNova}
              size="sm"
              value={nova}
              maxLength={TETO_DA_ORGANIZACAO}
              autoComplete="off"
              spellCheck={false}
              placeholder="nome-da-organizacao"
              aria-invalid={erroDaNova ? true : undefined}
              aria-describedby={erroDaNova ? idDoErroDaNova : undefined}
              onChange={(evento) => { setNova(evento.target.value); setErroDaNova(''); }}
              onKeyDown={(evento) => {
                if (evento.key !== 'Enter') return;
                evento.preventDefault();
                adicionar();
              }}
            />
            <Botao pequeno fantasma onClick={adicionar}>Adicionar</Botao>
          </div>
        </LinhaDeAjuste>
      </Grupo>
      {erroDaNova ? <p id={idDoErroDaNova} className={ui.erro} role="alert">Erro: {erroDaNova}</p> : null}

      <Grupo titulo="Política de aprovação" icone={<SlidersHorizontal aria-hidden="true" focusable="false" />} explicacao={fraseDaPolitica(conta)}>
        <LinhaDeAjuste rotulo="Revisão automática" htmlFor={idDaRevisao} explicacao={efeitoDaRevisaoAutomatica(rascunho.autoReview)} idDaDescricao={`${idDaRevisao}-efeito`}>
          <Switch
            id={idDaRevisao}
            checked={rascunho.autoReview === true}
            aria-describedby={`${idDaRevisao}-efeito`}
            onCheckedChange={(ligado) => editar({ ...rascunho, autoReview: ligado })}
          />
        </LinhaDeAjuste>
        {DESFECHOS.map((campo, i) => {
          const opcoes = OPCOES_DA_TELA[campo];
          // Com o limpo em espera (só pode vir do motor) o com ressalvas é MOSTRADO em espera,
          // sem mexer no rascunho: trocar o limpo para publicar libera o campo.
          const travado = campo === 'onCaveats' && limpoEspera;
          const mostrado = travado ? 'wait' : rascunho[campo];
          const idDoCampo = `${idDosDesfechos}-${i}`;
          let efeito = mostrado === '' ? 'O motor não mandou este campo.' : efeitoDoDesfecho(campo, mostrado);
          if (travado) efeito = notaDasRessalvasTravadas(rascunho);
          // a linha curta só aparece quando o valor não é o de sempre (publicar sozinho)
          const curta = travado ? 'Em espera enquanto a revisão limpa esperar.' : mostrado === 'wait' ? 'Esperar só volta pelo arquivo ou pela API.' : mostrado === '' ? 'O motor não mandou este campo.' : undefined;
          return (
            <LinhaDeAjuste key={campo} rotulo={ROTULO_DO_DESFECHO[campo]} htmlFor={idDoCampo} descricao={curta} explicacao={efeito} idDaDescricao={`${idDoCampo}-efeito`} largo>
              <NativeSelect
                id={idDoCampo}
                size="sm"
                value={mostrado}
                disabled={travado}
                aria-describedby={`${idDoCampo}-efeito`}
                onChange={(evento) => editar({ ...rascunho, [campo]: evento.target.value })}
              >
                {mostrado === '' ? <option value="" disabled>O motor não mandou este campo</option> : null}
                {/* o esperar só aparece quando é o valor do motor, e não se escolhe: a tela nunca o manda */}
                {mostrado === 'wait' ? <option value="wait" disabled>{rotuloDoValor(campo, 'wait')}</option> : null}
                {opcoes.map((opcao) => <option key={opcao} value={opcao}>{rotuloDoValor(campo, opcao)}</option>)}
                {mostrado !== '' && mostrado !== 'wait' && !opcoes.includes(mostrado) ? <option value={mostrado}>{rotuloDoValor(campo, mostrado)}</option> : null}
              </NativeSelect>
            </LinhaDeAjuste>
          );
        })}
      </Grupo>

      <Linha className={estilos.recolhido} resumo="Regras fixas do motor">
        <p className={estilos.descricaoDaLinha}>Valem sempre: não são configuração.</p>
        <ul className={estilos.listaDoGrupo} aria-label="Regras fixas do motor">
          {REGRAS_FIXAS.map((regra) => (
            <li key={regra.titulo} className={estilos.ajusteLinha}>
              <div className={estilos.textoDaLinha}>
                <span className={estilos.rotuloDaLinha}>{regra.titulo}.</span>
                {' '}
                <p className={estilos.descricaoDaLinha}>{regra.efeito}</p>
              </div>
            </li>
          ))}
        </ul>
      </Linha>

      <PeDoFormulario
        oQue="a conta e a política"
        alterado={alterado}
        alteracoes={Object.keys(campos).length}
        mudouNoMotor={mudouNoMotor}
        conflitos={textosDosConflitos(conflitos, conta, rascunho)}
        aoDescartar={() => { descartar(); setNova(''); setErroDaNova(''); }}
        impedimento={impedimento}
        erro={alterado && !temCampo ? 'Não há mudança neste formulário que o motor aceite.' : null}
        acao={acao}
        controle={controle}
        ultimo={ultimo}
      />
    </>
  );
}

interface Props {
  // `undefined`: o motor não mandou a conta
  conta: ContaRevisora | undefined;
  controle: ControleDeAcoes;
  impedimento: string | null;
  aoMudar(alterado: boolean): void;
  ultimo: UltimoSalvar | null;
}

export function ContaEPolitica({ conta, controle, impedimento, aoMudar, ultimo }: Props) {
  if (!conta) return <p className={ui.nota}>Atenção: o motor não mandou a conta revisora a esta tela.</p>;
  return (
    <>
      <Grupo titulo="Conta" icone={<UserCheck aria-hidden="true" focusable="false" />}>
        <dl className={estilos.pares}>
          <Par nome="Conta revisora">{conta.user ? `@${conta.user}` : 'O motor ainda não tem conta revisora.'}</Par>
          <Par nome="Token do GitHub" explicacao="O login e o token vêm do motor e não mudam por aqui. Do token o motor informa a presença, não a validade.">{textoDoToken(conta.tokenOk)}</Par>
          {conta.limiteGhAte ? <Par nome="Limite do GitHub">Buscas paradas até {dataHora(conta.limiteGhAte) || 'hora não informada'}.</Par> : null}
          {conta.limitePlanoAte ? <Par nome="Limite do plano do Claude">No limite até {dataHora(conta.limitePlanoAte) || 'hora não informada'}.</Par> : null}
        </dl>
      </Grupo>
      {conta.regrasDeReview > 0 ? (
        <p className={ui.nota}>
          <span>
            {conta.regrasDeReview === 1 ? '1 organização tem regra própria' : `${conta.regrasDeReview} organizações têm regra própria`}, que vem antes desta política. <Link href={rotaDoAssunto('regras')}>Ver regras</Link>
          </span>
        </p>
      ) : null}
      {conta.user ? (
        <EditorDaConta conta={conta} controle={controle} impedimento={impedimento} aoMudar={aoMudar} ultimo={ultimo} />
      ) : (
        <p className={ui.vazio}>
          Sem conta revisora não há política a editar. Ela nasce quando o motor detecta o login do gh.
        </p>
      )}
    </>
  );
}
