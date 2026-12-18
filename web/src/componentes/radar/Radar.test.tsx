// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Pendencia } from '@/contratos/radar';
import type { Snapshot } from '@/contratos/snapshot';
import { DURACAO_DO_RECADO_MS, ESTADO_INICIAL, guardarRecado, type App, type EstadoDoApp, type RecadoNaTela } from '@/estado/app';
import { criarStore } from '@/estado/store';
import type { RespostaDeAcao } from '@/radar/acoes';
import type { Resultado } from '@/transporte/cliente';
import { Radar } from './Radar';
import { URL_DO_PR, pendencia } from './apoio-de-teste';
import { DURACAO_DO_RESULTADO_MS } from './useAcoes';
import { CARENCIA_MS, VALIDADE_DA_FALHA_MS } from '@/radar/falhas';

vi.mock('next/link', () => ({
  default: ({ href, children, ...resto }: { href: string; children: ReactNode }) => <a href={href} {...resto}>{children}</a>,
}));

afterEach(cleanup);

const NOME = 'PR #12 de dono/repo';
const ACEITE: Resultado<RespostaDeAcao> = { ok: true, dados: { ok: true } };
const decisoes = (pending: Pendencia[], resolved: unknown[] = [], ilegiveis = 0) => ({ pending, resolved, ilegiveis });
const pr = (key: string, extra: Record<string, unknown> = {}) => ({ key, url: `https://github.com/${key.replace('#', '/pull/')}`, ...extra });

function estado(extra: Partial<Snapshot> = {}): Snapshot {
  return {
    status: 'idle',
    error: null,
    account: { user: 'revisora', tokenOk: true },
    lastCheckAt: Date.UTC(2026, 10, 16, 14, 32),
    nextCheckAt: Date.UTC(2026, 10, 16, 14, 35),
    buscasPausadas: [],
    queue: [],
    activeSessions: [],
    activity: {},
    headlessWaitingPrs: [],
    decisions: decisoes([]),
    ...extra,
  };
}

// Um app de mentira: o store de verdade e um `post` que o teste controla.
function montar(snapshot: Snapshot | null, resposta: Resultado<RespostaDeAcao> = ACEITE) {
  const store = criarStore<EstadoDoApp>({ ...ESTADO_INICIAL, sessao: 'pareado', snapshot });
  const post = vi.fn(async (rota: string, corpo: unknown) => { void rota; void corpo; return resposta; });
  // o detalhe das postadas (GET /api/decision) fica sem resposta: as pílulas dizem "Carregando"
  const get = vi.fn(() => new Promise(() => {}));
  const app = { store, cliente: { post, get } } as unknown as App;
  render(<Radar app={app} />);
  return { store, post };
}

const regiao = () => screen.getByRole('status', { name: 'Resultado da última ação e avisos do motor' });
const clicar = async (nome: string) => { await act(async () => { fireEvent.click(screen.getByRole('button', { name: nome })); }); };
const titulos = () => screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
const sub = () => screen.getByRole('heading', { level: 1, name: 'Radar' }).parentElement?.querySelector('p')?.textContent;
const recado = (n: number, tom: RecadoNaTela['tom'], texto: string): RecadoNaTela => ({ n, tom, texto });

// As pendências que a mesa mostrava: uma comum, uma esperando o CI e uma de commit novo.
const PENDENCIAS = [
  pendencia(),
  pendencia({ id: 'd2', key: 'dono/outro#3', esperaCi: { desde: 1, checks: [{ nome: 'ci', estado: 'pending' }] } }),
  pendencia({ id: 'd3', key: 'dono/velho#4', blockedKind: 'stale_head', blockedReason: 'commit novo' }),
];

