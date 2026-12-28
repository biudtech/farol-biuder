'use client';

// Os perfis do Claude no assunto Claude, numa lista só e na ordem em que o motor os usa
// (src/sistema/perfis.ts). Cada perfil mostra sem clique o uso do plano, a validade do login
// (src/sistema/painel-do-plano.ts) e o Subir na ordem; o resto fica no detalhe,
// cada um fechado numa linha com a posição, o nome, o tipo e o estado, e aberto num clique com o
// uso do plano, a validade do login, qual é o padrão e as ações: Testar, Fazer ou Refazer login
// (só o de assinatura, pelo fluxo login-web do motor) e Subir na ordem. O perfil por chave de API
// não tem login: a chave entra e muda só pela API do motor, e a tela diz isso no lugar do botão.
//
// Pedido do dono de 28/12/2026: o topo do grupo diz por qual conta as revisões estão saindo
// agora e por que as de cima estão paradas (contaEmUso, src/sistema/painel-do-plano.ts), a linha
// dessa conta leva a marca "Em uso agora", e o pé do grupo cria perfil de assinatura
// (AdicionarPerfil.tsx).
//
// Decisão de 16/11/2026: o revisor não trava por gasto. O motor não tem teto, e a tela não
// mostra, não edita nem avisa teto. Esta tela não remove perfil, não cria perfil de chave de
// API e não tem campo para a chave.
import { Users } from 'lucide-react';
import { useId, useState } from 'react';
import { Botao, Chip, SetaDeAbrir, ui, type Tom } from '@/componentes/ui';
import { lerTesteDePerfil, type CampoDoTeste, type ConfigDoSistema, type PerfilDoClaude as Perfil, type LimiteDoPerfil, type PerfisDoClaude, type Saude, type TesteDePerfil, type UsoDoPlano } from '@/contratos/sistema';
import type { Acao } from '@/radar/acoes';
import { dataHora } from '@/radar/formato';
import { SO_PELA_API, entraPorLogin } from '@/sistema/login-web';
import { contaEmUso, linhasDoPainel, type LinhaDoPainel } from '@/sistema/painel-do-plano';
import { corpoDeSubir, idDoPadrao, impedimentoDaOrdem, nomeDoPerfil, ordemDeUso } from '@/sistema/perfis';
import type { Cliente } from '@/transporte/cliente';
import type { ControleDeAcoes } from '../radar/useAcoes';
import { AcaoComPergunta } from './AcaoComPergunta';
import { AdicionarPerfil } from './AdicionarPerfil';
import { Explicacao, Grupo } from './Ajustes';
import { Par } from './Formulario';
import { LoginWeb } from './LoginWeb';
import { useChamada } from './useChamada';
import estilos from './Sistema.module.css';

export const ROTA_DO_TESTE_DE_PERFIL = '/api/claude/profile-test';
export const ALVO_DA_ORDEM = 'sistema:ordem-dos-perfis';

const TIPO: Record<string, string> = { dir: 'Assinatura', apikey: 'Chave de API' };
const NOME_DO_CAMPO: Record<string, string> = { tipoAuth: 'Tipo de autenticação', chave: 'Chave', login: 'Login', email: 'E-mail', plano: 'Plano' };
const ORIGEM: Record<string, string> = {
  informado: 'informado na configuração',
  validado: 'validado pelo Claude Code',
  detectado: 'lido dos arquivos da pasta',
  inferido: 'inferido',
  desconhecido: 'desconhecido',
};

function textoDaCredencial(perfil: Perfil, pronto: boolean | undefined): string {
  if (perfil.kind === 'apikey') {
    if (perfil.temChave === true) return 'Chave presente. O motor não informa se ela vale: conferir exigiria uma chamada paga à Anthropic.';
    return perfil.temChave === false ? 'Chave ausente.' : 'O motor não informou.';
  }
  if (pronto === true) return 'Login presente na pasta do perfil. Se ele ainda vale, quem diz é o Testar ou a próxima sessão.';
  return pronto === false ? 'Sem login: a sessão de revisão não abre com este perfil.' : 'O motor não informou.';
}

// Por que a fila parou neste perfil: o uso lido antes da sessão (com a janela) ou a sessão que
// bateu no limite. null quando o perfil está livre.
export function textoDoLimite(limite: LimiteDoPerfil | undefined): string | null {
  if (!limite) return null;
  const quando = dataHora(limite.ate) || 'hora não informada';
  if (limite.origem === 'credencial') {
    return `Uma sessão teve o login recusado e o motor passou para o próximo perfil. Refazer login devolve este perfil na hora; sem isso, ele volta a ser tentado em ${quando}.`;
  }
  if (limite.origem === 'uso') {
    return `Fila automática parada pelo uso do plano lido antes da sessão${limite.janela ? ` (janela ${limite.janela} em 100%)` : ''}: volta em ${quando}, sem abrir sessão até lá.`;
  }
  return `Uma sessão bateu no limite do plano: volta em ${quando}${limite.estimado ? ' (hora estimada: o Claude não informou o reset)' : ''}.`;
}

