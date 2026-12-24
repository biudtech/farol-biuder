// O aviso do GitHub (webhook): rota pública autenticada pela assinatura do corpo, que só
// serve de despertador. Nada do corpo vira decisão.
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';

process.env.FAROL_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'farol-webhook-'));
const mod = await import('../lib/engine/webhook-github.js');
const { receberWebhook, assinaturaConfere, arquivoDoSegredo, INTERVALO_MINIMO_MS, ESPERA_CURTA_MS, FOLGA_DO_RELOGIO_MS, CORPO_MAXIMO, cancelarCicloDoWebhook } = mod;
const { TEMPOS } = await import('../lib/constants.js');
const { STATE_DIR } = await import('../lib/paths.js');

after(() => { fs.rmSync(process.env.FAROL_HOME, { recursive: true, force: true }); });
beforeEach(() => gravarSegredo());

const SEGREDO = 's'.repeat(40);
const H1 = 'a'.repeat(40), H2 = 'b'.repeat(40);
const AGORA = 1_000_000;
fs.mkdirSync(STATE_DIR, { recursive: true });
const gravarSegredo = (secret = SEGREDO) => {
  fs.mkdirSync(path.dirname(arquivoDoSegredo()), { recursive: true });
  fs.writeFileSync(arquivoDoSegredo(), JSON.stringify({ secret }));
};
const assinar = (corpo, segredo = SEGREDO) => 'sha256=' + crypto.createHmac('sha256', segredo).update(corpo).digest('hex');
function pedido(corpo, cabecalhos = {}) {
  const req = Readable.from(corpo.length ? [Buffer.from(corpo)] : []);
  req.headers = { 'content-length': String(Buffer.byteLength(corpo)), ...cabecalhos };
  return req;
}
const aviso = (acao, extra = {}) => JSON.stringify({ action: acao, before: H1, repository: { full_name: 'acme/app' }, pull_request: { number: 7, head: { sha: H2 } }, ...extra });
// `economiaDeToken: true`: a espera de head quieto que o aviso agenda só vale com a economia
// ligada (24/12/2026); o estado desligado tem os casos próprios, mais abaixo.
function engine(config = { economiaDeToken: true }) {
  const e = { panorama: [{ key: 'Acme/App#7' }], headQuietoDesde: {}, ciclos: 0, config };
  e.checkNow = () => { e.ciclos += 1; };
  return e;
}
async function entregar(e, corpo, { evento = 'pull_request', assinatura = assinar(corpo), extra = {} } = {}) {
  const cab = { 'x-github-event': evento, ...extra };
  if (assinatura !== null) cab['x-hub-signature-256'] = assinatura;
  const r = await receberWebhook(e, pedido(corpo, cab), AGORA);
  const agendado = e.webhookCiclo ? e.webhookCiclo.em : null;
  e.pedidosVistos = [...(e.webhookPedidos || [])].sort((a, b) => a - b);
  cancelarCicloDoWebhook(e);
  return { ...r, agendado };
}

test('sem o arquivo do segredo, ou com segredo curto, a rota não existe', async () => {
  const e = engine();
  const corpo = aviso('synchronize');
  fs.rmSync(arquivoDoSegredo(), { force: true });
  assert.equal((await entregar(e, corpo)).status, 404);
  gravarSegredo('curto');
  assert.equal((await entregar(e, corpo, { assinatura: assinar(corpo, 'curto') })).status, 404);
  fs.writeFileSync(arquivoDoSegredo(), '{quebrado');
  assert.equal((await entregar(e, corpo)).status, 404);
  assert.deepEqual(e.headQuietoDesde, {});
});

