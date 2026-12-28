// O contrato do motor de mentira: toda fixture passa pelos leitores de verdade de
// src/contratos/ sem descarte nenhum, e a sessão do front (criarApp) entra, recebe o estado,
// os patches, as linhas do feed e os avisos pelo fluxo SSE do mock sem registrar nada torto.
// É o que garante que, ligado o motor real, a forma é a mesma.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { lerPareamento, lerStatusDaAutenticacao } from '@/contratos/auth';
import type { Leitor } from '@/contratos/formas';
import { lerCsv, lerDetalheDaRevisao, lerPaginaDoHistorico, lerRevisao } from '@/contratos/historico';
import { CABECALHOS_DO_CSV, lerCsvDoConsumo, lerRespostaDoConsumo } from '@/contratos/consumo';
import { CHAVES_DO_SNAPSHOT, LEITORES } from '@/contratos/snapshot';
import {
  lerCancelamentoDoLogin, lerFimDoLogin, lerGravacaoDaCredencial, lerInicioDoLogin, lerPerfilAdicionado, lerRevogacao, lerSessoes, lerTesteDePerfil, lerTesteDoJira,
} from '@/contratos/sistema';
import { lerTime } from '@/contratos/time';
import { criarApp, type App } from '@/estado/app';
import { lerRespostaDeAcao } from '@/radar/acoes';
import { lerPessoasDoEstado } from '@/time/time';
import { criarCliente } from '@/transporte/cliente';
import { CHAVE_DO_TOKEN, criarCofreDoToken, type Armazenamento } from '@/transporte/token';
import { MOTOR_FORA_MS, FLUXO_NO_AR_MS, criarMockDoMotor, type BuscaDeMentira } from './busca';
import { CENARIOS, lerCenario, type Cenario } from './cenario';
import { mundo, type SnapshotCru } from './dados';

const BASE = 'http://127.0.0.1:47170';

function memoria(): Armazenamento & { dados: Map<string, string> } {
  const dados = new Map<string, string>();
  return { dados, getItem: (k) => dados.get(k) ?? null, setItem: (k, v) => { dados.set(k, v); }, removeItem: (k) => { dados.delete(k); } };
}

// Passa o snapshot cru por cada leitor; devolve o lido e o que o registro da borda ouviu.
function lerSnapshot(cru: unknown): { lido: Record<string, unknown>; avisos: string[] } {
  const avisos: string[] = [];
  const bruto = JSON.parse(JSON.stringify(cru)) as Record<string, unknown>;
  const lido: Record<string, unknown> = {};
  for (const chave of CHAVES_DO_SNAPSHOT) {
    expect(Object.hasOwn(bruto, chave), `o snapshot do mock não tem "${chave}"`).toBe(true);
    const valor = (LEITORES[chave] as Leitor<unknown>)(bruto[chave], (a) => avisos.push(a));
    expect(valor, `o leitor de "${chave}" recusou a fixture`).not.toBeUndefined();
    lido[chave] = valor;
  }
  return { lido, avisos };
}

const abertos: BuscaDeMentira[] = [];
const apps: Array<() => void> = [];

function mock(cenario: Cenario, armazenamento: Armazenamento | null = memoria()): BuscaDeMentira {
  const m = criarMockDoMotor(cenario, { armazenamento, latenciaMs: 0, passoMs: 0 });
  abertos.push(m);
  return m;
}

function cliente(m: BuscaDeMentira, token = 'x'.repeat(43)) {
  const guardado = memoria();
  guardado.setItem(CHAVE_DO_TOKEN, token);
  return criarCliente({ base: BASE, cofre: criarCofreDoToken(() => guardado), aoNaoAutenticado: () => {}, buscar: m.buscar });
}

async function ate(condicao: () => boolean, prazoMs = 3000): Promise<void> {
  const fim = Date.now() + prazoMs;
  while (!condicao()) {
    if (Date.now() > fim) throw new Error('a condição não aconteceu no prazo');
    await new Promise((r) => setTimeout(r, 5));
  }
}

afterEach(() => {
  for (const encerrar of apps.splice(0)) encerrar();
  for (const m of abertos.splice(0)) m.parar();
  vi.useRealTimers();
});

