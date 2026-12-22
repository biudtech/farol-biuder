// As avaliações técnicas que o audit já aceitou neste commit, guardadas para a rodada
// complementar não refazê-las (pedido do dono de 22/12/2026: a análise que volta incompleta vai
// a uma rodada nova aproveitando o que já foi confirmado). O motor as reapresenta ao audit, e a
// sessão entrega só as que faltam.
//
// Nada aqui dispensa prova. Aceita é a avaliação cuja regra saiu do audit como atendida (`pass`),
// no relatório do mesmo commit e da mesma declaração. A que ficou `not-run` não é guardada, e a
// de violação (`fail`) também não: a rodada complementar de uma violação existe para a sessão
// escrever o pedido de mudanças dela, e para isso ela precisa receber a regra como pergunta.
// Para reaproveitar, tudo o que o motor mede tem de conferir: PR, repositório, base, head,
// declaração, catálogo, versão da ferramenta e objeções de pessoa lidas no arquivo, e regra,
// versão da regra e identidade do material (`materialFingerprint`) em cada item, contra a
// medição desta rodada. O que não confere fica de fora, sem erro. A regra que a sessão entrega
// numa rodada sai do guardado, aceita ou não: a resposta mais nova é a que vale. E a avaliação
// reapresentada passa pelo audit de novo, que só a casa com o material que ela avaliou: se ele
// não a aceitar, ela sai do guardado e a regra volta como pergunta.
import fs from 'node:fs';
import path from 'node:path';
import { STATE_DIR } from '../paths.js';
import { TEMPOS } from '../constants.js';
import io from '../io.js';
import { TOOL } from './verdict.js';

const SCHEMA = 1;

const PASTA = path.join(STATE_DIR, 'avaliacoes-aceitas');
// os vereditos da sessão que o audit pode dar como atendidos
const ATENDE = new Set(['conforme', 'nao-aplicavel']);

// encodeURIComponent pelo mesmo motivo da prova por arquivo (file-proof.js): trocar `/` e `#`
// por outro separador faria dois PRs caírem no mesmo arquivo
function arquivoDasAceitas(prKey) {
  return path.join(PASTA, `${encodeURIComponent(prKey)}.json`);
}

// PURA. As objeções de pessoa que a rodada leu (reviews.js), como texto. Objeção nova pede que
// a sessão refaça as avaliações diante dela: a rodada pedida por "histórico de objeções mudou"
// (publication.js) é complementar no mesmo commit e não pode reapresentar o que veio antes.
// Sem a lista medida não há identidade, e nada é reaproveitado.
function objecoesLidas(objections) {
  return Array.isArray(objections?.objecoes) ? `lidas:${objections.objecoes.join(',')}` : '';
}

// PURA. A identidade de tudo o que precisa ser igual para uma avaliação guardada valer.
function identidade(context) {
  return { repo: context.repo, base: context.base, head: context.head, profile: context.profile?.fingerprint,
    catalogo: context.initial?.catalogFingerprint, version: TOOL.version, toolCommit: TOOL.commit,
    objecoes: objecoesLidas(context.objections) };
}

const completa = (id) => Object.values(id).every((v) => typeof v === 'string' && v.length > 0);
const mesma = (a, b) => Object.keys(b).every((k) => a?.[k] === b[k]);
const regrasDe = (lista) => new Set((Array.isArray(lista) ? lista : []).map((a) => a?.rule).filter(Boolean));

// PURA. A avaliação responde a uma pergunta desta rodada: regra de julgamento medida agora, na
// mesma versão, sobre o mesmo material e no mesmo commit. Identidade vazia nunca casa.
function respondeAEstaRodada(avaliacao, context) {
  if (!avaliacao || typeof avaliacao !== 'object' || avaliacao.head !== context.head) return false;
  return (context.initial?.rules || []).some((r) => r.type === 'judgment' && r.rule === avaliacao.rule
    && Boolean(r.materialFingerprint) && r.materialFingerprint === avaliacao.materialFingerprint
    && Boolean(r.ruleVersion) && String(r.ruleVersion) === String(avaliacao.ruleVersion));
}

// PURA. O relatório é o deste contexto e o audit rodou: falha de execução não aceita nada.
function relatorioDoContexto(report, context) {
  return Boolean(report) && !report.failure && Array.isArray(report.rules)
    && report.repo === context.repo && report.head === context.head && report.profile === context.profile?.fingerprint;
}

