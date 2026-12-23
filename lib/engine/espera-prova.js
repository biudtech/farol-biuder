// Recuperação durável da análise técnica. A marca esperaProva permanece no decisions.json
// até uma nova rodada produzir evidência suficiente e um desfecho permitido pela política.
// A rodada concluída que volta incompleta relança na hora, em toda tentativa até o teto por
// commit (22/12/2026), e a complementar aproveita o que a anterior confirmou. Uma execução
// interrompida é reagendada com recuo crescente, sem needs-decision. Cancelamento e
// impedimentos do ambiente são preservados.
// Commit novo continua no caminho stale_head; CI tem sua própria espera.
//
// Decisão do dono de 19/10/2026, que supera o "todas as provas continuam obrigatórias" do PR
// #253 e a regra do PR #250: desde 06/11/2026 já na primeira rodada do commit, a lacuna que
// não é dura vira ressalva (busca-da-prova.js) e a política da conta decide; repositório sem
// declaração técnica também é ressalva, sem pausa de configuração. A recuperação continua só
// para o que segue exigido: análise incompleta, lacuna dura que não é defeito do PR e
// interrupção; o recuo, só para a interrupção e as pausas (recuperacao-prova.js). A rodada que
// conclui sem a avaliação técnica ter rodado por ambiente (preparo ou execução) também é
// interrupção, desde 23/12/2026: recua, não soma no teto de rodadas de análise do commit nem no
// teto conjunto de sessões extras, e tem teto próprio (TETO_DE_AMBIENTE), que vai ao COMMENT neutro.
// Defeito do PR (violação, achado, parte do card) não é recuperação: com a conta reprovando
// sozinha o desfecho pede mudanças (desfecho-da-revisao.js); sem ela, a mesa.
// PR da própria conta sai como COMMENT (espera-pr-proprio.js). A origem é a do dono
// (origemDoDono: fila, clique, admin, comando, distribuição), não só a revisão pedida a mim.
import io from '../io.js';
import esperaCi from './espera-ci.js';
import { TEMPOS } from '../constants.js';
import { approvalGaps, isCiGap, VERSAO_DAS_REGRAS } from '../technical-review/evidence.js';
import { evidenceGap } from '../technical-review/verdict.js';
import { largarSeForPrProprio, largarEsperasDePrProprio } from './espera-pr-proprio.js';
import { MAX_TENTATIVAS_POR_HEAD, marcaAnterior, contaNoTeto } from './busca-da-prova.js';
import { ehMeu } from './pr-proprio.js';
import { needsTechnicalRecheck } from '../technical-review/recheck.js';
import { arquivosProtegidosSemProjecao } from './ambiente-nao-lido.js';
import { rearmarPostagensRecusadas } from './postagem-recusada.js';
import { inventarioNoLimite } from './pr-inventory.js';
import { politicaDeInicio } from './review-scope.js';
import { TETO_DA_PAUSA_MS, PAUSAS_QUE_ENCERRAM, AUTOMACAO_DESLIGADA, VERSAO_DA_RECUPERACAO, intervaloDaProva, pausaDaRecuperacao, rodadaEmCurso, pausaAnotada, marcarPausa, avisarPausa, registrarPausa, reagendarInterrupcao } from './recuperacao-prova.js';
import { origemDoDono, defeitosDoPr } from './desfecho-automatico.js';
import { ehLacunaDura, naoRodouSemPendencia } from '../technical-review/verdict.js';
import { coverageGap } from './file-proof.js';
import { liberarAncora } from './rereview-ancora.js';
import { reviewCoherenceGap } from './review-consistency.js';
import { largarPorCommitNovo } from './recuperacao-head.js';
import semMesa from './desfecho-sem-mesa.js';

const MOTIVO = 'prova_tecnica_incompleta';
const TETO_DE_LACUNAS = 8;
const TETO_DO_TEXTO = 300;
// Quantas vezes a rodada em que a avaliação técnica não rodou por ambiente relança o mesmo commit.
// Com o recuo de 15 minutos a seis horas são cerca de 20 horas; o ambiente que não volta até lá vai
// ao COMMENT neutro (nunca à ressalva do teto de análise: nada foi avaliado).
const TETO_DE_AMBIENTE = MAX_TENTATIVAS_POR_HEAD;
const DO_ENVELOPE = [
  /^a cobertura da leitura/, /^protocolo de revisão/, /^checkpoint de verificação/, /^divergência de veredito/,
  /^verificação de afirmações/, /^diff não medido/, /^commit revisado não confirmado/, /^análise incompleta/,
  /avaliação técnica/, /^aplicabilidade técnica/, /^regras técnicas/, /^histórico de objeções/,
  /^declaração técnica/, /^prova necessária à aprovação/,
];

