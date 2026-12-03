# Tasks

Tudo roda na raiz do repositório ec-ide, no branch `split-register`.

**Suíte verde**, como aparece nas tarefas, quer dizer três coisas:

1. `names=$(mktemp)`, depois `claude plugin test mods/ec-ide | grep '^(pass)' | sed 's/ \[.*//' | sort > "$names"`, depois `comm -23 <(grep '^(pass)' openspec/changes/split-ide-register/baseline.txt | sort) "$names"` não imprime nada, ou seja, todo nome da linha de base continua passando;
2. a saída do teste mostra `0 fail`;
3. `git diff main -- mods/ec-ide/tests/modal.test.tsx mods/ec-ide/tests/pane.test.tsx mods/ec-ide/tests/project.test.tsx` não imprime nada.

Cada tarefa que mexe em código termina com a suíte verde e um commit.

## 1. Linha de base

- [x] 1.1 Criar o branch `split-register` a partir da `main` do ec-ide (0.8.0) e commitar nele a pasta `openspec/`, com esta change. Rodar `claude plugin test mods/ec-ide` e gravar as linhas `(pass) …` sem o tempo (`grep '^(pass)' | sed 's/ \[.*//'`) em `openspec/changes/split-ide-register/baseline.txt`, mais o resultado de `wc -l mods/ec-ide/hooks/register.tsx`. Medido em 2026-12-03: 26 testes, 1965 linhas; vale o que for medido. Verificar que o arquivo tem 26 linhas `(pass)` e que a saída mostrou `0 fail`

## 2. Folhas: ícones, caminhos, versão, abas e git

- [x] 2.1 Criar `tests/tabs.test.tsx` com os testes de caracterização da ajuda (design, decisão 4), contra o código da 0.8.0 ainda sem mudança: montar o painel em CODE, abrir a ajuda com `0` e conferir o texto exato das linhas `1-5`, `ctrl+x 0`, `ctrl+x 1-4` e `ctrl+x 8`. Conferir também a lista ordenada das ações dos botões invisíveis do `AbovePrompt` com o painel aberto (`diff:previousSource`, depois as cinco ações das abas na ordem Arquivos, Diffs, Trees, Git, Projeto), escrita como literal. Verificar que passam antes de qualquer extração, e acrescentar os nomes ao `baseline.txt`
- [x] 2.2 Mover `ICON` e `FILE_ICONS` para `hooks/icons.ts`, `basename`, `dirname`, `join`, `shellQuote` e `firstLine` para `hooks/paths.ts`, e `readVersion` com `versionRead` para `hooks/version.ts`, importando-os no `register.tsx`. Verificar `claude plugin validate mods/ec-ide` sem erros e suíte verde
- [x] 2.3 Criar `hooks/tabs.ts` com `TABS`, `ENTER_ACTION` e `ENTER_CHORD` (design, decisão 4). Fazer o `AbovePrompt`, a linha de abas, o botão da marca, a linha `1-5` da ajuda, as linhas "Pelo prompt" e a legenda de NORMAL lerem dali, e apagar do `register.tsx` as duas listas aba → ação e os textos soltos. Verificar com `grep -rl "app:toggleDiffNoiseFilter" mods/ec-ide/hooks`, que só pode listar `tabs.ts`, e suíte verde, incluindo os testes da 2.1
- [x] 2.4 Acrescentar a `tests/tabs.test.tsx`:
  - a conferência do `keybindings.example.json` contra `TABS`, `ENTER_CHORD` e `ENTER_ACTION`, nos dois sentidos;
  - a conferência de que os botões invisíveis do `AbovePrompt` (painel aberto) têm as ações de `TABS`, na mesma ordem. Esta complementa o literal da 2.1: aquele prova que nada mudou, esta prova que a fonte é `TABS`.

  Se o import de JSON for recusado, ficar só com a segunda conferência e anotar isso no `baseline.txt`. Verificar que passam. Depois, conferir que falham trocando uma ação em `tabs.ts` com `sed -i 's/app:cycleDiffBase/app:x/' mods/ec-ide/hooks/tabs.ts` e rodando o teste, e desfazer com `git checkout mods/ec-ide/hooks/tabs.ts`
