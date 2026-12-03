#!/usr/bin/env bash
# Confere se a cópia de hooks/ui-kit.ts de um mod é idêntica à origem, em
# claude-project-glance (repositório irmão em ~/Projects/claude-mods/).
#
#   scripts/check-ui-kit.sh <pasta do mod>
#
# Sai com erro se a cópia divergir; só avisa se a origem não estiver na máquina.
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
dir=${1:?"diga a pasta do mod"}
copy=$root/$dir/hooks/ui-kit.ts
origin=$root/../claude-project-glance/mods/project-glance/hooks/ui-kit.ts

[ -f "$copy" ] || exit 0
if [ ! -f "$origin" ]; then
  echo "⚠ não achei $origin: a cópia de ui-kit.ts não foi conferida" >&2
  exit 0
fi
if ! cmp -s "$copy" "$origin"; then
  echo "✘ $dir/hooks/ui-kit.ts difere da origem em claude-project-glance/mods/project-glance/hooks/ui-kit.ts." >&2
  echo "  Edite a origem e copie: cp $origin $copy" >&2
  exit 1
fi
