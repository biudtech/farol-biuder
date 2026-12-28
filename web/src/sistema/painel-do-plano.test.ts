import { describe, expect, it } from 'vitest';
import { lerConfigDoSistema, type PerfisDoClaude, type UsoDoPlano } from '@/contratos/sistema';
import { SEM_VALIDADE_NO_CLI, VALIDADE_NAO_LIDA, VALIDADE_SEM_LEITURA, contaEmUso, linhasDoPainel, validadeDoLogin } from './painel-do-plano';

const FUSO = 'America/Sao_Paulo';
const VENCE = Date.UTC(2026, 10, 27, 4, 45);

const A = { id: 'a', label: 'Primeiro', kind: 'dir', dir: '/home/farol/.farol/claude/a' };
const B = { id: 'b', label: 'Segundo', kind: 'dir', dir: '/home/farol/.farol/claude/b' };
const CHAVE = { id: 'k', label: 'Chave', kind: 'apikey', baseUrl: '', temChave: true };
const ler = (bruto: unknown) => lerConfigDoSistema(bruto, () => {});
const uso = (extra: Partial<UsoDoPlano> = {}): UsoDoPlano => ({ lido: true, ok: true, janelas: [{ nome: 'Semana', usado: 0.02, resetTexto: 'Nov 27, 9pm (America/Sao_Paulo)' }], ...extra });
const perfis = (mapa: Record<string, UsoDoPlano>, limites: PerfisDoClaude['limites'] = {}): PerfisDoClaude => ({ problemas: [], uso: mapa, limites });

describe('a validade do login no painel', () => {
  it('com a validade: vale até, vence em e vencido, cada um com o seu tom', () => {
    expect(validadeDoLogin(uso({ venceEm: VENCE }), FUSO)).toEqual({ selo: 'Vale', texto: 'Vale até 27/11, 01:45.', tom: 'ok' });
    expect(validadeDoLogin(uso({ venceEm: VENCE, faixaDoLogin: 'perto' }), FUSO)).toEqual({ selo: 'Vence logo', texto: 'Vence em 27/11, 01:45: refaça o login antes disso.', tom: 'aviso' });
    expect(validadeDoLogin(uso({ venceEm: VENCE, faixaDoLogin: 'vencido' }), FUSO)).toEqual({ selo: 'Vencido', texto: 'Vencido em 27/11, 01:45: o login precisa ser refeito.', tom: 'ruim' });
  });

  it('uso lido sem validade é o Claude Code que não informa, e não leitura por vir', () => {
    expect(validadeDoLogin(uso({ venceEm: 0 }), FUSO)).toEqual({ selo: 'Sem validade', texto: SEM_VALIDADE_NO_CLI, tom: 'aviso' });
    expect(validadeDoLogin(uso(), FUSO).texto).toBe(SEM_VALIDADE_NO_CLI);
  });

  it('sem leitura nenhuma, a validade ainda não foi lida', () => {
    expect(validadeDoLogin(undefined, FUSO)).toEqual({ selo: 'Não lida', texto: VALIDADE_NAO_LIDA, tom: 'neutro' });
    expect(validadeDoLogin({ lido: false, janelas: [] }, FUSO).texto).toBe(VALIDADE_NAO_LIDA);
  });

  it('a leitura que falhou não promete validade por vir: manda olhar o motivo', () => {
    // como o motor manda o login ausente (leituraDaSaida, lib/engine/uso-do-plano.js)
    expect(validadeDoLogin({ lido: true, ok: false, erro: 'sem login válido nesta pasta', venceEm: 0, janelas: [] }, FUSO)).toEqual({ selo: 'Leitura falhou', texto: VALIDADE_SEM_LEITURA, tom: 'aviso' });
  });
});

