# Design

## Context

A motivação está em proposal.md, em "Why". Como o código está hoje (ec-ide 0.8.0, `mods/ec-ide/hooks/register.tsx`):

- **Linhas 1–200**: constantes, `ICON` e `FILE_ICONS`, os atoms (`view`, `repo`, `modeAtom`, `closedAtom`, `overview`, `theme`), `followTheme`, `readVersion` e helpers de caminho (`basename`, `dirname`, `join`, `shellQuote`, `firstLine`).
- **Linhas 200–560**: `run`/`git`, `parseStatus`, `parseWorktrees`, `readOperation`, `readDiff`, `listEntries`, `refreshOverview`, `refresh`/`refreshOnce`, `patch`, `busy`, `fail`, `openHelix`, `SYSTEM` e `generateMessage`.
- **Linhas 560–660**: `openPane`, `showTab`, `closePane`, `focusOn` e o modo (`writeMode`, `setMode`, `syncMode`, `focusField`).
- **Linhas 660–1965**: `register`. Os `on(...)` de sessão, comandos, `AbovePrompt` e `StatusLine` ocupam umas 240 linhas. O `ui.render` do Pane, umas 1300: ele monta `acts` (as linhas que o cursor percorre) e `tabKeys` (as teclas da aba) **enquanto desenha o corpo da aba**, e só depois desenha a legenda e a ajuda, que leem essas listas. Essa ordem (corpo antes da legenda) é o contrato que a divisão precisa manter. Só a `gitTab` tem umas 440 linhas (1360–1800).
- **Estado de módulo**: `draft`, `refreshing`, `isRefreshAgain`, `versionRead`, `insertField`, `wasFocused`, `modeNow` e `modePath`.
- **Tabela das abas**:
  - a lista aba → ação aparece no `AbovePrompt` (botões invisíveis) e no `TABS` do Pane;
  - os textos `ctrl+x 1-4`, `ctrl+x 8` e `1-5` aparecem soltos na ajuda e na legenda de NORMAL;
  - o `keybindings.example.json` tem um bloco `Global` com `ctrl+x 0` → `diff:previousSource`, `ctrl+x 1`–`4` → as quatro ações das abas e `ctrl+x 8` → `modelPicker:decreaseEffort`, exatamente as de `TABS` hoje.
- **Precedente**: `project/collect.ts` (dados) e `project/tab.tsx` (desenho, que recebe `{ Box, Text, empty }` do painel) já foram extraídos dessa forma.
- **Testes**:
  - `claude-code/testing` monta o plugin e dirige o engine por `on(...)`.
  - Um teste consegue importar um módulo de `hooks/` direto, conferido em 2026-12-03 numa cópia no scratchpad. Mas o `$` do teste é um driver, não um `EngineInterface`: uma função que recebe `$: Engine` não pode ser chamada direto do teste.
  - Linha de base: 26 testes em três arquivos (`tests/modal.test.tsx`, `tests/pane.test.tsx`, `tests/project.test.tsx`), todos passando.
  - A leitura integrada do repositório (`refreshOnce` → `git status` → lista de Diffs e Git) já é coberta pelo painel montado em `pane.test.tsx` e em vários testes do `modal.test.tsx`.
- **Cobertura de textos derivados das abas**:
  - a legenda de NORMAL (`ctrl+x 0 entrar · ctrl+x 1-4 abas`), em `modal.test.tsx:215`;
  - o conjunto de ações dos botões, em `modal.test.tsx:288`;
  - a ação do botão da marca, em `pane.test.tsx:102`;
  - as linhas `1-5`, `ctrl+x 1-4` e `ctrl+x 8` da ajuda **não têm asserção** hoje (só os títulos dos grupos têm).

## Goals / Non-Goals

**Goals:**

- Dependências numa só direção, sem ciclos, de cima para baixo:
  - `register.tsx`
  - `pane/*`
  - `mode.ts` e `helix.ts`
  - `repo.ts`
  - as folhas: `git.ts`, `tabs.ts`, `icons.ts`, `paths.ts`, `version.ts`, `ui-kit.ts`

  `git.ts` importa só `claude-code` (tipos), `../types`, `./paths.js` e `./icons.js`, sem `ui-kit.ts`. Nenhum módulo importa `register.tsx`.