describe('fixtures do snapshot', () => {
  it.each(CENARIOS)('cenário %s: toda chave passa pelo leitor de verdade, sem descarte', (cenario) => {
    const cru: SnapshotCru = mundo(cenario, Date.now()).snapshot;
    const { lido, avisos } = lerSnapshot(cru);
    expect(avisos).toEqual([]);
    // nenhum item ficou para trás nas listas e mapas
    expect((lido.queue as unknown[]).length).toBe(cru.queue.length);
    expect((lido.deFora as unknown[]).length).toBe(cru.deFora.length);
    expect((lido.activeSessions as unknown[]).length).toBe(cru.activeSessions.length);
    expect((lido.accounts as Array<{ regrasIlegiveis: number }>)[0]?.regrasIlegiveis).toBe(0);
    expect((lido.decisions as { ilegiveis: number }).ilegiveis).toBe(0);
    expect((lido.usage as { recentSessions: unknown[] }).recentSessions.length).toBe(cru.usage.recentSessions.length);
    expect((lido.config as { claudeProfiles: unknown[] }).claudeProfiles.length).toBe(2);
    expect((lido.doctor as { claudeAuth: unknown[] }).claudeAuth.length).toBe(2);
    for (const r of cru.decisions.resolved) expect(lerRevisao(JSON.parse(JSON.stringify(r)))).toBeDefined();
  });

  it('o cheio tem o que o briefing pede', () => {
    const { snapshot, historico, time } = mundo('cheio', Date.now());
    expect(snapshot.activeSessions).toHaveLength(2);
    expect(new Set(snapshot.deFora.map((d) => d.motivo)).size).toBe(5);
    expect(historico.length).toBe(80);
    expect(time.length).toBeGreaterThanOrEqual(7);
    expect(snapshot.decisions.resolved.slice(0, 6).map((r) => r.action)).toEqual(expect.arrayContaining(['approve', 'request_changes', 'comment']));
  });

  // 24/12/2026: o motor só segura o PR em conflito com a base com a economia de token ligada.
  // Desligada, que é o padrão, o snapshot do mock não pode trazer `esperaConflito` preenchido.
  it.each(CENARIOS)('cenário %s: com a economia de token desligada, nenhum PR espera por conflito', (cenario) => {
    const { snapshot } = mundo(cenario, Date.now());
    expect(snapshot.config.economiaDeToken).toBe(false);
    expect(snapshot.esperaConflito).toEqual({});
  });

  it('o erro traz o motor com erro, a primeira checagem falhada, as buscas pausadas e o limite do plano', () => {
    const { snapshot } = mundo('erro', Date.now());
    expect(snapshot.status).toBe('error');
    expect(snapshot.lastCheckAt).toBeNull();
    expect(snapshot.buscasPausadas).toHaveLength(1);
    expect(Object.keys(snapshot.claudePerfis.limites)).toHaveLength(1);
  });
});

