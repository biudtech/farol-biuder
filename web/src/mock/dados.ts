// As fixtures do motor de mentira: tudo na forma CRUA que o motor emite (os leitores de
// src/contratos/ conferem cada uma em mock.test.ts). Repositórios, pessoas, cards e contas são
// FICTÍCIOS: nada aqui é dado real.
//
// Tudo é montado a partir de `agora`, com um sorteio de semente fixa: o mesmo `agora` dá sempre
// as mesmas fixtures.
import type { PrDeFora, Retentativa } from '@/contratos/de-fora';
import type { Autor, EntradaDeMemoria, NumerosDoAutor, PessoasCruas } from '@/contratos/time';
import type {
  BuscaPausada, ContaDoMotor, DetalheDaEspera, Estacionado, ItemDaFila, LinhaDoFeed, PrEmEspera, ProgressoDaRevisao, SessaoAtiva,
} from '@/contratos/radar';
import type {
  AchadoDaRevisao, ChecksDoHead, Contestacao, CriterioDoCard, Etapas, ExecucaoDaRevisao, Revisao, Rodadas, RodadasDoPr, TamanhoDoPr,
} from '@/contratos/historico';
import type { LimiteDoPerfil, Modelos, PerfilDoClaude, SessaoPareada, SiteDoJira, UsoDoPlano } from '@/contratos/sistema';
import type { Cenario } from './cenario';

export const MINUTO_MS = 60_000;
export const HORA_MS = 60 * MINUTO_MS;
export const DIA_MS = 24 * HORA_MS;

// ---------- o elenco (fictício) ----------

export const CONTA = 'farol-revisor-exemplo';
export const ORGS = ['biudtech-exemplo', 'loja-exemplo'] as const;
export const REPOS = [
  'biudtech-exemplo/portal-web',
  'biudtech-exemplo/api-pagamentos',
  'biudtech-exemplo/app-mobile',
  'biudtech-exemplo/servico-notificacoes',
  'loja-exemplo/vitrine',
] as const;

// O projeto do Jira de cada repositório (os cards também são fictícios).
const PROJETO: Record<string, string> = {
  'biudtech-exemplo/portal-web': 'PORT',
  'biudtech-exemplo/api-pagamentos': 'PAG',
  'biudtech-exemplo/app-mobile': 'APP',
  'biudtech-exemplo/servico-notificacoes': 'NOT',
  'loja-exemplo/vitrine': 'VIT',
};

export interface PessoaFicticia {
  login: string;
  nome: string;
  papel: string;
  dominios: Record<string, string>;
}

export const PESSOAS: readonly PessoaFicticia[] = [
  { login: 'ana-ficticia', nome: 'Ana Fictícia', papel: 'senior', dominios: { backend: 'avancado', dados: 'intermediario' } },
  { login: 'bruno-teste', nome: 'Bruno Teste', papel: 'pleno', dominios: { frontend: 'avancado' } },
  { login: 'carla-exemplo', nome: 'Carla Exemplo', papel: 'techlead', dominios: { backend: 'autoridade', infra: 'avancado' } },
  { login: 'diego-mock', nome: 'Diego Mock', papel: 'junior', dominios: { frontend: 'basico' } },
  { login: 'elisa-exemplo', nome: 'Elisa Exemplo', papel: 'pleno', dominios: { dados: 'avancado', backend: 'intermediario' } },
  { login: 'fabio-ficticio', nome: 'Fábio Fictício', papel: 'estagio', dominios: { frontend: 'basico' } },
  { login: 'gabi-teste', nome: 'Gabi Teste', papel: 'especialista', dominios: { infra: 'autoridade' } },
  { login: 'henrique-mock', nome: 'Henrique Mock', papel: 'senior', dominios: { frontend: 'avancado', backend: 'avancado' } },
];

const TITULOS = [
  // no formato dos PRs reais da BIUD (commit convencional); repositórios e autores seguem fictícios,
  // porque o repositório é público
  'chore(release): v1.1.7 na production',
  'docs(integrations): fecha as pendências do dono das zonas Social e Integrações',
  'docs(integrations): dicionário com origem e decisão e eventos da zona no catálogo',
  'docs(integrations): desenha a carga das credenciais do legado e responde às lacunas 10 e 11 da Social',
  'fix(checkout): corrige o cálculo do frete',
  'feat(relatorios): filtro por período no relatório de vendas',
  'refactor(notificacoes): troca o envio de e-mail por fila assíncrona',
  'fix(cadastro): ajusta o layout no celular',
  'feat(clientes): valida o CNPJ antes de salvar',
  'feat(api): endpoint de estorno parcial',
  'chore(deps): atualiza dependências de segurança',
  'feat(painel): mostra o saldo pendente do lojista',
  'perf(pedidos): remove a consulta duplicada na listagem',
  'test(auth): fluxo de recuperação de senha',
  'fix(lembretes): fuso horário nos lembretes por WhatsApp',
  'feat(vitrine): paginação na lista de produtos',
  'feat(carrinho): guarda o carrinho de quem não fez login',
  'fix(pagamento): mensagem de erro do pagamento recusado',
  'refactor(notificacoes): separa o serviço em dois workers',
  'chore(release): v1.1.8 na staging',
];

const ARQUIVOS = [
  'src/checkout/frete.ts', 'src/checkout/frete.test.ts', 'src/pedidos/listagem.ts', 'src/pedidos/repositorio.ts',
  'src/componentes/Botao.tsx', 'src/componentes/Botao.module.css', 'src/api/estorno.ts', 'src/api/estorno.test.ts',
  'src/notificacoes/fila.ts', 'src/notificacoes/worker.ts', 'src/clientes/validar-cnpj.ts', 'src/relatorios/vendas.ts',
  'src/vitrine/produtos.tsx', 'src/carrinho/sessao.ts', 'docs/decisoes/0012-fila.md', 'package.json',
];