- As operações git testáveis sem engine e sem painel, com os argv e timeouts conferidos contra a 0.8.0 (decisão 3, inventário).
- Cada passo da refatoração mantém os 26 testes passando e vira um commit próprio.

**Non-Goals:**

- Trocar o modelo de render (sem hooks estilo React, sem componentes com estado próprio): o engine desenha uma função por evento `ui.render`.
- Mudar a ordem das teclas, os textos, os toasts ou o momento de qualquer refresh (`REFRESH_MS` 6 s, `MODE_POLL_MS` 1 s, `THEME_MS` 2 s, `OVERVIEW_MS` 20 s).
- Unificar `ICON` do ec-ide com o `ICON` do `ui-kit.ts`, porque o `ui-kit.ts` não muda.
- Preservar o `draft` (mensagem em edição, ainda não gravada no atom) através de um `/reload-plugins`: hoje ele já se perde, porque é estado de módulo, e continua assim.

## Decisions

### 0. Regra do loader para `$` entre arquivos (descoberta na implementação)

O loader de hooks segue o `$` pelos imports só quando ele entra numa **função declarada** (`function nome($, …) { … }`). Passar `$` a uma arrow function importada (`export const f = ($) => …`) faz o módulo ser recusado na carga ("past an import $ is followed only into a function declaration"). Dentro de uma função declarada, closures que usam `$` são aceitas (é o que `runner` faz em `project/collect.ts`).

Segunda regra, achada na tarefa 3.1: `read($, x)` e `update($, x, …)` só aceitam um atom criado **no mesmo arquivo** ("a const of this file"), para que o loader liste o que cada módulo lê e escreve. Um atom importado é recusado na carga.

Consequências para as decisões abaixo:

- Cada atom é lido e escrito só no módulo dono. Os outros módulos usam funções de acesso declaradas ali: `readView($)`, `readRepo($)` e `patch($, …)` em `repo.ts`; `readMode($)` e `readClosed($)` em `mode.ts`. A leitura feita dentro dessas funções inscreve o desenho que as chama, como antes.
- `PLUGIN` fica em `repo.ts`, porque o log de erro do refresh o usa e `repo.ts` não pode importar `mode.ts`. `mode.ts` o reexporta.

- Toda função exportada que recebe `$` é escrita como `function`. As que não recebem `$` podem continuar arrow.
- O `PaneCtx` **não carrega `$`**. Cada parte do painel recebe `$` como primeiro parâmetro (`function filesTab($: Engine, ctx: PaneCtx)`). Os auxiliares do contexto que precisam de `$` (`enter`, `backToCode`, `setTab`, `refreshAll`) são closures criadas por `makeCtx($, …)`, que também é uma função declarada.

### 1. Mapa dos módulos

