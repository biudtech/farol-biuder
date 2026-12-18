'use client';

// O período, os filtros e a busca do Consumo (redesenho, lote 5). Quem recorta é o motor: aqui
// só se escolhe. No topo, os períodos prontos (Hoje, 7, 30 e 90 dias, que terminam no hoje do
// motor). Embaixo, a busca à vista e o botão Filtrar, que abre o repositório, o autor, o modelo, o
// perfil e "Outro período" com De e Até (campos do DS). O que estiver escolhido vira pílula, com o botão que a tira, e
// Limpar filtros. As opções são as que o motor listou; valor do endereço que não está nelas
// continua escolhido, dizendo de onde veio. A busca espera um instante depois da última tecla.
import { Chip as ChipDoDs, Input, NativeSelect } from '@biudtech/ui';
import { Info, Search, SlidersHorizontal, X } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import type { OpcoesDeFiltro } from '@/contratos/consumo';
import {
  ANO_MINIMO, PERIODOS, TETO_DA_BUSCA, comPeriodo, dataAceita, dicaDoPeriodo, filtrosAtivos, periodoPronto, rotuloDoPeriodoPronto, temPeriodo, type Consulta,
} from '@/consumo/consulta';
import { rotuloDoModelo } from '@/consumo/formato';
import { Dica, ui } from '../ui';
import estilos from './Consumo.module.css';

// quanto a busca espera depois da última tecla
export const ESPERA_DA_BUSCA_MS = 300;

type Ir = (consulta: Consulta, modo: 'empilhar' | 'trocar') => void;
type Periodo = { start: string; end: string };

// ---------- os períodos prontos do topo ----------

interface PropsDosPeriodos {
  consulta: Consulta;
  // o período do relatório na tela (sem o dia clicado)
  periodo: Periodo | null;
  // o último dia do relatório mais recente; sem ele os períodos prontos esperam
  fim: string | null;
  aoMudar: Ir;
}

// Gravam as duas datas e terminam no último dia do relatório na tela. O que está escolhido fica
// marcado (aria-pressed); período fora dos prontos não marca nenhum e vira pílula.
export function Periodos({ consulta, periodo, fim, aoMudar }: PropsDosPeriodos) {
  const pronto = periodo ? periodoPronto(consulta, periodo) : null;
  return (
    <div className={estilos.periodos} role="group" aria-label="Período">
      {PERIODOS.map((dias) => (
        <ChipDoDs
          key={dias}
          pressed={pronto === dias}
          disabled={fim === null}
          onClick={() => { if (fim !== null) aoMudar(comPeriodo(consulta, fim, dias), 'empilhar'); }}
        >
          {rotuloDoPeriodoPronto(dias)}
        </ChipDoDs>
      ))}
    </div>
  );
}

// ---------- a barra de filtros ----------

interface PropsDoSeletor {
  nome: string;
  valor: string;
  opcoes: readonly string[];
  rotulo(valor: string): string;
  aoEscolher(valor: string): void;
}

function Seletor({ nome, valor, opcoes, rotulo, aoEscolher }: PropsDoSeletor) {
  const id = useId();
  // o motor compara o autor sem caixa: "Ana" no endereço é a opção "ana"
  const naLista = valor === '' || opcoes.includes(valor);
  return (
    <div className={estilos.campoDoFiltro}>
      <label className={estilos.rotuloDoFiltro} htmlFor={id}>{nome}</label>
      <NativeSelect id={id} size="sm" value={valor} onChange={(evento) => aoEscolher(evento.target.value)}>
        <option value="">Todos</option>
        {opcoes.map((opcao) => <option key={opcao} value={opcao}>{rotulo(opcao)}</option>)}
        {naLista ? null : <option value={valor}>{valor} (valor do endereço)</option>}
      </NativeSelect>
    </div>
  );
}

interface PropsDaData {
  nome: string;
  // o id da frase que explica como o período é lido
  descricao?: string;
  // a data do endereço
  valor: string;
  aoMudar(dia: string): void;
}

