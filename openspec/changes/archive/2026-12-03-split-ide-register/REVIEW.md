---
change: split-ide-register
---

# Revisão elephant-goldfish

## Rodada 1 · 2026-12-03

Três goldfish (intenção, lacunas e riscos, executabilidade). Perguntas duplicadas entre as lentes foram juntas, com a severidade mais alta.

- [x] **[bloqueante]** (tasks.md 2.4/2.5, design.md decisão 3) `readOperation` e `readDiff` mudam de assinatura numa tarefa, e quem faz o `refreshOnce` passar os executores reais, e quando? Em 2.4 a suíte quebraria.
  - Elephant: procede. A mesma tarefa que muda a assinatura (agora 2.5) atualiza os chamadores (`refreshOnce` e `toldConflicts`) para entregar `gitIn($, root)` e `$.fs.exists`. Artefatos atualizados: `design.md` (decisão 3, primeiro parágrafo) e `tasks.md` (2.5).
- [x] **[importante]** (design.md Goals vs tasks.md 2.4) O que `git.ts` pode importar? O mapa dizia que importa `ui-kit.ts`, e a tarefa não listava o `ui-kit.ts`.
  - Elephant: `git.ts` não precisa do `ui-kit.ts`: só usa `ICON.warn` no toast do `generateMessage`, e isso vem de `icons.ts`. Artefato atualizado: `design.md` (Goals, com a lista exata de imports de `git.ts`).
- [x] **[importante]** (design.md decisão 1) `overview`, `theme` e `refreshOverview` ficam no `register.tsx`. Se um `pane/*` precisar deles, haveria ciclo.
  - Elephant: só o botão de atualizar (cabeçalho) precisa do `refreshOverview`, e a aba Projeto precisa do `overview`. O `register.tsx` entrega `refreshAll` e `info` no `PaneCtx`, e nenhum `pane/*` importa o `register.tsx`. A 8.1 confere com `grep`. Artefatos atualizados: `design.md` (decisão 2, Riscos) e `tasks.md` (5.1, 8.1).
- [x] **[importante]** (INTENT.md vs design.md/tasks.md) O INTENT exige nenhum `let` de módulo no `register.tsx`, mas o design aceitava `versionRead`.
  - Elephant: vale o INTENT. `readVersion` e `versionRead` vão para `hooks/version.ts`. Artefatos atualizados: `INTENT.md` (critério), `proposal.md`, `design.md` (decisão 1) e `tasks.md` (2.2, 4.1, 8.1).
- [x] **[importante]** (proposal.md Impact vs design.md/tasks.md) A lista de arquivos novos diverge (`icons.ts`, `paths.ts`, `pane/filter.tsx`), e `Ran` aparece em `types/index.d.ts` num lugar e em `git.ts` no outro.
  - Elephant: procede. O Impact agora lista os 17 arquivos novos, igual à decisão 1, e diz que `types/index.d.ts` não muda (`Ran` e `Git` em `git.ts`, `PaneCtx` em `pane/context.ts`). A 8.2 inclui `types` na conferência de "nada mudou". Artefatos atualizados: `proposal.md` (What Changes, Impact) e `tasks.md` (8.2).
- [x] **[importante]** (tasks.md 8.1, design.md decisão 1) Não havia contingência para o `register.tsx` acima de 400 ou um módulo acima de 450. Alguém estimou?
  - Elephant: estimado a partir do código. O `register.tsx` fica com uns 350 (240 de `on(...)`, 50 de tema e visão geral, 60 de composição). A `gitTab` tem umas 440 linhas, no limite, então já nasce dividida em `pane/git.tsx` e `pane/conflicts.tsx`. A regra fica: um arquivo acima do limite é dividido no mesmo passo, e o limite não se relaxa. No `register.tsx`, o `AbovePrompt` e a `StatusLine` vão para `pane/chrome.tsx`. Artefatos atualizados: `design.md` (decisões 1 e 5), `proposal.md` e `tasks.md` (6.4, 6.5, 7.1).
- [x] **[importante]** (design.md decisão 4, tasks.md 2.2/2.3) Os 26 testes cobrem os textos derivados da tabela das abas? O teste "falha ao trocar uma ação" não tinha comando.
  - Elephant: conferido no código. A legenda de NORMAL (`modal.test.tsx:215`), o conjunto de ações (`modal.test.tsx:288`) e a ação da marca (`pane.test.tsx:102`) têm asserção. As linhas `1-5`, `ctrl+x 0`, `ctrl+x 1-4` e `ctrl+x 8` da ajuda não têm. Entra a tarefa 2.1, com testes de caracterização do texto exato, escritos contra a 0.8.0 antes de qualquer extração. A troca proposital virou `sed` mais `git checkout`. Artefatos atualizados: `design.md` (Context, decisão 4) e `tasks.md` (2.1, 2.4).
