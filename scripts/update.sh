#!/usr/bin/env bash
# Em qualquer máquina: traz a última versão de todos os mods deste
# repositório que estão instalados nela.
set -euo pipefail

MARKETPLACE=claude-mods
claude plugin marketplace update "$MARKETPLACE"
claude plugin list --json \
  | jq -r --arg m "@$MARKETPLACE" '.[] | select(.id | endswith($m)) | .id' \
  | while read -r plugin; do claude plugin update "$plugin"; done
echo "✔ Reinicie o Claude Code (ou rode /reload-plugins) para usar."
