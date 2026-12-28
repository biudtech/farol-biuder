'use client';

// Adicionar perfil do Claude pela tela (pedido do dono de 28/12/2026). A tela manda só o nome
// (POST /api/claude/profile-add, { label }): o motor gera o id, cria um perfil de assinatura por
// último na ordem de uso e não mexe no padrão nem nos perfis que já existem. O login vem depois,
// pelo Fazer login do perfil (LoginWeb.tsx). A lista se atualiza pelo estado que o motor empurra:
// aqui não há cópia local dos perfis. Perfil de chave de API e remover perfil seguem só pela API.
// O erro (do nome, do motor ou da rede) é um estado só daqui, que some ao digitar e ao cancelar,
// e toda recusa devolve o foco ao campo, que durante o pedido fica só de leitura (campo
// desabilitado perde o foco).
import { useEffect, useId, useRef, useState } from 'react';
import { Botao, ui } from '@/componentes/ui';
import { lerPerfilAdicionado, type ConfigDoSistema, type PerfilAdicionado } from '@/contratos/sistema';
import { mensagemDaFalha } from '@/historico/consulta';
import { ROTA_DE_ADICIONAR_PERFIL, TETO_DO_NOME_DO_PERFIL, fraseDaRecusaDeAdicionar, nomeLimpo, recusaDoNome } from '@/sistema/perfis';
import type { Cliente } from '@/transporte/cliente';
import { useChamada } from './useChamada';
import estilos from './Sistema.module.css';

interface Props {
  cliente: Pick<Cliente, 'post'>;
  config: ConfigDoSistema | undefined;
  impedimento: string | null;
}

export function AdicionarPerfil({ cliente, config, impedimento }: Props) {
  const [aberto, setAberto] = useState(false);
  const [nome, setNome] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [criado, setCriado] = useState<string | null>(null);
  const pedido = useChamada<PerfilAdicionado>();
  const idDoNome = useId();
  const idDaAjuda = useId();
  // ao abrir, o foco vai ao campo (o botão que abriu sai da tela)
  const campo = useRef<HTMLInputElement>(null);
  useEffect(() => { if (aberto) campo.current?.focus(); }, [aberto]);

  const fechar = (): void => {
    setAberto(false);
    setNome('');
    setErro(null);
  };
  const recusar = (frase: string): void => {
    setErro(frase);
    campo.current?.focus();
  };

  async function enviar(): Promise<void> {
    const limpo = nomeLimpo(nome);
    const semServir = recusaDoNome(nome, config);
    if (semServir) return recusar(semServir);
    setErro(null);
    let falha = '';
    const r = await pedido.chamar(async (sinal) => {
      const resposta = await cliente.post(ROTA_DE_ADICIONAR_PERFIL, { label: limpo }, lerPerfilAdicionado, { sinal });
      if (!resposta.ok) falha = mensagemDaFalha(resposta);
      return resposta;
    });
    // sem resposta e sem frase: o pedido foi cancelado (a página saiu)
    if (!r) { if (falha) recusar(falha); return; }
    if (!r.ok) return recusar(fraseDaRecusaDeAdicionar(r.code, r.erro));
    fechar();
    setCriado(limpo);
  }

  return (
    <div className={estilos.adicionarPerfil}>
      {!aberto ? (
        <Botao pequeno disabled={impedimento !== null} onClick={() => { setCriado(null); setAberto(true); }}>Adicionar perfil</Botao>
      ) : (
        <form className={estilos.formulario} aria-label="Adicionar perfil do Claude" onSubmit={(evento) => { evento.preventDefault(); void enviar(); }}>
          <div className={estilos.campo}>
            <label className={ui.rotulo} htmlFor={idDoNome}>Nome do perfil</label>
            <input
              id={idDoNome}
              ref={campo}
              className={ui.campo}
              type="text"
              autoComplete="off"
              maxLength={TETO_DO_NOME_DO_PERFIL}
              value={nome}
              aria-describedby={idDaAjuda}
              readOnly={pedido.carregando}
              onChange={(evento) => { setNome(evento.target.value); setErro(null); }}
            />
          </div>
          <p id={idDaAjuda} className={ui.mini}>
            Cria um perfil de assinatura, por último na ordem de uso, sem mexer no padrão nem nos outros perfis. O login é feito depois, no próprio perfil. Perfil de chave de API continua só pela API do motor.
          </p>
          <div className={ui.fila}>
            <Botao pequeno fantasma disabled={pedido.carregando} onClick={fechar}>Cancelar</Botao>
            <Botao pequeno primario type="submit" disabled={impedimento !== null} ocupado={pedido.carregando ? 'Adicionando…' : false}>Adicionar</Botao>
          </div>
        </form>
      )}
      {impedimento ? <p className={ui.nota}>Adicionar perfil fechado: {impedimento}</p> : null}
      <div role="status" aria-live="polite" aria-label="Resultado do Adicionar perfil">
        {erro ? <p className={ui.erro}>Erro: {erro}</p> : null}
        {!erro && criado ? <p className={ui.mini}>Perfil {criado} criado, por último na ordem de uso. Abra o perfil na lista e faça o login: sem login ele não entra na troca.</p> : null}
      </div>
    </div>
  );
}
