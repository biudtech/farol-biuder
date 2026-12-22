// As avaliações técnicas que o audit já aceitou neste commit, guardadas para a rodada
// complementar não refazê-las (pedido do dono de 22/12/2026: a análise que volta incompleta vai
// a uma rodada nova aproveitando o que já foi confirmado). O motor as reapresenta ao audit, e a
// sessão entrega só as que faltam.
//
// Nada aqui dispensa prova. Aceita é a avaliação cuja regra saiu do audit com veredito (pass ou
// fail), no relatório do mesmo commit e da mesma declaração; a que ficou `not-run` não é
// guardada, e a sessão a refaz. Para reaproveitar, tudo o que o motor mede tem de conferir:
// PR, repositório, base, head, declaração, catálogo e versão da ferramenta no arquivo, e
// regra, versão da regra e identidade do material (`materialFingerprint`) em cada item, contra
// a medição desta rodada. O que não confere fica de fora, sem erro. E a avaliação reapresentada
// passa pelo audit de novo, que só a casa com o material que ela avaliou: se ele não a aceitar,
// a regra volta como pendente, como se nada tivesse sido guardado.
import path from 'node:path';
import { STATE_DIR } from '../paths.js';
import io from '../io.js';
import { TOOL } from './verdict.js';

const SCHEMA = 1;

// encodeURIComponent pelo mesmo motivo da prova por arquivo (file-proof.js): trocar `/` e `#`
// por outro separador faria dois PRs caírem no mesmo arquivo
function arquivoDasAceitas(prKey) {
  return path.join(STATE_DIR, 'avaliacoes-aceitas', `${encodeURIComponent(prKey)}.json`);
}

// PURA. A identidade de tudo o que precisa ser igual para uma avaliação guardada valer.
function identidade(context) {
  return { repo: context.repo, base: context.base, head: context.head, profile: context.profile?.fingerprint,
    catalogo: context.initial?.catalogFingerprint, version: TOOL.version, toolCommit: TOOL.commit };
}

const completa = (id) => Object.values(id).every((v) => typeof v === 'string' && v.length > 0);
const mesma = (a, b) => Object.keys(b).every((k) => a?.[k] === b[k]);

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

// Grava as avaliações que o audit aceitou nesta rodada, somadas às já guardadas que ainda valem
// para este contexto (a desta rodada substitui a guardada da mesma regra). Rodada sem nenhuma
// aceita não apaga as de uma rodada anterior: elas seguem valendo enquanto a identidade conferir.
function guardarAceitas(context, avaliacoes, report) {
  const id = identidade(context || {});
  if (!context?.chaveDoPr || !completa(id) || !relatorioDoContexto(report, context)) return;
  const comVeredito = new Set(report.rules.filter((r) => r.verdict === 'pass' || r.verdict === 'fail').map((r) => r.rule));
  const aceitas = (Array.isArray(avaliacoes) ? avaliacoes : [])
    .filter((a) => respondeAEstaRodada(a, context) && comVeredito.has(a.rule));
  if (!aceitas.length) return;
  const arquivo = arquivoDasAceitas(context.chaveDoPr);
  try {
    io.ensureDir(path.dirname(arquivo));
    io.writeJsonAtomic(arquivo, { schema: SCHEMA, ...id, guardadaEm: Date.now(), assessments: juntar(reaproveitaveis(context), aceitas) });
  } catch { /* sem gravar, a próxima rodada só não reaproveita: o relatório desta não pode cair por isso */ }
}

// As avaliações guardadas que valem para este contexto. Arquivo ausente, ilegível, de outro
// formato ou de outra identidade devolve lista vazia: a sessão avalia tudo, como sempre.
function reaproveitaveis(context) {
  const id = identidade(context || {});
  if (!context?.chaveDoPr || !completa(id)) return [];
  const guardado = io.readJson(arquivoDasAceitas(context.chaveDoPr), null);
  if (guardado?.schema !== SCHEMA || !mesma(guardado, id) || !Array.isArray(guardado.assessments)) return [];
  return guardado.assessments.filter((a) => respondeAEstaRodada(a, context));
}

// PURA. O que vai ao audit: as da sessão, mais as guardadas das regras que ela não entregou.
// Duas avaliações da mesma regra com vereditos diferentes o audit lê como contradição e não
// aceita nenhuma; por isso a que a sessão refez substitui a guardada.
function juntar(guardadas, daSessao) {
  const sessao = Array.isArray(daSessao) ? daSessao : [];
  const refeitas = new Set(sessao.map((a) => a?.rule).filter(Boolean));
  return [...(Array.isArray(guardadas) ? guardadas : []).filter((a) => !refeitas.has(a.rule)), ...sessao];
}

export { arquivoDasAceitas, guardarAceitas, reaproveitaveis, juntar };