describe('rotas', () => {
  it('GET /api/decisions: página, filtros, csv e recusa, pelos leitores de verdade', async () => {
    const c = cliente(mock('cheio'));
    const pagina = await c.get('/api/decisions?page=1', lerPaginaDoHistorico);
    expect(pagina.ok).toBe(true);
    if (!pagina.ok) return;
    expect(pagina.dados.descartados).toBe(0);
    expect(pagina.dados.items).toHaveLength(30);
    expect(pagina.dados.total).toBe(80);
    expect(pagina.dados.pages).toBe(3);
    expect(pagina.dados.repos.length).toBeGreaterThan(1);

    const filtrada = await c.get('/api/decisions?page=1&veredito=request_changes&repo=biudtech-exemplo%2Fapi-pagamentos', lerPaginaDoHistorico);
    expect(filtrada.ok && filtrada.dados.items.every((r) => r.action === 'request_changes' && r.pr?.repo === 'biudtech-exemplo/api-pagamentos')).toBe(true);

    const busca = await c.get('/api/decisions?page=1&q=frete', lerPaginaDoHistorico);
    expect(busca.ok && busca.dados.items.length > 0 && busca.dados.items.every((r) => /frete/i.test(r.pr?.title ?? ''))).toBe(true);

    const csv = await c.get('/api/decisions?formato=csv', lerCsv, { texto: true });
    expect(csv.ok && csv.dados.split('\n').length).toBeGreaterThan(80);

    const torta = await c.get('/api/decisions?page=0', lerPaginaDoHistorico);
    expect(torta).toMatchObject({ ok: false, falha: 'recusado', status: 400, detalhe: { codigo: 'parametro_invalido', campo: 'page' } });
  });

  it('GET /api/decision devolve o detalhe com todas as chaves', async () => {
    const m = mock('cheio');
    const c = cliente(m);
    const pagina = await c.get('/api/decisions?page=1&veredito=request_changes', lerPaginaDoHistorico);
    const item = pagina.ok ? pagina.dados.items[0] : undefined;
    expect(item).toBeDefined();
    const r = await c.get(`/api/decision?key=${encodeURIComponent(item!.key)}&id=${item!.id}`, lerDetalheDaRevisao);
    expect(r.ok && r.dados.encontrada).toBe(true);
    if (!r.ok || !r.dados.encontrada) return;
    const { revisao } = r.dados;
    for (const chave of ['checks', 'execucao', 'criteriosDoCard', 'achados', 'rodadasDoPr', 'tamanhoDoPr', 'stages', 'verificationCheckpoint'] as const) {
      expect(revisao[chave], chave).toBeDefined();
    }
    expect(revisao.achados?.[0]?.trecho?.length).toBe(4);
    const nada = await c.get('/api/decision?key=ninguem%2Fnada%231', lerDetalheDaRevisao);
    expect(nada).toEqual({ ok: true, dados: { encontrada: false } });
  });

  it('GET /api/team e GET /api/state', async () => {
    const c = cliente(mock('cheio'));
    const time = await c.get('/api/team', lerTime);
    expect(time.ok && time.dados.descartados).toBe(0);
    expect(time.ok && time.dados.autores.length).toBe(7);
    expect(time.ok && time.dados.autores.some((a) => a.numeros)).toBe(true);
    const estado = await c.get('/api/state', lerPessoasDoEstado);
    expect(estado.ok && Object.keys(estado.dados).length).toBe(8);
  });

  it('GET /api/usage: período, filtros, página e csv', async () => {
    const c = cliente(mock('cheio'));
    const r = await c.get('/api/usage', lerRespostaDoConsumo);
    expect(r.ok && r.dados.ok).toBe(true);
    if (!r.ok || !r.dados.ok) return;
    const rel = r.dados.relatorio;
    expect(rel.descartados).toBe(0);
    expect(rel.history.descartados).toBe(0);
    expect(rel.series.length).toBeGreaterThan(10);
    expect(rel.history.rows.length).toBe(8);
    expect(rel.ocorrencias?.length).toBeGreaterThan(0);
    expect(rel.options.profile).toEqual(['assinatura-principal', 'chave-reserva']);

    const filtrado = await c.get('/api/usage?kind=review&model=Opus+4.5&page=1', lerRespostaDoConsumo);
    expect(filtrado.ok && filtrado.dados.ok && filtrado.dados.relatorio.history.rows.every((o) => o.model === 'Opus 4.5')).toBe(true);

    const futuro = await c.get('/api/usage?start=2999-01-01&end=2999-01-02', lerRespostaDoConsumo);
    expect(futuro.ok && !futuro.dados.ok).toBe(true);

    const csv = await c.get('/api/usage?formato=csv', lerCsvDoConsumo, { texto: true, cabecalhos: CABECALHOS_DO_CSV });
    expect(csv.ok && csv.dados.ok && csv.dados.nome).toMatch(/^farol-consumo-\d{4}-\d{2}-\d{2}\.csv$/);
  });

  it('POSTs respondem no formato que o leitor espera e mudam o estado', async () => {
    const m = mock('cheio');
    const c = cliente(m);
    const ok = async (rota: string, corpo: Record<string, unknown>) => {
      const r = await c.post(rota, corpo, lerRespostaDeAcao);
      expect(r.ok && r.dados.ok, rota).toBe(true);
      return r;
    };
    const fila = m.motor.snapshot().queue;
    await ok('/api/check', {});
    expect(m.motor.snapshot().status).toBe('checking');
    await ok('/api/ignore', { key: fila[3]!.key });
    expect(m.motor.snapshot().deFora.some((d) => d.key === fila[3]!.key && d.motivo === 'ignorado')).toBe(true);
    await ok('/api/restore', { key: fila[3]!.key });
    await ok('/api/review', { urls: [fila[4]!.url] });
    expect(m.motor.snapshot().activeSessions.some((s) => s.pr?.key === fila[4]!.key)).toBe(true);
    await ok('/api/cancel', { id: m.motor.snapshot().activeSessions.at(-1)!.id });
    await ok('/api/pushback', { key: fila[0]!.key, author: 'ana-ficticia', outcome: 'we_right', note: 'ok' });
    const settings = await ok('/api/settings', { parallelReviews: 3, intervalSeconds: 10 });
    expect(settings.ok && settings.dados.ok && settings.dados.sistema).toMatchObject({ parallelReviews: 3, intervalSeconds: 180 });
    const pessoas = await ok('/api/settings', { people: { 'nova-pessoa': {} } });
    expect(pessoas.ok && pessoas.dados.ok && pessoas.dados.pessoas).toEqual({ 'nova-pessoa': {} });
    await ok('/api/accounts/edit', { tipo: 'editar', user: 'farol-revisor-exemplo', campos: { autoReview: false } });
    await ok('/api/accounts/edit', { tipo: 'regra-review', user: 'farol-revisor-exemplo', organization: 'loja-exemplo', mode: 'auto' });
    const removido = await ok('/api/team/remove', { login: 'ana-ficticia' });
    expect(removido.ok && removido.dados.ok && removido.dados.removed).toBe(true);

    const sessoes = await c.post('/api/auth/sessions', {}, lerSessoes);
    expect(sessoes.ok && sessoes.dados.descartadas).toBe(0);
    expect(sessoes.ok && sessoes.dados.sessoes.filter((s) => s.atual)).toHaveLength(1);
    const outra = sessoes.ok ? sessoes.dados.sessoes.find((s) => !s.atual) : undefined;
    expect(await c.post('/api/auth/revoke', { id: outra!.id }, lerRevogacao)).toEqual({ ok: true, dados: { ok: true, eraAtual: false } });
    expect(await c.post('/api/auth/revoke', { id: '0000000000000000' }, lerRevogacao)).toEqual({ ok: true, dados: { ok: false, code: 'sessao_inexistente' } });

    const teste = await c.post('/api/claude/profile-test', { profileId: 'assinatura-principal' }, lerTesteDePerfil);
    expect(teste.ok && teste.dados.ok && Object.keys(teste.dados.campos)).toEqual(['tipoAuth', 'chave', 'login', 'email', 'plano']);
    expect((await c.post('/api/jira/test', { siteId: 'jira-exemplo' }, lerTesteDoJira))).toEqual({ ok: true, dados: { ok: true, quem: 'Revisor Exemplo' } });
    expect((await c.post('/api/jira/credential', { siteId: 'jira-exemplo', email: 'a@b.c', token: 't' }, lerGravacaoDaCredencial)).ok).toBe(true);
    const inicio = await c.post('/api/claude/login-web/start', { profileId: 'assinatura-principal' }, lerInicioDoLogin);
    expect(inicio.ok && inicio.dados.ok).toBe(true);
    expect((await c.post('/api/claude/login-web/code', { loginId: 'x', code: 'abcdef' }, lerFimDoLogin))).toEqual({ ok: true, dados: { ok: true } });
    expect((await c.post('/api/claude/login-web/cancel', {}, lerCancelamentoDoLogin))).toEqual({ ok: true, dados: { ok: true } });
  });

  // 28/12/2026: Adicionar perfil acrescenta por último, sem login, e não mexe no padrão.
  it('POST /api/claude/profile-add acrescenta o perfil de assinatura por último e recusa nome vazio e repetido', async () => {
    const m = mock('cheio');
    const c = cliente(m);
    const antes = m.motor.snapshot().config.claudeProfiles.map((p) => p.id);
    const padrao = m.motor.snapshot().config.claudeProfileId;
    expect(m.motor.snapshot().claudePerfis.emUso).toBe('assinatura-principal');
    expect(mundo('erro', Date.now()).snapshot.claudePerfis.emUso).toBe('chave-reserva');

    const criado = await c.post('/api/claude/profile-add', { label: '  Conta nova ' }, lerPerfilAdicionado);
    const id = criado.ok && criado.dados.ok ? criado.dados.id ?? '' : '';
    expect(id).toMatch(/^perfil-/);
    const depois = m.motor.snapshot();
    expect(depois.config.claudeProfiles.map((p) => p.id)).toEqual([...antes, id]);
    expect(depois.config.claudeProfiles.at(-1)).toEqual({ id, label: 'Conta nova', kind: 'dir' });
    expect(depois.config.claudeProfileId).toBe(padrao);
    expect(depois.doctor?.claudeAuth.at(-1)).toEqual({ id, label: 'Conta nova', ready: false, assinaturaMode: true });

    expect(await c.post('/api/claude/profile-add', { label: 'conta NOVA' }, lerPerfilAdicionado)).toMatchObject({ ok: true, dados: { ok: false, code: 'nome_repetido' } });
    expect(await c.post('/api/claude/profile-add', {}, lerPerfilAdicionado)).toMatchObject({ ok: true, dados: { ok: false, code: 'nome_vazio' } });
    expect(m.motor.snapshot().config.claudeProfiles).toHaveLength(antes.length + 1);
  });

  // 24/12/2026: POST /api/settings com a economia de token muda `esperaConflito` em seguida,
  // como o motor: ligada, o PR em conflito da fila passa a esperar; desligada, nenhum espera.
  it('POST /api/settings com economiaDeToken liga e desliga a espera do conflito', async () => {
    const m = mock('cheio');
    const c = cliente(m);
    const { emConflito } = mundo('cheio', Date.now());
    expect(emConflito).not.toBeNull();
    expect(m.motor.snapshot().esperaConflito).toEqual({});

    const ligada = await c.post('/api/settings', { economiaDeToken: true }, lerRespostaDeAcao);
    expect(ligada.ok && ligada.dados.ok).toBe(true);
    expect(m.motor.snapshot().config.economiaDeToken).toBe(true);
    expect(Object.keys(m.motor.snapshot().esperaConflito)).toEqual([emConflito]);
    expect(m.motor.snapshot().queue.some((q) => q.key === emConflito)).toBe(true);
    const avisos: string[] = [];
    expect(Object.keys(LEITORES.esperaConflito(structuredClone(m.motor.snapshot().esperaConflito), (a) => avisos.push(a)) as object)).toEqual([emConflito]);
    expect(avisos).toEqual([]);

    // outra preferência não mexe na espera
    await c.post('/api/settings', { intervalSeconds: 600 }, lerRespostaDeAcao);
    expect(Object.keys(m.motor.snapshot().esperaConflito)).toEqual([emConflito]);

    const desligada = await c.post('/api/settings', { economiaDeToken: false }, lerRespostaDeAcao);
    expect(desligada.ok && desligada.dados.ok).toBe(true);
    expect(m.motor.snapshot().esperaConflito).toEqual({});
  });

  it('cenário vazio: ligar a economia de token não inventa PR em conflito', async () => {
    const m = mock('vazio');
    const c = cliente(m);
    await c.post('/api/settings', { economiaDeToken: true }, lerRespostaDeAcao);
    expect(m.motor.snapshot().config.economiaDeToken).toBe(true);
    expect(m.motor.snapshot().esperaConflito).toEqual({});
  });

  it('a autenticação: status, pareamento e o 401 fora do pareamento', async () => {
    const m = mock('pareamento');
    const sem = criarCliente({ base: BASE, cofre: criarCofreDoToken(() => memoria()), aoNaoAutenticado: () => {}, buscar: m.buscar });
    expect(await sem.get('/api/auth/status', lerStatusDaAutenticacao)).toEqual({ ok: true, dados: { exigida: true, autenticado: false } });
    expect(await sem.post('/api/auth/pair', { codigo: 'ABC', rotulo: 'x' }, lerPareamento)).toEqual({ ok: true, dados: { ok: false, code: 'codigo_invalido' } });
    const par = await sem.post('/api/auth/pair', { codigo: 'ABCDEFGH23', rotulo: 'x' }, lerPareamento);
    expect(par.ok && par.dados.ok).toBe(true);
    expect((await cliente(m).get('/api/team', lerTime))).toMatchObject({ ok: false, falha: 'nao_autenticado' });
  });
});