// O veredito geral `not-run` que é falha da avaliação. O que o veredito técnico aceita (só regra
// sem declaração do repositório ou de organização sem rodar) não é falha nem pede outra rodada
// (22/12/2026, a mesma pergunta do technicalGap: naoRodouSemPendencia, verdict.js).
const avaliacaoNaoRodou = (report) => report?.verdict === 'not-run' && !naoRodouSemPendencia(report);
const curto = (sha) => String(sha || '').slice(0, 7) || '?';
const doEnvelope = (g) => DO_ENVELOPE.some((re) => re.test(g));

function lacunasDe(result) {
  // O registro conserva a prova técnica, mas não todo o envelope da sessão (como protocolo).
  // Reconferir só fatos persistidos evita inventar lacunas e substituir uma decisão humana.
  const lista = Array.isArray(result.approvalEvidence) ? [...result.approvalEvidence] : approvalGaps(result);
  const coherence = reviewCoherenceGap(result);
  if (coherence) lista.push(coherence);
  const tecnica = result.technicalReview?.semDeclaracao === true ? '' : evidenceGap(result);
  // com a prova esgotada, só a lacuna dura volta (decisão do dono de 19/10/2026): a outra é ressalva
  if (tecnica && (result.provaEsgotada !== true || ehLacunaDura(tecnica))) lista.push(tecnica);
  if (result.analysisStatus === 'incomplete') lista.push('análise incompleta');
  if (!result.headSha) lista.push('commit revisado não confirmado');
  return [...new Set(lista.filter((g) => typeof g === 'string' && g.trim() && !isCiGap(g)))];
}

function semMotivoDaEspera(reasons) {
  return (Array.isArray(reasons) ? reasons : []).filter((r) => !(r && typeof r === 'object' && r.espera === true));
}

// Contagem cumulativa por commit, para o card e o diagnóstico. `tentativas` são as rodadas
// complementares CONCLUÍDAS neste commit; a próxima (ou a que está rodando) é a seguinte.
const proximaTentativa = marca => (Number(marca.tentativas) || 0) + 1;

// O motivo que o card mostra enquanto busca. `espera: true` deixa a varredura trocar ou tirar
// esta linha sem farejar o texto, como na espera do CI.
function motivoDaEspera(marca) {
  return {
    text: marca.impedimento || `análise técnica pendente; concluo a revisão sozinho neste commit (tentativa ${proximaTentativa(marca)}), sem precisar de uma decisão sua`,
    kind: 'gate', espera: true,
  };
}

// A revisão relançada no mesmo head herda a marca da anterior: é o que conta as tentativas.
// A pendência que já saiu da busca (mesa com `tentativasDaProva`, depois do teto) também
// conta, senão a varredura a rearmaria do zero no ciclo seguinte.

// Depois do teto, o clique explícito NESTE PR roda a rodada dele como qualquer outra:
// se ela fecha a prova, a política decide. Se ainda
// falta, ela volta à mesa e NÃO rearma a recuperação automática neste commit: o reinício é
// explícito, nunca mais tentativas automáticas (review do PR #349). Rodada automática, varredura
// e "Revisar tudo" (clique sem escolha por PR) herdam o contador e voltam à mesa do mesmo jeito.
function cliqueDepoisDoTeto(ant, pr, concluiu) {
  return !!ant?.depoisDoTeto && concluiu && pr?.manual === true && pr?.lote !== true;
}

// Só avisa por toast: nenhuma pausa pede alguém desde 17/11/2026 (recuperacao-prova.js).
function avisarDaEspera(engine, pr, marca) {
  const situacao = marca.impedimento || `a recuperação continua automaticamente (tentativa ${proximaTentativa(marca)}).`;
  engine.emit('toast', { kind: 'info', text: `⏳ ${pr.key}: análise técnica pendente; ${situacao}` });
}

// O teto por commit não gasta outra sessão (06/11/2026). Fica gravado em `tentativasDaProva`
// (recordDecision), e desde 17/11/2026 o desfecho sem mesa posta o COMMENT neutro na hora
// (desfecho-sem-mesa.js), sem esperar ninguém.
function textoDoTeto(tentativas, lacunas) {
  return `depois de ${tentativas} revisões minhas neste commit a análise continua sem fechar (${lacunas.join('; ')}); não gasto outra sessão: sai um comentário neutro, sem aprovar nem pedir mudanças`;
}

