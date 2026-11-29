# claude-ide

Coluna lateral neon com quatro abas: arquivos, diffs, worktrees e git.

O cabeçalho mostra o nome do mod e a versão do `plugin.json` (`claude-ide v0.1.1`). O nome técnico é `ide`: o Claude Code reserva o prefixo `claude-` para plugins da Anthropic.

- `/sidebar` abre ou fecha a coluna; ela abre sozinha quando o terminal tem 144 colunas ou mais.
- Clicar num arquivo abre o Helix (`hx`) num pane do herdr em zoom; ao sair, a tela original volta. Fora do herdr, abre no terminal padrão.
- A aba Git faz stage por arquivo, gera a mensagem de commit (Conventional Commits, pt-BR) a partir do diff em stage, commita e faz push.
- A aba Trees lista, cria e remove worktrees.

Requisitos: `git`, `hx`, uma Nerd Font no terminal e, para o modal do Helix, o `herdr`.

## Atalhos

Copie os bindings de `keybindings.example.json` (nesta pasta) para `~/.claude/keybindings.json`. Eles valem do prompt, sem precisar dar o foco à coluna, e aparecem na legenda fixa no rodapé da coluna:

| Tecla | Faz |
| --- | --- |
| `alt+1` a `alt+4` | troca de aba |
| `alt+j` / `alt+k` | desce / sobe o cursor (`❯`) pelas linhas da aba, dando a volta nas pontas |
| `alt+l` | aciona a linha do cursor: abre a pasta, o arquivo ou o diff, faz stage, commit, push |
| `alt+h` | Arquivos: pasta acima. Diffs: volta para a lista |

`alt+↓` e `alt+↑` também movem o cursor, sem binding nenhum. O `alt+j` é, por padrão, o atalho do Claude Code para abrir o terminal embutido: com este binding ele passa a mover o cursor.

Os campos de texto (mensagem do commit, nova worktree) pedem o foco na coluna: um clique ou `ctrl+x tab`; `esc` devolve o teclado ao prompt. Com o foco nela, valem também as letras `r` (atualizar), `n` e `m` (ir aos campos) e, na aba Git, `a`, `u`, `g`, `c`, `p`.
