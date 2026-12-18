'use client';

// A busca e os filtros do Histórico. Quem filtra é o motor: aqui só se escolhe. A busca fica
// sempre à vista e espera um instante depois da última tecla antes de ir ao endereço (e dali
// ao motor); Enter manda na hora. O filtro pelo que foi publicado (o `veredito` de
// GET /api/decisions) fica à vista, em pílulas (Todos, Aprovados, Mudanças pedidas, Comentados,
// Não publicados), cada uma o Chip do DS 1.0 (botão com aria-pressed e o check que cresce ao
// selecionar). O repositório e o período ficam atrás do
// botão Filtrar e mandam ao trocar; os que estão valendo aparecem embaixo como chips, cada um com
// o seu X.
import { Chip as ChipDoDs, Input, NativeSelect, NativeSelectOption } from '@biudtech/ui';
import { Info, Search, SlidersHorizontal } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { PERIODOS, TETO_DA_BUSCA, rotuloDoPeriodo, type Consulta } from '@/historico/consulta';
import { FILTROS_DE_DESFECHO } from '@/historico/rotulos';
import { Chip, Dica, ui } from '../ui';
import estilos from './Historico.module.css';

// quanto a busca espera depois da última tecla
export const ESPERA_DA_BUSCA_MS = 300;

const EXPLICACAO_DO_PERIODO = 'O período conta a hora em que a revisão foi resolvida, com hoje incluído.';

interface Props {
  consulta: Consulta;
  // os repositórios de todo o histórico, como o motor os listou
  repos: readonly string[];
  aoBuscar(q: string): void;
  aoFiltrar(filtro: { veredito?: string; repo?: string; periodo?: string }): void;
}

