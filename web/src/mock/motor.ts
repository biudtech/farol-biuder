// O motor de mentira: o estado em memória, a simulação de uma revisão andando pelas cinco
// etapas e o que cada rota faz. Sem rede: quem fala HTTP com o front é ./busca.
//
// O estado vai para a tela como o motor real manda (lib/estado-delta.js): o snapshot inteiro no
// `state` de cada conexão e, depois, `state-patch` com as chaves de topo que mudaram (comparadas
// pelo texto JSON) e a hora do motor (`agora`) em todo patch.
import type { Cenario } from './cenario';
import { csvDoConsumo, pedidoDoConsumo, relatorioDoConsumo } from './consumo';
import {
  CONTA, DIA_MS, ETAPAS, MINUTO_MS, PREFIXO_DA_SESSAO, arquivosDoPr, cardDo, detalheDaRevisao, diaDoMotor, esperaConflitoDoMock, itemDaFila, linhaDoFeed, mundo,
  prFicticio, progresso, sessaoAtiva, sessoesPareadas,
  type Mundo, type PrFicticio, type RevisaoCrua, type SnapshotCru, type TentativaCrua,
} from './dados';

export type Ouvinte = (tipo: string, dados: unknown) => void;

// A resposta de uma rota, antes de virar Response.
export type Resposta =
  | { status: number; json: unknown }
  | { status: number; texto: string; tipo: string; cabecalhos?: Record<string, string> };

// Uma revisão em andamento na simulação.
interface Andamento {
  id: string;
  pr: PrFicticio;
  inicio: number;
  etapa: number;
  lidos: number;
  arquivos: string[];
}

export interface MotorDeMentira {
  readonly cenario: Cenario;
  snapshot(): SnapshotCru;
  assinar(ouvinte: Ouvinte): () => void;
  // um passo da simulação (o relógio chama; o teste chama direto)
  avancar(): void;
  // GET e POST de /api/*, menos o /api/events (que é de ./busca)
  get(caminho: string, params: URLSearchParams): Resposta;
  post(caminho: string, corpo: Record<string, unknown>, autenticado: boolean): Resposta;
}

const json = (corpo: unknown, status = 200): Resposta => ({ status, json: corpo });
const NAO_ACHEI = json({ error: 'not found' }, 404);

// As chaves de `POST /api/settings` que o front edita (lib/settings.js); o resto volta em `ignoradas`.
const PREFERENCIAS = ['parallelReviews', 'reviewModel', 'reviewEffort', 'reviewFast', 'intervalSeconds', 'reReviewResume', 'autoPushback', 'economiaDeToken', 'people', 'claudeProfiles', 'claudeProfileId', 'globalParallelReviews'];

const RECADOS = [
  { kind: 'info', text: 'Checagem concluída: nenhum PR novo pedido à conta.' },
  { kind: 'ok', text: 'A contestação de biudtech-exemplo/portal-web foi analisada: a revisão estava certa.' },
  { kind: 'error', text: 'Falha ao ler o card PAG-999 no Jira (HTTP 404); a revisão segue sem o card.' },
];