- [x] 2.5 Mover para `hooks/git.ts`, sem mudar a lógica:
  - `Ran`, `run`, o tipo `Git` com `gitIn`;
  - `parseStatus`, `parseWorktrees`, `OPERATION_MARKS`;
  - `isStaged`, `isUnstaged`, `isConflict`, `CONFLICT_PAIRS` e `hasConflictMarkers`, que é a regex `/^(<{7}|>{7})( |$)/m` de hoje;
  - `SYSTEM` e `generateMessage`, que passa a usar `readStaged(git)`, `buildPrompt` e `cleanMessage`, testáveis sem engine;
  - `MAX_BRANCHES`, `MAX_DIFF_LINES` e `MAX_PROMPT_DIFF`.

  Na mesma tarefa, `readOperation(git, exists)` e `readDiff(git, change, path)` ganham os executores injetáveis, e o `refreshOnce` e o `toldConflicts`, que os chamam, passam a entregar os reais. Verificar com `grep -n "^import" mods/ec-ide/hooks/git.ts`, que só pode listar `claude-code`, `../types`, `./paths.js` e `./icons.js`, e suíte verde
- [x] 2.6 Criar `tests/git.test.ts` para o que a 2.5 moveu, com executor falso (registra os argv e o timeout e devolve saídas prontas), conferindo os argv contra o inventário da decisão 3 do design:
  - `parseStatus`: ahead/behind, `No commits yet`, HEAD solto e rename com caminho de origem;
  - `parseWorktrees`: principal, bare e HEAD solto;
  - `readOperation` para cada marca, e o caminho relativo juntado à raiz;
  - `readDiff` cortado em 400 linhas, e o arquivo novo com `--no-index`;
  - `hasConflictMarkers`;
  - `readStaged(git)`, que devolve `{ stat, diff }` com os argv `diff --cached --stat` e `diff --cached --no-color` e é usado por `generateMessage`;
  - `buildPrompt` cortado;
  - `cleanMessage` sem cercas e sem `Co-Authored-By`.

  Verificar que todos passam e acrescentar os nomes ao `baseline.txt`
- [x] 2.7 Primeiro, acrescentar a `tests/git.test.ts` os casos das operações, com argv e timeout copiados do inventário: as 15 operações, mais `push` com e sem upstream, `proceed` no merge e no rebase, `keepSide` com o lado apagado, sem ele e com o `checkout` falhando, e `addWorktree` com nome inválido, branch existente e branch nova. Depois, acrescentar a `hooks/git.ts` as operações `stage`, `unstage`, `stageAll`, `unstageAll`, `commit`, `push`, `fetchAll`, `pull`, `merge`, `proceed`, `abort`, `keepSide`, `markResolved`, `addWorktree` e `removeWorktree`, e trocar as chamadas inline do render por elas, mantendo toast, `busy`, `armed` e `toldConflicts` onde estão e os textos dos toasts iguais. O commit só sai com tudo verde. Verificar com `tests/git.test.ts` inteiro passando, suíte verde e `grep -nE "\['(add|commit|merge|checkout|push|pull|fetch|rm|worktree|restore)'" mods/ec-ide/hooks/register.tsx` sem resultado
- [x] 2.8 Acrescentar ao `mods/ec-ide/README.md` uma seção curta "Código", com o mapa dos módulos criados até aqui (uma linha cada) e a regra de direção dos imports. Verificar que cada caminho citado existe (`ls`)

## 3. Estado do repositório

- [x] 3.1 Mover para `hooks/repo.ts`:
  - os atoms `view` e `repo`, com as mesmas chaves e `shape`;
  - `EMPTY_VIEW`, `EMPTY_REPO`, `REFRESH_MS` e `MAX_ENTRIES`;
  - `listEntries`;
  - `refresh`/`refreshOnce`, com `refreshing` e `isRefreshAgain` privados;
  - `patch`, `busy` e `fail`.

  Verificar com:
  - suíte verde;
  - `grep -n "shape:" mods/ec-ide/hooks/repo.ts`, que deve mostrar `view` e `repo` com as tags que o `register.tsx` tinha na `main` (`git show main:mods/ec-ide/hooks/register.tsx | grep -n "shape:"`);
  - `grep -n "import" mods/ec-ide/hooks/repo.ts`, sem `mode`, `pane` nem `helix`.
- [x] 3.2 Atualizar a seção "Código" do README com `repo.ts`; verificar que o caminho existe

## 4. Modo e Helix

