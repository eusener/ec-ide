#!/usr/bin/env bash
# Em qualquer máquina: traz a última versão de todos os mods deste
# repositório que estão instalados nela.
set -euo pipefail

MARKETPLACE=ec-ide
# Passagem dos nomes antigos (ide@claude-mods, até a 0.7.1): instala o novo
# antes de tirar o antigo, para a máquina nunca ficar sem o mod.
if claude plugin list --json | jq -e '.[] | select(.id == "ide@claude-mods")' > /dev/null; then
  claude plugin marketplace list --json | jq -e --arg m "$MARKETPLACE" '.[] | select(.name == $m)' > /dev/null \
    || claude plugin marketplace add "eusener/$MARKETPLACE"
  claude plugin install "ec-ide@$MARKETPLACE"
  claude plugin uninstall ide@claude-mods
  echo "✔ ide@claude-mods trocado por ec-ide@$MARKETPLACE."
fi
if claude plugin marketplace list --json | jq -e '.[] | select(.name == "claude-mods")' > /dev/null; then
  claude plugin marketplace remove claude-mods
fi
claude plugin marketplace update "$MARKETPLACE"
claude plugin list --json \
  | jq -r --arg m "@$MARKETPLACE" '.[] | select(.id | endswith($m)) | .id' \
  | while read -r plugin; do claude plugin update "$plugin"; done
# A aba Projeto e o /ec-projeto vieram do project-glance para o ide (0.7.0):
# com os dois instalados, o comando de resumo existiria duas vezes.
if claude plugin list --json | jq -e '.[] | select(.id == "project-glance@claude-project-glance")' >/dev/null; then
  claude plugin uninstall project-glance@claude-project-glance
  echo "✔ project-glance desinstalado: a aba Projeto agora é do ide."
fi
echo "✔ Reinicie o Claude Code (ou rode /reload-plugins) para usar."
