'use client';

// Pôr uma pessoa no Time antes da primeira revisão de um PR dela: o login do GitHub (obrigatório)
// e o papel (opcional). Vai pelo mesmo caminho do salvar de perfil, `people` em POST
// /api/settings, que troca o mapa inteiro. Logo antes de enviar, a tela relê o mapa no motor e o
// corpo sai dele com a pessoa nova a mais (comPessoaNova): o perfil que outra aba gravou depois
// do último estado que chegou aqui fica. Só se oferece com o estado desta conexão já chegado. Quem
// já está no mapa (o daqui ou o relido) não entra de novo: o perfil dela se edita no dossiê.
//
// Abre no Dialog do DS (correção de 16/12/2026): no computador, um popup centrado sobre a lista,
// sem empurrar a página; no celular, uma página inteira (campo de digitar não vai em painel). Os
// campos em largura inteira, Cancelar em texto e Adicionar ao Time à direita (no celular, em cima).
// Esc, o X e Cancelar fecham sem enviar; o foco volta ao botão que abriu.
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Field, FieldError, FieldLabel, Input, NativeSelect, NativeSelectOption } from '@biudtech/ui';
import { useEffect, useRef, useState } from 'react';
import type { PessoasCruas } from '@/contratos/time';
import { idDa, type Acao } from '@/radar/acoes';
import { PAPEIS } from '@/time/taxonomia';
import { chaveDaPessoa, comPessoaNova, loginDigitado, loginValido, motivoQueImpedeSalvar, type RelerPessoas } from '@/time/time';
import type { Conexao } from '@/transporte/cliente';
import type { ControleDeAcoes, ResultadoDaAcao } from '../radar/useAcoes';
import { Botao, ui } from '../ui';
import estilos from './Time.module.css';
import { ResultadoNoItem } from '../radar/ResultadoNoItem';

// o alvo da ação: um só, para dois envios seguidos não correrem juntos
export const ALVO_DA_PESSOA_NOVA = 'time:nova';

interface Props {
  cru: PessoasCruas | undefined;
  // os logins que a lista mostra (dossiê ou perfil), para dizer que a pessoa já está no Time
  conhecidos: readonly string[];
  conexao: Conexao;
  emDia: boolean;
  controle: ControleDeAcoes;
  relerPessoas: RelerPessoas;
  aoFechar(): void;
}

function problemaDoLogin(login: string, cru: PessoasCruas | undefined, conhecidos: readonly string[]): string | null {
  if (!login) return 'Digite o login do GitHub.';
  if (!loginValido(login)) return 'Login do GitHub tem só letras, dígitos e hífen (sem hífen na ponta nem dois seguidos), até 39.';
  const chave = chaveDaPessoa(login);
  if (conhecidos.some((outro) => chaveDaPessoa(outro) === chave) || Object.keys(cru ?? {}).some((outro) => chaveDaPessoa(outro) === chave)) {
    return `@${login} já está no Time: o papel dela se edita no dossiê.`;
  }
  return null;
}

export function AdicionarPessoa({ cru, conhecidos, conexao, emDia, controle, relerPessoas, aoFechar }: Props) {
  const [texto, setTexto] = useState('');
  const [relendo, setRelendo] = useState(false);
  const [falhaDoEnvio, setFalhaDoEnvio] = useState('');
  const [papel, setPapel] = useState('');
  const [tentou, setTentou] = useState(false);
  // fechado no meio da releitura (Esc, X, clique fora ou Cancelar), o envio não segue
  const fechado = useRef(false);
  useEffect(() => { fechado.current = false; return () => { fechado.current = true; }; }, []);

  const login = loginDigitado(texto);
  const problema = problemaDoLogin(login, cru, conhecidos);
  const impedimento = motivoQueImpedeSalvar({ cru, conexao, emDia });
  const enviando = controle.emCurso(ALVO_DA_PESSOA_NOVA);
  // a recusa do motor aparece junto do botão, até a pessoa editar o formulário ou o resultado sair
  // sozinho (useAcoes): nada invisível, nada eterno
  const resultado = controle.resultadoDe(ALVO_DA_PESSOA_NOVA);
  const [erroEditado, setErroEditado] = useState<ResultadoDaAcao | null>(null);
  const erroDoMotor = resultado?.tom === 'erro' && resultado !== erroEditado ? resultado : null;
  const pessoas = cru && !problema ? comPessoaNova(cru, login, papel) : null;
  const acao: Acao | null = pessoas ? { tipo: 'perfil', alvo: ALVO_DA_PESSOA_NOVA, nome: `@${login}`, login, pessoas, nova: true } : null;
  const mostrarProblema = tentou && problema !== null;

  return (
    <Dialog open onOpenChange={(abrir) => { if (!abrir) aoFechar(); }}>
      <DialogContent size="sm" className={estilos.popupDaPessoa}>
        <form
          className={estilos.novaPessoa}
          aria-label="Adicionar pessoa ao Time"
          onSubmit={(evento) => {
            evento.preventDefault();
            setTentou(true);
            if (!acao || impedimento || enviando !== null || relendo) return;
            setRelendo(true);
            setFalhaDoEnvio('');
            void relerPessoas().then(async (lido) => {
              if (fechado.current) return;
              setRelendo(false);
              if (!lido.ok) { setFalhaDoEnvio(lido.texto); return; }
              const atuais = comPessoaNova(lido.pessoas, login, papel);
              if (!atuais) { setFalhaDoEnvio(`@${login} já está no Time no motor: o papel dela se edita no dossiê.`); return; }
              if (await controle.disparar({ ...acao, pessoas: atuais })) aoFechar();
            });
          }}
        >
          <DialogHeader>
            <DialogTitle className={estilos.tituloDoFormulario}>Adicionar pessoa</DialogTitle>
            <DialogDescription className={ui.mini}>O dossiê começa na primeira revisão resolvida de um PR dela.</DialogDescription>
          </DialogHeader>
          <div className={estilos.camposDaPessoa}>
            <Field invalid={mostrarProblema}>
              <FieldLabel>Login do GitHub</FieldLabel>
              <Input
                type="text"
                value={texto}
                maxLength={40}
                aria-required="true"
                autoComplete="off"
                spellCheck={false}
                placeholder="ex.: maria-souza"
                onChange={(evento) => { setTexto(evento.target.value); setErroEditado(resultado); }}
              />
              <FieldError>{mostrarProblema ? problema : null}</FieldError>
            </Field>
            <Field>
              <FieldLabel>Papel (opcional)</FieldLabel>
              <NativeSelect value={papel} onChange={(evento) => { setPapel(evento.target.value); setErroEditado(resultado); }}>
                <NativeSelectOption value="">Sem papel</NativeSelectOption>
                {PAPEIS.map(([valor, rotulo]) => <NativeSelectOption key={valor} value={valor}>{rotulo}</NativeSelectOption>)}
              </NativeSelect>
            </Field>
          </div>
          {impedimento ? <p className={ui.erro}>Bloqueado: {impedimento}</p> : null}
          {falhaDoEnvio ? <p className={ui.erro} role="alert">{falhaDoEnvio}</p> : null}
          <ResultadoNoItem resultado={erroDoMotor} />
          <DialogFooter className={estilos.acoesDaPessoaNova}>
            <Botao fantasma onClick={aoFechar}>Cancelar</Botao>
            <Botao type="submit" primario ocupado={relendo || (acao && enviando === idDa(acao)) ? 'Adicionando…' : false} disabled={impedimento !== null || enviando !== null || relendo}>
              Adicionar ao Time
            </Botao>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