describe('tela Radar: carga, topo e estados', () => {
  it('antes do primeiro estado mostra o esqueleto com a frase, e nenhuma seção nem botão', () => {
    montar(null);
    expect(screen.getByRole('heading', { level: 1, name: 'Radar' })).toBeTruthy();
    expect(screen.getByText('Carregando o estado do motor.').getAttribute('role')).toBe('status');
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByText('Revisar um PR')).toBeNull();
  });

  it('o topo conta o que está na tela: em análise e na fila (a espera de execução conta, o PR repetido não)', () => {
    montar(estado({
      queue: [pr('dono/repo#12'), pr('dono/livre#1'), pr('dono/mais#2')],
      activeSessions: [{ id: 'a1', keys: ['dono/repo#12'], pr: { key: 'dono/repo#12' } }],
      headlessWaitingPrs: [pr('dono/livre#1'), pr('dono/espera#7')],
    }));
    // sem subtítulo (as seções já trazem as contagens): a contagem da Fila diz 3
    expect(sub()).toBeUndefined();
    expect(within(screen.getByRole('region', { name: 'Fila' })).getByText('PRs na fila').parentElement?.textContent).toBe('3 PRs na fila');
  });

  it('De fora da fila: o PR sai da Fila e da contagem, e a pílula abre o painel com ele', () => {
    montar(estado({
      queue: [pr('dono/repo#12', { title: 'Fica na fila' }), pr('dono/fora#5', { title: 'Aprovado por gente' })],
      deFora: [{ key: 'dono/fora#5', url: 'https://github.com/dono/fora/pull/5', title: 'Aprovado por gente', motivo: 'decisao_de_gente', detalhe: { decisivos: [{ quem: 'bia', estado: 'APPROVED' }] } }],
    }));
    const fila = screen.getByRole('region', { name: 'Fila' });
    expect(within(fila).getByText('PR na fila').parentElement?.textContent).toBe('1 PR na fila');
    expect(within(fila).getAllByRole('article').map((a) => within(a).getByRole('heading', { level: 3 }).textContent)).toEqual(['Fica na fila']);
    const pilula = within(fila).getByRole('button', { name: /de fora da fila, ver os PRs/ });
    fireEvent.click(pilula);
    const painel = screen.getByRole('dialog', { name: 'De fora da fila' });
    expect(within(painel).getByText('bia aprovou este commit')).toBeTruthy();
    fireEvent.keyDown(painel, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(pilula);
  });

  it('fila vazia com PR de fora: a Fila fica, vazia, com a pílula que abre o painel', () => {
    montar(estado({
      queue: [],
      deFora: [{ key: 'dono/fora#5', url: 'https://github.com/dono/fora/pull/5', title: 'Aprovado por gente', motivo: 'decisao_de_gente', detalhe: {} }],
    }));
    const fila = screen.getByRole('region', { name: 'Fila' });
    expect(within(fila).getByText('Nenhum PR na fila.')).toBeTruthy();
    expect(within(fila).queryAllByRole('article')).toEqual([]);
    fireEvent.click(within(fila).getByRole('button', { name: /de fora da fila, ver os PRs/ }));
    expect(screen.getByRole('dialog', { name: 'De fora da fila' })).toBeTruthy();
  });

  it('Revisar mesmo assim recusado (4xx): o erro aparece e é anunciado dentro do painel aberto', async () => {
    montar(estado({
      deFora: [{ key: 'dono/fora#5', url: 'https://github.com/dono/fora/pull/5', title: 'Aprovado por gente', motivo: 'decisao_de_gente', detalhe: {} }],
    }), { ok: false, falha: 'recusado', status: 409 });
    fireEvent.click(screen.getByRole('button', { name: /de fora da fila, ver os PRs/ }));
    const painel = screen.getByRole('dialog', { name: 'De fora da fila' });
    await act(async () => { fireEvent.click(within(painel).getByRole('button', { name: 'Revisar mesmo assim PR #5 de dono/fora' })); });
    const dentro = within(painel).getByRole('status', { name: 'Resultado da última ação e avisos do motor' });
    expect(dentro.getAttribute('aria-live')).toBe('polite');
    expect(dentro.textContent).toMatch(/^Erro: .*HTTP 409/);
    // uma região só: a do pé da página sai enquanto o painel está aberto
    expect(screen.getAllByRole('status', { name: 'Resultado da última ação e avisos do motor' })).toHaveLength(1);
    fireEvent.keyDown(painel, { key: 'Escape' });
    expect(regiao().textContent).toMatch(/HTTP 409/);
  });

  it('Revisar mesmo assim aceito: o envio e o aceite aparecem dentro do painel aberto', async () => {
    montar(estado({
      deFora: [{ key: 'dono/fora#5', url: 'https://github.com/dono/fora/pull/5', title: 'Aprovado por gente', motivo: 'decisao_de_gente', detalhe: {} }],
    }));
    fireEvent.click(screen.getByRole('button', { name: /de fora da fila, ver os PRs/ }));
    const painel = screen.getByRole('dialog', { name: 'De fora da fila' });
    await act(async () => { fireEvent.click(within(painel).getByRole('button', { name: 'Revisar mesmo assim PR #5 de dono/fora' })); });
    const dentro = within(painel).getByRole('status', { name: 'Resultado da última ação e avisos do motor' });
    expect(dentro.textContent).not.toBe('');
    expect(dentro.textContent).not.toMatch(/^Erro/);
  });

  it('sem PR de fora, nem o botão flutuante nem a pílula aparecem', () => {
    montar(estado({ queue: [pr('dono/repo#12')], deFora: [] }));
    expect(screen.queryByRole('button', { name: /de fora da fila/i })).toBeNull();
  });

  it('a fila diz a retentativa automática e o limite do plano pelo emRetentativa', () => {
    montar(estado({
      queue: [pr('dono/repo#12'), pr('dono/outro#3')],
      emRetentativa: { 'dono/repo#12': { tentativas: 2, aPartirDe: null }, 'dono/outro#3': { tentativas: 1, aPartirDe: Date.UTC(2026, 10, 16, 18) } },
    }));
    expect(screen.getByText('Nova tentativa automática (2ª) quando abrir uma vaga.')).toBeTruthy();
    expect(screen.getByText(/^Limite do plano: tenta de novo a partir de /)).toBeTruthy();
  });

  it('primeiro uso (nada revisado ainda): não diz "Tudo revisado", diz o que fazer', () => {
    const { store } = montar(estado({ nextCheckAt: null }));
    const cartao = screen.getByRole('region', { name: 'Nenhum PR revisado ainda' });
    expect(within(cartao).getByText('Revise um PR pela URL, no botão Revisar um PR.')).toBeTruthy();
    expect(screen.queryByText('Tudo revisado')).toBeNull();
    act(() => { store.trocar({ snapshot: estado({ nextCheckAt: Date.now() + 60000 }) }); });
    expect(within(screen.getByRole('region', { name: 'Nenhum PR revisado ainda' })).getByText(/^Revise um PR pela URL ou espere a próxima checagem, (às|em) /)).toBeTruthy();
  });

  it('tudo em dia: o símbolo da BIUD, "Tudo revisado" e a fila vazia, sem as seções vazias', () => {
    const ontem = [{ id: 'r0', key: 'dono/velho#1', resolvedAt: Date.now() - 2 * 86400000, action: 'approve', status: 'auto_approved', pr: { url: URL_DO_PR, title: 'Antiga' } }];
    const { store } = montar(estado({ nextCheckAt: null, decisions: decisoes([], ontem) }));
    expect(sub()).toBeUndefined();
    const cartao = screen.getByRole('region', { name: 'Tudo revisado' });
    expect(cartao.querySelector('img')?.getAttribute('src')).toBe('/biud-simbolo.svg');
    expect(within(cartao).getByText('Nenhum PR na fila.')).toBeTruthy();
    expect(titulos()).toEqual(['Tudo revisado', 'Revisadas hoje']);
    // a próxima checagem aparece quando o motor manda
    act(() => { store.trocar({ snapshot: estado({ nextCheckAt: Date.now() + 60000, decisions: decisoes([], ontem) }) }); });
    expect(within(screen.getByRole('region', { name: 'Tudo revisado' })).getByText(/^Nenhum PR na fila\. A próxima checagem é (às|em) /)).toBeTruthy();
  });

  it('com algo em curso, as seções vêm na ordem da tela', () => {
    montar(estado({ queue: [pr('dono/repo#12')] }));
    expect(titulos()).toEqual(['Em análise', 'Fila', 'Revisadas hoje']);
    expect(screen.getByText('Nenhuma sessão em curso.')).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'Avisos do motor' })).toBeNull();
    expect(regiao().textContent).toBe('');
  });

  it('primeira checagem em curso: não diz que está tudo em dia, e a fila diz que ainda não terminou', () => {
    montar(estado({ lastCheckAt: null, nextCheckAt: null, status: 'checking' }));
    expect(screen.queryByText('Tudo revisado')).toBeNull();
    expect(screen.getByText('A primeira checagem ainda não terminou.')).toBeTruthy();
    expect(screen.getByText('Checando agora.')).toBeTruthy();
  });

  it('checagem em curso: a linha visível com a contagem do motor e a organização da vez', () => {
    montar(estado({ status: 'checking', checagem: { total: 4, feitas: 2, agora: 'biudtech' } }));
    expect(screen.getAllByText('Checando as 4 organizações · 2 de 4 · agora: biudtech').length).toBeGreaterThan(0);
    // a linha à vista (o mesmo texto também descreve o Checar agora do cabeçalho, para o leitor de tela)
    const linha = screen.getAllByText('Checando as 4 organizações · 2 de 4 · agora: biudtech').map((el) => el.closest('p')).find(Boolean);
    expect(linha).toBeTruthy();
    expect(linha?.closest('[aria-live]')).toBeNull();
  });

  it('fora da checagem a linha some, mesmo com a chave sobrando', () => {
    montar(estado({ status: 'idle', checagem: { total: 4, feitas: 4 } }));
    expect(screen.queryByText(/Checando as 4 organizações/)).toBeNull();
  });

  it('primeira checagem que falhou: o erro faz o Checar agora do topo ganhar o texto, e a fila não diz que não há nada', async () => {
    const t = montar(estado({ lastCheckAt: null, nextCheckAt: null, status: 'error', error: 'gh: timeout' }));
    const aviso = within(screen.getByRole('list', { name: 'Avisos do motor' })).getByRole('listitem');
    // o tipo vai no ícone à vista e no rótulo para o leitor de tela; o alerta não traz um segundo botão cheio
    expect(within(aviso).queryByRole('button')).toBeNull();
    expect(aviso.textContent).toMatch(/^Erro: A última checagem falhou\. O motor tenta de novo no próximo ciclo\./);
    // o erro técnico fica recolhido, como veio do motor
    expect(within(aviso).getByText('Ver o erro técnico').closest('details')?.textContent).toContain('gh: timeout');
    // antes da primeira checagem a contagem é desconhecida: o topo não diz um zero falso
    expect(sub()).toBeUndefined();
    expect(screen.getByText('A primeira checagem falhou: ainda não dá para dizer o que está na fila.')).toBeTruthy();
    const checar = screen.getByRole('button', { name: 'Checar agora' });
    expect(checar.textContent).toBe('Checar agora');
    await act(async () => { fireEvent.click(checar); });
    expect(t.post.mock.calls[0]?.slice(0, 2)).toEqual(['/api/check', {}]);
  });

  it('motor sem conta, sem token e com buscas pausadas aparecem como aviso, com o tipo dito em texto', () => {
    montar(estado({ account: { user: '', tokenOk: false } }));
    expect(within(screen.getByRole('list', { name: 'Avisos do motor' })).getByText(/sem conta do GitHub/)).toBeTruthy();
    cleanup();
    montar(estado({ account: { user: 'revisora', tokenOk: false }, status: 'error', error: 'gh: timeout', buscasPausadas: [{ conta: 'revisora', ate: Date.UTC(2026, 10, 16, 15) }] }));
    const avisos = within(screen.getByRole('list', { name: 'Avisos do motor' })).getAllByRole('listitem');
    expect(avisos.map((a) => a.querySelector('span')?.textContent)).toEqual([
      expect.stringMatching(/^Erro: A conta revisora está sem token no gh/),
      expect.stringMatching(/^Erro: A última checagem falhou\./),
      expect.stringMatching(/^Aviso: Buscas pausadas/),
    ]);
  });

  it('estado que chega sem a chave de uma seção diz isso, e a tela desenha', () => {
    montar({ status: 'idle', activeSessions: [] });
    expect(within(screen.getByRole('list', { name: 'Avisos do motor' })).getByText(/chegou sem a fila, as revisões postadas/)).toBeTruthy();
    expect(titulos()).toEqual(['Em análise', 'Fila', 'Revisadas hoje']);
  });

  it('PR com sessão em curso não aparece também na fila, e o que espera vaga e está na fila aparece uma vez', () => {
    montar(estado({
      queue: [pr('dono/repo#12', { title: 'Em sessão' }), pr('dono/livre#1', { title: 'Livre' })],
      activeSessions: [{ id: 'a1', label: 'Revisão automática de dono/repo#12', keys: ['dono/repo#12'], pr: { key: 'dono/repo#12' } }],
      headlessWaitingPrs: [pr('dono/livre#1'), pr('dono/espera#7', { title: 'Esperando' })],
    }));
    const fila = screen.getByRole('region', { name: 'Fila' });
    expect(within(fila).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Livre', 'Esperando']);
    expect(screen.getAllByRole('button', { name: /^Revisar agora / })).toHaveLength(1);
  });
});

