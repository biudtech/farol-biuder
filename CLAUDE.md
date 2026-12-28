# Farol BIUD, guia do mantenedor

Leia isto antes de mexer em qualquer arquivo. É o sumário de quem mantém o motor: o que ele é, onde
cada coisa mora, o que não se negocia e como rodar sem estragar nada.

<!-- indice:inicio (gerado; test/guias-navegaveis.test.js reprova se divergir das seções) -->
## Índice

- [Os guias](#os-guias)
- [O que é](#o-que-é)
- [Mapa de arquivos](#mapa-de-arquivos)
- [Invariantes do projeto](#invariantes-do-projeto)
- [Onde mora o dado](#onde-mora-o-dado)
- [A API do motor](#a-api-do-motor)
- [Como rodar e testar](#como-rodar-e-testar)
<!-- indice:fim -->

## Os guias

| guia | assunto |
|---|---|
| [`README.md`](README.md) | o que é, as duas partes, como subir o motor, rodar o front e parear |
| [`web/README.md`](web/README.md) | o front: como rodar, convenções e o contrato de cada tela |
| [`docs/REVIEW-GATES.md`](docs/REVIEW-GATES.md) | o invariante 4 em detalhe: gates de postagem, dedup, re-revisão, checkpoint |
| [`docs/CONFIGURATION.md`](docs/CONFIGURATION.md) | a conta e a política, perfis do Claude, Jira, preferências, hospedagem |
| [`docs/HOSPEDAGEM.md`](docs/HOSPEDAGEM.md) | o motor em container: a imagem, o volume, a primeira subida, o orquestrador, os riscos conhecidos |
| [`docs/CONSUMO-REVIEWS.md`](docs/CONSUMO-REVIEWS.md) | o que o registro de consumo mede e por que ele não barra revisão |
| [`docs/QUALITY.md`](docs/QUALITY.md) | o gate do repositório e o ratchet de qualidade |
| [`docs/RUNTIME.md`](docs/RUNTIME.md) | o contrato de versão do Node |
| [`docs/SOURCE-STORAGE.md`](docs/SOURCE-STORAGE.md) | o cache das fontes de revisão e os limites dele |
| [`docs/CONTEXTO-FRONTEND.md`](docs/CONTEXTO-FRONTEND.md) | o mapa sintático do código do PR e os modos de `reviewContextMode` |

`docs/superpowers/` guarda os desenhos e os planos. São registro de decisão, não guia: não
descrevem o código de hoje. O desenho vigente é
`docs/superpowers/specs/2026-11-12-farol-biuder-enxuto-design.md`; as fases 1 a 4 dele (o corte
do motor, o contrato para o front, o front e a saída da tela antiga) estão feitas. Da 5
(container e publicação) existem a imagem (`Dockerfile`), o job do CI que a constrói e prova e
o guia [`docs/HOSPEDAGEM.md`](docs/HOSPEDAGEM.md); a publicação num registro e o destino
esperam decisão.

## O que é

Revisor autônomo de pull requests da BIUD. É um motor: um processo Node (`node server.js`), uma
instância, uma conta revisora do GitHub, só Linux. Ele:

1. consulta o GitHub com o `gh` (sem gastar token de IA) e monta a fila dos PRs pedidos à conta;
2. abre, para cada PR, uma sessão headless do Claude Code no workspace `~/.farol/workspace`, com o
   protocolo de `workspace-template/`, o card do Jira já lido e o diff já gravado em disco;
3. recebe o envelope JSON da sessão, passa pelos gates e posta APPROVE, REQUEST_CHANGES ou COMMENT.
   Nunca espera decisão de gente nem o CI (regras do dono de 17/11/2026): o que não sai sozinho
   segue uma espera automática ou o desfecho sem mesa, que revisa de novo com limite e, esgotado,
   posta um COMMENT neutro pelos mesmos gates;
4. serve a API por HTTP e SSE. A tela é o front de `web/`, que fala com essa API de outra origem.

A sessão de IA nunca posta: quem escreve no GitHub é o motor, pela conta revisora.

O motor não serve página. A tela antiga (`ui/`, servida pelo próprio motor) saiu em 16/11/2026,
quando o front de `web/` passou a cobrir as cinco telas: fora de `/api/`, todo pedido responde 404
em JSON.

## Mapa de arquivos

Só cita o que existe, e não é completo: lista os arquivos principais de cada assunto (em
`lib/engine/`, cerca de um quinto dos arquivos fica sem linha aqui). Cada arquivo de `lib/` abre
com um comentário que diz o que ele faz e por quê: o mapa aponta o lugar, o cabeçalho é a fonte.
Para a lista inteira, `git ls-files lib`.

### Raiz

| Caminho | Papel |
|---|---|
| `server.js` | A classe `Engine` (estado, ciclo de checagem, fila, snapshot) e as fachadas que delegam para `lib/engine/`. `start()` sobe o HTTP e só então começa a monitorar: o listen (na porta, ou no socket Unix com `socket`) é o lock de instância única, e o banco da telemetria só abre depois dele |
| `package.json` | Scripts e o contrato de Node (`engines.node`). Sem `dependencies` |
| `workspace-template/` | O protocolo que a sessão de IA lê. Na primeira execução a pasta inteira é copiada para `~/.farol/workspace`. A cada boot o `prepareHome` (`server.js`) regrava cinco arquivos (`CLAUDE.md`, `prompts/pr-review-auto.md`, que é o contrato da revisão headless, os agentes `pr-reviewer` e `claim-verifier` e o comando `.claude/commands/pr-review.md`) e copia o que faltar em `prompts/` (a pasta inteira se faltar o `pr-review-auto.md`, e cada prompt do template que o workspace não tiver, sem sobrescrever). O resto vem só da primeira cópia e nunca é atualizado, inclusive o `.claude/settings.json`. O `.claude/guardas.json` (o que a sessão não pode rodar) também vai na primeira cópia, mas essa cópia não é usada: a sessão lê o do template, por `--settings` (`lib/engine/guardas-da-sessao.js`). É entrada de modelo, calibrada: mudança ali é mudança de comportamento da revisão |
| `web/` | O front (Next.js e TypeScript), a única tela: fala direto com a API do motor e tem o pareamento, a casca das cinco abas e as cinco telas (Radar, Histórico, Time, Consumo e Sistema). Pacote à parte, com `package.json`, dependências e gate próprios (job `web` do CI); o invariante 1 continua valendo para a raiz. O `check`, o `lint` e o `npm test` do motor não entram nele (`tools/nao-e-fonte.js`, `tools/descoberta-de-testes.js`). Em `web/src/`: `app/` (as rotas, uma pasta por aba), `componentes/` (os componentes, com uma pasta por tela), `contratos/` (tipos e leitores do que o motor manda), `transporte/` (o cliente da API e o SSE), `estado/` (o store), a lógica sem React de cada tela (`radar/`, `historico/`, `time/`, `consumo/`, `sistema/`), `markdown/`, `navegacao/`, `tema/`, `movimento/` (a entrada e a saída animadas das listas), `seguranca/`, `proxy.ts` (a CSP) e `mock/` (o motor de mentira, só no `npm run dev` com `NEXT_PUBLIC_FAROL_MOCK=1`; não entra no build). A tela usa o Design System da BIUD (`@biudtech/ui`, do GitHub Packages) e os ícones do `lucide-react`, os dois só de build: o `npm ci` completo pede `NODE_AUTH_TOKEN` com leitura de pacotes, e o `npm ci --omit=dev` do servidor não. Na raiz do pacote, `servidor.mjs` (`npm run start:socket`) serve o build num socket Unix, para a hospedagem compartilhada. Atrás de um portão de login que injeta a credencial, o front entra sem token próprio (a sessão pelo portão, `src/estado/app.ts`). Guia em [`web/README.md`](web/README.md) |
| `assets/third-party/babel-parser/` | O parser sintático, artefato autocontido conferido por manifesto e hash (`lib/parser-runtime.js`) |
| `Dockerfile`, `.dockerignore` | A imagem do container do motor: Node do contrato fixado por digest, `gh`, Claude Code e `pnpm` (que constrói a ferramenta da avaliação técnica, instalada no volume) em versão exata, `git` do Debian da base, usuário 10001, HOME no volume e `FAROL_INSTANCIA_HOSPEDADA=1`. O `.dockerignore` libera por lista: arquivo novo que o motor passe a ler em execução, fora de `lib/`, precisa entrar nos dois (`test/imagem-do-motor.test.js` reprova se faltar). Guia em [`docs/HOSPEDAGEM.md`](docs/HOSPEDAGEM.md) |
| `docs/exemplos/` | O `config.json` de exemplo da instância hospedada, que o CI usa para subir a imagem, o cadastro de exemplo da avaliação técnica (`repositories.exemplo.json`, um repositório fictício), o `atualizar-claude.sh`, que mantém o Claude Code em dia na hospedagem compartilhada sem Docker, o `autoatualizar.sh`, que lá põe no ar cada commit da `main` com o CI verde (o front vem pronto do job `pacote-do-front`), o `backup-telemetria.mjs`, a cópia diária conferida do registro (o banco da telemetria, o agregado e as pendências), com rotação, e o `iniciar.sh` com o `vigia.mjs`, a rodada que sobe o que estiver parado e o laço em Node que a chama a cada minuto. Cadastro real não se versiona: o repositório é público |
| `test/` | A suíte (`node --test`), um arquivo por assunto |
| `tools/` | Gate e utilitários (tabela abaixo) |

### `lib/`: infraestrutura sem estado do engine

| Caminho | Papel |
|---|---|
| `lib/paths.js` | Caminhos (`HOME`, `WORKSPACE`, `STATE_DIR`, `CONFIG_FILE`), `instanciaIsolada`, `rodandoComoRoot`, `executadoDireto` |
| `lib/node-runtime.js` | Recusa plataforma que não é Linux e Node fora do contrato do `package.json` |
| `lib/constants.js` | Fonte única dos literais de infra: porta padrão, `TEMPOS`, limites |
| `lib/env.js` | A leitura de `process.env` dos módulos de `lib/` (stubs de teste, depuração, cópia do ambiente sem certas variáveis). `lib/paths.js` lê as de caminho, e o `server.js` lê e ajusta o `PATH` e monta o ambiente do `gh` |
| `lib/io.js` | `run` e `runShell` (todo `gh` passa aqui; nunca lançam, devolvem `{ ok, code, stdout, stderr }`), `readJson`, escrita atômica |
| `lib/settings.js` | A tabela única das preferências (`SETTINGS`) e `normalizarConfig`, que lê `config.json` antigo sem lançar |
| `lib/parse.js` | Normalizadores de config: perfis do Claude, pessoas, `bind`, `hostPublico`, `origensPermitidas`, e o saneamento de modelo e esforço (os valores que entram numa linha de comando) |
| `lib/http-server.js` | HTTP e SSE: as rotas de `/api`. Fora de `/api/` responde 404 em JSON, sem ler o disco (`test/http-sem-pagina.test.js`) |
| `lib/http-guard.js` | Allowlist de Host e Origin, aplicada antes de qualquer rota menos a de saúde: o loopback com a porta, o `hostPublico` sem porta e as `origensPermitidas`, tudo por igualdade exata. No socket Unix não há porta, e só o `hostPublico` vale. Devolve a origem configurada que casou, e recusa pedido com dois `Host` |
| `lib/http-cors.js` | Os cabeçalhos CORS da origem que a allowlist devolveu (nunca `*`, sem credenciais) e a resposta do preflight |
| `lib/fronteira-hospedada.js` | A carga do `config.json` no boot e as recusas de boot: arquivo presente e ilegível, inclusive o link simbólico para nada (ausente é instalação nova e sobe; BOM UTF-8 é aceito), nome de chave errado que lembra `hostPublico`, `origensPermitidas`, `localAuth`, `bind` ou `socket`, valor inválido nessas cinco, e `socket` com `bind` ou sem `hostPublico`. Em todas o motor não sobe e o `config.json` não é tocado. Também saneia as chaves só de arquivo (`bind`, `hostPublico`, `origensPermitidas` e `socket`) |
| `lib/escuta-em-socket.js` | A escuta no socket Unix de `config.socket` no lugar da porta: a sonda antes do listen (socket vivo recusa com `EADDRINUSE`, órfão é removido, o que não é socket nunca é apagado), a permissão 600 desde o bind, a conferência da pasta e a remoção na saída ordenada, só do arquivo que o processo criou |
| `lib/instancia-hospedada.js` | A trava da instância hospedada: com `FAROL_INSTANCIA_HOSPEDADA=1` (o padrão da imagem do container) o boot recusa `config.json` ausente, config que não exige autenticação e config sem `hostPublico` nem `origensPermitidas`. Sai pelo caminho de `lib/fronteira-hospedada.js`, com código 1 e sem tocar o `config.json` (a linha da recusa vai ao `farol.log` quando a pasta de estado existe). Valor da variável que não é `1` nem `0` também recusa, inclusive o vazio. Config que passa e não atende (`bind` em loopback sem `socket`; `origensPermitidas` sem `hostPublico`) sobe com um `WARN` |
| `lib/local-auth/` | Autenticação da API: `modo.js` (quando é exigida), `acesso.js` (o porteiro), `pareamento.js` e `sessoes.js` (só hash em disco), `inventario.js` (toda rota `/api` classificada) |
| `lib/estado-delta.js` | O snapshot vai para a tela por diferença |
| `lib/log-taxonomy.js` | Fonte única de classificação de falha: o retry e o diagnóstico leem a mesma tabela |
| `lib/log-arquivo.js` | A linha do `farol.log` e a rotação |
| `lib/sensitive-text.js` | Detecção de credencial em texto (máscara de log e trava de postagem) |
| `lib/modelos.js`, `lib/format.js`, `lib/taxonomy.js` | Catálogo de modelos, rótulos, papéis e níveis do perfil de review |
| `lib/workspace.js` | Leitura dos dossiês por autor que a revisão alimenta |
| `lib/git-env.js`, `lib/git-isolado.js` | Ambiente do `git`: o comum e o isolado (sem config da máquina) que roda sobre a fonte de revisão |
| `lib/session-deadline.js`, `lib/spawnlog.js`, `lib/bounded-file.js`, `lib/persistence-metrics.js` | Prazo da sessão, registro opcional de processos, leitura limitada, métricas de gravação |
| `lib/jira/` | Folhas do Jira: `sites.js`, `credentials.js` (credencial fora do `config.json`), `client.js`, `card.js`, `cache.js`, `errors.js`, `fontes-produto.js`. O `client.js` importa o `errors.js`; fora isso não se importam, e quem compõe é `lib/engine/jira.js` |
| `lib/review-source/` | Aquisição e cache das fontes do PR (`index.js`, `git.js`, `github.js`, `store.js`), leitura verificável (`reader.js`), orçamento de disco e recuperação, e `caminho-protegido.js` (o que a sessão pode ver de arquivo de ambiente e credencial) |
| `lib/review-context/` | Mapa sintático e seleção de contexto sobre a fonte fixada. Nunca concede prova de leitura |
| `lib/technical-review/` | A avaliação técnica do PR revisado com a ferramenta fixada em `tool.json`: `setup.js` e `setup-falhas.js` (instalação, com a mensagem de cada falha), `estado.js` (o estado da ferramenta e do cadastro que o doctor e a linha do boot mostram), `runtime.js` e `worker.js` (execução), `evidence.js` (as lacunas que impedem APPROVE), `verdict.js`, `publication.js` (a conferência na hora de postar), `avaliacoes-aceitas.js` (as avaliações que o audit já aceitou no commit, que a rodada complementar reapresenta em vez de refazer) |
| `lib/usage/` | Leitura do diário de consumo para a rota `/api/usage` |
| `lib/telemetria/` | O banco da telemetria (SQLite pelo `node:sqlite`, `TELEMETRIA_DB`): `banco.js` (abre uma vez, pragmas, migrações por `PRAGMA user_version`, a soma em ordem), `consumo.js`, `tentativas.js` e `falhas.js` (as tabelas do consumo e as consultas), `ocorrencias.js` (a tabela das revisões que terminaram sem publicar, com teto de 5.000, desde 24/11/2026), `historico.js` (a tabela das decisões resolvidas, o recorte leve e a página filtrada no SQL), `mapa.js` (registro para linha e de volta, sem perda) e `migracao.js` (a importação dos JSON antigos e do `resolved` do `decisions.json` no boot, com conferência). Só esta pasta abre o banco e tem SQL, sempre com parâmetro |

### `lib/engine/`: colaboradores da `Engine`

Recebem o engine como contexto. Os que decidem postagem estão na seção do invariante 4.

| Assunto | Arquivos |
|---|---|
| Ciclo de uma revisão | `review.js` (lançamento, fila, ciclo), `headless-fila.js`, `porta-de-execucao.js`, `revisao-em-curso.js`, `analysis-source.js` (o preparo das fontes e do contexto), `review-prompt.js` (o prompt), `fanout.js` (os lotes de PR grande), `session.js` e `claude-child.js` (a sessão e o stream), `envelope-revisao.js`, `reparo-envelope.js`, `review-output.js` (a saída pública única), `desfecho-da-revisao.js`, `etapas-revisao.js` |
| Gate e postagem | `approval-policy.js`, `decision.js`, `postagem-portao.js`, `credencial-no-texto.js`, `public-review.js`, `public-review-text.js`, `instancia-isolada.js`, `pr-proprio.js`, `espera-pr-proprio.js`, `desfecho-automatico.js`, `desfecho-sem-mesa.js` (o desfecho sem mesa: rodadas extras e o COMMENT neutro), `diff-vazio-de-linhagem.js` (o PR de diff vazio que só alinha a história, decidido sem sessão), `aprovacao-sem-sessao.js` (o fluxo comum da aprovação sem sessão), `sync-sem-sessao.js` (o sync por herança sem nada a ler), `ressalvas.js`, `pr-de-sincronizacao.js`, `procedencia-do-sync.js` (a origem e a foto do sync), `registro-do-sync.js`, `gate-espera.js`, `espera-ci.js`, `postagem-recuo.js`, `postagem-retentativa.js`, `postagem-recusada.js`, `retirada-de-pedido.js`, `review-head-policy.js` (a regra do dedup por head), `comentario-proprio.js`, `chaves-de-postagem.js` |
| Prova e cobertura | `file-proof.js`, `read-evidence.js`, `pr-scope.js`, `pr-inventory.js`, `alcance.js`, `alcance-contexto.js`, `ambiente-nao-lido.js`, `prova-do-repositorio.js`, `sync-por-heranca.js` (herdados e a ler no sync), `dependencia-do-sync.js` (a regra de dependência do herdado), `repositorio-do-sync.js` (os pacotes, os tsconfig e os textos que ela lê), `regua-de-heranca.js` (a comparação com a foto da origem), `provas-da-decisao.js`, `busca-da-prova.js`, `espera-prova.js`, `recuperacao-prova.js`, `recuperacao-head.js`, `verification-checkpoint.js`, `checkpoint-da-sessao.js` |
| Achados e rodadas | `review-findings.js`, `review-findings-contract.js`, `review-rounds.js`, `review-round-store.js`, `trecho-do-achado.js` (o trecho do diff de cada achado, lido no desfecho e gravado nas provas), `review-criteria.js`, `review-consistency.js`, `heranca-de-producao.js`, `estado-desmentido.js` |
| Fila, sinais e labels | `checagem-em-curso.js` (a contagem das organizações do ciclo de monitoramento, a chave `checagem` do snapshot), `gh-queries.js`, `skip-review.js` (quem mais revisa o PR, só como informação, e o gate do automático, que hoje só pergunta pelo pedido de revisão), `segurado-por-gente.js` (o registro do PR segurado pelo pedido retirado), `de-fora.js` (a projeção `deFora` e `emRetentativa` do snapshot), `pedido-de-revisao.js`, `review-scope.js` (regras por organização e autor), `vigia-sessao.js`, `label-tardia.js`, `labels-a-tirar.js`, `label-propria-orfa.js`, `relogio-da-label.js`, `espera-conflito.js`, `economia-de-token.js` (a chave `economiaDeToken`, de 24/12/2026: desligada, que é o padrão, o motor não segura a revisão por conflito com a base, rascunho, espera de head quieto nem espera longa), `checks-exigidos.js`, `baseline.js`, `vistos-reconciliacao.js` |
| Re-revisão e retomada | `rereview-stale.js`, `rereview-ancora.js`, `head-novo.js`, `destrava.js`, `pendencia-commit-novo.js`, `webhook-github.js` (o aviso do GitHub que adianta o ciclo), `review-retry.js`, `retry-da-revisao.js`, `retomada-duravel.js`, `retomada-varredura.js`, `cancelamento-revisao.js` |
| Conta e Claude | `contas-config.js` (a política da conta e a edição por operação), `perfil-claude.js`, `pasta-do-perfil.js`, `perfil-assinatura.js`, `chave-do-perfil.js`, `adicionar-perfil.js` (o perfil de assinatura criado pela tela, só acréscimo), `login-web.js`, `uso-do-plano.js`, `uso-antes-da-sessao.js` (o `/usage` conferido antes da sessão automática: janela que barra o modelo em 100% registra o limite até o reset), `limite-plano.js` (o limite do plano por perfil e a troca de perfil no limite, `escolherPerfil`), `provedores.js`, `model-router.js`, `versao-claude.js` |
| Consumo | `usage.js` (fonte única do que a tela de consumo mostra), `usage-diario.js` (o diário de sessões no banco da telemetria, ou no `usage-sessions.json` quando o banco não abriu), `usage-diario-banco.js` (o lado do banco: o cache da atividade e da auditoria e a leitura que não lança), `telemetria-pendentes.js` (a fila do que o banco recusou), `telemetria-do-motor.js` (a leitura no construtor, a abertura e a importação do consumo e do histórico no `start()`, por `iniciarTelemetria`, e o fechamento), `usage-accounting.js` (a conta por modelo e o cursor das retomadas), `uso-parcial.js`, `usage-tentativas.js`, `usage-series.js`, `usage-activity.js`, `consumo-das-sessoes.js` (o autor e a decisão de cada sessão em `GET /api/usage`, e o CSV), `gatilho-da-sessao.js` (por que a sessão rodou), `usage-desfechos.js`, `snapshot-usage.js` (a projeção que vai no snapshot), `falhas.js`, `ocorrencias-da-revisao.js` (desde 24/11/2026, a revisão que terminou sem publicar e sem decisão: o registro durável com o motivo e a origem, uma linha INFO no `farol.log` quando o evento ainda não tinha linha própria, e a leitura que vai em `ocorrencias` de `GET /api/usage`; quem registra são `estado-antes-da-fila.js` (o PR fechado antes da fila), a recusa na boca, a conferência antes de abrir a sessão e o vigia, o `estacionar`, a queda da sessão e a retentativa que não volta). Só mede: não há teto de gasto, e o consumo não barra revisão (decisão de 16/11/2026, `test/sem-teto-de-gasto.test.js`) |
| Histórico | `historico-decisoes.js` (o histórico das resolvidas atrás de uma interface só: no banco da telemetria ou no `resolved` do `decisions.json`, com o cache do recorte leve e a fila do que o banco recusou; todo leitor e escritor do histórico passa por aqui), `historico-na-subida.js` (a abertura, a importação, a cópia e a marca na subida, separadas do consumo), `busca-do-historico.js` (a definição da busca e dos filtros, que o SQL também usa), `snapshot-decisions.js` (as 30 resolvidas mais recentes que vão no snapshot), `historico-paginado.js` (a consulta paginada de `GET /api/decisions`), `detalhe-da-decisao.js` (o detalhe de `GET /api/decision`, com os checks do head, a execução, os critérios do card, os achados, as rodadas e o tamanho do PR), `historico-csv.js` (o recorte em CSV de `GET /api/decisions?formato=csv`), `criterios-do-card.js` (a conferência do campo opcional `criteriosDoCard` do envelope, que só informa a tela), `numeros-do-time.js` (os números de 30 dias por autor de `GET /api/team`) |
| Resto | `jira.js` (compõe `lib/jira/`), `pushback.js` (contestação do autor), `padroes-do-time.js`, `diagnostico.js`, `saude-do-motor.js` (no ar desde, commit, disco e telemetria, no `doctor`), `limite-gh.js`, `orcamento-busca.js`, `saida-ordenada.js`, `guardas-da-sessao.js`, `estado-do-boot.js` (o que o boot ajusta no estado gravado) |

### `tools/`

| Caminho | Papel |
|---|---|
| `tools/check-syntax.js` | `npm run check`: `node --check` em todo `.js` descoberto |
| `tools/quality/` | `npm run lint`: `gate.js` (ratchet contra `baseline.json`, só para baixo), `rules.js` e `strip.js` (as regras e o removedor de strings e comentários), `higiene.js` |
| `tools/rodar-testes.js` | `npm test`: `node --test` com teto de 4 de concorrência, sobre os testes do motor (`tools/descoberta-de-testes.js` monta os padrões, sem o front) |
| `tools/hooks/pre-push` | Recusa push direto na `main` e roda o gate. Instala com `npm run hooks:install` |
| `tools/farol-parear.js` | Imprime um código de pareamento da API no stdout; `--revogar-todas` |
| `tools/provar-imagem.sh` | Prova a imagem do container com ele de pé (saúde, 404 da raiz, 401 sem token, sonda, parada com código 0 e as três recusas da instância hospedada), o `pnpm` na versão fixada e a instalação da ferramenta técnica sem acesso à origem. É o que o job `imagem` do CI roda; não publica nada nem clona o repositório privado |
| `tools/jira-mcp.js` | O servidor MCP local do Jira que a sessão usa. Recebe só o id do site e lê a credencial do disco |
| `tools/diagnosticar-legados.js` | Leitura: o que há de formato antigo no disco (o `tools/simular-politica.js` saiu em 17/11/2026: a única alternativa que ele simulava era o desfecho em espera) |
| `tools/replay-saida-review.js` | Replay offline da saída pública única, sem modelo ([`docs/CONSUMO-REVIEWS.md`](docs/CONSUMO-REVIEWS.md)) |
| `tools/replay-contexto.js`, `tools/benchmark-contexto.js`, `tools/comparar-contexto-engine.js`, `tools/medir-parser-frontend.js` | Medição do mapa de contexto e do parser, sobre fontes sintéticas e sem modelo |
| `tools/provar-fontes-github.js` | Prova de aquisição das fontes de um PR público, só leitura, com `FAROL_HOME` temporário |
| `tools/comparar-consumo-sqlite.js` | Prova da migração do consumo para o banco sobre uma cópia dos JSON: grava o que `GET /api/usage` e a chave `usage` do snapshot devolvem (7, 30 e 90 dias, filtros e páginas) em JSON de chaves ordenadas, lendo da memória (`--modo json`) ou do banco migrado (`--modo banco`), para comparar com `cmp`, e mede a rota |
| `tools/medicao/contagem-dobrada.js` | Compara, num stream capturado de sessão, a soma do acumulador de uso com a soma por mensagem |
| `tools/git-env.js`, `tools/nao-e-fonte.js`, `tools/descoberta-de-testes.js` | Apoio das ferramentas: o ambiente do `git`, as pastas que nenhuma ferramenta abre, os padrões de teste do motor |

## Invariantes do projeto

Não se negociam. Mudar um deles é decisão do dono, com teste junto.

1. **O motor roda em Node puro, sem dependência npm de runtime.** `npm ls --omit=dev` não lista nada.
   A única exceção é o parser sintático `@babel/parser`, que não é resolvido em `node_modules`: o
   artefato que o motor usa é o de `assets/third-party/babel-parser/`, na versão do `manifest.json`
   de lá (7.28.5), conferido por hash (`lib/parser-runtime.js`). O pino em `devDependencies` existia
   para reproduzir esse artefato e hoje diverge dele (8.0.10, por um bump automático): é pendência
   aberta, e não muda o que roda. Não adicione pacote. O SQLite da telemetria é o `node:sqlite`,
   do próprio Node, e não pacote.
2. **Dados em `~/.farol`.** O estado do motor mora todo lá, e no container é o volume que
   persiste. O motor não escreve na pasta do código nem no diretório de trabalho, e no boot não
   escreve na pasta temporária (`test/boot-vazio.test.js`). As duas escritas fora de `~/.farol`
   estão em "Onde mora o dado".
3. **Log sem ruído.** O `farol.log` é a fonte do diagnóstico. `log()` grava qualquer nível, e hoje
   há, além de ERROR e WARN, algumas linhas INFO de evento que explica uma decisão (por exemplo,
   por que o automático foi segurado num PR). O que se espera de quem escreve log novo: falha, ou
   o motivo de uma decisão que alguém vai perguntar depois; nunca passo normal nem sucesso de
   rotina, e no máximo uma linha por mudança de estado, não uma por ciclo. A
   classificação de falha mora só em `lib/log-taxonomy.js`: falha nova se cadastra lá e passa a
   valer no retry e no diagnóstico de uma vez. Não escreva regex de erro em outro lugar.
4. **Nada é postado no GitHub sem gate.** Detalhe logo abaixo.
5. **Só Linux.** `lib/node-runtime.js` recusa outra plataforma, e não existe ramo de sistema
   operacional no código. Não crie um.
6. **Texto de tela e comentários em português, sem travessão.** Use vírgula, parênteses ou dois
   pontos.

### O invariante 4: nada é postado sem gate

É o coração do motor. As regras que valem hoje, cada uma com o lugar em que mora; o porquê e os casos
de origem estão em [`docs/REVIEW-GATES.md`](docs/REVIEW-GATES.md).

**Uma boca só.** Toda escrita de review passa por `postReview` (`lib/engine/decision.js`): revisão
automática, desfecho sem mesa, reenvio, a liberação das esperas do CI gravadas antes e o clique
(`POST /api/decide`, sem tela). As postagens do mesmo PR entram em fila, uma por vez.
Dentro dela, `postReviewOnce` recusa, nesta ordem:

- pendência na memória de rodadas, só com `reviewRoundsMode: "enforce"` e fora do clique
  (`lib/engine/review-rounds.js`);
- instância isolada e PR da própria conta (`lib/engine/postagem-portao.js`);
- payload fora do formato;
- credencial no texto (`lib/engine/credencial-no-texto.js`): responde `credencial_no_texto` citando
  só os campos, nunca o valor;
- linguagem interna no texto público (`lib/engine/public-review.js`): corpo e comentários inline não
  citam ferramenta, modelo, automação nem a própria conta em terceira pessoa; responde
  `internal_language`. Na revisão automática o texto barrado é reconstruído uma vez
  (`lib/engine/desfecho-da-revisao.js`);
- conta sem token no `gh`: não posta, para o review nunca sair assinado por outra identidade.

Entre a credencial e a linguagem entra a recusa por critérios inconsistentes
(`lib/engine/review-criteria.js`). E, já lendo o GitHub, logo antes do envio:

- a avaliação técnica na hora de aprovar (`lib/technical-review/publication.js`);
- PR mergeado ou fechado: APPROVE e REQUEST_CHANGES não saem; COMMENT sai. Estado desconhecido não
  cancela. Para item que chegou sem autor, o autor é lido aqui e a recusa de PR próprio é
  conferida de novo;
- dedup por head, abaixo.

**Admissibilidade antes da política.** `shouldAutoApprove` e `shouldAutoReject`
(`lib/engine/approval-policy.js`) decidem primeiro se o resultado pode sair (análise completa,
inventário e rodada fechados, resultado coerente, texto público presente, origem conhecida, nenhuma
lacuna de prova exigida) e só depois consultam a política da conta. As lacunas que impedem APPROVE
saem de `lib/technical-review/evidence.js`; o que separa limpo de com ressalvas é só
`lib/engine/ressalvas.js`. O que é ressalva e o que é lacuna quem decide é o motor, nunca o modelo.
A regra que a ferramenta da avaliação técnica não executou por falta de declaração do repositório
(`not-run` com causa `sem-declaracao`; `naoExecutadaPorFaltaDeDeclaracao`,
`lib/technical-review/verdict.js`) não é pendência, lacuna nem ressalva, e a sessão não a recebe
como regra a avaliar (22/12/2026, `test/regra-sem-declaracao.test.js`).
No PR de sincronização entre branches contínuas sem defeito (`lib/engine/pr-de-sincronizacao.js`,
critério do app), a falta de card e os itens de processo não são ressalva e o resultado é limpo.

**Análise incompleta relança na hora** (pedido do dono de 22/12/2026, detalhe em
[`docs/REVIEW-GATES.md`](docs/REVIEW-GATES.md#ressalva-e-lacuna)). A rodada concluída que volta
com lacuna ainda exigida que não é defeito do PR é relançada no mesmo commit no ciclo seguinte, em
toda tentativa, até o teto de 6 rodadas complementares por commit (`lib/engine/espera-prova.js`,
`lib/engine/busca-da-prova.js`); no teto a análise incompleta vira ressalva e o parecer sai. O
recuo crescente (15 minutos até seis horas, `lib/engine/recuperacao-prova.js`) ficou só para o
que é de ambiente: a execução interrompida, as pausas e, desde 23/12/2026, a rodada em que a
avaliação técnica não rodou por falha de preparo ou de execução (`naoRodouPorAmbiente`,
`lib/technical-review/verdict.js`), que conta como interrupção: não soma no teto de rodadas de
análise do commit nem no teto conjunto de sessões extras, e tem teto próprio de 6 relançamentos,
que termina no COMMENT neutro (nunca em aprovação). A avaliação que a sessão entregou fora do
formato não é ambiente: segue como lacuna de análise. A rodada complementar aproveita o que a
anterior confirmou no mesmo commit (a leitura provada, o checkpoint, os achados e as avaliações
técnicas já aceitas pelo audit, `lib/technical-review/avaliacoes-aceitas.js`, só com todas as
identidades medidas conferindo) e fecha o que faltou. Isso não dispensa item que faltou nem
afrouxa portão: a avaliação reapresentada passa pelo audit de novo.

**Diff vazio que só alinha a história** (regra do dono de 19/11/2026,
`lib/engine/diff-vazio-de-linhagem.js`). O sync ou merge-back do GitFlow que não muda nenhum
arquivo, mas traz os merge commits das releases, é aprovado pelo motor, de qualquer autor, sem
sessão do Claude e sem ler o card. Logo depois do preparo das fontes, quando o inventário aponta
zero arquivos no head da revisão, o motor faz uma medição própria e estável pela conta do PR: a
leitura do PR (head, base, arquivos e commits), a lista paginada de arquivos vazia, a lista
paginada de commits com os pais e a mesma leitura do PR de novo, igual. Além da contagem do
GitHub, a tree do head tem de ser a tree do merge-base com a base (o merge-base do preparo quando
ele mediu a mesma base, senão o do compare). Com pelo menos um merge
commit (dois ou mais pais) sai APPROVE de texto fixo ("Este PR não muda nenhum arquivo em relação
à base (diff vazio no commit `abc1234`); ele só alinha a história, trazendo N merge commits.
Aprovo."); sem merge commit é PR vazio por engano e sai um COMMENT neutro, sem aprovar nem pedir
mudanças. Medição que falha, diverge, lê outro head ou acha tree diferente segue o caminho normal, e a lista de commits
cortada (o GitHub para em 250) só prova o merge commit que achou. Continua valendo: a origem do
dono, o PR da própria conta (encerra sem postar), o head que andou (marca `stale_head`), o dedup por head, a política da conta para o
parecer limpo, os checks obrigatórios com o tratamento de sempre (não seguram, viram aviso no
card) e todos os portões de `postReview`. Com `reviewRoundsMode: "enforce"` a revisão segue o
caminho normal. A avaliação técnica na publicação aceita o APPROVE só pela prova que o motor
grava na memória (`technicalApprovals`, com `diffVazio` no mesmo commit do payload, a marca de
origem do motor e sem relatório), e a prova sai da memória quando a postagem não sai e não vai ao
reenvio. A falha passageira vai ao reenvio: o do APPROVE é o normal, com o aviso da aprovação; o do
COMMENT neutro, no formato do desfecho sem mesa, confere cancelamento, estado e head de novo e
publica como `commented_inconclusive`, sem escrever no dossiê. A decisão
fica no histórico com `caminho: 'diff_vazio_linhagem'` (projetado para a tela) e `linhagem`
(`commits` e `mergeCommits`), e uma linha INFO no `farol.log`. Travado em
`test/diff-vazio-de-linhagem.test.js`. O fluxo da aprovação sem sessão mora em
`lib/engine/aprovacao-sem-sessao.js`, comum a este caminho e ao sync por herança.

**Sync por herança** (decisão do dono de 24/11/2026, detalhe em
[`docs/REVIEW-GATES.md`](docs/REVIEW-GATES.md#sync-por-herança)). No PR de sincronização, o motor
mede antes da sessão a procedência (`lib/engine/procedencia-do-sync.js`): head contínuo, ou head
de trabalho (`sync/*`) cujo merge commit mais recente traz como segundo pai a foto de uma branch
contínua ou bancada, com o primeiro pai na linhagem da base. A foto só vale como estado revisado
da origem: a ponta atual dela, ou o merge commit de um PR mesclado nela (commit no meio da
história da origem não é foto, e a revisão é completa). O arquivo do diff idêntico à foto, que
a base no momento do merge (o primeiro pai, nunca a ponta atual) não mexeu, que não importa nada
que o sync mudou e que não tem bloqueio aberto de rodada anterior é herdado
(`lib/engine/sync-por-heranca.js`): entra como terceira fonte de herança, fica em
`coverage.inherited` pela marca do motor (`result.herancaDoSync`; a do modelo é descartada) e não
é lido nem cobrado. A sessão lê o resto; o achado técnico num herdado é dívida herdada da origem e
não bloqueia. Sem nenhum arquivo a ler, sai APPROVE de texto fixo sem sessão
(`lib/engine/sync-sem-sessao.js`), com as mesmas condições e portões do diff vazio, a avaliação
técnica rodada antes (achado fora dos herdados abre a sessão) e a prova `syncPorHeranca` na
memória do motor. Falta de dado nunca vira herança. A decisão leva `caminho: 'sync_por_heranca'`
(ou `'sync_por_heranca_sem_sessao'`) e `herancaSync`, e uma linha INFO no `farol.log`. Travado em
`test/procedencia-do-sync.test.js`, `test/sync-por-heranca-*.test.js`, `test/sync-sem-sessao.test.js`
e `test/sync-engine-ai-1489.test.js`.

**Decisão sem mesa.** Regra do dono de 17/11/2026: o revisor nunca espera decisão de gente, e não
existe mais mesa ("Precisa de você"). `config.conta` traz `autoReview` (o liga e desliga do
monitoramento) e os três desfechos, que só aceitam o autônomo (`approve`, `approve`,
`request_changes`): `normalizarPolitica` (`lib/engine/contas-config.js`) converte o `wait` antigo
e registra a conversão numa linha de log, uma vez. O que não sai sozinho por falta de confiança no
resultado (origem sem marca, admissibilidade que falha, inventário ou rodada abertos, lacuna de
prova depois do teto, critérios inconsistentes, bloqueio só de estado) segue o desfecho sem mesa
(`lib/engine/desfecho-sem-mesa.js`): até 2 rodadas extras no mesmo commit, com recuo (e um teto
conjunto de 6 sessões extras por head somando a busca da prova), e esgotado um COMMENT neutro,
montado só pelo motor e passando pelos mesmos portões, dizendo o que foi revisado e o que não deu
para concluir. Antes de postá-lo o motor relê o PR: mesclado, fechado, ilegível ou com o head
andado, não posta (a label de revisão de outra conta não conta mais, desde 22/12/2026). Depois dele, commit novo abre a rodada
automática (`rereview-stale.js`). Cancelamento e label retirada encerram sem postar e sem relançar. Nunca APPROVE nem REQUEST_CHANGES sem admissibilidade. Texto recusado
(credencial, ou linguagem depois da reconstrução) vira o COMMENT mínimo, sem o texto do modelo. PR
fechado, PR próprio e instância isolada encerram sem postar; head que andou deixa o PR na fila do
head novo; o reenvio nunca desiste para uma pessoa (recuo longo só para falha passageira; a recusa
permanente vai ao desfecho sem mesa). A varredura adota a pendência sem
caminho automático, inclusive a mesa gravada antes: nenhuma fica parada para sempre. Bloqueio que
a sessão declara com causa de estado (CI, conflito, dependência, fora do diff) não reprova.

**Dedup por head.** Uma aprovação ou reprovação publicada encerra aquele commit para a conta: antes
de postar na revisão automática, o motor lê os reviews da própria conta naquele `commit_id`
(`myReviewStates`), e leitura que falha não envia. Duas vias chegando juntas ao mesmo veredito no
mesmo head postam uma vez. Só commit novo abre rodada nova. Travado em
`test/postagem-dedup.test.js` e `test/postagem-coordenacao-desligada.test.js`.

**Head que anda durante a sessão não recebe o review.** O desfecho confere o head antes de postar; se
mudou, nada sai e a marca `stale_head` deixa o PR na fila da rodada do head novo
(`lib/engine/desfecho-da-revisao.js`).

**PR da própria conta não é revisado.** A revisão nem abre: `motivoParaNaoExecutar`
(`lib/engine/porta-de-execucao.js`) tira o PR do lançamento e `enqueueHeadless`
(`lib/engine/review.js`) o recusa por qualquer caminho, clique inclusive. O que vem depois é o
caso residual, de quando o autor não pôde ser lido antes: o gate responde `pr_proprio`, o portão
recusa APPROVE e REQUEST_CHANGES por qualquer via, e o desfecho posta COMMENT ou, sem texto para
ele, encerra sem postar (`lib/engine/pr-proprio.js`, `lib/engine/espera-pr-proprio.js`). Travado em
`test/pr-proprio.test.js`.

**Espera do CI: o revisor nunca espera o CI** (regra do dono de 17/11/2026), nem para começar a
revisar nem para aprovar. `aguardarCiParaAprovar` e `aguardarCiParaRevisar` saíram da tabela de
preferências (num `config.json` antigo são descartadas na carga): o lançamento não lê os checks,
a decisão e a publicação não os esperam, e o pedido de mudanças sustentado só pelo CI não sai. O
estado do CI chega à revisão como informação (`anexarChecksObrigatorios`,
`lib/engine/checks-exigidos.js`) e vira nota no card da aprovação (`lib/engine/gate-espera.js`);
o merge continua barrado pelo GitHub onde o check é obrigatório no ruleset, e num repositório sem
check obrigatório o APPROVE pode sair com o CI vermelho. O check obrigatório que também falha no
commit atual da base é herdado e não pesa (`separarHerdados`). A espera gravada antes por uma
versão anterior termina sozinha, sem olhar o CI e com o head conferido (`lib/engine/espera-ci.js`).

**A revisão de terceiros não entra na conta.** Decisão do dono de 22/12/2026: marcada (com o
pedido de revisão à conta), a conta revisora faz a revisão dela, independente. A aprovação ou o
pedido de mudanças de outra pessoa no head e a label `<conta>:revisando` de outra conta não
seguram a fila automática, a rodada de commit novo, a retentativa nem o Revisar tudo, e não
encerram o desfecho sem mesa nem o reenvio: nenhum gate de fila lê os reviews de outras contas, e
o APPROVE ou o REQUEST_CHANGES da conta sai mesmo em head que outra pessoa já decidiu. A exceção
que ficou é portão do `postReview`, e não gate de fila: no repositório com avaliação técnica, a
conferência de objeções na publicação (`lib/technical-review/publication.js`, `contextoMudou`) lê
os reviews e os comentários do PR, e o pedido de mudanças ou o comentário com texto que uma pessoa
publica depois da leitura da sessão recusa o APPROVE com "histórico de objeções mudou depois da
revisão" e pede análise nova, que lê a objeção e decide sozinha
(`test/objecoes-novas.test.js`). Esses mesmos reviews entram no prompt da avaliação técnica. Até essa
data valia o contrário (a saída de cena de 20/08/2026 e o gate de consciência de 28/08/2026); a
âncora que essa versão gravava (`skip-comentado.json`) não é mais lida. A lista de quem mais
revisa segue no snapshot, só como informação (`outrosRevisando`, `lib/engine/skip-review.js`).
O que continua segurando o automático é o pedido de revisão retirado
(`lib/engine/pedido-de-revisao.js`): conta que não está mais marcada não revisa sozinha, e o
clique atravessa. Travado em `test/revisao-independente-de-terceiros.test.js`.

**Instância isolada não escreve no GitHub.** Com `FAROL_HOME` fora de `~/.farol`, postagem e label
são recusadas (`blocked: 'instancia_isolada'`, `lib/engine/instancia-isolada.js`), a menos que o
`config.json` dela traga `"instanciaIsoladaPosta": true` (só por arquivo). Com a variável
`FAROL_UPDATE_MANAGER=external` a instância não conta como isolada (`lib/paths.js`). Travado em
`test/instancia-isolada.test.js`.

**Nunca apague nem afrouxe teste de gate.** Os de postagem, dedup por head, espera do CI, PR
próprio, credencial no texto, linguagem pública e instância isolada só mudam junto com a regra, por
decisão do dono.

## Onde mora o dado

O estado mora em `~/.farol` (ou em `FAROL_HOME`, que liga a instância isolada):

| Caminho | O que é |
|---|---|
| `config.json` | Preferências e a conta. Parte só se edita pelo arquivo, com reinício (`port`, `bind`, `socket`, `localAuth`, `hostPublico`, `origensPermitidas`) |
| `workspace/` | O diretório de trabalho de toda sessão de IA. Cinco arquivos do protocolo são regravados a cada boot e prompt que falta é copiado (ver o mapa); o `.claude/settings.json` não |
| `workspace/state/` | Estado do motor: `farol.log`, `decisions.json` (as pendências; o histórico só enquanto o banco não abre, ou a decisão que o banco recusou), `usage.json` (o agregado do consumo), `rerequests-vistos.json` (os pedidos de revisão repetidos já respondidos), dossiês em `authors/`, os materiais da avaliação técnica em `technical-review/`, as avaliações técnicas já aceitas por PR em `avaliacoes-aceitas/` |
| `workspace/state/telemetria.db` | O banco da telemetria (SQLite, com o `-wal` e o `-shm` ao lado): o diário de sessões, as tentativas abertas, os motivos de falha, as ocorrências da revisão (a revisão que terminou sem publicar, com o motivo, até 5.000, desde 24/11/2026) e o histórico das decisões resolvidas (até 3.000, a mais nova primeiro). Abre no `start()`, depois do listen. A cada subida todo JSON do consumo presente é importado (só o que falta) e fica como `<nome>.migrado-<dia>`; o `resolved` do `decisions.json` também é importado (só o que falta), o arquivo original fica copiado como `decisions.json.migrado-<dia>` e o `decisions.json` é regravado só com as pendências. Resolver uma decisão grava no banco antes de regravar o `decisions.json`; a pendência que a queda deixou nos dois sai das pendências na subida seguinte. Se o banco não abrir, o motor grava nos JSON (o histórico, no `resolved`), e o que gravou entra no banco quando ele voltar. Depois da migração o `decisions.json` traz `historicoNoBanco: true`, e o banco fora deixa o histórico indisponível: as regras que tratariam o vazio como "nada decidido" ficam seguradas (`lib/engine/historico-decisoes.js`). Voltar a imagem para antes deste lote exige restaurar o `decisions.json.migrado-<dia>`. Cópia segura e retenção em [`docs/HOSPEDAGEM.md`](docs/HOSPEDAGEM.md#o-banco-da-telemetria) |
| `local-auth/` | Sessões e códigos de pareamento da API, só hash |
| `claude/<id>/` | A pasta de configuração de cada perfil de assinatura do Claude, com o login |
| `jira-credentials.json` | A credencial do Jira, fora do `config.json` |
| `webhook-github.json` | O segredo do aviso do GitHub (`{ "secret": "..." }`, 32 caracteres ou mais), fora do `config.json`. Sem ele a rota do aviso responde 404 |
| `cards/` | O cache dos cards do Jira, por site (`lib/jira/cache.js`) |
| `mcp/` | A configuração do servidor MCP do Jira que a sessão recebe (`lib/engine/jira.js`) |
| `source-cache/` | O cache das fontes de revisão |
| `technical-review/repositories.json`, `toolchains/` | O cadastro por repositório e a ferramenta da avaliação técnica |

Fora de `~/.farol` o motor grava em dois lugares:

- `~/.claude.json`, no HOME do usuário: a confiança do Claude Code no workspace, para a sessão não
  parar no diálogo de "confiar nesta pasta". Antes de alterar, o arquivo que já existia é copiado
  para `~/.claude.json.farol-bak` (`ensureWorkspaceTrusted`, `server.js`).
- uma cópia efêmera da configuração do perfil de assinatura, na pasta temporária do sistema
  (`os.tmpdir()`), quando o motor testa o perfil ou lê o uso do plano. A credencial não é copiada,
  e a cópia é apagada no fim (`lib/engine/perfil-assinatura.js`).

Por causa da primeira, e do que o `gh` e o Claude Code gravam por conta própria no HOME
(`~/.config/gh`, por exemplo), o volume do container é o HOME inteiro do usuário do motor
(`/home/farol`), e não só `~/.farol` ([`docs/HOSPEDAGEM.md`](docs/HOSPEDAGEM.md#o-volume)).

Credencial fica fora do workspace de propósito: o workspace é o que a sessão de IA lê. A chave de
API do perfil do Claude mora no `config.json` e não sai do motor por resposta nenhuma: para fora o
perfil leva só `temChave` (`lib/engine/chave-do-perfil.js`, travado em
`test/chave-de-api-nao-sai.test.js`).

## A API do motor

Escuta em `127.0.0.1:47170` por padrão. Com `config.socket` (o caminho absoluto de um socket Unix, só de arquivo) escuta só no socket, com permissão 600, e a porta TCP não abre: é a hospedagem compartilhada atrás de um proxy ([`docs/HOSPEDAGEM.md`](docs/HOSPEDAGEM.md#hospedagem-compartilhada-sem-docker)). O socket exige `hostPublico` (pelo socket não há porta nem endereço de origem, e a allowlist aceita só o Host público), e por isso a autenticação é sempre exigida; nada lê `req.socket.remoteAddress`, que ali é indefinido. A trava de instância única continua sendo o listen (`lib/escuta-em-socket.js`). A ordem das defesas, em toda requisição
(`lib/http-server.js`):

1. alvo que não é URL responde 400;
2. `GET /api/health` responde `{ "ok": true }` aqui, antes de tudo o mais: é o probe do
   orquestrador, que chega com um Host fora de qualquer lista. Corpo fixo, sem dado do motor;
3. allowlist de Host e Origin (`lib/http-guard.js`). Recusa é 403, sem cabeçalho CORS;
4. origem de `config.origensPermitidas`: a resposta ganha os cabeçalhos CORS, qualquer que seja
   o desfecho dali em diante (`lib/http-cors.js`);
5. `OPTIONS` em `/api/` responde 204 e não executa rota;
6. `POST /api/webhook/github` responde aqui, autenticado pela assinatura do corpo (sem o
   segredo, 404);
7. o cabeçalho `x-farol: 1` em todo outro POST;
8. a autenticação por Bearer quando exigida: sempre no modo hospedado (`config.hostPublico` ou
   `config.origensPermitidas` preenchidos, sem chave que desligue), e também com
   `config.localAuth: "exigir"` ou `bind` fora do loopback (`lib/local-auth/modo.js`).

Fora de `/api/` não há rota: depois da allowlist (item 3), qualquer caminho e qualquer método
respondem 404 com `{ "error": "not found" }`, o mesmo corpo da rota de API que não existe.

`POST /api/webhook/github` (23/12/2026, pedido do dono) é o aviso do GitHub de que um PR mudou.
Responde depois da allowlist e antes do `x-farol` e do Bearer, que o GitHub não manda: quem o
autentica é a assinatura HMAC do corpo (`X-Hub-Signature-256`) com o segredo de
`~/.farol/webhook-github.json`, e sem o segredo a rota responde 404. O aviso é só um despertador:
no commit novo de um PR do panorama carimba o relógio de head quieto na hora e agenda um ciclo
para o fim da espera (com a economia de token desligada não há espera, e o ciclo é adiantado como
nos outros avisos); no PR aberto, reaberto, pronto ou com revisão pedida adianta o próximo
ciclo, com uma segunda tentativa um minuto depois (no máximo um ciclo puxado pelo aviso por minuto). Nada do corpo vira decisão, e quem lê o
PR e posta continua sendo o ciclo, pelos mesmos gates (`lib/engine/webhook-github.js`,
`test/webhook-github.test.js`).

O token nasce em `POST /api/auth/pair`, trocado por um código de `node tools/farol-parear.js`.
Não há cookie, e a recusa do pareamento é uma só, sem dizer se há código esperando. Valor
inválido em `hostPublico`, `origensPermitidas`, `localAuth`, `bind` ou `socket` não vira vazio nem
loopback, nome errado numa dessas chaves não é descartado calado, e `config.json` presente e
ilegível não vira os padrões: nos três casos o motor não sobe (`lib/fronteira-hospedada.js`). O detalhe de hospedagem está em
[`docs/CONFIGURATION.md`](docs/CONFIGURATION.md#para-hospedar). `config.json` ausente é a
instalação nova e sobe, menos com `FAROL_INSTANCIA_HOSPEDADA=1`, que a imagem do container
liga: ali ausente é o volume que não montou, e o motor também não sobe
(`lib/instancia-hospedada.js`, [`docs/HOSPEDAGEM.md`](docs/HOSPEDAGEM.md#variáveis-de-ambiente)).

Toda rota de `/api` está classificada em `lib/local-auth/inventario.js` (34 caminhos; quatro
públicos, cada um só no método dele: o pareamento, o status da autenticação, a saúde e o aviso
do GitHub), e rota
nova sem classe reprova em `test/local-auth-inventario.test.js`. O estado inteiro sai em `GET /api/state` e, por
diferença, em `GET /api/events` (SSE); as chaves do snapshot são lista fechada, travada em
`test/snapshot-chaves.test.js`. A definição do dado é do motor: a tela fatia e formata, não
recalcula. A chave `agora` (18/11/2026) é a hora do motor quando o retrato foi montado, com que o
front mede a diferença de relógio; sozinha ela não vira evento do SSE (`semMudanca`,
`lib/estado-delta.js`). Na revisão em curso, `activeSessions` leva `ultimoSinalEm`, o sinal de vida
que também o modelo escrevendo renova, no máximo a cada 5 s (`lib/engine/sinal-de-vida.js`). A chave `checagem` (17/11/2026) é a do ciclo de monitoramento em curso, `{ total,
feitas, agora? }`: o ciclo busca os PRs abertos por organização, e é essa a unidade contada
(`lib/engine/checagem-em-curso.js`); fora do ciclo vai `null`, e a contagem empurra o estado no
máximo uma vez por segundo. A chave `doctor` (e `GET /api/doctor`) leva `saude`: `noArDesde` (o
início do processo), `commit` (lido dos arquivos do git do código uma vez por processo; `null` na
imagem, que não leva a pasta `.git`), `disco` (`livreBytes` e `totalBytes` da pasta de dados, por
`fs.statfs`), `telemetria` (`consumoNoBanco`, `historicoNoBanco` e `ultimaEscritaEm`, pela hora do
arquivo do banco e do `-wal`) e `medidoEm` (`lib/engine/saude-do-motor.js`). Na revisão em curso, o
`progresso` leva `arquivoAtual` na etapa do código: o último arquivo lido pelo mesmo sinal que conta
os lidos, em caminho relativo do PR.

Desde 19/11/2026 (redesenho, lote 1) o snapshot leva mais três dados para o Radar, todos projeção
do que o motor já decide, sem regra nova de gate, fila ou postagem:

- `deFora`: a lista dos PRs pedidos à conta (a `queue` e os do panorama com `mine`) que o motor
  não vai revisar sozinho, `[{ key, url, title, author, repo, number, motivo, detalhe, desde,
  head }]`, montada por `lib/engine/de-fora.js`, pura e sem log. Os motivos, na ordem de
  precedência: `estacionado` (detalhe `{ tipo, motivo }`), `pedido_retirado`, `regra_manual` (detalhe `{ source, organization?, author? }` de
  `politicaDeInicio`), `auto_desligado` e `ignorado` (sem data). `desde` é epoch em ms ou `null`.
  Regra e automático desligado só valem para PR da fila. Nunca entra PR que o motor ainda revisa
  sozinho (fila comum, conflito com a base, que só segura com a economia de token ligada, limite
  do plano, retentativa automática, em revisão ou esperando vaga) nem PR próprio; rascunho não é motivo. A `queue` não muda: tirar estes PRs
  da Fila e da contagem é da tela. Os motivos `outra_conta` e `decisao_de_gente` saíram em
  22/12/2026, com a regra: esses PRs o motor revisa sozinho. O pedido retirado vem de
  `engine.seguradoPorGente` (`lib/engine/segurado-por-gente.js`), gravado onde o motor já decide
  segurar (`bloqueiaAutomatico`, a recusa na boca da sessão e a leitura do pedido),
  apagado quando o gate deixa de segurar e quando o PR sai do panorama. O registro guarda o
  `updatedAt` do PR, e a projeção o ignora quando o PR mudou depois dele, mesmo que o gate não
  tenha rodado de novo (limite do plano, conta sem token). O pedido retirado vai sem `head` (o
  gate do pedido não lê o head). É memória: o reinício zera, e o próximo ciclo que segura grava
  de novo.
- `emRetentativa`: `{ [key]: { tentativas, aPartirDe } }` da retentativa por PR
  (`engine.retryAfterNet`); `aPartirDe` é o epoch a partir do qual ela roda, ou `null`.
- `card` em cada `activeSessions[]`: a chave do card do Jira lido pela sessão, gravada logo depois
  da leitura (`cardNaSessao`, `lib/engine/jira.js`); ausente enquanto o card não foi lido ou
  quando a leitura falhou.

As rotas, todas em `lib/http-server.js`:

| Método | Rotas |
|---|---|
| `GET` | `/api/health`, `/api/auth/status`, `/api/state`, `/api/events` (SSE), `/api/decision`, `/api/decisions`, `/api/team`, `/api/usage`, `/api/log`, `/api/log/triage`, `/api/diagnostics`, `/api/doctor` |
| `POST` | `/api/webhook/github`, `/api/auth/pair`, `/api/auth/sessions`, `/api/auth/revoke`, `/api/check`, `/api/review`, `/api/cancel`, `/api/decide`, `/api/ignore`, `/api/restore`, `/api/pushback`, `/api/settings`, `/api/accounts/edit`, `/api/team/remove`, `/api/claude/profile-test`, `/api/claude/profile-add`, `/api/claude/login-web/start`, `/api/claude/login-web/code`, `/api/claude/login-web/cancel`, `/api/jira/credential`, `/api/jira/credential/remove`, `/api/jira/test` |

`POST /api/decide` (o clique da mesa antiga) continua na rota, sem tela que a chame e sem
pendência que espere por ela: tirá-la exigiria apagar os casos de clique dos testes de portão,
que só mudam por decisão do dono ([`docs/REVIEW-GATES.md`](docs/REVIEW-GATES.md#a-decisão-sem-mesa)).
O evento `needs-decision` saiu do SSE em 17/11/2026: não há mais mesa.

Nem toda rota tem tela. O front lê o estado pelo SSE e só chama `GET /api/state` (que serve
também a `tools/diagnosticar-legados.js` e a quem consulta à mão) para reler `config.people` logo
antes de gravar um perfil ou uma pessoa nova, para o corpo de `people` sair do mapa atual do motor e
não apagar o que outra aba gravou. Não usa `GET /api/log`, `GET /api/log/triage` nem
`POST /api/jira/credential/remove`. Do perfil do Claude, desde 28/12/2026 a tela cria o de
assinatura (`POST /api/claude/profile-add`, que só acrescenta: do corpo sai o nome, e o id nasce
no motor) e mostra qual perfil a próxima sessão usa (`claudePerfis.emUso` no snapshot); não remove
perfil nem cria o de chave: a chave de API entra por chamada direta à API (com o Bearer do
pareamento e `x-farol: 1`). Desde 19/11/2026
(redesenho, lote 6, decisão 3 do desenho) o Sistema faz pela tela o login da assinatura (as três
de `POST /api/claude/login-web/*`, só no perfil de assinatura) e a troca da credencial do Jira
(`POST /api/jira/credential`): o token e o código ficam em campo mascarado fora do estado da
tela, vão só no corpo do POST e são apagados do campo antes do envio, e da resposta a tela lê só
o `ok` e a frase da recusa. Os corpos estão em
[`docs/CONFIGURATION.md`](docs/CONFIGURATION.md#chamar-a-api-sem-tela) e no
[`web/README.md`](web/README.md).

Das preferências de `POST /api/settings`, o front edita `parallelReviews`, `reviewModel`,
`reviewEffort`, `reviewFast`, `intervalSeconds`, `reReviewResume`, `autoPushback`,
`economiaDeToken` (24/12/2026; mudar a chave dispara um ciclo na hora) e `people`, e
manda `claudeProfileId` com `claudeProfiles` só no Subir na ordem dos perfis (a lista remontada
sem chave nem pasta, que o motor repõe por `patchDaTela`). Só mudam pela API ou pelo arquivo:
`jiraSites`, criar perfil de chave de API e remover perfil do Claude, `globalParallelReviews` e `debugSpawns`. `soundEnabled`, `theme` e `autostart`, da tela antiga, e
`aguardarCiParaAprovar` e `aguardarCiParaRevisar`, que saíram em 17/11/2026 (o revisor nunca
espera o CI), não estão na tabela: voltam em `ignoradas`, e num `config.json` antigo são
descartadas na carga (`test/preferencias-sem-leitor.test.js`).

O snapshot leva só as 30 decisões resolvidas mais recentes. O histórico inteiro (até 3.000, a
mais nova primeiro) sai em `GET /api/decisions`, uma página por vez
(`lib/engine/historico-paginado.js`; no banco, filtrado e paginado no SQL pelas colunas que
`lib/engine/busca-do-historico.js` calcula). Todos os parâmetros são opcionais:

- `page` (a partir de 1) e `pageSize` (padrão 30, teto 100);
- `q`, até 200 caracteres: busca sem caixa e sem acento em repositório, número, título, autor do
  PR e chave do card. Os termos são separados por espaço e todos têm de aparecer. Hífen e
  sublinhado fazem parte do termo: `proj-9` casa com `PROJ-9`, e não com "proj" num campo e 9
  em outro. Busca que fica sem letra nem dígito (`-`, `_`, só espaço) vale como sem busca;
- `veredito`: filtra pelo que foi publicado no PR (o `action` do item), não pelo parecer da
  sessão (`verdict`). Aceita `approve`, `request_changes`, `comment` e `skip`, que é o que não
  foi postado (pulado na mesa, substituído por rodada nova, PR já mergeado ou fechado, aprovação
  que deixou de ser necessária). Item sem `action`, ou com outro valor, entra em `skip`;
- `repo`, até 200 caracteres: `dono/nome` exato, sem caixa, com os espaços das pontas aparados;
- `desde` e `ate`, os dois inclusivos: o dia `AAAA-MM-DD` de calendário (sem 31/02), no fuso do
  motor (`FUSO_DO_DIA`, o mesmo do dia do consumo), comparado com a hora em que a decisão foi
  resolvida (`resolvedAt`). Vale um só, ou os dois; `ate` antes de `desde` é recusado pelo campo
  `ate`. Com período, decisão sem hora de resolução fica de fora.

Responde `{ ok, page, pageSize, total, pages, items, repos, recentes7Dias }`: `total` e `pages`
contam o que passou nos filtros, `recentes7Dias` conta as resolvidas nos últimos 7 dias, hoje
incluído, no fuso do motor, sem os outros filtros, e `repos` são os repositórios de todo o histórico, uma entrada por
repositório (sem diferenciar caixa, com a grafia do item mais recente). Cada item sai pela
mesma projeção do snapshot (`decisionForUi`), e as pendentes ficam só no snapshot. Parâmetro
inválido ou repetido responde 400 com `{ ok: false, code: "parametro_invalido", campo }`;
página além do fim responde 200 com `items` vazio. Campo torto num item guardado (título ou
autor que não é texto) conta como vazio na busca. Com o histórico indisponível (o banco que o
guarda não abriu ou não respondeu, `lib/engine/historico-decisoes.js`) responde 503 com
`{ ok: false, code: "historico_indisponivel" }`. A rota só lê: não altera o histórico e não
escreve no log, nem no 200, nem no 400, nem no 503. Com `formato=csv` (o único formato) a mesma
rota responde o recorte filtrado inteiro, sem página, como `text/csv` para baixar
(`lib/engine/historico-csv.js`): escape de CSV, apóstrofo na frente do campo que começaria com
`=`, `+`, `-` ou `@` (também depois de espaço), tabulação ou retorno de carro, marca de ordem de bytes e linhas em LF.

`GET /api/decision?key=` responde `{ found, decision }` com a decisão mais recente do PR (a
pendente antes da resolvida), ou, com `id`, aquela decisão do PR (a rodada antiga, ou a resolvida
quando há uma pendente); `id` fora da forma (letras, dígitos, hífen e sublinhado, até 64) ou
repetido responde 400 com `{ ok: false, code: "parametro_invalido", campo: "id" }`. A decisão sai
pela mesma projeção e, só nesta rota (`lib/engine/detalhe-da-decisao.js`), com três chaves quando o
motor as tem:
`checks` (os checks obrigatórios do head lidos no fim da revisão: `conferidoNoHead`,
`semExigencia`, `naoVerdes` e `herdados`, cada um `{ nome, estado }`; gravados nas provas da
decisão desde 17/11/2026, e ausentes nas anteriores; a lista dos verdes o motor não guarda),
`execucao` (do diário de consumo, a rodada desta decisão: as tentativas de revisão do mesmo PR
registradas depois da criação da decisão anterior do PR e até a criação desta, e não pelo
`sessionId`, que a retomada repete entre rodadas; `tentativas`, `modelos` e, quando todas as
tentativas sabem, `duracaoMs`, `custoUsd` e `custoEstimado`; `inicioIncerto` quando não há decisão
anterior e o histórico está no teto, e a anterior pode ter sido descartada; com o histórico
indisponível a chave não sai) e `criteriosDoCard` (os critérios do card um a um, `{ texto, atende }`,
com `atende` `true`, `false` ou `null`, como a sessão os declarou no campo opcional do envelope e
as provas da decisão os gravaram;
`lib/engine/criterios-do-card.js` limita a 20 itens de até 300 caracteres. Ausente quando a sessão
não leu critérios no card, e nas decisões anteriores a 17/11/2026). Desde 17/11/2026 também saem
`achados` (os achados da sessão da memória de rodadas, pelo `roundId`: `severidade`, `titulo`,
`resumo`, `arquivo`, `linha`, `situacao` e, gravado nas provas daqui em diante, `trecho`, as
linhas do lado do head em volta da linha quando ela está no diff, nunca de caminho protegido nem da
pasta redigida, com a máscara de segredo aplicada no patch inteiro antes do corte; o caminho só sai
quando está no inventário do diff da decisão ou, sem inventário, quando é relativo ao PR),
`rodadasDoPr` (as decisões do mesmo PR em ordem de criação, `{ itens: [{ id, rodada, em, head,
parecer, publicado, pendente? }], inicioIncerto? }`) e `tamanhoDoPr` (`arquivos` do inventário e,
nas decisões gravadas daqui em diante, `adicoes` e `remocoes`). O campo não entra em gate
nenhum: não muda veredito, ressalva, lacuna nem admissibilidade, e quem decide o card na política
continua sendo `cardMet` e `cardParteDestePr` (`test/criterios-do-card.test.js` roda a mesma
revisão com e sem ele).

`GET /api/team` é a lista dos dossiês; o autor com PR revisado nos últimos 30 dias leva
`numeros` (`lib/engine/numeros-do-time.js`): `janelaDias`, `prs` (PRs cuja primeira revisão
publicada caiu na janela), `aprovadosDePrimeira`, `rodadas` (as revisões publicadas desses PRs) e
`bloqueios` (quantas delas pediram mudanças).
Com o histórico no teto, o PR da decisão mais antiga guardada não conta e os números levam
`historicoNoTeto`: valem para os PRs com histórico completo. Histórico indisponível tira a chave de
todos. `GET /api/usage` traz `repos`, o custo e as
tentativas do período por repositório (nome vazio é o que não é de PR), com os mesmos filtros.
Desde 19/11/2026 (redesenho, lote 2) aceita também `profile` (o perfil do Claude), `author` (o
autor do PR, das decisões pelo `ref`), `pageSize` (padrão 8, teto 50) e `formato=csv` (o recorte
do histórico inteiro, sem página, com o escape do CSV do Histórico; outro formato é 400 com o
campo), e responde com `thinkingTokens`, o custo por modelo, o `gatilho` de cada sessão
(`primeira`, `commit_novo`, `rodada_extra` ou `contestacao`, gravado no registro de consumo daqui
em diante por `lib/engine/gatilho-da-sessao.js`; o antigo sem marca conta como `primeira` na
revisão e `contestacao` no pushback), `porGatilho` e, por linha da página, `decisaoId`, `etapas`,
`card` e `arquivosLidos` da decisão da rodada (`lib/engine/consumo-das-sessoes.js`). O contrato
inteiro está em [`docs/CONSUMO-REVIEWS.md`](docs/CONSUMO-REVIEWS.md#get-apiusage). Na `execucao`
de `GET /api/decision` entram `perfis` (os perfis do Claude da rodada) e `sessoes`, as tentativas
uma a uma, da mais antiga para a mais nova (até 20): `{ id, em, modelo, perfil, status, gatilho,
retomada, duracaoMs?, custoUsd? }`. Nada disso entra em regra de gate, fila ou postagem.
Desde 24/11/2026 `GET /api/usage` traz também `ocorrencias`, as revisões do período e do `repo`
que terminaram sem publicar e sem decisão, com o motivo e a origem
(`lib/engine/ocorrencias-da-revisao.js`; fora do CSV e do snapshot).
Em `people` de `POST /api/settings`, a pessoa sem papel nem competência fica (o "Adicionar
pessoa" do Time) quando a chave tem forma de login do GitHub (`parsePeople`, `lib/parse.js`).

## Como rodar e testar

- **Rodar**: `node server.js` ou `npm run server`. Nos dois o `server.js` confere plataforma e
  Node nas três primeiras linhas (`assertExternalNodeRuntime`); o `npm run` confere também antes,
  pelo `preserver`. Node
  `>=24.22.1 <25`, Linux, com `gh` e `claude` no PATH do usuário. Não rode como root: o Claude Code
  recusa o modo headless com uid 0, e toda revisão morreria no spawn.
- **Gate do motor, antes de qualquer entrega**: `npm run check && npm run lint && npm test`. O `lint` é
  ratchet: reprova contagem que sobe contra `tools/quality/baseline.json`. Corrigiu dívida?
  `npm run lint:update` trava o número mais baixo. A baseline nunca sobe à mão.
- **Nunca passe de 4 de concorrência** na suíte (`FAROL_TEST_CONCORRENCIA`, de 1 a 4).
- **Gate do front**, em `web/`: `NODE_AUTH_TOKEN=$(gh auth token) npm ci && npm run audit && npm run typecheck && npm run lint && npm test && npm run build && npm run test:servidor`
  (o que o job `web` do CI roda; o último só em Linux, sobre o build).
- **Fora de Linux** o motor não roda (`lib/node-runtime.js` recusa): rode o gate num Linux com
  Node 24.22.1 (WSL, por exemplo). O CI roda em `ubuntu-latest`.
- **A imagem do container**: `docker build -t farol-biuder-motor:dev .` e
  `bash tools/provar-imagem.sh farol-biuder-motor:dev` (o que o job `imagem` do CI roda). O
  check obrigatório `ci` exige `gate`, `web` e `imagem`. Nada no CI publica a imagem.
- **Instância para olhar**: `FAROL_HOME=/tmp/farol-teste node server.js` sobe o motor sem
  tocar nos dados reais, e por ser isolada não escreve no GitHub. Para trocar a porta, grave
  `{"port": 47180}` no `config.json` dela antes de subir.
- **Instância nova age sozinha.** Com a pasta de dados vazia e o `gh` logado, a conta detectada
  nasce revisando, aprovando e reprovando sozinha. Para subir sem revisar sozinho, grave
  `"autoReview": false` na conta do `config.json` antes do primeiro boot (não existe mais desfecho
  em espera); para não escrever nada no GitHub, a instância isolada. A receita está em
  [`docs/CONFIGURATION.md`](docs/CONFIGURATION.md#a-conta-revisora-e-a-política) e é provada em
  `test/conta-detectada.test.js`.
- **Stub da sessão**: `FAROL_HEADLESS_CMD` substitui o `claude` headless (imprima um envelope
  `{"result": "..."}` no stdout). É o que os testes usam.
- **Teste novo que sobe a `Engine`** fixa `FAROL_HOME` numa pasta temporária antes de importar o
  `server.js`: os caminhos são constantes de módulo, lidas na carga. O construtor da `Engine` não
  abre o banco da telemetria (o diário fica nos JSON, como antes); quem abre, importa e reconcilia
  as tentativas é `iniciarConsumo` (`lib/engine/telemetria-do-motor.js`), que o `start()` chama
  depois do listen. Teste que quer o banco chama `iniciarConsumo(engine)` e o fecha no fim
  (`fecharTodos`, `lib/telemetria/banco.js`, no `after`); o banco também fecha sozinho no `exit`
  do processo. Para ler o diário num teste, use `sessoesDoDiario`, que serve aos dois modos. O
  histórico das decisões abre no banco por `iniciarHistorico` (ou `iniciarTelemetria`, que faz os
  dois); sem ele o histórico fica no `engine.decisions.resolved`, como antes. Para ler o histórico
  num teste, use `decisoesResolvidas`, que serve aos dois modos.
- As buscas do `gh` são só leitura; o que escreve no GitHub passa pelos gates do invariante 4.
- **A trava dos guias**: `test/guias-navegaveis.test.js` confere o índice deste arquivo e dos dois
  guias de `docs/` contra as próprias seções, o mapa do código do README contra o `package.json`, e
  todo link relativo.