- [x] **[importante]** (tasks.md 1.1/8.2/8.3) Como o `baseline.txt` é gravado e comparado de forma mecânica? "Sem asserção alterada" só era conferido no fim, e havia outros arquivos de teste?
  - Elephant: há só três arquivos de teste. A "suíte verde", definida no topo do `tasks.md`, agora tem três partes: o `comm` dos nomes do `baseline.txt` contra a saída, `0 fail` e o `git diff main` dos três arquivos de teste sem saída. Vale para cada tarefa, não só no fim. Artefatos atualizados: `tasks.md` (preâmbulo, 1.1) e `INTENT.md` (critério).
- [x] **[importante]** (tasks.md 2.5/2.6) Os testes novos de argv seriam escritos contra a versão nova: um argv trocado na extração passaria.
  - Elephant: procede. O design ganhou o inventário de argv e timeout de cada operação, copiado do código da 0.8.0, e é dele que os testes saem. Os testes das operações são escritos antes delas, na 2.7. Artefatos atualizados: `design.md` (decisão 3, inventário) e `tasks.md` (2.6, 2.7).
- [x] **[importante]** (INTENT.md "Critérios" vs tasks.md 2.6) Os testes novos cobrem o `refreshOnce`, que é quem lê o `git status`?
  - Elephant: a leitura integrada já é coberta pelo painel montado (`pane.test.tsx` e os testes de Git e Diffs do `modal.test.tsx`), que seguem intactos. O `git.test.ts` cobre as peças isoladas. Artefato atualizado: `design.md` (Context, Testes).
- [x] **[importante]** (tasks.md 8.4, INTENT.md "Critérios") A conferência manual não tinha roteiro nem critério de "igual", cobria só algumas abas e não tinha registro.
  - Elephant: a 8.4 virou uma lista por aba (Arquivos, Diffs, Trees, Git, Projeto, moldura, prompt e reload), lado a lado com a 0.8.0. "Igual" quer dizer mesmo texto, cor, ordem de teclas e toast, com o resultado anotado no `baseline.txt`. Artefato atualizado: `tasks.md` (8.4).
- [x] **[importante]** (design.md Riscos) Há inventário do que não tem teste hoje (ritmo dos relógios, toasts, `toldConflicts`)?
  - Elephant: agora há. Ritmo dos relógios, texto dos toasts, `toldConflicts`, fallback do Helix sem herdr e reload estão listados nos Riscos, e cada um tem item na 8.4. As constantes de tempo são conferidas por `grep` na 8.1. Artefatos atualizados: `design.md` (Riscos, Non-Goals) e `tasks.md` (8.1, 8.4).
- [x] **[importante]** (design.md decisão 4, tasks.md 2.3) O teste contra o `keybindings.example.json` pode nascer vermelho ou obrigar a editar um arquivo fora de escopo. Qual é o formato?
  - Elephant: conferido no arquivo. Ele tem um bloco `Global` com `ctrl+x 0`–`4` e `ctrl+x 8`, exatamente as ações de `TABS`, então o teste nasce verde. O design descreve o formato (`bindings[0].bindings`) e a comparação nos dois sentidos. Se um dia divergirem, o teste falha e quem mudou decide. Artefato atualizado: `design.md` (Context, decisão 4).
- [x] **[importante]** (design.md decisão 3) O que o render faz quando `rm` ou `checkout` falha no `keepSide`, e quem decide o toast?
  - Elephant: `keepSide` devolve qual passo falhou (`rm`, `checkout` ou `add`). O chamador mantém os toasts de hoje (`git checkout: …` para `rm` e `checkout`, `git add: …` para o `add`), inclusive a imprecisão atual de avisar o `rm` como `checkout`. Artefato atualizado: `design.md` (decisão 3).
- [x] **[importante]** (design.md Riscos, tasks.md 8.4) `/reload-plugins` com `draft` pendente ou em INSERT não era exercitado.
  - Elephant: o `draft` já se perde hoje num reload (estado de módulo) e continua assim, agora declarado em Non-Goals. A 8.4 ganhou o item de reload em INSERT. Artefatos atualizados: `design.md` (Non-Goals, Riscos) e `tasks.md` (8.4).
