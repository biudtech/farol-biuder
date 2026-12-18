import { describe, expect, it } from 'vitest';
import { ehNovo, marcarCarga } from './carga';

describe('a carga da tela', () => {
  it('o que nasce junto da carga não é novo; o que chega depois dela é', () => {
    marcarCarga(1000);
    expect(ehNovo(1500)).toBe(false);
    expect(ehNovo(1801)).toBe(true);
  });
});
