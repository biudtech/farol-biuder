// @vitest-environment jsdom
// Postadas hoje no molde do cartão da autoanálise (18/11/2026): a borda pelo que saiu, as pílulas
// com o detalhe de GET /api/decision e a faixa com todas as etapas feitas.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Cliente, Resultado } from '@/transporte/cliente';
import { PostadasHoje } from './PostadasHoje';
import { controleFalso } from './apoio-de-teste';

vi.mock('next/link', () => ({
  default: ({ href, children, ...resto }: { href: string; children: ReactNode }) => <a href={href} {...resto}>{children}</a>,
}));

afterEach(cleanup);

const AGORA = Date.now();
const DIA = 86400000;
const URL = 'https://github.com/dono/repo/pull/12';

function resolvida(extra: Record<string, unknown> = {}) {
  return {
    id: 'd1', key: 'dono/repo#12', resolvedAt: AGORA, status: 'auto_approved', action: 'approve', card: 'BT-7',
    pr: { url: URL, title: 'Corrige o cálculo', author: 'ana' }, stages: { totalMs: 438000, stages: [] }, reportMarkdown: '', reasons: [], attention: [],
    ...extra,
  };
}

// o detalhe que GET /api/decision devolve para a revisão d1
const DETALHE = {
  found: true,
  decision: {
    ...resolvida({ action: 'request_changes' }),
    checks: { conferidoNoHead: true, semExigencia: false, naoVerdes: [], herdados: [{ nome: 'osv', estado: 'vermelho' }] },
    criteriosDoCard: [{ texto: 'a', atende: true }, { texto: 'b', atende: true }, { texto: 'c', atende: false }],
    achados: [{ severidade: 'blocking', titulo: 'Editar falha sempre com o histórico vazio' }, { severidade: 'suggestion', titulo: 'Nome' }],
    rodadasDoPr: { itens: [{ id: 'd0', rodada: 1, publicado: 'approve' }, { id: 'd1', rodada: 3, head: 'abc1234', publicado: 'request_changes' }] },
    tamanhoDoPr: { arquivos: 14, adicoes: 612, remocoes: 148 },
    execucao: { tentativas: 1, modelos: [], duracaoMs: 420000, custoUsd: 2.84 },
  },
};

function clienteCom(respostas: Record<string, unknown>) {
  const get = vi.fn(async (caminho: string, ler: (bruto: unknown) => unknown): Promise<Resultado<unknown>> => {
    const id = new URLSearchParams(caminho.split('?')[1]).get('id') ?? '';
    if (!Object.hasOwn(respostas, id)) return { ok: false, falha: 'rede', status: 0 };
    return { ok: true, dados: ler(respostas[id]) };
  });
  return { get } as unknown as Pick<Cliente, 'get'> & { get: typeof get };
}

const parecer = (cartao: HTMLElement, texto: string | RegExp) => within(cartao).getByText(texto);

