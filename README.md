# claude-mods

Meus mods, um por pasta em `mods/`.

## Instalar

No prompt de uma sessão no terminal:

```
/plugin install ide --marketplace eusener/claude-mods
```

Pelo shell:

```
claude plugin install ide --marketplace eusener/claude-mods
```

Responda `y` para adicionar o marketplace e escolha o escopo `user` para valer em todos os projetos.

Atalhos `ctrl+x 0` (entrar na coluna) e `ctrl+x 1`–`4` e `8` (abas): com o repositório clonado, rode o script, que junta os bindings ao `~/.claude/keybindings.json` sem apagar os existentes. Quem vem de uma versão anterior à 0.3.0 tira os atalhos antigos com `--prune`:

```
scripts/install-keybindings.sh
scripts/install-keybindings.sh ide --prune
```

O repositório é privado: a máquina precisa de uma credencial git para o github.com (`gh auth login` e depois `gh auth setup-git`, ou uma chave SSH).

## Mods

- [claude-ide](mods/ide/README.md): coluna lateral com arquivos, diffs, worktrees, git e projeto (`/projeto`). Substitui o antigo project-glance: o `scripts/update.sh` o desinstala.

<p>
  <img src="docs/screenshots/ide-code-files.png" alt="claude-ide, aba Arquivos" width="420">
  <img src="docs/screenshots/ide-code-git.png" alt="claude-ide, aba Git" width="420">
</p>

## Atualizar

Fluxo completo, na máquina onde o mod é editado (os arquivos ficam em `mods/<mod>/`):

1. Edite o mod. Para ver ao vivo enquanto edita, abra uma sessão com `claude --plugin-dir mods/<mod>`.
2. Publique:

   ```
   scripts/release.sh                       # patch do único mod
   scripts/release.sh ide minor -m "feat(ide): nova aba"
   ```

   O script valida, roda os testes, sobe a versão em `plugin.json`, commita, cria a tag `<mod>-v<versão>`, faz o push e atualiza a cópia instalada nesta máquina.

Regras do `scripts/release.sh`:

- Uso: `scripts/release.sh [mod] [patch|minor|major] [-m "mensagem"]`. Sem argumentos, publica um patch do único mod de `mods/`; com mais de um mod, o nome é obrigatório.
- Sem `-m`, o commit sai como `chore(<mod>): versão X.Y.Z`.
- Só roda no branch `main` e só quando há mudança não commitada dentro de `mods/<mod>/`; o commit do release leva apenas essa pasta.
- Para se a validação ou algum teste falhar, antes de mexer na versão.
- Mudanças fora de `mods/` (este README, os scripts) não passam pelo release: são commit e push comuns.

### Repositórios necessários

- **Para usar:** só este (`eusener/claude-mods`). A aba Projeto e o `/projeto` são do próprio ide desde a 0.7.0; o plugin project-glance não precisa mais estar instalado.
- **Para publicar:** o `scripts/release.sh` roda o `scripts/check-ui-kit.sh`, que compara `mods/<mod>/hooks/ui-kit.ts` com a origem em `../claude-project-glance/mods/project-glance/hooks/ui-kit.ts`. O clone do [claude-project-glance](https://github.com/eusener/claude-project-glance) precisa continuar em `~/Projects/claude-mods/`, ao lado deste, mesmo sem o plugin instalado. O [claude-spec](https://github.com/eusener/claude-spec) tem a mesma cópia e o mesmo check.

A fonte do mod é sempre este repositório. A cópia instalada em `~/.claude/plugins/cache/` e as pastas `~/.claude/dev-mods/` de sessões antigas não devem ser editadas: nada do que muda lá entra no release.

Nas outras máquinas, para trazer a última versão:

```
claude plugin marketplace update claude-mods
claude plugin update ide@claude-mods
```

ou, com o repositório clonado, `scripts/update.sh` (atualiza todos os mods daqui que estiverem instalados). Em ambos os casos, reinicie o Claude Code ou rode `/reload-plugins`.
