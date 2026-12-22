// Quem mais está revisando o PR (a label `<login>:revisando` das outras contas). O que dá pra
// provar sem rede é o que importa aqui: a leitura dos sinais é PURA, síncrona e sem IO.
// Até 22/12/2026 este arquivo provava também o "UM Farol por PR" (v2.51.0): a label de outra
// conta fazia o Farol sair de cena de forma durável, com caducidade. A decisão do dono daquele
// dia tirou a regra (o Farol desconsidera a revisão de terceiros), e a lista ficou só como
// informação para a tela. A regra nova é provada em test/revisao-independente-de-terceiros.test.js.
import os from 'node:os';
import path from 'node:path';
// ISOLAMENTO: o paths.js resolve STATE_DIR na hora do import. Sem fixar o FAROL_HOME antes, um
// módulo que grave estado escreveria na instalação REAL (achado em 20/08/2026).
process.env.FAROL_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'farol-test-skip-'));

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const skip = await import('../lib/engine/skip-review.js');
const { TEMPOS } = await import('../lib/constants.js');
const { revisandoPorOutros, outrosRevisando } = skip;

const TTL = TEMPOS.SINAL_REVISAO_TTL_MS;

/* ---------- leitura das labels (PURA) ---------- */

// Os `await` de topo vêm ANTES do primeiro caso: com `--test-force-exit`, o processo
// encerra quando os casos já registrados terminam, e um `await` que só volta depois
// disso deixa os casos seguintes CANCELADOS, numa rodada que ainda diz "0 falhas".

test('revisandoPorOutros: acha a label de outra pessoa', () => {
  assert.deepEqual(revisandoPorOutros(['revisor-dev:revisando'], 'contabiuder'), ['revisor-dev']);
});

test('revisandoPorOutros: a MINHA própria label não me barra, mesmo com outra caixa', () => {
  assert.deepEqual(revisandoPorOutros(['contabiuder:revisando'], 'contabiuder'), []);
  assert.deepEqual(revisandoPorOutros(['ContaBiuder:revisando'], 'contabiuder'), []);
});

// regra explícita do dono: review de ferramenta não substitui olho humano
test('revisandoPorOutros: acrity NUNCA entra na conta', () => {
  assert.deepEqual(revisandoPorOutros(['acrity:revisando'], 'eu'), []);
  assert.deepEqual(revisandoPorOutros(['acrity:revisando', 'ana:revisando'], 'eu'), ['ana']);
});

/* ehFerramenta: as DUAS grafias da mesma ferramenta têm que se encontrar. O
   prefixo da label é `acrity`; o login na API de reviews é
   `acrity-advesarial-code-review[bot]`. Confundir os dois custou a revisão
   automática de um PR inteiro do time (biudtech/engine-ai#108, 29/08/2026). */
test('ehFerramenta: reconhece a ferramenta pelas três provas', () => {
  const { ehFerramenta } = skip;
  assert.equal(ehFerramenta('acrity'), true, 'o nome cru da lista');
  assert.equal(ehFerramenta('acrity-advesarial-code-review[bot]'), true, 'o login REAL da API');
  assert.equal(ehFerramenta('acrity-advesarial-code-review'), true, 'o mesmo login sem o sufixo');
  assert.equal(ehFerramenta('ACRITY-Advesarial-Code-Review[BOT]'), true, 'caixa não importa');
  assert.equal(ehFerramenta('coderabbitai[bot]'), true, 'qualquer bot, sem estar em lista');
  assert.equal(ehFerramenta('alguem', 'Bot'), true, 'o type da API basta sozinho');
});

test('ehFerramenta: gente continua sendo gente', () => {
  const { ehFerramenta } = skip;
  assert.equal(ehFerramenta('Alexpraxedes'), false);
  assert.equal(ehFerramenta('contabiuder', 'User'), false);
  assert.equal(ehFerramenta('acrityana'), false, 'prefixo sem hífen não é a ferramenta');
  assert.equal(ehFerramenta(''), false);
  assert.equal(ehFerramenta(null), false);
});

/* LABEL ÓRFÃ (bug de campo relatado em 29/08/2026: "o Farol tem pulado review
   sem nunca ninguém estar analisando o PR"). A label `<conta>:revisando` é
   aplicada no início da sessão e removida no finally, mas o finally não roda
   quando o app morre no meio (o farol.log desta máquina tem 3 quedas de
   renderer em 3 dias, além dos reinícios do auto-update), e a remoção também
   pode falhar por rede (WARN `label ... não saiu de ...` observado em
   biud-esg#260). Label presa não tem relógio nenhum: as REFS da v2.53.9 já
   caducavam em 1h (sinalVivo), a label não caducava NUNCA, então um Farol morto
   calava a frota inteira naquele PR pra sempre. O relógio é local e honesto: há
   quanto tempo ESTE Farol vê a mesma label. Falta de carimbo = label nova = vale,
   então o gate nunca fica mais permissivo do que era na primeira observação. */
