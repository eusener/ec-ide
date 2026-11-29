# claude-ide

Coluna lateral com quatro abas, nas cores do tema do Omarchy,: arquivos, diffs, worktrees e git.

O cabeçalho mostra o nome do mod e a versão do `plugin.json` (`claude-ide v0.1.1`). O nome técnico é `ide`: o Claude Code reserva o prefixo `claude-` para plugins da Anthropic.

- `/sidebar` abre ou fecha a coluna; ela abre sozinha quando o terminal tem 144 colunas ou mais.
- Clicar num arquivo abre o Helix (`hx`) num pane do herdr em zoom; ao sair, a tela original volta. Fora do herdr, abre no terminal padrão.
- A aba Git faz stage por arquivo, gera a mensagem de commit (Conventional Commits, pt-BR) a partir do diff em stage, commita e faz push.
- Também na aba Git:
  - `fetch` e `pull` (merge, sem rebase);
  - merge de outro branch local na branch atual: os 8 branches mexidos mais recentemente, e cada um pede um segundo toque para confirmar;
  - em merge, rebase, cherry-pick ou revert interrompido, uma faixa com `continuar` (usa a mensagem do próprio git, sem abrir editor) e `abortar` (também pede confirmação);
  - cada arquivo em conflito ganha uma linha própria com `helix` (abre para resolver à mão), `nosso`, `deles` e `resolvido`. O `resolvido` recusa enquanto houver marcadores `<<<<<<<` ou `>>>>>>>` no arquivo. Num rebase, o git inverte os lados: "nosso" é o branch de destino e "deles" é o commit sendo reaplicado.
- A aba Trees lista, cria e remove worktrees.

Requisitos: `git`, `hx`, uma Nerd Font no terminal e, para o modal do Helix, o `herdr`.

## Cores

As cores seguem o tema do Omarchy em uso, lidas de `~/.local/state/omarchy/current/theme/colors.toml`. O mod confere `theme.generation` a cada 2 segundos, então trocar de tema repinta o painel e a linha de status sem reiniciar a sessão. Fora do Omarchy (ou com um tema sem `background` e `foreground`), fica a paleta neon.

## Atalhos

Copie os bindings de `keybindings.example.json` (nesta pasta) para `~/.claude/keybindings.json`. Eles valem do prompt, sem precisar dar o foco à coluna, e aparecem na legenda fixa no rodapé da coluna:

| Tecla | Faz |
| --- | --- |
| `alt+1` a `alt+4` | troca de aba |
| `alt+↓` / `alt+↑` | desce / sobe o cursor (`❯`) pelas linhas da aba, dando a volta nas pontas |
| `alt+l` | aciona a linha do cursor: abre a pasta, o arquivo ou o diff, faz stage, commit, push |
| `alt+h` | Arquivos: pasta acima. Diffs: volta para a lista |
| `alt+0` | leva o foco do teclado para a coluna (com o prompt vazio); `esc` devolve |
| `alt+r` | atualiza |
| `alt+e` | Diffs: abre o arquivo do diff no Helix |
| `alt+n` | Trees: vai ao campo da nova worktree |
| `alt+a` / `alt+u` | Git: stage de tudo / tira tudo do stage |
| `alt+m` | Git: vai ao campo da mensagem |
| `alt+g` / `alt+c` / `alt+s` | Git: gera a mensagem / commita / faz push |

Cada `alt+letra` faz o mesmo que a letra mostrada na coluna (`r:`, `e:`, `a:`…), mas vale do prompt. Elas só agem com a aba certa aberta. Nenhuma delas ocupa um atalho padrão do Claude Code (`alt+j`, `alt+o`, `alt+p`, `alt+t`, `alt+w` seguem como são).

Para funcionar do prompt, cada tecla usa uma ação do Claude Code que só tem efeito fora dele: em janelas como o diff nativo, a busca no histórico ou o seletor de tema (veja `keybindings.example.json`). Com uma dessas janelas aberta, a tecla volta a fazer o papel original.

`alt+↓` e `alt+↑` (e `ctrl+↓` / `ctrl+↑`) movem o cursor sem binding nenhum: são os atalhos padrão das ações que a coluna usa.

Os campos de texto (mensagem do commit, nova worktree) pedem o foco na coluna: um clique, `alt+0` ou `ctrl+x tab`; `esc` devolve o teclado ao prompt. Com o foco nela, valem também as letras `j` / `k` (descer / subir o cursor), `l` (acionar a linha), `h` (voltar), `r` (atualizar), `n` e `m` (ir aos campos) e, na aba Git, `a`, `u`, `g`, `c`, `s`, `f` (fetch), `p` (pull), `o` (continuar) e `x` (abortar). Merge e as ações de conflito não têm letra: use o cursor (`j`/`k` e `l`, ou `alt+↓`/`alt+↑` e `alt+l`).
