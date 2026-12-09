# Arquivar campanha (#197)

Spec aprovada em 2026-12-09. Entregue em três PRs empilhados (#201, #202 e o
das telas).

## Problema

Uma campanha criada por engano não tem saída. O mestre não pode sair da
própria campanha (`DELETE /members/me` responde 409) e não há nem exclusão
nem arquivamento. A semântica já está decidida no roadmap: arquivamento
reversível (`campaigns.archived_at`), não exclusão em cascata.

## Decisões (aprovadas em 2026-12-09)

1. **Coluna `campaigns.archived_at`** (timestamp, nula). Só o mestre arquiva
   e desarquiva: `POST /api/campaigns/:id/archive` e `/unarchive`. São
   idempotentes e geram um evento no feed ("Mesa arquivada" e "Mesa
   reaberta").
2. **Somente leitura no servidor, num ponto só.** `requireCampaignRole`
   passa a ler `archived_at` junto com o papel. Com a campanha arquivada,
   todo método que não seja GET ou HEAD responde **409** com
   `{ error: 'Esta mesa está arquivada.' }`, para mestre e jogador. As
   exceções são três: desarquivar, o jogador sair da mesa e o mestre
   remover um membro. Leitura (fichas, feed, mundo, chat, cenas) continua
   valendo para os membros.
3. **Socket.** O `area.preview` de uma campanha arquivada é ignorado. Ao
   arquivar e ao desarquivar, o hub manda um `campaign.changed` sem conteúdo
   e o cliente recarrega a campanha. Ninguém é derrubado da sala.
4. **Convite.** O `/join` com o código de uma campanha arquivada responde
   409 ("Esta mesa está arquivada."), não 404: quem tem o código já sabe que
   a mesa existe. O código não muda.
5. **Combate em andamento.** O mestre pode arquivar mesmo assim: o combate
   fica congelado no turno em que estava e volta como estava ao desarquivar.
6. **Lista.** `GET /api/campaigns` passa a devolver `archivedAt`. A tela
   Campanhas mostra as ativas e, abaixo, uma seção recolhida "Arquivadas
   (N)", para todos os membros. Em "Meus personagens", o personagem de uma
   mesa arquivada aparece com o selo "Arquivada" e sem a ação de jogar.
7. **Na campanha.** Uma faixa fixa no topo diz "Mesa arquivada: só leitura.",
   e o mestre tem ali o botão "Reabrir mesa". Os botões de escrita somem ou
   ficam desabilitados com o motivo. Arquivar fica nas configurações da
   campanha, no diálogo do mestre, com confirmação de um passo que explica
   que a ação é reversível.

## Fora de escopo

Exclusão definitiva, transferir a mesa para outro mestre, arquivar por
jogador (esconder da própria lista) e prazo de retenção de mesas
arquivadas.

## Entrega em três PRs empilhados

1. **Servidor.** Migração, middleware com o bloqueio de escrita, rotas
   `archive` e `unarchive`, `/join`, `archivedAt` na lista, socket e eventos
   do feed. Testes de integração de RBAC: o jogador não consegue arquivar
   (403), quem não é membro recebe 404, e numa mesa arquivada nada se
   escreve (amostra de rotas de ficha, rolagem, combate, mundo, chat e
   cena), mas sair e reabrir funcionam.
2. **Componentes (Storybook).** `ArchivedBanner`, `ArchiveCampaignDialog`, a
   seção "Arquivadas" da lista e o selo no cartão de personagem, passando
   por `test:design`.
3. **Telas e documentação.** Ligar as telas à API, o estado somente leitura
   na Mesa, no Mundo e nas fichas, o seed com uma campanha arquivada, a
   decisão registrada em `docs/architecture.md`, o roadmap e a spec em
   `docs/history/`.

## Diferenças na entrega

- Arquivar também passa pelo `allowArchivedWrites`: sem isso, arquivar de
  novo uma mesa arquivada respondia 409 em vez de repetir a resposta.
- Quem já é membro e usa o código de uma mesa arquivada continua sendo levado
  a ela; só quem entraria agora recebe 409.
- Além do `area.preview`, o socket ignora `token.move` numa mesa arquivada.
- Achados do review do #201: arquivar espera as escritas que já passaram pelo
  middleware (até 5 s, depois desiste com 409) e recusa escritas novas
  enquanto isso; e solta os arrastes da campanha sem gravar a posição.
- Na tela, os controles escondidos são os que mais aparecem: a ficha (abre
  em modo leitura), a aba Ações e os dados da Mesa, criar, editar e excluir no
  Mundo, o convite (em Jogadores e na Visão geral) e os bloqueados. Chat, mapa e combate não escondem
  os controles: o servidor recusa e a mensagem do 409 aparece onde o erro já
  aparecia, com a faixa no topo explicando o motivo.
