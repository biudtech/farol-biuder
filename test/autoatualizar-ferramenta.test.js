// O autoatualizar.sh da hospedagem compartilhada (docs/exemplos) põe a main no ar, e a main pode
// trazer um pino novo da ferramenta da avaliação técnica (lib/technical-review/tool.json). A pasta
// da versão nova só existe depois do setup.js: em 14/12/2026 o pino subiu para a 0.19.0, a main
// entrou no ar sozinha e a avaliação técnica ficou "ausente" por dois dias, sem nenhuma regra
// avaliada. Estes casos rodam o script de verdade, com a main já no ar, e um `node` de mentira
// que só anota a chamada do setup.js. O pino que chega com uma troca de versão passa por este
// mesmo caminho na rodada seguinte à troca, que aqui é simulada trocando o tool.json do clone.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { envGitLimpo } from './helpers/git-limpo.js';

const RAIZ = path.join(import.meta.dirname, '..');
const SCRIPT = path.join(RAIZ, 'docs', 'exemplos', 'autoatualizar.sh');
const PULA = process.platform === 'win32' ? 'o script é da hospedagem Linux' : false;
const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'farol-autoatualizar-ferramenta-'));
after(() => fs.rmSync(raiz, { recursive: true, force: true }));

let serie = 0;
const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { env: envGitLimpo({
  GIT_AUTHOR_NAME: 'teste', GIT_AUTHOR_EMAIL: 'teste@exemplo.com',
  GIT_COMMITTER_NAME: 'teste', GIT_COMMITTER_EMAIL: 'teste@exemplo.com' }), encoding: 'utf8' }).trim();

function pino(versao) {
  return `${JSON.stringify({ pacote: 'eng-behaviour', commit: 'a'.repeat(40), version: versao }, null, 2)}\n`;
}

// <base>/app é o clone com a main no ar; <base>/bin/node é o node de mentira; o cadastro mora no
// HOME do motor (<base>/dados). `saida` é o código com que o setup.js de mentira termina.
function montar({ cadastro = true } = {}) {
  const base = path.join(raiz, `caso-${++serie}`);
  const origem = path.join(base, 'origem.git');
  const app = path.join(base, 'app');
  fs.mkdirSync(path.join(base, 'bin'), { recursive: true });
  fs.mkdirSync(path.join(base, 'run'));
  fs.mkdirSync(path.join(base, 'log'));
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origem], { env: envGitLimpo() });
  execFileSync('git', ['clone', '-q', origem, app], { env: envGitLimpo() });
  fs.mkdirSync(path.join(app, 'lib', 'technical-review'), { recursive: true });
  fs.writeFileSync(path.join(app, 'lib', 'technical-review', 'tool.json'), pino('0.19.0'));
  git(app, 'add', '-A');
  git(app, 'commit', '-qm', 'pino 0.19.0');
  git(app, 'push', '-q', 'origin', 'HEAD:main');
  if (cadastro) {
    fs.mkdirSync(path.join(base, 'dados', '.farol', 'technical-review'), { recursive: true });
    fs.writeFileSync(path.join(base, 'dados', '.farol', 'technical-review', 'repositories.json'), '{}\n');
  }
  const chamadas = path.join(base, 'chamadas.txt');
  fs.writeFileSync(path.join(base, 'bin', 'node'),
    `#!/bin/sh\necho "$PWD|$HOME|$*" >>"${chamadas}"\nexit "$(cat "${path.join(base, 'saida')}" 2>/dev/null || echo 0)"\n`,
    { mode: 0o755 });
  return { base, app, chamadas };
}

function rodar({ base }) {
  const r = spawnSync('/bin/sh', [SCRIPT, '--agora'], {
    env: envGitLimpo({ FAROL_BASE: base, FAROL_DADOS: path.join(base, 'dados') }), encoding: 'utf8',
  });
  assert.equal(r.status, 0, r.stderr);
}

const chamadasDe = ({ chamadas }) => (fs.existsSync(chamadas) ? fs.readFileSync(chamadas, 'utf8').trim().split('\n') : []);
const logDe = ({ base }) => {
  const f = path.join(base, 'log', 'autoatualizar.log');
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
};
const envelhecer = (f) => { const t = new Date(Date.now() - 2 * 3600e3); fs.utimesSync(f, t, t); };

