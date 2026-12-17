'use client';

// O pódio do Time: os três que mais tiveram PR aprovado de primeira nos últimos 30 dias, no
// desenho clássico (o segundo à esquerda, o primeiro no meio e mais alto, com a coroa, o terceiro à
// direita). O critério está na Dica do título. Clicar em alguém abre o dossiê, como no cartão.
import { Crown, Trophy } from 'lucide-react';
import { useId } from 'react';
import type { Autor } from '@/contratos/time';
import { nomeDaPessoa, podioDoTime } from '@/time/time';
import { Dica } from '../ui';
import { Avatar } from './ListaDoTime';
import estilos from './Time.module.css';

const ORDEM_NA_TELA = [1, 0, 2] as const;

export function Podio({ autores, aoAbrir }: { autores: readonly Autor[]; aoAbrir(login: string): void }) {
  const idDoTitulo = useId();
  const podio = podioDoTime(autores);
  if (!podio.length) return null;
  return (
    <section className={estilos.podio} aria-labelledby={idDoTitulo}>
      <div className={estilos.cabecaDoPodio}>
        <Trophy aria-hidden="true" className={estilos.iconeDoPodio} />
        <h2 id={idDoTitulo} className={estilos.tituloDoPodio}>Pódio do mês</h2>
        <Dica rotulo="Quem mais teve PR aprovado de primeira nos últimos 30 dias. Empate: mais PRs, depois menos bloqueios.">
          <button type="button" className={estilos.botaoDaDica} aria-label="Como o pódio é montado">i</button>
        </Dica>
      </div>
      <ol className={estilos.degraus}>
        {ORDEM_NA_TELA.map((posicao) => {
          const autor = podio[posicao];
          if (!autor?.numeros) return <li key={posicao} className={estilos.degrauVazio} aria-hidden="true" />;
          const nome = nomeDaPessoa(autor.login, autor);
          const n = autor.numeros;
          return (
            <li key={autor.login} className={estilos.degrau} data-posicao={posicao + 1} value={posicao + 1}>
              <button type="button" className={estilos.pessoaDoPodio} onClick={() => aoAbrir(autor.login)} aria-label={`${posicao + 1}º lugar: ${nome}, ${n.aprovadosDePrimeira} aprovados de primeira. Ver dossiê`}>
                <span className={estilos.fotoDoPodio}>
                  {posicao === 0 ? <Crown aria-hidden="true" className={estilos.coroa} /> : null}
                  <Avatar login={autor.login} nome={nome} grande />
                </span>
                <span className={estilos.nomeDoPodio}>{nome}</span>
                <span className={estilos.valorDoPodio}>{n.aprovadosDePrimeira} <span>de primeira</span></span>
              </button>
              <span className={estilos.base} aria-hidden="true">{posicao + 1}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
