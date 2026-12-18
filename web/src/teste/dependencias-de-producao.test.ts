// O servidor da hospedagem instala só as dependências de produção (`npm ci --omit=dev`,
// docs/exemplos/autoatualizar.sh) e não tem token do GitHub Packages. Por isso nada do registro
// privado pode ser dependência de produção, nem direta nem trazida por uma delas: o Design System
// (@biudtech/ui) e os ícones entram no build pelo Next e ficam em devDependencies.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const RAIZ = path.resolve(__dirname, '../..');
const pacote = JSON.parse(readFileSync(path.join(RAIZ, 'package.json'), 'utf8')) as { dependencies: Record<string, string>; devDependencies: Record<string, string> };
const trava = JSON.parse(readFileSync(path.join(RAIZ, 'package-lock.json'), 'utf8')) as { packages: Record<string, { dev?: boolean; resolved?: string }> };

describe('as dependências de produção do front', () => {
  it('são só o Next e o React: o Design System e os ícones entram pelo build', () => {
    expect(Object.keys(pacote.dependencies).sort()).toEqual(['next', 'react', 'react-dom']);
    expect(Object.keys(pacote.devDependencies)).toEqual(expect.arrayContaining(['@biudtech/ui', 'lucide-react']));
  });

  it('vêm todas do registro público: o que vem de outro registro é só de desenvolvimento', () => {
    const deFora = Object.entries(trava.packages).filter(([nome, p]) => nome !== '' && p.resolved !== undefined && !p.resolved.startsWith('https://registry.npmjs.org/'));
    expect(deFora.map(([nome]) => nome)).toEqual(['node_modules/@biudtech/ui']);
    for (const [nome, p] of deFora) expect(p.dev, `${nome} não pode ser dependência de produção`).toBe(true);
  });

  it('o .npmrc não guarda token: só lê a variável do ambiente', () => {
    const npmrc = readFileSync(path.join(RAIZ, '.npmrc'), 'utf8');
    expect(npmrc.trim().split('\n').map((l) => l.trim())).toEqual(['@biudtech:registry=https://npm.pkg.github.com', '//npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}']);
  });
});