describe('tela Radar: sem mesa e sem espera do CI', () => {
  it('pendências no snapshot não aparecem: nem "Precisa de você", nem "Esperando o CI", nem botão de decisão', () => {
    montar(estado({ decisions: decisoes(PENDENCIAS, [], 2) }));
    expect(screen.queryByText(/Precisa de você/)).toBeNull();
    expect(screen.queryByText(/Esperando o CI/)).toBeNull();
    expect(screen.queryByText(/não lê; veja o log/)).toBeNull();
    expect(screen.queryByText('Corrige o cálculo')).toBeNull();
    expect(screen.queryByRole('button', { name: /^(Aprovar|Pedir mudanças|Comentar|Pular)\b/ })).toBeNull();
    expect(document.body.textContent).not.toMatch(/Aprovar|Pedir mudanças|Pular/);
  });

  it('com pendência guardada sem publicar não diz "Tudo revisado": uma linha conta e leva ao Histórico, sem botão', () => {
    montar(estado({ decisions: decisoes(PENDENCIAS) }));
    expect(screen.queryByText('Tudo revisado')).toBeNull();
    const linha = screen.getByText('3 revisões sem nada postado').parentElement as HTMLElement;
    expect(within(linha).getByRole('link', { name: 'Ver no Histórico' }).getAttribute('href')).toBe('/historico');
    expect(within(linha).queryByRole('button')).toBeNull();
  });

  it('uma pendência só fala no singular; sem pendência a linha não aparece e o tudo em dia volta', () => {
    montar(estado({ decisions: decisoes([pendencia()]) }));
    expect(screen.getByText('1 revisão sem nada postado')).toBeTruthy();
    cleanup();
    montar(estado());
    expect(screen.queryByText(/sem nada postado/)).toBeNull();
    // sem nada revisado no retrato, o estado vazio é o do primeiro uso
    expect(screen.getByRole('region', { name: 'Nenhum PR revisado ainda' })).toBeTruthy();
  });

  it('nenhum clique da tela vai a POST /api/decide', async () => {
    const t = montar(estado({ decisions: decisoes(PENDENCIAS), queue: [pr('dono/repo#12')], activeSessions: [{ id: 'a1', cancellable: true, pr: { key: 'dono/x#1' } }] }));
    for (const botao of screen.getAllByRole('button')) {
      await act(async () => { fireEvent.click(botao); });
    }
    expect(t.post.mock.calls.map(([rota]) => rota)).not.toContain('/api/decide');
  });
});