| Módulo | Recebe do `register.tsx` |
|---|---|
| `icons.ts` | `ICON`, `FILE_ICONS` |
| `paths.ts` | `basename`, `dirname`, `join`, `shellQuote`, `firstLine` |
| `version.ts` | `readVersion` com `versionRead` privado |
| `tabs.ts` | `TABS` (`tab`, `label`, `action`, `chord`), `ENTER_ACTION` (`diff:previousSource`), `ENTER_CHORD` (`ctrl+x 0`) e os textos derivados (decisão 4) |
| `git.ts` | `Ran`, `Git`, `run`, `gitIn`, `parseStatus`, `parseWorktrees`, `OPERATION_MARKS`, `readOperation`, `readDiff`, `isStaged`, `isUnstaged`, `isConflict`, `CONFLICT_PAIRS`, `hasConflictMarkers`, `SYSTEM`, `generateMessage` (com `readStaged`, `buildPrompt` e `cleanMessage` testáveis sem engine), as operações (decisão 3), `MAX_BRANCHES` (8), `MAX_DIFF_LINES` (400) e `MAX_PROMPT_DIFF` (14000) |
| `repo.ts` | atoms `view` e `repo`, `EMPTY_VIEW`, `EMPTY_REPO`, `REFRESH_MS`, `MAX_ENTRIES`, `listEntries`, `refresh`/`refreshOnce` (com `refreshing`/`isRefreshAgain` privados), `patch`, `busy`, `fail` |
| `mode.ts` | `PANE`, `TITLE`, `PLUGIN`, `modeAtom`, `closedAtom`, `FIELDS`, `MODE_POLL_MS`, `insertField`/`wasFocused`/`modeNow`/`modePath` (privados, com `startMode`, `endMode`, `beatMode`, `setInsertField`, `currentInsertField`, `readMode` e `readClosed` exportados), `writeMode`, `setMode`, `syncMode`, `focusOn`, `focusField`, `openPane`, `showTab`, `closePane` |
| `helix.ts` | `openHelix` |
| `pane/context.tsx` | o tipo `PaneCtx`, `makeCtx` (decisão 2), `statusColor` e `statusMark` (usados por Arquivos, Diffs e Git), e `sel`, `empty` e `noRepo`, que o `makeCtx` constrói e várias partes usam (por isso `.tsx`; na implementação, `empty` e `noRepo` ficaram aqui e não em `chrome.tsx`) |
| `pane/cursor.ts` | `cursorOf`, `moveTo` (põe o cursor numa linha e rola até ela), `move`, `topOrEnd`, `open`, `back`, `hasBack`, `cursorFile` e `commonKeys` (as teclas comuns da legenda) |
| `pane/filter.tsx` | `holds`, `openFilter`, `visibleKeys`, `applyFilter`, `filterLine` |
| `pane/files.tsx`, `pane/diff.tsx`, `pane/trees.tsx` | uma aba cada. A parte de UI do `addWorktree` vai para `trees.tsx` |
| `pane/git.tsx` | a aba Git: stage/unstage, mensagem, commit, push, fetch, pull, merge de branches, `syncBox` e `row`, com `draft` como estado privado (`getDraft`/`setDraft`) |
| `pane/conflicts.tsx` | a faixa da operação interrompida (continuar/abortar), `conflictRow`, `keep`, `resolved` e `toldConflicts`, usados pela `pane/git.tsx` |
| `pane/chrome.tsx` | cabeçalho, ajuda, legenda, `armedKeys` e as teclas-armadilha |
| `register.tsx` | os `on(...)` (incluindo o desenho do `AbovePrompt` e da `StatusLine`), os atoms `overview` e `theme`, `THEME_MS`, `followTheme`, `refreshOverview` e a composição do Pane |

O que fica no `register.tsx` soma umas 240 linhas de `on(...)`, 50 de tema e visão geral e 60 da composição do Pane: cabe nas 400. Se passar, o desenho do `AbovePrompt` e da `StatusLine` vai para `pane/chrome.tsx`, porque é o pedaço mais destacável.

`pane/filter.tsx` existe porque Arquivos e Diffs compartilham o filtro: sem ele, um arquivo de aba teria de importar o outro. `pane/conflicts.tsx` existe porque a `gitTab` sozinha tem umas 440 linhas, no limite das 450.

*Alternativa considerada*: um módulo `state.ts` com todos os atoms. Rejeitada porque `modeAtom` e `closedAtom` só têm sentido junto das funções de modo, e separar dados e funções criaria o ciclo `state ↔ mode`.

`mode.ts` importa `repo.ts` porque `syncMode` lê e limpa o `view`, e `showTab` chama `patch`. `repo.ts` nunca importa `mode.ts`. `openPane` e `closePane` só precisam de `closedAtom`, que mora no próprio `mode.ts`.

### 2. Contexto do render em vez de closure

O `ui.render` do Pane cria, a cada desenho, um `PaneCtx` com:

- os elementos (`Box`, `Text`, `Button`, `Input`, `Code`), `chosen` (view), `state` (repo), `info` (overview), `width`, `mode`, `isFocused`, `showHelp` e `byPath`;
- os registradores `act(key, press)` e `tabKey(id, hotkey, label, press)`, que escrevem nas listas `acts` e `tabKeys` do próprio contexto;
- `hk` (a tecla, só em CODE), `sel` (o `❯` do cursor), `empty`, `noRepo`, `enter`, `backToCode` e `setTab`, construídos por `makeCtx` com o mesmo corpo que têm hoje no closure;
- `refreshAll`, a função que o botão de atualizar chama (`refresh` do repo mais `refreshOverview`), e `info`, o valor do atom `overview` que o próprio `ui.render` do Pane lê (`await read($, overview)`), como hoje, no `register.tsx`, antes de chamar `makeCtx`. Os atoms `overview` e `theme` nunca saem do `register.tsx`, e nenhum `pane/*` os importa nem importa o `register.tsx`.

Cada aba é uma função declarada `filesTab($, ctx)`, `gitTab($, ctx)` e assim por diante (decisão 0), que devolve a árvore e registra linhas e teclas por meio do `ctx`. A aba Projeto continua com `drawProjectTab({ Box, Text, empty }, ctx.info, ctx.width)`. O `register.tsx` mantém a ordem de hoje: `makeCtx` → corpo da aba → mapa de teclas → ajuda → legenda → moldura.

*Por quê*: é o padrão do `project/tab.tsx`, ampliado. As listas de registro ficam explícitas, e a ordem corpo → legenda continua num lugar só (o `register.tsx`).

*Alternativas*:
- Cada aba devolver `{ tree, rows, keys }`: mais puro, mas obriga a reescrever todos os `onPress={act(...)}` das abas, e é aí que mora o risco.
- Manter tudo no closure e só mover trechos: não resolve o problema 1.

Só entra no `PaneCtx` o que pelo menos duas partes usam. O que é de uma aba fica nela.

### 3. Operações git com executor injetável

`type Git = (args: readonly string[], timeoutMs?: number) => Promise<Ran>`. `gitIn($, root)` cria o executor real a partir de `run`, cujo timeout padrão é de 20 s. `readOperation(git, exists)` e `readDiff(git, change, path)` passam a receber o executor e um `exists(path)`. Na mesma tarefa em que mudam de assinatura, o `refreshOnce` e o `toldConflicts`, que os chamam, passam a entregar os reais (`gitIn($, root)` e `p => $.fs.exists(p)`).

**Inventário da 0.8.0** (argv depois de `git`, e timeout). É a referência dos testes da tarefa 2.6, copiada do código antes da extração:

| Operação | argv | timeout |
|---|---|---|
| `stage` | `add -- <path>` | padrão |
| `unstage` | `restore --staged -- <path>` | padrão |
| `stageAll` | `add -A` | padrão |
| `unstageAll` | `restore --staged -- .` | padrão |
| `commit` | `commit -m <msg>` | 60000 |
| `push` | `push` com upstream; `push -u origin <branch>` sem | 120000 |
| `fetchAll` | `fetch --all --prune` | 120000 |
| `pull` | `pull --no-rebase --no-edit` | 120000 |
| `merge` | `merge --no-edit <branch>` | 120000 |
| `proceed` | `commit --no-edit` no merge; `-c core.editor=true <op> --continue` nos outros | 120000 |
| `abort` | `<op> --abort` | 60000 |
| `keepSide` | `rm --quiet -- <path>` se o lado apagou; senão `checkout --<side> -- <path>` e depois `add -- <path>` | padrão |
| `markResolved` | `add -A -- <path>` | padrão |
| `addWorktree` | `check-ref-format --branch <b>`; `show-ref --verify --quiet refs/heads/<b>`; `worktree add <alvo> <b>` (existe) ou `worktree add -b <b> <alvo>` (nova); alvo = `<principal>-<b com / trocado por ->` | padrão, padrão, 120000 |
| `removeWorktree` | `worktree remove <path>` | 60000 |
| `readOperation` | `rev-parse --git-path MERGE_HEAD --git-path rebase-merge --git-path rebase-apply --git-path CHERRY_PICK_HEAD --git-path REVERT_HEAD` | padrão |
| `readDiff` | `diff --no-color --no-index -- /dev/null <path>` (novo); `diff --no-color HEAD -- <path>` | padrão |
| `generateMessage` | `diff --cached --stat`; `diff --cached --no-color` | padrão |

As operações devolvem `Ran`, exceto:

