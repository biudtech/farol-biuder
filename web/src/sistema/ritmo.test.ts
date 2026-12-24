import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { lerConfigDoSistema } from '@/contratos/sistema';
import {
  CHAVES_DO_RITMO, EFEITO_DA_ECONOMIA, INTERVALO_MAXIMO, INTERVALO_MINIMO, conflitosDoRitmo, corpoDoRitmo, diferencasDoRitmo, intervaloValido, marcaDoRitmo, resumoDoRitmo, ritmoDe,
  textoDoIntervalo, textoDoRitmo,
} from './ritmo';

const raiz = (arquivo: string): string => fs.readFileSync(path.resolve(import.meta.dirname, '../../..', arquivo), 'utf8');
const RITMO = { intervalSeconds: 300, reReviewResume: true, autoPushback: true, economiaDeToken: false };

describe('o ritmo da revisão', () => {
  it('a faixa do intervalo é a do motor', () => {
    expect(raiz('lib/settings.js')).toContain(`clamp(parseInt(v, 10) || 300, ${INTERVALO_MINIMO}, ${INTERVALO_MAXIMO})`);
  });

  it('o leitor tolera entrada torta: o que não tem forma conta como ausente', () => {
    expect(ritmoDe(lerConfigDoSistema(RITMO, () => {}))).toEqual(RITMO);
    expect(ritmoDe(lerConfigDoSistema({ ...RITMO, intervalSeconds: '300' }, () => {}))).toBeNull();
    expect(ritmoDe(lerConfigDoSistema({ ...RITMO, autoPushback: 'sim' }, () => {}))).toBeNull();
    expect(ritmoDe(lerConfigDoSistema(null, () => {}))).toBeNull();
    expect(ritmoDe(undefined)).toBeNull();
  });

  // 24/12/2026: a economia de token é opcional. O motor anterior à chave não a manda, e o assunto
  // Ritmo não pode cair por isso: ausente (ou de forma errada) conta como desligada, o padrão.
  it('a economia de token ausente não derruba o ritmo: conta como desligada', () => {
    const antigo = { intervalSeconds: 300, reReviewResume: true, autoPushback: true };
    expect(ritmoDe(lerConfigDoSistema(antigo, () => {}))).toEqual({ ...antigo, economiaDeToken: false });
    expect(ritmoDe(lerConfigDoSistema({ ...antigo, economiaDeToken: 'sim' }, () => {}))).toEqual({ ...antigo, economiaDeToken: false });
    expect(ritmoDe(lerConfigDoSistema({ ...antigo, economiaDeToken: true }, () => {}))).toEqual({ ...antigo, economiaDeToken: true });
    expect(resumoDoRitmo(ritmoDe(antigo))).toBe('Checagem a cada 5 minutos');
  });

  it('a economia de token: o padrão é o do motor, o corpo, os textos e a conferência', () => {
    expect(raiz('lib/settings.js')).toContain("{ key: 'economiaDeToken', def: false, ui: true, san: (v) => v === true }");
    expect(CHAVES_DO_RITMO).toContain('economiaDeToken');
    expect(corpoDoRitmo(RITMO, { ...RITMO, economiaDeToken: true })).toEqual({ economiaDeToken: true });
    expect(marcaDoRitmo(RITMO)).not.toBe(marcaDoRitmo({ ...RITMO, economiaDeToken: true }));
    expect(textoDoRitmo({ economiaDeToken: true })).toBe('economia de token: ligada');
    expect(textoDoRitmo({ economiaDeToken: false })).toBe('economia de token: desligada');
    expect(conflitosDoRitmo(['economiaDeToken'], { ...RITMO, economiaDeToken: true }, RITMO)).toEqual(['economia de token: no motor agora está "ligada", e no seu formulário, "desligada". Salvar grava o seu.']);
    expect(diferencasDoRitmo({ economiaDeToken: true }, { economiaDeToken: false })).toEqual(['economia de token ficou desligada, e o pedido era ligada']);
    // o motor anterior à chave responde sem ela: o pedido não foi gravado, e a tela diz
    expect(diferencasDoRitmo({ economiaDeToken: true }, {})).toEqual(['economia de token ficou sem valor na resposta, e o pedido era ligada']);
    // 24/12/2026: o texto diz só o que a chave muda no motor (conflito com a base, rodada de commit
    // novo no rascunho, a espera de 5 minutos de commit parado e a espera de 30 minutos), sem prometer que o rascunho deixa de ser revisado
    expect(EFEITO_DA_ECONOMIA).toBe('Desligada, o Farol não segura revisão por economia: revisa o PR em conflito com a base, relança a rodada de commit novo também no rascunho e revisa o commit novo sem esperar os 5 minutos de commit parado, e gasta mais token. Ligada, o PR em conflito espera o autor resolver, o rascunho não recebe rodada nova depois da primeira revisão, o commit novo espera 5 minutos parado antes da rodada e, depois de três rodadas atropeladas por commit novo, a espera sobe para 30 minutos. Salvar faz o motor checar em seguida.');
    expect(EFEITO_DA_ECONOMIA).not.toContain('tirar o PR do rascunho');
    expect(EFEITO_DA_ECONOMIA).not.toContain('revisa todo PR');
  });

  it('o corpo leva só o que mudou', () => {
    expect(corpoDoRitmo(RITMO, RITMO)).toEqual({});
    expect(corpoDoRitmo(RITMO, { ...RITMO, intervalSeconds: 600, autoPushback: false })).toEqual({ intervalSeconds: 600, autoPushback: false });
  });

  it('textos: intervalo, pedido, conflito, diferença e resumo', () => {
    expect([180, 300, 3600, 200].map(textoDoIntervalo)).toEqual(['3 minutos', '5 minutos', '1 hora', '200 segundos']);
    expect(intervaloValido(179)).toBe(false);
    expect(intervaloValido(600)).toBe(true);
    expect(textoDoRitmo({ intervalSeconds: 600, reReviewResume: false })).toBe('checagem do GitHub: a cada 10 minutos; retomada na rodada nova: desligada');
    expect(conflitosDoRitmo(['autoPushback'], { ...RITMO, autoPushback: false }, RITMO)[0]).toContain('no motor agora está "desligada"');
    expect(diferencasDoRitmo({ intervalSeconds: 60 }, { intervalSeconds: 180 })).toEqual(['checagem do GitHub ficou a cada 3 minutos, e o pedido era a cada 1 minuto']);
    expect(resumoDoRitmo(RITMO)).toBe('Checagem a cada 5 minutos');
    expect(resumoDoRitmo(null)).toBe('O motor não mandou');
  });
});