export function criarMotorDeMentira(cenario: Cenario, agora: () => number = Date.now): MotorDeMentira {
  const m: Mundo = mundo(cenario, agora());
  const s = m.snapshot;
  const ouvintes = new Set<Ouvinte>();
  let publicado = serializar(s);
  let passo = 0;
  let checando = 0;

  const andamentos: Andamento[] = s.activeSessions.map((sessao) => {
    const pr = prFicticioPelaChave(sessao.pr?.key ?? '') as PrFicticio;
    const p = sessao.progresso;
    return { id: sessao.id, pr, inicio: sessao.startedAt ?? agora(), etapa: (p?.etapa ?? 1) - 1, lidos: p?.arquivosLidos ?? 0, arquivos: arquivosDoPr(pr.number, sessao.arquivosPr ?? 8) };
  });
  let proximaSessao = andamentos.length + 1;
  desenharSessoes();
  publicado = serializar(s);

  function prFicticioPelaChave(chave: string): PrFicticio | undefined {
    for (let i = 0; i < 700; i += 1) {
      const p = prFicticio(i);
      if (p.key.toLowerCase() === chave.toLowerCase()) return p;
    }
    return undefined;
  }

  function emitir(tipo: string, dados: unknown): void {
    for (const o of [...ouvintes]) o(tipo, dados);
  }

  function recado(kind: 'info' | 'ok' | 'error', text: string): void {
    emitir('toast', { kind, text });
  }

  // O patch do que mudou desde o último publicado, como corpoDoPatch (lib/estado-delta.js).
  function publicar(): void {
    s.agora = agora();
    const atual = serializar(s);
    const alterados = Object.keys(atual).filter((k) => atual[k] !== publicado[k] && k !== 'agora');
    publicado = atual;
    if (!alterados.length) return;
    const campos: Record<string, unknown> = { agora: s.agora };
    for (const k of alterados) campos[k] = JSON.parse(atual[k] as string);
    emitir('state-patch', { campos, removidos: [] });
  }

  function desenharSessoes(): void {
    const t = agora();
    s.activeSessions = andamentos.map((a) => sessaoAtiva(a.pr, a.id, a.inicio, a.etapa, a.lidos, a.arquivos, t));
    s.activity = Object.fromEntries(Object.entries(s.activity).filter(([id]) => andamentos.some((a) => a.id === id)));
  }

  function comecar(pr: PrFicticio): Andamento {
    const a: Andamento = { id: `${PREFIXO_DA_SESSAO}${proximaSessao}`, pr, inicio: agora(), etapa: 0, lidos: 0, arquivos: arquivosDoPr(pr.number, 6 + (pr.number % 8)) };
    proximaSessao += 1;
    andamentos.push(a);
    s.activity = { ...s.activity, [a.id]: [linhaDoFeed(0, pr, undefined, agora())] };
    if (!s.queue.some((q) => q.key === pr.key)) s.queue = [itemDaFila(pr, agora()), ...s.queue];
    s.headlessWaiting = s.headlessWaiting.filter((k) => k !== pr.key);
    s.headlessWaitingPrs = s.headlessWaitingPrs.filter((p) => p.key !== pr.key);
    s.headlessWaitingDetails = Object.fromEntries(Object.entries(s.headlessWaitingDetails).filter(([k]) => k !== pr.key));
    return a;
  }

  // A revisão terminou: sai das sessões e da fila, e entra no histórico como postada agora.
  function concluir(a: Andamento): void {
    const t = agora();
    const n = proximaSessao * 7;
    const action = (['approve', 'request_changes', 'comment'] as const)[n % 3] as 'approve' | 'request_changes' | 'comment';
    const status = action === 'approve' ? 'auto_approved' : action === 'request_changes' ? 'auto_rejected' : 'commented_inconclusive';
    const totalMs = t - a.inicio;
    const item: RevisaoCrua = {
      id: `dec-sim-${a.id}-${t}`,
      key: a.pr.key,
      createdAt: a.inicio,
      resolvedAt: t,
      status,
      action,
      verdict: action === 'request_changes' ? 'request_changes' : 'approve',
      card: cardDo(a.pr),
      pr: { repo: a.pr.repo, number: a.pr.number, url: a.pr.url, title: a.pr.title, author: a.pr.author },
      stages: { totalMs, stages: ETAPAS.map((e, i) => ({ id: e.id, label: e.rotulo, ms: Math.round(totalMs / 5) + i })) },
      verificationCheckpoint: { total: 4, confirmedCount: 4, conflictCount: 0 },
      reportMarkdown: `## Resumo\n\nRevisão de **${a.pr.title.toLowerCase()}** concluída pela simulação do mock.`,
      reasons: [],
      attention: [],
    };
    m.historico.unshift(item);
    const tentativa: TentativaCrua = {
      key: `op-${item.id}`, at: t, day: diaDoMotor(t), kind: 'review', status: 'ok', ref: item.key, pr: item.key, model: 'Sonnet 4.5',
      profile: 'assinatura-principal', billing: 'dir', gatilho: 'primeira', author: a.pr.author, duration: totalMs, durationKnown: true,
      inputTokens: 21_000, outputTokens: 3_900, thinkingTokens: 900, cacheReadTokens: 290_000, cacheCreationTokens: 11_000, costUsd: 1.37, costSource: 'medido',
      decisaoId: item.id, card: item.card,
    };
    m.tentativas.unshift(tentativa);
    andamentos.splice(andamentos.indexOf(a), 1);
    s.queue = s.queue.filter((q) => q.key !== a.pr.key);
    s.inicioAutomatico = Object.fromEntries(Object.entries(s.inicioAutomatico).filter(([k]) => k !== a.pr.key));
    s.decisions = { pending: s.decisions.pending, resolved: m.historico.slice(0, 30) };
    const frase = { approve: 'aprovado sem ressalvas', request_changes: 'pedido de mudanças publicado', comment: 'comentário neutro publicado' }[action];
    recado(action === 'request_changes' ? 'info' : 'ok', `${a.pr.repo}#${a.pr.number}: ${frase}.`);
  }

  function avancarRevisoes(): void {
    for (const a of [...andamentos]) {
      if (a.etapa >= ETAPAS.length) {
        concluir(a);
        continue;
      }
      if (a.etapa === 2 && a.lidos < a.arquivos.length) a.lidos = Math.min(a.arquivos.length, a.lidos + 2);
      else a.etapa += 1;
      const t = agora();
      const item = linhaDoFeed(a.etapa, a.pr, a.etapa === 2 ? a.arquivos[a.lidos - 1] : undefined, t);
      const restante = 11 * MINUTO_MS - (t - a.inicio);
      emitir('activity', { id: a.id, item, progresso: progresso(a.etapa, a.lidos, a.arquivos, restante) });
      s.activity = { ...s.activity, [a.id]: [...(s.activity[a.id] ?? []), item].slice(-120) };
    }
    // vaga livre puxa o próximo da fila
    while (andamentos.length < 2 && m.proximos.length && cenario !== 'vazio') comecar(m.proximos.shift() as PrFicticio);
    desenharSessoes();
  }

  function avancarChecagem(): void {
    if (cenario === 'erro') return;
    if (checando > 0) {
      checando += 1;
      s.checagem = { total: 2, feitas: Math.min(2, checando - 1), ...(checando - 1 < 2 ? { agora: ['biudtech-exemplo', 'loja-exemplo'][checando - 1] as string } : {}) };
      if (checando > 3) {
        checando = 0;
        s.status = 'idle';
        s.checagem = null;
        s.lastCheckAt = agora();
        s.nextCheckAt = agora() + s.config.intervalSeconds * 1000;
      }
      return;
    }
    if (passo % 24 === 12) iniciarChecagem();
  }

  function iniciarChecagem(): void {
    if (cenario === 'erro') return;
    checando = 1;
    s.status = 'checking';
    s.checagem = { total: 2, feitas: 0, agora: 'biudtech-exemplo' };
  }

  function avancar(): void {
    passo += 1;
    avancarRevisoes();
    avancarChecagem();
    if (passo % 9 === 4) {
      const r = RECADOS[Math.floor(passo / 9) % RECADOS.length] as (typeof RECADOS)[number];
      recado(r.kind as 'info' | 'ok' | 'error', r.text);
    }
    publicar();
  }

  /* ---------- as rotas ---------- */

  function decisoes(params: URLSearchParams): Resposta {
    const recusa = (campo: string) => json({ ok: false, code: 'parametro_invalido', campo }, 400);
    for (const nome of ['page', 'pageSize', 'q', 'veredito', 'repo', 'desde', 'ate', 'formato']) if (params.getAll(nome).length > 1) return recusa(nome);
    const page = params.get('page') ?? '1';
    const pageSize = params.get('pageSize') ?? '30';
    if (!/^[1-9]\d{0,8}$/.test(page)) return recusa('page');
    if (!/^[1-9]\d{0,2}$/.test(pageSize) || Number(pageSize) > 100) return recusa('pageSize');
    const veredito = params.get('veredito') ?? '';
    if (veredito && !['approve', 'request_changes', 'comment', 'skip'].includes(veredito)) return recusa('veredito');
    const desde = params.get('desde') ?? '';
    const ate = params.get('ate') ?? '';
    for (const [campo, valor] of [['desde', desde], ['ate', ate]] as const) if (valor && !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return recusa(campo);
    if (desde && ate && ate < desde) return recusa('ate');
    const formato = params.get('formato');
    if (formato !== null && formato !== 'csv') return recusa('formato');
    const q = (params.get('q') ?? '').slice(0, 200);
    const repo = (params.get('repo') ?? '').trim().toLowerCase();
    const sem = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const termos = sem(q).split(/\s+/).filter((t) => /[a-z0-9]/.test(t));
    const publicado = (r: RevisaoCrua) => (['approve', 'request_changes', 'comment'].includes(r.action ?? '') ? r.action : 'skip');
    const itens = m.historico.filter((r) => {
      if (veredito && publicado(r) !== veredito) return false;
      if (repo && (r.pr?.repo ?? '').toLowerCase() !== repo) return false;
      if (desde || ate) {
        if (!r.resolvedAt) return false;
        const dia = diaDoMotor(r.resolvedAt);
        if ((desde && dia < desde) || (ate && dia > ate)) return false;
      }
      const texto = sem(`${r.pr?.repo ?? ''} ${r.pr?.number ?? ''} ${r.pr?.title ?? ''} ${r.pr?.author ?? ''} ${r.card ?? ''}`);
      return termos.every((t) => texto.includes(t));
    });
    if (formato === 'csv') {
      const campo = (v: unknown) => {
        let t = v === undefined || v === null ? '' : String(v);
        if (/^\s*[=+\-@\t\r]/.test(t)) t = `'${t}`;
        return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
      };
      const linhas = itens.map((r) => [r.resolvedAt ? new Date(r.resolvedAt).toISOString() : '', r.pr?.repo, r.pr?.number, r.pr?.title, r.pr?.author, r.card, r.action, r.status].map(campo).join(','));
      return { status: 200, tipo: 'text/csv; charset=utf-8', texto: `﻿${['resolvida_em,repositorio,numero,titulo,autor,card,publicado,status', ...linhas].join('\n')}\n`, cabecalhos: { 'content-disposition': `attachment; filename="farol-historico-${diaDoMotor(agora())}.csv"` } };
    }
    const tamanho = Number(pageSize);
    const total = itens.length;
    const pages = Math.max(1, Math.ceil(total / tamanho));
    const pagina = Number(page);
    const repos = [...new Map(m.historico.map((r) => [(r.pr?.repo ?? '').toLowerCase(), r.pr?.repo ?? ''])).values()].filter(Boolean).sort();
    const seteDias = diaDoMotor(agora() - 6 * DIA_MS);
    return json({
      ok: true, page: pagina, pageSize: tamanho, total, pages, items: itens.slice((pagina - 1) * tamanho, pagina * tamanho), repos,
      recentes7Dias: m.historico.filter((r) => r.resolvedAt && diaDoMotor(r.resolvedAt) >= seteDias).length,
    });
  }

  function decisao(params: URLSearchParams): Resposta {
    const key = params.get('key') ?? '';
    const id = params.get('id');
    if (id !== null && !/^[A-Za-z0-9_-]{1,64}$/.test(id)) return json({ ok: false, code: 'parametro_invalido', campo: 'id' }, 400);
    const doPr = m.historico.filter((r) => r.key.toLowerCase() === key.toLowerCase());
    const achada = id ? doPr.find((r) => r.id === id) : doPr[0];
    return achada ? json({ found: true, decision: detalheDaRevisao(achada, doPr) }) : json({ found: false, decision: null });
  }

  function get(caminho: string, params: URLSearchParams): Resposta {
    switch (caminho) {
      case '/api/health': return json({ ok: true });
      case '/api/state': s.agora = agora(); return json(s);
      case '/api/decisions': return decisoes(params);
      case '/api/decision': return decisao(params);
      case '/api/team': return json(m.time);
      case '/api/doctor': return json(s.doctor);
      case '/api/usage': {
        const formato = params.get('formato');
        if (formato !== null && formato !== 'csv') return json({ ok: false, code: 'parametro_invalido', campo: 'formato' }, 400);
        const pedido = pedidoDoConsumo(params);
        if (formato === 'csv') {
          const csv = csvDoConsumo(m.tentativas, pedido, agora());
          return csv.tipo === 'json' ? json(csv.corpo) : { status: 200, tipo: 'text/csv; charset=utf-8', texto: csv.corpo, cabecalhos: { 'content-disposition': `attachment; filename="farol-consumo-${diaDoMotor(agora())}.csv"` } };
        }
        return json(relatorioDoConsumo(m.tentativas, m.historico, pedido, agora()));
      }
      default: return NAO_ACHEI;
    }
  }

  function revisar(corpo: Record<string, unknown>): Resposta {
    const urls = Array.isArray(corpo.urls) ? corpo.urls.filter((u): u is string => typeof u === 'string') : [];
    if (!urls.length) return json({ ok: false, error: 'Nenhum PR informado.' });
    for (const url of urls) {
      const casou = /github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)/.exec(url);
      if (!casou) return json({ ok: false, error: `Endereço de PR não reconhecido: ${url}` });
      const chave = `${casou[1]}#${casou[2]}`;
      if (andamentos.some((a) => a.pr.key.toLowerCase() === chave.toLowerCase())) return json({ ok: false, error: 'Esse PR já está em análise.' });
      const pr = prFicticioPelaChave(chave) ?? { key: chave, url, title: `PR #${casou[2]}`, author: 'ana-ficticia', repo: casou[1] as string, number: Number(casou[2]) };
      s.deFora = s.deFora.filter((d) => d.key.toLowerCase() !== chave.toLowerCase());
      m.proximos = m.proximos.filter((p) => p.key !== pr.key);
      comecar(pr);
    }
    desenharSessoes();
    recado('info', `Revisão pedida: ${urls.length === 1 ? 'o PR entrou' : `${urls.length} PRs entraram`} em análise.`);
    return json({ ok: true });
  }

  function cancelar(corpo: Record<string, unknown>): Resposta {
    const a = andamentos.find((x) => x.id === corpo.id);
    if (!a) return json({ ok: false, error: 'Essa sessão já terminou.' });
    if (a.etapa >= 4) return json({ ok: false, error: 'O envio do review já começou: o cancelamento foi recusado.' });
    andamentos.splice(andamentos.indexOf(a), 1);
    m.proximos.push(a.pr);
    desenharSessoes();
    recado('info', `Revisão de ${a.pr.repo}#${a.pr.number} cancelada.`);
    return json({ ok: true });
  }

  function ignorar(corpo: Record<string, unknown>): Resposta {
    const key = String(corpo.key ?? '');
    const pr = prFicticioPelaChave(key);
    const naFila = s.queue.find((q) => q.key === key);
    if (!pr && !naFila) return json({ ok: false, error: 'O motor não conhece esse PR.' });
    s.deFora = [...s.deFora.filter((d) => d.key !== key), {
      key, motivo: 'ignorado', detalhe: {}, url: naFila?.url ?? pr?.url, title: naFila?.title ?? pr?.title, author: naFila?.author ?? pr?.author,
      repo: naFila?.repo ?? pr?.repo, number: naFila?.number ?? pr?.number,
    }];
    m.proximos = m.proximos.filter((p) => p.key !== key);
    return json({ ok: true });
  }

  function restaurar(corpo: Record<string, unknown>): Resposta {
    const key = String(corpo.key ?? '');
    const estava = s.deFora.find((d) => d.key === key);
    s.deFora = s.deFora.filter((d) => d.key !== key);
    delete s.parked[key];
    s.parked = { ...s.parked };
    const pr = prFicticioPelaChave(key);
    if (estava && pr && !m.proximos.some((p) => p.key === key)) m.proximos.push(pr);
    return json({ ok: true });
  }

  function contestar(corpo: Record<string, unknown>): Resposta {
    const key = String(corpo.key ?? '');
    const outcome = String(corpo.outcome ?? '');
    const resto = Object.fromEntries(Object.entries(s.pushbacks).filter(([k]) => k !== key));
    s.pushbacks = outcome
      ? { ...resto, [key]: { outcome, status: 'confirmed', note: String(corpo.note ?? '') || undefined, author: String(corpo.author ?? '') || undefined, source: 'manual', at: agora() } }
      : resto;
    return json({ ok: true });
  }

  function preferencias(corpo: Record<string, unknown>): Resposta {
    const ignoradas = Object.keys(corpo).filter((k) => !PREFERENCIAS.includes(k));
    const c = s.config as unknown as Record<string, unknown>;
    for (const [chave, valor] of Object.entries(corpo)) {
      if (!PREFERENCIAS.includes(chave)) continue;
      if (chave === 'intervalSeconds' && typeof valor === 'number') c[chave] = Math.min(3600, Math.max(180, Math.round(valor)));
      else if (chave === 'claudeProfiles' && Array.isArray(valor)) {
        // o motor repõe a chave e a pasta que já guardava (patchDaTela): aqui, o temChave
        c[chave] = valor.map((p: Record<string, unknown>) => ({ ...s.config.claudeProfiles.find((v) => v.id === p.id), ...p }));
      } else c[chave] = valor;
    }
    s.config = { ...s.config };
    // 24/12/2026: a troca da economia de token vale em seguida, como no motor. Ligada, o PR em
    // conflito que ainda espera na fila passa a ser segurado; desligada, nenhum fica.
    if ('economiaDeToken' in corpo) {
      const naEspera = m.emConflito !== null && s.queue.some((q) => q.key === m.emConflito) && !andamentos.some((a) => a.pr.key === m.emConflito);
      s.esperaConflito = esperaConflitoDoMock(s.config.economiaDeToken === true, naEspera ? m.emConflito : null, agora());
    }
    return json({ ok: true, config: s.config, ...(ignoradas.length ? { ignoradas } : {}) });
  }

  function editarConta(corpo: Record<string, unknown>): Resposta {
    const conta = s.accounts.find((a) => a.user === corpo.user);
    if (!conta) return json({ ok: false, erro: 'O motor não tem essa conta.' });
    if (corpo.tipo === 'regra-review') {
      const org = String(corpo.organization ?? '');
      const regras = { ...conta.reviewRules };
      const regra = { ...(regras[org] ?? { authors: {} }), authors: { ...(regras[org]?.authors ?? {}) } };
      const modo = corpo.mode;
      if (typeof corpo.author === 'string') {
        if (modo === 'inherit') delete regra.authors[corpo.author];
        else regra.authors[corpo.author] = modo as 'auto' | 'manual';
      } else if (modo === 'inherit') delete regra.mode;
      else regra.mode = modo as 'auto' | 'manual';
      if (regra.mode === undefined && !Object.keys(regra.authors).length) delete regras[org];
      else regras[org] = regra;
      conta.reviewRules = regras;
    } else {
      const campos = (typeof corpo.campos === 'object' && corpo.campos !== null ? corpo.campos : {}) as Record<string, unknown>;
      Object.assign(conta, campos);
    }
    s.accounts = [...s.accounts];
    return json({ ok: true });
  }

  function removerDoTime(corpo: Record<string, unknown>): Resposta {
    const login = String(corpo.login ?? '').toLowerCase();
    const antes = m.time.length + Object.keys(s.config.people).length;
    m.time = m.time.filter((a) => a.login.toLowerCase() !== login);
    s.config = { ...s.config, people: Object.fromEntries(Object.entries(s.config.people).filter(([l]) => l.toLowerCase() !== login)) };
    s.pushbacks = Object.fromEntries(Object.entries(s.pushbacks).filter(([, p]) => (p.author ?? '').toLowerCase() !== login));
    return json({ ok: true, removed: antes !== m.time.length + Object.keys(s.config.people).length });
  }

  function post(caminho: string, corpo: Record<string, unknown>, autenticado: boolean): Resposta {
    const resposta = rota(caminho, corpo, autenticado);
    publicar();
    return resposta;
  }

  function rota(caminho: string, corpo: Record<string, unknown>, autenticado: boolean): Resposta {
    switch (caminho) {
      case '/api/check': iniciarChecagem(); recado('info', 'Checagem pedida: buscando os PRs pedidos à conta.'); return json({ ok: true });
      case '/api/review': return revisar(corpo);
      case '/api/cancel': return cancelar(corpo);
      case '/api/ignore': return ignorar(corpo);
      case '/api/restore': return restaurar(corpo);
      case '/api/pushback': return contestar(corpo);
      case '/api/settings': return preferencias(corpo);
      case '/api/accounts/edit': return editarConta(corpo);
      case '/api/team/remove': return removerDoTime(corpo);
      case '/api/decide': return json({ ok: false, error: 'Não há mais mesa: o revisor publica sozinho.' });
      case '/api/auth/sessions': return json({ ok: true, sessoes: sessoesPareadas(agora()).map((x) => ({ ...x, atual: x.atual && autenticado })) });
      case '/api/auth/revoke': {
        const achada = sessoesPareadas(agora()).find((x) => x.id === corpo.id);
        return achada ? json({ ok: true, eraAtual: achada.atual }) : json({ ok: false, code: 'sessao_inexistente' });
      }
      case '/api/claude/profile-test': {
        const id = String(corpo.profileId ?? '');
        const perfil = s.config.claudeProfiles.find((p) => p.id === id);
        if (!perfil) return json({ ok: false, code: 'perfil_inexistente', motivo: 'O motor não tem esse perfil.' });
        const assinatura = perfil.kind === 'dir';
        return json({
          ok: true,
          perfil: {
            id: perfil.id, label: perfil.label, kind: perfil.kind,
            campos: {
              tipoAuth: { valor: assinatura ? 'assinatura' : 'chave de API', origem: 'detectado' },
              chave: { valor: !assinatura, origem: 'validado' },
              login: { valor: assinatura, origem: 'validado' },
              email: { valor: assinatura ? 'revisor@exemplo-ficticio.com' : '', origem: assinatura ? 'informado' : 'desconhecido', ...(assinatura ? {} : { motivo: 'Perfil de chave não tem e-mail.' }) },
              plano: { valor: assinatura ? 'Max' : 'API', origem: 'inferido' },
            },
          },
        });
      }
      case '/api/claude/profile-add': {
        const label = String(corpo.label ?? '').trim().replace(/\s+/g, ' ');
        if (!label) return json({ ok: false, code: 'nome_vazio', erro: 'O nome do perfil está vazio.' });
        if (s.config.claudeProfiles.some((p) => (p.label || p.id).toLowerCase() === label.toLowerCase())) return json({ ok: false, code: 'nome_repetido', erro: 'Já existe um perfil com esse nome.' });
        const id = `perfil-${String(s.config.claudeProfiles.length + 1).padStart(8, '0')}`;
        // a chave entre aspas, como em dados.ts: é fixture, não corpo para o motor
        s.config = { ...s.config, 'claudeProfiles': [...s.config.claudeProfiles, { id, label, kind: 'dir' }] };
        if (s.doctor) s.doctor = { ...s.doctor, claudeAuth: [...s.doctor.claudeAuth, { id, label, ready: false, assinaturaMode: true }] };
        return json({ ok: true, ignoradas: [], id, config: s.config });
      }
      case '/api/claude/login-web/start': return json({ ok: true, loginId: `login-${agora()}`, url: 'https://claude.ai/oauth/authorize?exemplo=mock' });
      case '/api/claude/login-web/code': return String(corpo.code ?? '').length >= 6 ? json({ ok: true }) : json({ ok: false, code: 'codigo-invalido', motivo: 'O código colado não foi aceito.' });
      case '/api/claude/login-web/cancel': return json({ ok: true });
      case '/api/jira/test': return json({ ok: true, quem: 'Revisor Exemplo' });
      case '/api/jira/credential': return json({ ok: true });
      case '/api/jira/credential/remove': return json({ ok: true });
      default: return NAO_ACHEI;
    }
  }

  return {
    cenario,
    snapshot: () => {
      s.agora = agora();
      return s;
    },
    assinar(ouvinte) {
      ouvintes.add(ouvinte);
      return () => { ouvintes.delete(ouvinte); };
    },
    avancar,
    get,
    post,
  };
}

function serializar(s: SnapshotCru): Record<string, string> {
  return Object.fromEntries(Object.entries(s).map(([k, v]) => [k, JSON.stringify(v ?? null)]));
}

export { CONTA };