test('assinatura ausente, torta ou de outro segredo recusa sem tocar no motor', async () => {
  gravarSegredo();
  const corpo = aviso('synchronize');
  for (const assinatura of [null, '', 'sha256=', 'sha1=' + 'a'.repeat(40), 'sha256=' + 'a'.repeat(64), assinar(corpo, 'x'.repeat(40)), assinar(corpo + ' '), assinar(corpo).toUpperCase()]) {
    const e = engine();
    const r = await entregar(e, corpo, { assinatura });
    assert.deepEqual([r.status, r.body, r.agendado, e.headQuietoDesde, e.ciclos], [401, { error: 'unauthorized' }, null, {}, 0], String(assinatura));
  }
  assert.equal(assinaturaConfere('', Buffer.from('x'), assinar('x', '')), false);
});

test('pedido com Origin ou cookie é recusado mesmo assinado', async () => {
  const corpo = aviso('synchronize');
  for (const extra of [{ origin: 'https://farol.biud.com.br' }, { cookie: 'a=b' }]) {
    const e = engine();
    const r = await entregar(e, corpo, { extra });
    assert.deepEqual([r.status, r.agendado, e.headQuietoDesde], [401, null, {}]);
  }
});

test('corpo acima do teto responde 413, pelo tamanho declarado e pelo lido', async () => {
  const e = engine();
  const grande = 'x'.repeat(CORPO_MAXIMO + 1);
  assert.equal((await entregar(e, grande)).status, 413);
  const req = pedido(grande, { 'x-github-event': 'pull_request', 'x-hub-signature-256': assinar(grande) });
  delete req.headers['content-length'];
  assert.equal((await receberWebhook(e, req, AGORA)).status, 413);
  assert.equal(e.webhookCiclo ?? null, null);
});

test('commit novo num PR do panorama carimba o relógio na hora do aviso e agenda o ciclo para o fim da espera', async () => {
  const e = engine();
  const r = await entregar(e, aviso('synchronize'));
  assert.deepEqual([r.status, r.body], [200, { ok: true }]);
  // a key é a do panorama, não a grafia do aviso
  assert.deepEqual(e.headQuietoDesde, { 'Acme/App#7': { head: H2, at: AGORA } });
  assert.equal(r.agendado, AGORA + TEMPOS.HEAD_QUIETO_MS + FOLGA_DO_RELOGIO_MS);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(STATE_DIR, 'head-quieto.json'), 'utf8')), e.headQuietoDesde);
  assert.equal(e.ciclos, 0, 'o aviso nunca roda o ciclo na hora');
});

test('economia desligada: commit novo carimba o relógio e o ciclo sai em seguida, sem a espera de head quieto', async () => {
  for (const config of [{ economiaDeToken: false }, {}, undefined]) {
    const e = engine(config);
    if (config === undefined) delete e.config;
    const r = await entregar(e, aviso('synchronize'));
    assert.deepEqual([r.status, r.body], [200, { ok: true }]);
    assert.deepEqual(e.headQuietoDesde, { 'Acme/App#7': { head: H2, at: AGORA } }, 'o carimbo segue: o ciclo confere o head por ele');
    assert.equal(r.agendado, AGORA + ESPERA_CURTA_MS);
    // a segunda tentativa cobre o ciclo que ainda leu o head anterior no GitHub
    assert.deepEqual(e.pedidosVistos, [AGORA + ESPERA_CURTA_MS, AGORA + ESPERA_CURTA_MS + INTERVALO_MINIMO_MS]);
    assert.equal(e.ciclos, 0, 'o aviso nunca roda o ciclo na hora');
  }
});

test('economia desligada: aviso repetido do mesmo head não mexe no carimbo e só adianta o ciclo', async () => {
  const e = engine({ economiaDeToken: false });
  e.headQuietoDesde['Acme/App#7'] = { head: H2, at: AGORA - 200000 };
  const r = await entregar(e, aviso('synchronize'));
  assert.equal(e.headQuietoDesde['Acme/App#7'].at, AGORA - 200000);
  assert.equal(r.agendado, AGORA + ESPERA_CURTA_MS);
});

