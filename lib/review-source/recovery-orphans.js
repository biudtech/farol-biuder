// Lease com Git pendente e reserva global cujo dono acabou sem deixar marcador (27/10/2026).
// O Farol morto no meio de um fetch deixa `gitProcessPending` na lease e a reserva no
// storage-budget.json, sem operation-pending.json. Desde a v2.78.7 a lease pendente de outro
// processo reserva a folga do escopo na quota global, e nada a recuperava: na atualização das
// 19:19 o engine-ai ficou com ~2 GB de folga presa e toda aquisição de todo repositório deu
// "Reserva global de disco insuficiente".
//
// A prova tem o sentido oposto ao da recuperação com marcador. Lá o instante é gravado DEPOIS
// do Git voltar com término incerto, e todo Git da operação nasceu antes dele. Aqui o instante
// (`gitProcessAt` da lease, `createdAt` da reserva) é de ANTES do Git começar, então o Git
// órfão do dono morto nasce DEPOIS dele: qualquer Git vivo nascido a partir do instante
// (com a folga do relógio) bloqueia. É conservador, e solta quando esses Git terminam.
// Reserva sem dono gravado (anterior à v2.78.10) só sai com boot posterior a ela.
//
// Lease e reserva DESTE processo (23/12/2026, motor 3.2.2): o motor vivo ficou horas com a marca
// ligada e a reserva no livro, sem Git no sistema, porque a trava global estava com outro processo
// quando o fetch terminou. Aqui o dono não morreu, e a prova é o que ele mesmo sabe (git-proprio.js):
// com Git em curso para a lease, ou com a reserva ainda aberta, nada sai; o Git que saiu com código de
// saída prova sozinho o fim; término incerto, ou lease sem registro, só sai sem Git posterior vivo,
// como a do dono morto. Só a marca e a reserva saem: lease, material e objetos ficam como estão.
import fs from 'node:fs/promises';
import path from 'node:path';
import { read, atomic, contained } from './files.js';
import { INSTANCE } from './instance.js';
import { ownerState } from './process-owner.js';
import { lockLog } from './lock-file.js';
import { readRecord, updateRecord } from '../technical-review/material-record.js';
import { processState } from '../technical-review/material-process.js';
import { gitProprio } from './git-proprio.js';

// O ps do POSIX mede o tempo decorrido em segundos; a folga recua o corte para o lado seguro.
const FOLGA_DO_RELOGIO_MS = 2000;
// Dono vivo ou sem resposta é reconsultado no máximo uma vez neste intervalo: a varredura roda
// a cada reserva, e cada consulta é um PowerShell no Windows.
const REVISITA_MS = 60_000;
const daqui = owner => owner?.instance === INSTANCE && owner.pid === process.pid;
const PROVA_PROPRIA = { encerrado: 'own-git-ended', incerto: 'own-interruption-without-git', reserva: 'own-reservation-closed-without-git' };
const lembrados = new Map();
let bootLido;
const orphanMemo = { clear() { lembrados.clear(); bootLido = undefined; } };

async function lembrar(chave, consulta) {
  const antes = lembrados.get(chave);
  if (antes && Date.now() - antes.at < REVISITA_MS) return antes.state;
  const state = await consulta();
  if (state !== 'ended') lembrados.set(chave, { state, at: Date.now() });
  return state;
}

// Lease anterior à v2.78.10 não grava o início do processo: vale a data de criação do registro
// do material (mesmo PID) e, sem ela, só o PID ausente.
async function leaseOwnerState(lease) {
  return lembrar(`lease:${lease.instance}:${lease.pid}`, async () => {
    if (Number.isSafeInteger(lease.startedAt)) return ownerState(lease);
    const record = lease.destination ? readRecord(lease.destination) : null;
    if (record?.owner?.pid === lease.pid && record.owner.birth) {
      const state = await processState(record.owner);
      return state === 'reused' ? 'ended' : state;
    }
    return ownerState({ pid: lease.pid });
  });
}

// Nenhum Git vivo nascido a partir do instante protegido (início desconhecido também bloqueia).
const semGitPosterior = (git, at) => !!git && !git.some(row => !Number.isFinite(row.born) || row.born >= at - FOLGA_DO_RELOGIO_MS);

async function escopoSemMarcador(base, name) {
  return !await read(path.join(base, name, 'operation-pending.json')).catch(() => true);
}

async function orphanLeasesDoEscopo(base, name, listarGit) {
  const found = [], dir = path.join(base, name, 'leases');
  await contained(base, dir);
  for (const file of await fs.readdir(dir)) {
    const leaseFile = path.join(dir, file), lease = await read(leaseFile).catch(() => null);
    if (lease?.schema !== 1 || !lease.gitProcessPending || lease.terminationUnconfirmed || !Number.isInteger(lease.pid)) continue;
    // lease antiga não grava o instante do Git: a criação dela é o mais antigo possível
    const at = Number.isSafeInteger(lease.gitProcessAt) ? lease.gitProcessAt : lease.createdAt;
    const proof = Number.isSafeInteger(at) && await provaDaLease(lease, at, listarGit);
    if (proof) found.push({ leaseFile, id: lease.id, pid: lease.pid, instance: lease.instance, at, proof });
  }
  return found;
}

// A prova de que nenhum Git da lease segue vivo, ou null. A lease deste processo responde pelo
// registro em memória; a de outro, pelo fim do dono no SO.
async function provaDaLease(lease, at, listarGit) {
  if (daqui(lease)) {
    const estado = gitProprio.estado(lease.id);
    if (estado === 'em-curso') return null;
    if (estado === 'encerrado') return PROVA_PROPRIA.encerrado;
    return semGitPosterior(await listarGit(), at) ? PROVA_PROPRIA.incerto : null;
  }
  if (await leaseOwnerState(lease) !== 'ended') return null;
  return semGitPosterior(await listarGit(), at) ? 'owner-ended-without-git' : null;
}

