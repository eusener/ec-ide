# ec-ide

Coluna lateral com cinco abas (arquivos, diffs, worktrees, git e projeto), nas cores comuns aos mods e com teclado modal no estilo vim.

<p>
  <img src="../../docs/screenshots/ide-code-files.png" alt="CODE, aba Arquivos" width="420">
  <img src="../../docs/screenshots/ide-code-git.png" alt="CODE, aba Git: stage, mensagem, commit, push, fetch e pull" width="420">
</p>

A primeira linha é a régua `── ec-ide v<versão> ───`, com a etiqueta `CODE` (ou `INSERT`) quando a coluna tem o teclado e o botão de atualizar na ponta. Embaixo vêm as abas numeradas (`1 Arquivos 2 Diffs 3 Trees 4 Git 5 Projeto`). Pasta e branch não aparecem no cabeçalho nem na linha de status: ficam na aba Projeto, num lugar só. O plugin se chama `ec-ide` (`ec-ide@ec-ide`); o Claude Code reserva o prefixo `claude-` para plugins da Anthropic.

- `/ec-sidebar` abre ou fecha a coluna; ela abre sozinha quando o terminal tem 144 colunas ou mais.
- O `[-]` no canto do cabeçalho (ou `-` no CODE) recolhe a coluna: a doca fecha, a conversa fica com a largura toda, e uma linha `── ec-ide [+] ctrl+x 0 abre` acima do prompt traz a coluna de volta, com um clique ou `ctrl+x 0`, na mesma aba e com o mesmo cursor.
- Clicar num arquivo (ou `e` com o cursor nele) abre o Helix (`hx`) num pane do herdr em zoom; ao sair, a tela original volta. Fora do herdr, abre no terminal padrão.
- Arquivos e Diffs têm filtro (`f`): na pasta atual (sem descer às subpastas) e pelo caminho do diff. O filtro aparece no topo (`filtro: md ×`) e sai com o `×`, gravando vazio, trocando de pasta ou de aba.
- A aba Projeto (`5`, ou `ctrl+x 8` pelo prompt) mostra o projeto em que a sessão está: nome, versão, remoto, git, último commit, linguagens e stack. O próprio ide lê esses dados (`hooks/project/collect.ts`) ao iniciar a sessão, no fim de cada turno, ao mudar de diretório, a cada 20 s e no botão de atualizar. `/ec-projeto` imprime o mesmo resumo no chat. Antes da 0.7.0 isso era do plugin project-glance, que pode ser desinstalado.
- A aba Trees lista, cria (`n`) e remove (`z`, duas vezes) worktrees. A principal não se remove.
- Sem git, ou fora de um repositório, as abas dizem a causa e o que fazer (instalar o git; `git init`).

### Aba Git

- Stage por arquivo (cursor e `l`, ou clique), `a` stage de tudo, `u` tira tudo do stage.
- `m` gera a mensagem de commit (Conventional Commits, pt-BR) a partir do diff em stage; `i` vai ao campo da mensagem, onde Enter commita; `c` commita; `s` faz push.
- `t` fetch e `p` pull (merge, sem rebase).
- Merge de outro branch local na branch atual: os 8 branches mexidos mais recentemente. Leve o cursor ao branch e tecle `l` duas vezes (o primeiro troca o rótulo para `merge? l de novo`).
- Em merge, rebase, cherry-pick ou revert interrompido, uma faixa com `continuar` (`o`, usa a mensagem do próprio git, sem abrir editor) e `abortar` (`z`, duas vezes: `abortar? z de novo`).
- Cada arquivo em conflito ganha uma linha com `helix`, `nosso`, `deles` e `resolvido`. `nosso` e `deles` pedem dois toques (`l`, `l` pelo cursor, ou dois cliques). O `resolvido` recusa enquanto houver marcadores `<<<<<<<` ou `>>>>>>>` no arquivo. Num rebase, o git inverte os lados: "nosso" é o branch de destino e "deles" é o commit sendo reaplicado.

Requisitos: `git`, `hx`, uma Nerd Font no terminal e, para o modal do Helix, o `herdr`.

## Cores

