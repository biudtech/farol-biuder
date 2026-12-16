import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import { Aplicacao } from '@/componentes/Aplicacao';
import { SCRIPT_DO_TEMA } from '@/tema/script';
// O CSS compilado do Design System 1.0 (componentes, tokens e a Figtree, servida pelo próprio
// front: font-src 'self' na CSP) entra antes do CSS do Farol, que é quem manda no body.
import '@biudtech/ui/styles';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Farol', template: '%s · Farol' },
  description: 'Revisor autônomo de pull requests da BIUD',
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
};

export default async function Raiz({ children }: { children: ReactNode }) {
  // Ler o cabeçalho torna a página dinâmica, que é o que o nonce da CSP exige (src/proxy.ts).
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  return (
    // O script do tema troca o data-theme antes da hidratação: a diferença é esperada.
    <html lang="pt-BR" data-theme="light" suppressHydrationWarning>
      <head>
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: SCRIPT_DO_TEMA }} />
      </head>
      <body>
        <Aplicacao>{children}</Aplicacao>
      </body>
    </html>
  );
}