function textoDoCampo(campo: CampoDoTeste): string {
  const valor = campo.valor === true ? 'sim' : campo.valor === false ? 'não' : campo.valor ?? 'não informado';
  const origem = campo.origem ? ORIGEM[campo.origem] ?? campo.origem : 'origem não informada';
  return `${valor} (${origem}${campo.motivo ? `: ${campo.motivo}` : ''})`;
}

function ResultadoDoTeste({ teste }: { teste: TesteDePerfil }) {
  if (!teste.ok) return <p className={ui.erro}>Erro: o motor não testou o perfil{teste.motivo ? `: ${teste.motivo}` : teste.code ? ` (${teste.code})` : ' e não disse o motivo'}.</p>;
  return (
    <>
      <p className={ui.mini}>O motor testou o perfil e não gravou nada.{teste.aviso ? ` Aviso: ${teste.aviso}.` : ''}</p>
      <dl className={estilos.pares}>
        {Object.entries(teste.campos).map(([nome, campo]) => <Par key={nome} nome={NOME_DO_CAMPO[nome] ?? nome}>{textoDoCampo(campo)}</Par>)}
      </dl>
    </>
  );
}

// O uso de uma janela do plano: o texto e uma barra decorativa (a largura é atributo do SVG,
// porque a CSP recusa estilo em linha).
function BarraDaJanela({ rotulo, pct, volta, desatualizado }: { rotulo: string; pct: number | null; volta?: string; desatualizado?: boolean }) {
  const texto = `${pct === null ? 'sem dado' : `${pct}% usado`}${volta ? `, volta ${volta}` : ''}${desatualizado ? ' (leitura desatualizada)' : ''}`;
  return (
    <div className={estilos.janela}>
      <div className={estilos.cabecaDaJanela}>
        <span className={estilos.nome}>{rotulo}</span>
        <span className={ui.mini}>{texto}</span>
      </div>
      {pct !== null ? (
        <span className={estilos.barraDoUso} aria-hidden="true">
          <svg viewBox="0 0 100 8" preserveAspectRatio="none" focusable="false">
            <rect className={estilos.cheioDoUso} x={0} y={0} width={pct} height={8} />
          </svg>
        </span>
      ) : null}
    </div>
  );
}

function estadoDoPerfil(perfil: Perfil, pronto: boolean | undefined, uso: UsoDoPlano | undefined, limite?: LimiteDoPerfil): { tom: Tom; texto: string } {
  if (limite?.origem === 'credencial') return { tom: 'ruim', texto: 'Login recusado' };
  if (limite) return { tom: 'aviso', texto: 'No limite do plano' };
  if (perfil.kind === 'apikey') {
    if (perfil.temChave === true) return { tom: 'ok', texto: 'Chave presente' };
    return { tom: perfil.temChave === false ? 'ruim' : 'neutro', texto: perfil.temChave === false ? 'Sem chave' : 'Sem dado' };
  }
  if (uso?.faixaDoLogin === 'vencido') return { tom: 'ruim', texto: 'Login vencido' };
  if (pronto === true) return uso?.faixaDoLogin ? { tom: 'aviso', texto: 'Login perto de vencer' } : { tom: 'ok', texto: 'Pronto' };
  return { tom: pronto === false ? 'ruim' : 'neutro', texto: pronto === false ? 'Sem login' : 'Sem dado' };
}

interface PropsDoPerfil {
  perfil: Perfil;
  // o que o perfil mostra sem clique: janelas do plano, validade do login e volta do limite
  linha: LinhaDoPainel | undefined;
  posicao: number;
  padrao: boolean;
  // é por este perfil que a próxima sessão sai
  emUso: boolean;
  pronto: boolean | undefined;
  uso: UsoDoPlano | undefined;
  limite?: LimiteDoPerfil;
  cliente: Pick<Cliente, 'post'>;
  controle: ControleDeAcoes;
  subir: Acao | null;
  impedimentoDaOrdem: string | null;
  impedimento: string | null;
  // o nome de outro perfil pelo id (o login aberto no motor pode ser de outro)
  nomeDoOutro(id: string): string;
}

