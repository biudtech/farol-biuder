// As chaves de automação que a tela Sistema edita no assunto Claude, sem React: paralelismo,
// modelo, esforço e o modo rápido (`reviewFast`, desde o redesenho de 19/11/2026). A espera do CI antes de aprovar saiu da tela (desenho de 17/11/2026: o revisor é
// autônomo e nunca espera): o motor ainda aceita a chave, mas só pelo arquivo ou pela API, e
// nenhum corpo daqui a manda. São preferências de topo de `config`, e POST /api/settings
// mescla por chave (updateSettings, server.js, na raiz): só a chave que vai no corpo muda, e
// cada uma passa pelo saneador dela (SETTINGS, lib/settings.js). Por isso o corpo leva só o
// que foi editado, e a resposta é conferida contra ele: valor que o motor não aceita não é
// recusado, o motor mantém o anterior ou ajusta para a faixa.
import type { ConfigDoSistema, ModeloEmUso, SelecaoDeModelo } from '@/contratos/sistema';
import { dia, horaCurta } from '@/radar/formato';

// Os níveis de esforço (EFFORT_LEVELS, lib/parse.js). Vazio é "não manda a flag". O teste ao
// lado confere contra o motor.
export const ESFORCOS = ['low', 'medium', 'high', 'xhigh'] as const;

export const ROTULO_DO_ESFORCO: Record<string, string> = { low: 'Baixo (low)', medium: 'Médio (medium)', high: 'Alto (high)', xhigh: 'Muito alto (xhigh)' };

// O nome do campo traz o termo oficial do Claude Code (`effort`), como as opções.
export const NOME_DO_CAMPO_DE_ESFORCO = 'Esforço';

// A faixa de `parallelReviews` (sanitizeParallelReviews, lib/parse.js): fora dela o motor
// ajusta para a ponta. O teste ao lado confere contra o motor.
export const PARALELO_MINIMO = 1;
export const PARALELO_MAXIMO = 16;

export interface Automacao {
  parallelReviews: number;
  reviewModel: string;
  reviewEffort: string;
  // null: o motor não mandou a chave, e a tela não a edita
  reviewFast: boolean | null;
}

export const CHAVES_DA_AUTOMACAO = ['parallelReviews', 'reviewModel', 'reviewEffort', 'reviewFast'] as const;
export type ChaveDaAutomacao = (typeof CHAVES_DA_AUTOMACAO)[number];
export type CorpoDaAutomacao = Partial<{ parallelReviews: number; reviewModel: string; reviewEffort: string; reviewFast: boolean }>;

// As chaves como o motor as mandou, ou null se faltar uma das três primeiras: sem o valor de
// agora a tela não tem de onde partir, e mostra a seção sem edição. O modo rápido que não veio
// fica sem edição sozinho.
export function automacaoDe(config: ConfigDoSistema | undefined): Automacao | null {
  if (!config) return null;
  const { parallelReviews, reviewModel, reviewEffort } = config;
  if (parallelReviews === undefined || reviewModel === undefined || reviewEffort === undefined) return null;
  return { parallelReviews, reviewModel, reviewEffort, reviewFast: config.reviewFast ?? null };
}

export function marcaDaAutomacao(a: Automacao): string {
  return JSON.stringify([a.parallelReviews, a.reviewModel, a.reviewEffort, a.reviewFast]);
}

// O corpo de POST /api/settings: só as chaves que mudaram, e só as desta seção.
export function corpoDaAutomacao(antes: Automacao, rascunho: Automacao): CorpoDaAutomacao {
  const corpo: Record<string, unknown> = {};
  for (const chave of CHAVES_DA_AUTOMACAO) if (rascunho[chave] !== null && rascunho[chave] !== antes[chave]) corpo[chave] = rascunho[chave];
  return corpo as CorpoDaAutomacao;
}

export function paraleloValido(valor: number): boolean {
  return Number.isInteger(valor) && valor >= PARALELO_MINIMO && valor <= PARALELO_MAXIMO;
}