// Um campo de data. O que se digita fica no campo; só vira endereço (e pedido ao motor) quando
// é um dia que existe, de 1970 em diante, ou quando o campo é esvaziado. Enquanto se digita o
// ano, o navegador entrega 0002, 0020, 0202: nada disso vai ao motor.
function CampoDeData({ nome, descricao, valor, aoMudar }: PropsDaData) {
  const id = useId();
  const idDoErro = useId();
  const [texto, setTexto] = useState(valor);
  // o valor do endereço que o campo já refletiu: quando ele muda por fora, o campo acompanha
  const [visto, setVisto] = useState(valor);
  if (valor !== visto) {
    setVisto(valor);
    setTexto(valor);
  }
  // o que veio do endereço não é julgado aqui: quem responde por ele é o motor
  const invalida = texto !== '' && texto !== valor && !dataAceita(texto);
  return (
    <div className={estilos.campoDoFiltro}>
      <label className={estilos.rotuloDoFiltro} htmlFor={id}>{nome}</label>
      <Input
        id={id}
        size="sm"
        type="date"
        lang="pt-BR"
        value={texto}
        min={`${ANO_MINIMO}-01-01`}
        aria-invalid={invalida}
        aria-describedby={[descricao, invalida ? idDoErro : ''].filter(Boolean).join(' ') || undefined}
        onChange={(evento) => {
          const novo = evento.target.value;
          setTexto(novo);
          if (novo === '' || dataAceita(novo)) aoMudar(novo);
        }}
      />
      {invalida ? <p id={idDoErro} className={estilos.erroDoCampo} role="alert">Data inválida: use um dia de {ANO_MINIMO} em diante.</p> : null}
    </div>
  );
}

interface PropsDaBusca {
  q: string;
  aoBuscar(q: string): void;
}

