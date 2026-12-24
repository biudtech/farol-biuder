# Gates de revisão e postagem do Farol

O detalhe do invariante 4 do [`CLAUDE.md`](../CLAUDE.md): nada é postado no GitHub sem gate. Cada
seção diz a regra e o arquivo em que ela mora.

<!-- indice:inicio (gerado; test/guias-navegaveis.test.js reprova se divergir das seções) -->
## Índice

- [Como ler este guia](#como-ler-este-guia)
- [A boca única de postagem](#a-boca-única-de-postagem)
- [O gate automático](#o-gate-automático)
- [Ressalva e lacuna](#ressalva-e-lacuna)
- [A decisão sem mesa](#a-decisão-sem-mesa)
- [O CI não decide](#o-ci-não-decide)
- [Check herdado da base](#check-herdado-da-base)
- [PR de sincronização](#pr-de-sincronização)
- [Sync por herança](#sync-por-herança)
- [Dedup por head](#dedup-por-head)
- [Head que anda](#head-que-anda)
- [PR da própria conta](#pr-da-própria-conta)
- [Texto público](#texto-público)
- [Revisão independente de terceiros](#revisão-independente-de-terceiros)
- [Re-revisão automática](#re-revisão-automática)
- [Retirada do pedido de mudanças](#retirada-do-pedido-de-mudanças)
- [Checkpoint de verificação](#checkpoint-de-verificação)
- [Arquivo de ambiente e caminho protegido](#arquivo-de-ambiente-e-caminho-protegido)
- [Instância isolada](#instância-isolada)
<!-- indice:fim -->

## Como ler este guia

Este guia foi reescrito no fechamento da fase 1 (15/11/2026) e ficou só com o que foi conferido no
código naquele dia, função a função. A versão anterior acumulava o histórico do aplicativo de mesa e
afirmava regras de módulos que saíram; ela está no histórico do git.

No fechamento da fase 4 (16/11/2026), depois da saída do teto de gasto e da tela antiga, os
nomes de arquivo, função e chave citados aqui foram conferidos de novo contra o código, e a
ordem das recusas da boca, os motivos do gate e as travas da nova rodada foram relidos nas
funções.

Três consequências para quem mantém:

- A fonte é o código. Cada arquivo de `lib/engine/` abre com um comentário que conta a regra e o
  caso que a originou. Este guia aponta o lugar; na divergência, vale o código, e o guia é corrigido
  no mesmo PR.
- O que não está aqui não foi conferido, e não quer dizer que não exista. A lista do que tem regra
  no código e ficou sem seção está logo abaixo.
- Frase nova neste guia só entra depois de aberta a função que ela descreve.

Sem seção neste guia, com o arquivo em que cada assunto mora (todos em `lib/engine/`, salvo
indicação):

| assunto | onde ler |
|---|---|
| Prova por arquivo, cobertura da leitura e herança entre PRs | `file-proof.js`, `read-evidence.js`, `pr-scope.js`, `prova-do-repositorio.js` |
| Alcance: uso do código alterado fora do diff | `alcance.js`, `alcance-contexto.js` |
| Inventário do diff | `pr-inventory.js` |
| Fan-out de PR grande | `fanout.js` |
| Memória de achados entre rodadas e critérios | `review-rounds.js`, `review-round-store.js`, `review-findings.js`, `review-criteria.js` |
| Recuperação durável da prova e teto de rodadas por commit | `espera-prova.js`, `recuperacao-prova.js`, `busca-da-prova.js`, `recuperacao-head.js` |
| Retomada de sessão e retry depois de falha | `retomada-duravel.js`, `retomada-varredura.js`, `review-retry.js`, `retry-da-revisao.js` |
| Dívida herdada da production | `heranca-de-producao.js` |
| Achado técnico fora das linhas do PR | `lib/technical-review/divida-fora-das-linhas.js` |
| Pedido de mudanças apoiado em estado que não vale | `estado-desmentido.js` |
| Estacionamento e destrava por estado novo | `review.js`, `destrava.js`, `pendencia-commit-novo.js`, `head-novo.js` |
| Espera do conflito com a base (só com a economia de token ligada) | `espera-conflito.js`, `economia-de-token.js` |
| Vigia da sessão e pedido de revisão retirado | `vigia-sessao.js`, `pedido-de-revisao.js` |
| Label própria órfã e limpeza de labels | `label-propria-orfa.js`, `labels-a-tirar.js`, `relogio-da-label.js` |
| Cancelamento da revisão | `cancelamento-revisao.js` |
| Tempo por etapa e estimativa | `etapas-revisao.js`, `estimativa-sessao.js` |
| Runtime privado da avaliação técnica e declaração por repositório | `lib/technical-review/setup.js`, `toolchain.js`, `profiles.js`, `declaracao.js`, na mesma pasta |
| Limite do plano e registro de consumo (o consumo não barra revisão: não há teto de gasto) | `limite-plano.js`, `usage.js` |
| Contestação do autor | `pushback.js` |
| Card do Jira no prompt | `jira.js` |
| Classificação de falha e retry | `lib/log-taxonomy.js` |

## A boca única de postagem

Toda escrita de review passa por `postReview` (`lib/engine/decision.js`): o desfecho da revisão
automática (`via: 'revisao'`), o clique na mesa (`via: 'clique'`), o reenvio (`via: 'reenvio'`) e a
liberação das esperas do CI gravadas antes de 17/11/2026 (`via: 'espera-ci'`). As postagens do mesmo PR entram numa fila e saem uma por vez
(`enfileirarPostagem`).

Há uma escrita no GitHub que não passa por `postReview`: a retirada do pedido de mudanças
(`enviarRetirada`, `lib/engine/retirada-de-pedido.js`, um PUT em `/dismissals`). Ela passa por
`recusaDaConta`, por `recusaPorEstado` e pela trava de linguagem, e não passa pela fila por PR,
pela memória de rodadas nem pela trava de credencial. O texto dela é fixo, montado pelo app.

Dentro da fila, `postReviewOnce` faz as recusas nesta ordem. As sete primeiras não chamam o `gh`:

1. **Memória de rodadas** (`publicationRefusal`, `lib/engine/review-rounds.js`): só com
   `reviewRoundsMode: "enforce"` e fora do clique. Responde `round_memory`. O padrão da chave é
   `observe` (`lib/settings.js`), então numa instância sem essa escolha a recusa não acontece.
2. **Instância isolada** (`recusaDaConta`, `lib/engine/postagem-portao.js`): `instancia_isolada`.
3. **PR da própria conta**, na mesma função: APPROVE e REQUEST_CHANGES respondem `pr_proprio`.
4. **Formato do payload** (`normalizeReviewPayload`): `invalid_payload`.
5. **Credencial no texto** (`recusaPorCredencial`, `lib/engine/credencial-no-texto.js`):
   `credencial_no_texto`.
6. **Critérios inconsistentes** (`criteriaPublicationRefusal`, `lib/engine/review-criteria.js`).
7. **Linguagem interna no texto público** (`publicReviewLanguageIssues`,
   `lib/engine/public-review.js`): `internal_language`.
8. **Conta sem token no `gh`** (o token é lido aqui, se ainda não foi): não posta, para o review não sair assinado por outra identidade.
9. **Avaliação técnica** (`approvalRefusal`, `lib/technical-review/publication.js`): só para
   APPROVE. Responde `technical_review`. A prova vem de `publicationEvidence`
   (`lib/technical-review/registry.js`): a guardada em memória pela revisão que acabou de rodar
   (`engine.technicalApprovals`) ou, sem ela, a gravada na pendência do PR. Sem nenhuma das duas
   não há prova, e o APPROVE é recusado.
10. **Estado do PR** (`recusaPorEstado`, `lib/engine/postagem-portao.js`): PR mergeado ou fechado
    não recebe APPROVE nem REQUEST_CHANGES; COMMENT sai. Estado que não pôde ser lido não cancela.
    Para item que chegou sem autor, o autor é lido aqui e a recusa de PR próprio é conferida de novo.
11. **Dedup por head**, na revisão automática: ver [Dedup por head](#dedup-por-head).

Só então o review é enviado (`gh api repos/<repo>/pulls/<n>/reviews`). Se o GitHub recusar o
conteúdo com 422, há um recuo de um degrau: com comentários inline, os pontos voltam para o corpo;
sem inline, sai sem a âncora do commit. Os dois degraus saem sem `commit_id`, e por isso o recuo
tem conferência própria: `recusaDoRecuo` (`lib/engine/postagem-recuo.js`) relê o head logo antes
e recusa com `head_mudou` ou `head_desconhecido`. O texto recuado passa de novo pela credencial e
pela linguagem.

O clique na mesa (`decide`, no mesmo arquivo) não é atalho: ele confere antes os critérios, o dedup
no head atual e se o head andou, e depois entra pela mesma `postReview`. O que o clique pula é a
memória de rodadas (item 1) e o dedup automático (item 11), porque a decisão é de uma pessoa.

## O gate automático

`shouldAutoApprove` e `shouldAutoReject` (`lib/engine/approval-policy.js`) dizem se o resultado de
uma sessão pode sair sozinho. A admissibilidade vem antes da política da conta.

`shouldAutoApprove` devolve `{ ok, motivo }`. Os motivos de recusa, na ordem em que são conferidos:

| motivo | quando |
|---|---|
| `pr_proprio` | o PR é da conta que revisa |
| `inventario_no_limite` | o diff passa do que o GitHub lista, e não pode ser medido inteiro |
| `analise_incompleta` | o envelope voltou com a análise incompleta (salvo a rodada no teto do commit) |
| `inventario_incompleto` | o inventário do diff não fechou |
| `round_incompleto` | a memória de rodadas tem pendência (só com `reviewRoundsMode: "enforce"`; o padrão é `observe`) |
| `review_inconsistent` | veredito, achados e texto público discordam |
| `nao_aprovavel` | o veredito não é aprovar, ou o APPROVE não veio pronto |
| `sem_texto` | aprovação sem corpo e sem comentário |
| `origem_desconhecida` | o PR não traz nenhuma marca de origem (ver [A decisão sem mesa](#a-decisão-sem-mesa)) |
| `prova_tecnica_incompleta` | sobrou lacuna exigida (ver [Ressalva e lacuna](#ressalva-e-lacuna)) |
| `politica` | a política da conta manda esperar |

`shouldAutoReject` devolve verdadeiro ou falso. Não reprova sozinho quando: o resultado é
incoerente; a avaliação técnica falhou pela declaração do repositório; a análise não sustenta a
reprovação (`analiseSustentaReprovacao`); o bloqueio é só de estado do PR (CI, conflito,
dependência, fora do diff: `reprovacaoSoDeEstado`); só o CI vermelho sustenta o pedido (o CI não
decide); o inventário tem pendência, ou a memória de rodadas (esta só em `enforce`); o
REQUEST_CHANGES não veio
pronto e com texto; a origem é desconhecida; o PR é da própria conta; ou a política da conta não é
`request_changes`.

A reprovação automática não consulta cobertura da leitura, checkpoint nem contestação de outro
review: ela sai, e o card registra a nota (`notasDaReprovacao`, `lib/engine/ressalvas.js`). A nota é
do app, nunca do texto público.

## Ressalva e lacuna

Duas listas diferentes, e é o motor que decide em qual cada coisa cai, nunca o modelo.

- **Ressalva** (`attentionPoints`, `lib/engine/ressalvas.js`) é a única coisa que separa um
  resultado limpo de um com ressalvas. Nenhuma ressalva: vale `onClean`. Uma ou mais: vale
  `onCaveats`. Nada dessa lista é escrito no PR, salvo o que é dirigido a quem decide o merge.
  No PR de sincronização sem defeito a lista sai vazia ([PR de sincronização](#pr-de-sincronização)),
  e a linha informativa do check herdado nunca entra nela ([Check herdado da base](#check-herdado-da-base)).
- **Lacuna** (`approvalGaps`, `lib/technical-review/evidence.js`) é o que falta de prova para
  aprovar. `lacunasExigidas` (`lib/engine/busca-da-prova.js`) fica só com as duras (`ehLacunaDura`,
  `lib/technical-review/verdict.js`) e as do CI; as outras viram ressalva na rodada que as
  encontrou. Lacuna exigida impede APPROVE, também no clique: a conferência se repete na publicação
  (`lib/technical-review/publication.js`).

**Regra não executada por falta de declaração** (22/12/2026). A ferramenta da avaliação técnica
devolve como não executada (`not-run`, causa `sem-declaracao`) a regra que depende de algo que o
repositório não declarou (`schemaDirs`, por exemplo). Ninguém pode avaliá-la enquanto a declaração
não existir, então ela não é pendência: é o caso do repositório sem declaração técnica na
granularidade de uma regra. A pergunta "esta regra não foi executada por falta de declaração" tem
uma função só (`naoExecutadaPorFaltaDeDeclaracao`, `lib/technical-review/verdict.js`), e dela saem:

- o prompt técnico (`lib/technical-review/prompt.js`) não a entrega como regra a avaliar e diz que
  ela não pede `technicalAssessments`, não torna a análise incompleta e não é motivo de ressalva
  nem de bloqueio; a rodada de recuperação (`lib/engine/recuperacao-resultado.js`) não a devolve
  como avaliação pendente;
- `technicalGap` não responde "avaliação técnica inconclusiva" só por causa dela: se, tirando
  essas regras, o relatório seria aceito, não há lacuna nem ressalva, e a publicação do APPROVE não
  recusa. Regra que não rodou por outra causa, ou sem causa, segue inconclusiva; violação
  confirmada, achado não resolvido e as demais lacunas não mudam;
- o veredito geral `not-run` que o `technicalGap` aceita (sem erro nem falha, e o que não rodou é
  só regra sem declaração ou de organização) tem uma pergunta só, `naoRodouSemPendencia`: ele não
  conta como falha da avaliação na espera da prova (`lib/engine/espera-prova.js`) nem abre sessão
  no sync sem sessão (`lib/engine/sync-sem-sessao.js`);
- a dívida anterior decide o veredito também sobre esse `not-run` (`vereditoComADivida`,
  `lib/technical-review/runtime.js`): dívida agravada pela entrega segue violação técnica
  confirmada, e a comparação não comprovada segue inconclusiva;
- a informação não some: o resumo técnico da decisão diz quantas regras não rodaram por falta de
  declaração, e quando nenhuma regra rodou diz isso em vez de "critérios comprovados".

O contrato da identidade do material não mudou (identidade vazia continua recusada), e a análise
incompleta continua lacuna dura. Antes, a sessão recebia essas regras como pendentes, não conseguia
registrá-las, devolvia a análise como incompleta e o motor relançava a revisão no mesmo commit até
o teto de rodadas. Travado em `test/regra-sem-declaracao.test.js`.

Prova antiga, em dois lugares que fazem coisas diferentes:

- na publicação, `legacyEvidenceGap` (`lib/technical-review/verdict.js`) recusa o APPROVE cuja
  prova dispensou lacunas e foi gravada sem carimbo de versão, ou com carimbo menor que 2, e pede
  revisão nova;
- na espera da prova (`lib/engine/espera-prova.js`), a pendência armada com regras anteriores a
  `VERSAO_DAS_REGRAS` é relançada.

**Análise incompleta: rodada nova na hora, aproveitando o que já foi confirmado** (pedido do dono de
22/12/2026). A rodada que termina e volta com lacuna ainda exigida que não é defeito do PR (análise
incompleta, texto incoerente, avaliação técnica que falhou) arma a espera da prova
(`lib/engine/espera-prova.js`) e é relançada no mesmo commit:

- **sem recuo.** O relançamento sai no ciclo seguinte, em toda tentativa, até o teto de
  `MAX_TENTATIVAS_POR_HEAD` (6) rodadas complementares por commit
  (`lib/engine/busca-da-prova.js`). Antes só as duas primeiras eram imediatas, e as seguintes
  esperavam de 15 minutos a seis horas, com o PR sem parecer nesse meio tempo. O teto não subiu:
  é ele que impede girar em falso, e nele a análise incompleta vira ressalva e o parecer sai, como
  antes (o resto segue o desfecho sem mesa, com o teto conjunto de sessões extras por head);
- **o recuo ficou só para o ambiente** (`intervaloDaProva`, `lib/engine/recuperacao-prova.js`): a
  execução que não concluiu (sessão que caiu, rodada estacionada por falha passageira, rodada
  órfã) conta em `interrupcoes` e espera 15 minutos, dobrando até seis horas; login, ferramenta
  e declaração fora seguem como pausa. A rodada que conclui depois de uma interrupção relança na hora;
- **avaliação técnica que não rodou por ambiente também é interrupção** (23/12/2026). A rodada que
  conclui com o relatório técnico em `not-run` por falha de preparo ou de execução (as de
  `FALHAS_DE_EXECUCAO`: fontes indisponíveis, aquisição adiada, ferramenta que não concluiu,
  timeout; `naoRodouPorAmbiente`, `lib/technical-review/verdict.js`) não é lacuna de análise: a
  sessão recebeu "verificação técnica pendente" e não tinha como fechar. Ela conta em
  `interrupcoes` e entra no mesmo recuo (15 minutos, dobrando até seis horas). Não soma no teto
  de 6 rodadas de análise do commit, na espera e na busca da prova pela mesma conta
  (`contaNoTeto`, `lib/engine/busca-da-prova.js`), e o relançamento que ela pede não soma no teto
  conjunto de sessões extras por head: as rodadas de análise do commit seguem sendo 6, e o teto
  delas segue em ressalva. Medido em 23/12/2026: com a aquisição Git do repositório presa, um PR
  gastou 6 sessões em 36 minutos em cada commit e, no teto, saiu APPROVE com ressalva sem
  avaliação técnica nenhuma. O ambiente que não volta tem teto próprio (`TETO_DE_AMBIENTE`,
  `lib/engine/espera-prova.js`): 6 relançamentos, cerca de 20 horas com o recuo, e então o
  COMMENT neutro do desfecho sem mesa, nunca a ressalva do teto de análise, porque nada foi
  avaliado; depois dele só commit novo reabre a revisão. No pior caso o commit gasta 6 sessões
  de ambiente além das de análise. A avaliação que a sessão entregou fora do formato
  (`assessmentIssues`) não é ambiente: é lacuna de análise, relança na hora com as pendências e
  conta no teto. A lacuna de análise de verdade (a avaliação rodou e faltou fechar) segue
  relançando na hora; a falha de declaração e o repositório sem declaração seguem como estavam.
  Travado em `test/espera-prova.test.js`;
- **a rodada complementar fecha só o que faltou.** Ela herda, no mesmo commit, a leitura provada
  por arquivo com o alcance (`lib/engine/analysis-source.js`), o checkpoint de verificação e a
  memória das rodadas (os bloqueios anteriores, que a sessão responde um a um), e desde 22/12/2026 também as avaliações técnicas que o audit já
  aceitou (`lib/technical-review/avaliacoes-aceitas.js`): o motor as guarda ao fechar a rodada, as
  reapresenta ao audit na seguinte e a sessão entrega só as que faltam. Uma avaliação só é
  reaproveitada quando confere tudo o que o motor mede: PR, repositório, base, head, declaração,
  catálogo, versão da ferramenta e objeções de pessoa lidas (objeção nova faz a sessão refazer
  todas diante dela), e, por item, regra, versão da regra e identidade do material
  (`materialFingerprint`). O que não confere fica de fora e a sessão refaz. Só é guardada a que
  o audit deu como atendida (`pass`): a sem veredito (`not-run`) e a de violação (`fail`) voltam
  como pergunta, a de violação porque a sessão precisa da regra para escrever o pedido de
  mudanças. A regra que a sessão entrega numa rodada sai do guardado, aceita ou não, e a
  reapresentada que o audit não aceita também: a resposta mais nova é a que vale. O arquivo por
  PR (`state/avaliacoes-aceitas/`) é podado por idade no boot, com a prova por arquivo. A
  sessão é nova, salvo com `reReviewResume` ligado, que retoma a conversa da rodada anterior (a
  retomada sem opção é só a da sessão que caiu). O clique (fora do Revisar tudo) não aproveita
  nada: é pedido de leitura nova;
- **nada deixa de ser revisado.** A reapresentada passa pelo audit de novo, que só a casa com o
  material que ela avaliou, e o relatório, as lacunas, a admissibilidade e os portões de postagem
  são os mesmos. Violação confirmada, achado não resolvido e parte do card continuam pedindo
  mudanças, e lacuna dura não vira ressalva antes do teto;
- **o prompt** (`blocoDaTentativa`, e o bloco técnico de `lib/technical-review/prompt.js`) separa
  o que já está confirmado (não refazer) do que falta (fechar), como dado gerado pelo app.

Travado em `test/espera-prova.test.js`, `test/busca-da-prova.test.js` e
`test/avaliacoes-aceitas.test.js`.

## A decisão sem mesa

Regra do dono de 18/10/2026: a conta configurada para aprovar sozinha aprova sozinha, e a
configurada para reprovar sozinha reprova sozinha. Regra do dono de 17/11/2026: **o revisor nunca
espera decisão de gente**. Não existe mais mesa ("Precisa de você"): nenhum desfecho termina parado
à espera de um clique. O desfecho de uma revisão headless está em `concluirRevisao`
(`lib/engine/desfecho-da-revisao.js`).

A política é da conta (`config.conta`, lida em `lib/engine/contas-config.js`):

| campo | valores | o que decide |
|---|---|---|
| `autoReview` | `true`, `false` | se o PR pedido à conta é revisado sem clique (o liga e desliga do monitoramento) |
| `onClean` | `approve` | resultado aprovável sem ressalva |
| `onCaveats` | `approve` | resultado aprovável com ressalva |
| `onReject` | `request_changes` | resultado que pede mudanças |

O `wait` saiu dos três desfechos: `normalizarPolitica` converte o `wait` de um `config.json`
antigo no padrão autônomo (`approve`, `approve`, `request_changes`), registra a conversão numa
linha de log, uma vez, e o arquivo é regravado sem ele. A edição que pede `wait` volta em
`ignorados`. O detalhe está em [`CONFIGURATION.md`](CONFIGURATION.md).

**Origem.** A revisão posta sozinha quando o PR traz uma marca de origem (`origemDoDono`,
`lib/engine/desfecho-automatico.js`). A função aceita seis marcas. Três têm quem as escreva hoje:
`requested` (o PR pedido à conta, vindo da fila), `manual` (o clique) e `origemDono`, que a
pendência grava e é o que faz o reenvio e a liberação da espera do CI gravada antes passarem. As outras três (`viaAdmin`,
`viaComando`, `viaDistribuicao`) são lidas e não têm escritor. A revisão sem marca nenhuma não posta
o parecer dela: segue o desfecho sem mesa, abaixo.

**Os caminhos do desfecho**, todos atrás da conferência de head e do dedup:

1. APPROVE da sessão, quando `shouldAutoApprove` aceita.
2. REQUEST_CHANGES da sessão, quando `shouldAutoReject` aceita.
3. REQUEST_CHANGES montado pelo app (`caminhoNovo`), quando a sessão aprovou, a conta reprova
   sozinha e há defeito do PR (`defeitosDoPr`: violação técnica confirmada, achado não resolvido, a
   parte do card deste PR não entregue).
4. (saiu em 17/11/2026: o REQUEST_CHANGES pelo CI obrigatório vermelho; o CI não decide.)
5. COMMENT em PR da própria conta.

O que não sai por nenhum deles segue sozinho (`registrarPendencia`): uma espera automática, quando
há uma armada (prova, conflito, reenvio, commit novo, reconferência técnica), ou o desfecho sem
mesa.

**O desfecho sem mesa** (`lib/engine/desfecho-sem-mesa.js`). O que antes ia à mesa por falta de
confiança no resultado (origem sem marca, análise ou inventário que não fecharam, rodada aberta,
resultado incoerente, lacuna de prova depois do teto, recusa por critérios inconsistentes, bloqueio
só de estado do PR) não espera ninguém:

1. o motor revisa de novo no mesmo commit, até `RODADAS_EXTRAS` (2) vezes, com recuo de 15 minutos
   antes da primeira e de 60 antes da segunda. A marca `semMesa` vai gravada na pendência; quem
   relança é o round automático, pela marca `stale_head` no mesmo head, como a busca da prova.
   Commit novo zera a conta. A rodada pedida que não roda em seis horas (`TETO_DA_RODADA_MS`, o
   round segurado por falta de token ou, com a economia de token ligada, por rascunho ou
   conflito) conta como esgotada;
   Há também um teto CONJUNTO de sessões extras por PR e head (`TETO_CONJUNTO`, o mesmo das 6
   tentativas da busca da prova), somando as rodadas extras daqui e as da busca da prova e gravado
   no `decisions.json` (`sessoesExtras`): com motivos alternados, as duas recuperações não se
   relançam sem fim. O relançamento respeita o estacionamento por cancelamento e por label
   retirada: esses dois encerram sem postar e sem relançar;
2. esgotado o limite, ou quando outra rodada não muda nada (diff acima do limite do GitHub, texto
   recusado e, desde 24/12/2026, o PR em conflito com a base com a economia de token desligada,
   que o COMMENT cita como causa), o motor posta um COMMENT neutro, montado só por ele (`comentarioNeutro`): o que foi
   revisado (o commit e quantos arquivos) e o que não deu para concluir, numa frase do motor, nunca
   texto do modelo. O COMMENT não aprova nem reprova: nunca sai APPROVE nem REQUEST_CHANGES sem
   admissibilidade. Ele passa pelo `postReview` como qualquer texto. Resolvido como
   `commented_inconclusive`;
3. o portão que recusa o COMMENT encerra sem postar (`not_posted`), com o motivo no card; falha
   passageira vai ao reenvio de sempre.

**Antes do COMMENT neutro** (`gentePorPerto` e `conferirAntesDoComentario`), em todos os ramos,
inclusive o reenvio, o motor confere a parada de gente (cancelamento e a label própria retirada) e
relê o PR, e não posta quando: o PR está mesclado ou fechado (`already_merged`, `already_closed`); o estado ou o
head não podem ser lidos agora (`not_posted`); ou o head andou (nada sai, a marca `stale_head` deixa o PR na fila do head novo).
Desde 22/12/2026 a decisão de outra pessoa no head e a label `<conta>:revisando` de outra conta
não entram nessa conferência ([Revisão independente de terceiros](#revisão-independente-de-terceiros)).
O portão geral não muda: o COMMENT do PR próprio em PR aberto continua. A conferência "esse
comentário já saiu?" e o envio correm juntos dentro da fila de postagem do PR (o gancho `jaSaiu`
do `postReview`), e a varredura reconfere a revisão em curso logo antes de postar: duas vias no
mesmo head não publicam o COMMENT duas vezes. O COMMENT neutro leva a retirada pendente do pedido
anterior, para a varredura retirar o CHANGES_REQUESTED depois.

**Análise incompleta com arquivo protegido sem projeção que ficou sem leitura e sem herança** vai
direto ao COMMENT neutro, sem as rodadas extras (24/12/2026): a rodada seguinte também não leria o
arquivo. Com o inventário de reserva, que não diz se há projeção, as rodadas seguem.

**O pedido de revisão repetido** no mesmo commit relança a revisão uma vez. Se essa rodada termina
sem review novo (o COMMENT neutro de texto igual já está no commit e não é postado de novo), o
pedido continua aberto no GitHub e não relança outra: a marca do pedido já respondido só sai quando
o PR sai dos pedidos, e fica em `rerequests-vistos.json` para valer depois do reinício
(`markReRequests`, `server.js`; até 24/12/2026 a pendência da rodada e a carência de 10 minutos apagavam a marca e o mesmo
pedido relançava a revisão sem fim).

**Depois do COMMENT neutro**, commit novo no PR abre a rodada automática sozinho: sem review
decisivo da conta, `staleForReview` (`lib/engine/rereview-stale.js`) usa o head da última decisão
`commented_inconclusive` (estado `INCONCLUSIVO` no gatilho A de `explicaReRound`).

O PR que saiu do automático encerra sem postar: revisão automática desligada para ele. A varredura do ciclo
adota toda pendência sem caminho automático (a mesa gravada antes de 17/11/2026, inclusive a da
recusa por credencial): nenhuma fica parada para sempre. A que já passou do teto da prova vai
direto ao COMMENT neutro, sem sessão nova; as outras relançam escalonadas, uma a cada cinco
minutos, nunca todas na mesma varredura.

**O que vem depois de cada recusa de portão** (o portão continua recusando o que recusa):

| recusa | depois |
|---|---|
| credencial no texto | o card registra a recusa; na varredura seguinte sai o COMMENT mínimo, sem o texto do modelo (o texto com credencial não é reconstruído: `test/credencial-no-texto.test.js` trava que a reconstrução não publica o resto do texto) |
| linguagem interna | reconstrução uma vez; se continuar recusado, o COMMENT mínimo, como a credencial |
| critérios inconsistentes | revisa de novo, como a falta de confiança no resultado |
| PR mergeado ou fechado | encerra sem postar (`already_merged`, `already_closed`) |
| PR da própria conta | encerra sem postar (`not_posted`); o COMMENT do PR próprio continua sendo o caminho 5 |
| instância isolada | encerra sem postar (`not_posted`); a pendência gravada antes ainda volta ao reenvio se a instância deixar de ser isolada (`lib/engine/postagem-recusada.js`) |
| head que andou | descarta e marca `stale_head`: o PR fica na fila da rodada do head novo |
| dedup por head | já está no GitHub: resolve como `already_reviewed` |
| avaliação técnica na aprovação | a busca da prova (`lib/engine/espera-prova.js`) |
| conta sem token | o reenvio, com recuo longo (`semToken`) |

**Cancelamento.** Cada postagem do desfecho é cercada: `conferirCancelamento` antes de montar o
envio, e `iniciarPublicacao` logo antes de enviar, que confere de novo e marca a sessão como não
cancelável (`lib/engine/cancelamento-revisao.js`). Depois de iniciado o envio, não há garantia de
interromper o efeito no GitHub.

**Falha ao postar.** Na hora, o desfecho repete até 3 vezes, com 2 segundos entre elas, só a
recusa passageira de não ter conseguido ler os reviews do commit
(`lib/engine/postagem-retentativa.js`). Falha transitória deixa a pendência marcada para o
reenvio: `retryFailedPosts` (`lib/engine/decision.js`) tenta a cada ciclo nas 3 primeiras vezes e
depois continua com recuo crescente, de 15 minutos até seis horas (`recuoDoReenvio`), sem nunca
virar pendência de gente. Na dúvida, a falha é passageira e fica no recuo (todo 5xx, 401, 403 e
404 momentâneos, `head_desconhecido`, a reconferência técnica que não deu para fazer, erro
desconhecido). Permanente é só a lista explícita (`ehPermanente`): a avaliação técnica com recusa
definitiva, critérios inconsistentes, PR próprio, instância isolada, credencial, linguagem e o 422
de repositório arquivado ou PR travado. Ela sai do reenvio e vai ao desfecho sem mesa
(`recusaPermanente`), que encerra sem postar no PR próprio e posta o COMMENT neutro no resto. O
reenvio do COMMENT neutro passa pelas mesmas conferências do primeiro envio (`barrarReenvio`):
cancelamento, estado e head. Antes de cada tentativa relê o head e os reviews da conta. Head que
mudou desarma o reenvio e marca `stale_head`; leitura que falha segura até o ciclo seguinte; o
reenvio sem o texto gravado vai ao desfecho sem mesa.

**Pendência atendida por fora.** A cada ciclo, `reconcilePending` tira a pendência sem postar
quando o PR foi mergeado ou fechado, ou quando a conta já tem review que a atende.

**Gente já decidiu o commit.** Não dispensa mais nada (22/12/2026): a rodada que retira um pedido
automático anterior publica a aprovação da conta mesmo quando outra pessoa já aprovou ou reprovou
aquele commit. O status `approval_not_needed` fica só nas decisões gravadas antes.

**A rota do clique.** `POST /api/decide` continua no motor, sem tela que a chame: tirá-la exigiria
apagar os casos de clique dos testes de portão (`test/credencial-no-texto.test.js`,
`test/postagem-dedup.test.js`, `test/postagem-coordenacao-desligada.test.js`,
`test/public-review-language.test.js`), e teste de portão só muda por decisão do dono. Ela não
segura nada: nenhuma pendência espera por ela.

## O CI não decide

Regra do dono de 17/11/2026: **o revisor nunca espera o CI**, nem para começar a revisar nem para
aprovar. As chaves `aguardarCiParaAprovar` ("CI obrigatório antes da aprovação") e
`aguardarCiParaRevisar` ("só começa com os checks obrigatórios verdes") saíram da tabela de
preferências; num `config.json` antigo são descartadas na carga.

- **Para começar**: o lançamento automático não lê os checks (`bloqueiaAutomatico`,
  `lib/engine/skip-review.js`, só pergunta se o pedido de revisão continua com a conta), e a recuperação da prova
  não pausa pelo CI.
- **Para decidir**: o estado do CI não segura, não adia e não barra a decisão em via nenhuma.
  `shouldAutoApprove` não devolve motivo do CI, a lacuna do CI nunca é exigida
  (`lacunasDaRodada`, `lib/engine/busca-da-prova.js`), a publicação não lê os checks
  (`lib/technical-review/publication.js`), e o pedido de mudanças sustentado só pelo CI vermelho
  não sai: quando nada mais o sustenta, vira aprovação pela política da conta
  (`lib/engine/estado-desmentido.js`).
- **Como informação**: os checks obrigatórios do head continuam lidos no fim da revisão
  (`anexarChecksObrigatorios`, `lib/engine/checks-exigidos.js`), o prompt diz à sessão que o CI
  não decide (`ciForaDaDecisaoBlock`, `lib/engine/review-prompt.js`), e o card da aprovação diz com
  que CI ela saiu (`avisoDaAprovacao`, `lib/engine/gate-espera.js`). Nada disso vai ao PR.

O merge continua barrado pelo GitHub onde o check é obrigatório no ruleset do repositório; num
repositório sem check obrigatório no ruleset, o APPROVE pode sair com o CI vermelho e nada barra o
merge, e por isso o card da aprovação avisa.

**A espera gravada antes.** A pendência com a marca `esperaCi` que uma versão anterior deixou no
`decisions.json` termina sozinha (`aprovarQuandoOCiFechar`, `lib/engine/espera-ci.js`), uma leitura
por ciclo, sem olhar o CI: o head continua conferido (head diferente larga a espera e marca a
pendência como commit novo; sem conseguir ler o head, nada sai), a decisão de outra pessoa naquele
commit não dispensa a aprovação (22/12/2026), e ela sai pelo `postReview`, com o
CI não verde como nota no card. O pedido de mudanças que esperava o CI não sai.

O check obrigatório herdado da base continua sem peso: ver [Check herdado da base](#check-herdado-da-base).

## Check herdado da base

Regra do dono de 17/11/2026. Caso de origem: um PR de task para uma bancada `release_hmg_*`, em
que a revisão escreveu que os checks obrigatórios `osv` estavam falhando no commit e que a
aprovação seguia com eles verdes. O `osv` é obrigatório no ruleset da branch base, mas já falhava
no commit atual da própria base: o PR herdou a falha. Nas palavras do dono, "não é momento de
cobrar coisas que não são check required"; o GitHub segura o merge pelo ruleset de qualquer jeito,
e a cobrança no review só gerava atrito.

**Herdado** (`separarHerdados`, `lib/engine/checks-exigidos.js`) é o check obrigatório que falta
no head do PR (vermelho, rodando ou ausente) e que está vermelho (falhou) no commit atual da branch
base. Base sem o check (ausente, rollup vazio, check que só roda em `pull_request`) ou com ele ainda
rodando nunca herda: a base não mostra falha nenhuma. O check que não está vermelho na base continua
valendo exatamente como antes.

**Onde vale.** O herdado sai da lista do que falta logo na leitura, nos dois lugares que leem os
checks do PR: `bloqueadoPorChecks` (`checksObrigatorios` do envelope) e `lerCi` (a liberação das
esperas gravadas antes e a retirada do pedido, `lib/engine/espera-ci.js`). Desde 17/11/2026 o CI
não decide nada ([O CI não decide](#o-ci-não-decide)), e o herdado também não vira o aviso
"aprovado com check obrigatório" do card (`avisoDaAprovacao`, `avisoDoCi`): só a linha
informativa abaixo. O bloco do prompt que tirava o herdado da sessão (`ciHerdadoBlock`) saiu com
a espera, porque o bloco do CI fora da decisão (`ciForaDaDecisaoBlock`) já cobre. Check não
obrigatório continua sem peso: nem chega a ser comparado com a base.

**A leitura da base** (`checksDaBase`) é uma consulta GraphQL pelo `gh`: o commit atual da branch
base e o `statusCheckRollup` dele, no mesmo formato que o `gh pr view` devolve para o PR, lido
pela mesma régua (`checksExigidosVerdes`). Só acontece quando há check obrigatório fora do verde
no head. Leitura que falha, commit sem SHA ou lista cortada (mais de 100 checks) valem como "não
deu para ler", e o comportamento é o de antes: nada é herdado. A leitura da revisão usa um cache
por `repo@base` de `TEMPOS.CHECKS_DA_BASE_TTL_MS` (um minuto), com o SHA lido, que guarda também a
falha. A retirada do pedido (`lerCi`) lê a base fresca, sem o cache (`{ fresco: true }`).

**O card.** Na mesa, o herdado aparece numa linha que só informa (`avisoDosHerdados`,
`lib/engine/gate-espera.js`), com a marca `informativo`, que `attentionPoints` nunca conta como
ressalva.

Travado em `test/check-herdado-da-base.test.js`.

## PR de sincronização

Regra do dono de 17/11/2026: "merge-back também é pra ser algo sem atrito nenhum".

**O critério** (`avaliarSincronizacao`, `lib/engine/pr-de-sincronizacao.js`), do app e
conservador, numa consulta GraphQL só (`lerSincronizacao`, depois da sessão, junto da leitura dos
checks em `checksEEstadoDoPr`, `lib/engine/estado-desmentido.js`):

- origem (head) e destino (base) são branches contínuas do GitFlow da BIUD (`production`,
  `homologation`, `development`, `main`, `master`) ou bancadas (`release_hmg_*`,
  `release_prd_*`), diferentes entre si;
- o head não é de fork: os commits do PR são os da branch de origem remota que o destino ainda não
  tem;
- nenhum commit do PR é exclusivo dele: cada um já entrou por outro PR mesclado numa branch
  contínua ou bancada da mesma lista (`associatedPullRequests` com `states: [MERGED]` e o
  `baseRefName` de cada um). PR mesclado numa branch de rascunho não conta;
- a lista de commits veio inteira (até 100) e com a contagem fechando.

Falta de dado nunca vira sincronização. PR de task para bancada não é sincronização, e commit
empurrado direto numa branch contínua (sem PR mesclado) desfaz a marca. A marca vive em
`result.sincronizacao` e na pendência; a que a sessão escrever no envelope é descartada.

**O que muda.** Num PR de sincronização em que a revisão concluiu aprovar sem defeito (nenhum
bloqueio vivo nos achados, nenhum `defeitosDoPr`), `attentionPoints` devolve lista vazia: a falta
de card, o card não verificável e os itens de processo não são ressalva (a dependência aberta e o
item para quem decide o merge também não; este segue no texto do APPROVE), e o resultado segue a
política da conta para limpo. Zerar tudo é decisão do dono e só se sustenta porque cada commit já
foi revisado num PR mesclado numa branch contínua, que é o que o critério acima confere. O check herdado não segura, pela regra acima. A admissibilidade não
muda (lacuna exigida, análise, inventário, coerência), e com defeito real vale o de hoje. Os gates
de postagem (credencial, linguagem, PR próprio, instância isolada, dedup por head, head que andou,
PR mergeado ou fechado) não leem a marca.

O protocolo da sessão já trata o "sync de linhagem" (item 3bis de
`workspace-template/CLAUDE.md` e `prompts/pr-review-auto.md`), sem cobrar card. Quando o motor
mede a herança do sync, a sessão lê só o que não foi herdado ([Sync por herança](#sync-por-herança)).

Travado em `test/pr-de-sincronizacao.test.js`.

## Sync por herança

Decisão do dono de 24/11/2026 (desenho em
`docs/superpowers/specs/2026-11-24-sync-por-heranca-design.md`). Medido em `engine-ai#1489`: um
sync de 65 arquivos, dos quais 57 idênticos à ponta da origem, passava por revisão completa. Agora
o motor herda sem leitura o que já foi revisado nos PRs de origem, e a sessão lê só o resto.

**A procedência** (`lib/engine/procedencia-do-sync.js`), medida antes da sessão, em
`prepareReviewReading` (`lib/engine/analysis-source.js`). A base é contínua ou bancada, o PR não é
de fork e a lista de commits veio inteira (até 100):

- head contínuo diferente da base: a origem é o head, a foto é a ponta dele e a régua da base é a
  base do PR;
- head de trabalho (`sync/*` ou qualquer nome): a foto é o segundo pai do merge commit mais
  recente do PR, o primeiro pai tem de estar na linhagem da base, e a origem é a branch contínua
  ou bancada que contém a foto (a que a mensagem do merge cita; sem citação, a primeira da ordem
  `production`, `homologation`, `development`, `main`, `master`, bancadas). A régua da base é o
  primeiro pai: a base no momento do merge, contra a qual o conflito foi resolvido, e nunca a
  ponta atual;
- a foto só vale como estado revisado da origem (decisão do dono de 24/11/2026, pelo
  anti-objetivo "aprovar o que ninguém leu"): a ponta atual da origem, ou o merge commit de um PR
  mesclado nela (`associatedPullRequests(states: MERGED)` do commit da foto, com `baseRefName`
  igual à origem e `mergeCommit.oid` igual à foto). Commit no meio da história da origem (o meio
  de uma branch de feature já mesclada, por exemplo) nunca foi revisado como estado e não é foto;
  leitura que falha ou vem torta também não. Sem foto, não há herança e a revisão é completa;
- os outros commits seguem o critério de [PR de sincronização](#pr-de-sincronização): cada um já
  entrou por outro PR mesclado numa branch contínua ou bancada.

**Herdado e a ler** (`lib/engine/sync-por-heranca.js`, com a régua comum de
`lib/engine/regua-de-heranca.js`). Um arquivo do diff é herdado quando, ao mesmo tempo, é idêntico
à foto (fora de `compare <foto>...<head>`), a base da resolução não mexeu nele desde o ancestral
comum (fora de `compare <foto>...<primeiro pai>`), não depende de nada que o sync mudou
(`lib/engine/dependencia-do-sync.js`, fechado por padrão) e não tem achado bloqueante aberto de
rodada anterior (`arquivosComBloqueioAberto`, `lib/engine/review-rounds.js`). A dependência:

- princípio do mundo fechado: o herdado só herda quando a regra sabe que nada de que ele depende
  mudou. Mudou é o que difere da foto (dentro ou fora do diff), o que está a ler e o que a base
  mexeu;
- classe do mudado: código JS e TS (fora `.d.ts` e configuração) e dado ou estilo importado por
  código contaminam pelo grafo; documentação e imagem não têm efeito; o esquema do Prisma (qualquer
  `.prisma`, a pasta `prisma/`, `prisma.config.*`, o `prisma.schema` do `package.json`) devolve
  quem chega a `@prisma/client`; QUALQUER OUTRO tem impacto global (configuração de qualquer
  ferramenta, `.d.ts`, workflow, `.env*`, `.sql` fora do Prisma, script, extensão desconhecida, sem
  extensão, dado ou estilo que nenhum código importa) e devolve todo herdado que não é
  documentação ou imagem;
- código herdado volta se alcança pelo grafo algo que mudou, um herdado que voltou, código que o
  mapa não leu por inteiro (o `import()` e o `require` literais não contam) ou import sem destino
  que pode ser do repositório (relativo, alias, chave de `paths`, `baseUrl`, pacote não declarado
  ou local), se o alias é ambíguo, ou se o texto tem leitura que o mapa não vê
  (`import.meta.glob`, `require.context`, `new URL(` com `import.meta.url`, `new Worker(`, leitura
  pelo `fs`); estilo herdado só herda sem `@import`, `@use`, `@forward`, `composes: ... from`,
  `@apply`, `@tailwind` nem `url(` que não é `data:`; dado herdado só sem `#import` nem `$ref`; o
  `.mdx` só sem import; sem texto, volta (o texto é lido só dos candidatos, até 300 arquivos e
  30 s). O código numa pasta `prisma/` e a documentação ou imagem importada por código também
  contaminam pelo grafo, e o caminho antigo do renomeado conta como mudado. O acoplamento sem import
  (token de injeção por string, convenção de pasta, `declare global` em `.ts` comum, CSS global,
  glob em string) é risco residual aceito: o arquivo mudado no diff a sessão lê, como num PR comum,
  e todos os portões de postagem valem. A consulta de procedência só
  roda com a base contínua ou bancada pelo nome lido no preparo. Protegido, removido e sem blob vão sempre à leitura. Leitura que
falha, resposta torta ou comparação com 300 arquivos ou mais: não há herança, e a revisão é a de
hoje, sem log.

**O que a sessão recebe.** A herança do sync entra como terceira fonte (`juntarHerancas`), com a
origem e a foto em `origens`: o fan-out e as métricas contam só os arquivos a ler, a materialização
dos patches fica sem os herdados (o `.source.json` segue inteiro, para a sessão abrir um herdado se
precisar), e o bloco de prova lista os herdados como "idêntico à ponta da `<origem>` (commit
`<foto>`), já revisado nos PRs de origem". Depois da sessão, `prepararCoberturaParaOGate`
(`lib/engine/file-proof.js`) põe cada herdado em `coverage.inherited`, mesmo o que a sessão
declarou ter lido, e grava a marca do motor `result.herancaDoSync` (a que vier do modelo é
descartada). O alcance é cobrado só dos arquivos a ler, o herdado nunca entra no índice de provas
entre PRs, e a prova do PR guarda a origem do sync sem que a rodada seguinte a herde: cada rodada
mede de novo. A marca `sincronizacao` passa a vir desta medição (`sincronizacaoDoSync`,
`lib/engine/registro-do-sync.js`), o que deixa limpa também a sincronização de head de trabalho.

**Achado em arquivo herdado.** O achado automático da avaliação técnica num herdado vira dívida
herdada da origem (`classificarPorLinhas`, `lib/technical-review/divida-fora-das-linhas.js`, com
linha ou sem): informa, não bloqueia. O da sessão marcado `herdadoDaOrigem` só é rebaixado se o
arquivo estiver na lista do motor e a evidência não citar o contexto alterado
(`aplicarHerancaDoSync`, `lib/engine/heranca-de-producao.js`).

**Sem nenhum arquivo a ler** (`lib/engine/sync-sem-sessao.js`): APPROVE de texto fixo, sem sessão,
pelo mesmo fluxo do diff vazio (`lib/engine/aprovacao-sem-sessao.js`). Só com a política da conta
que aprova sozinha, `reviewRoundsMode` diferente de `enforce` e a origem do dono; a avaliação
técnica roda antes e só deixa passar o veredito aprovado, com regras que rodaram: achado fora dos
herdados, a falha dela, regra reprovada sem achado ou regra de julgamento pendente que bloquearia
no caminho normal abre a sessão. O PR da
própria conta encerra sem postar; o head que
andou marca `stale_head`; o dedup por head e todos os portões de `postReview` valem. A publicação
técnica aceita o APPROVE só pela prova da memória do motor (`syncPorHeranca`, com a marca
`ORIGEM_SYNC_POR_HERANCA`, sem relatório e no mesmo commit).

**O registro.** A decisão leva `caminho: 'sync_por_heranca'` (ou `'sync_por_heranca_sem_sessao'`)
e `herancaSync` (`origem`, `foto`, `herdados`, `lidos`), projetados para a tela, e uma linha INFO
no `farol.log` por decisão.

Travado em `test/regua-de-heranca.test.js`, `test/procedencia-do-sync.test.js`,
`test/sync-por-heranca-*.test.js`, `test/divida-herdada-do-sync.test.js`,
`test/aprovacao-sem-sessao.test.js`, `test/sync-sem-sessao.test.js` e
`test/sync-engine-ai-1489.test.js`.

## Dedup por head

Nas vias automáticas, uma aprovação ou reprovação publicada encerra aquele commit para a conta.
Só commit novo abre rodada automática nova. A revisão por clique fica fora dessa regra (abaixo).

A regra é `decisaoAutomaticaJaPublicada` (`lib/engine/review-head-policy.js`): existe review
`APPROVED` ou `CHANGES_REQUESTED` da conta naquele `commit_id`. Quem lê é `myReviewStates`.

- **Na postagem automática** (`postReviewOnce`, vias `revisao`, `reenvio` e `espera-ci`): já
  decidido responde `ok` com `alreadyReviewed`, sem postar. Se a leitura falha, o review não é
  enviado.
- **Na mesma fila do PR**: duas vias que chegam juntas ao mesmo veredito no mesmo head postam uma
  vez. `postReviewSerial` guarda a assinatura (conta, PR, evento e head) do APPROVE ou
  REQUEST_CHANGES que acabou de sair, por `TEMPOS.POSTAGEM_MEMORIA_MS` (5 minutos), e responde
  `{ ok: true, deduped: true }` sem postar. Vale para toda via, clique incluso, e o `decide`
  grava essa resposta como postado.
- **No clique** (`decide`): se já existe review da conta com o mesmo estado no head atual, a
  pendência é resolvida como `already_reviewed` sem postar de novo.
- **COMMENT de PR próprio** deduplica pelo texto, não pelo estado: já saiu quando existe um
  comentário da conta, naquele commit, com o mesmo corpo (`lib/engine/comentario-proprio.js`).

**Revisão por clique fica fora do dedup por head.** Para o PR marcado `manual`,
`decisaoAutomaticaJaPublicada` e `postagemAutomatica` devolvem falso, então a leitura de reviews
da boca não roda, e `myReviewStates` descarta os reviews anteriores ao pedido de revisão. Quem
clica em Revisar num commit já decidido pela conta recebe revisão e postagem novas.

O mesmo `myReviewStates` é lido também no desfecho (`lib/engine/desfecho-da-revisao.js`) e na
liberação da espera do CI gravada antes (`lib/engine/espera-ci.js`), antes de cada um montar o próprio pedido. Para saber todos os
pontos de hoje: `git grep -n "myReviewStates(" lib server.js`.

Travado em `test/postagem-dedup.test.js` e `test/postagem-coordenacao-desligada.test.js`.

## Head que anda

O review fala do commit que a sessão leu, e não sai em outro.

- **No desfecho automático**: antes de postar, `headAndou` (`lib/engine/desfecho-da-revisao.js`)
  relê o head. Se mudou durante a sessão, nada é postado e a pendência fica marcada `stale_head`.
- **No clique**: se o head de agora difere do que a sessão leu, `decide` não posta, grava na
  pendência `blockedKind: 'stale_head'` com o head novo e responde `blocked: 'stale_head'`.
- **Na espera do CI gravada antes de 17/11/2026**: head diferente larga a espera.
- **A cada ciclo**: `marcarCommitNovo` (`lib/engine/pendencia-commit-novo.js`) converte em
  `stale_head` a pendência viva cujo head no GitHub não é mais o lido.

O review postado leva o `commit_id` do head lido, salvo no recuo do 422, em que os dois degraus
saem sem ele depois da conferência de head do próprio recuo.

**Ponto de atenção: head que não deu para ler.** `headAndou` devolve falso quando não consegue
ler o head, ou quando a sessão não confirmou o que leu: falta de dado não vira `stale_head`. O
APPROVE continua barrado nesse caso, pela lacuna de commit não confirmado. `shouldAutoReject` não
confere `headSha`, então o REQUEST_CHANGES da sessão pode sair sem âncora de commit. O reenvio e
o recuo fazem o oposto: sem ler o head, seguram.

A marca `stale_head` é gravada em vários arquivos. Para a lista de hoje:
`git grep -ln "stale_head" lib server.js`.

## PR da própria conta

O motor não revisa PR da conta que revisa: o GitHub recusa a revisão decisiva do autor, e a
label `<conta>:revisando` no próprio PR mostraria o autor revisando o próprio trabalho. A
pergunta é uma só, `ehMeu` (`lib/engine/pr-proprio.js`): `ehPrProprio` compara o autor do PR
com a conta revisora, sem diferenciar caixa, e autor ou conta vazios não provam nada. As
pontas, na ordem em que um PR as encontra:

1. **A revisão não abre.** No lançamento (`launchReviewInner`, `lib/engine/review.js`), o autor
   que o item não trazia é lido do GitHub (`comAutor`, `lib/engine/autor-do-pr.js`) e
   `executaveis` (`lib/engine/porta-de-execucao.js`) tira do lote o PR próprio, com o aviso de
   que a revisão não abre em PR próprio.
2. **A fila recusa.** `enqueueHeadless` (`lib/engine/review.js`), por onde toda revisão headless
   passa, pergunta `motivoParaNaoExecutar` de novo e responde `{ ok: false, code: 'pr-proprio' }`
   por qualquer caminho, clique inclusive.

   Daqui em diante é o caso residual: a leitura do autor falhou (falta de dado não bloqueia), a
   sessão rodou, e o autor só ficou conhecido depois.
3. **O gate** responde `pr_proprio` para o resultado (`shouldAutoApprove`), e `shouldAutoReject`
   devolve falso (`lib/engine/approval-policy.js`).
4. **O portão de postagem** recusa APPROVE e REQUEST_CHANGES por qualquer via, inclusive o
   clique (`recusaDePrProprio`, `lib/engine/postagem-portao.js`). Para item que chegou sem
   autor, ele é lido ali e a recusa é conferida de novo.
5. **O desfecho** posta a revisão como COMMENT (`payloadDoPrProprio`,
   `lib/engine/desfecho-automatico.js`). Sem texto para o comentário, encerra sem postar
   (`not_posted`): no PR próprio não há o que decidir.
6. **A espera** de um PR que se descobre próprio é largada, e a pendência ganha a marca
   `prProprio` (`lib/engine/espera-pr-proprio.js`), que a projeção leva ao front; sem o
   comentário, encerra sem postar.

Travado em `test/pr-proprio.test.js`.

## Texto público

Duas travas determinísticas, as duas antes de qualquer `gh`, valendo para corpo e para cada
comentário inline, em APPROVE, REQUEST_CHANGES e COMMENT.

**Credencial** (`lib/engine/credencial-no-texto.js`): texto com credencial não sai. A recusa cita
só os campos, nunca o valor. A régua é `hasCredential` (`lib/sensitive-text.js`).

**Linguagem** (`lib/engine/public-review.js`): o review é texto de uma pessoa revisando o PR de um
colega. Não cita ferramenta, modelo, automação nem o processo da revisão, e não cita a própria
conta que assina em terceira pessoa (a conta dentro de crase, bloco de código ou URL é literal
técnico e não conta). A recusa é `internal_language`.

No desfecho automático, o texto barrado pela linguagem é reconstruído uma vez
(`postarReconstruindo`, `lib/engine/desfecho-da-revisao.js`) e passa de novo pelas travas. O que
continua barrado, e o texto com credencial (que não é reconstruído), vira o COMMENT mínimo do
desfecho sem mesa, sem o texto do modelo ([A decisão sem mesa](#a-decisão-sem-mesa)).

O prompt da sessão pede o texto certo; estas travas são a garantia, porque não dependem do modelo.

## Revisão independente de terceiros

Decisão do dono de 22/12/2026: o Farol desconsidera a revisão de terceiros. Marcada (com o pedido
de revisão à conta), a conta revisora faz a revisão dela, independente do que outra pessoa ou
outra conta já fez no PR.

O sinal de "estou revisando" continua sendo a label `<conta>:revisando` no PR.

**A label própria** entra no primeiro evento da sessão ou 15 segundos depois da admissão, o que
vier primeiro (`armarLabelTardia`, `lib/engine/label-tardia.js`, com `TEMPOS.LABEL_APOS_SPAWN_MS`),
e sai no fim da sessão. A sessão que morre nos primeiros segundos não chega a marcar o PR. A
remoção que falha é tentada de novo a cada ciclo (`lib/engine/labels-a-tirar.js`).

**A label de outra conta não segura.** Até 22/12/2026 valia o "um Farol por PR" (a saída de cena,
de 20/08/2026): ver a label de outra conta tirava o PR do caminho automático naquele head, de
forma durável. Hoje a label de outra conta é só informação: o motor a lê do que o ciclo já trouxe
(`outrosRevisando`, `lib/engine/skip-review.js`, com a caducidade da label esquecida) e manda a
lista para a tela, e nenhum caminho a consulta para decidir. A âncora que a versão anterior
gravava (`skip-comentado.json`) não é mais carregada: o arquivo que sobrou no disco é inerte.

**A decisão de outra pessoa no head não segura.** Até 22/12/2026 valia o gate de consciência (de
28/08/2026, `bloqueadoPorHistorico`): aprovação ou pedido de mudanças de uma pessoa no head ativo
segurava a rodada automática e dispensava a aprovação. Hoje nenhum gate de fila lê os reviews de
outras contas: a fila automática, a rodada de commit novo, a retentativa e o Revisar tudo revisam o
PR, o desfecho sem mesa e o reenvio postam, e o APPROVE ou o REQUEST_CHANGES da conta sai mesmo em
head que outra pessoa já decidiu.

**A exceção que ficou: a conferência de objeções da avaliação técnica.** É portão do `postReview`,
e não gate de fila. No repositório com avaliação técnica e relatório com `humanReviewFingerprint`,
a publicação (`lib/technical-review/publication.js`, `contextoMudou`) lê os reviews e os
comentários do PR (`readReviewSnapshot`, `lib/technical-review/reviews.js`) e compara com o que a
sessão leu. O pedido de mudanças, o review comentado com texto ou o comentário de linha que uma
pessoa publica depois dessa leitura recusa o APPROVE (`blocked: 'technical_review'`, "histórico
de objeções mudou depois da revisão") e pede análise nova, que lê a objeção e decide sozinha em
seguida. Ferramenta, aprovação e review dispensado não contam como objeção. Os mesmos reviews
entram no prompt da avaliação técnica (`lib/technical-review/runtime.js`). Travado em
`test/objecoes-novas.test.js`.

**O que continua segurando o automático** é o pedido de revisão retirado
(`lib/engine/pedido-de-revisao.js`, na `bloqueiaAutomatico` e na boca da sessão): conta que não
está mais marcada não revisa sozinha. O clique em Revisar atravessa (`pr.manual`). O resto não
mudou: PR da própria conta, instância isolada, dedup por head da própria conta, head que andou, PR
fechado ou mesclado, as regras por organização e autor, o automático desligado e todos os portões
de `postReview`.

Travado em `test/revisao-independente-de-terceiros.test.js`, caminho por caminho.

## Re-revisão automática

Depois de um review da conta, commit novo no PR abre rodada nova sem clique. Há dois gatilhos
(`explicaReRound`, `lib/engine/review.js`):

- **A**: o review postado pela conta ficou em head antigo;
- **B**: há uma pendência marcada `stale_head`.

As travas que seguram qualquer rodada automática estão em `travaDoRound`, e cada uma tem motivo
nomeado para o card: PR em rascunho; revisão automática desligada para aquele PR (a conta, ou a
regra por organização e autor); conta sem token; revisão estacionada; PR em conflito com a base.
O rascunho e o conflito só seguram com a economia de token ligada (abaixo).

Entre as travas e o relógio, `explicaReRound` ainda segura em três casos: retry pós-falha
pendente para o PR (quem relança é o retry); pendência viva que não é `stale_head` (uma espera
automática ou o desfecho sem mesa, que é quem a move); e a âncora por head, pela qual cada head
relança no máximo uma vez.

Depois disso vale o relógio, só com a economia de token ligada (abaixo): a rodada espera o head
ficar quieto por `TEMPOS.HEAD_QUIETO_MS` (5 minutos), contra rajada de pushes, e depois de três
rodadas presas seguidas a espera passa a `TEMPOS.HEAD_QUIETO_LONGO_MS` (30 minutos). Com a
economia desligada (24/12/2026, pedido do dono) a janela é zero: o commit novo relança sem
esperar o head ficar parado, e quem garante uma rodada por commit segue sendo a âncora por head.
Carimbo ausente espera um ciclo nos dois estados: falta de dado não dispara. O relógio conta de quando o motor viu o commit, não do push, e
desde 23/12/2026 fica gravado em `head-quieto.json`: o reinício do motor não recomeça a espera.
Com o aviso do GitHub configurado (`POST /api/webhook/github`,
[`docs/CONFIGURATION.md`](CONFIGURATION.md#o-aviso-do-github)), o motor vê o commit na hora do
push e roda o ciclo quando a espera vence, em vez de esperar o ciclo seguinte nas duas pontas;
com a economia desligada não há espera a vencer, e o aviso adianta o ciclo.

**Economia de token** (pedido do dono de 24/12/2026, `lib/engine/economia-de-token.js`). Em
período de adaptação o Farol não segura revisão de PR pedido à conta por motivo de economia:
revisa mesmo assim. A chave `economiaDeToken` nasce desligada e, desligada, caem só cinco
travas: a espera do conflito com a base antes da sessão (`ligado`, `lib/engine/espera-conflito.js`:
nada é lido nem marcado, e a marca antiga não segura a rodada, o Revisar tudo nem vai ao
snapshot); o conflito que só a sessão declarou, que deixa de virar a pendência `conflito` sem
parecer público (`esperaDeEstado`, `lib/engine/desfecho-da-revisao.js`); o rascunho em
`travaDoRound`; a espera longa das rodadas presas em `relogioDoRound`; e a espera de head quieto
de 5 minutos, no mesmo `relogioDoRound` e no ciclo que o aviso do GitHub agenda
(`lib/engine/webhook-github.js`). Ligada, as cinco valem como antes.

Com a economia desligada, o conflito que a sessão declarou e o GitHub confirma (`mergeable` igual a `CONFLICTING`; com `UNKNOWN` ou leitura que falha segue o desfecho sem mesa geral) é desfecho definitivo do desfecho sem mesa, com motivo próprio
(`conflito_com_a_base`, em `DEFINITIVOS` de `lib/engine/desfecho-sem-mesa.js`): outra rodada no
mesmo commit leria o mesmo conflito. Quem abriu o PR recebe, já na primeira rodada, um COMMENT
neutro pelos portões de sempre, dizendo que o PR está em conflito com a base e que a revisão do código vem no commit que resolver o conflito; nenhuma rodada extra é armada nem
contada. A pendência `conflito` que já estava gravada (de antes da chave, ou do tempo em que ela
esteve ligada) é entregue pela varredura (`adotar`) com o mesmo motivo e recebe o mesmo COMMENT
na varredura seguinte, sem sessão nova; com a chave ligada a varredura não toca nela. A nota do
conflito no snapshot (`marcasParaFora`) só a economia esconde: `aguardarMergeavelParaRevisar:
false` desliga a espera antes da sessão, e não a nota. Mudar a chave dispara um ciclo na hora; o
pedido que chega com uma checagem em curso fica marcado e roda quando ela termina (`checkNow`,
`server.js`).

Nenhum portão de
postagem lê a chave: o pedido de mudanças sustentado só pelo conflito continua sem sair, e o
dedup por head, a âncora por head, o pedido de revisão
retirado, a regra manual, o estacionamento, o limite do plano, o PR próprio, o PR fechado e os
tetos de rodadas valem nos dois estados. Travado em `test/espera-conflito.test.js`,
`test/espera-conflito-ciclo.test.js`, `test/decisao-sem-mesa.test.js`,
`test/desfecho-sem-mesa.test.js`, `test/rereview-estado-novo.test.js`, `test/rereview.test.js`, `test/rereview-autonomo.test.js`,
`test/rereview-launch.test.js`, `test/rerevisao-sem-clique.test.js`, `test/webhook-github.test.js` e
`test/economia-de-token.test.js`.

A rodada relançada passa por tudo de novo: gate, dedup por head, política da conta.

## Retirada do pedido de mudanças

Regra do dono de 05/11/2026: se o problema que gerou o pedido de mudanças foi resolvido, o pedido
sai sozinho, e isso não é aprovação (`lib/engine/retirada-de-pedido.js`).

- Só sai o pedido automático desta conta. O feito à mão e o de outro revisor não são tocados.
- "Resolvido" é evidência, nunca o texto da sessão (`provaDaRetirada`): veredito de aprovar,
  análise completa, commit confirmado, nenhuma lacuna dispensada além de divergência entre
  passadas, rodada anterior na memória e sem pendência nela, nenhum defeito do PR, e o gate da
  aprovação sem recusa (política e CI não contam como recusa aqui).
- O CI não adia a retirada (o revisor nunca espera o CI, 17/11/2026). A marca do pedido feito pelo
  CI vermelho, gravada antes, ainda espera o check que era o problema dela.
- Retirar não aprova: o desfecho segue atrás dos gates e da política da conta.

A retirada passa pelas mesmas recusas de conta e de estado do PR do portão de postagem.

## Checkpoint de verificação

Memória, por PR, do que a revisão já conferiu contra o código: afirmação, arquivo, linha, veredito
e evidência (`lib/engine/verification-checkpoint.js`).

- **Só o motor escreve.** A sessão sinaliza com o marcador `FAROL_CHECKPOINT:` e o motor grava a
  entrada (`registrarCheckpoint`, `lib/engine/checkpoint-da-sessao.js`). Sessão que o motor não
  lançou com o protocolo de checkpoint não registra nada.
- **Só acrescenta.** Uma passada que discorda da anterior gera entrada nova. A divergência entre
  passadas vira ressalva.
- **O que conta para o PR de agora** (`relevantEntries`): a entrada do mesmo head, a entrada sem
  head gravado e a de outro head cujo arquivo citado tem o mesmo blob hoje.
- **Dentro de uma sessão vale o último veredito** de cada afirmação: refinar a própria resposta não
  é divergência (`porPassada`).

O arquivo fica em `state/verification/`, no workspace.

## Arquivo de ambiente e caminho protegido

Caminho protegido (`.env*`, `.ssh`, credencial, chave) nunca chega cru à sessão. A régua única é
`lib/review-source/caminho-protegido.js`:

- o arquivo de ambiente chega como projeção das linhas alteradas, só com o que comprovadamente
  não é credencial (`lib/review-source/env-changes.js`);
- a projeção é gravada com outro nome, `_farol_redigido_/_<caminho achatado>.redigido`, para não
  casar com regra de `deny` de leitura de `.env` que a sessão herde;
- o resto do que é protegido não chega.

Nome de pasta ou de arquivo que começa com `credential` ou `secret` só protege o que não é
código-fonte (`deploy/credentials.json`, `secrets.yaml`, `secrets/db`). O arquivo de código
(`src/credentials/credential.service.ts`) é fonte comum desde 24/12/2026: num PR que mexia em
`src/credentials/`, 12 arquivos ficavam fora da leitura e a revisão nunca fechava. O segredo
escrito num arquivo de código é barrado pelo conteúdo só nos formatos que a máscara reconhece;
por isso o arquivo cujo nome inteiro é o do depósito (`secrets.ts`, `credentials.py`) continua
protegido. A lista de extensões de código é fechada (`lib/review-source/contract.js`).

O que a sessão não leu por isso vira ressalva com o caminho do arquivo
(`lib/engine/ambiente-nao-lido.js`), e a política da conta decide.

A sessão de revisão recebe por `--settings` o arquivo `workspace-template/.claude/guardas.json`
(`lib/engine/guardas-da-sessao.js`), lido direto do template. Ele só nega:

- `gh pr diff`;
- `gh api` em `pulls/<n>/files`, tarball, zipball e diff ou patch por cabeçalho;
- `gh repo clone` e `git clone`;
- `Read` de `.credentials.json` em qualquer pasta, e comando de shell cujo texto contém
  `.credentials.json`.

As duas últimas protegem a credencial do perfil de assinatura do Claude só contra a leitura que
escreve o nome do arquivo. Ver "Para hospedar" em [`CONFIGURATION.md`](CONFIGURATION.md).

## Instância isolada

Com `FAROL_HOME` fora de `~/.farol`, a instância é isolada (`instanciaIsolada`, `lib/paths.js`) e não
escreve no GitHub: review, adição e remoção de label são recusados com
`blocked: 'instancia_isolada'` (`recusaDeIsolada`, `lib/engine/instancia-isolada.js`).

Três exceções:

- `"instanciaIsoladaPosta": true` no `config.json` da instância (só por arquivo);
- a variável `FAROL_UPDATE_MANAGER=external`, com que a instância deixa de contar como isolada;
- a variável `NODE_TEST_CONTEXT` (o executor de testes): com ela a instância nunca conta como
  isolada.

A recusa grava uma linha de log por boot, não uma por tentativa. O que foi recusado volta ao reenvio
se a instância deixar de ser isolada (`lib/engine/postagem-recusada.js`).

Travado em `test/instancia-isolada.test.js`.