A coluna e a linha de status pintam só com os nomes de cor do tema do Claude Code (`claude`, `subtle`, `text`, `success`, `warning`, `error`) e os três acentos comuns aos mods (roxo para git e branch, azul para links, âmbar para avisos), definidos em `hooks/ui-kit.ts`. Esse arquivo é a origem: o claude-spec leva uma cópia idêntica, e o release do spec confere a cópia contra este arquivo.

O mod continua levando o tema do Omarchy ao Claude Code inteiro (`$.theme.set`), conferindo `theme.generation` a cada 2 segundos. Isso muda o tema global, não as cores fixas da coluna.

## Teclado: NORMAL, CODE e INSERT

- **NORMAL**: o teclado é do prompt. As letras vão para o texto, e a coluna só ouve os `ctrl+x <dígito>` abaixo.
- **CODE**: a coluna tem o teclado. As teclas soltas agem nela e não vão para o prompt. `esc` volta ao NORMAL.
- **INSERT**: um campo da coluna tem o teclado (mensagem do commit, nova worktree, filtro). Nenhuma tecla do mapa age. Enter confirma e volta ao CODE; `esc` vai ao prompt sem perder o texto.

O modo aparece na régua da coluna, na linha de status (`CODE · ec-ide`, `INSERT · ec-ide`; nada em NORMAL) e no arquivo que outros mods leem. Para isso, a coluna grava o modo em `$XDG_RUNTIME_DIR/claude-mods/<sessão>/ec-ide.mode`.

O rodapé tem uma linha só com as teclas que valem ali: em NORMAL, `ctrl+x 0 entrar · ctrl+x 1-4 abas`; em CODE, as da aba, depois as comuns, e `0 ajuda` na ponta.

### Pelo prompt (NORMAL)

| Tecla | Faz |
| --- | --- |
| `ctrl+x 0` | abre a coluna, se fechada, e entra no CODE |
| `ctrl+x 1` a `ctrl+x 4` | Arquivos, Diffs, Trees, Git. A aba escondida troca e continua em NORMAL; a aba já à mostra entra no CODE. Com o painel numa aba escondida da doca, ele vem à frente nessa aba, em CODE |

### No CODE

| Tecla | Faz |
| --- | --- |
| `j` / `k` | desce / sobe o cursor (`❯`), dando a volta nas pontas |
| `l` | aciona a linha do cursor: abre a pasta, o arquivo ou o diff, faz stage ou unstage, merge e `nosso`/`deles` (esses três com dois toques) |
| `h` | Arquivos: pasta acima. Diffs: volta para a lista |
| `g` | vai à primeira linha; na primeira, vai à última |
| `1`–`4` | Arquivos, Diffs, Trees, Git (`5`–`9` não fazem nada) |
| `0` | abre e fecha a ajuda com todas as teclas, no lugar da aba |
| `-` | recolhe o painel, como o `[-]` do cabeçalho |
| `r` | atualiza |
| `f` | filtro (Arquivos, Diffs) |
| `e` | Helix: o arquivo do cursor (Arquivos, Diffs) ou o do diff aberto |
| `n` / `i` | Trees: campo da nova worktree |
| `z` | Trees: remove a worktree do cursor; Git: aborta a operação interrompida (dois toques) |
| `i` | Git: campo da mensagem |
| `a` `u` `m` `c` `s` `t` `p` | Git: stage tudo, unstage tudo, gera a mensagem, commit, push, fetch, pull |
| `o` | Git: continua a operação interrompida |

A ajuda (`0`) junta as teclas comuns, as da aba e as do prompt:

<img src="../../docs/screenshots/ide-help.png" alt="Ajuda do ec-ide na aba Git" width="420">

## Atalhos

Rode `scripts/install-keybindings.sh` na raiz do repositório. Ele junta os cinco `ctrl+x` de `keybindings.example.json` (`ctrl+x 0` a `ctrl+x 4`) ao `~/.claude/keybindings.json` sem apagar os que já existem, e avisa sem sobrescrever se uma dessas teclas já faz outra coisa.