describe('a sessão do front sobre o mock', () => {
  function subir(cenario: Cenario): { app: App; m: BuscaDeMentira; avisos: string[] } {
    const guardado = memoria();
    const m = mock(cenario, guardado);
    const avisos: string[] = [];
    const app = criarApp({ base: BASE, cofre: criarCofreDoToken(() => guardado), registrar: (a) => avisos.push(a), buscar: m.buscar });
    apps.push(app.iniciar());
    return { app, m, avisos };
  }

  it('entra sem código, recebe o estado e acompanha a revisão até virar postada', async () => {
    const { app, m, avisos } = subir('cheio');
    await ate(() => app.store.ler().estadoEmDia);
    const inicial = app.store.ler();
    expect(inicial.sessao).toBe('pareado');
    expect(inicial.viaPortao).toBe(false);
    expect(inicial.snapshot?.activeSessions).toHaveLength(2);
    const resolvidas = inicial.snapshot?.decisions?.resolved.length ?? 0;
    const primeira = inicial.snapshot?.decisions?.resolved[0];

    const percentuais = new Set<number>();
    for (let i = 0; i < 20; i += 1) {
      m.motor.avancar();
      await new Promise((r) => setTimeout(r, 5));
      for (const s of app.store.ler().snapshot?.activeSessions ?? []) percentuais.add(s.progresso?.percentual ?? -1);
    }
    const depois = app.store.ler();
    expect(depois.snapshot?.decisions?.resolved.length).toBe(resolvidas);
    expect(depois.snapshot?.decisions?.resolved[0]).not.toEqual(primeira);
    expect(percentuais.has(100)).toBe(true);
    expect(depois.recados.length).toBeGreaterThan(0);
    expect(Object.keys(depois.snapshot?.activity ?? {}).length).toBeGreaterThan(0);
    // nada chegou torto: nem chave do snapshot, nem patch, nem linha do feed, nem aviso
    expect(avisos).toEqual([]);
  });

  it('pareamento: mostra a tela do código e aceita o código', async () => {
    const { app } = subir('pareamento');
    await ate(() => app.store.ler().sessao === 'pareamento');
    expect(await app.parear('ABCDEFGH23', 'teste')).toBe('pareado');
    await ate(() => app.store.ler().estadoEmDia);
  });

  it('sair revoga a sessão atual e volta ao pareamento', async () => {
    const { app } = subir('vazio');
    await ate(() => app.store.ler().estadoEmDia);
    expect(await app.sair()).toBe('revogada');
    expect(app.store.ler().sessao).toBe('pareamento');
  });

  it('sem-motor: o fluxo cai, a reconexão falha e depois volta', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { app, avisos } = subir('sem-motor');
    await vi.waitFor(() => expect(app.store.ler().estadoEmDia).toBe(true));
    const vistas = new Set<string>();
    const parar = app.store.assinar(() => { vistas.add(app.store.ler().conexao); });
    await vi.advanceTimersByTimeAsync(FLUXO_NO_AR_MS + MOTOR_FORA_MS + 30_000);
    parar();
    expect(vistas).toContain('reconectando');
    expect(vistas).toContain('sem-motor');
    expect(vistas).toContain('conectado');
    expect(avisos).toEqual([]);
  });

  it('o cenário vem da URL e fica guardado na aba', () => {
    const guardado = memoria();
    const janela = (search: string) => ({ location: { search }, sessionStorage: guardado as unknown as Storage });
    expect(lerCenario(janela('?cenario=erro'))).toBe('erro');
    expect(lerCenario(janela(''))).toBe('erro');
    expect(lerCenario(janela('?cenario=inventado'))).toBe('erro');
    expect(lerCenario(undefined)).toBe('cheio');
  });
});