test('revisandoPorOutros: label vista há mais que o TTL é órfã e sai da lista', () => {
  const agora = 1_000_000_000;
  const vistas = { ana: agora - TTL - 1 };
  assert.deepEqual(revisandoPorOutros(['ana:revisando'], 'eu', vistas, agora, TTL), []);
});

test('revisandoPorOutros: label vista há POUCO continua na lista', () => {
  const agora = 1_000_000_000;
  const vistas = { ana: agora - 60_000 };
  assert.deepEqual(revisandoPorOutros(['ana:revisando'], 'eu', vistas, agora, TTL), ['ana']);
});

test('revisandoPorOutros: sem carimbo a label vale', () => {
  const agora = 1_000_000_000;
  assert.deepEqual(revisandoPorOutros(['ana:revisando'], 'eu', {}, agora, TTL), ['ana']);
  assert.deepEqual(revisandoPorOutros(['ana:revisando'], 'eu'), ['ana'], 'chamada antiga, sem relógio, segue igual');
});

test('marcarLabelsVistas: carimba na primeira vez e PRESERVA o carimbo depois', () => {
  const e = { labelVistaDesde: {}, accountForPr: () => 'eu', saveLabelVistaDesde: () => {} };
  const pano = [{ key: 'o/r#1', labels: ['ana:revisando'] }];
  skip.marcarLabelsVistas(e, pano, 1000);
  assert.deepEqual(e.labelVistaDesde['o/r#1'], { ana: 1000 });
  skip.marcarLabelsVistas(e, pano, 9000);
  assert.equal(e.labelVistaDesde['o/r#1'].ana, 1000, 'é isso que faz o tempo passar');
});

test('marcarLabelsVistas: label que saiu do PR perde o carimbo (sessão nova recomeça o relógio)', () => {
  const e = { labelVistaDesde: { 'o/r#1': { ana: 1000 } }, accountForPr: () => 'eu', saveLabelVistaDesde: () => {} };
  skip.marcarLabelsVistas(e, [{ key: 'o/r#1', labels: [] }], 9000);
  assert.equal(e.labelVistaDesde['o/r#1'], undefined);
});

test('marcarLabelsVistas: PR que saiu do panorama perde o carimbo', () => {
  const e = { labelVistaDesde: { 'o/r#9': { ana: 1000 } }, accountForPr: () => 'eu', saveLabelVistaDesde: () => {} };
  skip.marcarLabelsVistas(e, [{ key: 'o/r#1', labels: ['ana:revisando'] }], 9000);
  assert.equal(e.labelVistaDesde['o/r#9'], undefined);
});

test('revisandoPorOutros: label que não é de revisando é ignorada', () => {
  assert.deepEqual(revisandoPorOutros(['bug', 'acrity:approved', 'review:in-progress'], 'eu'), []);
});

test('revisandoPorOutros: várias pessoas saem sem repetição e em ordem estável', () => {
  assert.deepEqual(revisandoPorOutros(['zoe:revisando', 'ana:revisando', 'zoe:revisando'], 'eu'), ['ana', 'zoe']);
});

test('revisandoPorOutros: entrada torta nunca lança', () => {
  assert.deepEqual(revisandoPorOutros(null, 'eu'), []);
  assert.deepEqual(revisandoPorOutros('nao-e-array', 'eu'), []);
  assert.deepEqual(revisandoPorOutros([null, '', ':revisando'], 'eu'), []);
});

/* ---------- a leitura para a tela: síncrona, sem IO ---------- */

test('outrosRevisando: lê só o que os ciclos já trouxeram, nunca chama gh', () => {
  const engine = {
    accountForPr: () => 'eu',
    ghEnv: () => { throw new Error('a leitura não podia tocar o gh'); },
    tokenFor: () => { throw new Error('a leitura não podia perguntar token'); },
  };
  assert.deepEqual(outrosRevisando(engine, { labels: ['ana:revisando'] }), ['ana']);
  // PR de uma busca antiga (sem o campo labels) degrada pra "ninguém revisando"
  assert.deepEqual(outrosRevisando(engine, {}), []);
});
