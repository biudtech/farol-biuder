// Adicionar um perfil de assinatura do Claude pela tela (pedido do dono de 28/12/2026).
//
// A rota POST /api/claude/profile-add só ACRESCENTA. Do corpo sai o nome e mais nada: o id nasce
// aqui, o tipo é sempre assinatura, a pasta é a do próprio perfil sob o HOME do Farol
// (lib/engine/pasta-do-perfil.js) e o perfil entra por último, sem mexer no padrão. A gravação
// parte da lista que o motor tem em memória (com a chave e a pasta de cada perfil), nunca de uma
// lista vinda da tela: por este caminho não há como perder nem trocar um perfil que já existe.
// O login vem depois, pelo fluxo de sempre (lib/engine/login-web.js), que é quem cria a pasta.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { pastaDoPerfil } from './pasta-do-perfil.js';
import { configParaFora } from './chave-do-perfil.js';

const TETO_DO_NOME = 40;
const TETO_DE_PERFIS = 12;
const TENTATIVAS_DE_ID = 20;

const recusa = (code, erro) => ({ ok: false, code, erro });
const temControle = (texto) => [...texto].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127);
const nomeDe = (perfil) => String((perfil && (perfil.label || perfil.id)) || '').toLowerCase();

// O nome como será gravado, ou a recusa. O caractere de controle é conferido antes de os espaços
// serem colapsados, para a quebra de linha não virar espaço e passar.
function nomeOuRecusa(body, atuais) {
  const bruto = body && typeof body.label === 'string' ? body.label.trim() : '';
  if (!bruto) return recusa('nome_vazio', 'Dê um nome ao perfil.');
  if (temControle(bruto)) return recusa('nome_invalido', 'O nome do perfil tem um caractere que não pode ser usado.');
  const nome = bruto.replace(/\s+/g, ' ');
  if (nome.length > TETO_DO_NOME) return recusa('nome_longo', `O nome do perfil passa de ${TETO_DO_NOME} caracteres.`);
  if (atuais.some((p) => nomeDe(p) === nome.toLowerCase())) return recusa('nome_repetido', 'Já existe um perfil com esse nome.');
  if (atuais.length >= TETO_DE_PERFIS) return recusa('limite_de_perfis', `O motor guarda no máximo ${TETO_DE_PERFIS} perfis.`);
  return nome;
}

// Id que não está na lista nem tem pasta em disco: a pasta órfã de um perfil removido guarda o
// login antigo, e o perfil novo o herdaria sem ninguém ter feito login nele.
function idLivre(atuais, sortear) {
  for (let i = 0; i < TENTATIVAS_DE_ID; i++) {
    const id = `perfil-${sortear()}`;
    const pasta = pastaDoPerfil({ kind: 'dir', id });
    if (pasta && !atuais.some((p) => p && p.id === id) && !fs.existsSync(pasta)) return id;
  }
  return '';
}

/** Acrescenta o perfil e devolve o que POST /api/settings devolve, mais o `id`; ou a recusa. */
function adicionarPerfil(engine, body, origem, sortear = () => crypto.randomBytes(4).toString('hex')) {
  const atuais = Array.isArray(engine.config.claudeProfiles) ? engine.config.claudeProfiles : [];
  const nome = nomeOuRecusa(body, atuais);
  if (typeof nome !== 'string') return nome;
  const id = idLivre(atuais, sortear);
  const naoGravado = recusa('nao_gravado', 'O motor não conseguiu gravar o perfil. Tente de novo.');
  if (!id) return naoGravado;
  const r = engine.updateSettings({ claudeProfiles: [...atuais, { id, label: nome, kind: 'dir', dir: '' }] }, origem);
  if (!engine.config.claudeProfiles.some((p) => p && p.id === id)) return naoGravado;
  engine.log('INFO', `perfil do Claude "${nome}" (${id}) adicionado pela tela; falta o login`);
  return { ...r, id, config: configParaFora(engine.config) };
}

export default adicionarPerfil;
export { adicionarPerfil, TETO_DO_NOME, TETO_DE_PERFIS };