function textoDoCliqueDepoisDoTeto(lacunas) {
  return `depois do teto de ${MAX_TENTATIVAS_POR_HEAD} revisões neste commit, a revisão por clique ainda não fechou a análise (${lacunas.join('; ')}); não rearmo a recuperação automática: sai um comentário neutro, sem aprovar nem pedir mudanças`;
}

// A pausa troca a linha do card junto: enquanto ela valer, a promessa de concluir sozinho é falsa.
function anotarPausa(engine, item, impedimento) {
  if (pausaAnotada(item.esperaProva, impedimento)) return;
  item.reasons = [motivoDaEspera({ ...item.esperaProva, impedimento }), ...semMotivoDaEspera(item.reasons)];
  registrarPausa(engine, item, impedimento);
}

// O que o runHeadlessReview grava quando o gate devolve prova_tecnica_incompleta; qualquer
// outro caso devolve null e o resultado segue o caminho de antes. Só arma para o que segue
// exigido: com a prova esgotada a lacuna que não é dura já virou ressalva (busca-da-prova.js).
// `concluiu` diz que `result` é o envelope de uma rodada que terminou (a de uma sessão que
// morreu nunca chega aqui): é ela que conta a tentativa; a varredura que migra pendência
// antiga passa false. Clique, Panorama e "Revisar tudo" contam como qualquer rodada (06/11/2026):
// é o que dá saída à pendência pausada com a conta em "só põe na fila".
function armar(engine, pr, motivo, result, pontos, { concluiu = true } = {}) {
  // Toda rota de espera passa aqui, inclusive a varredura que recupera pendência antiga: outra
  // tentativa continuaria sem poder ler o arquivo protegido, então não pode prometer conclusão.
  // O valor oculto de ambiente deixou de segurar em 08/11/2026 (é ressalva, ambiente-nao-lido.js).
  if (arquivosProtegidosSemProjecao(result).length) return null;
  if (result?.technicalReview?.escopoSessaoInconclusivo === true) return null;
  // diff acima do limite do GitHub: outra rodada também não o mede inteiro (pr-inventory.js)
  if (inventarioNoLimite(result?.inventarioDiff)) return null;
  const falhaTecnica = avaliacaoNaoRodou(result?.technicalReview);
  const incoerente = !!reviewCoherenceGap(result);
  const recuperavel = [MOTIVO, 'analise_incompleta', 'sem_texto', 'review_inconsistent'].includes(motivo) || result?.technicalRecheck
    || incoerente || (motivo === 'nao_aprovavel' && (falhaTecnica || result?.verdict === 'approve'));
  if (!recuperavel || (!result?.headSha && !pr.url) || !origemDoDono(pr) || ehMeu(engine, pr)) return null;
  const lacunas = lacunasDe(result);
  // Defeito pede mudança no código, mas um texto incoerente ainda precisa ser
  // recuperado antes de publicá-lo. A lacuna do defeito permanece obrigatória.
  if (!incoerente && defeitosDoPr({ approvalEvidence: lacunas }).length) return null;
  if (!lacunas.length && result.technicalRecheck) lacunas.push('avaliação técnica requer reconferência');
  if (!lacunas.length && ['sem_texto', 'nao_aprovavel'].includes(motivo)) lacunas.push('envelope de publicação incompleto');
  if (!lacunas.length) return null;
  const limpo = !(Array.isArray(pontos) && pontos.length);
  const ant = marcaAnterior(engine, pr.key, result.headSha);
  // A rodada que concluiu sem a avaliação técnica rodar por ambiente (23/12/2026) é interrupção de
  // ambiente, não rodada de análise: não conta no teto do commit (a mesma conta da busca da prova,
  // `contaNoTeto`) e entra no recuo das interrupções.
  const semAmbiente = concluiu && !contaNoTeto(result);
  const tentativas = ant ? (Number(ant.tentativas) || 0) + Number(concluiu && !semAmbiente) : 0;
  const interrupcoes = (Number(ant?.interrupcoes) || 0) + Number(semAmbiente);
  const rodadasDeAmbiente = (Number(ant?.rodadasDeAmbiente) || 0) + Number(semAmbiente);
  const recuo = semAmbiente ? intervaloDaProva(interrupcoes) : 0;
  if (ant) result.tentativasDaProva = tentativas;
  if (tentativas >= MAX_TENTATIVAS_POR_HEAD) {
    const texto = cliqueDepoisDoTeto(ant, pr, concluiu) ? textoDoCliqueDepoisDoTeto(lacunas) : textoDoTeto(tentativas, lacunas);
    result.reasons = [{ text: texto, kind: 'gate' }, ...semMotivoDaEspera(result.reasons)];
    return null;
  }
  const marca = {
    desde: Number(ant?.desde) || Date.now(),
    limpo,
    lacunas: lacunas.slice(0, TETO_DE_LACUNAS).map((g) => g.slice(0, TETO_DO_TEXTO)),
    lacunasCompletas: lacunas,
    pendenciasCobertura: result.coverage || result.diffMedido ? coverageGap(result) : (ant?.pendenciasCobertura || []),
    pendenciasResultado: [...(result.criteriaEvidence?.issues || []), ...(result.technicalReview?.assessmentIssues || [])],
    soEnvelope: lacunas.every(doEnvelope),
    tentativas,
    interrupcoes,
    // o relançamento que esta rodada pede é de ambiente (`relancar`): fora do teto conjunto, no teto próprio
    ...(rodadasDeAmbiente && { rodadasDeAmbiente }), ...(semAmbiente && { porAmbiente: true }),
    // sem recuo (22/12/2026): a lacuna de análise relança no próximo ciclo, e a pendência antiga
    // migrada pela varredura também. O recuo nasce só da interrupção: a execução que não concluiu
    // (reagendarInterrupcao) e a rodada em que a avaliação técnica não rodou por ambiente.
    proximaEm: Date.now() + recuo,
    regras: VERSAO_DAS_REGRAS,
    recuperacao: VERSAO_DA_RECUPERACAO,
    // quando a sessão começou a ler o PR (diagnóstico de quanto a busca levou)
    leituraDesde: Date.now() - (Number(result.stages && result.stages.totalMs) || 0),
  };
  // nascida pausada pela rodada que concluiu: quem avisa é o `avisar` abaixo, com o card gravado;
  // na migração de pendência antiga é o avisarPausa de quem chama
  if (!politicaDeInicio(engine, pr).automatic) { marcarPausa(marca, AUTOMACAO_DESLIGADA); marca.avisada = concluiu; }
  return {
    extra: { esperaProva: marca },
    reasons: [motivoDaEspera(marca), ...semMotivoDaEspera(result.reasons)],
    avisar: (eng, p) => avisarDaEspera(eng, p, marca),
  };
}