test('com a main no ar e o pino ainda não instalado, roda o setup.js no clone, com o HOME do motor', { skip: PULA }, () => {
  const caso = montar();
  rodar(caso);
  assert.deepEqual(chamadasDe(caso), [`${caso.app}|${path.join(caso.base, 'dados')}|lib/technical-review/setup.js`]);
  assert.match(logDe(caso), /ferramenta da avaliação técnica pronta \(eng-behaviour 0\.19\.0\)/);
});

test('pino já instalado não roda o setup.js de novo', { skip: PULA }, () => {
  const caso = montar();
  rodar(caso);
  rodar(caso);
  assert.equal(chamadasDe(caso).length, 1);
  assert.equal(logDe(caso).trim().split('\n').length, 1, 'uma linha no log, não uma por rodada');
});

test('pino novo no ar roda o setup.js outra vez', { skip: PULA }, () => {
  const caso = montar();
  rodar(caso);
  fs.writeFileSync(path.join(caso.app, 'lib', 'technical-review', 'tool.json'), pino('0.20.0'));
  rodar(caso);
  assert.equal(chamadasDe(caso).length, 2);
  assert.match(logDe(caso), /eng-behaviour 0\.20\.0/);
});

test('setup.js que falha anota ERRO e espera uma hora antes de tentar de novo', { skip: PULA }, () => {
  const caso = montar();
  fs.writeFileSync(path.join(caso.base, 'saida'), '2');
  rodar(caso);
  assert.match(logDe(caso), /ERRO a ferramenta da avaliação técnica \(eng-behaviour 0\.19\.0\) não instalou/);
  rodar(caso);
  assert.equal(chamadasDe(caso).length, 1, 'dentro da hora não tenta de novo');
  envelhecer(path.join(caso.base, 'run', 'ferramenta.espera'));
  rodar(caso);
  assert.equal(chamadasDe(caso).length, 2, 'passada a hora, tenta de novo');
  assert.equal(logDe(caso).match(/ERRO/g).length, 1, 'o ERRO sai uma vez por pino');
  envelhecer(path.join(caso.base, 'run', 'ferramenta.espera'));
  fs.writeFileSync(path.join(caso.base, 'saida'), '0');
  rodar(caso);
  assert.equal(chamadasDe(caso).length, 3);
  assert.equal(fs.existsSync(path.join(caso.base, 'run', 'ferramenta.espera')), false);
});

test('a espera de uma hora vale só para o pino que falhou', { skip: PULA }, () => {
  const caso = montar();
  fs.writeFileSync(path.join(caso.base, 'saida'), '2');
  rodar(caso);
  fs.writeFileSync(path.join(caso.app, 'lib', 'technical-review', 'tool.json'), pino('0.20.0'));
  fs.writeFileSync(path.join(caso.base, 'saida'), '0');
  rodar(caso);
  assert.equal(chamadasDe(caso).length, 2, 'o pino novo é tentado sem esperar a hora');
  assert.match(logDe(caso), /pronta \(eng-behaviour 0\.20\.0\)/);
});

test('sem o tool.json no clone, nada roda e nada sai no stderr', { skip: PULA }, () => {
  const caso = montar();
  fs.rmSync(path.join(caso.app, 'lib', 'technical-review', 'tool.json'));
  const r = spawnSync('/bin/sh', [SCRIPT, '--agora'], {
    env: envGitLimpo({ FAROL_BASE: caso.base, FAROL_DADOS: path.join(caso.base, 'dados') }), encoding: 'utf8',
  });
  assert.equal(r.status, 0);
  assert.equal(r.stderr, '');
  assert.deepEqual(chamadasDe(caso), []);
});

test('sem o cadastro de repositórios, a ferramenta não é instalada', { skip: PULA }, () => {
  const caso = montar({ cadastro: false });
  rodar(caso);
  assert.deepEqual(chamadasDe(caso), []);
  assert.equal(logDe(caso), '');
});