- `keepSide` devolve `{ step: 'rm' | 'checkout' | 'add', ran }` do passo que falhou, ou do último passo quando tudo deu certo. O chamador mantém os toasts de hoje: `git checkout: …` para falha no `rm` ou no `checkout`, `git add: …` para falha no `add`. Hoje o `rm` que falha também é avisado como `git checkout`, e isso fica igual.
- `addWorktree` devolve `{ kind: 'invalid' }`, `{ kind: 'failed', ran }` ou `{ kind: 'done', target }`.

Toast, `busy`, `armed` (os dois toques), `toldConflicts` e a releitura continuam nos `pane/*`.

*Por quê*: o `$` do teste não é um engine (ver Context), então só uma função que não pede `$` é testável direto. O inventário acima, tirado da 0.8.0 antes da extração, impede que o teste seja escrito contra uma versão nova já errada.

*Alternativa*: testar as operações só pelo painel montado, como os testes de hoje. Continua possível e os 26 testes seguem fazendo isso, mas cada caso novo custaria um painel inteiro e um `process.run` com `if` por comando.

`generateMessage` precisa de `$.model`, então continua recebendo `Engine` (e mostrando o toast de falha com `ICON.warn`). O que dá para testar sai em funções sem engine:
- `readStaged(git)`: roda os dois `diff --cached` do inventário e devolve `{ stat, diff }`;
- `buildPrompt(stat, diff)`: corta em `MAX_PROMPT_DIFF` e acrescenta `[diff cortado]`;
- `cleanMessage(text)`: tira as cercas de código e as linhas de `Co-Authored-By`.

### 4. Tabela única das abas

`tabs.ts` exporta:

```
TABS = [
  { tab: 'files',   label: 'Arquivos', action: 'app:toggleDiffNoiseFilter', chord: 'ctrl+x 1' },
  { tab: 'diff',    label: 'Diffs',    action: 'app:toggleDiffPreSession',  chord: 'ctrl+x 2' },
  { tab: 'trees',   label: 'Trees',    action: 'app:cycleDiffBase',         chord: 'ctrl+x 3' },
  { tab: 'git',     label: 'Git',      action: 'app:toggleReplTab',         chord: 'ctrl+x 4' },
  { tab: 'project', label: 'Projeto',  action: 'modelPicker:decreaseEffort', chord: 'ctrl+x 8' },
]
ENTER_ACTION = 'diff:previousSource'
ENTER_CHORD  = 'ctrl+x 0'
```

O `AbovePrompt`, a linha de abas, o cabeçalho (botão da marca), a linha `1-5` da ajuda, as linhas "Pelo prompt" e a legenda de NORMAL passam a ler daqui.

As linhas da ajuda ainda sem asserção ganham testes de caracterização **antes** da extração, escritos contra a 0.8.0 com o texto exato de hoje:
- `1-5` → `Arquivos · Diffs · Trees · Git · Projeto`;
- `ctrl+x 0` → `entra no CODE`;
- `ctrl+x 1-4` → `Arquivos · Diffs · Trees · Git (a aba à mostra entra no CODE)`;
- `ctrl+x 8` → `Projeto`.

Assim, um texto derivado que mude na extração faz o teste falhar.

`tests/tabs.test.tsx` também importa o `keybindings.example.json` e confere o par `chord` → `action` de cada entrada de `bindings[0].bindings` contra `TABS` mais `ENTER_CHORD`/`ENTER_ACTION`, nos dois sentidos (mesmo conjunto de chaves). Hoje os dois batem (ver Context), então o teste nasce verde. O JSON não muda nesta change. Se um dia divergirem, o teste falha e quem mudou decide qual dos dois corrigir.

Se o loader de testes recusar o import de JSON, o teste fica só com a conferência entre `AbovePrompt` e Pane (mesmas ações, mesma ordem), e isso é anotado no `baseline.txt`. O critério do INTENT ("a tabela existe num só lugar do código") continua cumprido, porque ele é sobre o código e é verificado pelo `grep` da tarefa 2.3. A conferência do JSON é uma rede a mais, não um critério.

### 5. Ordem dos passos

