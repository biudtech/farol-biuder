// A porta do mock no navegador: carregada sob demanda (import dinâmico em
// src/estado/instancia.ts) só quando NEXT_PUBLIC_FAROL_MOCK=1. Uma instância por aba: o cenário é
// lido uma vez, na primeira chamada.
import { lerCenario } from './cenario';
import { criarMockDoMotor, type BuscaDeMentira } from './busca';

// o ritmo da simulação no navegador
const LATENCIA_MS = 120;
const PASSO_MS = 2500;

let instancia: BuscaDeMentira | null = null;

function armazenamentoDaAba(): Storage | null {
  try { return window.localStorage; } catch { return null; }
}

export function mockDoNavegador(): BuscaDeMentira {
  instancia ??= criarMockDoMotor(lerCenario(), { armazenamento: armazenamentoDaAba(), latenciaMs: LATENCIA_MS, passoMs: PASSO_MS });
  return instancia;
}

export const buscarNoMock: typeof fetch = (entrada, init) => mockDoNavegador().buscar(entrada, init);
