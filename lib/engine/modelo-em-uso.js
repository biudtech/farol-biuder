// O modelo exato em uso (23/12/2026). Pedido do dono: "precisamos deixar disponível qual é o
// modelo exato sendo usado".
//
// A seleção da config diz o que se PEDE ao Claude Code; quando ela é um apelido de família
// (`opus`), quem resolve a versão é o CLI, e a tela só sabia dizer "a versão exata é a do Claude
// Code instalado". O que rodou de fato o motor já mede: o evento system/init do stream traz o id
// do modelo, e o registro de consumo guarda o rótulo dele (`model`) e a conta por modelo da
// sessão (`modelUsage`, com o id como chave). Aqui se lê isso de volta: a sessão de REVISÃO
// concluída mais recente entre as recentes do diário, com o rótulo, o id e a hora.
//
// O id é a chave de `modelUsage` cujo rótulo é o da sessão: a conta por modelo cobre a árvore
// inteira (os subagentes podem rodar em outro modelo), e o `model` é o do coordenador. Registro
// antigo sem a conta por modelo sai só com o rótulo. Só leitura, só para a tela: não entra em
// gate, fila nem postagem.
import { modelLabel } from '../format.js';

// o mesmo formato do nome completo que a config aceita: o id vai para a tela, e nada mais passa
const ID_DE_MODELO = /^claude-[a-z0-9]+(?:-[a-z0-9]+)*$/;
const cache = new WeakMap();

function revisaoConcluida(s) {
  return !!s && s.kind === 'review' && s.status === 'ok' && (!s.provider || s.provider === 'claude')
    && typeof s.model === 'string' && !!s.model && s.model !== 'desconhecido';
}

function idDaSessao(s) {
  const ids = s.modelUsage && typeof s.modelUsage === 'object' ? Object.keys(s.modelUsage) : [];
  return ids.find((id) => ID_DE_MODELO.test(id) && modelLabel(id) === s.model) || '';
}

// `sessoes`: as recentes do diário, a mais nova primeiro (recentSessions de usageSummary). O
// resultado fica guardado por lista: o resumo do consumo só troca a lista quando o diário muda.
function modeloEmUso(sessoes) {
  if (!Array.isArray(sessoes)) return null;
  if (cache.has(sessoes)) return cache.get(sessoes);
  const s = sessoes.find(revisaoConcluida);
  const valor = s ? { id: idDaSessao(s), rotulo: s.model, em: Number(s.at) || 0 } : null;
  cache.set(sessoes, valor);
  return valor;
}

export default { modeloEmUso };
export { modeloEmUso };
