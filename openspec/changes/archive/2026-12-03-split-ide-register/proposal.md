# Proposal

## Why

O `mods/ec-ide/hooks/register.tsx` tem 1965 linhas, e o handler `ui.render` do Pane ocupa cerca de 1300 delas num único closure. Ali dentro estão o cabeçalho, o cursor, o filtro, as quatro abas, o mapa de teclas, a ajuda, o rodapé e até as operações git. Por isso:

- qualquer mudança numa aba exige entender o arquivo inteiro;
- as operações git só são testáveis montando o painel;
- a tabela aba → ação de keybinding está duplicada e pode quebrar um `ctrl+x` sem aviso;
- o estado mutável do módulo fica espalhado.

O mod cresceu rápido (aba Projeto, conflitos, merge, filtro), e as próximas adições vão piorar isso se nada mudar agora.

## What Changes

- **Tabela única das abas**: um módulo define, para cada aba, o id, o rótulo, a ação do Claude Code que o `ctrl+x <n>` aciona e o atalho mostrado na ajuda. O `AbovePrompt`, a linha de abas do Pane e a seção "Pelo prompt" da ajuda passam a ler dele.
- **Git fora do render**: as chamadas a `git` e os parsers (`parseStatus`, `parseWorktrees`, `readOperation`, `readDiff`), a geração da mensagem de commit e as operações da aba Git e da aba Trees vão para um módulo próprio. As operações são funções que recebem um executor de git injetável e devolvem o resultado do git, sem toast nem atom. Assim, ficam testáveis com um executor falso.
- **Leitura do repositório** (`refresh`, `refreshOnce`, `listEntries`) e as escritas no atom `view` (`patch`, `busy`, `fail`) vão para um módulo de estado, junto com a fila de refresh (`refreshing`, `isRefreshAgain`).
- **Modo NORMAL/CODE/INSERT** num módulo próprio, dono de `insertField`, `wasFocused`, `modeNow` e `modePath`, com `writeMode`, `setMode`, `syncMode`, `focusOn` e `focusField`. A abertura e o fechamento do painel (`openPane`, `closePane`, `showTab`) ficam com ele, porque chamam `syncMode`.
- **Painel em partes**: o cursor (registro das linhas, `j`/`k`/`g`/`l`/`h`), cada aba (Arquivos, Diffs, Trees, Git), o filtro e a moldura (cabeçalho, ajuda, rodapé com as teclas-armadilha) viram arquivos em `hooks/pane/`, com os conflitos e a operação interrompida num arquivo à parte da aba Git, que sozinha passaria do limite de tamanho. Eles seguem o padrão do `project/tab.tsx`: recebem os elementos da superfície e um contexto do render, e devolvem a árvore.
- **Helix** (`openHelix`) num módulo próprio, e a leitura da versão do manifesto (`readVersion`, com o `versionRead`) em outro.
- O `register.tsx` fica só com os `on(...)` e a composição do Pane.
- **Testes novos**: parsers e operações git com executor falso, e a tabela única das abas conferida contra o que o `AbovePrompt` e o Pane desenham.
- Nenhuma mudança de comportamento, texto, tecla, layout, atom ou comando. Nada **BREAKING**.

## Capabilities

### New Capabilities

Nenhuma.

### Modified Capabilities

Nenhuma. É uma refatoração interna e o comportamento descrito em `mod-pane-layout`, `mod-modal-keyboard`, `mod-naming` e `project-overview` não muda. A change declara `skip_specs: true`.

## Impact

- **Código**: `mods/ec-ide/hooks/register.tsx`, que encolhe para menos de 400 linhas. Arquivos novos em `mods/ec-ide/hooks/`:
  - `icons.ts`, `paths.ts`, `version.ts`, `tabs.ts`, `git.ts`, `repo.ts`, `mode.ts`, `helix.ts`;
  - `pane/context.ts`, `pane/cursor.ts`, `pane/filter.tsx`, `pane/files.tsx`, `pane/diff.tsx`, `pane/trees.tsx`, `pane/git.tsx`, `pane/conflicts.tsx`, `pane/chrome.tsx`.

  O mapa completo está no design.md, decisão 1.
- **Tipos**: `mods/ec-ide/types/index.d.ts` não muda. `Ran` e `Git` moram em `git.ts`, e `PaneCtx` mora em `pane/context.ts`.
- **Testes**: os três arquivos de hoje (`modal`, `pane`, `project`, 26 testes) não mudam. Entram `tests/git.test.ts` e `tests/tabs.test.tsx`.
- **Documentação**: uma seção "Código" no `mods/ec-ide/README.md`, com o mapa dos módulos.
- **Sem impacto**:
  - `ui-kit.ts` (cópia conferida no ec-spec), `make-colors.js`, `omarchy-theme.ts` e `project/*`, salvo import;
  - os scripts do repositório e o `keybindings.example.json`;
  - as chaves e o `shape` dos atoms;
  - o mod ec-spec.
- **Publicação**: um release `patch` do ec-ide (0.8.1) ao fim, com aprovação da pessoa.