test('aviso repetido do mesmo head não reinicia o relógio que o ciclo já carimbou', async () => {
  const e = engine();
  e.headQuietoDesde['Acme/App#7'] = { head: H2, at: AGORA - 200000 };
  const r = await entregar(e, aviso('synchronize'));
  assert.equal(e.headQuietoDesde['Acme/App#7'].at, AGORA - 200000);
  assert.equal(r.agendado, AGORA - 200000 + TEMPOS.HEAD_QUIETO_MS + FOLGA_DO_RELOGIO_MS);
});

test('commit novo em PR fora do panorama, ou sem head legível, só adianta o ciclo', async () => {
  for (const corpo of [aviso('synchronize', { repository: { full_name: 'acme/outro' } }), aviso('synchronize', { pull_request: { number: 7, head: { sha: 'zz' } } })]) {
    const e = engine();
    const r = await entregar(e, corpo);
    assert.deepEqual([r.status, e.headQuietoDesde, r.agendado], [200, {}, AGORA + ESPERA_CURTA_MS]);
  }
});

test('PR aberto, reaberto, pronto ou com revisão pedida adianta o ciclo; outra ação não faz nada', async () => {
  for (const acao of ['opened', 'reopened', 'ready_for_review', 'review_requested']) {
    const e = engine();
    assert.equal((await entregar(e, aviso(acao))).agendado, AGORA + ESPERA_CURTA_MS, acao);
    // a segunda tentativa cobre o atraso do índice da busca do GitHub
    assert.deepEqual(e.pedidosVistos, [AGORA + ESPERA_CURTA_MS, AGORA + ESPERA_CURTA_MS + INTERVALO_MINIMO_MS], acao);
  }
  for (const acao of ['closed', 'edited', 'labeled', 'assigned', 'constructor', '__proto__']) {
    const e = engine();
    const r = await entregar(e, aviso(acao));
    assert.deepEqual([r.status, r.agendado, e.headQuietoDesde], [200, null, {}], acao);
  }
});

test('ping, outro evento e corpo sem forma de PR respondem 200 sem efeito', async () => {
  const casos = [
    [aviso('synchronize'), 'ping'], [aviso('synchronize'), 'push'], [aviso('synchronize'), ''], [aviso('synchronize'), 'PULL_REQUEST'],
    ['não é json', 'pull_request'], ['null', 'pull_request'], ['[]', 'pull_request'], ['', 'pull_request'],
    [aviso('synchronize', { repository: { full_name: '../../etc' } }), 'pull_request'],
    [aviso('synchronize', { repository: { full_name: 'acme/app#7' } }), 'pull_request'],
    [aviso('synchronize', { pull_request: { number: '7', head: { sha: H2 } } }), 'pull_request'],
    [aviso('synchronize', { pull_request: { number: -1, head: { sha: H2 } } }), 'pull_request'],
    [aviso('synchronize', { action: 7 }), 'pull_request'],
  ];
  for (const [corpo, evento] of casos) {
    const e = engine();
    const r = await entregar(e, corpo, { evento });
    assert.deepEqual([r.status, r.agendado, e.headQuietoDesde, e.ciclos], [200, null, {}, 0], `${evento}: ${corpo.slice(0, 60)}`);
  }
});

test('os ciclos puxados pelo aviso respeitam o intervalo mínimo e fica só o pedido mais cedo', async () => {
  const e = engine();
  e.webhookUltimoCiclo = AGORA - 1000;
  assert.equal((await entregar(e, aviso('opened'))).agendado, AGORA - 1000 + INTERVALO_MINIMO_MS);
  // o timer fica no pedido mais cedo, e o mais tarde continua na fila
  const f = engine();
  mod.agendarCiclo(f, AGORA + 400000, AGORA);
  mod.agendarCiclo(f, AGORA + 10000, AGORA);
  assert.equal(f.webhookCiclo.em, AGORA + 10000);
  mod.agendarCiclo(f, AGORA + 900000, AGORA);
  mod.agendarCiclo(f, AGORA + 10400, AGORA); // colado no de 10 s: o mesmo ciclo
  assert.equal(f.webhookCiclo.em, AGORA + 10000);
  assert.deepEqual(f.webhookPedidos.slice().sort((a, b) => a - b), [AGORA + 10000, AGORA + 400000, AGORA + 900000]);
  for (let i = 0; i < 200; i++) mod.agendarCiclo(f, AGORA + 2_000_000 + i * 5000, AGORA);
  assert.equal(f.webhookPedidos.length, 64, 'tempestade de avisos não cresce sem teto');
  cancelarCicloDoWebhook(f);
  assert.deepEqual(f.webhookPedidos, []);
});

