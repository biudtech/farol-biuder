// PR em conflito com a base não abre sessão automática (C2): o gate lê `mergeable` uma vez
// por mudança do PR, só CONFLICTING segura, falta de dado nunca segura e o clique atravessa.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { seguraPorConflito, limparConflito, marcarConflito, marcaSegura: marcaSeguraDireta, marcasParaFora } = await import('../lib/engine/espera-conflito.js');

const PR = { key: 'acme/api#7', url: 'https://github.com/acme/api/pull/7', updatedAt: '2026-11-05T10:00:00Z', headSha: 'h1' };
// A espera só vale com a economia de token ligada (24/12/2026): o fake nasce com ela ligada, e
// os casos da economia desligada ficam no fim do arquivo.
const fake = (config = { economiaDeToken: true }) => { const toasts = []; return { config, toasts, emit: (n, p) => { if (n === 'toast') toasts.push(p); } }; };
const leitor = (...vals) => { const f = async () => { f.n++; return vals.length > 1 ? vals.shift() : vals[0]; }; f.n = 0; return f; };

test('CONFLICTING segura, UNKNOWN e null não seguram, MERGEABLE limpa a marca', async () => {
  const e = fake();
  assert.equal(await seguraPorConflito(e, PR, { agora: 5, ler: leitor('CONFLICTING') }), true);
  assert.deepEqual(e.esperaConflito[PR.key], { at: 5, head: 'h1', updatedAt: PR.updatedAt });
  for (const v of ['UNKNOWN', null]) {
    const e2 = fake();
    assert.equal(await seguraPorConflito(e2, PR, { agora: 1, ler: leitor(v) }), false);
    assert.equal(e2.esperaConflito?.[PR.key], undefined);
  }
  assert.equal(await seguraPorConflito(e, { ...PR, updatedAt: 'novo' }, { agora: 9, ler: leitor('MERGEABLE') }), false);
  assert.equal(e.esperaConflito[PR.key], undefined);
});

test('a leitura é reaproveitada enquanto o updatedAt não muda', async () => {
  const e = fake(); const ler = leitor('CONFLICTING');
  for (let i = 0; i < 3; i++) assert.equal(await seguraPorConflito(e, PR, { agora: i, ler }), true);
  assert.equal(ler.n, 1);
  await seguraPorConflito(e, { ...PR, updatedAt: 'outro' }, { agora: 4, ler });
  assert.equal(ler.n, 2);
});

// Item sem updatedAt (prFromUrl: admin, comando, distribuição) casaria undefined === undefined, e um
// CONFLICTING ficaria cacheado e segurando sem fim. Sem updatedAt: relê a cada vez e não grava marca.
test('sem updatedAt, a leitura não é cacheada nem vira marca; segura só pela leitura do ciclo', async () => {
  const e = fake(); const ler = leitor('CONFLICTING', 'MERGEABLE');
  const semData = { ...PR, updatedAt: undefined };
  assert.equal(await seguraPorConflito(e, semData, { agora: 1, ler }), true);
  assert.equal(e.esperaConflito?.[PR.key], undefined, 'sem updatedAt a marca não teria como caducar');
  assert.equal(e.toasts.length, 1, 'o aviso sai mesmo sem a marca');
  assert.equal(await seguraPorConflito(e, semData, { agora: 2, ler }), false, 'relê e segue o GitHub');
  assert.equal(ler.n, 2);
});

test('marca gravada sem updatedAt nunca segura pela trava síncrona', async () => {
  const { marcaSegura } = await import('../lib/engine/espera-conflito.js');
  const e = fake();
  marcarConflito(e, PR.key, 'h1', 1, '');
  assert.equal(marcaSegura(e, { ...PR, updatedAt: undefined }), false);
});

