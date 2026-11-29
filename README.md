# claude-mods

Meus mods, um por pasta em `mods/`.

## Instalar

No prompt de uma sessão no terminal:

```
/plugin install neon-sidebar --marketplace eusener/claude-mods
```

Pelo shell:

```
claude plugin install neon-sidebar --marketplace eusener/claude-mods
```

Responda `y` para adicionar o marketplace e escolha o escopo `user` para valer em todos os projetos.

O repositório é privado: a máquina precisa de uma credencial git para o github.com (`gh auth login` e depois `gh auth setup-git`, ou uma chave SSH).

## Mods

- [neon-sidebar](mods/neon-sidebar/README.md): coluna lateral neon com arquivos, diffs, worktrees e git.

## Atualizar

Fluxo completo, na máquina onde o mod é editado (os arquivos ficam em `mods/<mod>/`):

1. Edite o mod. Para ver ao vivo enquanto edita, abra uma sessão com `claude --plugin-dir mods/<mod>`.
2. Publique:

   ```
   scripts/release.sh                       # patch do único mod
   scripts/release.sh neon-sidebar minor -m "feat(neon-sidebar): nova aba"
   ```

   O script valida, roda os testes, sobe a versão em `plugin.json`, commita, cria a tag `<mod>-v<versão>`, faz o push e atualiza a cópia instalada nesta máquina.

Nas outras máquinas, para trazer a última versão:

```
claude plugin marketplace update claude-mods
claude plugin update neon-sidebar@claude-mods
```

ou, com o repositório clonado, `scripts/update.sh` (atualiza todos os mods daqui que estiverem instalados). Em ambos os casos, reinicie o Claude Code ou rode `/reload-plugins`.
