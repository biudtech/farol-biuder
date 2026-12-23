// O que ESTE processo tem em andamento no cache: os Git protegidos que lançou, por lease, e as
// reservas da quota ainda abertas. É a prova que faltava à recuperação (23/12/2026, motor 3.2.2):
// uma lease ficou horas com `gitProcessPending`, sem marcador e sem Git no sistema, porque a marca
// é desligada sob a trava global e a trava estava com outro processo no instante do fim do fetch.
// O dono era o próprio motor, vivo, e a recuperação de órfãos só solta o que é de dono encerrado.
// Só memória: o reinício zera, e aí a lease deixa de ser desta instância e segue a prova do dono
// encerrado (recovery-orphans.js). A entrada sai quando a marca sai da lease (pelo fim do Git ou
// pela recuperação); a de término incerto fica até o reinício, uma por incidente, porque sem ela um
// Git posterior da mesma lease provaria o fim sozinho, sem a lista do SO.

const leases = new Map();
const reservas = new Set();

// Antes de ligar a marca na lease: entre a marca e o spawn o Git já conta como em curso.
function comecou(lease) {
  const atual = leases.get(lease) || { emCurso: 0, incerto: false };
  atual.emCurso++;
  leases.set(lease, atual);
}
// `confirmado` é o filho que saiu com código de saída. Timeout, cancelamento e estouro de saída
// deixam a árvore incerta (git.js, `uncertainTermination`), e a incerteza não sai mais do registro.
function terminou(lease, confirmado) {
  const atual = leases.get(lease);
  if (!atual) return;
  atual.emCurso = Math.max(0, atual.emCurso - 1);
  if (!confirmado) atual.incerto = true;
}
// A marca saiu da lease: não há mais o que provar.
function esquecer(lease) {
  const atual = leases.get(lease);
  if (atual && !atual.emCurso && !atual.incerto) leases.delete(lease);
}
// 'em-curso', 'encerrado' (todo filho saiu com código), 'incerto' ou 'sem-registro'.
function estado(lease) {
  const atual = leases.get(lease);
  if (!atual) return 'sem-registro';
  if (atual.emCurso) return 'em-curso';
  return atual.incerto ? 'incerto' : 'encerrado';
}

const gitProprio = { comecou, terminou, esquecer, estado,
  reservaAberta: id => reservas.add(id), reservaFechada: id => reservas.delete(id), reservaEmCurso: id => reservas.has(id) };
export { gitProprio };
