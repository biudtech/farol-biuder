// GET /api/usage do motor de mentira: o relatório de um período (activityReport,
// lib/usage/report.js), com os filtros documentados em docs/CONSUMO-REVIEWS.md, montado das
// tentativas fictícias de ./dados. As somas são feitas aqui, como o motor faz: a tela só mostra.
import { DIA_MS, diaDoMotor, type RevisaoCrua, type TentativaCrua } from './dados';

const DIA = /^\d{4}-\d{2}-\d{2}$/;
const TIPOS = ['review', 'pushback', 'chat', 'tool', 'outro'];

type Soma = Record<string, number>;

function zero(): Soma {
  return {
    attempts: 0, inputTokens: 0, outputTokens: 0, thinkingTokens: 0, cacheReadTokens: 0, cacheCreationTokens: 0,
    costUsd: 0, estimatedUsd: 0, unknownCost: 0, subscription: 0, unknownBilling: 0, apiUsd: 0, apiEstimatedUsd: 0, apiUnknown: 0,
  };
}

const centavos = (v: number): number => Math.round(v * 10000) / 10000;

function somar(lista: readonly TentativaCrua[]): Soma {
  const s = zero();
  for (const t of lista) {
    s.attempts! += 1;
    s.inputTokens! += t.inputTokens;
    s.outputTokens! += t.outputTokens;
    s.thinkingTokens! += t.thinkingTokens;
    s.cacheReadTokens! += t.cacheReadTokens;
    s.cacheCreationTokens! += t.cacheCreationTokens;
    if (t.billing === 'dir') s.subscription! += 1;
    if (t.costUsd === null) {
      s.unknownCost! += 1;
      if (t.billing === 'apikey') s.apiUnknown! += 1;
      continue;
    }
    s.costUsd! += t.costUsd;
    if (t.costSource === 'estimado') s.estimatedUsd! += t.costUsd;
    if (t.billing === 'apikey') {
      s.apiUsd! += t.costUsd;
      if (t.costSource === 'estimado') s.apiEstimatedUsd! += t.costUsd;
    }
  }
  for (const k of ['costUsd', 'estimatedUsd', 'apiUsd', 'apiEstimatedUsd']) s[k] = centavos(s[k]!);
  return s;
}

function agrupar<T>(lista: readonly TentativaCrua[], chave: (t: TentativaCrua) => string, montar: (nome: string, grupo: TentativaCrua[]) => T): T[] {
  const grupos = new Map<string, TentativaCrua[]>();
  for (const t of lista) grupos.set(chave(t), [...(grupos.get(chave(t)) ?? []), t]);
  return [...grupos.entries()].map(([nome, g]) => montar(nome, g));
}

function repoDe(t: TentativaCrua): string {
  return t.pr ? t.pr.split('#')[0] ?? '' : '';
}

// A tentativa como ela vai numa linha da página (normalizeActivity).
function linha(t: TentativaCrua): Record<string, unknown> {
  const { decisaoId: _d, card: _c, ...resto } = t;
  void _d; void _c;
  return { ...resto, identified: true, device: 'local', provider: 'claude', account: 'farol-revisor-exemplo' };
}

function ocorrencias(hist: readonly RevisaoCrua[], agora: number): Array<Record<string, unknown>> {
  if (!hist.length) return [];
  const ref = (i: number) => hist[i % hist.length]?.key ?? 'biudtech-exemplo/portal-web#1';
  return [
    { at: agora - 5 * 3600_000, ref: ref(3), tipo: 'nao_iniciada', motivo: 'pr_mergeado', texto: 'O PR foi mergeado antes de a revisão começar: nada a revisar.', origem: 'fila' },
    { at: agora - 30 * 3600_000, ref: ref(8), tipo: 'encerrada', motivo: 'commit_novo', texto: 'Chegou commit novo durante a revisão: ela foi encerrada e o head novo entrou na fila.', origem: 'commit_novo', sessao: 'sess-8', head: '9c1d2e3', etapa: 'codigo' },
    { at: agora - 4 * DIA_MS, ref: ref(15), tipo: 'interrompida', motivo: 'sessao_caiu', texto: 'A sessão do Claude caiu no meio da leitura do código; a retentativa automática assumiu.', origem: 'retentativa', sessao: 'sess-15', etapa: 'codigo', classe: 'rede' },
  ];
}

