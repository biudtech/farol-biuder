// @vitest-environment jsdom
import { getNonce } from 'get-nonce';
import { describe, expect, it } from 'vitest';
import { repassarNonceDosEstilos } from './nonce-dos-estilos';

describe('o nonce dos estilos do Design System', () => {
  it('sem script com nonce na página, não repassa nada', () => {
    expect(repassarNonceDosEstilos(document)).toBeNull();
    expect(repassarNonceDosEstilos(undefined)).toBeNull();
  });

  it('repassa o nonce do script da página a quem cria <style> no navegador', () => {
    const script = document.createElement('script');
    script.nonce = 'bm9uY2UtZGUtdGVzdGU=';
    document.head.append(script);
    expect(repassarNonceDosEstilos(document)).toBe('bm9uY2UtZGUtdGVzdGU=');
    expect(getNonce()).toBe('bm9uY2UtZGUtdGVzdGU=');
    script.remove();
  });
});

// O repasse só vale se o módulo for carregado pela porta de entrada do front, antes de qualquer
// diálogo: é o import em Aplicacao.tsx que o põe no bundle.
describe('a porta de entrada', () => {
  it('carrega o repasse do nonce', async () => {
    const { readFileSync } = await import('node:fs');
    const path = await import('node:path');
    const aplicacao = readFileSync(path.resolve(__dirname, '../componentes/Aplicacao.tsx'), 'utf8');
    expect(aplicacao).toMatch(/^import '@\/seguranca\/nonce-dos-estilos';$/m);
  });
});
