// O `fetch` de mentira que o front recebe no lugar do de verdade quando NEXT_PUBLIC_FAROL_MOCK=1
// (src/estado/instancia.ts). Responde às rotas /api/* que o front usa, com as fixtures de
// ./dados e o estado de ./motor, e abre o /api/events como um fluxo SSE de verdade (Response com
// ReadableStream). Nada sai para a rede.
import { CHAVE_DO_TOKEN, type Armazenamento } from '@/transporte/token';
import type { Cenario } from './cenario';
import { criarMotorDeMentira, type MotorDeMentira, type Resposta } from './motor';

export interface OpcoesDaBusca {
  // onde o token do pareamento mora (o localStorage no navegador); null desliga a semeadura
  armazenamento?: Armazenamento | null;
  // atraso de cada resposta, para a tela mostrar o "carregando"
  latenciaMs?: number;
  // o intervalo entre dois passos da simulação; 0 desliga o relógio (o teste chama avancar)
  passoMs?: number;
  agora?: () => number;
}

export interface BuscaDeMentira {
  buscar: typeof fetch;
  motor: MotorDeMentira;
  // para os relógios (o teste chama no fim)
  parar(): void;
}

// O token que o mock põe no armazenamento para pular o pareamento. Tem a forma que o motor emite
// (43 caracteres de base64url, src/transporte/token.ts), e não vale em motor nenhum.
export const TOKEN_DE_MENTIRA = `mock_farol_${'x'.repeat(32)}`;
const CHAVE_DOS_TOKENS = 'farol-mock-tokens';

// Quanto o fluxo fica no ar antes de cair, e quanto o motor fica fora, no cenário sem-motor.
export const FLUXO_NO_AR_MS = 12_000;
export const MOTOR_FORA_MS = 12_000;

const PUBLICAS = new Set(['/api/health', '/api/auth/status', '/api/auth/pair']);

function abortado(): DOMException {
  return new DOMException('A operação foi abortada.', 'AbortError');
}

function esperar(ms: number, sinal: AbortSignal | null | undefined): Promise<void> {
  if (sinal?.aborted) return Promise.reject(abortado());
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolver, rejeitar) => {
    const relogio = setTimeout(() => {
      sinal?.removeEventListener('abort', aoAbortar);
      resolver();
    }, ms);
    function aoAbortar() {
      clearTimeout(relogio);
      rejeitar(abortado());
    }
    sinal?.addEventListener('abort', aoAbortar, { once: true });
  });
}

function emResponse(r: Resposta): Response {
  if ('json' in r) return new Response(JSON.stringify(r.json), { status: r.status, headers: { 'content-type': 'application/json; charset=utf-8' } });
  return new Response(r.texto, { status: r.status, headers: { 'content-type': r.tipo, ...r.cabecalhos } });
}

function cabecalho(init: RequestInit | undefined, nome: string): string {
  const h = init?.headers;
  if (!h) return '';
  if (h instanceof Headers) return h.get(nome) ?? '';
  if (Array.isArray(h)) return h.find(([k]) => k.toLowerCase() === nome.toLowerCase())?.[1] ?? '';
  const achado = Object.entries(h).find(([k]) => k.toLowerCase() === nome.toLowerCase());
  return achado?.[1] ?? '';
}

