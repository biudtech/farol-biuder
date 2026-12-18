// O nonce da CSP para o estilo que o Design System escreve em tempo de execução. Os diálogos do
// DS (Radix) travam a rolagem da página com um <style> criado no navegador, e a CSP de produção só
// aceita estilo em linha com o nonce do pedido (src/seguranca/csp.ts). Quem cria esse <style> pede
// o nonce ao pacote get-nonce; aqui ele recebe o do pedido, lido de um script da própria página (o
// navegador guarda o valor na propriedade `nonce`, não no atributo). Sem isto a trava é barrada: a
// página rola por trás do diálogo e o console acusa a violação.
import { setNonce } from 'get-nonce';

export function repassarNonceDosEstilos(doc: Pick<Document, 'querySelector'> | undefined = typeof document === 'undefined' ? undefined : document): string | null {
  const nonce = doc?.querySelector<HTMLScriptElement>('script[nonce]')?.nonce;
  if (!nonce) return null;
  setNonce(nonce);
  return nonce;
}

repassarNonceDosEstilos();
