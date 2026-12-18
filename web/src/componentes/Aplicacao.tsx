'use client';

// A porta de entrada: decide, pela sessão, se o que aparece é o pareamento ou a casca com a
// aba pedida. Sem token não há casca, e nada do motor é desenhado.
import dynamic from 'next/dynamic';
import { useEffect, type ReactNode } from 'react';
import { app, useApp } from '@/estado/instancia';
import '@/seguranca/nonce-dos-estilos';
import { Casca } from './Casca';
import { Logo } from './Logo';
import { Pareamento } from './Pareamento';
import { PortaoExpirado } from './PortaoExpirado';
import { Spinner } from './ui';
import estilos from './Aplicacao.module.css';

// O seletor de cenário do motor de mentira (src/mock/README.md): só no `next dev` com
// NEXT_PUBLIC_FAROL_MOCK=1, em toda tela (inclusive no pareamento, para nunca ficar preso nela). No
// build de produção o NODE_ENV vira 'production' no bundle, o ramo é morto e o mock não entra.
const SeletorDeCenario = process.env.NODE_ENV === 'development' && process.env.NEXT_PUBLIC_FAROL_MOCK === '1'
  ? dynamic(() => import('@/mock/SeletorDeCenario').then((m) => m.SeletorDeCenario), { ssr: false })
  : null;

export function Aplicacao({ children }: { children: ReactNode }) {
  const sessao = useApp((e) => e.sessao);

  // iniciar devolve a função que fecha o fluxo: é a limpeza do efeito
  useEffect(() => app.iniciar(), []);

  const mock = SeletorDeCenario ? <SeletorDeCenario pareando={sessao === 'pareamento'} /> : null;
  if (sessao === 'pareado') return <><Casca>{children}</Casca>{mock}</>;
  if (sessao === 'pareamento') return <><Pareamento />{mock}</>;
  if (sessao === 'portao-expirado') return <PortaoExpirado />;
  return (
    <main className={estilos.aviso}>
      {sessao === 'sem-endereco' ? (
        <p role="alert">
          Falta o endereço do motor: defina <code>NEXT_PUBLIC_FAROL_API</code> com a origem dele e gere o front de novo.
        </p>
      ) : (
        <div className={estilos.abrindo}>
          <Logo />
          <Spinner tamanho="g" />
          <p role="status">Conectando ao motor…</p>
        </div>
      )}
    </main>
  );
}