describe('tela Radar: Revisadas hoje', () => {
  it('lista só as publicadas de hoje do snapshot, com o link para o Histórico', () => {
    const agora = Date.now();
    montar(estado({
      decisions: decisoes([], [
        { id: 'r1', key: 'dono/repo#12', resolvedAt: agora, action: 'approve', status: 'auto_approved', pr: { title: 'Aprovada hoje' } },
        { id: 'r2', key: 'dono/repo#13', resolvedAt: agora, action: 'skip', status: 'skipped', pr: { title: 'Pulada hoje' } },
        { id: 'r3', key: 'dono/repo#14', resolvedAt: agora - 3 * 86400000, action: 'approve', pr: { title: 'Aprovada antes' } },
      ]),
    }));
    const secao = screen.getByRole('region', { name: 'Revisadas hoje' });
    expect(within(secao).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Aprovada hoje, ver o resultado de dono/repo#12']);
    expect(within(secao).getByRole('link', { name: 'Ver histórico' }).getAttribute('href')).toBe('/historico');
    expect(within(secao).getByRole('link', { name: 'Aprovada hoje, ver o resultado de dono/repo#12' }).getAttribute('href')).toBe('/historico?id=r1&pr=dono%2Frepo%2312');
  });
});

describe('tela Radar: ações', () => {
  it('Revisar um PR abre o campo, e o pedido manda a URL canônica do PR', async () => {
    const t = montar(estado());
    const gaveta = screen.getByText('Revisar um PR').closest('details') as HTMLDetailsElement;
    expect(gaveta.open).toBe(false);
    fireEvent.click(screen.getByText('Revisar um PR'));
    expect(gaveta.open).toBe(true);
    fireEvent.change(screen.getByLabelText('URL do PR'), { target: { value: `${URL_DO_PR}/files?w=1#x` } });
    await clicar('Revisar');
    expect(t.post.mock.calls[0]?.slice(0, 2)).toEqual(['/api/review', { urls: [URL_DO_PR] }]);
    // aceito: o painel fecha, o foco volta ao botão e o resultado sai na região de status
    expect(gaveta.open).toBe(false);
    expect(document.activeElement).toBe(screen.getByText('Revisar um PR'));
    expect(regiao().textContent).toMatch(/^O motor aceitou o pedido: .*PR #12 de dono\/repo/);
  });

  it('envio: o POST sai pelo cliente, o cartão vira "Iniciando a revisão." na hora, a região viva anuncia, e depois vem o resultado', async () => {
    let soltar!: (r: Resultado<RespostaDeAcao>) => void;
    const t = montar(estado({ queue: [pr('dono/repo#12')] }));
    t.post.mockImplementationOnce(() => new Promise<Resultado<RespostaDeAcao>>((resolver) => { soltar = resolver; }));
    await clicar(`Revisar agora ${NOME}`);
    expect(t.post).toHaveBeenCalledTimes(1);
    expect(t.post.mock.calls[0]?.slice(0, 2)).toEqual(['/api/review', { urls: [URL_DO_PR] }]);
    // antes do servidor: o cartão já diz que começou, com Revisando ocupado no lugar dos botões
    const cartao = screen.getByRole('article');
    expect(cartao.getAttribute('data-tom')).toBe('rodando');
    expect(within(cartao).getByText('Iniciando a revisão.')).toBeTruthy();
    expect(screen.getByRole('button', { name: `Revisando ${NOME}` }).getAttribute('aria-disabled')).toBe('true');
    expect(screen.queryByRole('button', { name: /Revisar agora/ })).toBeNull();
    expect(regiao().getAttribute('aria-live')).toBe('polite');
    expect(regiao().textContent).toBe(`Enviando: Revisar agora ${NOME}.`);

    await act(async () => { soltar(ACEITE); });
    expect(regiao().textContent).toContain(`O motor aceitou o pedido: revisar agora ${NOME}.`);
    expect(regiao().textContent).not.toContain('Enviando');
    // aceito: segue iniciando até a sessão aparecer no estado do motor
    expect(within(screen.getByRole('article')).getByText('Iniciando a revisão.')).toBeTruthy();
    act(() => { t.store.trocar({ snapshot: estado({ queue: [pr('dono/repo#12')], activeSessions: [{ id: 'a1', startedAt: Date.now(), pr: { key: 'dono/repo#12', url: URL_DO_PR } }] }) }); });
    const emAnalise = screen.getByRole('region', { name: 'Em análise' });
    expect(within(emAnalise).getByText('Buscando o código do PR.')).toBeTruthy();
    expect(screen.queryByText('Iniciando a revisão.')).toBeNull();
  });

  it('foco: o botão clicado vira Revisando e o foco vai para ele, e depois para o Revisando da sessão que abriu', async () => {
    const t = montar(estado({ queue: [pr('dono/repo#12')] }));
    const revisar = screen.getByRole('button', { name: `Revisar agora ${NOME}` });
    revisar.focus();
    await act(async () => { fireEvent.click(revisar); });
    const ocupado = screen.getByRole('button', { name: `Revisando ${NOME}` });
    expect(document.activeElement).toBe(ocupado);
    expect(document.activeElement).not.toBe(document.body);
    // a sessão abre: o cartão da fila sai, e o foco vai ao Revisando do cartão da sessão
    act(() => { t.store.trocar({ snapshot: estado({ queue: [pr('dono/repo#12')], activeSessions: [{ id: 'a1', startedAt: Date.now(), pr: { key: 'dono/repo#12', url: URL_DO_PR } }] }) }); });
    const daSessao = within(screen.getByRole('region', { name: 'Em análise' })).getByRole('button', { name: `Revisando ${NOME}` });
    expect(document.activeElement).toBe(daSessao);
  });

  it('foco: Revisar de novo de uma postada vira Revisando com o foco nele, e quem estava em outro lugar não é puxado', async () => {
    const agora = Date.now();
    montar(estado({ decisions: decisoes([], [{ id: 'r1', key: 'dono/repo#12', resolvedAt: agora, action: 'approve', status: 'auto_approved', pr: { url: URL_DO_PR, title: 'Aprovada' } }]) }));
    const deNovo = screen.getByRole('button', { name: `Revisar de novo ${NOME}` });
    deNovo.focus();
    await act(async () => { fireEvent.click(deNovo); });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: `Revisando ${NOME}` }));
  });

  it('relógio do motor 60 s atrás do navegador: o tempo da sessão conta na hora do motor', () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
    try {
      const navegador = Date.UTC(2026, 10, 18, 12);
      vi.setSystemTime(navegador);
      const motor = navegador - 60000;
      montar(estado({
        agora: motor,
        activeSessions: [{ id: 'a1', startedAt: motor - 18000, pr: { key: 'dono/repo#12', url: URL_DO_PR }, progresso: { percentual: 45, etapa: 3, totalEtapas: 5, rotuloDaEtapa: 'código' } }],
        activity: { a1: [{ t: motor - 8000, k: 'tool', text: 'lendo' }] },
      }));
      const faixa = screen.getByRole('group', { name: `Andamento da revisão de ${NOME}` });
      expect(within(faixa).getByText('18 s')).toBeTruthy();
      expect(screen.getByRole('article').getAttribute('data-tom')).toBe('rodando');
    } finally {
      vi.useRealTimers();
    }
  });

  it('o motor recusa o Revisar: o cartão volta a ser da fila, com o botão', async () => {
    montar(estado({ queue: [pr('dono/repo#12')] }), { ok: false, falha: 'recusado', status: 403 });
    await clicar(`Revisar agora ${NOME}`);
    expect(screen.getByRole('article').getAttribute('data-tom')).toBe('fila');
    expect(screen.queryByText('Iniciando a revisão.')).toBeNull();
    expect((screen.getByRole('button', { name: `Revisar agora ${NOME}` }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('a sessão que some sem resultado vira falha, com o motivo, depois da carência; a decisão que chega a tira', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    try {
      const inicio = Date.now();
      const sessao = { id: 'a1', startedAt: inicio, cancellable: true, pr: { key: 'dono/repo#12', url: URL_DO_PR, title: 'Corrige' }, progresso: { percentual: 45, etapa: 3, totalEtapas: 5, rotuloDaEtapa: 'código' } };
      const t = montar(estado({ activeSessions: [sessao], activity: { a1: [{ t: inicio, k: 'warn', text: 'limite do plano até 19/11' }] } }));
      // a tela está aberta há tempo quando a sessão some: a carência conta da hora em que sumiu
      act(() => { vi.advanceTimersByTime(120000); });
      act(() => { t.store.trocar({ snapshot: estado() }); });
      // na carência a decisão pode chegar: ainda não é falha
      expect(screen.queryByText(/terminou sem resultado/)).toBeNull();
      act(() => { vi.advanceTimersByTime(3100); });
      const cartao = screen.getByRole('article');
      expect(cartao.getAttribute('data-tom')).toBe('falha');
      expect(within(cartao).getByText('A sessão terminou sem resultado: limite do plano até 19/11.')).toBeTruthy();
      expect(screen.queryByText('Tudo revisado')).toBeNull();
      // a decisão do PR chegou depois: não era falha
      act(() => { t.store.trocar({ snapshot: estado({ decisions: decisoes([], [{ id: 'r1', key: 'dono/repo#12', resolvedAt: Date.now(), action: 'approve', status: 'auto_approved' }]) }) }); });
      expect(screen.queryByText(/terminou sem resultado/)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('a falha some sozinha depois da validade, sem clique e sem decisão nova', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    try {
      const sessao = { id: 'a1', startedAt: Date.now(), cancellable: true, pr: { key: 'dono/repo#12', url: URL_DO_PR, title: 'Corrige' } };
      const t = montar(estado({ activeSessions: [sessao] }));
      act(() => { t.store.trocar({ snapshot: estado() }); });
      act(() => { vi.advanceTimersByTime(CARENCIA_MS + 100); });
      expect(screen.getByRole('article').getAttribute('data-tom')).toBe('falha');
      expect(screen.queryByRole('button', { name: /Dispensar/ })).toBeNull();
      act(() => { vi.advanceTimersByTime(VALIDADE_DA_FALHA_MS); });
      expect(screen.queryByText(/terminou sem resultado/)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('a falha fica até o PR sair da fila, e no teto de 30 min', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    try {
      expect(VALIDADE_DA_FALHA_MS).toBe(30 * 60 * 1000);
      const sessao = { id: 'a1', startedAt: Date.now(), cancellable: true, pr: { key: 'dono/repo#12', url: URL_DO_PR, title: 'Corrige' } };
      const t = montar(estado({ queue: [pr('dono/repo#12')], activeSessions: [sessao] }));
      act(() => { t.store.trocar({ snapshot: estado({ queue: [pr('dono/repo#12')] }) }); });
      act(() => { vi.advanceTimersByTime(CARENCIA_MS + 100); });
      expect(screen.getByRole('article').getAttribute('data-tom')).toBe('falha');
      // muito depois do antigo minuto, a falha continua: nada mudou no PR
      act(() => { vi.advanceTimersByTime(10 * 60 * 1000); });
      expect(screen.getByRole('article').getAttribute('data-tom')).toBe('falha');
      // o PR saiu da fila: a falha sai junto
      act(() => { t.store.trocar({ snapshot: estado() }); });
      expect(screen.queryByText(/terminou sem resultado/)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('a sessão cancelada que some não vira falha', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    try {
      const t = montar(estado({ activeSessions: [{ id: 'a1', startedAt: Date.now(), cancelled: true, pr: { key: 'dono/repo#12', url: URL_DO_PR } }] }));
      act(() => { t.store.trocar({ snapshot: estado() }); });
      act(() => { vi.advanceTimersByTime(5000); });
      expect(screen.queryByText(/terminou sem resultado/)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('nada de atualização otimista: o PR só sai da fila quando o snapshot do motor muda', async () => {
    const t = montar(estado({ queue: [pr('dono/repo#12')] }));
    await clicar(`Revisar agora ${NOME}`);
    expect(within(screen.getByRole('region', { name: 'Fila' })).getAllByRole('article')).toHaveLength(1);
    act(() => { t.store.trocar({ snapshot: estado() }); });
    expect(screen.queryByRole('region', { name: 'Fila' })).toBeNull();
    expect(regiao().textContent).toContain('O motor aceitou o pedido');
  });

  it('os avisos do motor entram como texto, com o erro dito em palavra, sem botão de dispensar', async () => {
    const t = montar(estado());
    act(() => {
      t.store.trocar({ recados: [recado(1, 'ok', '<b>aprovado</b>'), recado(2, 'erro', 'Falha ao postar em a/b#2: rede'), recado(3, 'info', 'três')] });
    });
    const linhas = [...regiao().querySelectorAll('p')];
    expect(linhas.map((p) => p.textContent)).toEqual(['Aviso do motor: <b>aprovado</b>', 'Erro avisado pelo motor: Falha ao postar em a/b#2: rede', 'Aviso do motor: três']);
    expect(regiao().querySelector('b')).toBeNull();
    // nenhuma notificação eterna: quem tira o recado é o store, sozinho (src/estado/app.test.ts)
    expect(screen.queryByRole('button', { name: 'Dispensar' })).toBeNull();
    expect(t.store.ler().recados).toHaveLength(3);
  });

  it('recusa: a mensagem é a do código que o motor mandou, dita como erro', async () => {
    montar(estado({ queue: [pr('dono/repo#12')] }), { ok: true, dados: { ok: false, blocked: 'instancia_isolada', error: 'isolada' } });
    await clicar(`Revisar agora ${NOME}`);
    expect(regiao().textContent).toContain('Erro: Este motor é uma instância isolada e não escreve no GitHub.');
    expect(regiao().querySelector('[data-tom="erro"]')).toBeTruthy();
  });

  it('rede: diz que não deu para falar com o motor', async () => {
    montar(estado({ queue: [pr('dono/repo#12')] }), { ok: false, falha: 'rede', status: 0 });
    await clicar(`Revisar agora ${NOME}`);
    expect(regiao().textContent).toMatch(/^Erro: Não deu para falar com o motor \(falha de rede\)/);
    expect((screen.getByRole('button', { name: `Revisar agora ${NOME}` }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('chamada abortada pela saída da sessão não vira mensagem', async () => {
    montar(estado({ queue: [pr('dono/repo#12')] }), { ok: false, falha: 'cancelado', status: 0 });
    await clicar(`Revisar agora ${NOME}`);
    expect(regiao().textContent).toBe('');
  });

  it('o recado do motor aparece à vista, num aviso discreto, e some sozinho', async () => {
    vi.useFakeTimers();
    try {
      const t = montar(estado());
      act(() => { guardarRecado(t.store, recado(1, 'erro', 'Falha ao postar em a/b#2: rede')); });
      const visiveis = () => [...regiao().querySelectorAll('p[data-visivel="sim"]')].map((p) => p.textContent);
      expect(visiveis()).toEqual(['Erro avisado pelo motor: Falha ao postar em a/b#2: rede']);
      expect(regiao().getAttribute('role')).toBe('status');
      expect(screen.queryByRole('button', { name: /Dispensar/ })).toBeNull();
      act(() => { vi.advanceTimersByTime(DURACAO_DO_RECADO_MS); });
      expect(visiveis()).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('o resultado aparece no lugar da ação e some sozinho, sem clique', async () => {
    vi.useFakeTimers();
    try {
      montar(estado());
      await clicar('Checar agora');
      expect(regiao().textContent).toContain('O motor aceitou o pedido: checar agora.');
      const noItem = () => [...document.querySelectorAll('p[aria-hidden="true"][data-tom]')].map((p) => p.textContent);
      expect(noItem()).toEqual(['O motor aceitou o pedido: checar agora.']);
      expect(screen.queryByRole('button', { name: 'Dispensar' })).toBeNull();
      act(() => { vi.advanceTimersByTime(DURACAO_DO_RESULTADO_MS); });
      expect(regiao().textContent).toBe('');
      expect(noItem()).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('nenhuma região de aviso persistente: o anúncio fica fora da vista e sem botão', () => {
    montar(estado());
    expect(regiao().getAttribute('aria-live')).toBe('polite');
    expect(regiao().querySelector('button')).toBeNull();
    expect(screen.queryByRole('button', { name: /Dispensar/ })).toBeNull();
  });

  it('Cancelar a sessão manda o id dela, depois da confirmação, e o foco vai à região do resultado', async () => {
    const sessao = { id: 'a1', label: 'Revisão automática de dono/repo#12', startedAt: 1, cancellable: true, pr: { key: 'dono/repo#12', url: URL_DO_PR } };
    const t = montar(estado({ activeSessions: [sessao], activity: { a1: [{ t: 1, k: 'tool', text: 'lendo o diff' }] } }));
    await clicar(`Cancelar a sessão de ${NOME}`);
    expect(t.post).not.toHaveBeenCalled();
    await clicar(`Cancelar a sessão: a sessão de ${NOME}`);
    expect(t.post.mock.calls[0]?.slice(0, 2)).toEqual(['/api/cancel', { id: 'a1' }]);
    expect(document.activeElement).toBe(regiao());
  });

  it('a sessão muda sob a pergunta (o motor não deixa mais cancelar): a pergunta fecha e nada é enviado', async () => {
    const sessao = { id: 'a1', cancellable: true, pr: { key: 'dono/repo#12', url: URL_DO_PR } };
    const t = montar(estado({ activeSessions: [sessao] }));
    await clicar(`Cancelar a sessão de ${NOME}`);
    act(() => { t.store.trocar({ snapshot: estado({ activeSessions: [{ ...sessao, cancellable: false }] }) }); });
    expect(screen.queryByRole('button', { name: `Cancelar a sessão: a sessão de ${NOME}` })).toBeNull();
    expect(t.post).not.toHaveBeenCalled();
  });

  it('Ignorar aceito leva o PR aos ignorados quando ele sai da fila, e Restaurar o tira de lá', async () => {
    const t = montar(estado({ queue: [pr('dono/repo#12')] }));
    await clicar(`Ignorar ${NOME}`);
    expect(t.post.mock.calls[0]?.slice(0, 2)).toEqual(['/api/ignore', { key: 'dono/repo#12' }]);
    // enquanto o motor não tira o PR da fila, ele continua lá e não aparece como ignorado
    expect(screen.queryByRole('heading', { level: 2, name: 'Ignorados' })).toBeNull();
    act(() => { t.store.trocar({ snapshot: estado() }); });
    expect(screen.getByRole('heading', { level: 2, name: 'Ignorados' })).toBeTruthy();
    await clicar(`Restaurar ${NOME}`);
    expect(t.post.mock.calls[1]?.slice(0, 2)).toEqual(['/api/restore', { key: 'dono/repo#12' }]);
    expect(screen.queryByRole('heading', { level: 2, name: 'Ignorados' })).toBeNull();
  });

  it('Ignorar recusado não cria ignorado', async () => {
    const t = montar(estado({ queue: [pr('dono/repo#12')] }), { ok: false, falha: 'recusado', status: 403 });
    await clicar(`Ignorar ${NOME}`);
    act(() => { t.store.trocar({ snapshot: estado() }); });
    expect(screen.queryByRole('heading', { level: 2, name: 'Ignorados' })).toBeNull();
    expect(regiao().textContent).toMatch(/HTTP 403/);
  });
});