**Por que `ctrl+x` e não `alt+<dígito>`** (desde a 0.6.0 do spec e a 0.5.0 do ide): apps que envolvem o terminal, como o herdr-app, usam `alt+<dígito>` para trocar de espaço e capturam a tecla antes do Claude Code. Quem tinha os `alt+` antigos tira com `scripts/install-keybindings.sh --prune` e roda o script de novo para juntar os `ctrl+x`.

**Mudança desde a 0.3.0**: as ações deixaram de ter `alt+` próprio e algumas letras mudaram (`m` gera a mensagem, `i` vai ao campo dela, `t` faz fetch, `z` aborta, `g` vai ao topo ou ao fim). Os atalhos antigos ficam sem efeito. Para tirá-los do seu `keybindings.json`, rode:

```bash
scripts/install-keybindings.sh ec-ide --prune
```

O script lista os pares que vão sair (só os que ainda apontam para a ação de antes), pergunta `s/N` (ou não pergunta, com `--yes`) e guarda uma cópia em `keybindings.json.bak`. Com o arquivo ausente, não faz nada; com JSON inválido ou só de leitura, para sem gravar.

Para funcionar do prompt, cada `ctrl+x <dígito>` usa uma ação do Claude Code que só tem efeito em janelas dele, como o diff nativo. Com uma dessas janelas aberta, a tecla volta a fazer o papel original. Nenhum atalho ocupa um padrão do Claude Code nem os do claude-spec (`ctrl+x 5`–`7` e `ctrl+x 9`).

## Código

O `hooks/register.tsx` liga os eventos do Claude Code aos módulos abaixo. Os imports descem numa só direção, de `register.tsx` para os módulos, e nenhum módulo importa o `register.tsx`.

- `hooks/pane/`: o painel, uma parte por arquivo. Cada parte recebe `$` e o contexto do desenho (`context.tsx`) e registra nele as linhas do cursor e as teclas da aba.
  - `context.tsx`: o contexto de cada desenho (elementos, view, repo, registro de linhas e teclas).
  - `cursor.ts`: o cursor (`j`/`k`/`g`/`l`/`h`) e as teclas comuns.
  - `filter.tsx`: o filtro de Arquivos e Diffs.
  - `files.tsx`, `diff.tsx`, `trees.tsx`, `git.tsx`: uma aba cada.
  - `conflicts.tsx`: a operação interrompida e os conflitos da aba Git.
  - `chrome.tsx`: o cabeçalho, a ajuda (`0`) e a legenda presa ao fim do painel.
- `hooks/tabs.ts`: as abas, na ordem, com a ação do Claude Code que cada `ctrl+x` aciona. É a única fonte da tabela.
- `hooks/repo.ts`: o que o painel mostra do repositório (atom `repo`) e o que a pessoa escolheu nele (atom `view`), com o refresh e o `busy`.
- `hooks/mode.ts`: os modos NORMAL, CODE e INSERT (atom `mode` e o arquivo `.mode`), e abrir, recolher e focar o painel (atom `closed`).
- `hooks/helix.ts`: abre um arquivo no Helix, num pane do herdr em zoom ou numa janela de terminal.
- `hooks/git.ts`: o que o painel pede ao git (leitura do status, diffs, operações, mensagem de commit). As operações recebem um executor de git e são testadas em `tests/git.test.ts`, sem o painel.
- `hooks/icons.ts`: os glifos Nerd Font e o ícone de cada tipo de arquivo.
- `hooks/paths.ts`: helpers de caminho e de texto.
- `hooks/version.ts`: a versão lida do `plugin.json`.
- `hooks/project/`: a coleta e a aba Projeto.
- `hooks/ui-kit.ts`: as cores e os glifos comuns aos mods (a origem que o ec-spec copia).

Duas regras do loader de hooks moldam essa divisão:

- uma função de outro arquivo que recebe `$` precisa ser declarada com `function`, porque o loader só segue o `$` por um import até uma função declarada;
- `read` e `update` só aceitam um atom criado no próprio arquivo, então cada atom é lido e escrito só no módulo dono, e os outros usam as funções de acesso dele (`readView`, `readRepo`, `patch`).