test('toast sai uma vez por PR e head', async () => {
  const e = fake(); const ler = leitor('CONFLICTING');
  await seguraPorConflito(e, PR, { agora: 1, ler });
  await seguraPorConflito(e, { ...PR, updatedAt: 'x' }, { agora: 2, ler });
  assert.equal(e.toasts.length, 1);
  assert.match(e.toasts[0].text, /^⏸ acme\/api#7: em conflito com a base; a revisão automática abre quando o conflito for resolvido\.$/);
  await seguraPorConflito(e, { ...PR, updatedAt: 'y', headSha: 'h2' }, { agora: 3, ler });
  assert.equal(e.toasts.length, 2);
});

test('clique manual atravessa e a chave em false desliga', async () => {
  const ler = leitor('CONFLICTING');
  assert.equal(await seguraPorConflito(fake(), { ...PR, manual: true }, { agora: 1, ler }), false);
  assert.equal(await seguraPorConflito(fake({ economiaDeToken: true, aguardarMergeavelParaRevisar: false }), PR, { agora: 1, ler }), false);
  assert.equal(ler.n, 0);
});

test('marcar e limpar são a via da tarefa seguinte', () => {
  const e = fake();
  marcarConflito(e, PR.key, 'h1', 3, 'u1');
  assert.deepEqual(e.esperaConflito[PR.key], { at: 3, head: 'h1', updatedAt: 'u1' });
  limparConflito(e, PR.key);
  assert.equal(e.esperaConflito[PR.key], undefined);
});

// Economia de token (24/12/2026, pedido do dono): em período de adaptação o Farol não segura a
// revisão do PR em conflito. Desligada é o padrão: chave ausente, false ou valor torto.
test('economia desligada: CONFLICTING não segura, não marca, não avisa e nem lê o GitHub', async () => {
  for (const config of [{}, { economiaDeToken: false }, { economiaDeToken: 'true' }, { economiaDeToken: 1 }]) {
    const e = fake(config); const ler = leitor('CONFLICTING');
    assert.equal(await seguraPorConflito(e, PR, { agora: 1, ler }), false, JSON.stringify(config));
    assert.equal(e.esperaConflito?.[PR.key], undefined);
    assert.deepEqual(e.toasts, []);
    assert.equal(ler.n, 0, 'sem a espera não há por que gastar a leitura');
  }
});

test('economia ligada: CONFLICTING segura e marca como sempre', async () => {
  const e = fake({ economiaDeToken: true });
  assert.equal(await seguraPorConflito(e, PR, { agora: 7, ler: leitor('CONFLICTING') }), true);
  assert.deepEqual(e.esperaConflito[PR.key], { at: 7, head: 'h1', updatedAt: PR.updatedAt });
  assert.equal(marcaSeguraDireta(e, PR), true);
  assert.deepEqual(marcasParaFora(e), { [PR.key]: { at: 7, head: 'h1', updatedAt: PR.updatedAt } });
});

test('marca antiga com a economia desligada não segura nem vai ao snapshot, e volta a valer ligando', async () => {
  const e = fake({ economiaDeToken: true });
  await seguraPorConflito(e, PR, { agora: 7, ler: leitor('CONFLICTING') });
  e.config = { economiaDeToken: false };
  assert.equal(marcaSeguraDireta(e, PR), false, 'a trava síncrona (round e lote) não segura');
  assert.deepEqual(marcasParaFora(e), {}, 'o Radar não mostra a espera de uma trava desligada');
  e.config = { economiaDeToken: true };
  assert.equal(marcaSeguraDireta(e, PR), true);
  e.config = { economiaDeToken: true, aguardarMergeavelParaRevisar: false };
  assert.equal(marcaSeguraDireta(e, PR), false, 'a chave só de arquivo segue desligando a espera');
  // a nota do conflito no snapshot só a economia esconde: com ela ligada a marca que o desfecho
  // da revisão grava segue indo ao Radar, como ia antes de 24/12/2026
  assert.deepEqual(marcasParaFora(e), { [PR.key]: { at: 7, head: 'h1', updatedAt: PR.updatedAt } });
  e.config = { economiaDeToken: false, aguardarMergeavelParaRevisar: false };
  assert.deepEqual(marcasParaFora(e), {});
});
