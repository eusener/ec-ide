#!/usr/bin/env bash
# Em qualquer máquina: traz a última versão de todos os mods deste
# repositório que estão instalados nela.
set -euo pipefail

MARKETPLACE=claude-mods
claude plugin marketplace update "$MARKETPLACE"
claude plugin list --json \
  | jq -r --arg m "@$MARKETPLACE" '.[] | select(.id | endswith($m)) | .id' \
  | while read -r plugin; do claude plugin update "$plugin"; done
# A aba Projeto e o /projeto vieram do project-glance para o ide (0.7.0):
# com os dois instalados, o /projeto existiria duas vezes.
if claude plugin list --json | jq -e '.[] | select(.id == "project-glance@claude-project-glance")' >/dev/null; then
  claude plugin uninstall project-glance@claude-project-glance
  echo "✔ project-glance desinstalado: a aba Projeto agora é do ide."
fi
echo "✔ Reinicie o Claude Code (ou rode /reload-plugins) para usar."
