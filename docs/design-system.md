# Sistema de design do quest-fast

O cliente compartilha tokens e componentes com o Storybook. A tela “Campanha” é uma composição com dados locais para revisão; autenticação, permissões e persistência pertencem ao MVP.

## Executar e verificar

Na raiz do repositório:

```sh
npm ci
npm run storybook
```

O laboratório fica em `http://localhost:6006`. A barra de ferramentas permite comparar os temas ou escolher escuro, claro e preferência do sistema.

```sh
npm run lint
npm run test:tokens
npm run build
npm run test:design
```

`test:design` constrói o Storybook, serve o resultado localmente numa porta livre (assim duas execuções simultâneas não se cruzam) e executa Playwright com axe-core. O Chrome instalado no Windows é usado quando disponível; em outros ambientes, instale Chromium com `npx playwright install chromium`. É possível selecionar um canal instalado com `PLAYWRIGHT_CHANNEL`.

Uma story é reprovada quando o `play` lança ou a renderização falha: o script escuta no canal do Storybook os eventos `playFunctionThrewException`, `storyErrored` e `storyThrewException`. As stories de `VerifierControls.stories.tsx` falham de propósito e ficam fora da barra lateral; são o controle negativo, e a execução reprova se alguma delas passar.

Se uma story não chega a uma fase final de renderização em 30 s, o script registra em `test-results/design-system/<id>-timeout-<tentativa>.json` e `.png` a fase de cada render, as falhas do canal, os erros de página e de console e uma captura, e põe um resumo disso na mensagem. Esse tempo esgotado, e só ele, ganha uma segunda tentativa: a story é recarregada uma vez e, se passar, conta como aprovada com `PASS <id> (passou na segunda tentativa: …)`, e o fim da execução lista as instáveis. Falha do `play`, de renderização, de acessibilidade, de overflow ou erro de página reprova na primeira vez, e os controles negativos nunca são repetidos. Para testar o diagnóstico sem esperar 30 s, `DESIGN_SETTLE_TIMEOUT_MS` reduz o limite.

Para auditar um Storybook já aberto, defina `STORYBOOK_URL` e execute `node scripts/verify-design-system.mjs`. Um argumento opcional filtra o ID da story. O argumento `--specs` executa apenas os cenários adicionais de teclado, clipboard, temas e movimento. Resultados e capturas ficam em `test-results/design-system/`, fora do versionamento.

## Composição

- `Button`, `Field` e `Input`: ações e campos com rótulos, descrições e estados de erro.
- `Surface`: base, elevada, sobreposta e secreta. A variante secreta inclui borda tracejada, EyeSlash e rótulo; o consumidor continua responsável pela autorização dos dados.
- `Avatar`, `Badge`, `Skeleton` e `EmptyState`: identidade, papel, espera e orientação para preencher uma tela vazia.
- `Dialog`: título e descrição obrigatórios, foco modal e retorno ao gatilho; composição shadcn/ui sobre Radix (`components/ui/dialog.tsx`).
- `Toaster`, `ToastCard` e `useNotify()` (Sonner): notificações de sucesso, erro e informação, com fechamento manual e pausa do tempo ao passar o mouse. Sucesso e erro tingem o toast inteiro (tokens `success-surface` e `danger-surface`, borda no tom do estado), não só o ícone, para o resultado ser lido de relance.
- `CopyField`: usa o clipboard do navegador, confirma a cópia e orienta a seleção manual quando ela falha.
- `AppShell`: menu lateral recolhível com seletor de campanha, navegação entre as telas da campanha (`CampaignNav`) e conta; no celular, barra superior e barra de telas embaixo (veja "Menu lateral recolhível" e "Telas da campanha"). Os callbacks e destinos de navegação são fornecidos pelo consumidor.
- `DiceResult`: apresenta total, decomposição, dados descartados e naturais recebidos. Não rola dados nem calcula regras 5e.

## Tokens e temas

`client/src/styles/index.css` é a entrada única do aplicativo e do laboratório. Cores são semânticas; o lint rejeita hexadecimais, funções de cor, cores nomeadas em propriedades e classes de paleta. A paleta padrão do Tailwind é desativada. Componentes e telas não têm CSS próprio: compõem os primitivos de `components/ui/` com utilitários Tailwind (veja "Migração para shadcn/ui").

O tema manual usa `data-theme="dark"` ou `data-theme="light"` no elemento `html`. Sem escolha manual, vale `prefers-color-scheme`. Atributos `data-theme` em seções não invertem cores. `data-preview-theme` é exclusivo de `.storybook`, com uso proibido pelo lint no código de produto.

Portais herdam o tema do destino. O app pode usar o destino padrão no `body`; o laboratório usa `PortalScope` para manter os diálogos no painel correto. Não passe cores ou tema diretamente ao diálogo.

Space Grotesk, Geist e Geist Mono são servidas de `public/fonts`, com `font-display: swap`; licenças e origens acompanham os arquivos. A licença de shadcn também está preservada em `public/licenses`.

## Garantias verificadas pelo script

O script carrega todas as stories, aguarda sua execução e verifica acessibilidade, IDs duplicados e overflow em 320, 390, 768 e 1280px. Além da rolagem da página, nenhum conteúdo pode sair de uma caixa com borda (card, painel, linha): um filho vazando do próprio card não aparece na largura da página. Os cenários adicionais cobrem:

- Foco preso no diálogo, Escape, retorno ao gatilho e foco visível.
- Contraste do diálogo aberto e herança de tema no portal.
- Cópia real do convite para o clipboard.
- Navegação mobile, troca de campanha e alvos de toque de pelo menos 44px.
- Tema manual, preferência do sistema e resistência à inversão local.
- Movimento reduzido para carregamento e resultados de dados, incluindo a troca de preferência em tempo de execução.

As stories interativas cobrem também falha de cópia, fechamento de notificações e cancelamento/confirmação de remoção de membro. Revisão visual de hierarquia e densidade complementa a automação.

## Referências de implementação

