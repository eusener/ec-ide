---
change: split-ide-register
created: 2026-12-03
depends_on: []
---

# Intent: dividir o register.tsx do ec-ide em módulos

## Pedido original

> analise o projeto de me diga se faz sentido refatorar o projeto

Depois da análise, que apontou o `mods/ec-ide/hooks/register.tsx` (1965 linhas) como o único ponto que pedia refatoração e listou quatro problemas, a pessoa respondeu:

> sim faça uma spec para resolver todos os problemas

Os quatro problemas da análise:

1. O handler `ui.render` do Pane tem cerca de 1300 linhas num único closure: cabeçalho, cursor, filtro, as quatro abas (Arquivos, Diffs, Trees, Git), o mapa de teclas, a ajuda e o rodapé.
2. As operações git (stage, commit, push, pull, merge, conflitos, worktrees) estão definidas dentro do render, e por isso só dá para testá-las montando o painel inteiro.
3. A tabela aba → ação do keybinding aparece duas vezes (no `AbovePrompt` e no `TABS` do Pane). Se uma mudar e a outra não, o atalho quebra sem aviso.
4. O estado mutável do módulo (`insertField`, `modeNow`, `wasFocused`, `modePath`, `draft`, `refreshing`, `isRefreshAgain`) fica espalhado entre as funções de modo, o refresh e o render.

## Problema

Para mexer em qualquer aba do ec-ide, principalmente na Git, é preciso entender um arquivo de quase 2000 linhas em que tudo enxerga tudo. As operações git só são testáveis pelo painel montado. A duplicação da tabela de atalhos pode quebrar um `ctrl+x` sem que nenhum teste perceba. O mod continua crescendo (aba Projeto, conflitos, merge e filtro entraram há pouco), e cada adição piora isso.

## Objetivo

O `register.tsx` passa a só ligar eventos a módulos pequenos e coesos, um por assunto, sem que nada mude no que a pessoa vê ou faz no ec-ide.

## Fora de escopo

- Qualquer mudança de comportamento, texto, cor, tecla ou layout do painel, da linha acima do prompt, da status line ou do `/ec-sidebar` e `/ec-projeto`.
- `hooks/ui-kit.ts`: tem cópia conferida no ec-spec e não muda.
- `hooks/make-colors.js` (gerado), `hooks/omarchy-theme.ts`, `hooks/project/collect.ts` e `hooks/project/tab.tsx`, salvo ajuste de import.
- Os scripts do repositório (`release.sh`, `update.sh`, `install-keybindings.sh`, `check-ui-kit.sh`) e o `keybindings.example.json`.
- O mod ec-spec: código, skills, painel e specs dele.
- Chaves e formas (`shape`) dos atoms: continuam as mesmas, para que um reload não perca o estado guardado.

## Critérios de sucesso

- Os 26 testes de hoje passam sem mudar nenhuma asserção, depois de cada passo da refatoração. Os três arquivos de teste existentes (`modal`, `pane`, `project`) não mudam.
- Testes novos exercitam as operações git e a leitura do `git status` sem montar o painel.
- A tabela aba → rótulo → ação de keybinding existe num só lugar do código, e tanto o `AbovePrompt` quanto o Pane e a ajuda a usam.
- O estado mutável de módulo fica só dentro dos módulos donos dele (modo, refresh, rascunho da mensagem, versão lida), sem nenhum `let` de módulo no `register.tsx`.
- O `register.tsx` fica bem menor (meta: menos de 400 linhas) e nenhum módulo novo passa de 450 linhas.
- `claude plugin validate mods/ec-ide` passa, e uma sessão real com `--plugin-dir` funciona como a 0.8.0 nas cinco abas.

## Premissas e restrições

- O planejamento fica em `ec-ide/openspec/`, a raiz OpenSpec criada no próprio repositório em 2026-12-03 (a pessoa rodou `openspec init` durante a revisão). As changes anteriores do ec-ide, arquivadas no `ec-spec/openspec/`, ficam onde estão.
- O `mods/ec-ide/README.md` ganha uma seção curta "Código" com o mapa dos módulos. É o único texto de documentação que muda, e serve a quem for mexer no mod depois.
- O loader de plugins aceita módulos importados pelo `register.tsx` (como `project/collect.ts` e `project/tab.tsx` já fazem).
- Os testes dirigem o mod por `claude-code/testing`, com `$` e `on(...)` simulados. Conferido em 2026-12-03: um teste importa um módulo de `hooks/` direto, mas o `$` do teste é um driver, não um engine. Por isso o que se testa sem o painel são funções que não pedem `$`.
- A publicação (release) e o merge na `main` dependem da aprovação da pessoa.
