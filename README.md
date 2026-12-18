# ec-ide

> **Obsoleto.** O `ec-ide` foi substituído pelo **ec-studio** ([eusener/ec-studio-claude](https://github.com/eusener/ec-studio-claude)), que junta o ec-ide e o ec-spec num painel só. Para migrar, clone o ec-studio-claude e rode `scripts/update.sh --migrate`: ele instala o ec-studio, desinstala o ec-ide e o ec-spec e ajusta os atalhos. Este repositório não recebe mais mudanças.

Meus mods, um por pasta em `mods/`.

## Instalar

No prompt de uma sessão no terminal:

```
/plugin install ec-ide --marketplace eusener/ec-ide
```

Pelo shell:

```
claude plugin install ec-ide --marketplace eusener/ec-ide
```

Responda `y` para adicionar o marketplace e escolha o escopo `user` para valer em todos os projetos.

Atalhos `ctrl+x 0` (entrar na coluna) e `ctrl+x 1`–`4` e `8` (abas): com o repositório clonado, rode o script, que junta os bindings ao `~/.claude/keybindings.json` sem apagar os existentes. Quem vem de uma versão anterior à 0.3.0 tira os atalhos antigos com `--prune`:

```
scripts/install-keybindings.sh
scripts/install-keybindings.sh ec-ide --prune
```

O repositório é privado: a máquina precisa de uma credencial git para o github.com (`gh auth login` e depois `gh auth setup-git`, ou uma chave SSH).

## Mods

- [ec-ide](mods/ec-ide/README.md): coluna lateral com arquivos, diffs, worktrees, git e projeto (`/ec-projeto`). Substitui o antigo project-glance: o `scripts/update.sh` o desinstala.

<p>
  <img src="docs/screenshots/ide-code-files.png" alt="ec-ide, aba Arquivos" width="420">
  <img src="docs/screenshots/ide-code-git.png" alt="ec-ide, aba Git" width="420">
</p>

## Atualizar

Fluxo completo, na máquina onde o mod é editado (os arquivos ficam em `mods/<mod>/`):

1. Edite o mod. Para ver ao vivo enquanto edita, abra uma sessão com `claude --plugin-dir mods/<mod>`.
2. Publique:

   ```
   scripts/release.sh                       # patch do único mod
   scripts/release.sh ec-ide minor -m "feat(ec-ide): nova aba"
   ```

   O script valida, roda os testes, sobe a versão em `plugin.json`, commita, cria a tag `<mod>-v<versão>`, faz o push e atualiza a cópia instalada nesta máquina.

Regras do `scripts/release.sh`:

- Uso: `scripts/release.sh [mod] [patch|minor|major] [-m "mensagem"]`. Sem argumentos, publica um patch do único mod de `mods/`; com mais de um mod, o nome é obrigatório.
- Sem `-m`, o commit sai como `chore(<mod>): versão X.Y.Z`.
- Só roda no branch `main`. Publica quando há mudança não commitada dentro de `mods/<mod>/` (o commit do release leva apenas essa pasta) ou quando o mod já está commitado e ainda não tem tag `<mod>-v*` ou mudou desde a última (o commit do release leva só o `plugin.json`).
- Se o marketplace ainda não estiver adicionado nesta máquina, o script publica e mostra os comandos para instalar, em vez de atualizar a cópia instalada.
- Para se a validação ou algum teste falhar, antes de mexer na versão.
- Mudanças fora de `mods/` (este README, os scripts) não passam pelo release: são commit e push comuns.

### Repositórios necessários

- **Para usar e para publicar o ec-ide:** só este (`eusener/ec-ide`). A aba Projeto e o `/ec-projeto` são do próprio mod.
- **Origem do `ui-kit.ts`:** `mods/ec-ide/hooks/ui-kit.ts` é a origem das cores e glifos comuns aos mods. O [ec-spec](https://github.com/eusener/ec-spec) leva uma cópia idêntica, e o release dele a confere contra este repositório, clonado ao lado em `~/Projects/claude-mods/ec-ide`. Para mudar o `ui-kit.ts`, edite aqui, publique o ec-ide e copie para o ec-spec.

A fonte do mod é sempre este repositório. A cópia instalada em `~/.claude/plugins/cache/` e as pastas `~/.claude/dev-mods/` de sessões antigas não devem ser editadas: nada do que muda lá entra no release.

Nas outras máquinas, para trazer a última versão:

```
claude plugin marketplace update ec-ide
claude plugin update ec-ide@ec-ide
```

ou, com o repositório clonado, `scripts/update.sh` (atualiza todos os mods daqui que estiverem instalados e faz a passagem abaixo, se precisar). Em ambos os casos, reinicie o Claude Code ou rode `/reload-plugins`.

## Vindo dos nomes antigos

Até a 0.7.1, o mod se chamava `ide`, vinha do marketplace `claude-mods` (repositório `eusener/claude-mods`) e tinha os comandos `/sidebar` e `/projeto`. Numa máquina com `ide@claude-mods` instalado, instale o novo antes de tirar o antigo:

```
claude plugin marketplace add eusener/ec-ide
claude plugin install ec-ide@ec-ide
claude plugin uninstall ide@claude-mods
claude plugin marketplace remove claude-mods
```

Depois rode `/reload-plugins`. Os comandos passam a ser `/ec-sidebar` e `/ec-projeto`.

## Licença

Distribuído sob a [Apache License 2.0](LICENSE). Copyright 2026 Eusener Castilho. Veja também o [NOTICE](NOTICE).