// O funil das esperas para o runHeadlessReview. A do CI saiu em 17/11/2026 (o revisor nunca
// espera o CI): sobra a da prova.
function armarEspera(engine, pr, motivo, result, pontos) {
  return armar(engine, pr, motivo, result, pontos);
}

// A leitura única do PR no ciclo. null = não deu para provar nada, e quem chama espera.
async function lerPr(engine, item) {
  const pr = { ...item.pr, key: item.key };
  const conta = engine.accountForPr(pr);
  if (!pr.url || !engine.tokenFor(conta)) return null;
  const r = await io.run('gh', ['pr', 'view', pr.url, '--json', 'state,headRefOid,author'], { env: engine.ghEnv(conta) });
  if (!r.ok) return null;
  const j = io.parseJson(r.stdout, null);
  if (!j || !j.state || !j.headRefOid) return null;
  return { estado: String(j.state), head: String(j.headRefOid), autor: String((j.author && j.author.login) || '') };
}

function indiceDe(engine, item) {
  return engine.decisions.pending.findIndex((d) => d.id === item.id);
}

// Commit novo: o mesmo desfecho da espera do CI, a re-revisão do head novo é do round de sempre.
// A âncora do round guarda o head já relançado; no MESMO head ela seguraria o gatilho B. Só o
// head é liberado, no molde do destrave (destrava.js, soltaPresa).
// A tentativa NÃO é contada aqui (06/11/2026): o agendamento contava antes de qualquer sessão,
// e rodada barrada por regra, histórico ou conflito e sessão interrompida gastavam o teto.
// Conta quem conclui (armar), com o envelope na mão.
async function relancar(engine, item, causa, alvo = item.headSha) {
  const idx = indiceDe(engine, item);
  if (idx < 0) return 0;
  const d = engine.decisions.pending[idx];
  // cancelamento e label retirada não se relançam, e o teto conjunto de sessões extras por head
  // (somando o desfecho sem mesa) vai ao COMMENT neutro (desfecho-sem-mesa.js). O relançamento
  // pedido pela rodada em que a avaliação técnica não rodou por ambiente fica fora do teto conjunto,
  // para não tirar rodada de análise do commit, e para no teto próprio, com o mesmo COMMENT neutro.
  const porAmbiente = d.esperaProva.porAmbiente === true;
  const noTeto = porAmbiente ? (Number(d.esperaProva.rodadasDeAmbiente) || 0) > TETO_DE_AMBIENTE
    : semMesa.noTetoConjunto(engine, item.key, alvo);
  if (semMesa.paradaDeGente(engine, item.key) || noTeto) {
    return (await semMesa.encerrarPendencia(engine, d, 'prova_tecnica_incompleta')) ? 1 : 0;
  }
  if (!porAmbiente) semMesa.contarSessaoExtra(engine, item.key, alvo);
  if (engine.autoReviewParked?.has(item.key)) {
    engine.autoReviewParked.delete(item.key);
    if (engine.parkedMotivos) delete engine.parkedMotivos[item.key];
    engine.saveAutoReviewParked();
  }
  // a revisão relançada aplica as regras vigentes: o carimbo novo impede relançar de novo por elas
  d.esperaProva = { ...d.esperaProva, regras: VERSAO_DAS_REGRAS, recuperacao: VERSAO_DA_RECUPERACAO, alvo };
  // a marca de espera do CI no início, gravada antes de 17/11/2026, não tem mais quem a leia
  delete d.esperaProva.aguardandoCi;
  // a isenção vale para este relançamento só: a sessão que cair depois dele conta no teto conjunto
  delete d.esperaProva.porAmbiente;
  const tentativa = proximaTentativa(d.esperaProva);
  d.blockedKind = 'stale_head';
  d.blockedHead = alvo;
  d.technicalRecheck = false;
  d.reasons = [{ text: `${causa}: reviso de novo sozinho neste commit para concluir a análise técnica (tentativa ${tentativa})`, kind: 'gate', espera: true },
    ...semMotivoDaEspera(d.reasons)];
  liberarAncora(engine, item.key);
  engine.saveDecisions();
  engine.log('INFO', `${item.key}: busca da prova relançada no head ${curto(alvo)} (${causa}, tentativa ${tentativa}).`);
  return 1;
}