// ---------- apoio ----------

// mulberry32: o mesmo número de partida dá sempre a mesma sequência
export function sorteio(semente: number): () => number {
  let a = semente >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DIA_DE_BRASILIA = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' });

// o dia AAAA-MM-DD no fuso do motor (FUSO_DO_DIA, America/Sao_Paulo)
export function diaDoMotor(quando: number): string {
  return DIA_DE_BRASILIA.format(quando);
}

// meia-noite de hoje no fuso de quem roda (o navegador): "postadas hoje" corta por ele
export function inicioDoDia(agora: number): number {
  const d = new Date(agora);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export interface PrFicticio {
  key: string;
  url: string;
  title: string;
  author: string;
  repo: string;
  number: number;
}

export function prFicticio(i: number): PrFicticio {
  const repo = REPOS[i % REPOS.length] as string;
  const number = 120 + ((i * 37) % 480);
  return {
    key: `${repo}#${number}`,
    url: `https://github.com/${repo}/pull/${number}`,
    title: TITULOS[i % TITULOS.length] as string,
    author: (PESSOAS[(i * 3) % PESSOAS.length] as PessoaFicticia).login,
    repo,
    number,
  };
}

export function cardDo(pr: Pick<PrFicticio, 'repo' | 'number'>): string {
  return `${PROJETO[pr.repo] ?? 'GER'}-${pr.number + 40}`;
}

export function itemDaFila(pr: PrFicticio, atualizadoEm: number): ItemDaFila {
  return { key: pr.key, url: pr.url, title: pr.title, author: pr.author, repo: pr.repo, number: pr.number, updatedAt: new Date(atualizadoEm).toISOString(), isDraft: false };
}

// ---------- o progresso da revisão (calcularProgresso, lib/engine/progresso-revisao.js) ----------

export const ETAPAS = [
  { id: 'fontes', rotulo: 'fontes', ate: 10 },
  { id: 'card', rotulo: 'card', ate: 20 },
  { id: 'codigo', rotulo: 'código', ate: 65 },
  { id: 'conferencia', rotulo: 'conferência dos achados', ate: 90 },
  { id: 'postagem', rotulo: 'postagem', ate: 100 },
] as const;
const NOMES_DAS_ETAPAS = ETAPAS.map((e) => e.rotulo);

// `etapa` de 0 a 4, ou 5 com a revisão concluída
export function progresso(etapa: number, lidos: number, arquivos: string[], restanteMs: number): ProgressoDaRevisao {
  const fim = etapa >= ETAPAS.length;
  const i = fim ? ETAPAS.length - 1 : etapa;
  const atual = ETAPAS[i] as (typeof ETAPAS)[number];
  const inicio = i ? (ETAPAS[i - 1] as (typeof ETAPAS)[number]).ate : 0;
  const total = arquivos.length;
  const noCodigo = atual.id === 'codigo' && total > 0;
  const lidosAgora = Math.min(lidos, total);
  const p: ProgressoDaRevisao = {
    percentual: fim ? 100 : noCodigo ? inicio + Math.floor(((atual.ate - inicio) * lidosAgora) / total) : inicio,
    etapa: i + 1,
    totalEtapas: ETAPAS.length,
    rotuloDaEtapa: atual.rotulo,
    etapas: [...NOMES_DAS_ETAPAS],
  };
  if (noCodigo) {
    p.arquivosLidos = lidosAgora;
    p.arquivosTotais = total;
    if (lidosAgora > 0) p.arquivoAtual = arquivos[lidosAgora - 1] as string;
  }
  if (!fim && restanteMs > 0) p.restanteEstimadoMs = Math.ceil(restanteMs / MINUTO_MS) * MINUTO_MS;
  return p;
}

export function arquivosDoPr(i: number, quantos: number): string[] {
  return Array.from({ length: quantos }, (_, n) => ARQUIVOS[(i + n * 5) % ARQUIVOS.length] as string)
    .filter((a, n, lista) => lista.indexOf(a) === n);
}

// A sessão em curso, como sessao-projecao.js a projeta.
export function sessaoAtiva(pr: PrFicticio, id: string, inicio: number, etapa: number, lidos: number, arquivos: string[], agora: number): SessaoAtiva {
  const tipicoMs = 9 * MINUTO_MS;
  return {
    id,
    label: `Revisão de ${pr.repo}#${pr.number}`,
    startedAt: inicio,
    keys: [pr.key],
    cancellable: etapa < 4,
    pr: { key: pr.key, url: pr.url, title: pr.title, author: pr.author, account: CONTA },
    progresso: progresso(etapa, lidos, arquivos, tipicoMs + 2 * MINUTO_MS - (agora - inicio)),
    pedido: { por: pr.author, em: new Date(inicio - 4 * MINUTO_MS).toISOString() },
    estimativa: { tipicoMs, ateOFimMs: tipicoMs + 2 * MINUTO_MS },
    arquivosPr: arquivos.length,
    ultimoSinalEm: agora,
    ...(etapa >= 1 ? { card: cardDo(pr) } : {}),
    perfilId: 'assinatura-principal',
  };
}

// A linha do feed que cada passo da simulação escreve.
export function linhaDoFeed(etapa: number, pr: PrFicticio, arquivo: string | undefined, t: number): LinhaDoFeed {
  const s = (ETAPAS[Math.min(etapa, ETAPAS.length - 1)] as (typeof ETAPAS)[number]).id;
  switch (s) {
    case 'fontes': return { t, k: 'info', text: `Baixando o diff de ${pr.repo}#${pr.number} e preparando as fontes`, s };
    case 'card': return { t, k: 'tool', text: `Lendo o card ${cardDo(pr)} no Jira`, s };
    case 'codigo': return { t, k: 'tool', text: arquivo ? `Lendo ${arquivo}` : 'Abrindo a sessão de revisão', s };
    case 'conferencia': return { t, k: 'text', text: 'Conferindo os achados contra o código do PR', s };
    default: return { t, k: 'info', text: etapa >= ETAPAS.length ? 'Revisão publicada no GitHub' : 'Passando pelos gates de postagem', s };
  }
}

// ---------- o histórico (decisionForUi e detalhe-da-decisao.js) ----------

// O item como o motor guarda: `rounds` leva o `schema` que o leitor confere.
export type RevisaoCrua = Omit<Revisao, 'rounds'> & { rounds?: Rodadas & { schema: 1 } };

const DESFECHOS = [
  { action: 'approve', status: 'auto_approved', verdict: 'approve' },
  { action: 'request_changes', status: 'auto_rejected', verdict: 'request_changes' },
  { action: 'comment', status: 'commented_inconclusive', verdict: 'approve' },
  { action: 'approve', status: 'auto_approved', verdict: 'approve' },
  { action: 'approve', status: 'auto_approved', verdict: 'approve' },
  { action: 'request_changes', status: 'auto_rejected', verdict: 'request_changes' },
  { action: 'skip', status: 'superseded', verdict: 'approve' },
  { action: 'approve', status: 'auto_approved', verdict: 'approve' },
  { action: 'skip', status: 'already_merged', verdict: 'request_changes' },
  { action: 'comment', status: 'commented_own_pr', verdict: 'approve' },
  { action: 'approve', status: 'auto_approved', verdict: 'approve' },
  { action: 'skip', status: 'approval_not_needed', verdict: 'approve' },
] as const;

function textoDoReview(pr: PrFicticio, action: string): string {
  if (action === 'request_changes') {
    return `## Resumo\n\nO PR **${pr.title.toLowerCase()}** resolve o que o card pede, mas há um ponto que precisa mudar antes do merge.\n\n### O que precisa mudar\n\n- Em \`${ARQUIVOS[pr.number % ARQUIVOS.length]}\`, o valor é arredondado antes da soma: em pedidos com vários itens o total fica alguns centavos diferente do esperado.\n\n### Sugestões\n\n- Um teste com três itens de preço quebrado ajudaria a travar o comportamento.`;
  }
  if (action === 'comment') {
    return `## Resumo\n\nRevisei as mudanças de **${pr.title.toLowerCase()}**, mas não deu para concluir com segurança se o comportamento novo atende o card.\n\n- O que foi lido: o diff inteiro e o card.\n- O que ficou em aberto: a regra de negócio do caso de borda descrito no card.`;
  }
  return `## Resumo\n\nO PR **${pr.title.toLowerCase()}** faz o que o card pede, com testes cobrindo o caminho principal.\n\n### Pontos observados\n\n- A mudança é pequena e localizada.\n- Os testes novos passam pelo caso de borda descrito no card.`;
}

function etapasDaRevisao(sorte: () => number): Etapas {
  const stages = [
    { id: 'fontes', label: 'Fontes', ms: Math.round(20_000 + sorte() * 40_000) },
    { id: 'card', label: 'Card', ms: Math.round(5_000 + sorte() * 15_000) },
    { id: 'codigo', label: 'Código', ms: Math.round(180_000 + sorte() * 300_000) },
    { id: 'conferencia', label: 'Conferência', ms: Math.round(40_000 + sorte() * 90_000) },
    { id: 'postagem', label: 'Postagem', ms: Math.round(3_000 + sorte() * 6_000) },
  ];
  return { totalMs: stages.reduce((s, e) => s + e.ms, 0), stages };
}

// As revisões resolvidas, a mais nova primeiro. As `hoje` primeiras caem no dia de hoje.
export function historico(agora: number, quantas: number, hoje: number): RevisaoCrua[] {
  const sorte = sorteio(4242);
  const meiaNoite = inicioDoDia(agora);
  const passoDeHoje = Math.max(MINUTO_MS, Math.floor((agora - meiaNoite) / (hoje + 2)));
  const lista: RevisaoCrua[] = [];
  for (let n = 0; n < quantas; n += 1) {
    const pr = prFicticio(n + 10);
    const desfecho = DESFECHOS[n % DESFECHOS.length] as (typeof DESFECHOS)[number];
    const resolvedAt = n < hoje ? agora - (n + 1) * passoDeHoje : meiaNoite - (n - hoje + 1) * Math.round(9 * HORA_MS + sorte() * 6 * HORA_MS);
    const stages = etapasDaRevisao(sorte);
    const conflitos = desfecho.action === 'request_changes' ? 1 : 0;
    const item: RevisaoCrua = {
      id: `dec-${String(1000 - n).padStart(4, '0')}`,
      key: pr.key,
      createdAt: resolvedAt - stages.totalMs,
      resolvedAt,
      status: desfecho.status,
      action: desfecho.action,
      verdict: desfecho.verdict,
      card: cardDo(pr),
      pr: { repo: pr.repo, number: pr.number, url: pr.url, title: pr.title, author: pr.author },
      stages,
      verificationCheckpoint: { total: 4 + (n % 3), confirmedCount: 4 + (n % 3) - conflitos, conflictCount: conflitos },
      reportMarkdown: textoDoReview(pr, desfecho.action),
      reasons: desfecho.action === 'request_changes' ? [{ text: 'O total do pedido muda com o arredondamento por item.', kind: 'content' }] : [],
      attention: desfecho.status === 'commented_inconclusive' ? [{ text: 'A revisão não chegou a uma conclusão segura sobre a regra do card.', kind: 'gate' }] : [],
    };
    if (n % 4 === 1) item.rounds = { schema: 1, id: `r-${n}`, ordinal: 2, mode: 'observe', parentCount: 2, lateCount: 0, droppedCount: 0, resolvedOnUnchangedCount: 1, unresolvedCount: 0 };
    if (n % 5 === 2) item.technical = { state: 'ok', message: 'Avaliação técnica sem lacunas: tipos e testes passaram no commit revisado.' };
    lista.push(item);
  }
  return lista;
}

// O que só GET /api/decision traz: os checks, a execução, os critérios, os achados, as rodadas
// e o tamanho. Montado pelo item, sempre igual para o mesmo item.
export function detalheDaRevisao(item: RevisaoCrua, mesmoPr: readonly RevisaoCrua[]): RevisaoCrua & {
  checks: ChecksDoHead; execucao: ExecucaoDaRevisao; criteriosDoCard: CriterioDoCard[]; achados?: AchadoDaRevisao[]; rodadasDoPr: RodadasDoPr; tamanhoDoPr: TamanhoDoPr;
} {
  const n = Number(item.id.replace(/\D/g, '')) || 1;
  const arquivo = ARQUIVOS[n % ARQUIVOS.length] as string;
  const custo = Math.round((0.6 + (n % 7) * 0.35) * 100) / 100;
  const duracaoMs = item.stages?.totalMs ?? 8 * MINUTO_MS;
  const fim = item.resolvedAt ?? item.createdAt ?? 0;
  const achados: AchadoDaRevisao[] | undefined = item.action === 'request_changes'
    ? [
      {
        severidade: 'blocking', titulo: 'Arredondamento antes da soma muda o total', resumo: 'O valor de cada item é arredondado antes de somar; o total diverge em centavos.', arquivo, linha: 42,
        trecho: [
          { linha: 40, tipo: 'contexto', texto: 'export function totalDoPedido(itens: Item[]): number {' },
          { linha: 41, tipo: 'contexto', texto: '  return itens' },
          { linha: 42, tipo: 'adicionada', texto: '    .map((i) => Math.round(i.preco * i.quantidade))' },
          { linha: 43, tipo: 'adicionada', texto: '    .reduce((a, b) => a + b, 0);' },
        ],
      },
      { severidade: 'suggestion', titulo: 'Falta teste com preço quebrado', arquivo: arquivo.replace(/\.tsx?$/, '.test.ts') },
    ]
    : item.action === 'approve'
      ? [{ severidade: 'nitpick', titulo: 'Nome de variável pouco descritivo', resumo: 'O nome `x` poderia dizer o que guarda.', arquivo, linha: 18 }]
      : undefined;
  const ordenadas = [...mesmoPr].sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
  return {
    ...item,
    checks: { conferidoNoHead: true, semExigencia: false, naoVerdes: n % 6 === 0 ? [{ nome: 'ci / testes', estado: 'vermelho' }] : [], herdados: [] },
    execucao: {
      tentativas: n % 9 === 0 ? 2 : 1,
      modelos: [n % 5 === 0 ? 'Opus 4.5' : 'Sonnet 4.5'],
      duracaoMs,
      custoUsd: custo,
      custoEstimado: false,
      perfis: ['Assinatura principal'],
      sessoes: [{ id: `sess-${n}`, em: fim - 30_000, modelo: n % 5 === 0 ? 'Opus 4.5' : 'Sonnet 4.5', perfil: 'Assinatura principal', status: 'ok', gatilho: 'primeira', retomada: 'nova', duracaoMs, custoUsd: custo }],
    },
    criteriosDoCard: [
      { texto: 'O total do pedido considera o desconto por item', atende: item.action !== 'request_changes' },
      { texto: 'A tela mostra a mensagem de erro em português', atende: true },
      { texto: 'O relatório exporta a coluna de data no fuso de Brasília', atende: null },
    ],
    ...(achados ? { achados } : {}),
    rodadasDoPr: {
      itens: ordenadas.map((r, i) => ({ id: r.id, rodada: i + 1, em: r.resolvedAt ?? r.createdAt, head: (0xabc1234 + i * 4099).toString(16).slice(0, 7), parecer: r.verdict, publicado: r.action && r.action !== 'skip' ? r.action : null })),
    },
    tamanhoDoPr: { arquivos: 3 + (n % 12), adicoes: 40 + (n % 9) * 23, remocoes: 5 + (n % 4) * 11 },
  };
}

// ---------- o snapshot ----------

// A conta como contasParaTela (lib/engine/contas-config.js) a manda: com as regras cruas.
export interface ContaCrua {
  user: string;
  owners: string[];
  tokenOk: boolean;
  limiteGhAte: number;
  limitePlanoAte: number;
  autoReview: boolean;
  onClean: string;
  onCaveats: string;
  onReject: string;
  reviewRules: Record<string, { mode?: 'auto' | 'manual'; authors: Record<string, 'auto' | 'manual'> }>;
  padroesRevisao: string;
}

// O perfil do Claude como configParaFora o manda (sem a chave, só a presença).
export type PerfilCru = PerfilDoClaude;

export interface ConfigCrua {
  parallelReviews: number;
  reviewModel: string;
  reviewEffort: string;
  reviewFast: boolean;
  intervalSeconds: number;
  reReviewResume: boolean;
  autoPushback: boolean;
  economiaDeToken: boolean;
  globalParallelReviews: number;
  // a chave entre aspas: src/sistema/acoes.test.ts reprova fonte que monte corpo de perfis, e isto
  // é fixture, não corpo para o motor
  'claudeProfiles': PerfilCru[];
  claudeProfileId: string;
  people: Record<string, { papel?: string; dominios?: Record<string, string> }>;
}

// Uma tentativa do diário de consumo (normalizeActivity, lib/usage/activity.js).
export interface TentativaCrua {
  key: string;
  at: number;
  day: string;
  kind: string;
  status: string;
  ref: string;
  pr: string;
  model: string;
  profile: string;
  billing: 'dir' | 'apikey';
  gatilho?: string;
  author?: string;
  duration: number;
  durationKnown: boolean;
  inputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
  costUsd: number | null;
  costSource: string;
  // da decisão da rodada (consumo-das-sessoes.js)
  decisaoId?: string;
  card?: string;
}

export interface SnapshotCru {
  app: { name: string; version: string; platform: string };
  modelos: Modelos;
  claudePerfis: { problemas: Array<{ profileId: string; code: string }>; uso: Record<string, UsoDoPlano>; limites: Record<string, LimiteDoPerfil>; emUso: string };
  agora: number;
  status: 'starting' | 'checking' | 'idle' | 'error';
  error: string | null;
  baseline: null;
  account: ContaDoMotor;
  accounts: ContaCrua[];
  pushbacks: Record<string, Contestacao>;
  config: ConfigCrua;
  jiraSites: SiteDoJira[];
  lastCheckAt: number | null;
  nextCheckAt: number | null;
  checagem: { total: number; feitas: number; agora?: string } | null;
  buscasPausadas: BuscaPausada[];
  queue: ItemDaFila[];
  inicioAutomatico: Record<string, boolean>;
  esperaConflito: Record<string, Record<string, unknown>>;
  parked: Record<string, Estacionado>;
  deFora: PrDeFora[];
  emRetentativa: Record<string, Retentativa>;
  reRounds: Record<string, never>;
  activeSessions: SessaoAtiva[];
  activity: Record<string, LinhaDoFeed[]>;
  headlessWaiting: string[];
  headlessWaitingPrs: PrEmEspera[];
  headlessWaitingDetails: Record<string, DetalheDaEspera>;
  filaJusta: null;
  decisions: { pending: unknown[]; resolved: RevisaoCrua[] };
  reviewActions: Record<string, never>;
  usage: {
    totals: { sessions: number; costUsd: number };
    recentSessions: Array<Record<string, unknown>>;
    auditoria: Record<string, { sessions: number; costUsd: number }>;
    sessionsSince: number;
  };
  doctor: { claudeAuth: Array<Record<string, unknown>>; claudePerfilPronto: boolean } | null;
  paths: Record<string, never>;
}

export function contaRevisora(agora: number, cenario: Cenario): ContaCrua {
  return {
    user: CONTA,
    owners: [...ORGS],
    tokenOk: true,
    limiteGhAte: cenario === 'erro' ? agora + 25 * MINUTO_MS : 0,
    limitePlanoAte: cenario === 'erro' ? agora + 2 * HORA_MS : 0,
    autoReview: true,
    onClean: 'approve',
    onCaveats: 'approve',
    onReject: 'request_changes',
    reviewRules: {
      'loja-exemplo': { mode: 'manual', authors: { 'gabi-teste': 'auto' } },
      'biudtech-exemplo': { authors: { 'fabio-ficticio': 'manual' } },
    },
    padroesRevisao: 'Toda mudança de regra de preço precisa de teste.\nMensagens para o cliente em português, sem jargão.\nNada de consulta ao banco dentro de laço.',
  };
}

export function configInicial(cenario: Cenario): ConfigCrua {
  return {
    parallelReviews: 2,
    reviewModel: 'sonnet',
    reviewEffort: 'high',
    reviewFast: false,
    intervalSeconds: 300,
    reReviewResume: true,
    autoPushback: true,
    economiaDeToken: false,
    globalParallelReviews: 3,
    'claudeProfiles': [
      { id: 'assinatura-principal', label: 'Assinatura principal', kind: 'dir' },
      { id: 'chave-reserva', label: 'Chave de reserva', kind: 'apikey', temChave: true },
    ],
    claudeProfileId: 'assinatura-principal',
    people: cenario === 'vazio'
      ? {}
      : Object.fromEntries(PESSOAS.map((p) => [p.login, { papel: p.papel, dominios: { ...p.dominios } }])),
  };
}

function usoDoPlano(agora: number, usado: number): UsoDoPlano {
  return {
    lido: true,
    ok: true,
    venceEm: agora + 21 * DIA_MS,
    desatualizado: false,
    lidaEm: agora - 4 * MINUTO_MS,
    janelas: [
      { nome: 'Sessão (5 h)', usado, resetTexto: 'às 18:00' },
      { nome: 'Semana', usado: Math.min(1, usado / 2.5), resetTexto: 'segunda às 09:00' },
    ],
  };
}

// ---------- o consumo ----------

const MODELOS = ['Sonnet 4.5', 'Opus 4.5'];

// As tentativas do diário: uma por revisão do histórico (duas quando houve retentativa), mais
// algumas de contestação e de conversa.
export function tentativasDoDiario(hist: readonly RevisaoCrua[]): TentativaCrua[] {
  const sorte = sorteio(777);
  const lista: TentativaCrua[] = [];
  hist.forEach((item, n) => {
    const fim = item.createdAt ?? item.resolvedAt ?? 0;
    const apikey = n % 7 === 3;
    const base = (extra: Partial<TentativaCrua>, deslocamento: number): TentativaCrua => {
      const at = fim - deslocamento;
      const input = Math.round(8_000 + sorte() * 30_000);
      const custo = Math.round((0.4 + sorte() * 2.2) * 100) / 100;
      return {
        key: `op-${item.id}`, at, day: diaDoMotor(at), kind: 'review', status: 'ok', ref: item.key, pr: item.key,
        model: MODELOS[n % 5 === 0 ? 1 : 0] as string, profile: apikey ? 'chave-reserva' : 'assinatura-principal', billing: apikey ? 'apikey' : 'dir',
        gatilho: n % 6 === 1 ? 'commit_novo' : n % 11 === 4 ? 'rodada_extra' : 'primeira', author: item.pr?.author,
        duration: item.stages?.totalMs ?? 8 * MINUTO_MS, durationKnown: true,
        inputTokens: input, outputTokens: Math.round(input * 0.18), thinkingTokens: Math.round(input * 0.05),
        cacheReadTokens: Math.round(input * 14), cacheCreationTokens: Math.round(input * 0.6),
        costUsd: n % 17 === 8 ? null : custo, costSource: n % 17 === 8 ? 'desconhecido' : n % 9 === 2 ? 'estimado' : 'medido',
        decisaoId: item.id, card: item.card,
        ...extra,
      };
    };
    if (n % 9 === 0) lista.push(base({ status: 'interrompida', costUsd: 0.21, costSource: 'estimado' }, 20 * MINUTO_MS));
    lista.push(base({}, 0));
    if (n % 13 === 5) {
      lista.push(base({ key: `op-pb-${item.id}`, kind: 'pushback', gatilho: 'contestacao', decisaoId: undefined }, -3 * HORA_MS));
    }
  });
  // conversas e ferramentas não têm PR nem gatilho
  for (let n = 0; n < 6; n += 1) {
    const origem = hist[n * 7]?.createdAt;
    if (!origem) continue;
    const at = origem - 2 * HORA_MS;
    lista.push({
      key: `op-chat-${n}`, at, day: diaDoMotor(at), kind: n % 2 ? 'tool' : 'chat', status: 'ok', ref: n % 2 ? 'diagnóstico' : 'conversa', pr: '',
      model: 'Sonnet 4.5', profile: 'assinatura-principal', billing: 'dir', duration: 90_000, durationKnown: true,
      inputTokens: 3_000, outputTokens: 600, thinkingTokens: 0, cacheReadTokens: 20_000, cacheCreationTokens: 900, costUsd: 0.12, costSource: 'medido',
    });
  }
  return lista.sort((a, b) => b.at - a.at);
}

// A chave `usage` do snapshot (snapshot-usage.js): as sessões recentes na forma de sessaoParaTela.
export function consumoDoSnapshot(tentativas: readonly TentativaCrua[], agora: number): SnapshotCru['usage'] {
  const recentes = tentativas.slice(0, 100).map((t, n) => ({
    id: `s-${n}-${t.key}`, at: t.at, day: t.day, kind: t.kind, ref: t.ref, account: CONTA, profileId: t.profile, model: t.model,
    inputTokens: t.inputTokens, outputTokens: t.outputTokens, cacheReadTokens: t.cacheReadTokens, cacheCreationTokens: t.cacheCreationTokens,
    ...(t.costUsd === null ? {} : { costUsd: t.costUsd }), costSource: t.costSource, status: t.status, durationKnown: t.durationKnown, duration: t.duration,
    ...(t.gatilho ? { gatilho: t.gatilho } : {}), ...(t.author ? { author: t.author } : {}),
  }));
  const parte = (filtro: (t: TentativaCrua) => boolean) => {
    const lista = tentativas.filter(filtro);
    return { sessions: lista.length, costUsd: Math.round(lista.reduce((s, t) => s + (t.costUsd ?? 0), 0) * 100) / 100 };
  };
  const perdido = (t: TentativaCrua) => t.status !== 'ok';
  return {
    totals: { sessions: tentativas.length, costUsd: parte(() => true).costUsd },
    recentSessions: recentes,
    auditoria: {
      total: parte(() => true), util: parte((t) => !perdido(t)), perdido: parte(perdido),
      medido: parte((t) => t.costSource === 'medido'), estimado: parte((t) => t.costSource === 'estimado'), desconhecido: parte((t) => t.costSource === 'desconhecido'),
    },
    sessionsSince: tentativas.length ? (tentativas[tentativas.length - 1] as TentativaCrua).at : agora,
  };
}

// ---------- o Time (parseTeam e numeros-do-time.js) ----------

const BULLETS = [
  'Costuma cobrir o caminho principal com teste; falta o caso de borda.',
  'Escreve a descrição do PR com o porquê da mudança.',
  'Atenção a arredondamento em cálculo de dinheiro.',
  'PRs pequenos e focados, fáceis de revisar.',
  'Às vezes esquece de tratar o erro da chamada externa.',
];

export function time(hist: readonly RevisaoCrua[], agora: number): Autor[] {
  const janela = agora - 30 * DIA_MS;
  return PESSOAS.filter((p) => p.login !== 'fabio-ficticio').map((p, i) => {
    const deles = hist.filter((r) => r.pr?.author === p.login);
    const entries: EntradaDeMemoria[] = deles.slice(0, 6).map((r, n) => ({
      date: new Date(r.resolvedAt ?? agora).toISOString().slice(0, 10),
      ref: r.key,
      verdict: r.action,
      bullets: [BULLETS[(i + n) % BULLETS.length] as string, ...(n % 2 ? [BULLETS[(i + n + 2) % BULLETS.length] as string] : [])],
    }));
    const publicadas = deles.filter((r) => (r.resolvedAt ?? 0) >= janela && r.action && r.action !== 'skip');
    const porPr = new Map<string, RevisaoCrua[]>();
    for (const r of publicadas) porPr.set(r.key, [...(porPr.get(r.key) ?? []), r]);
    const prs = porPr.size;
    const numeros: NumerosDoAutor | undefined = prs
      ? {
        janelaDias: 30,
        prs,
        aprovadosDePrimeira: [...porPr.values()].filter((rs) => [...rs].sort((a, b) => (a.resolvedAt ?? 0) - (b.resolvedAt ?? 0))[0]?.action === 'approve').length,
        rodadas: publicadas.length,
        bloqueios: publicadas.filter((r) => r.action === 'request_changes').length,
      }
      : undefined;
    return { login: p.login, name: p.nome, entries, ...(numeros ? { numeros } : {}) };
  });
}

// ---------- o snapshot de cada cenário ----------

export interface Mundo {
  snapshot: SnapshotCru;
  // o histórico inteiro (até 3.000 no motor), a mais nova primeiro: GET /api/decisions
  historico: RevisaoCrua[];
  time: Autor[];
  tentativas: TentativaCrua[];
  // os PRs que a simulação ainda pode puxar para análise, na ordem
  proximos: PrFicticio[];
  // a chave do PR da fila que está em conflito com a base, ou null: só vira `esperaConflito` com
  // a economia de token ligada
  emConflito: string | null;
}

// 24/12/2026: o motor só segura o PR em conflito com a base com a economia de token ligada
// (lib/engine/economia-de-token.js). Desligada, que é o padrão, `esperaConflito` vai vazio.
export function esperaConflitoDoMock(economia: boolean, chave: string | null, agora: number): SnapshotCru['esperaConflito'] {
  return economia && chave ? { [chave]: { desde: agora - HORA_MS, base: 'main' } } : {};
}

export const PREFIXO_DA_SESSAO = 'rev-';

export function sessoesPareadas(agora: number): SessaoPareada[] {
  return [
    { id: '3f9a1c2b7d4e5a60', rotulo: 'Este navegador (mock)', criadoEm: agora - 6 * DIA_MS, ultimoUsoEm: agora, atual: true },
    { id: '8b2e4d6f1a3c5e70', rotulo: 'Notebook da Carla', criadoEm: agora - 20 * DIA_MS, ultimoUsoEm: agora - 2 * HORA_MS, atual: false },
    { id: 'c4d5e6f708192a3b', rotulo: 'Celular de plantão', criadoEm: agora - 45 * DIA_MS, ultimoUsoEm: agora - 9 * DIA_MS, atual: false },
  ];
}

function deForaDoCheio(agora: number): PrDeFora[] {
  const pr = (i: number) => prFicticio(i);
  const base = (i: number) => {
    const p = pr(i);
    return { key: p.key, url: p.url, title: p.title, author: p.author, repo: p.repo, number: p.number };
  };
  return [
    { ...base(60), motivo: 'estacionado', detalhe: { tipo: 'falha', motivo: 'A sessão caiu três vezes seguidas ao ler o diff (tempo esgotado).' }, desde: agora - 3 * HORA_MS, head: 'a1b2c3d' },
    { ...base(63), motivo: 'pedido_retirado', detalhe: {}, desde: agora - 26 * HORA_MS },
    { ...base(64), motivo: 'regra_manual', detalhe: { source: 'organizacao', organization: 'loja-exemplo' }, desde: agora - 2 * DIA_MS },
    { ...base(65), motivo: 'auto_desligado', detalhe: {}, desde: agora - 7 * HORA_MS },
    { ...base(66), motivo: 'ignorado', detalhe: {} },
  ];
}

export function mundo(cenario: Cenario, agora: number): Mundo {
  const vazio = cenario === 'vazio';
  const erro = cenario === 'erro';
  const hist = vazio ? [] : historico(agora, 80, 6);
  const tentativas = tentativasDoDiario(hist);
  const config = configInicial(cenario);

  // Cheio: duas em análise, seis esperando, e os de fora da fila
  const emAnalise = [prFicticio(1), prFicticio(2)];
  const esperando = [3, 4, 5, 6, 7, 8].map(prFicticio);
  const deFora = vazio || erro ? [] : deForaDoCheio(agora);
  const comFila = !vazio && !erro;
  const emConflito = comFila ? esperando[2]!.key : null;
  const queue = comFila
    ? [...emAnalise, ...esperando].map((p, i) => itemDaFila(p, agora - (i + 1) * 17 * MINUTO_MS))
      .concat(deFora.filter((d) => ['estacionado', 'regra_manual', 'auto_desligado', 'ignorado'].includes(d.motivo)).map((d, i) => itemDaFila(prFicticio(60 + [0, 4, 5, 6][i]!), agora - (i + 3) * HORA_MS)))
    : [];
  const sessoes = comFila
    ? [
      sessaoAtiva(emAnalise[0]!, `${PREFIXO_DA_SESSAO}1`, agora - 6 * MINUTO_MS, 2, 4, arquivosDoPr(1, 10), agora),
      sessaoAtiva(emAnalise[1]!, `${PREFIXO_DA_SESSAO}2`, agora - 90_000, 0, 0, arquivosDoPr(2, 7), agora),
    ]
    : [];
  const activity: Record<string, LinhaDoFeed[]> = {};
  for (const s of sessoes) {
    const p = emAnalise.find((e) => e.key === s.pr?.key)!;
    const etapa = (s.progresso?.etapa ?? 1) - 1;
    activity[s.id] = Array.from({ length: etapa + 1 }, (_, i) => linhaDoFeed(i, p, i === 2 ? s.progresso?.arquivoAtual : undefined, (s.startedAt ?? agora) + i * 40_000));
  }
  const espera = esperando[5]!;
  const vaga = prFicticio(9);
  const parked: Record<string, Estacionado> = {};
  for (const d of deFora) if (d.motivo === 'estacionado') parked[d.key] = { at: new Date(d.desde ?? agora).toISOString(), motivo: d.detalhe.motivo ?? '', tipo: d.detalhe.tipo ?? '' };

  const snapshot: SnapshotCru = {
    app: { name: 'Farol', version: '3.1.0-mock', platform: 'linux' },
    modelos: {
      cli: { instalada: '2.4.0', maisRecente: '2.4.0', atualizada: true, atrasada: false },
      ...(vazio ? {} : { emUso: { id: 'claude-opus-4-5', rotulo: 'Opus 4.5', em: agora - 12 * MINUTO_MS } }),
      claude: [
        { valor: '', rotulo: 'Padrão do Claude Code', auto: true },
        { valor: 'sonnet', rotulo: 'Sonnet 4.5', aceitaEsforco: true },
        { valor: 'opus', rotulo: 'Opus 4.5', aceitaEsforco: true },
        { valor: 'claude-opus-4-5', rotulo: 'Opus 4.5 (versão exata: claude-opus-4-5)', exato: true, aceitaEsforco: true },
        // gravar esta deixa ver a divergência: a sessão medida do mock rodou no Opus 4.5
        { valor: 'claude-opus-4-6', rotulo: 'Opus 4.6 (versão exata: claude-opus-4-6)', exato: true, aceitaEsforco: true },
      ],
    },
    claudePerfis: {
      problemas: [],
      uso: {
        'assinatura-principal': usoDoPlano(agora, erro ? 1 : vazio ? 0.03 : 0.42),
        'chave-reserva': { lido: false, janelas: [] },
      },
      limites: erro ? { 'assinatura-principal': { ate: agora + 2 * HORA_MS, estimado: false, origem: 'uso', janela: 'Sessão (5 h)' } } : {},
      // no cenário de erro a assinatura está no limite e a sessão sai pela chave de reserva
      emUso: erro ? 'chave-reserva' : 'assinatura-principal',
    },
    agora,
    status: erro ? 'error' : 'idle',
    error: erro ? 'gh: falha ao buscar os PRs de biudtech-exemplo (HTTP 502 Bad Gateway)' : null,
    baseline: null,
    account: { user: CONTA, tokenOk: true },
    accounts: [contaRevisora(agora, cenario)],
    pushbacks: vazio ? {} : {
      [hist[1]?.key ?? 'x']: { outcome: 'author_right', status: 'confirmed', note: 'O arredondamento segue a regra fiscal do card; a revisão errou.', author: hist[1]?.pr?.author, source: 'manual', at: agora - 3 * HORA_MS },
      [hist[13]?.key ?? 'y']: { outcome: 'mixed', status: 'pending', author: hist[13]?.pr?.author, source: 'auto', at: agora - 2 * DIA_MS },
    },
    config,
    jiraSites: [{ id: 'jira-exemplo', label: 'Jira de exemplo', baseUrl: 'https://exemplo-ficticio.atlassian.net', owners: [...ORGS], projectKeys: Object.values(PROJETO), hasCredential: true }],
    lastCheckAt: erro ? null : agora - 2 * MINUTO_MS,
    nextCheckAt: agora + (erro ? 1 : 3) * MINUTO_MS,
    checagem: null,
    buscasPausadas: erro ? [{ conta: CONTA, ate: agora + 25 * MINUTO_MS }] : [],
    queue,
    inicioAutomatico: Object.fromEntries(queue.map((q, i) => [q.key, i !== 5])),
    esperaConflito: esperaConflitoDoMock(config.economiaDeToken, emConflito, agora),
    parked,
    deFora,
    emRetentativa: comFila ? { [esperando[3]!.key]: { tentativas: 2, aPartirDe: agora + 20 * MINUTO_MS } } : {},
    reRounds: {},
    activeSessions: sessoes,
    activity,
    headlessWaiting: comFila ? [espera.key, vaga.key] : [],
    headlessWaitingPrs: comFila ? [espera, vaga].map((p) => ({ key: p.key, url: p.url, title: p.title, author: p.author })) : [],
    headlessWaitingDetails: comFila
      ? {
        [espera.key]: { posicao: 1, total: 2, motivo: 'limite-global', ocupadas: 2, limite: 2 },
        [vaga.key]: { posicao: 2, total: 2, motivo: 'limite-global', ocupadas: 2, limite: 2 },
      }
      : {},
    filaJusta: null,
    decisions: { pending: [], resolved: hist.slice(0, 30) },
    reviewActions: {},
    usage: consumoDoSnapshot(tentativas, agora),
    doctor: {
      claudeAuth: [
        { id: 'assinatura-principal', label: 'Assinatura principal', ready: !erro, assinaturaMode: true },
        { id: 'chave-reserva', label: 'Chave de reserva', ready: true, apiKeyMode: true },
      ],
      claudePerfilPronto: !erro,
    },
    paths: {},
  };
  return {
    snapshot,
    historico: hist,
    time: vazio ? [] : time(hist, agora),
    tentativas,
    proximos: comFila ? [...esperando.slice(0, 5), vaga, ...[11, 12, 13, 14, 15, 16, 17, 18].map((i) => prFicticio(i + 100))] : [],
    emConflito,
  };
}

export type { PessoasCruas };