export function Filtros({ consulta, repos, aoBuscar, aoFiltrar }: Props) {
  const [texto, setTexto] = useState(consulta.q);
  // O `q` do endereço que este campo já refletiu, e o que ele mandou e ainda não viu voltar.
  // Quando o endereço muda por fora (voltar do navegador, Limpar), o campo acompanha; quando
  // muda porque o campo mandou, o que a pessoa digitou depois disso não é desfeito.
  const [visto, setVisto] = useState(consulta.q);
  const [mandado, setMandado] = useState<string | null>(null);
  if (consulta.q !== visto) {
    setVisto(consulta.q);
    if (consulta.q === mandado) setMandado(null);
    else setTexto(consulta.q);
  }

  useEffect(() => {
    if (texto === consulta.q) return undefined;
    const relogio = setTimeout(() => {
      setMandado(texto);
      aoBuscar(texto);
    }, ESPERA_DA_BUSCA_MS);
    return () => clearTimeout(relogio);
  }, [texto, consulta.q, aoBuscar]);

  const idDaBusca = useId();
  // O X do chip e o Limpar filtros somem com o clique: o foco vai ao Filtrar, que fica.
  const filtrar = useRef<HTMLElement>(null);
  const tirar = (mudanca: Parameters<typeof aoFiltrar>[0]) => {
    filtrar.current?.focus();
    aoFiltrar(mudanca);
  };
  const idDaDica = useId();
  const idDoRepo = useId();
  const idDoPeriodo = useId();
  const idDaExplicacao = useId();
  const desfechoConhecido = consulta.veredito === '' || FILTROS_DE_DESFECHO.some(([valor]) => valor === consulta.veredito);
  const repoNaLista = consulta.repo === '' || repos.some((repo) => repo.toLowerCase() === consulta.repo.toLowerCase());
  const repoEscolhido = repos.find((repo) => repo.toLowerCase() === consulta.repo.toLowerCase()) ?? consulta.repo;
  const ativos = (consulta.repo ? 1 : 0) + (consulta.periodo ? 1 : 0);
  // as pílulas: Todos, as do motor e, se o endereço traz um valor que a tela não conhece, ele
  const pilulas: ReadonlyArray<readonly [string, string]> = [
    ['', 'Todos'],
    ...FILTROS_DE_DESFECHO,
    ...(desfechoConhecido ? [] : [[consulta.veredito, `${consulta.veredito} (valor do endereço)`] as const]),
  ];

  return (
    <div className={estilos.consulta}>
      <form
        className={estilos.busca}
        role="search"
        aria-label="Busca e filtros do histórico"
        onSubmit={(evento) => {
          evento.preventDefault();
          if (texto === consulta.q) return;
          setMandado(texto);
          aoBuscar(texto);
        }}
      >
        <div className={estilos.campoDeBusca}>
          <label className={ui.soLeitor} htmlFor={idDaBusca}>Buscar</label>
          <Search aria-hidden="true" className={estilos.lupa} />
          <Input
            id={idDaBusca}
            className={estilos.entradaDaBusca}
            type="search"
            value={texto}
            maxLength={TETO_DA_BUSCA}
            placeholder="Buscar PR, título ou autor"
            autoComplete="off"
            spellCheck={false}
            aria-describedby={idDaDica}
            onChange={(evento) => setTexto(evento.target.value)}
          />
        </div>
        <p id={idDaDica} className={ui.soLeitor}>Repositório, número, título, autor do PR ou card. Todos os termos têm de aparecer.</p>

        <details className={ui.gaveta}>
          <summary ref={filtrar} className={`${ui.botao} ${ui.fantasma}`} aria-label={ativos ? `Filtrar, ${ativos} filtro(s) valendo` : 'Filtrar'}>
            <SlidersHorizontal aria-hidden="true" className={estilos.iconeDoBotao} />
            Filtrar{ativos ? ` (${ativos})` : ''}
          </summary>
          <div className={ui.painel}>
            <div className={ui.rotulo}>
              <label htmlFor={idDoRepo}>Repositório</label>
              <NativeSelect id={idDoRepo} size="sm" value={repoEscolhido} onChange={(evento) => aoFiltrar({ repo: evento.target.value })}>
                <NativeSelectOption value="">Todos</NativeSelectOption>
                {repos.map((repo) => <NativeSelectOption key={repo} value={repo}>{repo}</NativeSelectOption>)}
                {repoNaLista ? null : <NativeSelectOption value={consulta.repo}>{consulta.repo}</NativeSelectOption>}
              </NativeSelect>
            </div>
            <div className={ui.rotulo}>
              <span className={estilos.rotuloComDica}>
                <label htmlFor={idDoPeriodo}>Período</label>
                <Dica aoToque rotulo={EXPLICACAO_DO_PERIODO}>
                  <button type="button" className={estilos.explicacao} aria-label="Sobre o período">
                    <Info aria-hidden="true" focusable="false" />
                  </button>
                </Dica>
              </span>
              <NativeSelect id={idDoPeriodo} size="sm" value={consulta.periodo} aria-describedby={idDaExplicacao} onChange={(evento) => aoFiltrar({ periodo: evento.target.value })}>
                <NativeSelectOption value="">Todo o histórico</NativeSelectOption>
                {PERIODOS.map(([valor, rotulo]) => <NativeSelectOption key={valor} value={valor}>{rotulo}</NativeSelectOption>)}
              </NativeSelect>
              <span id={idDaExplicacao} className={ui.soLeitor}>{EXPLICACAO_DO_PERIODO}</span>
            </div>
          </div>
        </details>
      </form>

      <div className={estilos.pilulasDeFiltro} role="group" aria-label="Filtrar pelo que foi publicado">
        {pilulas.map(([valor, rotulo]) => (
          <ChipDoDs
            key={valor || 'todos'}
            pressed={consulta.veredito === valor}
            onPressedChange={() => { if (consulta.veredito !== valor) aoFiltrar({ veredito: valor }); }}
          >
            {rotulo}
          </ChipDoDs>
        ))}
      </div>

      {ativos ? (
        <div className={ui.fila} role="group" aria-label="Filtros valendo">
          {consulta.repo ? (
            <button type="button" className={estilos.chipQueSai} aria-label={`Tirar o filtro Repositório: ${repoEscolhido}`} onClick={() => tirar({ repo: '' })}>
              <Chip tom="marca">Repositório: {repoEscolhido} <span aria-hidden="true">✕</span></Chip>
            </button>
          ) : null}
          {consulta.periodo ? (
            <button type="button" className={estilos.chipQueSai} aria-label={`Tirar o filtro Período: ${rotuloDoPeriodo(consulta.periodo)}`} onClick={() => tirar({ periodo: '' })}>
              <Chip tom="marca">Período: {rotuloDoPeriodo(consulta.periodo)} <span aria-hidden="true">✕</span></Chip>
            </button>
          ) : null}
          <button type="button" className={`${ui.botao} ${ui.fantasma} ${ui.pequeno}`} onClick={() => tirar({ repo: '', periodo: '' })}>
            Limpar filtros
          </button>
        </div>
      ) : null}
    </div>
  );
}