export interface PedidoDoConsumo {
  start?: string;
  end?: string;
  kind?: string;
  model?: string;
  repo?: string;
  author?: string;
  profile?: string;
  search?: string;
  page?: number;
  pageSize?: number;
}

export function pedidoDoConsumo(params: URLSearchParams): PedidoDoConsumo {
  const num = (v: string | null) => (v !== null && /^\d{1,6}$/.test(v) ? Number(v) : undefined);
  return {
    start: params.get('start') ?? undefined, end: params.get('end') ?? undefined, kind: params.get('kind') ?? undefined,
    model: params.get('model') ?? undefined, repo: params.get('repo') ?? undefined, author: params.get('author') ?? undefined,
    profile: params.get('profile') ?? undefined, search: params.get('search') ?? undefined,
    page: num(params.get('page')), pageSize: num(params.get('pageSize')),
  };
}

type Recorte = { ok: true; inicio: string; fim: string; tentativas: TentativaCrua[] } | { ok: false; motivo: string };

function recortar(tentativas: readonly TentativaCrua[], p: PedidoDoConsumo, agora: number, comBusca: boolean): Recorte {
  const hoje = diaDoMotor(agora);
  const fim = p.end || hoje;
  const inicio = p.start || diaDoMotor(Date.parse(`${fim}T12:00:00Z`) - 29 * DIA_MS);
  if (!DIA.test(inicio) || !DIA.test(fim)) return { ok: false, motivo: 'O período pedido não é uma data válida.' };
  if (fim > hoje) return { ok: false, motivo: 'O período termina depois de hoje.' };
  if (inicio > fim) return { ok: false, motivo: 'O começo do período vem depois do fim.' };
  const termos = comBusca && p.search ? p.search.toLowerCase().split(/\s+/).filter(Boolean) : [];
  const lista = tentativas.filter((t) => t.day >= inicio && t.day <= fim
    && (!p.kind || t.kind === p.kind) && (!p.model || t.model === p.model) && (!p.repo || repoDe(t).toLowerCase() === p.repo.toLowerCase())
    && (!p.author || (t.author ?? '').toLowerCase() === p.author.toLowerCase()) && (!p.profile || t.profile === p.profile)
    && termos.every((termo) => `${t.ref} ${t.author ?? ''} ${t.card ?? ''}`.toLowerCase().includes(termo)));
  return { ok: true, inicio, fim, tentativas: lista };
}