Foram consultados os tipos instalados e as fontes oficiais: [instalação manual do shadcn/ui](https://ui.shadcn.com/docs/installation/manual), [Dialog do Radix](https://www.radix-ui.com/primitives/docs/components/dialog), [acessibilidade no Motion](https://motion.dev/docs/react-accessibility) e [API do Playwright](https://playwright.dev/docs/api/class-page).


## Acabamento de RPG no catálogo (9 de setembro de 2026)

Direção: peças de mesa foscas e precisas. Preservamos as fontes, os neutros frios e o azul de ação. Botões têm luz superior e uma base curta; campos são levemente rebaixados. A moldura interna une ficha, token e resultado. Não há texturas sobre texto, fontes medievais nem movimento decorativo contínuo.

- Avatar mantém o padrão de usuário e acrescenta variant=character, com moldura de token. Tamanhos sm (40 px), md (56 px) e lg (80 px). Carregamento e fallback preservam as dimensões.
- AbilityCard recebe rótulo, abreviação, valor, modificador e bônus de resistência. Apresenta consulta ou ações por callbacks; não calcula regras nem envia pedidos. Usa-se o mesmo componente na ficha do produto e nas stories.
- Surface acrescenta a variante sheet, com moldura dupla discreta. A variante secreta mantém texto, ícone e borda tracejada; aparência não substitui autorização.
- DiceResult distingue lados, valor individual, descarte, total e conta completa. O rótulo de 1/20 natural não afirma automaticamente sucesso ou falha. Movimento reduzido é preservado.
- Insígnias de papel usam raio de controle (6 px); avatares/tokens continuam circulares. Painéis, diálogos e atributos usam 10 px. O pequeno losango de carregamento é um símbolo, não um novo formato de controle.
- EmptyState aceita ícone contextual da família Phosphor; o padrão continua sendo Notebook.

A composição **Composições / Peças da mesa** permite comparar os componentes juntos. As rolagens são exemplos locais com dado fixo em 14, explicitamente identificado. Inclui nome longo e interação que verifica ataque e modificador negativo. O retrato foi gerado para a demonstração; a origem está em client/public/portraits/README.md. Não é aplicado aos personagens reais.

Os tokens edge-light, edge-shadow, action-light e action-shadow controlam o acabamento. Estados de hover escurecem ações primárias e alteram a superfície das secundárias; foco por teclado permanece independente do hover. Os campos e seletores especiais da ficha receberam tratamento compatível.

Referências: [Avatar do Radix](https://www.radix-ui.com/primitives/docs/components/avatar) e [stories do Storybook](https://storybook.js.org/docs/writing-stories).

Validação: lint e build do aplicativo aprovados; suíte completa do Storybook com 67/67 verificações aprovadas (66 stories e cenários adicionais). Verificação automatizada nos temas claro/escuro e larguras 320, 390, 768 e 1280 px; cenários de foco modal, teclado, clipboard e movimento reduzido preservados. Capturas de ficha composta, resultado, diálogo e campos revisadas visualmente em `test-results/rpg-components/`. Resultados completos preservados em `test-results/design-system/rpg-full-results.json`. Após o ajuste final de alinhamento e largura das stories, os exemplos de atributos, composição e dados foram conferidos novamente no servidor do Storybook: 13/13 verificações aprovadas.

O build mantém o aviso de chunk JavaScript acima de 500 kB. Esta alteração não certifica Core Web Vitals nem modifica o carregamento das rotas.

## Confiabilidade e fluxo de jogo (9 de setembro de 2026)

Execução do backlog de `ui-ux-etapas-0-1.md`, itens 1 a 3 da ordem sugerida. As extensões de produto (item 4) continuam fora: perícias roláveis, vantagem/desvantagem em rolagem vinculada, histórico paginado, capa de campanha e HP/CA no resumo dependem de mudança de contrato ou de decisão de produto.

- **A interface só oferece o que a API aceita.** `PATCH /characters/:id` é do dono, então a ficha mostra "Editar" apenas para ele e identifica-se como consulta para os demais. Excluir continua com dono ou mestre, como no `DELETE`.
- **Ações destrutivas e saídas são de dois passos.** Excluir personagem confirma nomeando a ficha e dizendo a consequência; a confirmação fica dentro da própria ficha, sem empilhar outra camada. Fechar um editor alterado — por Cancelar, Escape ou clique fora — oferece continuar editando ou descartar.
- **Consulta e edição ocupam uma camada só.** `CharactersSection` alterna entre `CharacterSheetDialog` e `CharacterFormDialog`; fechar o editor volta para a consulta. Nunca há dois `role="dialog"` no DOM.
- **A resposta chega onde a ação aconteceu.** O resultado da rolagem fica preso ao rodapé da ficha (`.sheet-roll`, sticky, `aria-live`), venha de um atributo ou de um ataque. As ações de ataque recebem o mesmo estado de envio dos atributos. O rodapé do editor (`.sheet-form__footer`) usa a mesma técnica para manter Salvar alcançável.
- **A ordem serve o jogo antes da administração.** O layout da campanha usa `grid-template-areas`: no celular vem personagens, mesa (dados e histórico) e por fim a administração; no desktop a administração volta para a coluna da esquerda. A ordem do DOM acompanha a ordem visual, então o foco por teclado segue junto.
- **Membros e convite ficam recolhíveis** em um `<details>` que abre sozinho enquanto a mesa está vazia, porque até alguém entrar o convite é o assunto.
- **Acabamento.** Ataques ganharam colunas nomeadas (Acerto, Dano); HP e CA viraram blocos legíveis; a lista de personagens marca "Seu personagem"; a lista de campanhas virou cartão inteiro clicável com descrição curta; o cabeçalho tem retorno nomeado às campanhas; erros recuperáveis oferecem "Tentar novamente"; a descrição do editor se chama "Descrição pública"; grupos de perícia sem itens (Constituição) não aparecem mais.

`CharacterSheetView` separa a apresentação da ficha das consultas e mutações, então cada estado — consulta, confirmação de exclusão, rolando, resultado, erro — é alcançável de uma story em vez de reproduzido à mão no laboratório.

Validação: lint, typecheck, 80 testes de unidade e build aprovados. Storybook com **75/75** verificações (8 stories novas de ficha, nos dois temas e em 320/390/768/1280 px). Contra o aplicativo em execução: `verify:app` 9/9 e `verify:group` **15/15**, incluindo seis critérios de aceite novos — permissão alinhada, confirmação de exclusão, camada única de diálogo, descarte confirmado, ausência de corte nas quatro larguras com a ficha aberta, e dados antes da administração em 390 px.

O aviso de chunk acima de 500 kB permanece. Nada aqui certifica OAuth real, Core Web Vitals ou todos os fluxos de erro.

## Qualidade de vida da sessão (12 de setembro de 2026)

Registro: [`history/2026-09-10-session-qol-foundations.md`](history/2026-09-10-session-qol-foundations.md). Componentes novos, todos com story em `client/src/stories/`:

- **`QuickDice`** preenche a expressão do rolador (não rola): pills d4 a d100 e "Repetir" mostrando a última expressão. A restrição de vantagem/desvantagem a um d20 continua no `DiceRoller`.
- **`RollModeControl`** é o segmentado Normal/Vantagem/Desvantagem, compartilhado pelo rolador e pela ficha.
- **`SkillChip`** mostra perícia e bônus; vira botão de rolar só para o dono. Treino aparece na borda e na cor do bônus, e por extenso para leitores de tela. Na ficha, as perícias treinadas vêm primeiro e as demais ficam em um `<details>` "Demais perícias", roláveis só com o modificador.
- **`CharacterRow`** traz HP e CA públicos no resumo; **`CharacterStats`** e **`AttackCard`** saíram do laboratório para a ficha real.
- **`FeedEventCard`** despacha por `event.type`; tipos desconhecidos mostram autor, horário e o tipo, sem quebrar o feed. No histórico, o `DiceResult compact` omite "Rolagem normal" e o bloco de um dado só, que a decomposição já diz.
- **`FeedFollow`** limita a altura do feed no desktop (container query) e mantém a lista na página no celular. "No fim" é medido por um marcador observado com `IntersectionObserver`, então vale nos dois casos; a pill "N novos resultados" é sticky. Eventos novos se distinguem de páginas antigas pelo id do mais recente: "Ver mais" nunca conta como novidade e preserva a posição de leitura. O fim do histórico é indicado por "Início do histórico".
- **`SectionNav`** + `useActiveSection` marcam a seção visível com `aria-current="location"` (são seções de uma página, não páginas). O hook observa os cabeçalhos que aparecem depois das consultas, mantém o destaque entre dois cabeçalhos e responde a clique em âncora na hora.
- **`CharacterForm`** é o editor extraído do diálogo; valida por campo com `validateCharacterInput` (em `shared/`) e, num envio recusado, leva o foco ao primeiro campo inválido.

Validação: lint, typecheck e build aprovados; 36 testes de unidade (shared) e 113 de integração (server), incluindo perícia só do dono, paginação terminando exatamente no limite da página e cursor de outra campanha. Storybook com **114/114** verificações. `verify:app` e `verify:group` não foram executados nesta rodada (exigem o app rodando com seed).

## Ficha oficial de D&D 2024 (13 de setembro de 2026)

Registro: [`history/2026-09-13-official-character-sheet.md`](history/2026-09-13-official-character-sheet.md). A ficha segue a organização da ficha oficial (exemplo real em `rpg_docs/Ficha_Hazin_Dan(Daniel).pdf`, reproduzido na fixture `stories/fixtures/characters.ts`).

- **Consulta em três abas** (`SheetTabs`, padrão WAI-ARIA: setas, Home e End; só a aba ativa entra no Tab): Personagem, Magias, Inventário e história. Identidade e combate ficam fora das abas, sempre visíveis.
- **Abas quebram linha, não rolam de lado.** Uma aba cortada pela rolagem fica meio escondida para quem lê e deixa o contraste impossível de medir (o axe marcava "inconclusivo").
- **`SheetIdentity`** mostra antecedente, classe, espécie, subclasse, nível e XP com o valor acima do rótulo, como no cabeçalho oficial. "Raça" passou a "Espécie".
- **Estado de sessão na consulta, só para o dono:** `HitPointsTracker` (dano consome PV temporários primeiro; cura para no máximo; regras em `shared/`), `HitDiceTracker`, `DeathSaves` (losangos de sucesso e falha), `HeroicInspiration` e `CoinPurse` (rascunho salvo de uma vez). Tudo salva pela rota `PATCH .../state`; os demais membros veem só leitura.
- **`DerivedStats`**: bônus de proficiência, iniciativa (rolável), deslocamento em metros, tamanho e percepção passiva, todos derivados em `shared/`.
- **`AbilityBlock`** substitui o `AbilityCard` na ficha: valor, modificador (rolável), salvaguarda e as perícias do atributo, cada uma com `ProficiencyMarker` (círculo vazio, círculo cheio ou losango de especialista, com o texto para leitores de tela). A grade usa no máximo três colunas e nunca menos de 240 px, para os seis atributos não deixarem um sozinho na linha.
- **`ProficiencyToggle`** no editor escolhe nenhuma, proficiente ou especialista, mostrando o bônus resultante enquanto se digita.
- **`EquipmentTraining`, `TraitList`, `AttunedItems`** e o `AttackCard` com tipo de dano e notas cobrem as seções de texto; espaços de sintonização livres continuam visíveis.
- **Magias:** `SpellcastingHeader` (atributo, modificador, CD e ataque mágico rolável), `SpellSlots` (pip cheio é espaço livre, vazio é gasto) e `SpellList` agrupada por círculo, com C, R e M como abreviações nomeadas.
- **Editor em cinco abas** na ordem da ficha. A barra de abas fica presa ao topo do diálogo; num envio recusado, a primeira aba com erro abre, é marcada "(contém erro)" e o foco vai ao primeiro campo inválido. O grid do editor e da ficha tem coluna `minmax(0, 1fr)`, para a barra de abas nunca alargar o diálogo.

Validação: typecheck, lint e build aprovados; 53 testes de unidade (shared) e 126 de integração (server), incluindo ficha oficial, estado só do dono (RBAC), limites do estado, migração que preserva fichas antigas, iniciativa, ataque mágico e especialização. Storybook com **154** verificações: na rodada completa, 146 passaram e as oito falhas foram corrigidas (sete stories do editor com contraste inconclusivo por abas cortadas, resolvidas com a quebra de linha das abas) ou eram timeouts de carga; todas foram reauditadas e passam. `verify:app` e `verify:group` não foram executados (exigem o app rodando com seed); o `verify-group` já usa o rótulo "Espécie".

## Bestiário (22 de outubro de 2026)

Registro: [`history/2026-10-22-combat-and-bestiary.md`](history/2026-10-22-combat-and-bestiary.md). Sem token novo; tudo dentro do acabamento da ficha.

- **`StatblockCard`** segue a ordem do bloco de estatísticas de 2024: nome, tamanho/tipo e ND; a **faixa de defesa** (CA, PV com fórmula, iniciativa com o valor passivo entre parênteses, deslocamento) em números mono grandes separados por réguas, que é a peça de destaque; os seis atributos com modificador; traços, ações (ataques em `AttackCard`) e reações. Seção vazia não aparece. Em contêiner estreito (container query, 360 px) os atributos passam a 3 colunas e os números da faixa diminuem.
- **`StatblockForm`** é presentacional: valida com `validateStatblockInput`, leva o foco ao primeiro campo inválido e entrega um `StatblockInput` a `onSubmit`; salvar fica com a tela. Mesmo guarda de descarte da ficha.
- **Importar NPC da ficha oficial:** ao criar uma criatura, o `StatblockForm` oferece o mesmo `SheetImport` da criação de personagem, com título e texto próprios ("O NPC está numa ficha?"). Enquanto o PDF é lido, os campos e o salvar ficam bloqueados (`FormFooter` com `busyMessage`). Depois, o que o bestiário recusaria já aparece marcado, e a lista "Pontos para revisar" junta os avisos da ficha e o ND, que a ficha não tem. Na edição de uma criatura salva, a importação não aparece.
- **`BestiaryList`**: busca que ignora acento e maiúsculas, linha inteira clicável (alvo ≥ 44 px) com ND, CA e PV alinhados à direita, estado vazio que convida a cadastrar a primeira criatura.
- **Compartilhados com a ficha:** `AttackListEditor` (com `lib/form-attacks.ts`), `FormFooter` (Cancelar/Salvar e o descarte em dois passos), `SelectField` e `AbilityInput`. A ficha não mudou de comportamento.
- Texto para leitor de tela em números ("passiva", "modificador") usa `sr-only`, não `aria-label` em `<span>`, que o axe marca como inconclusivo.

Validação: `test:design` 172/172 (17 stories novas); React Doctor 100/100. Com a importação de NPC: 185/185 (4 stories novas). Nesta máquina, sem Chrome nem o Chromium do Playwright, a auditoria rodou com `PLAYWRIGHT_CHANNEL=msedge`.

## Encontro e turnos (23 de outubro de 2026)

Registro: [`history/2026-10-22-combat-and-bestiary.md`](history/2026-10-22-combat-and-bestiary.md), entrega 2. Sem token novo.

- **`InitiativeList`** mostra a fila como o servidor a projetou, já ordenada: o círculo da iniciativa (com "•" quando o jogador sabe que há valor mas não pode vê-lo), nome, marcas ("Vez atual", "Seu personagem", "Escondido", "Derrotado", "Aguardando iniciativa"), CA e PV de quem o leitor pode ver e a faixa de saúde ("Ileso", "Ferido", "Muito ferido", "Derrotado") de quem não pode. O ativo tem borda e filete no tom de ação; escondido usa a superfície secreta com borda tracejada; derrotado fica riscado. Enquanto falta iniciativa, Rolar e Definir ficam à vista; depois, correções raras (rolar de novo, redefinir, esconder/revelar, remover em dois passos) ficam dobradas em "Ajustar", para a fila ser lida de relance.
- **Empates** se reordenam com "Antes" e "Depois", um passo por vez, só entre quem tem a mesma iniciativa e a mesma Destreza. É a alternativa por teclado ao arrasto da spec; o arrasto fica para quando houver necessidade real.
- **`TurnBar`**: rodada e de quem é a vez numa região `role="status"`, anunciada a cada troca. Mestre: Iniciar combate, Rolar iniciativa das criaturas, Começar rodada 1 (desabilitado com o motivo), Voltar e Próximo turno, Encerrar combate em dois passos. Jogador: "É a sua vez" e "Encerrar meu turno" só no próprio turno; vez de combatente escondido aparece como "Vez de outro combatente". O botão de turno fica ocupado até o servidor confirmar. A rodada fica num rótulo comum (sem mono nem caixa alta), acima de quem joga; as ações ficam na borda direita numa linha, com Encerrar combate primeiro e Próximo turno por último, e o motivo de um botão desabilitado vai numa linha embaixo delas, sem alargar a fileira.
- **`EncounterSetup`**: origem em segmentado (Personagem, Bestiário, Manual); quantidade e PV médio ou rolado para criatura do bestiário (rolado desabilitado sem fórmula); "Entra escondido dos jogadores". Valida por campo e leva o foco ao primeiro inválido. O mesmo formulário serve para reforço.
- **`EncounterList`**: encontros do mais novo ao mais antigo, linha inteira clicável, o ativo destacado; o mestre cria pelo nome.


## Menu lateral recolhível (6 de novembro de 2026)

O shell da campanha trocou o cabeçalho com select nativo e a coluna de links por um menu lateral com ícones, que recolhe para um trilho de 64 px. Sem token novo; dependências novas: `@radix-ui/react-dropdown-menu` e `@radix-ui/react-tooltip`.

- **`AppShell`** é controlado: recebe `collapsed` e `onCollapsedChange`, e a tela guarda a escolha no navegador (`useStoredFlag`, que tolera armazenamento bloqueado). Recolhe pelo botão do rodapé do menu ou por Ctrl+B (Cmd+B no Mac). O botão expõe `aria-expanded`, `aria-controls` e `aria-keyshortcuts`. Abaixo de 760 px de contêiner não há menu lateral: uma barra fina no topo traz campanha e conta, e as seções vão para a barra inferior, ao alcance do polegar.
- **`CampaignSwitcher`** substitui o select: marca com as iniciais da campanha (preenchida no tom de ação quando é a atual), nome e papel. Abre um menu Radix com as campanhas como opções exclusivas e "Ver todas as campanhas". O nome acessível do gatilho começa com "Campanha:".
- **`AccountMenu`** reúne avatar, nome e Sair num menu. A lista de campanhas (`AccountBar`) usa o mesmo menu na versão compacta.
- **`SectionNav`** aceita `icon`, `group`, `badge` e `shortLabel` em cada item. Itens seguidos do mesmo grupo ficam sob um título ("Mesa", "Administração"), que vira um filete quando o menu recolhe. Recolhido, o rótulo sai da tela mas continua no nome acessível, e uma dica (`Tooltip`) mostra o nome ao passar o mouse ou focar. A variante `bar` é a barra inferior do celular e usa `shortLabel`.
- **Combate em andamento**: com um encontro ativo, o item Combate ganha o selo "Rodada N" no tom de sucesso; recolhido ou na barra inferior, vira um ponto. O ponto não pisca: o acabamento proíbe movimento decorativo contínuo.
- A transição de largura do menu e a abertura dos menus ficam dentro de `prefers-reduced-motion: no-preference`.
- **Seção ativa (`useActiveSection`)**: clicar num item fixa a seção clicada até o leitor rolar com a roda, o toque, o teclado ou a barra de rolagem. A rolagem do próprio link não dispara nenhum desses gestos, então nem os títulos por onde ela passa nem um vizinho que sobra na faixa de leitura (uma seção perto do fim não sobe até o topo) tomam o destaque. Na rolagem manual, o hook lê a posição dos títulos a cada quadro. Vence o título mais alto na faixa entre 10% e 45% da tela; títulos a menos de 32 px um do outro, lado a lado nas duas colunas, contam como empatados, e fica o que vem antes na navegação. Os títulos param abaixo da barra fixa do celular (`scroll-margin-top`), e o salto é suave quando o sistema permite movimento.
- **Limites dos menus**: O menu (`DropdownMenuContent`) não passa da altura que o Radix informa como disponível (`--radix-dropdown-menu-content-available-height`) e rola por dentro; nomes de campanha sem espaços (a API aceita 80 caracteres) quebram em qualquer ponto em vez de vazar do menu. Coberto pela story "Lista longa" do `CampaignSwitcher`.
- **Foco estável**: o `Tooltip` aceita `disabled`, e o menu lateral mantém a dica montada nos dois estados, só desligada quando o menu está expandido. Trocar o invólucro remontaria o botão de recolher e o foco iria para o `body`. Como, comparando os temas, cada moldura é mais estreita que o ponto de quebra do menu lateral, o cenário `--specs` audita o shell de desktop num tema por vez, recolhido e expandido, e confere o foco ao alternar com Enter.

## Login (7 de novembro de 2026)

O login era um card simples no meio de uma tela vazia, sem nada que lembrasse a mesa. Agora é o `LoginPanel`, com story em `Componentes/LoginPanel`. Nenhum token novo.

- **Ficha de entrada.** O painel usa a variante `sheet` do `Surface`, com a mesma moldura dupla da ficha, dos dados e dos tokens. O nome vai em `display` com peso 600, como os títulos de diálogo. Saiu o rótulo em mono com caixa alta: a mono continua reservada para números.
- **Marca.** O `BrandMark` do `LoginPanel` é o losango do sistema (salvaguardas contra morte, carregamento) no tom de ação, com um losango vazado dentro. É a única marca do produto. Não vira ícone genérico nem decoração de outras telas.
- **O que já funciona.** Três linhas com ícone Phosphor: ficha oficial, dados no servidor e combate por turnos. O texto cita só o que existe; o mundo entra quando a etapa for entregue.
- **Falha.** O erro do Discord é um bloco com ícone na superfície `danger-surface`, a mesma dos toasts de erro, e diz o que fazer: tentar de novo se a autorização foi cancelada.
- **Saída.** O botão continua sendo um link, porque quem responde o Discord é o servidor. Ao clicar, mostra "Abrindo o Discord…" com o losango de carregamento e ignora novos cliques. Voltar do Discord pelo navegador restaura a página do cache; o evento `pageshow` desfaz o estado de saída.
- **Celular.** Abaixo de 600 px o painel fica preso embaixo da tela, ao alcance do polegar. Acima disso, centraliza com 448 px de largura.
- **Privacidade.** O texto diz o que o escopo `identify` permite: nome e avatar, sem servidores nem mensagens. Se o escopo mudar, o texto muda junto.

## Migração para shadcn/ui (9 de novembro de 2026)

O Storybook inteiro roda sobre shadcn/ui. Os primitivos ficam em `client/src/components/ui/` e têm um catálogo próprio na seção **Primitivos**. Os componentes de `client/src/components/` mantiveram as APIs, mas por dentro passaram a compor esses primitivos e a usar utilitários Tailwind, em vez de classes `qf-*` em CSS. Por isso, as telas do produto pegaram o visual novo sem mudar de código. A identidade visual continua a mesma: cores, fontes, raios e escala de movimento não mudaram.

- **Primitivos:** `button`, `badge`, `card`, `input`, `textarea`, `native-select`, `label`, `separator`, `skeleton`, `avatar`, `tabs`, `dropdown-menu`, `tooltip` e `dialog`, no formato do registro (CVA, `data-slot`, `asChild` via Radix Slot). Os componentes com portal usam o `PortalContext`.
- **Toasts com Sonner:** um `<Toaster />` na raiz (`router.tsx`) e `useNotify()` (`hooks/use-notify.tsx`) para disparar. O toast é *headless* (`toast.custom`) e usa o nosso `ToastCard`: o Sonner cuida da posição, do empilhamento, dos timers e do gesto de arrastar, e o visual é nosso. No laboratório, cada quadro de tema tem o próprio Toaster (`ToasterContext` com o `toasterId`), assim o toast herda o tema do quadro em que foi disparado.
- **Tokens:** nenhuma cor nova. Um bloco `@theme inline` em `index.css` dá aos tokens os nomes do shadcn (`background`, `primary`, `muted`, `popover`, `border`, `input`, `ring`…). É `inline` para o utilitário ler o token de origem no próprio elemento; um alias em `:root` congelaria o tema da raiz dentro de `data-preview-theme`. **Não existe o `accent` do shadcn:** aqui `accent` é o azul de ação, e o hover dos primitivos usa `muted`. Ao copiar um componente do registro, troque `bg-accent`/`text-accent-foreground` por `bg-muted`/`text-foreground`.
- **Relevo:** `styles/ui.css` define `edge-raised`, `edge-action`, `edge-inset`, `elevation-popover` e `elevation-dialog`. O mesmo arquivo garante movimento reduzido nos elementos animados: a ordem das variantes faria `data-[state]:animate-in` ganhar de uma classe `motion-reduce`.
- **Classes compartilhadas:** padrões que se repetem viraram constantes de classes, não CSS: `ui/segmented.ts` (rádios, abas e checkboxes num trilho só), `sheet-styles.ts` (contadores, blocos de valores e linhas clicáveis), `form-styles.ts` (editores em diálogo) e `shell-styles.ts` (gatilhos do menu lateral). Ajustes de layout dependentes de contexto usam `data-slot` (`[data-slot="field"]`, `[data-slot="hit-points"]`…), nunca a classe interna de outro componente.
- **Movimento (Emil Kowalski):** botões e linhas clicáveis encolhem ao pressionar (0,97, só com `motion-safe`). Menus e tooltips crescem a partir do gatilho e começam em 96–97% do tamanho. O diálogo fica centrado. A saída é mais curta que a entrada. Um tooltip aberto logo depois de outro aparece sem animação. Os marcadores de salvaguardas e de espaços de magia mudam de estado com transição curta. O aviso de novos resultados no feed entra de baixo.
- **`cn`:** o `tailwind-merge` conhece a escala tipográfica (`text-small`, `text-body`…). Sem isso, ele tratava `text-small` como cor e descartava a cor do texto.
- **Telas:** `screens/` também usa só utilitários; `campaign.css` e `components.css` foram removidos. O layout compartilhado fica em `components/layout-styles.ts` (página, pilha, títulos de seção, linhas de membro, larguras de diálogo). Elementos que os scripts de ponta a ponta procuram têm `data-slot` estável (`member-name`, `campaign-admin`, `feed-list`, `feed-status`, `secret-tag`, `characters-list`, `character-row`, `dice-panel`), nunca uma classe de estilo.
- **Fica em CSS:** só `foundations.css`, que estiliza a página de documentação dos tokens.

## Dados extremos (10 de novembro de 2026)

O laboratório ganhou a seção **Laboratório → Dados extremos**: as telas reais (`Campanhas`, mesa do mestre e mesa do jogador) rodam com o router e o TanStack Query de verdade, e só o `fetch` de `/api/*` é respondido por fixtures (`client/src/stories/fixtures/app.ts`). O seletor fixo no rodapé, também na toolbar como **Dados**, troca entre **Demo**, **Pior caso**, **Vazio**, **Um** e **Muitos**, e fica salvo na URL (`globals=data:worst`). O pior caso usa pessoas e limites reais: nomes do Discord com 32 caracteres sem espaço, emoji, bandeira, árabe e vietnamita, textos no limite do schema, moedas em 999.999, as 15 condições, 60 combatentes e 200 criaturas. As telas reais usam IDs fixos, então cada story mostra um tema só, com uma variante "(claro)" para cada tela.

O que a rodada corrigiu:

- **Números não quebram:** moedas e PV/CA da lista de personagens ficam numa linha (`whitespace-nowrap`). O grid de moedas passou a `auto-fit` com mínimo de 88 px, em vez de 5/3 colunas fixas.
- **Fórmula de PV do statblock:** vai para a própria linha e só quebra depois de um `+`, sem invadir a coluna de iniciativa.
- **Feed com data:** um evento de outro dia mostra "ontem, 18:47" ou "20 out., 18:47" (`formatEventTime`); só os de hoje mostram apenas a hora.
- **Iniciais:** vêm de palavras que começam com letra, contadas por grafema (`lib/initials.ts`), então emoji, bandeira e número não viram meia inicial. Escritas sem maiúsculas (árabe, CJK) usam uma letra só.
- **Perícias:** quebram por palavra, com hifenização, em vez de no meio ("Prestidigitaçã/o").
- **Barra do celular:** "Personagens" vira "Fichas" e os itens perderam o padding lateral, para "Combate" e "Membros" caberem em 320 px.
- **Retrato do personagem:** o recorte privilegia o topo (`object-[50%_20%]`), para o rosto de um retrato de corpo inteiro aparecer.
- **Plurais:** "1 criatura"; os espaços de magia concordam com os livres, "1 livre de 3".
- **Cópias numeradas:** a numeração encurta o nome para caber no limite de 80 caracteres (`numberCopies` em `shared/`).

## Telas da campanha (12 de novembro de 2026)

A campanha deixou de ser uma página única com âncoras e virou um layout com uma rota por tela: Visão geral, Mesa, Preparo (só o mestre) e Jogadores. Esta é a fase 1 da [#88](https://github.com/DanielTrindade/quest-fast/issues/88): as seções de antes foram movidas sem redesenho. Sem token novo.

- **`CampaignNav`** substitui o `SectionNav`. Os itens são telas, então o atual leva `aria-current="page"` (não mais `location`). A navegação vem do consumidor por `onNavigate(href)`: o link continua um `<a href>` de verdade, e clique com Ctrl, Shift, Alt ou botão do meio abre em outra aba como qualquer link. `icon`, `group`, `badge` e `shortLabel` seguem iguais. O `useActiveSection` saiu com as âncoras.
- **Selo de rodada** fica no item Mesa ("Mesa, Rodada 3"), onde o combate é conduzido.
- **Barra do celular:** Início, Mesa, Preparo (mestre) e Jogadores cabem em 320 px.
- **Mesa** reúne o que se usa durante o jogo: fichas, o combate em andamento (ou o último encerrado), dados e o feed. Sem combate, um estado vazio diz onde ele vai aparecer.
- **Preparo** é a lista de encontros, a criação e o bestiário do mestre, fora da Mesa. Para o jogador, a rota mostra "Esta página não existe".
- **Jogadores** traz o painel de membros sem o `<details>` recolhível: aqui o convite e a lista são o assunto da tela. Convidar fica no cabeçalho (mestre); Sair da campanha também (jogador).
- **Visão geral** mostra se há combate e leva à Mesa e a Jogadores. O grupo em medalhões chegou na fase 2 (abaixo).
- **Laboratório → Dados extremos** ganhou Visão geral, Preparo e Jogadores do mestre, nos dois temas; "Mesa do mestre/jogador" agora abrem `/table`.

## Cena e mapa do VTT (12 de novembro de 2026)

Registro: [`history/2026-11-12-vtt-battlefield-phase4.md`](history/2026-11-12-vtt-battlefield-phase4.md), entrega 1. Nenhum token novo. As stories usam um mapa sintético desenhado em código (`stories/fixtures/maps.ts`), com as cores dos tokens e um grid impresso, nunca os mapas da mesa.

- **`MapCanvas`** desenha o mapa num canvas 2D: arrastar move, a roda do mouse e dois dedos aproximam em volta do ponto, e "Enquadrar o mapa" mostra o mapa inteiro. O zoom vai de metade do enquadramento até 4× os pixels do mapa, e uma faixa do mapa sempre fica na tela. O grid é desenhado só na parte visível do mapa, alinhado aos pixels do aparelho (`devicePixelRatio`), e some quando a casa fica menor que 6 px na tela. Cada linha é dupla, clara sobre escura (ou o contrário no tema claro), para aparecer sobre qualquer mapa. A matemática de enquadrar, aproximar e limitar fica em `lib/map-view.ts`, com teste.
- **O canvas não tem texto.** O quadro é um grupo focável com o nome da cena, o tamanho do mapa e do grid e as instruções em DOM (`sr-only`). Pelo teclado, as setas movem, `+` e `−` aproximam e afastam, e `0` enquadra. O zoom aparece em DOM, e os botões de zoom têm nome acessível. Com movimento reduzido, enquadrar é instantâneo; sem ele, o mapa desliza em 220 ms com a curva `--ease-settle`.
- **`SceneList`** é a lista do mestre: miniatura, nome, tamanho em pixels e o selo "Aberta para a mesa" na cena que os jogadores veem, com o mesmo filete de destaque do encontro ativo. Abrir e fechar para a mesa, ver o mapa, editar e excluir. Excluir é feito em dois passos e diz o que a mesa perde: se a cena estiver aberta, os jogadores ficam sem mapa.
- **`SceneForm`** cria ou edita a cena. Confere tipo, peso e tamanho do mapa com os mesmos limites do servidor (`MAP_LIMITS` em `shared/`) antes de enviar 25 MB à toa. Mostra a prévia, o progresso do envio e depois "Preparando o mapa no servidor…", que é o tempo do `sharp`.
- **`GridSettings`** liga e desliga o grid, recebe as casas de largura ou o tamanho da casa (um calcula o outro, para o mapa cujo grid desenhado não divide a largura) e o deslocamento, e o encaixe dos tokens. Os campos aceitam vírgula decimal. Cada mudança válida vai para a prévia no mapa; nada é salvo antes de "Salvar grid".
- **Campos numéricos do grid são de texto** com `inputMode="decimal"`: aceitam "62,5", e o `userEvent` das stories digita neles como um usuário (num `type="number"` controlado, a digitação do teste não chegava ao `onChange`).
- **`OpenScene`** resume a cena aberta para a mesa: miniatura, selo "Aberto para a mesa", nome e tamanho, com a ação que a tela passa (na Visão geral, "Ir para a Mesa"). Sem cena aberta, diz isso com as palavras de quem lê: o mestre é levado ao Preparo; o jogador fica sabendo que o mapa aparece na Mesa.
- **Nas telas.** A Mesa põe o `MapCanvas` no centro, acima das fichas, com a altura de até 70% da tela; o mestre tem acima dele "Abrir/Fechar para a mesa" e "Ajustar grid", que abre o `GridSettings` ao lado do mapa (embaixo, em tela estreita) com a prévia ao vivo. No Preparo, "Ver mapa" abre o mesmo conjunto num diálogo largo, para preparar a cena antes de mostrá-la. O Laboratório de dados serve cenas: a mesa "demo" tem o mapa sintético aberto.

## Meus personagens (13 de novembro de 2026)

Fase 2 da [#88](https://github.com/DanielTrindade/quest-fast/issues/88): a galeria da conta e o grupo na Visão geral. Sem token novo. As stories usam as fixtures de `stories/fixtures/my-characters.ts`, com um pior caso de 80 caracteres sem espaço e 30 em todos os atributos.

A pegada de RPG vem do vocabulário da ficha impressa, não de textura nem de fonte medieval: valor em cima e rótulo pequeno embaixo, como nos campos da ficha; atributos com o modificador grande e o valor no oval; e a CA dentro de um escudo. O escudo e o retrato que se funde à ficha são os únicos ornamentos dessas telas, e o resto fica quieto. Ficaram de fora os sinais de interface gerada: rótulo em caixa alta espaçada, metadados ligados por "·", mono em rótulo, seta nos botões e barra em degradê.

- **`ArmorShield`** desenha a CA num escudo. São duas camadas de cor sólida recortadas por `clip-path` (borda em `border-strong`, miolo em `surface-secret`), não um SVG atrás do número: sobre fundo vetorial o axe não mede o contraste e a verificação fica inconclusiva. Tamanhos `sm`, `md` e `lg`.
- **`CharacterShowcase`** é o cabeçalho da ficha em painel: nome em `display`, "Bárbaro de nível 5" numa frase (`lib/character-lines.ts`), o escudo, os campos de subclasse, espécie, antecedente e tendência (os vazios somem), PV com barra, iniciativa, deslocamento, percepção passiva e os seis atributos (`AbilityRow`). Com retrato, ele ocupa uma coluna e se funde à ficha num degradê até `card` nos 40% da direita (embaixo, quando o painel empilha), sem a borda desse lado; sem retrato, a coluna não existe, e o token (o `Avatar` de personagem, com o aro de base de miniatura, no tamanho novo `xl`) fica ao lado do nome. Nada de quadro escuro vazio com iniciais.
- **`HeroCard`** é a versão de carta para o celular, no mesmo vocabulário. O retrato vira uma faixa no topo só quando existe, com o mesmo degradê até `card` nos 40% de baixo. "Abrir ficha" é um botão explícito, não a carta inteira.
- **`CharacterGallery`**: a partir de 760 px de container, uma lista vertical de tokens (`radiogroup`, setas movem, uma parada no Tab) escolhe quem aparece no destaque. A linha escolhida leva o mesmo filete em `accent-text` do encontro ativo. Abaixo disso, todos viram cartas. "Novo personagem" fecha as duas.
- **`PartyStrip`** é o grupo na Visão geral: uma ficha curta por personagem ativo, com token, nome, "Jogado por …" (ou "Seu personagem", com a borda em `accent-text`), escudo de CA e PV. Tocar abre a ficha só para leitura.
- **`HpMeter`** é a barra de PV só visual (`aria-hidden`): `success-text` acima de 60%, `accent-text` até 25% e `danger-text` abaixo; os PV temporários entram numa faixa em `text-secondary`. O número ao lado leva o significado, com o texto completo em `sr-only`.
- **Visão geral:** a Mesa virou uma faixa de estado numa linha (ícone, estado e o botão), que fica em `danger` com um combate em andamento. Abaixo dela, o Mapa aberto para a mesa (`OpenScene`, do VTT), com o título no mesmo desenho do grupo e sem seta no botão. O grupo é o assunto da tela, com "N jogadores" no cabeçalho levando a Jogadores, no lugar do cartão que só repetia o menu.
- **Movimento (Emil Kowalski):** só o que responde ao toque. Botões encolhem ao pressionar (como sempre) e "Novo personagem", em carta, para 0,98. Linhas da lista e fichas do grupo mudam só fundo e borda, porque são navegação frequente. Trocar a seleção, pelo mouse ou pelas setas, não anima.
- **Ficha fora da Mesa:** `CharacterSheetDialog` ganhou `context` e `onEdit` opcional. `table` (padrão) joga: rolagens e estado de sessão. `gallery` gerencia: editar e excluir, sem rolar nem mudar PV, condições e recursos, com um aviso de que isso muda na Mesa. `read` só mostra, sem nenhuma ação, nem para o dono ou o mestre. A Mesa abre sem `onEdit`, porque a edição mora em Meus personagens. As stories "Dono em Meus personagens" e "Dono na Visão geral" conferem os controles que somem.
- **Conta:** a barra da conta ganhou Campanhas e Meus personagens (`aria-current="page"` pela rota). Dentro da campanha, as telas da conta continuam ao alcance pelo `accountLinks` do `AppShell`: no desktop, um grupo "Sua conta" no rodapé do menu lateral, acima da conta (ícones com tooltip quando o menu está recolhido); no celular, ícones no cabeçalho, porque a barra de baixo é só da campanha e já está cheia em 320 px. O menu da conta também tem "Meus personagens". Abaixo de 430 px a marca sai da barra (fica para leitor de tela) para os dois links caberem.
- **Laboratório → Dados extremos** ganhou Meus personagens nos dois temas. Nele, as fichas se espalham pelas campanhas do dataset, com uma ativa por campanha e o resto na reserva.
- **Pior caso (break-ui):**
  - Retrato que não carrega (imagem do Discord expirada, upload removido) volta ao token com as iniciais (`hooks/usePortrait.ts`), nunca ao ícone de imagem quebrada.
  - Com muitas fichas, o destaque fica `sticky` ao lado da lista, para a escolha nunca mudar fora da vista.
  - Em carta estreita (container até 320 px), o nome ganha uma linha própria abaixo do token e do escudo, em vez de quebrar no meio da palavra; os campos caem para duas colunas.
  - PV zerado aparece em `danger-text` e com "caído" no rótulo, para a cor não ser o único sinal.
  - As iniciais ignoram sufixos de geração no fim do nome ("III", "Jr.", "Filho", "Neto"): "Sir Reginald Ashworth-Pemberton III" vira "SA", não "SI".

## Tokens do VTT (13 de novembro de 2026)

Registro: [`history/2026-11-12-vtt-battlefield-phase4.md`](history/2026-11-12-vtt-battlefield-phase4.md), entrega 2. Nenhum token novo. As stories usam o mapa sintético e um retrato desenhado em código (`stories/fixtures/tokens.ts`), nunca a imagem de um jogador.

- **O token no mapa** é um disco com o avatar (enquadrado no rosto, como o `Avatar`) ou as iniciais enquanto a imagem carrega ou se ela falhar, e um aro no tom da origem: `accent` para personagem, `danger` para combatente e `border-strong` para token livre. Embaixo do aro vai um halo escuro (`surface-secret`), o mesmo recurso do grid, para o aro aparecer sobre qualquer mapa. O tamanho segue as casas da criatura (pequeno e médio uma casa; grande duas; enorme três; imenso quatro; o miúdo ocupa uma casa, mas é desenhado com meia); abaixo de 4 px de raio na tela vira um ponto, e abaixo de 9 px some a inicial.
- **Escondido** (só o mestre recebe): aro tracejado e o disco esmaecido, a mesma linguagem da superfície secreta. **Selecionado**: anel no tom de foco ao redor. **Movido por outra pessoa**: o nome dela numa etiqueta sob o token.
- **Arrastar** é o momento marcante da camada: o token sai do chão (sombra `scrim`) e um contorno tracejado no tom de foco mostra a casa onde ele vai encaixar, calculada com a mesma regra do servidor (`snapToCell`). Solto, o token fica na casa até a resposta do servidor (no máximo 4 s). Um toque num token que a pessoa não pode mover só o seleciona e arrasta o mapa. O segundo dedo é sempre do mapa: se o primeiro estava arrastando um token, o arrasto é cancelado (o token volta) e o gesto vira pinça. O toque acerta o token onde ele está desenhado, inclusive no meio do arrasto de outra pessoa ou à espera da resposta do servidor.
- **Movimento de outra pessoa** chega pelo socket e é desenhado 63 ms no passado (um intervalo de 33 ms mais 30 ms de folga para a rede), interpolando entre as duas amostras em volta desse instante, sem adivinhar à frente. Com movimento reduzido, o token pula para a última posição. Um arrasto em silêncio por 1 s acabou: o token volta ao lugar salvo. A regra fica em `lib/token-motion.ts`, com teste.
- **`TokenList`** é a forma acessível do canvas: cada linha seleciona o token (o mapa o destaca); com o token selecionado, as setas o movem uma casa para quem pode movê-lo; numa linha ainda não selecionada, a primeira seta só seleciona, para quem chega pelo Tab não mover o token sem querer (o mestre qualquer um, o jogador o do próprio personagem, regra em `lib/token-labels.ts`). Marcas: origem, tamanho, "Seu personagem", "Escondido" e "Fulano está movendo". O mestre esconde, revela e remove (em dois passos). A lista rola dentro de si com até 200 tokens.
- **`TokenPicker`** põe tokens no mapa: personagens da campanha, o encontro (todos os que faltam de uma vez, ou um a um, com o escondido marcado), uma criatura do bestiário ou um token livre com nome (até 40 caracteres) e tamanho. "No mapa" substitui o botão de quem já está na cena. Com 200 tokens, a cena está cheia e o seletor diz isso.

## Mesa e convite (13 de novembro de 2026)

Fase 3 da [#88](https://github.com/DanielTrindade/quest-fast/issues/88): o painel de ações da Mesa e o convite em destaque em Jogadores. Sem token novo. As stories usam as fixtures do encontro (`stories/fixtures/encounters.ts`) e `stories/fixtures/table.ts`, com dois danos pendentes e um cartão de convite desenhado em código.

- **`ActionPanel`** é o painel lateral da Mesa: o turno no topo, sempre à vista, e as abas Ações, Dados e Feed (primitivo `Tabs`). Os painéis ficam montados quando escondidos, então a expressão digitada e a rolagem do feed sobrevivem à troca de aba. Sem `feed`, a aba some: com nenhum mapa aberto, o feed já está no centro. Um ponto ao lado de "Ações" avisa sem roubar a aba: em `accent-text` na vez do jogador, em `danger-text` com o número de danos pendentes para o mestre; o motivo vai em `sr-only`.
- **`PlayerActions`** é a aba Ações do jogador. No combate, o próprio combatente aberto (`CombatantControls`); fora dele, o personagem com o escudo de CA, os PV com `HpMeter` e os ataques da ficha. Depois os testes rápidos, o resultado da última rolagem e "Abrir ficha". Sem personagem ativo, o estado vazio leva a Meus personagens.
- **`MasterActions`** é a aba Ações do mestre: o dano pendente do encontro inteiro, agrupado por alvo, em superfície `danger`, e um combatente escolhido num seletor, que segue a vez até o mestre escolher outro ("Voltar para a vez de …" volta a seguir). O dano pendente desse combatente não se repete embaixo.
- **`CombatantControls`** é o card da fila aberto: cabeçalho com nome, marcas e PV, condições, salvaguardas contra a morte, pendências, iniciativa (do jogador), ataques, PV e condições e, para o mestre, esconder. São os mesmos componentes da fila (`CombatantAttacks`, `HpAdjuster`, `ConditionPicker`, `ReminderList`, `DeathSaveTracker`) e as mesmas regras, agora em `lib/combatant-state.ts`.
- **`QuickTests`** traz os seis atributos no vocabulário da ficha (abreviação pequena, modificador grande em mono) como botões; um segmentado alterna entre Teste e Salvaguarda, e na salvaguarda o círculo cheio marca a proficiência. Embaixo, as perícias treinadas e, recolhidas, as outras; um modo de rolagem para todos.
- **`InviteHero`** é o convite como assunto da tela Jogadores (só do mestre): o link para copiar ou mandar no WhatsApp, o código em seis peças para ditar à mesa (o leitor de tela ouve os caracteres separados), o cartão que o servidor gera para a prévia do link (`/api/invites/:code/card.png`; some se não carregar) e "Gerar novo link" em dois passos, o mesmo do diálogo.
- **Na tela.** A partir de 860 px de container, o painel fica à direita, `sticky`, com rolagem própria; abaixo disso, ele vem logo depois do mapa. Sem mapa aberto, o mapa vira uma linha tracejada e o feed ocupa o centro. Na Mesa, a fila de iniciativa fica para leitura (mais as correções do mestre), para nenhum botão de ataque, dano ou turno existir em dois lugares; no Preparo ela segue completa. Em Jogadores, convite e membros ficam lado a lado no desktop, e o botão "Convidar jogadores" saiu do cabeçalho.
- **Movimento (Emil Kowalski):** trocar de aba não anima, porque é navegação frequente. Um dano pendente que chega entra com opacidade e 4 px de deslocamento em `--duration-settle` (`@starting-style`), só com `motion-safe`. As células de teste e as perícias encolhem para 0,97 ao pressionar, como os botões.

## Mesa no pior caso (16 de novembro de 2026)

O Laboratório de dados passou a abrir mapa com tokens na Mesa: a "demo" com o grupo do mapa sintético, o "pior caso" com o nome de cena no limite (80), nomes de token no limite das fichas e do bestiário, um rótulo livre de 40 caracteres, um avatar quebrado e alguém de nome longo arrastando, e "muitos" com os 200 tokens da cena cheia. As stories "Mesa … sem mapa" guardam o caso em que o feed ocupa o centro. Nenhum token novo.

- **Segmentado que quebra linha preenche a linha.** Os itens de `ui/segmented.ts` crescem só quando o trilho quebra: "Normal · Vantagem" numa linha e "Desvantagem" inteira na de baixo, em vez de uma opção solta no canto. Sem quebra, o trilho continua do tamanho do conteúdo.
- **Botões do turno no painel estreito.** Quando "Encerrar combate", "Voltar turno" e "Próximo turno" não cabem numa linha, cada linha quebrada ocupa a largura toda, com "Próximo turno" por último, sem escada de larguras.
- **O mapa segue a proporção da imagem.** Na Mesa e na prévia do Preparo, a altura passou de fixa a limites (`max-h`/`min-h`, com mínimo de 200 px): dentro deles o quadro tem a proporção do mapa, e um mapa 3:2 no celular enquadra sem faixa vazia acima e abaixo. Só um mapa mais largo que isso, ou mais alto que o máximo, sobra com faixa.
- **Título com ícone que quebra linha.** Em `sectionHeading`, o ícone não encolhe e fica alinhado à primeira linha; o nome quebra onde precisar.
- **Quem está movendo** cabe em 120 px no canvas, com reticências: um nome de 32 caracteres cobria os tokens vizinhos. O nome inteiro segue na `TokenList`.
- **Rodada, não round.** A interface diz "Rodada" em tudo: o selo do menu, o turno ("Rodada 3", "Começar rodada 1"), a lista de encontros, o resumo, o feed e o erro do servidor ("A primeira rodada ainda não começou."). Antes, o menu e as condições diziam "rodada" e o turno dizia "round".
- **Nome de quem joga no painel** vai até duas linhas, com reticências (`data-slot="turn-message"`, limitado pelo painel). O nome inteiro segue no seletor de combatente e no card logo abaixo, e o leitor de tela lê a frase inteira. Na fila do Preparo, a frase não é limitada.
- **Fim do painel fixo.** Quando o painel lateral rola por conta própria (a partir de 860 px), um esmaecimento de 32 px em `card` marca que há mais embaixo; no fim da rolagem ele cai sobre o espaço vazio e não esconde nada.
- **Evento secreto no feed** fica dentro da coluna: o quadro tracejado não usa mais margem negativa, que fazia o feed rolar 12 px para o lado.
- **Etiqueta de condição** abrevia a duração ("Cego (100 rod.)") para caber numa linha, e só quebra quando nem assim cabe; o botão de remover não encolhe; o leitor de tela e o feed recebem "100 rodadas" por extenso.

## Token como peça de mesa (17 de novembro de 2026)

O token do mapa era um disco com aro colorido, igual a qualquer avatar. Agora é uma peça de mesa, com story em `Componentes/TokenMedallion` (peças, estados, três tamanhos de zoom e um mapa para arrastar). Nenhuma cor nova: o metal sai de `border-control`, e a faixa usa os tons de origem de sempre.

- **Decisão registrada.** No mapa, o token é uma peça física. A silhueta diz a origem: redonda para personagem, dentada para criatura do combate, octogonal para token livre. A faixa leva a cor da origem (`accent`, `danger`, metal escurecido). O metal é fosco e sai de `border-control`: mais claro no personagem, mais escuro na criatura. Isto abre uma exceção à regra "avatares e tokens são circulares", só para criatura e token livre.
- **Detalhe pelo tamanho na tela.** A partir de 22 px de raio, a peça tem tudo: faixa, pérolas no personagem, rebites na criatura e no token livre, e a gema em `accent` no personagem de pé. Entre 14 e 22 px ficam a faixa e o mínimo de enfeite. Abaixo de 14 px sobra a silhueta com o rosto. As regras de forma e de detalhe ficam em `lib/token-medallion.ts`, com teste.
- **Estados.** Caído: faixa em `danger` e rosto dessaturado. Derrotado: cinza, com o X. Escondido: esmaecido, com contorno tracejado. Selecionado: o anel de foco segue a silhueta. O fantasma da casa de destino também tem a forma da peça.
- **Fora do mapa.** `TokenDisc` (lista e seletor de tokens) desenha a mesma silhueta e faixa em DOM, com `clip-path` calculado das mesmas regras. O `Avatar` de personagem troca a moldura dupla por aro de metal, faixa em `accent` e base curta.
- **Exceção à escala de movimento.** Soltar uma peça arrastada usa uma mola (`lib/spring.ts`, com teste) que parte da velocidade do gesto. A peça passa um pouco da casa, afunda até 0,97 (a mesma escala do clique nos botões) e levanta um anel de poeira de 280 ms. Nada mais no sistema quica.
- **Movimento (Emil Kowalski).** Pegar a peça leva 140 ms com `--ease-settle`, crescendo 4%, sem mola e sem inclinação, porque acontece toda hora. Durante o arrasto, a peça segue o ponteiro 1:1. Quem parou o ponteiro por mais de 80 ms antes de soltar coloca a peça na casa, sem arremessá-la. Recusa do servidor: a peça volta rápido, com mola rígida e sem quique. A peça pode ser pega de novo no meio do pouso. O movimento de outra pessoa continua interpolado, sem mola e sem poeira. Com movimento reduzido, a peça aparece direto onde descansa.

## Alcance, caminho e limites (18 de novembro de 2026)

O chão do movimento em combate deixou de ser um retângulo tracejado com o custo escrito no canvas. Nenhum token novo, e nenhuma regra nova no servidor: tudo segue a distância de hoje (cada casa vale 1,5 m, diagonais incluídas). A rota e o corte ficam em `lib/move-path.ts`, com teste; o desenho, em `lib/reach-draw.ts`.

- **Alcance em ladrilhos.** Cada casa alcançável é um ladrilho em `accent` fraco, com um contorno contínuo só onde o alcance acaba. Com a casa pequena na tela, os ladrilhos viram um tingimento só. O contorno é sólido porque, no sistema, o tracejado já quer dizer fantasma ou escondido. Selecionado, o alcance fica a 55%; ao pegar a peça, sobe a 100% em 140 ms.
- **Caminho casa a casa.** Uma linha pelos centros das casas, com um ponto em cada casa do caminho, no lugar da linha reta. A partir da casa onde o deslocamento acaba, o caminho fica em `danger`.
- **O custo fica fora do canvas.** Um rótulo em DOM ao lado da peça diz "4 casas, 6 m. Sobram 3 m." ou "2 casas além do deslocamento. Para em 3 casas, 4,5 m.". O rótulo quebra em duas linhas quando não cabe na largura do mapa e passa para cima da peça perto da borda de baixo, para nunca ser cortado. O canvas continua sem texto. O custo da jogada pendente segue na barra de confirmação, agora "3 casas, 4,5 m", sem o "·".
- **Parar no limite (jogador).** Soltar além do que resta deixa a peça na última casa do caminho que cabe no deslocamento, em vez de devolvê-la à origem. O corte vale só quando o movimento gasta a vez, como o servidor conta: o próprio combatente, na vez dele. Fora de combate, antes da rodada 1 ou para quem não está no encontro, o movimento é livre e a peça fica onde foi solta. O servidor valida esse ponto como qualquer outro. O mestre não tem corte: pode passar do limite e mover sem gastar.
- **Borda elástica.** Além da borda do mapa, a peça resiste (até 60 px na tela) em vez de parar seco, e assenta dentro do mapa ao soltar.
- **Movimento (Emil Kowalski).** Durante o arrasto, nada no chão anima: o caminho muda dezenas de vezes e acompanha a mão. Depois da jogada, o caminho recolhe da origem até a peça em 320 ms, como uma trena; na jogada de outra pessoa, ele espera 120 ms para ser visto antes de recolher. No corte, o trecho vermelho encolhe até a casa onde a peça parou, em 220 ms. As duas animações usam ease-in-out (`easeAcross`), porque uma linha que atravessa o mapa com ease-out parece só sumir. Passo de uma casa (seta do teclado) não recolhe nada. Com movimento reduzido, o caminho some na hora.

## Enquadramento do avatar (18 de novembro de 2026)

O avatar de personagem era cortado sempre no centro, puxado para cima, e uma imagem larga ou com o rosto fora do meio ficava mal enquadrada na ficha e no token. Agora, ao escolher a imagem, abre o diálogo "Enquadrar avatar" (`AvatarCropDialog`, com story em `Componentes/AvatarCropper`). Nenhum token novo.

- **Interação.** A imagem se move sob um círculo fixo, e o que fica dentro dele é o que a ficha e o token mostram. O arrasto segue o ponteiro 1:1, com captura do ponteiro e ignorando um segundo dedo. Roda do mouse e o controle "Zoom" (1× a 5×) aproximam mantendo o centro; o enquadramento nunca sai da imagem. No teclado, as setas movem (com Shift, passos maiores) e + e − mudam o zoom.
- **Visual.** Fora do círculo, o `scrim`; o círculo tem anel em `accent-fg`. Nada anima: o enquadramento responde direto à mão e ao teclado.
- **Reenquadrar.** Enquanto o formulário está aberto, "Ajustar enquadramento" reabre o diálogo com o arquivo original. Um avatar já salvo está recortado, então trocá-lo pede um novo envio.

## Fog of war (19 de novembro de 2026)

A entrega 3 do VTT põe o fog no `MapCanvas` e a barra do mestre no `FogToolbar` (stories em `Componentes/MapCanvas`, seção "Fog", e `Componentes/FogToolbar`). Nenhum token novo: o fog usa as cores que o mapa já tinha.

- **O fog é a cor de trás do mapa.** O que não foi revelado é pintado em `surface-secret`, o fundo do quadro do mapa. Para o jogador, opaco: oculto se lê como "aqui não tem mapa", sem um preto que brigue com o tema claro. Para o mestre, a 60%, com a borda das áreas reveladas em `accent-text`, para ver o que a mesa vê sem perder o mapa. O fog fica sobre o mapa e o grid e sob os tokens: personagem aparece sempre, até na área oculta.
- **Token que a mesa não vê, para o mestre.** Esmaece e ganha o anel tracejado, como o token escondido: no sistema, tracejado é "os jogadores não veem". Vale para o token na área oculta e, com ou sem fog, para o do combatente escondido no encontro, que antes aparecia normal no mapa do mestre (o `TokenView` agora traz `combatantHidden`, só para o mestre). "Ver como jogador" (só na tela do mestre) deixa o fog opaco e tira esses tokens, com a mesma regra do servidor (`isTokenVisible`).
- **Desenhar.** Com uma ferramenta na mão, um dedo (ou o mouse) desenha em vez de mover o mapa, com cursor em cruz; dois dedos continuam movendo e aproximando. O retângulo cresce até as linhas do grid em volta das casas que o arrasto tocou, quando o encaixe está ligado: as salas dos mapas da mesa seguem o grid, e um toque numa casa revela aquela casa. O polígono é um clique por ponto e fecha no primeiro ponto (anel maior), com Enter ou com "Concluir" na barra que aparece no topo do mapa e conta os pontos; Backspace tira o último e Esc cancela. A forma em desenho é tracejada sobre um véu leve, em `accent-text` para revelar e em `text-primary` para ocultar.
- **Sem otimismo.** A área só muda quando o servidor responde: o estado oficial é dele, e chega em cerca de 1 KB.
- **Revelar tudo e ocultar tudo** pedem confirmação no próprio lugar, como excluir cena, dizendo o que os jogadores vão ganhar ou perder de vista.
- **Acessível.** O resumo do mapa diz "Fog ligado: 3 áreas reveladas." (ou "como os jogadores veem"), e a ajuda do mapa muda para as instruções da ferramenta na mão. Nada anima: revelar não tem fade, com ou sem movimento reduzido.
- Regras das ferramentas em `lib/fog-tool.ts` (com teste em `client/test/fog-tool.test.ts`), desenho em `lib/fog-draw.ts` e a camada de desenho em `hooks/useFogLayer.ts`.

## Chat da mesa (20 de novembro de 2026)

O chat da [#138](https://github.com/DanielTrindade/quest-fast/issues/138) entra como componente (`ChatPanel`, com `ChatLine` e `ChatComposer`) e como quarta aba do `ActionPanel` (stories em `Componentes/ChatPanel` e `Componentes/ActionPanel`). Nenhum token novo. A tela cheia está na seção seguinte.

- **Linha corrida, sem card.** `[hora] [token] [Mestre] Nome: texto`, em `text-small`. A hora só aparece com o ponteiro ou o foco na linha, mas o `<time>` fica sempre no DOM. O token é o `TokenDisc` em 20 px, sem iniciais (ilegíveis nesse tamanho): a peça e a faixa bastam ao lado do nome. O mestre leva a insígnia **Mestre** em `accent`, e o nome dele fica em `accent-text`. Os outros nomes ficam em `foreground`: não há cor por pessoa.
- **Menção.** O `@Nome` fica em `accent-text` semibold. A linha que menciona quem lê ganha fundo `accent` a 12% e um filete de 2 px em `accent-text` à esquerda. O destaque usa o trecho resolvido pelo servidor (`chatSegments`).
- **Resposta e remoção.** A citação é uma linha só, `text-micro` em `text-muted`, cortada com reticências. Ela é um texto único, sem elementos dentro, para nada ficar para fora da linha. "Mensagem removida" fica em itálico. Responder e Remover ficam dentro do fluxo da linha, nunca por cima do texto: fechados em largura zero até o ponteiro ou o foco chegar, e sempre abertos em tela de toque (`pointer-coarse`).
- **Emote.** Mensagem só de emoji (até 6) aparece em 2 rem. O desenho é `aria-hidden`, com uma cópia `sr-only`, porque o axe não mede contraste de emoji.
- **Campo.** Reações rápidas, a faixa "Respondendo a…", um `textarea` que cresce até cerca de 4 linhas (`field-sizing-content`) e o botão de enviar. Enter envia, Shift+Enter quebra a linha e Esc cancela a resposta. O `@` abre um combobox com os membros e o personagem de cada um. O contador aparece a partir de 240 caracteres em `text-secondary`, passa a `danger-text` a partir de 290 e bloqueia o envio acima de 300.
- **Seguir o fim.** É o `FeedFollow` no modo `fill`: a lista ocupa a altura que sobra e rola por dentro (saber se o leitor está no fim vem da rolagem da própria caixa, não de um `IntersectionObserver`), e a pill "N novas mensagens" ganha uma faixa própria embaixo da lista, sem cobrir nenhuma linha. A própria mensagem enviada sempre leva ao fim (`followId`). A área que rola tem fundo `card` próprio: as linhas são transparentes, e o contraste de uma linha fora da vista é medido contra quem rola, não contra o painel.
- **Aba e não lidas.** A aba Chat mostra o número de não lidas em mono `text-secondary`, ou em `accent-text` quando há menção, com o texto inteiro em `sr-only`. Fica mais discreta que o ponto de vez e o dano pendente em Ações, e nada pisca. Com a aba aberta, o painel deixa de crescer com o conteúdo: o chat fica com 70% da tela (até 44rem) e o campo preso no rodapé. Abaixo de ~330 px de painel, ou com `compact`, as abas mostram só o ícone, com o nome na dica e para o leitor de tela.
- **Leitor de tela.** A lista não é uma região viva. Uma região `sr-only` anuncia só a mensagem que chega de outra pessoa depois da primeira leitura, nunca o histórico nem a própria mensagem.
- **Movimento.** A linha nova entra com opacidade e 4 px em `--duration-settle` (`starting:`), só com `motion-safe`. Trocar de aba não anima.
- **Nas stories, a lista não rola na auditoria.** O axe dá como inconclusivo o contraste de texto que rolou para fora de uma área com `overflow: auto`. Por isso as stories mostram a lista inteira, e a que testa a pill solta a altura antes da auditoria.
- Regras do campo em `lib/chat-compose.ts`, com teste em `client/test/chat-compose.test.ts`.

## Painel da Mesa na tela cheia (20 de novembro de 2026)

A parte 5 da #138 leva o painel da Mesa para a tela cheia do mapa (opção C da spec). Stories em `Componentes/Painel da tela cheia`. Nenhum token novo.

- **O mesmo painel, com Mapa.** Na tela cheia, a coluna de 18rem dá lugar ao `ActionPanel` com cinco abas: **Mapa · Ações · Dados · Feed · Chat**. Mapa guarda o que a coluna tinha, na mesma ordem (ferramentas do mestre, token selecionado, turno e lista de tokens), e só existe na tela cheia. As abas mostram só o ícone (`compact`), com o nome na dica e para o leitor de tela. O painel ocupa a altura dada (`fill`) e cada aba rola por dentro. Abrir grid, tokens ou fog pela barra do mestre leva o painel para Mapa e o expande. Selecionar um token não troca de aba. Fora da tela cheia, e na prévia do Preparo, o palco não muda.
- **Recolher.** "Recolher painel" fica no topo do painel. Recolhido, vira um trilho de ícones (`PanelRail`, cerca de 52 px): Mapa, Ações (com o ponto de vez ou de dano), Dados, Feed, Chat (com o número de não lidas, em `accent` quando há menção) e Expandir, empurrado para o fim. Um ícone expande o painel naquela aba. Abaixo de 760 px de palco, o painel fica sob o mapa (46% da altura) e o trilho vira uma barra; ali os botões podem ceder um pouco de largura. Recolhido ou aberto é uma preferência do navegador (`useStoredFlag`), como o menu lateral.
- **Mensagens sobre o mapa.** Com o painel recolhido, as linhas novas de outras pessoas aparecem no canto inferior esquerdo do mapa (`ChatToasts`, acima do zoom): até 3, em `surface-secret` opaco, que lê sobre qualquer mapa. Cada uma some depois de cerca de 8 s, com 300 ms de fade (sem fade com movimento reduzido). Um clique numa delas, ou em "Abrir o chat", expande o painel no Chat com o foco no campo. Elas são `aria-hidden` e ficam fora da ordem de Tab; quem usa leitor de tela ouve a linha por uma região viva do palco, fora do painel escondido e fora do que está `inert`. Uma linha removida sai das mensagens e do anúncio.
- **Estado que atravessa a troca de modo.** O painel da tela cheia é outra instância, montada dentro do palco. Rascunho, resposta e não lidas vêm do estado do chat da campanha, então entrar e sair da tela cheia não perde nada. O painel da página, embaixo, não marca nada como lido enquanto a tela cheia está aberta.
- **Movimento.** Recolher, expandir e trocar de aba não animam: é navegação frequente.

## Vez e saúde no mapa (23 de novembro de 2026)

A entrega 5 do VTT liga o token ao combate em andamento (stories em `Componentes/MapCanvas`, "Vez e saúde no combate" e "Vez do ogro, com caídos", e em `Componentes/TokenList`, "Em combate"). Nenhum token novo.

- **Vez atual.** O token do combatente da vez ganha um anel sólido em `accent-text`, por fora do anel de seleção, e um entalhe acima da peça apontando para ela, os dois com contorno em `surface-secret` para ler sobre qualquer mapa. O entalhe acha a peça mesmo com tokens amontoados. Nada pulsa: um anel animado faria o canvas redesenhar a cada quadro durante o combate inteiro.
- **Saúde.** Um arco fino em volta da peça, começando no alto e seguindo no sentido horário, com o trilho em `surface-secret`. A cor segue a faixa de saúde, como no `HealthBand`: `success` (ileso), `text-secondary` (ferido) e `danger` (muito ferido). O arco mostra o PV quando quem vê o tem e, sem PV, a faixa (cheio, 2/3, 1/3). A 0 PV não há arco: a peça já mostra caído ou derrotado. Com o arco, o anel de seleção passa para fora dele e vira um círculo, porque os dentes da criatura cruzariam o arco; o anel da vez fica sempre por fora da seleção. Vale para monstros e personagens do encontro em andamento; um token fora do combate não muda.
- **Token escondido.** Os marcadores esmaecem junto com a peça.
- **Em palavras.** A lista de tokens diz "Vez atual" (como a fila de iniciativa) e a faixa ("Ileso", "Ferido", "Muito ferido"); o resumo acessível do mapa termina em "Vez de Kaelen.".
- **De onde vem.** Do encontro em andamento que o cliente já tem, projetado por papel no servidor (`lib/token-combat.ts`, com teste em `client/test/token-combat.test.ts`). O jogador não aprende nada que a fila de iniciativa não mostre: quando o servidor esconde de quem é a vez, nenhum token ganha o anel.

## Alcance do ataque no mapa (23 de novembro de 2026)

- **Pedido, não automático.** Na aba Ações da Mesa, a linha de ataque cujo alcance o mapa sabe ler ("1,5 m", "6/18 m", "30 ft") ganha "Ver alcance" (`aria-pressed`), ao lado de "Atacar". Só aparece quando quem ataca tem token na cena aberta. Um alcance por vez; atacar, trocar de combatente ou sair da aba Ações o apaga.
- **Em casas, como o deslocamento.** A área conta casas de 1,5 m com a diagonal valendo uma, a mesma regra do alcance de movimento: o que o mapa mostra bate com o que a mesa conta.
- **Só contorno, no tom de perigo.** O alcance normal é um contorno firme (3 px, com halo) sobre um véu de 10%; o longo, um contorno mais leve (2 px a 50%) em volta. Branco se confundia com as linhas do grid, e os ladrilhos em `accent` já são o movimento. O botão pressionado usa o mesmo tom (`danger-surface`, `danger-text`).
- **Texto que não é distância** ("Toque", "Pessoal (cone de 4,5 m)") fica só como texto: áreas são da #113.

## Gabaritos de área (27 de novembro de 2026)

A #113 põe as áreas de magia no `MapCanvas`, a barra no `AreaToolbar` e a lista no `AreaList` (stories em `Componentes/MapCanvas`, seção "Áreas", `Componentes/AreaToolbar` e `Componentes/AreaList`).

- **Seis tokens novos, `--color-area-*`.** Vermelho, âmbar, verde, azul, violeta e cinza (`crimson`, `amber`, `emerald`, `azure`, `violet`, `slate` no contrato). Pintados sobre a imagem do mapa, que não muda com o tema, são iguais nos dois temas, como o preenchimento sólido. Matizes bem separados e saturados o bastante para ler sobre mato, pedra e água. O campo da API é `tint`: o lint lê qualquer prop `color` com literal como cor crua.
- **No chão, sob os tokens.** A área é desenhada depois do mapa e do fog e antes das peças, então nunca cobre um token. As casas que ela pega pela regra da mesa (metade ou mais) ganham um véu de 28%, e o contorno verdadeiro da forma vai por cima, sólido. Sem grid, só o contorno com o véu.
- **Tracejado é "a mesa não vê" ou "ainda não é da cena".** A área oculta, sob o fog ou ancorada num token que a mesa não vê esmaece e fica tracejada no mapa do mestre, como o token escondido; "Ver como jogador" a tira. A referência de outra pessoa é tracejada em azul com o nome de quem desenha, e a sua, em âmbar.
- **Desenhar.** "Marcar área", ao lado do mapa, abre a barra para todos. Com "Desenhar no mapa", um dedo desenha em vez de mover o mapa: a esfera e o cilindro seguem o dedo, e o cone, a linha e o cubo nascem onde o dedo pousou e apontam para onde ele vai (o cubo por quartos de volta). Uma ferramenta de fog na mão guarda a de área, e o contrário também.
- **Seguir um token.** Com "Fica na cena", uma esfera ou um cilindro e um token selecionado que o viewer pode ancorar, aparece "Seguir <token>": a área conta a partir da borda da criatura, como a emanação de 2024.
- **Acessível.** O resumo do mapa diz as áreas ("2 áreas no mapa: Teia (Cubo de 6 m), …"), a ajuda muda para a ferramenta na mão, e a lista diz forma, medida, quem fez e o token que a área segue. Cada cor tem nome para o leitor de tela.
- Regras da ferramenta em `lib/area-tool.ts` e o store das prévias em `lib/area-preview.ts` (com teste em `client/test/area-tool.test.ts`), desenho em `lib/area-draw.ts` e a camada em `hooks/useAreaLayer.ts`.

## Régua no mapa (22 de dezembro de 2026)

A [#193](https://github.com/DanielTrindade/quest-fast/issues/193) põe a régua no `MapCanvas`, com a ferramenta no `RulerTool` e a barra no `RulerBar` (stories em `Componentes/MapCanvas`, "Régua: …", e `Componentes/RulerTool`). Nenhum token novo.

- **Pressionar e arrastar mede; pressionar de novo faz uma curva.** O mesmo gesto serve ao mouse e ao toque, e dois dedos continuam movendo o mapa. Os pontos descansam no centro das casas; sem grid, onde o dedo parou.
- **Some sozinha.** Solta, a régua fica 5 s, na tela de quem mede e na da mesa, e um toque nesse tempo continua o caminho. Nenhuma régua fica esquecida no mapa dos outros.
- **Por cima dos tokens, tracejada.** Como a área de referência, é tracejada por não ser da cena: a sua em âmbar, a de outra pessoa em azul com o nome. A medida vai numa etiqueta opaca junto da ponta, para não se misturar ao nome de um token; em tela estreita o nome é abreviado, e a distância fica inteira.
- **Acessível.** A barra no topo do mapa diz "8 casas, 12 m" em texto (`aria-live`), com "Desfazer" e "Limpar". Backspace tira o último ponto e Esc limpa.
- **Na Mesa.** "Medir distância" fica acima de "Marcar área", ao lado do mapa, para todos. Pegar a régua guarda a ferramenta de área e a de fog, e o contrário também. Numa cena fechada para a mesa, a instrução diz que só o mestre vê. Com o grid em ajuste, a régua continua medindo pelo grid salvo, o mesmo que a mesa usa.
- Regras em `lib/ruler-tool.ts`, desenho em `lib/ruler-draw.ts` e a camada em `hooks/useRulerLayer.ts`. As prévias de outras pessoas, de área e de régua, dividem o `lib/preview-store.ts`.

## Modificadores das rolagens (23 de novembro de 2026)

- **Uma barra, não um campo por botão.** "Modificadores" fica no topo da aba Ações da Mesa e na ficha aberta lá, com dois campos: **No d20** (acerto, testes, salvaguardas e iniciativa) e **No dano**. É como a mesa pensa ("estou abençoado"): a mesma Bênção vale para o ataque e para a salvaguarda.
- **Fica até limpar.** O texto vale para toda rolagem da Mesa até ser apagado, guardado na aba do navegador (`sessionStorage`, por campanha). Com algo preenchido, a barra mostra o selo **Ativo** (`Badge` `accent`) e **Limpar**, para ninguém rolar com uma Bênção que já acabou.
- **O texto vai, o servidor rola.** O campo aceita `+1d4`, `-1d4`, `+2`, `1d4-1`; o inválido avisa ali mesmo, e o servidor recusa a rolagem com a mesma mensagem.
- **No resultado, à parte.** A decomposição soma o modificador com o que foi digitado entre parênteses ("12 + 5 + 3 (+1d4) = 20"), e os dados dele entram depois dos da rolagem. O dado subtraído (Perdição) aparece como "−2", com borda e número em `danger`, e o leitor de tela ouve "subtraído".

## Mundo (4 de dezembro de 2026)

A fase 3 põe NPCs, locais, quests e diários na campanha (stories em `Componentes/Mundo`).

- **`Markdown`** renderiza o texto do mestre com `react-markdown` e `remark-gfm`. HTML digitado vira texto (não é interpretado nem some), links abrem em outra aba só para `http`, `https` e `mailto`, e uma imagem no meio do texto vira link "(imagem externa)": não carrega imagem de terceiros na tela de cada jogador. Os títulos começam um nível abaixo do título da entrada.
- **`WorldEntryList`** tem uma aba por tipo, busca sem acento pelo título e uma linha por entrada, com miniatura (ou o ícone do tipo), status da quest ou data da sessão e o selo de visibilidade. Sem `onCreate`, não oferece "Nova entrada": é a lista do jogador.
- **`WorldVisibilityBadge`**: o mestre vê "Todos", "Só o mestre" ou "Alguns jogadores"; o jogador vê só "Revelada a você" numa entrada revelada a ele, nunca quem mais a vê.
- **`WorldEntryDetail`** mostra a imagem larga, o texto e, para o mestre, as notas na `Surface` secreta ("Só você vê isto") e a quem a entrada foi revelada. Excluir pede confirmação no próprio lugar.
- **`WorldEntryForm`** valida com o mesmo `parseWorldEntry` do servidor. Uma entrada nova nasce "Só o mestre", para nada chegar à mesa antes da decisão; "Alguns jogadores" abre a escolha por nome em chips. O tipo só é escolhido na criação.

## Onboarding (4 de dezembro de 2026)

O primeiro acesso ensina pela ação, nas telas de verdade: boas-vindas com uma pergunta, uma trilha de primeiros passos e tarefas no lugar onde a coisa acontece. Não há tour de telas nem vídeo: eles mostrariam telas que a pessoa ainda não pode usar e envelheceriam a cada mudança da interface. Stories em `Onboarding/`. Nenhum token novo.

- **Boas-vindas (`OnboardingWelcome`).** Uma tela só: o que é a plataforma e "Como você vai começar?", com três cartões (jogar, mestrar, os dois). Tocar num cartão já escolhe e fecha, sem botão de confirmar. "Só quero olhar por enquanto", fechar e `Esc` contam como visto; clique fora não fecha. No celular vira uma folha presa embaixo, ao alcance do polegar. O foco começa no primeiro cartão. Quem chega por convite não a vê: já é jogador e já está na mesa.
- **Primeiros passos (`FirstSteps`).** Uma linha, não um cartão: o anel de progresso, "Primeiros passos, 2 de 4", o próximo passo em destaque e o botão dele. A seta abre a lista inteira, com "Esconder os primeiros passos" no fim. Fica dentro da campanha (na página inicial dela e, para o mestre, em Jogadores, onde ele cai ao criar a campanha), nunca em cima da lista de campanhas, que já tem os botões de criar e entrar. Todo passo depende só da pessoa e de agora (o convite conta ao ser enviado; abrir a cena é tarefa do Preparo, não passo), então a linha nunca fica parada esperando alguém. Quando o próximo passo se faz na própria tela (o convite, em Jogadores), a linha troca o botão pela explicação: um botão que leva à tela em que a pessoa já está só confunde. Numa campanha arquivada, nada do onboarding aparece. Com todos feitos, ela diz "Tudo pronto para jogar" por 6 segundos e sai sozinha.
- **Dica-tarefa (`TaskHint`).** Um cartão em `accent` a 10%, logo acima do controle que faz a tarefa, e o controle ganha o contorno `focus-ring` do `data-hint-active`. Pede uma ação ("Faça sua primeira rolagem", "Envie o mapa da primeira cena", "Abra a cena quando a sessão começar") e some quando o servidor diz que ela aconteceu; não tem botão de "feito". "Agora não" ou "Deixar para a sessão" a põem de lado de vez; o passo continua na trilha. As tarefas do Preparo vêm das cenas da própria campanha, não da trilha do papel escolhido: quem mestra uma mesa sem cena recebe o pedido do mapa mesmo tendo escolhido "Os dois". Toda rolagem própria (botões rápidos, dados livres ou ficha completa) passa pelo mesmo caminho (`landOwnRoll`), que marca a primeira e atualiza a trilha.
- **Dica da primeira visita (`ScreenHint`).** Continua para o que se entende olhando, não fazendo: a Mesa do mestre (turno, mapa e grupo, com o Chat) e o Mundo (o que cada aba guarda e quem vê cada entrada; para o jogador, uma parada só). O jogador aprende a Mesa pela tarefa da rolagem. Cartão fixo no canto, que primeiro oferece o passeio e depois aponta uma parte por vez, sem escurecer a tela.
- **Primeira rolagem (`FeedEventCard`, `firstRoll`).** A rolagem que completa o passo ganha, uma vez e só nesta aba, uma borda em `success` e a linha "Sua primeira rolagem na mesa". É o momento em que o produto faz sentido; leva uma marca discreta, sem confete.
- **Movimento (Emil Kowalski).** Raro e de primeira vez: a dica-tarefa e a marca da primeira rolagem entram com 4 px de subida e opacidade em `--duration-settle` (`starting:`), o anel enche em 700 ms com `ease-settle` e o check do passo aparece sem atraso. Escolher um cartão só desloca a seta 2 px. Só `transform` e `opacity`, e nada disso anima com movimento reduzido.

## Área pré-seleciona alvos (14 de dezembro de 2026)

A #196 liga os gabaritos de área ao `TargetPicker` na aba Ações da Mesa (stories em `Componentes/TargetPicker`, "Com área disponível", "Área pré-selecionada", "Acima de 20 alvos", "Sem grid" e "Sem área na cena", e em `Componentes/CombatantAttacks`, "Área pré-seleciona alvos"). Nenhum token novo.

- **Aplicar é explícito.** Em ataque com linha de salvaguarda, o seletor de alvos ganha "Pré-selecionar pela área": uma lista com a referência recente e as áreas persistentes da cena, e o botão "Aplicar área aos alvos". Escolher na lista não mexe nas caixas; só aplicar troca a seleção. A área persistente nunca altera os alvos sozinha, e depois de aplicar tirar e pôr alvos à mão fica valendo até nova aplicação explícita.
- **A referência fica.** A área de referência some do mapa 5 s depois de solta, mas a última geometria desenhada localmente continua na lista, com a medida primeiro ("Cubo de 4,5 m — referência recente", para ela não ser cortada em 320 px), enquanto a cena estiver aberta; o provedor da Mesa a guarda.
- **O que entra.** Só combatentes que quem ataca recebe (oculto e sob o fog não existem para o jogador e não entram na conta), inclusive aliados; o próprio atacante e criaturas derrotadas ficam de fora, personagem a 0 PV fica. Sem grid, o seletor diz que a marcação é à mão e não oferece aplicar.
- **Limite e aviso.** Acima de 20 alvos entram os 20 primeiros na ordem da iniciativa; o aviso em `danger-text` diz quantos combatentes visíveis a área atingiu e por que só os 20 primeiros foram marcados. É só o padrão: todos os atingidos ganham "na área" na lista, e a marca continua depois de editar à mão, mesmo com todos desmarcados, para trocar quem entra. No topo do limite, as caixas de quem ainda não foi marcado ficam desabilitadas com a linha "Limite de 20 alvos: tire um para escolher outro.".
- **Sem rolagem automática.** Aplicar só marca alvos; a rolagem continua sendo o botão do ataque, e o servidor segue validando alvos, duplicados, limite e o próprio atacante.