function LinhaDoPerfil({ perfil, linha, posicao, padrao, emUso, pronto, uso, limite, cliente, controle, subir, impedimentoDaOrdem: semOrdem, impedimento, nomeDoOutro }: PropsDoPerfil) {
  const [aberto, setAberto] = useState(false);
  const teste = useChamada<TesteDePerfil>();
  const idDoDetalhe = useId();
  const nome = nomeDoPerfil(perfil);
  const deChave = perfil.kind === 'apikey';
  const estado = estadoDoPerfil(perfil, pronto, uso, limite);
  const parada = textoDoLimite(limite);

  return (
    <li className={estilos.perfil} data-padrao={padrao ? 'sim' : undefined} data-em-uso={emUso ? 'sim' : undefined}>
      <h3 className={estilos.cabecaDoPerfil}>
        <button type="button" className={estilos.abreOPerfil} aria-expanded={aberto} aria-controls={idDoDetalhe} onClick={() => setAberto((antes) => !antes)}>
          <span className={estilos.posicao} aria-hidden="true">{posicao}</span>
          <span className={estilos.nomeDoPerfil}>
            <span className={estilos.nome}>{nome}</span>
            <span className={ui.mini}>{TIPO[perfil.kind ?? ''] ?? 'Tipo que esta tela não conhece'}{padrao ? ' · perfil padrão' : ''}</span>
          </span>
          {emUso ? <Chip pequeno tom="ok">Em uso agora</Chip> : null}
          <Chip pequeno tom={estado.tom}>{estado.texto}</Chip>
          <SetaDeAbrir />
        </button>
      </h3>
      {linha ? (
        <div className={estilos.resumoDoPerfil}>
          {linha.janelas.map((janela, i) => (
            <BarraDaJanela key={i} rotulo={janela.nome} pct={janela.pct} volta={janela.volta} desatualizado={linha.desatualizado} />
          ))}
          {linha.semJanela && !deChave ? <p className={ui.mini}>{linha.semJanela}</p> : null}
          {linha.noLimite ? <p className={ui.mini}>{limite?.origem === 'credencial' ? 'Login recusado, fora da escolha' : 'No limite do plano'}: {linha.noLimite}.</p> : null}
          <div className={estilos.peDoResumo}>
            {/* o perfil de chave numa linha só, ao lado do Subir na ordem: sem janela de plano e sem
                login (antes eram três frases que repetiam "Chave de API") */}
            {deChave ? <p className={`${ui.mini} ${estilos.validadeDoPainel}`}>Sem janela de plano nem login para renovar.</p> : (
              <p className={estilos.validadeDoPainel}>
                <span className={estilos.nome}>Login</span>
                <span className={estilos.textoDaValidade}>{linha.validade.texto}</span>
              </p>
            )}
            {subir && !semOrdem && !impedimento ? <AcaoComPergunta acao={subir} controle={controle} ocupado="Subindo…" pequeno fantasma /> : null}
          </div>
          {posicao > 1 && semOrdem ? <p className={ui.nota}>Subir na ordem fechado: {semOrdem}</p> : null}
          {posicao > 1 && !semOrdem && impedimento ? <p className={ui.nota}>Subir na ordem fechado: {impedimento}</p> : null}
        </div>
      ) : null}
      <div id={idDoDetalhe} className={estilos.detalheDoPerfil} hidden={!aberto}>
        <dl className={estilos.pares}>
          <Par nome="Na ordem de uso">{padrao ? `${posicao}º, o perfil padrão: a sessão começa por ele` : `${posicao}º: entra quando os de cima estão no limite do plano`}</Par>
          {parada ? <Par nome={limite?.origem === 'credencial' ? 'Login recusado' : 'Limite do plano'}>{parada}</Par> : null}
          <Par nome="Credencial">{textoDaCredencial(perfil, pronto)}</Par>
          {perfil.baseUrl ? <Par nome="Endereço para onde a chave vai">{perfil.baseUrl}</Par> : null}
        </dl>

        <div className={`${ui.fila} ${estilos.tituloComExplicacao}`}>
          <Botao
            pequeno
            fantasma
            ocupado={teste.carregando ? 'Testando…' : false}
            aria-label={teste.carregando ? `Testando o perfil ${nome}` : `Testar o perfil ${nome}`}
            onClick={() => { void teste.chamar((sinal) => cliente.post(ROTA_DO_TESTE_DE_PERFIL, { profileId: perfil.id }, lerTesteDePerfil, { sinal })); }}
          >
            Testar
          </Botao>
          <Explicacao sobre={`o Testar do perfil ${nome}`} id={`${idDoDetalhe}-testar`}>
            {deChave
              ? 'Testar confere só que o perfil existe e que tem chave preenchida. Não chama a Anthropic: não consome nada, e por isso não prova que a chave vale. Nada é gravado.'
              : 'Testar roda a verificação de login do Claude Code no motor, contra uma cópia da configuração do perfil: diz se há login e de quem. Não chama modelo, não consome o plano e não grava nada.'}
          </Explicacao>
        </div>
        <div role="status" aria-live="polite" aria-label={`Resultado do teste do perfil ${nome}`}>
          {teste.carregando ? <p className={ui.mini}>O motor está testando o perfil.</p> : null}
          {!teste.carregando && teste.erro ? <p className={ui.erro}>Erro: {teste.erro}</p> : null}
          {!teste.carregando && !teste.erro && teste.dados ? <ResultadoDoTeste teste={teste.dados} /> : null}
        </div>

        {entraPorLogin(perfil.kind) ? (
          <LoginWeb cliente={cliente} profileId={perfil.id} nome={nome} impedimento={impedimento} nomeDoPerfil={nomeDoOutro} semLogin={pronto === false} />
        ) : (
          <p className={ui.mini}>{SO_PELA_API}</p>
        )}
      </div>
    </li>
  );
}