// A seleção do catálogo do motor com este valor, se houver.
export function selecaoDe(selecoes: readonly SelecaoDeModelo[], valor: string): SelecaoDeModelo | undefined {
  return selecoes.find((s) => s.valor === valor);
}

// O motor não manda `--effort` para a seleção que o catálogo diz que não aceita (o Auto, que
// escolhe o esforço sozinho). Valor fora do catálogo aceita: quem decide é o motor.
export function aceitaEsforco(selecoes: readonly SelecaoDeModelo[], modelo: string): boolean {
  return selecaoDe(selecoes, modelo)?.aceitaEsforco !== false;
}

export function rotuloDoModelo(selecoes: readonly SelecaoDeModelo[], valor: string): string {
  const selecao = selecaoDe(selecoes, valor);
  if (selecao) return selecao.rotulo || selecao.valor || 'Padrão do Claude Code';
  return valor ? `${valor} (fixado no arquivo de configuração; não está no catálogo)` : 'Padrão do Claude Code';
}

// O modelo exato em uso: o que a última sessão de revisão concluída mediu (`modelos.emUso`), e
// não o que a seleção pede. O `fuso` existe para o teste.
export function textoDoModeloEmUso(emUso: ModeloEmUso | undefined, fuso?: string): string {
  if (!emUso) return 'Em uso: ainda não há sessão de revisão medida. O modelo exato aparece aqui depois da primeira revisão concluída.';
  const quando = dia(emUso.em, fuso);
  const id = emUso.id || 'o registro dessa sessão não guarda o id do modelo';
  return `Em uso: ${emUso.rotulo} (${id}), na última sessão de revisão${quando ? `, em ${quando} às ${horaCurta(emUso.em, fuso)}` : ''}.`;
}

// A seleção gravada fixa uma versão exata (a do catálogo com `exato`, ou o nome completo escrito
// no arquivo) e a última sessão medida rodou em outra. Com apelido não há o que comparar: quem
// decide a versão é o Claude Code. A sessão pode ser anterior à troca da seleção, e o texto diz.
// O id medido pode vir com a data do snapshot no fim (claude-opus-5-5-20261001): é a mesma versão.
export function divergenciaDoModelo(selecoes: readonly SelecaoDeModelo[], reviewModel: string, emUso: ModeloEmUso | undefined): string | null {
  const selecao = selecaoDe(selecoes, reviewModel);
  const exata = selecao ? selecao.exato === true : reviewModel.startsWith('claude-');
  if (!exata || !emUso?.id || emUso.id === reviewModel) return null;
  if (emUso.id.startsWith(`${reviewModel}-`) && /^\d{8}$/.test(emUso.id.slice(reviewModel.length + 1))) return null;
  return `Atenção: a seleção pede ${reviewModel}, e a última sessão de revisão rodou em ${emUso.rotulo} (${emUso.id}). Se a seleção foi gravada depois dessa sessão, a próxima revisão mostra aqui o modelo novo.`;
}

export function rotuloDoEsforco(valor: string): string {
  if (valor === '') return 'Padrão do Claude Code (não manda a flag)';
  return Object.hasOwn(ROTULO_DO_ESFORCO, valor) ? (ROTULO_DO_ESFORCO[valor] as string) : `${valor} (valor que esta tela não conhece)`;
}

