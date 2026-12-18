'use client';

// O pódio do Time: os três que mais tiveram PR aprovado de primeira na janela dos números do motor, no
// desenho clássico (o segundo à esquerda, o primeiro no meio e mais alto, com a coroa, o terceiro à
// direita). Compacto (correção de 16/12/2026): no computador o título fica à esquerda e os degraus
// à direita, numa faixa baixa; no celular, um embaixo do outro. O critério inteiro está no (i) do
// título, e o desempate que valeu fica à vista numa linha curta. Clicar em alguém abre o dossiê.
import { Crown, Info, Trophy } from 'lucide-react';
import { useId } from 'react';
import type { Autor } from '@/contratos/time';
import { empatesDoPodio, nomeDaPessoa, podioDoTime, textoDoEmpate } from '@/time/time';
import { Dica } from '../ui';
import { Avatar } from './ListaDoTime';
import estilos from './Time.module.css';

const ORDEM_NA_TELA = [1, 0, 2] as const;
// A janela é a que o motor mandou nos números (GET /api/team), não um mês de calendário.
const criterio = (dias: number): string => `Quem mais teve PR aprovado de primeira nos últimos ${dias} dias, nos números que o motor manda. Empate: mais PRs, depois menos bloqueios, depois a ordem do login.`;

// o primeiro nome, para o degrau estreito do celular (o nome inteiro vai no nome acessível)
const primeiroNome = (nome: string): string => nome.split(/\s+/)[0] || nome;

export function Podio({ autores, aoAbrir }: { autores: readonly Autor[]; aoAbrir(login: string): void }) {
  const idDoTitulo = useId();
  const podio = podioDoTime(autores);
  // a janela é a do primeiro lugar: todos os números vêm da mesma resposta do motor
  const dias = podio[0]?.numeros?.janelaDias;
  if (dias === undefined) return null;
  const empates = empatesDoPodio(podio);
  return (
    <section className={estilos.podio} aria-labelledby={idDoTitulo}>
      <div className={estilos.corpoDoPodio}>
        <div className={estilos.ladoDoPodio}>
          <div className={estilos.cabecaDoPodio}>
            <Trophy aria-hidden="true" className={estilos.iconeDoPodio} />
            <h2 id={idDoTitulo} className={estilos.tituloDoPodio}>{`Pódio dos últimos ${dias} dias`}</h2>
            <Dica aoToque rotulo={criterio(dias)}>
              <button type="button" className={estilos.botaoDaDica} aria-label="Como o pódio é montado">
                <Info aria-hidden="true" />
              </button>
            </Dica>
          </div>
          {empates.map((empate) => (
            <p key={`${empate.frente.login}:${empate.atras.login}`} className={estilos.empate}>{textoDoEmpate(empate)}</p>
          ))}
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
                  <span className={estilos.nomeDoPodio}>
                    <span className={estilos.nomeInteiro}>{nome}</span>
                    <span className={estilos.nomeCurto} aria-hidden="true">{primeiroNome(nome)}</span>
                  </span>
                  <span className={estilos.valorDoPodio}>{n.aprovadosDePrimeira} <span>de primeira</span></span>
                </button>
                <span className={estilos.base} aria-hidden="true">{posicao + 1}º</span>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