test('o ciclo agendado roda uma vez, na hora, e registra quando rodou', async () => {
  const e = engine();
  mod.agendarCiclo(e, Date.now() + 20);
  await new Promise(r => setTimeout(r, 120));
  assert.equal(e.ciclos, 1);
  assert.equal(e.webhookCiclo, null);
  assert.ok(Date.now() - e.webhookUltimoCiclo < 5000);
});

test('o fim da espera de um commit continua agendado depois que outro aviso adianta um ciclo', async () => {
  const e = engine();
  await receberWebhook(e, pedido(aviso('synchronize'), { 'x-github-event': 'pull_request', 'x-hub-signature-256': assinar(aviso('synchronize')) }), AGORA);
  const outro = aviso('review_requested');
  await receberWebhook(e, pedido(outro, { 'x-github-event': 'pull_request', 'x-hub-signature-256': assinar(outro) }), AGORA + 3000);
  assert.equal(e.webhookCiclo.em, AGORA + 3000 + ESPERA_CURTA_MS);
  assert.deepEqual(e.webhookPedidos.slice().sort((a, b) => a - b), [AGORA + 3000 + ESPERA_CURTA_MS, AGORA + 3000 + ESPERA_CURTA_MS + INTERVALO_MINIMO_MS, AGORA + TEMPOS.HEAD_QUIETO_MS + FOLGA_DO_RELOGIO_MS]);
  cancelarCicloDoWebhook(e);
});

test('disparo com ciclo em curso não consome o pedido: tenta de novo logo depois', async () => {
  const e = engine();
  e.checking = true;
  mod.agendarCiclo(e, Date.now() + 10);
  await new Promise(r => setTimeout(r, 80));
  assert.equal(e.ciclos, 0);
  assert.equal(e.webhookUltimoCiclo, undefined);
  assert.equal(e.webhookPedidos.length, 1);
  assert.ok(e.webhookCiclo && e.webhookCiclo.em > Date.now(), 'rearmado');
  cancelarCicloDoWebhook(e);
});

test('aviso atrasado ou reentregue de commit antigo não reinicia a espera do head mais novo', async () => {
  const H3 = 'c'.repeat(40);
  const e = engine();
  e.headQuietoDesde['Acme/App#7'] = { head: H3, at: AGORA - 1000 };
  // o aviso é do push H1 -> H2, mas o motor já viu H3
  const r = await entregar(e, aviso('synchronize'));
  assert.deepEqual(e.headQuietoDesde['Acme/App#7'], { head: H3, at: AGORA - 1000 });
  assert.equal(r.agendado, AGORA + ESPERA_CURTA_MS);
  // o que sucede o head visto carimba
  const f = engine();
  f.headQuietoDesde['Acme/App#7'] = { head: H1, at: AGORA - 900000 };
  await entregar(f, aviso('synchronize'));
  assert.deepEqual(f.headQuietoDesde['Acme/App#7'], { head: H2, at: AGORA });
});

test('commit novo apaga a leitura guardada do PR, para o ciclo reler o head no GitHub', async () => {
  const e = engine();
  e.leiturasPorMudanca = new Map([['stale', new Map([['Acme/App#7', { versao: 'v', valor: { head: H1 } }], ['Acme/App#8', { versao: 'v', valor: {} }]])]]);
  await entregar(e, aviso('synchronize'));
  assert.deepEqual([...e.leiturasPorMudanca.get('stale').keys()], ['Acme/App#8']);
});