- [x] **[importante]** (tasks.md 5.1/5.2/6.1) Nomes divergentes (`moveTo` fora do design), `statusColor`/`statusMark` com destino condicional, e como `makeCtx` constrói `hk`, `sel`, `setTab` e `backToCode`.
  - Elephant: `moveTo` está no design (põe o cursor numa linha e rola até ela). `statusColor` e `statusMark` vão para `pane/context.ts`, porque Arquivos, Diffs e Git os usam (conferido no código). `makeCtx` constrói os auxiliares com o mesmo corpo de hoje. Artefatos atualizados: `design.md` (decisões 1 e 2) e `tasks.md` (5.1, 6.1).
- [x] **[menor]** (tasks.md 2.7, INTENT.md) A seção "Código" no README é escopo extra não declarado.
  - Elephant: fica, declarada como premissa no INTENT e no Impact da proposal. É o mapa para quem for mexer no mod depois. Artefatos atualizados: `INTENT.md` (premissas) e `proposal.md` (Impact).
- [x] **[menor]** (tasks.md 1.1, INTENT.md) O `baseline.txt` ficava no ec-spec e o código no ec-ide: dois repositórios.
  - Elephant: resolvido pela mudança de raiz. A pessoa rodou `openspec init` no ec-ide durante a revisão, e a change foi movida para `ec-ide/openspec/changes/`. Planejamento e código ficam no mesmo repositório e no mesmo branch. Artefatos atualizados: `INTENT.md` (premissas), `design.md` (decisão 5) e `tasks.md` (preâmbulo, 1.1).
- [x] **[menor]** (tasks.md 2.6) `MAX_DIFF_LINES` não tinha valor declarado.
  - Elephant: 400, assim como `MAX_BRANCHES` 8 e `MAX_PROMPT_DIFF` 14000, agora na decisão 1. Artefato atualizado: `design.md`.
- [x] **[menor]** (tasks.md 9.1) O `release.sh` aceita `-m`? E se a `main` avançar durante o branch?
  - Elephant: aceita (README da raiz: `scripts/release.sh [mod] [patch|minor|major] [-m "mensagem"]`). Se a `main` avançar, rebase antes da 9.1 e a suíte de novo. Artefatos atualizados: `design.md` (Riscos, Migration Plan) e `tasks.md` (9.1).

## Rodada 2 · 2026-12-03

Um goldfish de verificação conferiu que as respostas da rodada 1 aparecem nos artefatos citados e que não há contradição entre os cinco arquivos. Ele levantou estes pontos novos:

- [x] **[importante]** (tasks.md 2.3/2.4) A extração da tabela ficava sem rede própria entre a 2.3 e a 2.4, e o `grep` com `**` não varre `pane/` sem `globstar`.
  - Elephant: a 2.1 passa a pegar também a lista ordenada das ações do `AbovePrompt`, como literal escrito contra a 0.8.0, antes da extração. O `grep` virou `grep -rl … mods/ec-ide/hooks`. Artefato atualizado: `tasks.md` (2.1, 2.3, 2.4).
- [x] **[importante]** (design.md decisão 2) Quem lê o atom `overview` e o entrega como `info`?
  - Elephant: o próprio `ui.render` do Pane, no `register.tsx`, como hoje, antes do `makeCtx`. Os atoms `overview` e `theme` nunca saem do `register.tsx`. Artefato atualizado: `design.md` (decisão 2).
- [x] **[importante]** (design.md decisão 3, tasks.md 2.6) Os argv de `generateMessage` (`diff --cached --stat` e `--no-color`) ficavam sem teste.
  - Elephant: sai `readStaged(git)`, testável com executor falso. Artefatos atualizados: `design.md` (decisões 1 e 3) e `tasks.md` (2.5, 2.6).
- [x] **[menor]** (tasks.md 2.7) A ordem "testes antes das operações" não tem estado verde intermediário.
  - Elephant: não procede como problema. A tarefa já diz que o commit só sai com tudo verde, e a implementação roda num agente só, sobre o mesmo `baseline.txt`.
- [x] **[menor]** (tasks.md preâmbulo) `/tmp/names.txt` fixo pode colidir.
  - Elephant: trocado por `mktemp`. Artefato atualizado: `tasks.md` (preâmbulo).
- [x] **[menor]** (design.md decisão 4) Se o import de JSON for recusado, o critério "tabela num só lugar" continua cumprido?
  - Elephant: sim. O critério é sobre o código e é verificado pelo `grep` da 2.3. A conferência do JSON é uma rede a mais. Artefato atualizado: `design.md` (decisão 4).
