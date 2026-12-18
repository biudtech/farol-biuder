// @vitest-environment jsdom
// O Checar agora do cabeçalho do Radar: o ícone com a checagem na descrição, ou o texto quando um
// aviso do motor pede a checagem; com a checagem no ar, desabilitado com o spinner.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { CHECAR } from '@/radar/acoes';
import { ChecarAgora } from './ChecarAgora';
import { controleFalso } from './apoio-de-teste';

afterEach(cleanup);

describe('Checar agora', () => {
  it('só o ícone, com o nome acessível e o estado da checagem como descrição; o clique pede a checagem', () => {
    const { controle, disparar } = controleFalso();
    render(<ChecarAgora checagem="Última checagem: 16/11, 14:32." controle={controle} />);
    const botao = screen.getByRole('button', { name: 'Checar agora' });
    expect(botao.textContent).toBe('');
    const descricao = document.getElementById(botao.getAttribute('aria-describedby') ?? '');
    expect(descricao?.textContent).toBe('Última checagem: 16/11, 14:32.');
    fireEvent.click(botao);
    expect(disparar).toHaveBeenCalledWith(CHECAR);
  });

  it('quando um aviso pede a checagem, o botão ganha o texto', () => {
    const { controle } = controleFalso();
    render(<ChecarAgora checagem="" controle={controle} comTexto />);
    expect(screen.getByRole('button', { name: 'Checar agora' }).textContent).toBe('Checar agora');
  });

  it('com a checagem no ar o botão diz Checando e fica desabilitado', () => {
    const { controle } = controleFalso({ checar: 'checar' });
    render(<ChecarAgora checagem="" controle={controle} comTexto />);
    const botao = screen.getByRole('button', { name: 'Enviando: Checar agora' }) as HTMLButtonElement;
    expect(botao.disabled).toBe(true);
    expect(botao.textContent).toBe('Checando…');
  });
});