async function orphanLeases(base, listarGit) {
  const found = [];
  for (const name of await fs.readdir(base)) {
    // escopo com marcador é da recuperação de interrupção (recovery.js), com a prova dela
    if (!/^[a-f0-9]{64}$/.test(name) || !await escopoSemMarcador(base, name)) continue;
    // escopo ilegível fica sem candidato; não derruba a admissão dos outros repositórios
    found.push(...await orphanLeasesDoEscopo(base, name, listarGit).catch(() => []));
  }
  return found;
}

async function orphanReservations(base, state, listarGit, lerBoot) {
  const found = [];
  for (const [id, r] of Object.entries(state?.reservations || {})) {
    // término não confirmado é da recuperação com marcador; o deste processo cujo marcador não pôde
    // ser gravado não tem quem o recupere lá, e sai aqui com a mesma lista de Git
    if (!r || !Number.isSafeInteger(r.createdAt) || (r.terminationUnconfirmed && !daqui(r.owner))) continue;
    if (typeof r.scope === 'string' && /^[a-f0-9]{64}$/.test(r.scope) && !await escopoSemMarcador(base, r.scope)) continue;
    if (!r.owner) {
      const bootAt = await lerBoot();
      if (Number.isSafeInteger(bootAt) && bootAt > 0 && bootAt <= Date.now() && r.createdAt < bootAt) found.push({ id, createdAt: r.createdAt, proof: 'previous-system-boot' });
      continue;
    }
    // reserva deste processo: aberta segue coberta pelo monitor; fechada sem sair do livro é sobra
    const propria = daqui(r.owner);
    if (propria && gitProprio.reservaEmCurso(id)) continue;
    if (!propria && await lembrar(`res:${r.owner.instance}:${r.owner.pid}`, () => ownerState(r.owner)) !== 'ended') continue;
    const proof = propria ? PROVA_PROPRIA.reserva : 'owner-ended-without-git';
    if (semGitPosterior(await listarGit(), r.createdAt)) found.push({ id, createdAt: r.createdAt, proof, ownerPid: r.owner.pid });
  }
  return found;
}

// Consulta de SO fora das travas; a lista de Git é compartilhada e só sai quando há dono encerrado,
// ou lease deste processo sem Git em curso e sem a prova do código de saída, ou reserva deste
// processo já fechada que sobrou no livro (enquanto a sobra não sai, cada reserva consulta o SO).
async function orphanProof(base, listarGit, lerBoot) {
  const state = await read(path.join(base, 'storage-budget.json')).catch(() => null);
  const boot = async () => (bootLido === undefined ? (bootLido = await lerBoot()) : bootLido);
  const leases = await orphanLeases(base, listarGit);
  const reservations = await orphanReservations(base, state, listarGit, boot);
  return leases.length || reservations.length ? { leases, reservations } : null;
}

// A lease deste processo pode ter lançado outro Git depois da consulta: Git em curso, ou marca
// ligada em outro instante, desfaz a prova. A de dono encerrado não muda mais.
function mudouDesdeAProva(lease, item) {
  if (!daqui(lease)) return false;
  const at = Number.isSafeInteger(lease.gitProcessAt) ? lease.gitProcessAt : lease.createdAt;
  return gitProprio.estado(lease.id) === 'em-curso' || at !== item.at || !!lease.terminationUnconfirmed;
}

// Sob storage-budget.lock: cada candidato é conferido de novo antes de mudar. Devolve quantos saíram.
async function recoverOrphans(base, state, proof) {
  if (!proof) return 0;
  let recovered = 0;
  for (const item of proof.leases) {
    const lease = await read(item.leaseFile).catch(() => null);
    if (!lease?.gitProcessPending || lease.id !== item.id || lease.pid !== item.pid || lease.instance !== item.instance) continue;
    if (mudouDesdeAProva(lease, item)) continue;
    const evidence = { at: Date.now(), proof: item.proof, ownerPid: item.pid, gitProcessAt: item.at };
    await atomic(item.leaseFile, { ...lease, gitProcessPending: false, recovered: evidence });
    // a marca saiu: a entrada do registro em memória também (a de término incerto fica, git-proprio.js)
    if (daqui(lease)) gitProprio.esquecer(lease.id);
    if (lease.destination && readRecord(lease.destination)?.sourceProcessPending) {
      updateRecord(lease.destination, record => ({ ...record, sourceProcessPending: false, sourceRecovery: evidence }));
    }
    recovered++;
  }
  let removed = 0;
  for (const item of proof.reservations) {
    if (state.reservations[item.id]?.createdAt !== item.createdAt || gitProprio.reservaEmCurso(item.id)) continue;
    delete state.reservations[item.id];
    removed++;
  }
  if (removed) {
    state.lastOrphanRecovery = { at: Date.now(), reservations: removed, leases: recovered };
    await atomic(path.join(base, 'storage-budget.json'), state);
  }
  if (recovered + removed) {
    try { lockLog.write?.('WARN', `Cache de código: ${recovered} lease(s) com Git pendente e ${removed} reserva(s) recuperadas, de processo encerrado ou deste processo com o Git já encerrado.`); }
    catch { /* log nunca derruba a recuperação */ }
  }
  return recovered + removed;
}

export { orphanProof, recoverOrphans, leaseOwnerState, orphanMemo, semGitPosterior };