function Busca({ q, aoBuscar }: PropsDaBusca) {
  const [texto, setTexto] = useState(q);
  // O `q` do endereço que este campo já refletiu, e o que ele mandou e ainda não viu voltar.
  // Quando o endereço muda por fora (voltar do navegador, Limpar), o campo acompanha; quando
  // muda porque o campo mandou, o que a pessoa digitou depois disso não é desfeito.
  const [visto, setVisto] = useState(q);
  const [mandado, setMandado] = useState<string | null>(null);
  if (q !== visto) {
    setVisto(q);
    if (q === mandado) setMandado(null);
    else setTexto(q);
  }

  useEffect(() => {
    if (texto === q) return undefined;
    const relogio = setTimeout(() => {
      setMandado(texto);
      aoBuscar(texto);
    }, ESPERA_DA_BUSCA_MS);
    return () => clearTimeout(relogio);
  }, [texto, q, aoBuscar]);

  const id = useId();
  const idDaDica = useId();
  return (
    <div className={estilos.campoDaBusca}>
      <label className={ui.soLeitor} htmlFor={id}>Buscar sessão</label>
      <Search aria-hidden="true" className={estilos.lupa} />
      <Input
        id={id}
        className={estilos.campoComLupa}
        type="search"
        value={texto}
        maxLength={TETO_DA_BUSCA}
        autoComplete="off"
        spellCheck={false}
        placeholder="Buscar PR ou modelo"
        aria-describedby={idDaDica}
        onChange={(evento) => setTexto(evento.target.value)}
        onKeyDown={(evento) => {
          if (evento.key !== 'Enter' || texto === q) return;
          evento.preventDefault();
          setMandado(texto);
          aoBuscar(texto);
        }}
      />
      <p id={idDaDica} className={ui.soLeitor}>Parte do PR (dono/repo#n), do tipo ou do modelo. Recorta só a tabela de sessões; os outros filtros recortam também os números e os gráficos.</p>
    </div>
  );
}

interface PropsDosFiltros {
  consulta: Consulta;
  opcoes: OpcoesDeFiltro;
  periodo: Periodo | null;
  rotuloDoPerfil(id: string): string;
  aoMudar: Ir;
  aoBuscar(q: string): void;
}

export function BarraDeFiltros({ consulta, opcoes, periodo, rotuloDoPerfil, aoMudar, aoBuscar }: PropsDosFiltros) {
  const escolher = (campo: 'repo' | 'autor' | 'modelo' | 'perfil') => (valor: string) => aoMudar({ ...consulta, [campo]: valor, pagina: 1 }, 'empilhar');
  const idDaDica = useId();
  const outroPeriodo = temPeriodo(consulta) && (periodo === null || periodoPronto(consulta, periodo) === null);
  // quantos filtros de dentro do Filtrar estão valendo (a busca e o período pronto ficam à vista)
  const ativos = [consulta.repo, consulta.autor, consulta.modelo, consulta.perfil].filter(Boolean).length + (outroPeriodo ? 1 : 0);
  return (
    <form className={estilos.filtros} role="search" aria-label="Busca e filtros do consumo" onSubmit={(evento) => evento.preventDefault()}>
      <Busca q={consulta.q} aoBuscar={aoBuscar} />
      {/* os filtros secundários recolhidos atrás do Filtrar, como no Histórico */}
      <details className={ui.gaveta}>
        <summary className={`${ui.botao} ${ui.fantasma}`} aria-label={ativos ? `Filtrar, ${ativos} filtro(s) valendo` : 'Filtrar'}>
          <SlidersHorizontal aria-hidden="true" className={estilos.iconeDoBotao} />
          Filtrar{ativos ? ` (${ativos})` : ''}
        </summary>
        <div className={`${ui.painel} ${estilos.painelDeFiltros}`}>
          <Seletor nome="Repositório" valor={consulta.repo} opcoes={opcoes.repo} rotulo={(r) => r} aoEscolher={escolher('repo')} />
          <Seletor nome="Autor do PR" valor={consulta.autor} opcoes={opcoes.author} rotulo={(a) => a} aoEscolher={escolher('autor')} />
          <Seletor nome="Modelo" valor={consulta.modelo} opcoes={opcoes.model} rotulo={rotuloDoModelo} aoEscolher={escolher('modelo')} />
          <Seletor nome="Perfil do Claude" valor={consulta.perfil} opcoes={opcoes.profile} rotulo={rotuloDoPerfil} aoEscolher={escolher('perfil')} />
          <fieldset className={estilos.periodoDoFiltro}>
            <legend className={estilos.legendaDoPeriodo}>
              Outro período
              <Dica aoToque rotulo={dicaDoPeriodo(consulta, periodo)}>
                <button type="button" className={estilos.botaoDaDica} aria-label="Sobre o período">
                  <Info aria-hidden="true" />
                </button>
              </Dica>
            </legend>
            {/* trocar o período tira o dia clicado, que pode cair fora dele */}
            <CampoDeData nome="De" descricao={idDaDica} valor={consulta.inicio} aoMudar={(inicio) => aoMudar({ ...consulta, inicio, dia: '', pagina: 1 }, 'trocar')} />
            <CampoDeData nome="Até" descricao={idDaDica} valor={consulta.fim} aoMudar={(ate) => aoMudar({ ...consulta, fim: ate, dia: '', pagina: 1 }, 'trocar')} />
            <p id={idDaDica} className={ui.soLeitor} role="note" aria-label="Como o período é lido">{dicaDoPeriodo(consulta, periodo)}</p>
          </fieldset>
        </div>
      </details>
    </form>
  );
}

// ---------- as pílulas dos filtros ativos ----------

interface PropsDasPilulas {
  consulta: Consulta;
  periodo: Periodo | null;
  rotuloDoPerfil(id: string): string;
  aoMudar: Ir;
  aoLimpar(): void;
  // a pílula e o Limpar somem com o clique: quem chama leva o foco a um lugar que fica
  aoSair?(): void;
}

export function Pilulas({ consulta, periodo, rotuloDoPerfil, aoMudar, aoLimpar, aoSair }: PropsDasPilulas) {
  const ativos = filtrosAtivos(consulta, periodo, rotuloDoPerfil);
  if (!ativos.length) return null;
  const sair = () => { aoSair?.(); };
  return (
    <div className={estilos.ativos} role="group" aria-label="Filtros ativos">
      {ativos.map((ativo) => (
        <button key={ativo.chave} type="button" className={estilos.tirar} aria-label={`Tirar o filtro ${ativo.texto}`} onClick={() => { sair(); aoMudar(ativo.sem, 'empilhar'); }}>
          {ativo.texto}<X aria-hidden="true" className={estilos.xDaPilula} />
        </button>
      ))}
      <button type="button" className={`${ui.botao} ${ui.fantasma} ${ui.pequeno}`} onClick={() => { sair(); aoLimpar(); }}>Limpar filtros</button>
    </div>
  );
}
