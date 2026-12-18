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