describe('as linhas do painel', () => {
  it('uma por perfil, na ordem de uso do motor, com o padrão em primeiro', () => {
    const linhas = linhasDoPainel(ler({ claudeProfileId: 'b', claudeProfiles: [A, B, CHAVE] }), perfis({}), FUSO);
    expect(linhas.map((l) => [l.posicao, l.id, l.padrao])).toEqual([[1, 'b', true], [2, 'a', false], [3, 'k', false]]);
    expect(linhasDoPainel(undefined, undefined)).toEqual([]);
  });

  it('as janelas com o percentual e a volta que o motor leu', () => {
    const [linha] = linhasDoPainel(ler({ claudeProfileId: 'a', claudeProfiles: [A] }), perfis({
      a: uso({ venceEm: VENCE, janelas: [{ nome: 'Sessão', usado: 0.07, resetTexto: 'Nov 21, 5:39pm (America/Sao_Paulo)' }, { nome: 'Semana', usado: 1.4 }, { nome: 'Semana Fable' }] }),
    }), FUSO);
    expect(linha?.janelas).toEqual([
      { nome: 'Sessão', pct: 7, volta: 'Nov 21, 5:39pm (America/Sao_Paulo)' },
      { nome: 'Semana', pct: 100 },
      { nome: 'Semana Fable', pct: null },
    ]);
    expect(linha?.semJanela).toBeUndefined();
    expect(linha?.validade.texto).toBe('Vale até 27/11, 01:45.');
  });

  it('sem janela, diz por quê', () => {
    const config = ler({ claudeProfileId: 'a', claudeProfiles: [A, B, CHAVE] });
    const linhas = linhasDoPainel(config, perfis({ a: { lido: true, ok: false, erro: 'sem login válido nesta pasta', janelas: [] } }), FUSO);
    expect(linhas.map((l) => l.semJanela)).toEqual([
      'O motor não conseguiu ler o uso do plano: sem login válido nesta pasta.',
      'O motor ainda não leu o uso do plano deste perfil.',
      'Chave de API: não tem janela de plano.',
    ]);
    expect(linhas[2]?.validade).toEqual({ selo: 'Não se aplica', texto: 'Chave de API: não tem login para renovar.', tom: 'neutro' });
  });

  it('o perfil no limite do plano leva a hora da volta, e a leitura velha é marcada', () => {
    const [linha] = linhasDoPainel(ler({ claudeProfileId: 'a', claudeProfiles: [A] }), perfis({ a: uso({ desatualizado: true }) }, { a: { ate: VENCE, origem: 'uso', janela: 'Semana' } }), FUSO);
    expect(linha?.noLimite).toBe('volta em 27/11, 01:45');
    expect(linha?.desatualizado).toBe(true);
  });

  it('a hora estimada do limite é dita como estimada', () => {
    const [linha] = linhasDoPainel(ler({ claudeProfileId: 'a', claudeProfiles: [A] }), perfis({}, { a: { ate: VENCE, estimado: true } }), FUSO);
    expect(linha?.noLimite).toBe('volta em 27/11, 01:45 (hora estimada)');
  });

  it('não lê uso nem limite de chave herdada do protótipo', () => {
    const [linha] = linhasDoPainel(ler({ claudeProfileId: 'toString', claudeProfiles: [{ id: 'toString', label: 'Estranho', kind: 'dir' }] }), perfis({}), FUSO);
    expect(linha?.semJanela).toBe('O motor ainda não leu o uso do plano deste perfil.');
    expect(linha?.validade.texto).toBe(VALIDADE_NAO_LIDA);
    expect(linha?.noLimite).toBeUndefined();
  });
});