Do menos acoplado para o mais acoplado, com a suíte rodando ao fim de cada passo:

1. Testes de caracterização (ajuda das abas). Depois, extrair `icons.ts`, `paths.ts`, `version.ts`, `tabs.ts` e `git.ts`, só funções e constantes, sem mexer no render além dos imports e das chamadas.
2. Extrair `repo.ts`.
3. Extrair `mode.ts` e `helix.ts`.
4. Criar `pane/context.ts`, `pane/cursor.ts` e `pane/filter.tsx`.
5. Extrair as abas uma por vez: Arquivos, Diffs, Trees, conflitos e por último Git.
6. Extrair `pane/chrome.tsx`.

Cada passo vira um commit no branch `split-register` do ec-ide, e os artefatos da change (`openspec/changes/split-ide-register/`, com o `baseline.txt`) vão no mesmo repositório.

**Regra de tamanho**: ao fim de cada extração, `wc -l` no arquivo novo. Um arquivo acima de 450 linhas é dividido no mesmo passo, pelo bloco mais destacável, e a divisão é anotada no `baseline.txt`. O limite não se relaxa.

### 6. Comentários

Os comentários vão junto com o código. Os que ficaram velhos são corrigidos na passagem, por exemplo "where project-glance reads it" no `writeMode` e "the project-glance band" no `StatusLine`. Nenhum código muda por causa disso.

## Risks / Trade-offs

- **[Ordem de registro quebrada]** Se a legenda ou a ajuda for desenhada antes do corpo, `acts` e `tabKeys` chegam vazias, e a legenda perde teclas. → O `register.tsx` mantém a ordem explícita com um comentário. Os testes "each tab draws (and arms) only its keys" e "CODE in Git: tab keys first…" pegam o erro.
- **[Estado de módulo duplicado]** Um módulo que guarde uma cópia de `insertField` em vez de chamar `mode.ts` diverge. → Variáveis privadas com funções de acesso, e nenhuma exportada como `let`.
- **[Ciclo de imports]** Um ciclo faria um import chegar `undefined` na carga. → Direção fixa (Goals), `refreshAll` entregue pelo contexto, e a tarefa de verificação confere os imports com `grep`.
- **[argv ou timeout trocado na extração]** → O inventário da decisão 3, tirado da 0.8.0, é a referência de `git.test.ts`.
- **[Comportamento sem teste]** Ficam sem teste automático:
  - o ritmo dos relógios;
  - o texto dos toasts;
  - o `toldConflicts`;
  - o fallback do Helix sem herdr (`xdg-terminal-exec`);
  - o `/reload-plugins` com o painel aberto.

  → A conferência manual da tarefa 8.4 cobre cada um desses itens contra a 0.8.0, item por item, com o resultado anotado. As constantes de tempo só mudam de arquivo, e a 8.1 confere os valores por `grep`.
- **[Recarga do módulo]** Um release recarrega o plugin. O estado de módulo zera como hoje, inclusive o `draft` (ver Non-Goals), e os atoms continuam com as mesmas chaves e `shape`. → A 8.4 inclui um `/reload-plugins` com o painel em INSERT.
- **[`main` avança durante o branch]** → Antes da 9.1, rebase do `split-register` sobre a `main` e a suíte de novo. Um conflito em `register.tsx` é resolvido reaplicando a mudança da `main` no módulo novo correspondente.
- **[Custo]** Criar o `PaneCtx` a cada render é um objeto e algumas funções a mais por desenho, o mesmo que o closure já cria hoje.

## Migration Plan

1. Trabalhar no branch `split-register` do repositório ec-ide, com um commit por passo da decisão 5.
2. Ao fim: `claude plugin validate mods/ec-ide`, a suíte e a conferência manual (tarefa 8.4).
3. Com aprovação da pessoa: rebase sobre a `main` se ela avançou, merge e `scripts/release.sh ec-ide patch -m "…"` (0.8.1). O script aceita `-m`, conforme o README da raiz.
4. **Rollback**: `git revert` do merge e um novo release patch. Ou, numa máquina só, reinstalar a tag `ec-ide-v0.8.0`. Nenhum dado guardado muda de formato, então voltar não perde estado.