// Detecta rodada órfã sem concorrer com fila, sessão ou retry já existentes.
function rodadaParada(engine, item) {
  if (engine.autoReviewParked && engine.autoReviewParked.has(item.key)) return 'estacionou';
  const a = (engine.reReviewLaunched || {})[item.key];
  const ancora = a && typeof a === 'object' ? a : { head: String(a || ''), at: 0 };
  if (ancora.head !== (item.esperaProva.alvo || item.headSha) || Date.now() - (Number(ancora.at) || 0) < TEMPOS.HEAD_QUIETO_MS) return '';
  const naFila = (engine.headlessQueue || []).some((p) => p.key === item.key)
    || [...(engine.activeReviews || new Map()).values()].some((s) => (s.keys || []).includes(item.key));
  if (naFila || (engine.retryAfterNet && engine.retryAfterNet.has(item.key))) return '';
  return 'saiu e não concluiu';
}

// A pausa que ninguém mais vai desfazer encerra; a que dura além do teto vai ao desfecho sem mesa
// (17/11/2026: o revisor nunca espera decisão de gente). Devolve 1 quando encerrou.
async function pausaSemSaida(engine, item, pausa) {
  if (!pausa) return 0;
  const longa = Date.now() - (Number(item.esperaProva.pausadaDesde) || Date.now()) >= TETO_DA_PAUSA_MS;
  if (!PAUSAS_QUE_ENCERRAM.has(pausa) && !longa) return 0;
  engine.log('INFO', `${item.key}: recuperação da prova encerrada pela pausa (${pausa.slice(0, 80)}).`);
  return (await semMesa.encerrarPendencia(engine, item, 'prova_tecnica_incompleta')) ? 1 : 0;
}