interface Props {
  cliente: Pick<Cliente, 'post'>;
  config: ConfigDoSistema | undefined;
  perfis: PerfisDoClaude | undefined;
  saude: Saude | null | undefined;
  controle: ControleDeAcoes;
  impedimento: string | null;
}

export function PerfilDoClaude({ cliente, config, perfis, saude, controle, impedimento }: Props) {
  const lista = config?.claudeProfiles;
  const segredos = config?.segredosDescartados ?? 0;
  const ordem = ordemDeUso(config);
  const padrao = idDoPadrao(config);
  const semOrdem = impedimentoDaOrdem(config);

  const nomeDoOutro = (id: string): string => {
    const outro = lista?.find((p) => p.id === id);
    return outro ? nomeDoPerfil(outro) : id;
  };

  const acaoDeSubir = (perfil: Perfil): Acao | null => {
    const corpo = corpoDeSubir(config, perfil.id);
    return corpo ? { tipo: 'ordemDosPerfis', alvo: ALVO_DA_ORDEM, nome: nomeDoPerfil(perfil), perfil: perfil.id, corpo } : null;
  };

  const painel = linhasDoPainel(config, perfis);
  const uso = contaEmUso(config, perfis, (id) => saude?.claudeAuth.find((p) => p.id === id)?.ready === false);

  return (
    <>
      {segredos > 0 ? (
        <p className={ui.erro} role="alert">
          Atenção: o motor mandou {segredos} campo(s) com cara de segredo junto dos perfis. Esta tela os descartou sem guardar nem mostrar, mas isso é defeito do motor: avise quem o mantém.
        </p>
      ) : null}
      {!lista ? <p className={ui.nota}>Atenção: o motor não mandou a lista de perfis do Claude a esta tela.</p> : null}
      {lista && !lista.length ? <p className={ui.vazio}>O motor não tem perfil do Claude: nenhuma sessão de revisão abre até existir um perfil com login. Crie o primeiro em Adicionar perfil, logo abaixo.</p> : null}
      {lista?.length && !padrao ? <p className={ui.nota}>Nenhum perfil padrão: a sessão começa pelo primeiro utilizável.</p> : null}
      {lista ? (
        <Grupo titulo="Perfis, na ordem de uso" icone={<Users aria-hidden="true" focusable="false" />} explicacao="O motor começa pelo primeiro perfil fora do limite do plano e, no limite ou com o login recusado, passa sozinho para o próximo; o topo diz por qual conta as revisões estão saindo agora. Adicionar perfil cria um perfil de assinatura, por último na ordem. Remover perfil, criar perfil de chave de API e trocar a chave são só pela API do motor.">
        {uso ? (
          <div className={estilos.contaEmUso} role="status" aria-label="Conta em uso agora">
            {uso.frases.map((frase, i) => <p key={frase} className={i > 0 ? ui.mini : uso.tom === 'ruim' ? ui.erro : undefined}>{frase}</p>)}
          </div>
        ) : null}
        {ordem.length ? (
        <ol className={estilos.perfis} aria-label="Perfis do Claude, na ordem de uso">
          {ordem.map((perfil, i) => (
            <LinhaDoPerfil
              key={perfil.id}
              perfil={perfil}
              linha={painel.find((l) => l.id === perfil.id)}
              posicao={i + 1}
              padrao={padrao === perfil.id}
              emUso={uso?.id === perfil.id}
              pronto={saude?.claudeAuth.find((p) => p.id === perfil.id)?.ready}
              uso={perfis && Object.hasOwn(perfis.uso, perfil.id) ? perfis.uso[perfil.id] : undefined}
              limite={perfis?.limites && Object.hasOwn(perfis.limites, perfil.id) ? perfis.limites[perfil.id] : undefined}
              cliente={cliente}
              controle={controle}
              subir={i > 0 ? acaoDeSubir(perfil) : null}
              impedimentoDaOrdem={semOrdem}
              impedimento={impedimento}
              nomeDoOutro={nomeDoOutro}
            />
          ))}
        </ol>
        ) : null}
        <AdicionarPerfil cliente={cliente} config={config} impedimento={impedimento} />
        </Grupo>
      ) : null}
    </>
  );
}