// Atualiza o guardado ao fim de uma chamada do audit. `daSessao` são só as avaliações que a
// sessão entregou; as reapresentadas vêm de `context.reaproveitadas`. Do guardado saem toda regra
// que a sessão entregou agora (aceita ou não: a `conforme` antiga não pode voltar por cima da
// dúvida ou da violação que a rodada mais nova levantou) e a reapresentada que o audit não deu
// como atendida. Entram as da sessão cuja regra saiu `pass`. Sem relatório deste contexto (o
// audit falhou) nada entra, e só sai o que a sessão entregou. A guardada que não foi entregue
// nem reapresentada (rodada cheia) segue valendo enquanto a identidade conferir.
function guardarAceitas(context, daSessao, report) {
  const id = identidade(context || {});
  if (!context?.chaveDoPr || !completa(id)) return;
  const sessao = (Array.isArray(daSessao) ? daSessao : []).filter((a) => a && typeof a === 'object');
  const valido = relatorioDoContexto(report, context);
  const atendidas = new Set(valido ? report.rules.filter((r) => r.verdict === 'pass').map((r) => r.rule) : []);
  const entregues = regrasDe(sessao);
  const reapresentadas = valido ? regrasDe(context.reaproveitadas) : new Set();
  const arquivo = arquivoDasAceitas(context.chaveDoPr);
  try {
    const guardadas = reaproveitaveis(context);
    const ficam = guardadas.filter((a) => !entregues.has(a.rule) && (!reapresentadas.has(a.rule) || atendidas.has(a.rule)));
    const aceitas = sessao.filter((a) => ATENDE.has(a.verdict) && respondeAEstaRodada(a, context) && atendidas.has(a.rule));
    if (!aceitas.length && ficam.length === guardadas.length) return;
    io.ensureDir(PASTA);
    io.writeJsonAtomic(arquivo, { schema: SCHEMA, ...id, guardadaEm: Date.now(), assessments: [...ficam, ...aceitas] });
  } catch { /* sem gravar, a próxima rodada só não reaproveita: o relatório desta não pode cair por isso */ }
}

// As avaliações guardadas que valem para este contexto. Arquivo ausente, ilegível, de outro
// formato ou de outra identidade devolve lista vazia: a sessão avalia tudo, como sempre.
function reaproveitaveis(context) {
  const id = identidade(context || {});
  if (!context?.chaveDoPr || !completa(id)) return [];
  const guardado = io.readJson(arquivoDasAceitas(context.chaveDoPr), null);
  if (guardado?.schema !== SCHEMA || !mesma(guardado, id) || !Array.isArray(guardado.assessments)) return [];
  return guardado.assessments.filter((a) => ATENDE.has(a?.verdict) && respondeAEstaRodada(a, context));
}

// PURA. O que vai ao audit: as da sessão, mais as guardadas das regras que ela não entregou.
// Duas avaliações da mesma regra com vereditos diferentes o audit lê como contradição e não
// aceita nenhuma; por isso a que a sessão refez substitui a guardada.
function juntar(guardadas, daSessao) {
  const sessao = Array.isArray(daSessao) ? daSessao : [];
  const refeitas = new Set(sessao.map((a) => a?.rule).filter(Boolean));
  return [...(Array.isArray(guardadas) ? guardadas : []).filter((a) => !refeitas.has(a.rule)), ...sessao];
}

// Poda por idade, best-effort e por entrada (o padrão de pruneFileProofs, file-proof.js): o
// arquivo de PR parado há semanas não tem leitor, e a pasta não pode crescer para sempre.
// Podar só custa a sessão refazer as avaliações, nunca postagem errada.
function podarAceitas(maxAgeMs = TEMPOS.PROVA_ARQUIVO_MAX_AGE_MS, agora = Date.now()) {
  let nomes;
  try { nomes = fs.readdirSync(PASTA); } catch { return; }
  for (const nome of nomes) {
    try {
      const alvo = path.join(PASTA, nome);
      if (agora - fs.statSync(alvo).mtimeMs > maxAgeMs) fs.unlinkSync(alvo);
    } catch { /* lixo que não sai hoje sai amanhã */ }
  }
}

export { podarAceitas, arquivoDasAceitas, guardarAceitas, reaproveitaveis, juntar };
