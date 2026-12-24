# Arquitetura

Como o quest-fast é organizado, por que é assim e onde mexer para cada tipo de
mudança. Para rodar o projeto, veja o [`README.md`](../README.md); para o
processo de contribuição, o [`CONTRIBUTING.md`](../CONTRIBUTING.md).

## Visão geral

Um único processo Node serve tudo: o SPA buildado, a API REST e o WebSocket.
Os dados ficam num arquivo SQLite e os uploads, em disco ou, se quem hospeda
escolher, num bucket do Cloudflare R2 (veja
[Armazenamento de arquivos](#armazenamento-de-arquivos)).

```mermaid
flowchart LR
  subgraph browser[Navegador]
    spa[SPA React<br/>TanStack Router + Query]
  end
  subgraph node[Processo Node: server/]
    http[Hono<br/>REST /api/*]
    ws[WebSocket<br/>/api/campaigns/:id/ws]
    hub[EventHub<br/>room por campanha]
    static[Estáticos<br/>SPA e /uploads]
  end
  db[(SQLite<br/>Drizzle)]
  disk[(uploads/)]
  r2[(Cloudflare R2<br/>opcional)]
  discord[Discord OAuth]

  spa -- fetch --> http
  spa <-- eventos --> ws
  http --> db
  http --> hub
  hub --> ws
  http --> disk
  http -.->|ASSET_STORAGE=r2| r2
  r2 -.->|imagens| spa
  http -- login --> discord
  static --> spa
```

Escala alvo: uma mesa self-hosted, na ordem de 10 usuários e 3 conectados ao
mesmo tempo por campanha. É essa escala que justifica SQLite e um processo
único. Se o produto virar SaaS, essas escolhas precisam ser revistas.

## Workspaces

O repositório é um monorepo de npm workspaces. `npm ci` na raiz instala tudo.

| Workspace | Pacote | Papel | Depende de |
| --- | --- | --- | --- |
| `shared/` | `@quest-fast/shared` | Tipos da API e regras 5e puras | nada |
| `db/` | `@quest-fast/db` | Schema Drizzle, migrações, seed | `shared` |
| `server/` | — | Hono: REST, auth, WebSocket, estáticos, HTML do convite e cartão PNG | `shared`, `db` |
| `client/` | `@quest-fast/client` | SPA React | `shared` |

Não há etapa de build no backend: o Node 22.18+ executa TypeScript direto
(type stripping). Por isso o código de `shared/`, `db/` e `server/` usa só
sintaxe "apagável" (`erasableSyntaxOnly`): nada de `enum`, `namespace` ou
parameter properties. Os imports levam a extensão `.ts`.

### `shared/` — contrato e regras

- `api.ts`: tipos de request/response e de eventos (`SessionEvent`,
  `SocketMessage`). É o contrato entre cliente e servidor; mudar um tipo aqui
  faz o `typecheck` apontar os dois lados.
- `dice.ts`: parser de expressões (`2d6+3`) e rolador com
  vantagem/desvantagem.
- `modifiers.ts`, `sheet.ts`: modificadores, proficiência, perícias com
  especialização, iniciativa, percepção passiva, CD e ataque mágico, dano e
  cura.
- `combat.ts`: regras do combate — as 15 condições (com exaustão e duração),
  ordem de iniciativa, avanço e recuo de turno, faixa de saúde, CD de
  concentração, teste contra a morte, numeração de cópias e limites do
  statblock.
- `areas.ts`, `area-targets.ts`: formas de área em casas, casas atingidas,
  visibilidade por papel/fog e a pré-seleção de alvos de um ataque em área
  (#113, #196).
- `effects.ts`: efeitos temporários do combate (Escudo da Fé, Auxílio,
  Lentidão): tipos de dano reconhecidos no texto do ataque, durações, queda
  pela concentração e os valores efetivos de CA, deslocamento, PV máximo e
  dano sob resistência.
- `sheet-import.ts`: leitura dos campos do PDF da ficha oficial de 2024, com
  avisos do que não deu para ler com segurança. `statblock-import.ts` converte
  essa leitura numa criatura do bestiário (NPC escrito na ficha oficial).
- `validation.ts`: validação da ficha e do statblock, usada pelo formulário
  (feedback por campo) e pelo servidor (o que vale).
- `world.ts`: entradas do mundo (NPC, local, quest, diário): validação,
  quem vê cada uma (`canViewEntry`), o que cada papel recebe
  (`toEntryView`, sem as notas do mestre para o jogador) e a ordem da lista.
- `inventory.ts`: inventário do grupo: limites de item e de quantidade,
  leitura e validação de item e de transferência e a conta de moedas por delta
  (`applyCoinDelta`, que recusa saldo insuficiente e estouro de 999.999 em vez
  de truncar).
- `invite.ts`, `role.ts`: código de convite e papéis (`master`, `player`).
- `invite-link.ts`: caminho e textos do convite (`invitePath`,
  `invitePreviewText`), link do WhatsApp, destino de retorno do login
  (`safeReturnPath`, `loginFailurePath`).
- `initials.ts`: as iniciais usadas no avatar, no cartão do convite e na
  interface.

Tudo aqui é função pura, com teste unitário ao lado (`*.test.ts`, rodando no
`node:test`).

### `db/` — persistência

- `src/schema.ts`: tabelas `users`, `sessions`, `campaigns`,
  `campaign_members`, `campaign_bans`, `assets`, `characters`, `session_events`,
  `chat_messages`, `group_items` e, do combate, `statblocks`, `encounters` e
  `combatants`. Partes
  extensas da ficha (perícias, ataques, magias, inventário) e o `payload` dos
  eventos são colunas JSON. Um campo novo dentro delas não ganha migração: o
  servidor lê o JSON antigo com o padrão documentado (um ataque salvo sem
  `kind` é uma rolagem de ataque). `group_items` guarda os itens identificados
  do inventário do grupo: `character_id` nulo é o baú da campanha e preenchido
  é o item na ficha daquele personagem (a FK usa `ON DELETE SET NULL`, então
  excluir o personagem devolve os itens ao baú). As moedas do baú ficam em
  `campaigns.coins`, nas mesmas cinco denominações da ficha.
- **Personagem ativo:** `characters.active` marca o personagem que o jogador
  leva à mesa de uma campanha. O índice único parcial
  `characters_one_active_idx` (`campaign_id`, `owner_id` onde `active = 1`)
  garante no máximo um ativo por jogador e campanha, mesmo com requisições
  simultâneas.
- `migrations/`: SQL gerado pelo `drizzle-kit`, uma pasta por migração
  (`<timestamp>_<nome>/migration.sql` e `snapshot.json`). Mudou o schema: rode
  `npm run db:generate` e versione a migração gerada. Migrações já publicadas
  não são editadas.
- `src/migrate.ts`: aplica as migrações. No Docker, roda na subida do
  container.
- `src/seed.ts`: campanha de exemplo e um cookie de sessão para desenvolver
  sem passar pelo Discord.

O driver é `better-sqlite3` (síncrono). Trocar para Postgres seria troca de
driver e de migrações, não de arquitetura.

### `server/` — autoridade

```
src/
  index.ts        sobe o HTTP server e acopla o WebSocket
  app.ts          monta as rotas (createApp recebe as dependências)
  context.ts      Deps (db, env, discord, hub, assets) e variáveis do Hono
  middleware.ts   requireAuth, optionalAuth e requireCampaignRole
  env.ts          leitura e validação das variáveis de ambiente
  auth/           OAuth do Discord e sessão em cookie
  campaigns/      campanhas, convite, membros e bloqueados
  invites/        prévia pública do convite, HTML com metas e cartão PNG
  characters/     ficha, estado de sessão, rolagens pela ficha e painel do grupo
  statblocks/     bestiário da campanha (só o mestre)
  combat/         encontros, iniciativa, turnos e a projeção por papel
  scenes/         cenas do VTT: mapa, grid, cena aberta e a projeção por papel
  dice/           rolagem livre
  feed/           leitura paginada do feed
  chat/           chat da mesa: mensagens, menções, retenção e limite de frequência
  inventory/      inventário do grupo: baú, itens nas fichas e transferências atômicas
  assets/         upload e normalização de imagens (store em disco, no R2 ou em memória)
  events/         EventHub, persistência e redação do feed, WebSocket
  validation.ts   parsers de entrada compartilhados (InputError, ataques)
  testing.ts      helpers dos testes de integração
  seed-showcase.ts vitrine de dados para revisar a interface (usa a
                  normalização de imagens do servidor; não roda em produção)
```

Cada módulo de domínio expõe uma função `xxxRoutes()` que devolve um `Hono`
montado em `app.ts`:

| Prefixo | Módulo |
| --- | --- |
| `/api/auth` | `auth/` |
| `/api/campaigns` | `campaigns/` |
| `/api/invites` | `invites/` (público) |
| `/invite/:code` | `invites/` (HTML do SPA com metas) |
| `/api/campaigns/:campaignId/characters` | `characters/` |
| `/api/campaigns/:campaignId/party` | `characters/` (só o mestre) |
| `/api/campaigns/:campaignId/assets` | `assets/` |
| `/api/campaigns/:campaignId/rolls` | `dice/` |
| `/api/campaigns/:campaignId/feed` | `feed/` |
| `/api/campaigns/:campaignId/chat` | `chat/` |
| `/api/campaigns/:campaignId/statblocks` | `statblocks/` |
| `/api/campaigns/:campaignId/encounters` | `combat/` |
| `/api/campaigns/:campaignId/scenes` | `scenes/` |
| `/api/campaigns/:campaignId/inventory` | `inventory/` |
| `/api/campaigns/:campaignId/ws` | `events/ws.ts` (upgrade) |

As dependências chegam por injeção (`createApp(deps)`), não por import de
singleton. É isso que deixa os testes de integração trocarem o Discord por um
provedor falso e o disco por um store em memória.

### `client/` — interface

```
src/
  main.tsx         QueryClient + RouterProvider
  router.tsx       rotas; o guard de autenticação consulta /api/auth/me
  screens/         telas que buscam dados (Login, Campaigns, MyCharacters, CampaignWorkspace e campaign/)
  components/      componentes presentacionais do design system
  hooks/           useCampaignSocket, useChatSession, useStoredFlag, useSignOut
  lib/             cliente da API, caches do feed, do combate e das cenas, rótulos 5e, formatação
  styles/          tokens (index.css) e relevo dos primitivos (ui.css)
  stories/         Storybook: catálogo e fonte de verdade da interface
```

- **Dados:** TanStack Query para todo estado vindo do servidor. O cliente da
  API (`lib/api.ts`) só transporta e traduz erros; não calcula papel nem
  visibilidade.
- **Telas da campanha:** `/campaigns/$campaignId` é uma rota de layout
  (`CampaignWorkspace`: menu lateral e socket) com uma rota filha por tela:
  Visão geral (`/`), Mesa (`/table`: mapa no centro, ou o feed sem mapa
  aberto; painel lateral com o turno e as abas Ações, Dados e Feed; abaixo, a
  fila do combate e o grupo), Preparo (`/prep`: encontros e bestiário, só do mestre), Mundo
  (`/world`: NPCs, locais, quests e diário; todos leem o que o servidor deixa,
  só o mestre escreve; no celular a entrada aberta toma o lugar da lista),
  Inventário (`/inventory`: o baú do grupo e os itens nas fichas; todo membro
  edita o baú e move para a própria ficha) e Jogadores
  (`/players`: o convite em destaque, membros, bloqueados). O item ativo do menu vem da rota
  (`aria-current="page"`). Jogador em `/prep` vê "não encontrado", como o
  servidor responde ao que não é dele. Rotas em inglês, texto em pt-BR.
  Plano e próximas etapas na issue #88.
- **Telas da conta:** Campanhas (`/campaigns`) e Meus personagens
  (`/characters`). O personagem é do jogador: criar (escolhendo a campanha),
  editar, trocar o retrato, importar o PDF, excluir e ativar acontecem na
  galeria da conta. A ficha abre sempre no mesmo modal, e o `context` dele diz
  o que ela oferece: na Mesa (`table`) se joga (rolagens e estado de sessão),
  em Meus personagens (`gallery`) se gerencia (editar e excluir, sem jogar) e
  na Visão geral (`read`) só se lê. A Mesa mostra só o personagem ativo de cada
  jogador e não oferece edição; a Visão geral mostra o grupo (os ativos).
- **Onde se age na Mesa:** no painel lateral. A aba Ações do jogador é o
  personagem ativo dele (no combate, o combatente dele); a do mestre, o dano
  pendente do encontro inteiro e o combatente escolhido, que segue a vez até
  o mestre escolher outro. A fila de iniciativa na Mesa fica para leitura,
  mais as correções do mestre (iniciativa, empates, esconder, remover); no
  Preparo ela continua completa. Painel e fila usam as mesmas requisições
  (`screens/campaign/encounter-actions.ts`) e o mesmo encontro no cache do
  TanStack Query, então nada do combate existe em duas cópias.
- **Tempo real:** `useCampaignSocket` abre o socket da campanha no layout, uma
  vez por campanha, para o selo de rodada e os caches seguirem vivos em
  qualquer tela; o status chega às telas pelo contexto
  `CampaignSocketStatus`. Reconecta com backoff e, ao reconectar, refaz o
  fetch do feed. Eventos novos entram no cache do Query via
  `lib/feed-cache.ts`; `scene.updated` e `scene.closed`, via
  `lib/scene-cache.ts`, que descarta `version` menor que a já vista. Criar,
  editar, mudar o estado, ativar ou excluir uma ficha publica
  `characters.changed`, um aviso sem dados: quem está na sala refaz a consulta
  do elenco, das fichas abertas e da galeria. `inventory.changed`, também sem
  dados, invalida o inventário e as fichas abertas (`lib/inventory-cache.ts`),
  já que mover algo muda o baú e a ficha ao mesmo tempo. `chat.message` e `chat.removed`
  entram via `lib/chat-cache.ts`, que guarda os ids removidos: nem uma resposta
  atrasada, nem uma página antiga, nem o refetch da reconexão trazem de volta
  o texto de uma mensagem removida.
- **Chat:** rascunho, resposta em andamento e última linha lida ficam no
  `ChatSessionProvider`, montado no layout da campanha (por campanha), e não
  no painel. Na tela cheia, o `SceneStage` monta outra instância do painel da
  Mesa dentro do palco (o resto da página fica `inert`), e as duas leem o
  mesmo estado; só a que está à vista marca o chat como lido.
- **Componentes:** `components/` não busca dados; recebe props e é coberto por
  story. `screens/` compõe componentes e liga com a API.
- **Estilo:** Tailwind 4 com tokens CSS próprios. Cor crua e paleta padrão do
  Tailwind são proibidas pelo lint; o porquê está em
  [`design-system.md`](design-system.md).

## Fluxos principais

### Autenticação

1. `GET /api/auth/discord` gera um `state` (contra CSRF) e redireciona ao
   Discord, pedindo só o escopo `identify`.
2. O callback troca o código, cria ou atualiza o `User` e abre uma sessão na
   tabela `sessions`.
3. O cookie `qf_session` é HttpOnly; a sessão é invalidada no servidor no
   logout.

### Convite por link

O link do convite é o código de convite que já existia: `/invite/<código>`.
Trocar o código (`POST /api/campaigns/:id/invite`) invalida o link e o código
digitado de uma vez.

- `GET /api/invites/:code` é público (`optionalAuth`) e expõe só o nome da
  campanha, o nome e o avatar do mestre e o número de jogadores. Quem está
  logado recebe também a própria situação (já é membro, bloqueado, etc.).
- `GET /invite/:code` devolve o `index.html` do SPA com as metas Open Graph e
  Twitter injetadas no servidor (`invites/meta.ts`), porque o rastreador do
  WhatsApp e do Discord não executa JavaScript. Os links absolutos usam
  `APP_URL`; sem ela, a origem de `DISCORD_REDIRECT_URI`.
- `GET /api/invites/:code/card.png` gera o cartão da prévia com Satori e
  `@resvg/resvg-js`, com as fontes versionadas em `server/assets/fonts`. O
  resultado fica em cache em memória e renderizações simultâneas do mesmo
  cartão são unificadas. O avatar do mestre só é baixado de
  `cdn.discordapp.com`, com timeout de 2 s e limite de 1 MB; se falhar, o
  cartão usa as iniciais.
- As três rotas acima e o `POST /api/campaigns/join` dividem um limite de
  tentativas (`invites/attempt-limiter.ts`): 20 códigos inexistentes em 10
  minutos por endereço e, no `join`, também por usuário. Estourado o limite, a
  origem recebe 429 com `Retry-After` mesmo para um código válido, e a busca
  nem é feita. A janela deslizante fica em memória, por processo. O endereço é
  o do socket; `X-Forwarded-For` só vale com `TRUST_PROXY=true`, que supõe o
  app alcançável só pelo proxy. Endereços IPv6 dividem o limite por prefixo
  `/64`, porque um único cliente costuma dispor do prefixo inteiro.
- O login guarda o destino em `?next=` no cookie `qf_oauth_next`, validado na
  ida e na volta (`safeReturnPath`); em caso de falha, volta à página do
  convite.
- Remover um membro o grava em `campaign_bans`: entrar de novo devolve 403 até
  o mestre liberar (`GET /api/campaigns/:id/bans` e
  `DELETE /api/campaigns/:id/bans/:userId`).

### Autorização

- `requireAuth` resolve o usuário pelo cookie. Sem sessão: 401.
- `requireCampaignRole(...roles)` resolve o papel em `campaign_members`. Quem
  não é membro recebe **404**, não 403: confirmar que a campanha existe já
  seria um vazamento.
- Campanha arquivada (`campaigns.archived_at`, #197) é somente leitura, e
  isso é decidido só no `requireCampaignRole`: depois de conferir o papel,
  todo método que não seja GET, HEAD ou OPTIONS responde **409** ("Esta mesa
  está arquivada."), para mestre e jogador. Só passam as rotas marcadas com
  `allowArchivedWrites`: arquivar e reabrir (só o mestre, idempotentes, com
  evento no feed e `campaign.changed` no socket), o jogador sair e o mestre
  remover um membro. O que o cliente manda pelo socket (`token.move`,
  `area.preview`) também é ignorado. Entrar pelo código de uma mesa
  arquivada responde 409, e quem já é membro continua sendo levado a ela.
  Rota nova de escrita não precisa fazer nada para respeitar o arquivamento.
  Como um handler ainda pode aguardar o corpo ou um upload depois do
  middleware, cada escrita é contada até responder (`archive-gate.ts`, em
  memória, um processo): arquivar recusa escritas novas, espera as que já
  passaram (até 5 s; depois desiste com 409) e só então grava `archived_at`.
  Arquivar também solta os arrastes da campanha, e a liquidação de um lock
  abandonado não move token numa campanha arquivada.
- Regras finas (dono da ficha edita, mestre exclui, etc.) ficam na rota, com
  teste de integração no formato "jogador não consegue X".
- `GET /api/me/characters` filtra pelo usuário da sessão e só lista fichas das
  campanhas de que ele ainda é membro: ler uma ficha exige filiação, mesmo
  para o dono, então quem sai de uma campanha deixa de ver as fichas dela.
  Ativar (`POST .../characters/:id/activate`) é só do dono; nem o mestre ativa
  o personagem de outro.
- Painel do grupo (`GET /api/campaigns/:id/party`): só o mestre lê; jogador
  recebe 403. Traz os personagens ativos com CA e PV máximo já sob os efeitos
  do combate em andamento, e percepção passiva, condições, concentração e
  inspiração. A lista `characters`, que a mesa toda lê, não ganha esses campos.
- Mundo (`/api/campaigns/:id/world`): só o mestre escreve. O jogador lê as
  entradas públicas e as reveladas a ele; outra entrada responde 404, como se
  não existisse. As notas do mestre e a lista de quem vê saem só para o
  mestre (`toEntryView`). O socket avisa `world.changed` sem conteúdo, e cada
  um pede de novo o que pode ler.
  A imagem da entrada é um asset da mesma campanha; trocar, tirar a imagem
  ou excluir a entrada só desliga o asset, como no bestiário (a spec previa
  apagá-lo; o arquivo fica, com UUID novo a cada upload).

### Inventário do grupo

O baú da campanha e os itens identificados nas fichas (#192). Todo membro lê e
edita o baú: itens com nome, quantidade e nota opcional, e as cinco moedas da
ficha. O inventário é um só (`GET /api/campaigns/:id/inventory`); os itens
moram em `group_items` com `character_id` nulo no baú ou preenchido na ficha,
e o `equipment` em texto livre da ficha continua ao lado, sem conversão nem
interpretação. Mover item ou moedas entre o baú e uma ficha é uma requisição
só (`POST …/inventory/transfer`), resolvida numa transação SQLite: valida
saldo, quantidade, o personagem da mesma campanha e que quem pede é o dono da
ficha (nem o mestre move de/ou para a ficha alheia). Mover parte da quantidade
divide a linha; mover tudo muda o `character_id`; excluir o personagem devolve
os itens ao baú. Os limites (`INVENTORY_LIMITS`: nome 80, nota 200, quantidade
1–9999, 500 itens por campanha) e o teto de 999.999 moedas por denominação
recusam com 422/409, nunca truncam. As moedas do baú são editadas por delta
(`POST …/inventory/coins`), então dois ajustes simultâneos somam em vez de se
sobrescrever. Editar um item manda só os campos mudados e, com a quantidade, a
que o formulário mostrava ao abrir (`quantityFrom`): se parte do item foi movida
nesse meio-tempo, o servidor recusa com 409 em vez de duplicar, e quantidade sem
`quantityFrom` é 422. Os formulários guardam o que foi digitado até a escrita dar
certo, e a edição das moedas da ficha parte do saldo em que começou. A ficha também aplica `coinsDelta` em `PATCH …/state`, e o
formulário completo manda `coinsDelta` na edição, calculado contra o saldo do
momento em que abriu, e só manda `coins` absoluto na criação. O `PATCH` da
ficha lê e grava na mesma transação e, quando `coins`/`coinsDelta` não vieram,
não grava moedas; quando vem `coinsDelta`, aplica sobre o saldo atual. Assim um
formulário aberto antes de uma transferência não restaura o saldo antigo nem
apaga a transferência ao editar as moedas. Toda escrita
publica `inventory.changed` sem conteúdo para a sala, e a tela da campanha e a
aba Inventário da ficha pedem o inventário de novo.

### Onboarding

O onboarding ensina fazendo, na tela de verdade: uma pergunta nas boas-vindas,
uma trilha curta de primeiros passos e tarefas que aparecem no lugar onde a
ação acontece. Não há tour de telas nem vídeos.

- O estado é da conta, numa coluna JSON de `users` (`onboarding`: papel
  escolhido, quando as boas-vindas foram vistas, o que a conta já viu ou deixou
  de lado e quando compartilhou o convite). Fica no servidor para não voltar em
  outro aparelho. Linhas gravadas antes de um campo existir são lidas com o
  padrão (`normalizeOnboarding`).
- `GET /api/me/onboarding` devolve esse estado e os primeiros passos. O
  progresso é calculado a cada leitura a partir do banco e conta só o que a
  própria conta fez. A regra de quais passos cada papel segue é pura, em
  `shared/src/onboarding.ts`. Todo passo depende só da própria pessoa:
  "Enviar o convite" conta quando o link é copiado ou mandado pelo WhatsApp
  (`inviteShared`), não quando alguém entra. Abrir a cena espera o dia da
  sessão, então é só uma tarefa do Preparo, não um passo. Campanha arquivada
  não conta como mesa da pessoa: os passos só levam a mesas que ainda jogam, e
  a linha, as tarefas e as dicas não aparecem numa campanha arquivada.
- As boas-vindas abrem sozinhas só para a conta que não as viu e ainda não tem
  mesa (`tourDue`). Quem chega por convite já está na mesa: a trilha da
  campanha leva ao personagem (o editor abre ligado àquela campanha) e a Mesa
  pede a primeira rolagem. As tarefas e os primeiros passos esperam só
  enquanto as boas-vindas estão abertas. A migração que criou a coluna marcou
  as contas que já existiam como quem conhece a plataforma; a dica do Mundo,
  que veio depois, vale para elas também.
- Depois de cada ação que pode completar um passo (rolar, criar ou entrar numa
  campanha, salvar personagem, enviar uma cena), o cliente pede o estado de
  novo, e a trilha anda na hora. Criar uma campanha leva à tela do convite;
  entrar numa leva a ela; criar o personagem pela trilha leva à Mesa.
- `PATCH /api/me/onboarding` aceita só `role`, `tourCompleted`, `hintSeen`,
  `inviteShared` e `restartTour`; qualquer outra chave é 422. Não há rota para
  ler ou mudar o onboarding de outra conta. O patch relê o estado gravado e
  grava numa transação síncrona, então dois patches simultâneos (duas dicas
  dispensadas ao mesmo tempo) não apagam um ao outro.

### Rolagem e feed ao vivo

```mermaid
sequenceDiagram
  participant J as Jogador (cliente)
  participant S as Servidor
  participant DB as SQLite
  participant H as EventHub
  participant M as Mesa (sockets)

  J->>S: POST /characters/:id/rolls { kind, mode }
  S->>S: valida papel e posse da ficha
  S->>S: calcula bônus e rola (shared/)
  S->>DB: grava session_event
  S->>H: publish(campaignId, event)
  H->>M: session.event (secreto só para o mestre)
  S-->>J: resultado
```

O cliente nunca rola: envia a intenção, o servidor calcula com os valores
salvos da ficha e devolve o resultado pronto. Rolagens secretas do mestre são
filtradas tanto na leitura do feed (no SQL) quanto no broadcast do socket.

O WebSocket autoriza **antes** do upgrade (sessão e papel); um socket nunca
troca de campanha. O hub guarda o papel e o `userId` de cada conexão: eventos
do feed passam por `redactEvent` (o mesmo filtro da leitura paginada) e o
combate sai por `publishCombat`, que chama `projectEncounter` para cada
socket; a cena do VTT, por `publishScene` com `projectScene`, e
`publishSceneClosed` avisa a sala inteira que a cena aberta saiu da mesa. Como o papel é conferido só no upgrade, toda rota que encerra uma
filiação (o mestre remove o membro ou ele sai) chama `hub.kick`, que tira os
sockets daquele usuário da sala e os fecha com o código 4404; uma rota futura
que mude o papel precisa fazer o mesmo, para a reconexão passar pela
autorização de novo. Não há replay de eventos: ao reconectar, o cliente refaz o
fetch.

O socket recebe uma única mensagem do cliente, `token.move` (veja "Movimento"
abaixo); todo o resto continua em REST, com o RBAC testado nas rotas. A
entrada é validada em `server/src/events/inbound.ts`: frame de até 1 KB (acima
disso o socket fecha com 1009), no máximo 40 mensagens por segundo por socket
(o excedente é descartado sem resposta) e só quem tem a trava do token é
repassado. Novos tipos de evento (combate, tokens) entram no mesmo canal, e o
cliente tem fallback para tipos que ainda não sabe renderizar.

### Retenção do feed

**Decisão (#198):** o feed guarda o histórico completo da campanha, com a
paginação por cursor que já existe. Não há descarte, arquivo nem limite de N
eventos. A decisão foi tomada sem medições de volume real; o medidor descrito
abaixo existe para rever essa decisão quando houver dados de uso.

**Por quê.**

- A Mesa não carrega o histórico inteiro: `GET /api/campaigns/:campaignId/feed`
  entrega 50 eventos por padrão (`limit` aceita de 1 a 100) e usa o `id` do
  evento mais antigo da página como cursor `before`.
- O banco tem o índice `session_events_campaign_created_idx` em
  `(campaign_id, created_at)`, e a ordenação desempata pelo `rowid` para manter
  a ordem de inserção no mesmo segundo.
- O feed é o registro do jogo e base do resumo de sessão (#187); apagar
  eventos perderia histórico de forma irreversível. O chat já tem retenção
  própria (as 500 últimas mensagens por campanha) e não passa pelo feed.
- A escala alvo é uma mesa self-hosted por instância, da ordem de 10 usuários
  e 3 conectados; sem medição real, escolher um N ou um arquivo seria
  adivinhar.

**O que a paginação não garante.** O custo não é constante. O cursor em
`readFeed` (`server/src/events/feed.ts`) é uma condição
`(created_at < cursor OR (created_at = cursor AND rowid < cursor.rowid))`, que
não faz seek até o cursor: o SQLite percorre desde o evento mais novo da
campanha até achar os mais antigos. A primeira página é rápida; a página funda
cresce com o total de eventos. Em teste sintético com 300 mil linhas (dados
sintéticos, não medição de uso), o tempo ficou na ordem de 1 ms na primeira
página e de algumas dezenas de ms (~30 ms) na página funda, crescendo
linearmente com o total de eventos da campanha; o número depende da máquina.
Quando o sinal aparecer, a correção barata é trocar o `OR` do cursor por uma
comparação de row value, `(created_at, rowid) < (?, ?)`, fazendo o SQLite usar
o índice (`campaign_id=? AND created_at<?`) — na mesma página funda sintética,
o revisor mediu 0,2–0,4 ms. É só direção, não está implementado. Do lado do
navegador, páginas antigas carregadas e eventos ao vivo se acumulam na mesma
lista do cache do feed (`lib/feed-cache.ts` e `SessionFeed.tsx`), sem limite
explícito; recarregar a Mesa volta à página recente de 50 eventos.

**Sinais para rever a decisão.** A decisão volta à mesa quando as medições ou o
uso real mostrarem algum destes:

- o tempo da página funda medido pelo script passar a uma espera perceptível ao
  carregar histórico (ordem de centenas de milissegundos ou mais);
- o tamanho do banco ou os bytes por campanha fizerem o backup, a cópia ou o
  disco apertarem, ou o payload dos eventos dominar o arquivo;
- a Mesa ficar lenta ou consumir memória demais no navegador com a lista de
  eventos carregados — isso pede limitar a janela renderizada no cliente, sem
  apagar o histórico do banco;
- a #187 (resumo de sessão) ou outra feature precisar de retenção diferente.

Se o custo persistente justificar, a direção a avaliar é manter os últimos N
eventos **com arquivo** para consulta ao passado, não descarte definitivo.
Qualquer mudança de política passa por medição real antes.

**Medição.** `npm run measure:feed -- <arquivo.db>` abre o arquivo SQLite em
modo somente leitura e imprime: o tamanho do arquivo, e por campanha (pelo id,
sem nome) a quantidade de eventos, os bytes de payload (JSON em UTF-8) e o
tempo mediano da primeira página e de uma página funda (a página mais antiga,
com os 50 eventos mais antigos), usando o `readFeed` real como mestre; não
imprime conteúdo de eventos nem dados pessoais. Rode
numa **cópia do backup** (o backup do README já é uma cópia consistente), não
no banco vivo. A imagem Docker não copia `scripts/`: rode a partir de um
checkout do repositório com `npm ci`. A lógica e o teste estão em
`server/src/feed/retention.ts` e `server/src/feed/retention.test.ts`.

### Chat da mesa

A conversa escrita da mesa fica fora do jogo: tabela própria
(`chat_messages`), nunca `session_events`, para o Feed paginado continuar só
com o jogo e o chat ter retenção própria. Ao gravar uma mensagem, a mesma
transação apaga as mais antigas além das 500 da campanha; a publicação no hub
(`publishChat`, para a sala inteira) vem depois. As menções são resolvidas no
envio, contra os membros daquele momento, e guardadas com o trecho do texto
(`{ userId, start, end }`), então trocar de nome não muda o destaque. A
remoção (autor ou mestre; outro jogador recebe 403, porque vê a mensagem)
apaga o texto no banco e sai como `chat.removed`, só com o id. O limite de
frequência é o desenho do `createAttemptLimiter` de `invites/`, contando os
envios aceitos por pessoa e campanha, em memória como o hub.

### Combate

Toda mudança num encontro segue o mesmo caminho, numa transação SQLite: lê o
encontro e os combatentes, aplica as regras de `shared/src/combat.ts`,
incrementa `version` e grava; depois publica `combat.updated` com o estado
completo **projetado para cada conexão** e responde com a projeção de quem
pediu. O jogador nunca recebe encontro em preparação, combatente escondido nem
CA, iniciativa, ataques ou lembretes de monstro. O PV de um monstro visível é
da mesa (decisão da #111, que antes mostrava só a faixa de saúde): o jogador o
lê na fila, no token e nos eventos de dano do feed, e só o mestre o muda. Pelo mesmo motivo,
toda rolagem de iniciativa feita na preparação vai para o feed como secreta. O
cliente descarta mensagem com `version` menor que a conhecida e refaz o fetch
ao reconectar. Excluir um encontro publica `combat.deleted` só para quem podia
vê-lo (o de preparação, só para o mestre); o cliente o tira do cache e, se
estava aberto, volta para o padrão da seção.

Um ataque compara o acerto com a CA do alvo no servidor e nunca aplica dano
sozinho: um acerto vira um lembrete de dano pendente no alvo, que só o mestre
aplica ou descarta, pelo mesmo caminho de qualquer dano. A redação do feed
segue a regra da projeção: do ataque de um monstro o jogador recebe acerto ou
erro, crítico e o total do dano, sem o d20, o total do acerto, a expressão, os
dados nem a CA de um alvo monstro. Com qualquer um deles, o bônus ou o dano do
statblock sairiam numa conta. O dano pendente de um ataque secreto também não
aparece para o jogador, nem no próprio personagem.

Um ataque por salvaguarda com alvo rola a salvaguarda do alvo no servidor, na
mesma transação, com os modificadores copiados do statblock (ou os da ficha,
para um personagem). O dano pendente já sai inteiro ou pela metade, e o mestre
ainda o ajusta antes de aplicar. Da salvaguarda de um monstro o jogador
recebe só se passou ou falhou: com a CD, o d20 e o total entregariam o bônus.
Uma linha de salvaguarda pode atingir vários alvos (uma área): todos são
validados antes de gastar o turno, o dano é rolado uma vez e o evento guarda
cada alvo com a própria salvaguarda. Um alvo oculto fica marcado no evento e
sai da cópia do jogador; um evento sem nenhum alvo visível não chega a ele. Num
ataque com rolagem de acerto, o alvo oculto continua tornando o evento secreto.

Pedido de turno leva `expectedActiveCombatantId` e `expectedRound`: se não
baterem com o turno atual, a resposta é 409 com o estado atual, o que evita
turno pulado duas vezes por clique duplo ou mestre e jogador ao mesmo tempo. O
round é o que distingue dois turnos seguidos do mesmo combatente quando só ele
está de pé. PV e condições de personagem continuam na ficha; mudar a ficha de
quem está num encontro também publica `combat.updated`, e excluí-la passa o
turno adiante, como remover o combatente, antes de o cascade apagá-lo.

Efeito temporário (#112) é a exceção: vive no combatente, mesmo no de
personagem, e nunca altera a ficha nem o statblock. O servidor soma a base e
os efeitos: o ataque compara com a CA efetiva, o turno anda o deslocamento
efetivo (antes das condições) e o PV máximo efetivo é o teto da cura, também
quando a ficha é editada no meio da luta. O dano pendente já sai com a
sugestão de imunidade, resistência ou vulnerabilidade ao tipo reconhecido no
texto do ataque, junto do valor rolado; o mestre ainda ajusta. Um efeito que sobe o PV
máximo (Auxílio) sobe os PV atuais junto, gravados na ficha, e ao sair só
corta o que passa do novo teto. Todos os efeitos saem quando o encontro
termina ou o combatente deixa a luta. Efeito de concentração cai de vez quando
a concentração da origem acaba, pelo botão, por cair a 0, pela ficha ou porque
a origem saiu do encontro. O mestre gerencia todos; o jogador põe efeito no
próprio personagem, ou num aliado quando a origem é o personagem dele, e tira
esses. De um monstro, o jogador recebe só o nome de cada efeito. O feed conta
efeito aplicado, removido e expirado (pela duração ou pela concentração) só
pelo nome, também num aliado; num combatente oculto, o evento é secreto.

Aliado aberto à mesa não é mais só personagem (#114): um combatente que não é
personagem pode ter um **controlador**, um jogador da campanha
(`combatants.controller_id`). Ele passa a valer como o dono para toda checagem
que já existia (iniciativa, turno, economia, ataque, PV, condições, efeitos),
e a projeção e a redação do feed o tratam como um personagem: CA, ataques e
iniciativa abertos a todos os jogadores, ataque não secreto, só o controlador
e o mestre agem com ele. Uma criatura controlada nunca fica oculta. O mestre
dá e tira o controle; o jogador cria a própria invocação, a partir do próprio
personagem no combate em andamento, com uma ficha simples e sem ver o
bestiário, e edita e dispensa só a que ele fez. A invocação "junto" usa a
contagem de quem a invocou e age logo depois dele, com turno próprio; se quem
invocou sai do encontro, ela fica com a contagem que tinha e passa a agir na
própria vez. Quem sai ou é removido da campanha devolve as criaturas que
controlava ao mestre.

No mapa, o token da criatura controlada é do controlador enquanto o combate
corre: ele o move como o do próprio personagem (na vez dela, confirmando o
movimento), vê o alcance e ancora área nele; tirar o controle solta o arrasto
em curso. A invocação feita pela ficha simples aparece numa casa livre ao
lado do token de quem a invocou, na cena aberta. A invocação sai do combate,
com o token, quando a concentração que a sustenta acaba (pelo combate, pela
ficha ou por uma nova magia de concentração; a saída fica em
`server/src/combat/leave.ts`, que as rotas da ficha também usam), ao fim da
duração em rounds (contada no fim do turno dela) e no fim do encontro; se era
a vez dela, o turno passa adiante. O feed conta a entrada e a saída
(`combat.summon`), com o motivo.

### Campo de batalha (VTT) — decidido, em implementação

As escolhas da fase 4 foram fechadas por medição no
[spike do VTT](history/2026-11-12-vtt-spike.md) e detalhadas na
[spec da fase 4](history/2026-11-12-vtt-battlefield-phase4.md). Já
implementados: regras do grid e limites do mapa em `shared/src/battlefield.ts`,
a tabela `scenes` e as rotas de cena em `server/src/scenes/` (criar com o
mapa, editar nome e grid, trocar o mapa, excluir, abrir e fechar para a mesa),
com `scene.updated` e `scene.closed` no socket, e as telas da entrega 1. Da
entrega 2, o servidor dos tokens: a tabela `tokens`, as rotas em
`server/src/scenes/tokens.ts`, as travas em memória
(`server/src/scenes/locks.ts`) e o socket recebendo `token.move`; e as telas
dos tokens: o socket da campanha expõe o envio e um store de movimento fora
do cache do TanStack Query (`useCampaignChannel`), que o canvas lê a cada
quadro, para 30 mensagens por segundo nunca renderizarem o React. Da
entrega 3, as regras do fog em `shared/src/fog.ts` e o servidor: ligar e
desligar no `PATCH` da cena (desligar guarda a área revelada) e
`POST …/scenes/:sceneId/fog`, só do mestre; e a tela: a camada e as
ferramentas do fog no `MapCanvas`, o painel "Fog of war" da Mesa
(`useFogControls`, sem otimismo: o mapa muda com a resposta do servidor) e
"ver como jogador" calculado no cliente com o mesmo `isTokenVisible`, para o
que o `TokenView` do mestre traz `combatantHidden`.

- **Onde as telas moram (#88).** Com a campanha dividida em rotas, a "seção
  Mapa" da spec não volta à página única: a lista de cenas do mestre é uma
  seção do Preparo (`/prep`), a miniatura da cena aberta entra na Visão geral,
  e a "tela do mapa" é a Mesa (`/campaigns/$campaignId/table`), com o canvas
  no centro e, para o mestre, abrir e fechar para a mesa e o grid. Não há rota
  própria do mapa: "Ver mapa" no Preparo abre a cena num diálogo do mestre,
  com o mesmo canvas, o grid e o botão de abrir para a mesa, para preparar uma
  cena antes de mostrá-la.
- **Upload do mapa com progresso.** O envio usa `XMLHttpRequest`, porque o
  `fetch` não informa o progresso do upload; ao terminar o envio, a tela mostra
  "Preparando o mapa no servidor…" até o `sharp` responder. Fechar o diálogo
  cancela o envio.

- **Canvas 2D direto**, sem biblioteca: pan, zoom, pinça e hit-test escritos à
  mão. A lista de tokens e o movimento por teclado ficam em DOM, fora do canvas.
- **Cena projetada por papel, como o combate.** `projectScene` monta o que
  cada um recebe, tanto na resposta REST quanto no socket. O jogador só
  enxerga a cena aberta para a mesa (`campaigns.active_scene_id`; outra cena é
  404). Toda mudança gravada sobe a `version` e publica `scene.updated` com a
  cena projetada; fechar o mapa ou excluir a cena aberta publica
  `scene.closed`.
- **Fog of war como multipolígono das áreas reveladas.** União e diferença
  (`polygon-clipping`) são regra pura em `shared/`. O mestre envia a forma e o
  modo, o servidor calcula o estado oficial e o guarda numa coluna JSON da
  `Scene`; o fog viaja dentro de `scene.updated`, o mesmo estado que recebe
  quem reconecta. O fog também decide visibilidade: token que não é de
  aliado com o centro na área oculta não sai do servidor para o jogador,
  assim como o token escondido pelo mestre e o do combatente escondido no
  encontro. Tokens de aliado aparecem sempre: o de personagem e, no combate
  em andamento, o da criatura que um jogador controla (#114). No arrasto ao vivo vale a
  posição recebida: o `token.moving` de uma criatura que entra na área oculta
  para de chegar ao jogador ali. Trocar o mapa escala o fog em cada eixo como
  os tokens, para o que estava oculto continuar oculto num mapa de outra
  proporção; se o grid volta ao padrão, o fog volta a tudo oculto.
  O fog é só do mapa: a iniciativa e a lista de alvos seguem o "escondido no
  encontro".
- **Movimento:** o `grab` é REST e trava o token (validade de 3 s, renovada a
  cada movimento, liberada ao soltar ou quando o socket fecha). Só quem tem a
  trava manda `token.move` pelo socket (30 Hz, sem banco), que o servidor
  repassa como `token.moving` a quem vê o token. Soltar é um `PATCH` com a
  posição: grava uma vez por arrasto, libera a trava, sobe a `version` e
  publica `scene.updated`, que vence qualquer interpolação. O receptor
  interpola com um buffer de intervalo + jitter. A posse por papel é conferida
  no `grab` e de novo ao soltar.
- **Movimento em combate** ([spec](history/2026-11-13-turn-and-movement.md)):
  com o round 1 começado, o servidor só deixa o jogador pegar e mover o
  próprio token na vez dele e cobra o custo em casas de 1,5 m (as casas que o
  token deixa e entra) do orçamento do turno, guardado no combatente; o mestre
  gasta o do combatente da vez ou move sem gastar. O cliente segura o soltar
  numa posição pendente, com a trava viva, até a confirmação. Uma trava
  abandonada ou a vez que passa devolvem o token, sem gastar. O alcance
  (`TokenView.reach`) é calculado no servidor, e o de criatura não chega ao
  jogador.
- **Tamanho de criatura (#194).** Um token ocupa as casas do seu tamanho no
  grid — Minúsculo e Pequeno/Médio 1×1, Grande 2×2, Enorme 3×3, Imenso 4×4 —
  calculadas pela posição encaixada (`occupiedCells`, em
  `shared/src/battlefield.ts`), mesmo quando está fora do encaixe; sem grid,
  nenhuma. O token Minúsculo ocupa a casa inteira nas regras, mas é desenhado
  com metade da largura dela (`tokenDiameter`). A distância entre dois tokens sai das casas ocupadas mais próximas,
  com a diagonal valendo uma casa (`squaresBetweenTokens` e
  `metersBetweenTokens`, em `shared/src/turn.ts`); adjacentes ficam a uma casa
  e sobrepostos a zero. `tokenAreaCells` e `tokenInArea`, em
  `shared/src/areas.ts`, cruzam as casas ocupadas com as da área: qualquer
  casa basta, inclusive só a borda de um token grande, e a #196 usa essa
  interseção para pré-selecionar alvos. Um token preso na borda do mapa ocupa a
  última casa com o centro no mapa, a mesma regra das áreas. O alcance de um
  ataque (`attackArea`) cresce a partir das casas ocupadas; o de movimento
  (`reachArea`), a partir da casa em que está o centro, a mesma de onde o
  servidor cobra, para um token fora do encaixe não mostrar um destino que o
  servidor recusa. O movimento continua cobrando o deslocamento da
  criatura, uma vez, sem multiplicar pelas casas que ela ocupa, e o alcance
  segue só informativo.
- **Travas em memória, num só processo.** `createTokenLocks` guarda quem
  arrasta cada token e a última posição recebida. Uma trava que expira sem
  movimento, ou cujo dono fecha o último socket na campanha, é *abandonada*: o
  servidor grava a última posição recebida (com encaixe no grid, e só se o
  dono ainda vê o token), sobe a `version` e publica a cena, e o token fica
  livre. Ler uma trava nunca grava: a vencida encontrada numa leitura é
  liquidada depois da transação em curso. Esconder o token, ou o combatente
  dele, encerra o arrasto do jogador; trocar o mapa encerra os arrastos da
  cena. Pegar o token também publica a cena, com
  `movingBy` dizendo quem move. Rodar mais de um processo exigiria levar as
  travas para fora da memória.
- **O combate muda o mapa.** Um token de combatente lê nome, tamanho e
  visibilidade do combatente; toda mudança num encontro sobe a `version` e
  republica as cenas que têm tokens dos seus combatentes, inclusive quando a
  mudança os remove (o combatente removido ou o encontro excluído leva o token
  junto, por cascata). Editar a ficha ou excluir o personagem faz o mesmo com o
  token dele.
- **O mapa também muda o combate, num caso só.** O mestre excluir o token de
  um combatente tira a criatura do encontro, com os mesmos efeitos da remoção
  pela iniciativa: se era a vez dela, o turno passa, os arrastos de quem não
  tem a vez são liberados e as outras cenas do encontro são republicadas. Há
  duas exceções. Encontro encerrado é histórico e não muda. E, se a criatura
  ainda tem token em outra cena, ela continua no combate.
- **Nome de combatente é estável.** Uma cópia do bestiário recebe o próximo
  número depois de todos os nomes do encontro, inclusive os ocultos, e nem a
  entrada de outra cópia nem revelar a criatura a renomeiam. A numeração que
  o jogador vê pode ter buracos (Goblin 1, 2, 4), como já acontecia quando um
  combatente era removido. A troca de nomes confundia o mestre, que removia a
  criatura errada (#156).

- **Gabaritos de área** ([spec](history/2026-11-27-area-templates.md)):
  a geometria é regra pura em `shared/src/areas.ts` (as formas em metros, as
  casas que a área cobre por pelo menos metade, a origem no cruzamento do
  grid). A área persistente fica na tabela `scene_areas`, com as medidas em
  metros, então recalibrar o grid a redimensiona; trocar o mapa move a origem
  na proporção, como os tokens. Ela viaja em `SceneView.areas`, projetada por
  `isAreaVisible`: o jogador não recebe área oculta, nem a ancorada num token
  que ele não recebe (ela denunciaria o token), nem a do mestre com a origem
  sob o fog; a do jogador aparece sempre, como o token de personagem. A área
  ancorada sai em cascata com o token e é desenhada na posição dele, inclusive
  a do arrasto ao vivo. A área de referência nunca é gravada: o cliente manda
  `area.preview` pelo socket e o servidor repassa `area.previewing` a quem
  pode ver, só na cena aberta para a mesa (limpar só avisa as conexões que
  receberam a última); quem assiste a descarta 1,5 s sem
  notícia, ou 5 s depois de solta, sem precisar de trava.
- **Área pré-seleciona alvos (#196).** `areaTargets`, em
  `shared/src/area-targets.ts`, usa `tokensInArea` para achar os tokens
  atingidos, casa token de personagem pelo `characterId` e token de
  combatente pelo `combatantId`, e devolve os combatentes na ordem recebida
  (a da iniciativa), sem repetir. Trabalha só sobre a `SceneView` e o
  encontro já projetados: o que quem ataca não recebe (oculto, sob o fog) não
  entra nem é contado; aliados entram, o próprio atacante (que o servidor
  recusa em `parseTargets`) e criaturas derrotadas ficam fora, e personagem a
  0 PV fica dentro. Acima de 20 alvos valem os 20 primeiros na ordem da
  iniciativa como padrão, guardando o total visível para o aviso e todos os
  atingidos (`hitIds`), marcados "na área" na lista para quem ataca trocar
  à mão; sem grid, a seleção
  continua manual. Na Mesa, o `AreaTargetProvider` (como o
  `AttackRangeProvider`) guarda a última geometria da referência desenhada
  localmente, que some do mapa em 5 s e acompanha a troca do mapa em
  proporção, como os tokens e as áreas persistentes, e a seleção de alvos por atacante,
  compartilhada entre painéis. O `TargetPicker` só troca a seleção quando o
  atacante escolhe o gabarito (a referência recente ou uma área persistente
  da cena) e clica em "Aplicar área aos alvos"; a área persistente nunca
  altera os alvos sozinha e a edição manual fica até a próxima aplicação
  explícita. Aplicar não rola nada: o botão do ataque e as validações do
  servidor continuam valendo.
- **Régua** ([spec](history/2026-12-22-ruler.md)): a medida é regra pura em
  `shared/src/ruler.ts`, a soma dos trechos de um caminho de até 16 pontos,
  cada um contado como o deslocamento. Segue o transporte da área de
  referência (`ruler.preview` do cliente, `ruler.previewing` para a mesa),
  nunca gravada e só na cena aberta. O servidor repassa os pontos a todos,
  menos a régua do mestre com algum ponto sob o fog, que não chega ao jogador
  (`isRulerVisible`); limpar só avisa as conexões que receberam o último
  caminho, na mesma cena, e não quem o fog de agora deixaria ver.

```mermaid
sequenceDiagram
  participant J as Jogador (arrasta)
  participant S as Servidor
  participant M as Mesa (sockets)

  J->>S: POST grab (REST)
  S->>S: posse por papel e trava livre?
  loop 30 Hz enquanto arrasta
    J->>S: token.move(x, y) (socket)
    S-->>M: token.moving (efêmero, só a quem vê o token)
  end
  J->>S: PATCH token (x, y)
  S->>S: grava posição, version + 1, libera a trava
  S-->>M: scene.updated (projetada por papel)
```

## Armazenamento de arquivos

Avatares (e, no VTT, mapas) passam pelo `AssetStore` em
`server/src/assets/store.ts`. As rotas só conhecem essa interface:
`save` guarda o arquivo e `urlFor` diz de onde o navegador o carrega. O
armazenamento é escolhido uma vez, na subida, por `ASSET_STORAGE`.

| Modo | Onde fica | Como o navegador carrega |
| --- | --- | --- |
| `disk` (padrão) | `UPLOADS_DIR`, ao lado do banco | `/uploads/...`, servido pelo próprio processo |
| `r2` | Bucket do Cloudflare R2 | `R2_PUBLIC_URL/...`, direto da rede da Cloudflare |

O banco guarda só o caminho (`campaigns/<campanha>/<uuid>.<ext>`), nunca a
URL. O mesmo caminho é o arquivo no disco e a chave no bucket, então a URL é
montada na leitura e trocar de armazenamento é copiar a pasta para o bucket,
sem migração de dados. Cada caminho leva um UUID novo e nunca é sobrescrito,
por isso o R2 entrega as imagens com cache permanente
(`Cache-Control: immutable`).

O servidor não confia no tipo nem no nome que o navegador manda: abre a imagem
com `sharp` e guarda a própria cópia (`server/src/assets/image.ts`). O
`sharp` roda fora da thread principal e é dependência nativa no mesmo
processo, como o `better-sqlite3`; no Windows, instala com `--ignore-scripts`.

- **Avatares:** entrada de até 5 MB (413 acima disso) e até 8192 px em cada
  lado, lidos só do cabeçalho antes de decodificar (`limitInputPixels` como
  segunda barreira contra imagem-bomba). Uma imagem no limite chega a ~400 MB
  durante a decodificação, então os uploads são processados um de cada vez:
  pedidos em paralelo esperam na fila em vez de somar memória no processo
  único. Em produção o container do app tem teto de 640 MB
  (`deploy/compose.yaml`): cabe o processo (~150 MB) mais uma imagem no
  limite; subir o lado máximo exige rever esse teto. Aceita PNG, JPEG, WebP e GIF pelo formato
  detectado no conteúdo; o resto, ou o que não decodifica, recebe 422 sem
  tocar no armazenamento nem gravar linha em `assets`. A saída é WebP q82 com
  até 512 px de lado (sem ampliar), orientação EXIF aplicada aos pixels e
  transparência mantida. Nenhum metadado (EXIF, GPS, ICC, XMP) sobrevive, e
  do GIF animado fica só o primeiro quadro. O banco guarda o tipo e o tamanho
  da cópia, não do arquivo enviado. Avatares enviados antes disso não foram
  reprocessados.
- **Enquadramento do avatar:** o upload aceita um campo `crop` (JSON
  `{ x, y, size }`, frações da imagem já orientada; `shared/src/avatar-crop.ts`).
  O jogador escolhe o círculo no cliente, mas é o servidor que recorta o
  original e guarda um quadrado, então ficha e token mostram o mesmo
  enquadramento sem coluna nova. Recorte inválido recebe 422. Sem o campo, a
  cópia mantém a proporção e quem a exibe continua cortando ao centro, puxado
  para cima.
- **Mapas do VTT** (`server/src/assets/maps.ts`, decidido no
  [spike](history/2026-11-12-vtt-spike.md)): entrada JPEG, PNG ou WebP de 64 a
  8192 px de lado e até 25 MB (o corpo maior que isso é recusado com 413 antes
  de ser lido); saída em JPEG mozjpeg q82 com até 4096 px de lado, sem
  metadados, orientação EXIF aplicada e transparência sobre branco. A largura e
  a altura da cópia são o espaço do grid, dos tokens e do fog. Mapas e avatares
  dividem a mesma fila de decodificação. Ao trocar o mapa ou excluir a cena, a
  linha em `assets` sai, mas o arquivo fica no armazenamento, como o avatar
  substituído.

### Por que R2, e por que opcional

**Por que um armazenamento de objetos.** Em disco, cada imagem passa pelo
processo Node, e o arquivo se perde se o volume não for persistido. Num
bucket, as imagens sobrevivem a qualquer recriação do servidor e são entregues
por uma CDN, perto de quem está na mesa.

**Por que Cloudflare R2, e não Amazon S3.** Avatar é escrito uma vez e lido a
cada abertura de campanha, por todos os jogadores. O custo que cresce é o de
leitura, e o R2 não cobra transferência de saída. O S3 cobra cada GB baixado
além da cota gratuita e só vira CDN com o CloudFront na frente, que é um
segundo serviço para configurar. O R2 ainda tem um plano gratuito permanente
que cobre com folga os avatares de uma mesa. A API do R2 é a do S3, e o
servidor usa o SDK oficial da AWS (`@aws-sdk/client-s3`): voltar para o S3,
ou ir para qualquer serviço compatível, é configuração, não código novo.

**Por que opcional.** O princípio 3 (um processo, um artefato) e a escala
alvo continuam valendo: quem hospeda uma mesa sozinho não precisa de conta em
serviço externo, e o disco segue como padrão. O R2 é uma escolha de quem
hospeda, para não depender do volume local e tirar o tráfego de imagens do
servidor. Nada no cliente muda: ele recebe uma URL pronta, como antes.

**Alternativas descartadas.**

- **Amazon S3 com CloudFront:** mesmo resultado, mas com taxa de saída e dois
  serviços para configurar.
- **R2 obrigatório:** quebraria o self-host sem conta na Cloudflare.
- **Guardar a URL completa no banco:** trocar de armazenamento, ou de domínio
  do bucket, exigiria migrar todas as linhas de `assets`.

**Consequências.**

- Ligar o R2 numa instância com avatares em disco exige copiar `UPLOADS_DIR`
  para o bucket. Até lá, os avatares antigos não aparecem. O passo a passo está
  no [`README.md`](../README.md#avatares-no-cloudflare-r2-opcional).
- `/uploads` continua servido mesmo com o R2 ligado, então voltar para `disk`
  não perde o que ainda está no disco.
- Uma falha ao guardar no bucket responde 502 com mensagem em português, e
  nenhuma linha é gravada em `assets` para um arquivo que não foi guardado.
- As credenciais do R2 ficam só no servidor, em variáveis de ambiente. O
  navegador nunca escreve no bucket: o upload continua passando pela rota, que
  valida tipo, tamanho e papel na campanha.

## Princípios

São as regras que não mudam de uma feature para outra:

1. **O servidor é a fonte de verdade.** Rolagens, permissões, visibilidade e
   estado de jogo são calculados e autorizados no servidor.
2. **Regra 5e pura vive em `shared/`**, com teste unitário. Cliente usa para
   preview e validação; servidor usa para valer.
3. **Um processo, um artefato.** Nada de serviço extra sem uma razão que a
   escala alvo justifique.
4. **Fatias verticais.** Cada entrega precisa ser usável numa sessão real.
5. **Idioma:** código em inglês (identificadores, arquivos, rotas, campos
   JSON, colunas, comentários, descrições de teste); texto visível ao usuário e
   documentação em pt-BR. Mensagens de erro da API são texto visível: campo
   `error`, conteúdo em português.

## Decisões registradas

O raciocínio completo, com alternativas descartadas, está em
[`history/`](history/). Resumo:

| Decisão | Por quê | Onde |
| --- | --- | --- |
| Vite + React SPA + Hono, não Next.js | Tudo atrás de login (sem SEO/SSR) e o WebSocket precisa morar no mesmo processo | [MVP, decisão 1](history/2026-09-04-mvp-campaign-management.md) |
| SQLite + Drizzle, não Postgres | Uma mesa por instância; backup é copiar um arquivo | [MVP, decisão 5](history/2026-09-04-mvp-campaign-management.md) |
| `better-sqlite3`, não `node:sqlite` | `node:sqlite` ainda é experimental | [MVP, decisão 5](history/2026-09-04-mvp-campaign-management.md) |
| Discord OAuth como único login | O público já tem Discord; menos código que senha | [MVP, decisão 6](history/2026-09-04-mvp-campaign-management.md) |
| WebSocket, não SSE | O arrasto de tokens do VTT vai exigir latência baixa nos dois sentidos | [MVP, decisão 8](history/2026-09-04-mvp-campaign-management.md) |
| Personagem nasce dentro da campanha | Elimina vínculo e desvínculo e a questão do histórico | [MVP, decisão 9](history/2026-09-04-mvp-campaign-management.md) |
| Um personagem ativo por jogador e campanha, por índice único parcial | O jogador guarda vários personagens (mortos, aposentados) e a mesa precisa saber qual ele traz; o banco recusa dois ativos mesmo com requisições simultâneas. A primeira ficha nasce ativa; excluir a ativa não promove outra; a migração ativou a ficha alterada por último | [#88](https://github.com/DanielTrindade/quest-fast/issues/88) |
| Tabela `Asset` desde o MVP | Avatares hoje, mapas grandes no VTT | [MVP, decisão 11](history/2026-09-04-mvp-campaign-management.md) |
| `SessionEvent` como união discriminada, com fallback | Combate e VTT adicionam tipos sem quebrar o cliente | [session-qol](history/2026-09-10-session-qol-foundations.md) |
| Ficha oficial 2024, sem motor de regras | Valores derivados com ajuste manual; sem calcular CA por armadura | [ficha oficial](history/2026-09-13-official-character-sheet.md) |
| PV, condições e concentração do personagem só na ficha | O combatente que vem de um personagem lê e grava a ficha; nunca há dois PV divergentes | [combate](history/2026-10-22-combat-and-bestiary.md) |
| Efeito temporário no combatente, não na ficha | A ficha nunca precisa ser desfeita depois da luta; o efeito sai com o encontro | [efeitos](history/2026-11-25-temporary-effects.md) |
| Combate projetado por papel no servidor | O jogador nunca recebe PV de monstro, combatente escondido nem encontro em preparação, nem no REST nem no socket | [combate](history/2026-10-22-combat-and-bestiary.md) |
| Combatente com id estável, turno por identidade | O token do VTT vai se ancorar no combatente; adicionar ou remover alguém não move o turno | [combate](history/2026-10-22-combat-and-bestiary.md) |
| Tokens próprios + Storybook como fonte da interface | Consistência e auditoria automática de a11y/overflow | [design system](history/2026-09-04-design-system-foundation.md) |
| Link do convite = código de convite existente | Um só segredo para o mestre trocar: a troca invalida o link e o código. A prévia pública expõe só nome da campanha, nome e avatar do mestre e número de jogadores | [Convite por link](#convite-por-link) |
| Uploads em disco por padrão, Cloudflare R2 opcional (não S3) | Avatar é muito lido: o R2 não cobra saída e já é CDN; o disco mantém o self-host sem conta externa | [Armazenamento de arquivos](#armazenamento-de-arquivos) |
| VTT em canvas 2D direto, sem Konva nem PixiJS | Empata com o PixiJS em quadros, reduz o tempo para exibir o mapa real de 4096² de 4,2 s para 2,0 s (~2,1×) e o sintético de 8192² em cerca de 3×, sem dependência; o Konva custa 2× no desenho | [spike do VTT](history/2026-11-12-vtt-spike.md) |
| Fog como multipolígono calculado no servidor, em coluna da `Scene` | Fiel ao contorno (bit por casa erra 4–5 %), e o servidor calcula o estado (máscara bitmap exigiria pintar no servidor); o estado não cresce com o número de operações | [spike do VTT](history/2026-11-12-vtt-spike.md) |
| Monstro na área oculta fora do payload do jogador | Com o fog em polígonos no servidor, saber se um ponto está revelado é barato; sem isso o token continuaria no devtools | [spec da fase 4](history/2026-11-12-vtt-battlefield-phase4.md) |
| Token: trava no `grab`, 30 Hz efêmero, interpolação, grava ao soltar | Liso para quem assiste com atraso de ~65 ms na LAN; último-a-escrever-vence faz o token pular entre dois jogadores | [spike do VTT](history/2026-11-12-vtt-spike.md) |
| Onboarding no servidor, com progresso derivado dos dados | O tour não volta em outro aparelho, e os primeiros passos não podem ficar marcados sem a coisa feita (nem desmarcados depois de feita) | [Onboarding](#onboarding) |
| Onboarding pela ação, sem tour de telas nem vídeos | Ensina no lugar onde se usa e com a ação de verdade; não envelhece a cada mudança de tela, como uma gravação envelheceria | [Onboarding](#onboarding) |
| Inventário do grupo em `group_items` (baú = `character_id` nulo) e `campaigns.coins`, com transferências atômicas por dono da ficha | Uma tabela só serve baú e fichas, o `equipment` em texto livre fica intacto, excluir o personagem devolve os itens ao baú e a #189 reusa itens e moedas; moedas por delta evitam sobrescrita entre membros | [Inventário do grupo](#inventário-do-grupo) |
| Mapas normalizados no servidor com `sharp` (mozjpeg, 4096 px) | Mapas da mesa caem para ~40 % sem perda visível; o servidor abre o arquivo em vez de confiar no tipo informado | [spike do VTT](history/2026-11-12-vtt-spike.md) |
| Feed guarda o histórico completo, com paginação por cursor (50 por página, até 100) | Sem medição de uso real que justifique um N ou descarte; o feed é registro do jogo e base do resumo de sessão (#187). A página funda varre desde o evento mais novo (o `OR` do cursor não faz seek), então a decisão é revista quando o medidor mostrar custo real | [Retenção do feed](#retenção-do-feed) |

Decisão nova que mude um desses pontos, ou um dos princípios acima, deve ser
registrada: atualize este documento no mesmo PR e explique o porquê na
descrição do PR.

## Onde mexer

| Quero... | Arquivos |
| --- | --- |
| Mudar uma regra 5e | `shared/src/sheet.ts` ou `modifiers.ts` + teste em `shared/` |
| Adicionar campo à ficha | `shared/src/api.ts` → `db/src/schema.ts` + `npm run db:generate` → `server/src/characters/` → `client/` (story antes da tela) |
| Criar uma rota | módulo em `server/src/<domínio>/routes.ts`, montado em `app.ts`, com teste de RBAC |
| Emitir um novo tipo de evento | tipo em `shared/src/api.ts`, gravação em `server/src/events/`, renderização em `FeedEventCard` |
| Criar um componente | story em `client/src/stories/`, componente em `client/src/components/`, `npm run test:design` |
| Ajustar cor, tipografia ou espaçamento | tokens em `client/src/styles/index.css` e [`design-system.md`](design-system.md) |
| Mudar a prévia do convite (texto, metas, cartão) | `shared/src/invite-link.ts`, `server/src/invites/` e as fontes em `server/assets/fonts` |
| Mudar onde os uploads ficam | `server/src/assets/store.ts` (um `AssetStore` novo), `server/src/env.ts` e a escolha em `server/src/index.ts` |

## Testes

| Camada | Ferramenta | Onde |
| --- | --- | --- |
| Regras puras | `node:test` | `shared/src/*.test.ts` |
| API, RBAC e WebSocket | `node:test` com app e SQLite em memória; o WebSocket sobe um servidor real em porta efêmera | `server/src/**/*.test.ts` |
| Design system | Storybook + Playwright + axe | `npm run test:design` |
| Fluxo real | Playwright contra o app rodando | `npm run verify:app`, `verify:group` |
| Qualidade React | React Doctor, saúde 100 obrigatória no CI | `npm run doctor` |