describe('seção Postadas hoje', () => {
  it('sem nada hoje, diz numa frase curta, e o cabeçalho leva ao Histórico', () => {
    render(<PostadasHoje resolvidas={[resolvida({ resolvedAt: AGORA - 2 * DIA }), resolvida({ id: 'd2', action: 'skip' })]} agora={AGORA} />);
    expect(screen.getByRole('heading', { level: 2, name: 'Postadas hoje' })).toBeTruthy();
    expect(screen.getByText('Nenhuma revisão postada hoje.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Ver histórico' }).getAttribute('href')).toBe('/historico');
  });

  it('só as de hoje e publicadas, uma linha que abre por revisão, com o desfecho em ícone e chip na cor do que saiu', () => {
    render(
      <PostadasHoje
        agora={AGORA}
        resolvidas={[
          resolvida(),
          resolvida({ id: 'd2', key: 'dono/repo#13', action: 'request_changes', pr: { title: 'Troca a base' } }),
          resolvida({ id: 'd3', key: 'dono/repo#14', action: 'comment', pr: { title: 'Só comenta' } }),
          resolvida({ id: 'ontem', resolvedAt: AGORA - 2 * DIA }),
          resolvida({ id: 'pulada', action: 'skip', status: 'skipped' }),
        ]}
      />,
    );
    const cartoes = screen.getAllByRole('article');
    expect(cartoes).toHaveLength(3);
    expect(cartoes.every((c) => c.getAttribute('data-linha') === 'sim')).toBe(true);
    expect(cartoes[0]?.getAttribute('aria-label')).toBe('dono/repo#12: Aprovação. Publicado automaticamente.');
    expect(parecer(cartoes[0] as HTMLElement, 'Aprovado').getAttribute('data-tom')).toBe('ok');
    expect(parecer(cartoes[1] as HTMLElement, 'Pediu mudanças').getAttribute('data-tom')).toBe('ruim');
    expect(parecer(cartoes[2] as HTMLElement, 'Comentado').getAttribute('data-tom')).toBe('aviso');
  });

  it('o título leva ao resultado, o ícone ao GitHub, sem faixa de etapas nem barra', () => {
    render(<PostadasHoje resolvidas={[resolvida()]} agora={AGORA} />);
    expect(screen.queryByRole('group', { name: /^Andamento da revisão/ })).toBeNull();
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.getByRole('link', { name: /, ver o resultado de dono\/repo#12$/ }).getAttribute('href')).toBe('/historico?id=d1&pr=dono%2Frepo%2312');
    expect(screen.getByRole('link', { name: /Abrir no GitHub/ }).getAttribute('href')).toBe(URL);
  });

  it('sem o detalhe, a linha diz o que o snapshot sabe: o parecer, a hora e o card, sem inventar', () => {
    render(<PostadasHoje resolvidas={[resolvida()]} agora={AGORA} />);
    const cartao = screen.getByRole('article');
    expect(parecer(cartao, 'Aprovado')).toBeTruthy();
    expect(within(cartao).getByText(/^postado às \d\d:\d\d$/)).toBeTruthy();
    expect(within(cartao).getByText('card BT-7')).toBeTruthy();
    // na gaveta, os chips dizem o traço com texto neutro, nunca inventado
    expect(within(within(cartao).getByRole('list', { name: 'Resumo' })).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      '\u2013Checks obrigatóriosSem leitura gravada',
      '\u2013CardBT-7: critérios não declarados',
    ]);
  });

  it('com o detalhe de GET /api/decision: a rodada, os bloqueios no chip e o bloqueio embaixo', async () => {
    const cliente = clienteCom({ d1: DETALHE });
    render(<PostadasHoje resolvidas={[resolvida({ action: 'request_changes' })]} cliente={cliente} agora={AGORA} />);
    const cartao = screen.getByRole('article');
    await act(async () => {});
    expect(cliente.get).toHaveBeenCalledTimes(1);
    expect(cliente.get.mock.calls[0]?.[0]).toBe('/api/decision?key=dono%2Frepo%2312&id=d1');
    expect(parecer(cartao, 'Pediu mudanças · 1 bloqueio').getAttribute('data-tom')).toBe('ruim');
    // a gaveta traz os chips dos checks e do card
    expect(within(within(cartao).getByRole('list', { name: 'Resumo' })).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      '✓Checks obrigatóriosVerdes · osv herdado da base',
      '!Card2 de 3 critérios atendidos',
    ]);
    expect(within(cartao).getByText(/^postado às \d\d:\d\d$/)).toBeTruthy();
    expect(within(cartao).getByText('3ª rodada')).toBeTruthy();
    expect(within(cartao).getByText('card BT-7')).toBeTruthy();
    expect(within(cartao).getByText(/^Editar falha sempre com o histórico vazio/)).toBeTruthy();
  });

  it('a busca do detalhe que falha não se repete e a linha fica com o que o snapshot sabe', async () => {
    const cliente = clienteCom({});
    const { rerender } = render(<PostadasHoje resolvidas={[resolvida()]} cliente={cliente} agora={AGORA} />);
    await act(async () => {});
    rerender(<PostadasHoje resolvidas={[resolvida(), resolvida({ id: 'd2', key: 'dono/repo#13' })]} cliente={cliente} agora={AGORA} />);
    await act(async () => {});
    expect(cliente.get.mock.calls.map(([c]) => new URLSearchParams(String(c).split('?')[1]).get('id'))).toEqual(['d1', 'd2']);
    expect(parecer(screen.getAllByRole('article')[0] as HTMLElement, 'Aprovado')).toBeTruthy();
  });

  it('Revisar de novo manda a URL do PR', () => {
    const { controle, disparar } = controleFalso();
    render(<PostadasHoje resolvidas={[resolvida()]} controle={controle} agora={AGORA} />);
    fireEvent.click(screen.getByRole('button', { name: 'Revisar de novo PR #12 de dono/repo' }));
    expect(disparar).toHaveBeenCalledWith({ tipo: 'revisar', url: URL, deNovo: true, alvo: 'dono/repo#12', nome: 'PR #12 de dono/repo' });
  });

  it('revisão recente que chegou ilegível vira nota, e a lista diz o resto', () => {
    render(<PostadasHoje resolvidas={[{ key: 'sem-id#1' }]} agora={AGORA} />);
    expect(screen.getByText('1 revisão recente chegou do motor numa forma que esta tela não lê e ficou de fora da lista.')).toBeTruthy();
    expect(screen.getByText('Nenhuma revisão postada hoje.')).toBeTruthy();
  });
});
