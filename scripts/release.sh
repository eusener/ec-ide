#!/usr/bin/env bash
# Publica uma nova versão de um mod: valida, testa, sobe a versão, commita,
# envia para o GitHub e atualiza a cópia instalada nesta máquina.
#
#   scripts/release.sh [mod] [patch|minor|major] [-m "mensagem do commit"]
#
# Sem argumentos: o único mod de mods/, versão patch.
set -euo pipefail

MARKETPLACE=ec-ide
root=$(cd "$(dirname "$0")/.." && pwd)
cd "$root"

mod="" bump=patch message=""
while [ $# -gt 0 ]; do
  case "$1" in
    patch | minor | major) bump=$1 ;;
    -m) message=${2:?"-m pede a mensagem"}; shift ;;
    -h | --help) sed -n '2,8p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) mod=$1 ;;
  esac
  shift
done

if [ -z "$mod" ]; then
  mapfile -t mods < <(ls mods)
  [ "${#mods[@]}" -eq 1 ] || { echo "Diga qual mod: ${mods[*]}" >&2; exit 1; }
  mod=${mods[0]}
fi
dir=mods/$mod
manifest=$dir/.claude-plugin/plugin.json
[ -f "$manifest" ] || { echo "Não achei $manifest" >&2; exit 1; }

[ "$(git branch --show-current)" = main ] || { echo "Publique a partir do branch main." >&2; exit 1; }
# Publica com mudança não commitada no mod, ou com o mod já commitado quando
# ele ainda não tem tag ou mudou desde a última tag dele.
last_tag=$(git tag -l "$mod-v*" --sort=-v:refname | head -n 1)
if [ -z "$(git status --porcelain -- "$dir")" ]; then
  if [ -n "$last_tag" ] && [ -z "$(git log --oneline "$last_tag..HEAD" -- "$dir")" ]; then
    echo "Nada mudou em $dir desde $last_tag: nada a publicar." >&2
    exit 1
  fi
fi

"$root/scripts/check-ui-kit.sh" "$dir"

echo "› validando $mod"
claude plugin validate "$dir" > /dev/null || { claude plugin validate "$dir"; exit 1; }
if compgen -G "$dir/tests/*.test.ts*" > /dev/null; then
  echo "› testando $mod"
  claude plugin test "$dir"
fi

old=$(jq -r .version "$manifest")
IFS=. read -r major minor patch <<< "$old"
case $bump in
  major) major=$((major + 1)) minor=0 patch=0 ;;
  minor) minor=$((minor + 1)) patch=0 ;;
  patch) patch=$((patch + 1)) ;;
esac
new=$major.$minor.$patch
tmp=$(mktemp)
jq --arg v "$new" '.version = $v' "$manifest" > "$tmp" && mv "$tmp" "$manifest"

git add -- "$dir"
git commit -q -m "${message:-chore($mod): versão $new}"
git tag "$mod-v$new"
echo "› enviando $mod $old → $new"
git push -q origin main "$mod-v$new"

if ! claude plugin marketplace list --json | jq -e --arg m "$MARKETPLACE" '.[] | select(.name == $m)' > /dev/null; then
  echo "✔ $mod $new publicado. O marketplace $MARKETPLACE não está adicionado nesta máquina; para instalar:"
  echo "  claude plugin marketplace add eusener/$MARKETPLACE"
  echo "  claude plugin install $mod@$MARKETPLACE"
  exit 0
fi
echo "› atualizando a cópia instalada"
claude plugin marketplace update "$MARKETPLACE" > /dev/null
claude plugin update "$mod@$MARKETPLACE"
echo "✔ $mod $new publicado. Reinicie o Claude Code (ou rode /reload-plugins) para usar."