- [x] 4.1 Mover para `hooks/mode.ts`:
  - `PLUGIN`, `PANE`, `TITLE`, `modeAtom`, `closedAtom`, `FIELDS` e `MODE_POLL_MS`;
  - as variáveis `insertField`, `wasFocused`, `modeNow` e `modePath`, privadas, com `startMode`, `endMode`, `beatMode`, `setInsertField`, `currentInsertField`, `readMode` e `readClosed` exportados;
  - `writeMode`, `setMode`, `syncMode`, `focusOn`, `focusField`, `openPane`, `showTab` e `closePane`.

  Corrigir os comentários que ainda citam o project-glance, no `writeMode` e no `StatusLine`. Verificar com:
  - suíte verde, em especial "the status line shows only the mode, and ec-ide.mode follows it" e "- closes the pane…";
  - `grep -n "^let " mods/ec-ide/hooks/register.tsx`, que só deve achar `draft`, porque ele sai na 6.5;
  - `grep -n "export let" mods/ec-ide/hooks/*.ts`, sem resultado.
- [x] 4.2 Mover `openHelix` para `hooks/helix.ts`; verificar com suíte verde, em especial "the pane browses, stages, and opens Helix in a zoomed herdr pane"
- [x] 4.3 Atualizar a seção "Código" do README com `mode.ts`, `helix.ts` e `version.ts`; verificar que os caminhos existem

## 5. Contexto do painel, cursor e filtro

- [x] 5.1 Criar `hooks/pane/context.ts` com o tipo `PaneCtx`, `makeCtx(...)`, `statusColor` e `statusMark`, nos campos da decisão 2 do design: `hk`, `sel`, `enter`, `backToCode` e `setTab` com o mesmo corpo de hoje, mais `refreshAll` entregue pelo `register.tsx`. Fazer o render do Pane criar o contexto e as abas, ainda no `register.tsx`, lerem dele. Verificar com suíte verde e `wc -l mods/ec-ide/hooks/pane/context.ts` até 450
- [x] 5.2 Mover o cursor (`cursorOf`, `moveTo`, `move`, `topOrEnd`, `open`, `back`, `hasBack`) para `hooks/pane/cursor.ts`, como funções de `PaneCtx`; verificar com suíte verde, em especial "abort: z, z…", "merge: l, l…" e "nosso by the cursor: l, l"
- [x] 5.3 Mover o filtro (`holds`, `openFilter`, `visibleKeys`, `applyFilter`, `filterLine`) para `hooks/pane/filter.tsx`; verificar com suíte verde, em especial "the Files filter…" e "the Diffs filter goes by path"

## 6. Abas em arquivos próprios

- [x] 6.1 Mover `filesTab` para `hooks/pane/files.tsx`; verificar com suíte verde
- [x] 6.2 Mover `diffTab` para `hooks/pane/diff.tsx`; verificar com suíte verde, em especial "the Diffs filter goes by path"
- [x] 6.3 Mover `treesTab` e a parte de UI do `addWorktree` (`busy`, toast, `backToCode`) para `hooks/pane/trees.tsx`, usando `addWorktree`/`removeWorktree` de `git.ts`. Verificar com suíte verde, em especial "remove worktree: z, z" e "c out of the Git tab commits nothing; z on the main worktree asks nothing"
- [x] 6.4 Mover a faixa da operação interrompida (continuar e abortar), `conflictRow`, `keep`, `resolved` e `toldConflicts` para `hooks/pane/conflicts.tsx`, ainda chamados pela `gitTab`. Verificar com suíte verde, em especial "abort: z, z…" e "nosso by the cursor: l, l"
- [x] 6.5 Mover `gitTab` para `hooks/pane/git.tsx`, com `draft` como estado privado do módulo (`getDraft`/`setDraft`). Verificar com suíte verde, `grep -n "draft" mods/ec-ide/hooks/register.tsx` sem resultado e `wc -l mods/ec-ide/hooks/pane/git.tsx mods/ec-ide/hooks/pane/conflicts.tsx`, cada um até 450. Um arquivo acima disso é dividido nesta mesma tarefa (design, decisão 5)
- [x] 6.6 Atualizar a seção "Código" do README com `pane/`; verificar que os caminhos existem

## 7. Moldura do painel

- [x] 7.1 Mover o cabeçalho, a ajuda, a legenda (com as teclas-armadilha e `armedKeys`), o `empty` e o `noRepo` para `hooks/pane/chrome.tsx`, deixando no `register.tsx` só a sequência `makeCtx` → corpo da aba → teclas → ajuda → legenda → moldura (dock ou inline), com um comentário sobre a ordem. Verificar com suíte verde, em especial "NORMAL: header rule…", "CODE in Git…", "each tab draws (and arms) only its keys", "0 opens the grouped help…" e os testes da 2.1. Conferir também `wc -l mods/ec-ide/hooks/register.tsx`: acima de 400, mover o desenho do `AbovePrompt` e da `StatusLine` para `pane/chrome.tsx` nesta tarefa

