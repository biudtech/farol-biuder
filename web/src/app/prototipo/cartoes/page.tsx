// Protótipo para votar o cartão da revisão em andamento. Só existe no `next dev` com o mock ligado;
// em produção é 404. Sai do código depois da escolha.
import { notFound } from 'next/navigation';
import { OpcoesDoCartao } from '@/prototipo/OpcoesDoCartao';

export default function Pagina() {
  if (process.env.NODE_ENV !== 'development' || process.env.NEXT_PUBLIC_FAROL_MOCK !== '1') notFound();
  return <OpcoesDoCartao />;
}
