# O motor de mentira

Um motor falso, dentro do próprio front, para rodar e testar as cinco telas num Mac (ou em
qualquer máquina) sem o motor, que só roda em Linux. Nada sai para a rede: o `fetch` que a
sessão do front recebe (`criarApp({ buscar })`, em `src/estado/instancia.ts`) responde às rotas
`/api/*` com fixtures fictícias e abre o `/api/events` como um fluxo SSE de verdade.

## Como ligar

```sh
cd web
NEXT_PUBLIC_FAROL_MOCK=1 npm run dev
```

Abra `http://localhost:3100`: a tela entra direto no Radar, sem código de pareamento.
`NEXT_PUBLIC_FAROL_API` pode ficar sem valor (vale `http://127.0.0.1:47170`, que não é chamado).

O mock só existe no `next dev`. A condição é
`process.env.NODE_ENV === 'development' && process.env.NEXT_PUBLIC_FAROL_MOCK === '1'`: no
`npm run build` o `NODE_ENV` vira `'production'` no bundle, o ramo é morto e nada desta pasta
entra no build (conferido procurando os textos do mock em `.next/` depois do build).

## Como desligar e integrar com o motor real

Suba o dev sem a variável (`npm run dev`, com `NEXT_PUBLIC_FAROL_API` no `.env.local`, como no
[README do front](../../README.md#rodar-contra-um-motor-local)). Como o mock entra só pelo
`buscar` do `criarApp`, o resto do front (cliente, leitores, store, telas) é o mesmo nos dois
casos. Se o navegador guardou o token falso do mock, o motor real o recusa (401) e a tela vai ao
pareamento, como deve.

## Cenários

Escolha com `?cenario=` na URL (por exemplo `http://localhost:3100/radar?cenario=erro`). O
cenário é lido uma vez e fica na `sessionStorage` da aba, para sobreviver à troca de aba. Com a
casca na tela há também um seletor discreto no canto superior direito (troca e recarrega).

| Cenário | O que mostra |
|---|---|
| `cheio` (padrão) | 2 em análise andando pelas cinco etapas, 7 na fila (uma esperando vaga, uma em retentativa, uma esperando clique e, só com a Economia de token ligada no Sistema, uma em conflito com a base), os sete motivos de De fora da fila, postadas hoje com aprovado, pediu mudanças e comentado, 80 decisões no histórico, Time de 8 pessoas, consumo dos últimos 45 dias, Sistema com 2 perfis do Claude e um site do Jira. A cada 2,5 s a simulação avança: linha do feed (`activity`), `state-patch`, a revisão que termina vira postada hoje e a próxima da fila entra; de tempos em tempos um `toast` e um ciclo de checagem |
| `vazio` | Primeiro uso: nada na fila, nada em análise, histórico, Time e consumo vazios. "Revisar um PR" com uma URL do GitHub ainda põe uma revisão para andar |
| `erro` | Motor com `status: error` e a mensagem do `gh`, primeira checagem sem terminar (`lastCheckAt: null`), buscas pausadas pelo limite do GitHub e o perfil principal no limite do plano. Histórico, Time e consumo continuam com dados |
| `sem-motor` | Os dados do `cheio`, mas o fluxo cai a cada 12 s e o motor fica 12 s fora (a reconexão falha com erro de rede), para ver a faixa "Sem motor" e o "Tentar agora" |
| `pareamento` | A tela do código. A tela confere a forma antes de mandar (10 caracteres, A a Z e 2 a 7, por exemplo `ABCDEFGH23`); o mock aceita qualquer código de 6 ou mais. Depois de parear, os dados do `cheio`. O seletor aparece aqui também, já com um código de teste |

Para pular o pareamento, a primeira sondagem de `/api/auth/status` sem token grava um token
falso (`mock_farol_xxx…`) no `localStorage` da aba, e a sessão do front o encontra logo depois e
entra pelo caminho de sempre (não pelo portão). O Sair revoga e volta ao pareamento, que aceita
qualquer código; recarregar a página entra de novo.

## Rotas

Todo POST exige `x-farol: 1`; no cenário `pareamento` toda rota que não é pública exige um token
emitido por `/api/auth/pair` (senão 401). O leitor é o de `src/contratos/` (ou o da tela) que
o front já usa, e `mock.test.ts` passa cada fixture por ele, sem descarte.

| Rota | Fixture (`dados.ts`, `motor.ts`, `consumo.ts`) | Leitor |
|---|---|---|
| `GET /api/auth/status` | `{ exigida: true, autenticado }` | `lerStatusDaAutenticacao` (`contratos/auth.ts`) |
| `POST /api/auth/pair` | token de 43 caracteres, ou `codigo_invalido` | `lerPareamento` |
| `GET /api/events` | `state` com `mundo().snapshot`, depois `state-patch`, `activity` e `toast` | `LEITORES` (`contratos/snapshot.ts`), `aplicarPatch` e `aplicarAtividade` (`transporte/estado.ts`), `lerRecado` (`contratos/eventos.ts`) |
| `GET /api/state` | o mesmo snapshot | `lerPessoasDoEstado` (`time/time.ts`) |
| `GET /api/decisions` | `historico()`: página, `q`, `veredito`, `repo`, `desde`, `ate`, `pageSize`, `formato=csv`, 400 com `campo` | `lerPaginaDoHistorico`, `lerCsv` (`contratos/historico.ts`) |
| `GET /api/decision` | `detalheDaRevisao()`: checks, execução, critérios, achados com trecho, rodadas e tamanho | `lerDetalheDaRevisao` |
| `GET /api/team` | `time()` | `lerTime` (`contratos/time.ts`) |
| `GET /api/usage` | `relatorioDoConsumo()` e `csvDoConsumo()`: `start`, `end`, `kind`, `model`, `repo`, `author`, `profile`, `search`, `page`, `pageSize`, `formato=csv` | `lerRespostaDoConsumo`, `lerCsvDoConsumo` (`contratos/consumo.ts`) |
| `GET /api/doctor`, `GET /api/health` | a chave `doctor`; `{ ok: true }` | (o front não chama) |
| `POST /api/check`, `/api/review`, `/api/cancel`, `/api/ignore`, `/api/restore`, `/api/pushback`, `/api/accounts/edit`, `/api/team/remove` | `{ ok: true }` (ou `{ ok: false, error }`), e o estado muda com `state-patch` | `lerRespostaDeAcao` (`radar/acoes.ts`) |
| `POST /api/settings` | `{ ok: true, config, ignoradas? }` com a config gravada | `lerRespostaDeAcao` |
| `POST /api/auth/sessions`, `/api/auth/revoke` | `sessoesPareadas()`; `{ ok, eraAtual }` ou `sessao_inexistente` | `lerSessoes`, `lerRevogacao` (`contratos/sistema.ts`) |
| `POST /api/claude/profile-test` | os cinco campos do teste | `lerTesteDePerfil` |
| `POST /api/claude/profile-add` | acrescenta o perfil de assinatura por último, sem login; recusa nome vazio e repetido | `lerPerfilAdicionado` |
| `POST /api/claude/login-web/start`, `/code`, `/cancel` | login aberto, concluído e cancelado | `lerInicioDoLogin`, `lerFimDoLogin`, `lerCancelamentoDoLogin` |
| `POST /api/jira/test`, `/api/jira/credential` | `{ ok: true, quem }`; `{ ok: true }` | `lerTesteDoJira`, `lerGravacaoDaCredencial` |

Rota desconhecida responde 404 com `{ "error": "not found" }`, como o motor.

## Arquivos

| Arquivo | Papel |
|---|---|
| `cenario.ts` | Os cenários e a leitura de `?cenario=` com a `sessionStorage` |
| `dados.ts` | As fixtures, na forma crua que o motor emite, montadas a partir de `agora` com sorteio de semente fixa. Pessoas, repositórios (`biudtech-exemplo/*`, `loja-exemplo/*`), cards e contas são fictícios |
| `consumo.ts` | O relatório de `GET /api/usage`, com as somas feitas aqui |
| `motor.ts` | O estado em memória, a simulação e o que cada rota faz |
| `busca.ts` | O `fetch` falso: latência, `AbortSignal`, autenticação, SSE e a queda do `sem-motor` |
| `index.ts` | A instância da aba (carregada por import dinâmico) |
| `SeletorDeCenario.tsx` | O seletor discreto, montado na casca só no modo mock |
| `mock.test.ts` | O contrato: fixtures pelos leitores de verdade, as rotas, e a sessão do front entrando, recebendo patches e reconectando |
