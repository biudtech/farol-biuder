'use client';

// A casca das cinco abas, com a navegação do Design System 1.0: no computador o menu lateral
// (MenuDesktop), com a marca no topo e o tema e o Sair no rodapé; no celular a barra de baixo
// (MenuMobile) com as cinco abas e uma barra curta no topo com a marca, o tema e o Sair. A faixa de
// queda da conexão (FaixaDeQueda.tsx) fica no alto do conteúdo. Só existe com este navegador
// pareado (src/componentes/Aplicacao.tsx). O Sair pede ao motor que revogue a sessão deste
// navegador antes de apagar o token daqui (app.sair, src/estado/app.ts): enquanto o motor não
// responde o botão diz "Saindo…", e o desfecho aparece na tela de pareamento.
import { MenuDesktop, MenuMobile } from '@biudtech/ui';
import { ChartColumn, History, LogOut, Moon, Radar, Settings, Sun, Users } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { marcarCarga } from '@/movimento/carga';
import type { App } from '@/estado/app';
import { app as appDoNavegador, useApp } from '@/estado/instancia';
import { ABA_INICIAL, ABAS } from '@/navegacao/abas';
import { definirTema, useTema } from '@/tema/tema';
import { FaixaDeQueda } from './FaixaDeQueda';
import { IndicadorDeConexao } from './IndicadorDeConexao';
import { Logo } from './Logo';
import estilos from './Casca.module.css';
import { version as VERSAO } from '../../package.json';


// Um ícone por aba, no estilo de contorno do lucide, o mesmo do DS.
const ICONES: Record<string, ReactNode> = {
  '/radar': <Radar aria-hidden="true" />,
  '/historico': <History aria-hidden="true" />,
  '/time': <Users aria-hidden="true" />,
  '/consumo': <ChartColumn aria-hidden="true" />,
  '/sistema': <Settings aria-hidden="true" />,
};

const ITENS = ABAS.map((aba) => ({ id: aba.rota, label: aba.rotulo, icon: ICONES[aba.rota] }));

// Os dois itens do rodapé do menu lateral que não são aba.
const TEMA = 'acao:tema';
const SAIR = 'acao:sair';

interface Props {
  children: ReactNode;
  // existe para o teste trocar a instância
  app?: App;
}

function abaAtiva(caminho: string): string | null {
  return ABAS.find((aba) => caminho === aba.rota || caminho.startsWith(`${aba.rota}/`))?.rota ?? null;
}

export function Casca({ children, app = appDoNavegador }: Props) {
  const caminho = usePathname();
  const roteador = useRouter();
  const tema = useTema();
  const conexao = useApp((e) => e.conexao, app);
  // A versão à vista é a do front (a do pacote, que existe antes de o motor responder). A do
  // motor vai na dica, e à vista só quando difere: é o sinal de que um dos dois não foi trocado.
  const versaoDoMotor = useApp((e) => e.snapshot?.app?.version ?? '', app);
  const saindo = useApp((e) => e.saindo, app);
  const viaPortao = useApp((e) => e.viaPortao, app);
  const conteudo = useRef<HTMLElement>(null);
  const ativa = abaAtiva(caminho);
  const destinoDoTema = tema === 'dark' ? 'light' : 'dark';
  const rotuloDoTema = destinoDoTema === 'light' ? 'Tema claro' : 'Tema escuro';

  // Quem acabou de parear estava com o foco no formulário, que sumiu: o foco vai ao conteúdo
  // principal, para o leitor de tela e o teclado não ficarem no vazio. Quem abriu a página já
  // pareado não tem o foco mexido.
  useEffect(() => {
    if (app.store.ler().entrouAgora) conteudo.current?.focus();
  }, [app]);

  // A troca de aba e o estado inteiro que chega do motor são cargas: o que nasce nelas não anima.
  const estadoEmDia = useApp((e) => e.estadoEmDia, app);
  // Marcada no desenho, e não num efeito: o cartão pergunta se é novo ao nascer, antes de qualquer
  // efeito da casca rodar.
  const chaveDaCarga = `${caminho}|${String(estadoEmDia)}`;
  const [cargaVista, setCargaVista] = useState(() => { marcarCarga(); return chaveDaCarga; });
  if (cargaVista !== chaveDaCarga) { setCargaVista(chaveDaCarga); marcarCarga(); }

  function sair() {
    if (!saindo) void app.sair();
  }

  function escolher(id: string) {
    if (id === TEMA) definirTema(destinoDoTema);
    else if (id === SAIR) sair();
    else roteador.push(id);
  }

  const marca = (
    <Link href={ABA_INICIAL} className={estilos.marca} aria-label="Farol, ir para o Radar">
      <Logo />
      <i className={estilos.divisorDaMarca} aria-hidden="true" />
      <span className={estilos.nome}>Farol</span>
      <span className={estilos.versao} title={versaoDoMotor ? `Versão do front. Motor: v${versaoDoMotor}` : 'Versão do front'}>
        v{VERSAO}{versaoDoMotor && versaoDoMotor !== VERSAO ? ` · motor v${versaoDoMotor}` : ''}
      </span>
    </Link>
  );

  return (
    <>
      <a className={estilos.pular} href="#conteudo">Pular para o conteúdo</a>

      <MenuDesktop
        aria-label="Seções do Farol"
        header={marca}
        items={ITENS}
        footerItems={[
          { id: TEMA, label: rotuloDoTema, icon: destinoDoTema === 'light' ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" /> },
          { id: SAIR, label: saindo ? 'Saindo…' : 'Sair', icon: <LogOut aria-hidden="true" />, disabled: saindo },
        ]}
        value={ativa}
        onValueChange={escolher}
      />

      <header className={estilos.topoMovel}>
        {marca}
        <div className={estilos.acoesMoveis}>
          <button
            type="button"
            className={estilos.icone}
            onClick={() => definirTema(destinoDoTema)}
            aria-label={destinoDoTema === 'light' ? 'Mudar para o tema claro' : 'Mudar para o tema escuro'}
          >
            {destinoDoTema === 'light' ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
          </button>
          <button type="button" className={estilos.icone} disabled={saindo} onClick={sair} aria-label={saindo ? 'Saindo…' : 'Sair'}>
            <LogOut aria-hidden="true" />
          </button>
        </div>
      </header>

      <main id="conteudo" ref={conteudo} className={estilos.conteudo} tabIndex={-1}>
        <div className={estilos.estadoDaSessao}>
          <IndicadorDeConexao conexao={conexao} />
          {viaPortao ? <span className={estilos.origemDaSessao} title="Este navegador não foi pareado: a credencial vem do login na frente do Farol.">Sessão do login da frente</span> : null}
          <span className={estilos.soLeitor} role="status">{saindo ? (viaPortao ? 'Saindo: encerrando o login da frente.' : 'Saindo: pedindo ao motor que revogue a sessão deste navegador.') : ''}</span>
        </div>
        <FaixaDeQueda app={app} />
        {children}
      </main>

      <MenuMobile items={ITENS} value={ativa} onValueChange={escolher} showLabels />
    </>
  );
}
