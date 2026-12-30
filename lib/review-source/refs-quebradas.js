// Ref quebrada do próprio motor depois de queda da máquina. O Git grava a ref num `.lock` e renomeia;
// se a máquina cai antes de o conteúdo chegar ao disco, o arquivo final sobra vazio (ou com bytes
// nulos). Daí em diante o `fsck` de toda preparação falha e nenhum PR do repositório é analisado, até
// alguém apagar o arquivo à mão (29/12/2026, biud-frontend: cinco refs vazias, três rodadas sem parecer).
// Só olha o que só o motor escreve: `refs/farol/` e o HEAD de cada worktree registrada. Só roda dentro
// da transação do escopo: ali nenhum Git deste motor está gravando, e ref válida nunca aparece pela
// metade (a troca é por rename).
// Apagar é seguro: a ref do consumidor é regravada pela preparação, a do anel é só otimização do
// fetch, e a worktree de HEAD quebrado é de sessão que a queda matou (a liberação do material não
// depende do registro).
import fs from 'node:fs/promises';
import path from 'node:path';
import { lockLog } from './lock-file.js';

// Maior que qualquer ref válida (hash e quebra de linha, ou `ref: ` e um nome curto).
const TETO_DE_LEITURA = 512;
const VALIDA = /^(?:[0-9a-f]{40}|[0-9a-f]{64}|ref: \S+)$/;

async function quebrada(arquivo) {
  const { size } = await fs.lstat(arquivo);
  if (size === 0) return true;
  if (size > TETO_DE_LEITURA) return false;
  const texto = await fs.readFile(arquivo, 'latin1');
  return texto.includes('\0') || !VALIDA.test(texto.trim());
}
const ausente = error => error.code === 'ENOENT' || error.code === 'ENOTDIR';
async function listar(pasta) {
  try { return await fs.readdir(pasta, { withFileTypes: true }); }
  catch (error) { if (ausente(error)) return []; throw error; }
}
// O `.lock` de um Git vivo é legítimo e nasce vazio: só sai o que passou do prazo de órfão, a mesma
// régua de `removerTravaOrfa`. Git novo reprova no fsck também o `.lock` vazio que ficou para trás.
async function travaOrfa(arquivo, prazoMs) {
  const { mtimeMs } = await fs.lstat(arquivo);
  return Date.now() - mtimeMs > prazoMs;
}
async function varrer(pasta, prazoMs, achadas) {
  for (const item of await listar(pasta)) {
    const alvo = path.join(pasta, item.name);
    if (item.isDirectory()) { await varrer(alvo, prazoMs, achadas); continue; }
    if (!item.isFile()) continue;
    try { if (await (item.name.endsWith('.lock') ? travaOrfa(alvo, prazoMs) : quebrada(alvo))) achadas.push(alvo); }
    catch (error) { if (!ausente(error)) throw error; }
  }
}
async function worktreesQuebradas(gitDir) {
  const achadas = [], raiz = path.join(gitDir, 'worktrees');
  for (const item of await listar(raiz)) {
    if (!item.isDirectory()) continue;
    try { if (await quebrada(path.join(raiz, item.name, 'HEAD'))) achadas.push(path.join(raiz, item.name)); }
    catch (error) { if (!ausente(error)) throw error; }
  }
  return achadas;
}
// Remove as refs quebradas e devolve quantas saíram. `prazoDaTravaMs` é a idade a partir da qual um
// `.lock` sob refs/farol/ é órfão. Uma linha de log por varredura que achou alguma, com a contagem e
// a pasta do escopo, nunca o conteúdo.
async function removerRefsQuebradas(gitDir, prazoDaTravaMs) {
  const refs = [];
  await varrer(path.join(gitDir, 'refs', 'farol'), prazoDaTravaMs, refs);
  for (const arquivo of refs) await fs.rm(arquivo, { force: true });
  const worktrees = await worktreesQuebradas(gitDir);
  for (const pasta of worktrees) await fs.rm(pasta, { recursive: true, force: true });
  const total = refs.length + worktrees.length;
  if (total) {
    try { lockLog.write?.('WARN', `Cache de código ${path.basename(path.dirname(gitDir))}: ${total} ref(s) do Git vazia(s) ou ilegível(is) removida(s), sobra de queda da máquina.`); }
    catch { /* log nunca derruba a preparação */ }
  }
  return total;
}

export { removerRefsQuebradas };
