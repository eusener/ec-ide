# neon-sidebar

Coluna lateral neon com quatro abas: arquivos, diffs, worktrees e git.

- `/sidebar` abre ou fecha a coluna; ela abre sozinha quando o terminal tem 144 colunas ou mais.
- Clicar num arquivo abre o Helix (`hx`) num pane do herdr em zoom; ao sair, a tela original volta. Fora do herdr, abre no terminal padrão.
- A aba Git faz stage por arquivo, gera a mensagem de commit (Conventional Commits, pt-BR) a partir do diff em stage, commita e faz push.
- A aba Trees lista, cria e remove worktrees.

Requisitos: `git`, `hx`, uma Nerd Font no terminal e, para o modal do Helix, o `herdr`.

## Atalhos

Do prompt, com os bindings de `keybindings.example.json` (nesta pasta) copiados para `~/.claude/keybindings.json`:

- `alt+1` a `alt+4` trocam de aba; o atalho da aba que já está aberta passa o teclado para a coluna (só com o prompt vazio).
- `ctrl+x tab` também passa o teclado para a coluna; `esc` devolve ao prompt.

Com o teclado na coluna:

| Tecla | Faz |
| --- | --- |
| `1` a `4` | troca de aba |
| `j` / `k` | desce / sobe pelas linhas da aba, dando a volta nas pontas |
| `tab` / `shift+tab` | anda por todos os controles, campos de texto incluídos |
| `enter` | aciona a linha em foco (abre a pasta, o arquivo, o diff; faz stage) |
| `r` | atualiza |
| `h` | Arquivos: pasta acima. Diffs: volta para a lista |
| `e` | Diffs: abre o arquivo no Helix |
| `n` | Trees: foca o campo da nova worktree |
| `a` / `u` | Git: stage de tudo / de nada |
| `m` | Git: foca a mensagem do commit |
| `g` / `c` / `p` | Git: gerar mensagem / commit / push |

Dentro de um campo de texto as letras são digitadas; `tab` sai dele.