async function umaEspera(engine, item) {
  if (await largarSeForPrProprio(engine, item)) return 1;
  const pausa = await pausaDaRecuperacao(engine, item);
  anotarPausa(engine, item, pausa);
  if (await pausaSemSaida(engine, item, pausa)) return 1;
  if (pausa || rodadaEmCurso(engine, item.key)) return 0;
  if (item.blockedKind === 'stale_head') {
    const como = item.blockedHead === (item.esperaProva.alvo || item.headSha) ? rodadaParada(engine, item) : '';
    return como ? reagendarInterrupcao(engine, item) : 0;
  }
  const lido = await lerPr(engine, item);
  if (!lido || lido.estado !== 'OPEN') return 0;
  if (await largarSeForPrProprio(engine, item, lido.autor)) return 1;
  if (item.headSha && lido.head !== item.headSha) return largarPorCommitNovo(engine, item, lido.head);
  if (item.esperaProva.recuperacao !== VERSAO_DA_RECUPERACAO) return relancar(engine, item, 'a recuperação foi atualizada; retomando a pendência preservada', lido.head);
  if (Date.now() < (Number(item.esperaProva.proximaEm) || 0)) return 0;
  // Atualizar a régua não é progresso da prova nem motivo para gastar uma sessão fora do recuo
  // da interrupção já agendado: a próxima rodada aplica as regras novas e, ao concluir, conta
  // como tentativa (armar), como qualquer outra.
  if (!(Number(item.esperaProva.regras) >= VERSAO_DAS_REGRAS)) return relancar(engine, item, 'as regras do gate mudaram desde que esta espera começou', lido.head);
  return relancar(engine, item, 'faltou concluir a análise técnica deste commit', lido.head);
}

// Decisões gravadas antes da recuperação durável voltam ao mesmo funil, sem postar.
function recuperarPendenciasAntigas(engine) {
  let mudou = false;
  for (const item of engine.decisions.pending) {
    const reconferir = needsTechnicalRecheck(item);
    if (item.esperaProva || item.esperaCi || (item.postRetry && !reconferir) || item.prProprio) continue;
    const gaps = lacunasDe(item);
    if (!reconferir && item.analysisStatus !== 'incomplete' && !(item.verdict === 'approve' && gaps.length)
      && !avaliacaoNaoRodou(item.technicalReview)) continue;
    const pr = { ...item.pr, key: item.key };
    const motivo = item.analysisStatus === 'incomplete' ? 'analise_incompleta' : MOTIVO;
    const espera = armar(engine, pr, motivo, { ...item, technicalRecheck: reconferir }, engine.attentionPoints(item), { concluiu: false });
    if (!espera) continue;
    Object.assign(item, espera.extra);
    item.reasons = espera.reasons;
    avisarPausa(engine, item);
    // O agendador único passa a cuidar também da reconferência na publicação.
    item.technicalRecheck = false;
    if (reconferir) item.postRetry = null;
    // A sessão pode surgir durante o await: só uma nova decisão substitui o motivo durável.
    mudou = true;
  }
  if (mudou) engine.saveDecisions();
}

// A varredura do ciclo. Devolve quantas buscas foram relançadas ou largadas.
async function reverQuandoAProvaMudar(engine) {
  recuperarPendenciasAntigas(engine);
  const esperando = engine.decisions.pending.filter((d) => d && d.esperaProva);
  let andaram = 0;
  for (const item of esperando) {
    try { andaram += await umaEspera(engine, item); }
    catch (err) { engine.log('WARN', `busca da prova ${item.key}: ${err.message}`); }
  }
  return andaram;
}

// As esperas automáticas do ciclo e o desfecho sem mesa. Devolve quantas andaram (PR próprio
// largado, espera do CI gravada antes resolvida, prova relançada ou largada, desfecho sem mesa).
async function varrerEsperas(engine) {
  // a postagem recusada por instância isolada volta ao reenvio deste mesmo ciclo
  try { await rearmarPostagensRecusadas(engine); }
  catch (err) { engine.log('WARN', `postagem recusada: ${err.message}`); }
  let andaram = await largarEsperasDePrProprio(engine);
  try { andaram += await esperaCi.aprovarQuandoOCiFechar(engine); }
  catch (err) { engine.log('WARN', `espera do CI: ${err.message}`); }
  try { andaram += await reverQuandoAProvaMudar(engine); }
  catch (err) { engine.log('WARN', `busca da prova: ${err.message}`); }
  // por último: adota o que ficou sem caminho automático e move o desfecho sem mesa
  try { andaram += await semMesa.varrer(engine); }
  catch (err) { engine.log('WARN', `desfecho sem mesa: ${err.message}`); }
  return andaram;
}

export default { armar, armarEspera, reverQuandoAProvaMudar, varrerEsperas };
export { armar, armarEspera, reverQuandoAProvaMudar, varrerEsperas };