describe('a conta em uso agora', () => {
  const config = ler({ claudeProfileId: 'a', claudeProfiles: [A, B, CHAVE] });
  const comLogin = () => false;
  const com = (emUso: string | undefined, limites: PerfisDoClaude['limites'] = {}): PerfisDoClaude => ({ ...perfis({}, limites), ...(emUso === undefined ? {} : { emUso }) });

  it('motor antigo, que não manda o campo, fica sem frase e sem marca', () => {
    expect(contaEmUso(config, com(undefined), comLogin, FUSO)).toBeNull();
    expect(contaEmUso(config, undefined, comLogin, FUSO)).toBeNull();
    // id que não está na lista também não vira frase
    expect(contaEmUso(config, com('sumiu'), comLogin, FUSO)).toBeNull();
    expect(contaEmUso(ler({ claudeProfiles: [] }), com(''), comLogin, FUSO)).toBeNull();
  });

  it('o primeiro da ordem, livre: a frase diz a conta e ela leva a marca', () => {
    expect(contaEmUso(config, com('a'), comLogin, FUSO)).toEqual({ id: 'a', frases: ['As revisões estão saindo pela conta Primeiro.'], tom: 'ok' });
  });

  it('houve troca: diz por qual conta sai e por que cada uma de cima está parada', () => {
    expect(contaEmUso(config, com('k', { a: { ate: VENCE, estimado: true }, b: { ate: VENCE, origem: 'credencial' } }), comLogin, FUSO)).toEqual({
      id: 'k',
      frases: [
        'As revisões estão saindo pela conta Chave.',
        'A conta Primeiro está no limite do plano até 27/11, 01:45 (hora estimada) e volta sozinha.',
        'A conta Segundo teve o login recusado: refaça o login dela para ela voltar.',
      ],
      tom: 'aviso',
    });
    // o limite de quem está abaixo na ordem não explica a troca, e não entra
    expect(contaEmUso(config, com('b', { a: { ate: VENCE, origem: 'uso' }, k: { ate: VENCE } }), comLogin, FUSO)?.frases).toEqual([
      'As revisões estão saindo pela conta Segundo.',
      'A conta Primeiro está no limite do plano até 27/11, 01:45 e volta sozinha.',
    ]);
  });

  it('a conta da vez sem login: nenhuma revisão sai, e ninguém leva a marca', () => {
    expect(contaEmUso(config, com('a'), (id) => id === 'a', FUSO)).toEqual({ id: null, frases: ['A conta Primeiro é a da vez, mas está sem login: nenhuma revisão sai até o login ser feito.'], tom: 'ruim' });
    // perfil de chave não tem login para faltar
    expect(contaEmUso(config, com('k'), () => true, FUSO)?.id).toBe('k');
  });

  it('todas paradas: diz por qual volta e quando; com uma só, a frase é dela', () => {
    expect(contaEmUso(config, com('b', { a: { ate: VENCE + 1 }, b: { ate: VENCE }, k: { ate: VENCE + 2 } }), comLogin, FUSO)).toEqual({
      id: null, frases: ['Todas as contas estão no limite do plano. As revisões esperam e voltam sozinhas pela conta Segundo em 27/11, 01:45.'], tom: 'ruim',
    });
    expect(contaEmUso(ler({ claudeProfileId: 'a', claudeProfiles: [A] }), com('a', { a: { ate: VENCE } }), comLogin, FUSO)?.frases).toEqual(['A conta Primeiro está no limite do plano até 27/11, 01:45: as revisões esperam e voltam sozinhas.']);
    expect(contaEmUso(config, com('a', { a: { ate: VENCE, origem: 'credencial' } }), comLogin, FUSO)).toEqual({ id: null, frases: ['Nenhuma conta livre agora: a conta Primeiro teve o login recusado. Refaça o login dela.'], tom: 'ruim' });
  });

  it('a conta da vez no limite e outra só sem login: não diz que todas estão no limite, e pede o login', () => {
    // o motor pula a alternativa sem login e fica no padrão: é o estado que o Adicionar perfil cria
    expect(contaEmUso(config, com('a', { a: { ate: VENCE } }), (id) => id === 'b', FUSO)).toEqual({
      id: null,
      frases: [
        'A conta Primeiro está no limite do plano até 27/11, 01:45: as revisões esperam e voltam sozinhas por ela.',
        'A conta Segundo está sem login: faça o login dela para as revisões saírem por ela.',
      ],
      tom: 'ruim',
    });
  });

  it('parada mista: a conta com o login recusado entra na frase, porque não volta sozinha', () => {
    // A com o login recusado e B no limite: o motor espera por B
    const dois = ler({ claudeProfileId: 'a', claudeProfiles: [A, B] });
    expect(contaEmUso(dois, com('b', { a: { ate: VENCE, origem: 'credencial' }, b: { ate: VENCE } }), comLogin, FUSO)?.frases).toEqual([
      'A conta Segundo está no limite do plano até 27/11, 01:45: as revisões esperam e voltam sozinhas por ela.',
      'A conta Primeiro teve o login recusado: refaça o login dela para ela voltar.',
    ]);
    // o inverso: A no limite e B com o login recusado
    expect(contaEmUso(dois, com('a', { a: { ate: VENCE }, b: { ate: VENCE, origem: 'credencial' } }), comLogin, FUSO)?.frases).toEqual([
      'A conta Primeiro está no limite do plano até 27/11, 01:45: as revisões esperam e voltam sozinhas por ela.',
      'A conta Segundo teve o login recusado: refaça o login dela para ela voltar.',
    ]);
    // a da vez com o login recusado: as outras paradas também são ditas
    expect(contaEmUso(dois, com('a', { a: { ate: VENCE, origem: 'credencial' } }), (id) => id === 'b', FUSO)?.frases).toEqual([
      'Nenhuma conta livre agora: a conta Primeiro teve o login recusado. Refaça o login dela.',
      'A conta Segundo está sem login: faça o login dela para as revisões saírem por ela.',
    ]);
  });

  it('nenhuma utilizável: a frase diz que as revisões não saem', () => {
    expect(contaEmUso(config, com(''), comLogin, FUSO)).toEqual({ id: null, frases: ['Nenhuma conta utilizável agora: as revisões não saem.'], tom: 'ruim' });
  });
});
