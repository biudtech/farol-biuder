// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { Autor } from '@/contratos/time';
import { Podio } from './Podio';

afterEach(cleanup);

const pessoa = (login: string, aprovadosDePrimeira: number, janelaDias: number): Autor => ({
  login, name: login, entries: [], numeros: { janelaDias, prs: aprovadosDePrimeira + 1, aprovadosDePrimeira, rodadas: aprovadosDePrimeira + 2 },
}) as unknown as Autor;

describe('pódio do Time', () => {
  it('o título e o critério dizem a janela que o motor mandou nos números, não um mês fixo', () => {
    render(<Podio autores={[pessoa('ana', 5, 14), pessoa('bia', 3, 14)]} aoAbrir={() => {}} />);
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Pódio dos últimos 14 dias');
    expect(screen.getByRole('region', { name: 'Pódio dos últimos 14 dias' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^1º lugar: ana, 5 aprovados de primeira/ })).toBeTruthy();
  });

  it('sem ninguém com PR aprovado de primeira, não há pódio', () => {
    const { container } = render(<Podio autores={[pessoa('ana', 0, 30)]} aoAbrir={() => {}} />);
    expect(container.innerHTML).toBe('');
  });
});