## 8. Verificação de conjunto

- [x] 8.1 Conferir a estrutura e anotar os números no `baseline.txt`:
  - `wc -l mods/ec-ide/hooks/register.tsx` abaixo de 400;
  - `wc -l` nos arquivos novos de `mods/ec-ide/hooks/` e `hooks/pane/`, nenhum acima de 450 (`make-colors.js` fica de fora);
  - `grep -rn "register" mods/ec-ide/hooks --include=*.ts --include=*.tsx | grep import`, sem resultado;
  - `grep -n "^let " mods/ec-ide/hooks/register.tsx`, sem resultado;
  - `grep -n "import" mods/ec-ide/hooks/repo.ts mods/ec-ide/hooks/git.ts mods/ec-ide/hooks/tabs.ts`, sem `mode`, `pane` nem `helix`;
  - `grep -rn "REFRESH_MS = \|MODE_POLL_MS = \|THEME_MS = \|MODE_BEAT_MS\b" mods/ec-ide/hooks`, mostrando 6000, 1000 e 2000 como na `main`.
- [x] 8.2 Conferir que nada fora do escopo mudou: `git diff main --stat -- mods/ec-ide/hooks/ui-kit.ts mods/ec-ide/hooks/make-colors.js mods/ec-ide/hooks/omarchy-theme.ts mods/ec-ide/types mods/ec-ide/keybindings.example.json scripts` sem saída, e `git diff main --stat -- mods/ec-ide/hooks/project` só com linhas de import
- [x] 8.3 `claude plugin validate mods/ec-ide` sem erros e suíte verde, com os nomes de `git.test.ts` e `tabs.test.tsx` também passando
- [ ] 8.4 Abrir `claude --settings '{"enabledPlugins":{"ec-ide@ec-ide":false}}' --plugin-dir ~/Projects/claude-mods/ec-ide/mods/ec-ide` num repositório de teste e, noutro terminal, a 0.8.0 instalada no mesmo repositório. Conferir cada item lado a lado e anotar `ok` ou a diferença no `baseline.txt`, numa seção "Conferência manual". "Igual" quer dizer mesmo texto, mesma cor, mesma ordem de teclas e mesmo toast:
  - **Pelo prompt**: `ctrl+x 0`, `1`–`4` e `8`; régua e status line em NORMAL, CODE e INSERT.
  - **Arquivos**: entrar e sair de pasta (`l`/`h`), filtro `f`, `e` abre o Helix no herdr; fora do herdr, o `xdg-terminal-exec`.
  - **Diffs**: abrir um diff, voltar com `h`, filtro.
  - **Trees**: `n` cria uma worktree com nome válido e com nome inválido (toast), `z`, `z` remove.
  - **Git**:
    - `l` stage e unstage, `a`, `u`;
    - `m` gera a mensagem, `c` commita, `s` push num remoto de teste, com e sem upstream;
    - `t` fetch e `p` pull sem upstream (toast);
    - merge de um branch que conflita: faixa, `nosso`/`deles`, `resolvido` com e sem marcadores, `o` continua e `z`, `z` aborta.
  - **Projeto**: a aba e o `/ec-projeto`.
  - **Moldura**: `0` ajuda, `-` recolhe, a linha `[+]` reabre, `r` atualiza, `/ec-sidebar` fecha e abre.
  - **Reload**: `/reload-plugins` com o painel em INSERT na mensagem. O painel volta em NORMAL, com a aba, o cursor e o filtro guardados, como na 0.8.0.

## 9. Publicação

- [x] 9.1 Com aprovação da pessoa: se a `main` avançou, rebase do `split-register` sobre ela e suíte verde de novo. Depois, merge na `main` e `scripts/release.sh ec-ide patch -m "refactor(ec-ide): register.tsx dividido em módulos"` (0.8.1). Verificar com `claude plugin list`, que deve mostrar o ec-ide 0.8.1, e com `/reload-plugins` numa sessão, com o painel abrindo igual

## Workflow follow-up

- Arquivar a change (`openspec archive split-ide-register`) depois da 9.1. Ela declara `skip_specs: true`, então nenhuma spec muda.