// O relatório, ou `{ ok: false, motivo }` com a frase do motor (sempre 200).
export function relatorioDoConsumo(tentativas: readonly TentativaCrua[], hist: readonly RevisaoCrua[], p: PedidoDoConsumo, agora: number): Record<string, unknown> {
  const r = recortar(tentativas, p, agora, true);
  if (!r.ok) return { ok: false, motivo: r.motivo };
  const sem = recortar(tentativas, { ...p, search: '' }, agora, false);
  const doPeriodo = sem.ok ? sem.tentativas : r.tentativas;
  const tamanho = Math.min(Math.max(p.pageSize ?? 8, 1), 50);

  // as operações: a página traz todas as tentativas de cada uma
  const porOperacao = new Map<string, TentativaCrua[]>();
  for (const t of tentativas) porOperacao.set(t.key, [...(porOperacao.get(t.key) ?? []), t]);
  const operacoes = [...new Set(r.tentativas.map((t) => t.key))].map((key) => {
    const todas = [...(porOperacao.get(key) ?? [])].sort((a, b) => a.at - b.at);
    const ultima = todas[todas.length - 1] as TentativaCrua;
    const decisao = hist.find((d) => d.id === ultima.decisaoId);
    return {
      ...linha(ultima), at: ultima.at, key, pr: ultima.pr || undefined, attempts: todas.map(linha),
      ...(decisao ? { decisaoId: decisao.id, etapas: decisao.stages?.stages ?? [], card: decisao.card, arquivosLidos: 3 + (Number(decisao.id.replace(/\D/g, '')) % 12) } : {}),
    };
  }).sort((a, b) => b.at - a.at);
  const paginas = Math.max(1, Math.ceil(operacoes.length / tamanho));
  const pagina = Math.min(p.page ?? 0, paginas - 1);

  const revisoes = r.tentativas.filter((t) => t.kind === 'review' && t.status === 'ok');
  const repos = [...new Set(tentativas.map(repoDe))].filter(Boolean).sort();
  return {
    ok: true,
    range: { start: r.inicio, end: r.fim, valid: true },
    totals: somar(r.tentativas),
    series: agrupar(r.tentativas, (t) => t.day, (name, g) => ({ name, ...somar(g) })).sort((a, b) => a.name.localeCompare(b.name)),
    byKind: TIPOS.map((name) => ({ name, ...somar(r.tentativas.filter((t) => t.kind === name)) })),
    models: agrupar(r.tentativas, (t) => t.model, (name, g) => {
      const s = somar(g);
      return { name, attempts: s.attempts, inputTokens: s.inputTokens, outputTokens: s.outputTokens, thinkingTokens: s.thinkingTokens, costUsd: s.costUsd, unknownCost: s.unknownCost };
    }),
    repos: agrupar(r.tentativas, repoDe, (name, g) => ({ name, ...somar(g) })),
    porGatilho: agrupar(r.tentativas, (t) => t.gatilho ?? '', (name, g) => ({ name, ...somar(g) })).filter((g) => g.name),
    history: { total: operacoes.length, page: pagina, pages: paginas, pageSize: tamanho, rows: operacoes.slice(pagina * tamanho, (pagina + 1) * tamanho) },
    options: {
      kind: [...new Set(tentativas.map((t) => t.kind))].sort(),
      model: [...new Set(tentativas.map((t) => t.model))].sort(),
      repo: repos,
      author: [...new Set(tentativas.map((t) => t.author ?? '').filter(Boolean))].sort(),
      profile: [...new Set(tentativas.map((t) => t.profile))].sort(),
    },
    completed: { reviews: revisoes.length, prs: new Set(revisoes.map((t) => t.pr)).size },
    retries: doPeriodo.filter((t) => t.status === 'interrompida').length,
    unidentified: 0,
    ...(tentativas.length ? { sinceDay: (tentativas[tentativas.length - 1] as TentativaCrua).day } : {}),
    incomplete: false,
    ocorrencias: ocorrencias(hist, agora).filter((o) => {
      const dia = diaDoMotor(o.at as number);
      return dia >= r.inicio && dia <= r.fim && (!p.repo || String(o.ref).toLowerCase().startsWith(`${p.repo.toLowerCase()}#`));
    }),
  };
}

function campoCsv(valor: unknown): string {
  let texto = valor === undefined || valor === null ? '' : String(valor);
  if (/^[\s]*[=+\-@\t\r]/.test(texto)) texto = `'${texto}`;
  return /[",\n]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
}

// O recorte inteiro, sem página (formato=csv). Período recusado volta como JSON, como no motor.
export function csvDoConsumo(tentativas: readonly TentativaCrua[], p: PedidoDoConsumo, agora: number): { tipo: 'csv'; corpo: string } | { tipo: 'json'; corpo: Record<string, unknown> } {
  const r = recortar(tentativas, p, agora, true);
  if (!r.ok) return { tipo: 'json', corpo: { ok: false, motivo: r.motivo } };
  const colunas = ['dia', 'hora', 'tipo', 'status', 'pr', 'autor', 'modelo', 'perfil', 'gatilho', 'tokens_entrada', 'tokens_saida', 'custo_usd', 'origem_do_custo'];
  const linhas = r.tentativas.map((t) => [t.day, new Date(t.at).toISOString(), t.kind, t.status, t.ref, t.author, t.model, t.profile, t.gatilho, t.inputTokens, t.outputTokens, t.costUsd, t.costSource].map(campoCsv).join(','));
  return { tipo: 'csv', corpo: `﻿${[colunas.join(','), ...linhas].join('\n')}\n` };
}