// O efeito de cada chave, numa linha, como o motor a usa (os arquivos são da raiz):
// parallelLimit (lib/engine/headless-fila.js) e buildModelFlags (lib/engine/session.js).
export const EFEITO_DO_PARALELO = `Quantas sessões de revisão a conta roda ao mesmo tempo, de ${PARALELO_MINIMO} a ${PARALELO_MAXIMO}. Mais sessões esvaziam a fila mais rápido e gastam o plano mais depressa.`;
export const EFEITO_DO_MODELO = 'Vira a flag --model da sessão. No Auto, o motor escolhe modelo e effort pelo PR. O apelido (Opus, Sonnet, Fable) roda na versão que o Claude Code instalado decide; a versão exata fixa o modelo.';
export const EFEITO_DO_ESFORCO = 'Vira a flag --effort da sessão de revisão. Mais effort deixa a sessão mais longa e mais cara.';
// lib/engine/review.js (modo rápido) e lib/modelos.js: corta o tempo sem afrouxar gate nenhum
export const EFEITO_DO_MODO_RAPIDO = 'Revisão mais curta, com effort medium. Nenhum gate fica mais frouxo: o que não dá para provar a tempo vira lacuna.';

// O limite total de sessões da instância, que esta tela não edita: com ele ligado vale o menor dos dois.
export function notaDoLimiteTotal(total: number | undefined): string | null {
  if (!total || total <= 0) return null;
  return `A instância tem limite total de ${total} ${total === 1 ? 'sessão' : 'sessões'} ao mesmo tempo: vale o menor.`;
}

const NOME_DA_CHAVE: Record<ChaveDaAutomacao, string> = {
  parallelReviews: 'revisões ao mesmo tempo',
  reviewModel: 'modelo',
  reviewEffort: 'esforço (effort)',
  reviewFast: 'modo rápido',
};

function valorDaChave(chave: ChaveDaAutomacao, valor: unknown): string {
  if (valor === undefined || valor === null) return 'sem valor na resposta';
  if (chave === 'parallelReviews') return String(valor);
  if (chave === 'reviewFast') return valor === true ? 'ligado' : 'desligado';
  return valor === '' ? 'padrão do Claude Code' : String(valor);
}

// O pedido numa frase: "revisões ao mesmo tempo: 2; modelo: opus".
export function textoDaAutomacao(corpo: CorpoDaAutomacao): string {
  return CHAVES_DA_AUTOMACAO.filter((chave) => corpo[chave] !== undefined).map((chave) => `${NOME_DA_CHAVE[chave]}: ${valorDaChave(chave, corpo[chave])}`).join('; ');
}

// A chave que a pessoa e o motor mudaram, cada um para um valor: a tela mostra os dois. Só
// enquanto os dois ainda diferem.
export function conflitosDaAutomacao(conflitos: readonly string[], noMotor: Automacao, rascunho: Automacao): string[] {
  return CHAVES_DA_AUTOMACAO
    .filter((chave) => conflitos.includes(chave) && noMotor[chave] !== rascunho[chave])
    .map((chave) => `${NOME_DA_CHAVE[chave]}: no motor agora está "${valorDaChave(chave, noMotor[chave])}", e no seu formulário, "${valorDaChave(chave, rascunho[chave])}". Salvar grava o seu.`);
}

// A conferência do que voltou: cada chave enviada cujo valor gravado difere do pedido, com o
// que ficou. O motor não recusa valor inválido: mantém o anterior ou ajusta para a faixa.
export function diferencasDaAutomacao(corpo: CorpoDaAutomacao, gravado: ConfigDoSistema): string[] {
  return CHAVES_DA_AUTOMACAO
    .filter((chave) => corpo[chave] !== undefined && gravado[chave] !== corpo[chave])
    .map((chave) => `${NOME_DA_CHAVE[chave]} ficou ${valorDaChave(chave, gravado[chave])}, e o pedido era ${valorDaChave(chave, corpo[chave])}`);
}

// O resumo da linha fechada: "2 ao mesmo tempo, Opus".
export function resumoDaAutomacao(a: Automacao, selecoes: readonly SelecaoDeModelo[]): string {
  const modelo = selecaoDe(selecoes, a.reviewModel);
  const nome = modelo ? modelo.rotulo || modelo.valor || 'padrão do Claude Code' : a.reviewModel || 'padrão do Claude Code';
  return `${a.parallelReviews} ao mesmo tempo, ${nome}`;
}
