# neon-sidebar

Coluna lateral neon com quatro abas: arquivos, diffs, worktrees e git.

- `/sidebar` abre ou fecha a coluna; ela abre sozinha quando o terminal tem 144 colunas ou mais.
- Clicar num arquivo abre o Helix (`hx`) num pane do herdr em zoom; ao sair, a tela original volta. Fora do herdr, abre no terminal padrão.
- A aba Git faz stage por arquivo, gera a mensagem de commit (Conventional Commits, pt-BR) a partir do diff em stage, commita e faz push.
- A aba Trees lista, cria e remove worktrees.

Requisitos: `git`, `hx`, uma Nerd Font no terminal e, para o modal do Helix, o `herdr`.

Atalhos `alt+1` a `alt+4` para trocar de aba: copie os bindings de `keybindings.example.json` (nesta pasta) para `~/.claude/keybindings.json`.