function tokenNovo(): string {
  const bytes = new Uint8Array(32);
  globalThis.crypto.getRandomValues(bytes);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function sessionStorageOuNada(): Pick<Storage, 'getItem' | 'setItem'> | null {
  try { return typeof window === 'undefined' ? null : window.sessionStorage; } catch { return null; }
}

export function criarMockDoMotor(cenario: Cenario, opcoes: OpcoesDaBusca = {}): BuscaDeMentira {
  const agora = opcoes.agora ?? Date.now;
  const latencia = opcoes.latenciaMs ?? 0;
  const passoMs = opcoes.passoMs ?? 0;
  const armazenamento = opcoes.armazenamento === undefined ? null : opcoes.armazenamento;
  const motor = criarMotorDeMentira(cenario, agora);
  let relogio: ReturnType<typeof setInterval> | undefined;
  let conexoes = 0;
  let semeado = false;
  // sem-motor: até quando o motor não responde
  let foraAte = 0;

  // pareamento: só valem os tokens que este mock emitiu (guardados na sessão da aba)
  const sessao = sessionStorageOuNada();
  const emitidos = new Set<string>();
  try { for (const t of JSON.parse(sessao?.getItem(CHAVE_DOS_TOKENS) ?? '[]') as unknown[]) if (typeof t === 'string') emitidos.add(t); } catch { /* nenhum */ }

  function tokenAceito(token: string): boolean {
    if (cenario !== 'pareamento') return true;
    return emitidos.has(token);
  }

  function ligarRelogio(): void {
    conexoes += 1;
    if (!relogio && passoMs > 0) relogio = setInterval(() => motor.avancar(), passoMs);
  }

  function desligarRelogio(): void {
    conexoes = Math.max(0, conexoes - 1);
    if (!conexoes && relogio) {
      clearInterval(relogio);
      relogio = undefined;
    }
  }

  // O fluxo SSE: o estado inteiro primeiro, depois o que o motor emitir, e um comentário de
  // batida a cada 15 s (o cliente derruba a conexão depois de 90 s de silêncio).
  function fluxo(sinal: AbortSignal | null | undefined): Response {
    const codificador = new TextEncoder();
    let encerrar: (erro?: unknown) => void = () => {};
    const corpo = new ReadableStream<Uint8Array>({
      start(controle) {
        let aberto = true;
        const escrever = (texto: string) => {
          if (aberto) controle.enqueue(codificador.encode(texto));
        };
        const enviar = (tipo: string, dados: unknown) => escrever(`event: ${tipo}\ndata: ${JSON.stringify(dados)}\n\n`);
        enviar('state', motor.snapshot());
        const cancelar = motor.assinar(enviar);
        ligarRelogio();
        const batida = setInterval(() => escrever(': batida\n\n'), 15_000);
        const queda = cenario === 'sem-motor'
          ? setTimeout(() => {
            foraAte = agora() + MOTOR_FORA_MS;
            encerrar();
          }, FLUXO_NO_AR_MS)
          : undefined;
        encerrar = (erro?: unknown) => {
          if (!aberto) return;
          aberto = false;
          cancelar();
          desligarRelogio();
          clearInterval(batida);
          clearTimeout(queda);
          try {
            if (erro) controle.error(erro);
            else controle.close();
          } catch { /* já fechado */ }
        };
        sinal?.addEventListener('abort', () => encerrar(abortado()), { once: true });
      },
      cancel() {
        encerrar();
      },
    });
    return new Response(corpo, { status: 200, headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store' } });
  }

  const buscar = (async (entrada: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const sinal = init?.signal;
    if (sinal?.aborted) throw abortado();
    const url = new URL(typeof entrada === 'string' ? entrada : entrada instanceof URL ? entrada.href : entrada.url, 'http://127.0.0.1');
    const metodo = (init?.method ?? 'GET').toUpperCase();
    const caminho = url.pathname;

    // a rota de saída do portão (mesma origem, fora do motor)
    if (caminho === '/auth/logout') return new Response(null, { status: 204 });

    if (cenario === 'sem-motor' && agora() < foraAte) {
      await esperar(Math.min(latencia, 50), sinal);
      throw new TypeError('Failed to fetch');
    }
    if (caminho !== '/api/events') await esperar(latencia, sinal);

    const autorizacao = cabecalho(init, 'authorization');
    const token = autorizacao.startsWith('Bearer ') ? autorizacao.slice(7) : '';

    if (caminho === '/api/auth/status' && metodo === 'GET') {
      // Fora do cenário de pareamento, a primeira sondagem sem token deixa um token no
      // armazenamento: a sessão (src/estado/app.ts) o encontra logo depois e entra sem código.
      if (!token && cenario !== 'pareamento' && !semeado && armazenamento) {
        semeado = true;
        try { armazenamento.setItem(CHAVE_DO_TOKEN, TOKEN_DE_MENTIRA); } catch { /* sem armazenamento: a tela pede o código */ }
      }
      return emResponse({ status: 200, json: { exigida: true, autenticado: Boolean(token) && tokenAceito(token) } });
    }

    if (caminho === '/api/auth/pair' && metodo === 'POST') {
      let codigo = '';
      try { codigo = String((JSON.parse(String(init?.body ?? '{}')) as { codigo?: unknown }).codigo ?? ''); } catch { /* corpo torto */ }
      const limpo = codigo.toUpperCase().replace(/[\s-]/g, '');
      if (limpo.length < 6) return emResponse({ status: 200, json: { ok: false, code: 'codigo_invalido' } });
      const novo = tokenNovo();
      emitidos.add(novo);
      try { sessao?.setItem(CHAVE_DOS_TOKENS, JSON.stringify([...emitidos])); } catch { /* fica na memória */ }
      return emResponse({ status: 200, json: { ok: true, token: novo } });
    }

    if (!PUBLICAS.has(caminho) && !tokenAceito(token)) return emResponse({ status: 401, json: { error: 'nao_autenticado' } });

    if (caminho === '/api/events' && metodo === 'GET') return fluxo(sinal);

    if (metodo === 'POST') {
      if (cabecalho(init, 'x-farol') !== '1') return emResponse({ status: 403, json: { error: 'x-farol ausente' } });
      let corpo: Record<string, unknown> = {};
      try {
        const lido: unknown = JSON.parse(String(init?.body ?? '{}'));
        if (lido && typeof lido === 'object' && !Array.isArray(lido)) corpo = lido as Record<string, unknown>;
      } catch {
        return emResponse({ status: 400, json: { ok: false, code: 'corpo_invalido' } });
      }
      return emResponse(motor.post(caminho, corpo, Boolean(token)));
    }
    return emResponse(motor.get(caminho, url.searchParams));
  }) as typeof fetch;

  return {
    buscar,
    motor,
    parar() {
      if (relogio) clearInterval(relogio);
      relogio = undefined;
    },
  };
}

// O `fetch` falso de um cenário, para passar a criarApp({ buscar }).
export function criarBuscaDeMentira(cenario: Cenario, opcoes: OpcoesDaBusca = {}): typeof fetch {
  return criarMockDoMotor(cenario, opcoes).buscar;
}
