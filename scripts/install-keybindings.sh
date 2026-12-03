#!/usr/bin/env bash
# Junta os atalhos (ctrl+x <dígito>) de um mod ao ~/.claude/keybindings.json desta máquina,
# sem apagar os que já estão lá. Avisa se uma tecla já estiver ligada a outra
# ação e, nesse caso, mantém a sua.
#
#   scripts/install-keybindings.sh [mod]                 (padrão: ec-ide; aceita também ide e spec)
#   scripts/install-keybindings.sh [mod] --prune [--yes]
#
# --prune tira os atalhos antigos do mod (anteriores ao modo CODE), só quando
# a tecla ainda aponta para a ação de antes. Lista o que vai sair e pergunta
# (s/N) antes de gravar; --yes não pergunta. Guarda a cópia em .bak.
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
mod="" prune=false yes=false
for arg in "$@"; do
  case "$arg" in
    --prune) prune=true ;;
    --yes) yes=true ;;
    -h | --help) sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) mod=$arg ;;
  esac
done
mod=${mod:-ec-ide}
# Os nomes de antes de ec-ide/ec-spec continuam valendo, para o --prune de
# quem vem de versões antigas.
case "$mod" in
  ide) mod=ec-ide ;;
  spec) mod=ec-spec ;;
esac
target=${CLAUDE_CONFIG_DIR:-$HOME/.claude}/keybindings.json
command -v jq > /dev/null || { echo "Precisa do jq." >&2; exit 1; }

# Os pares antigos de cada mod (contexto Global): os de antes do modo CODE e
# os alt+<dígito>, que o herdr-app e outros apps capturam antes do terminal.
case "$mod" in
  ec-spec)
    old='{"alt+5":"settings:periodDay","alt+6":"settings:periodWeek","alt+7":"settings:sortByTokens","alt+9":"modelPicker:increaseEffort","alt+i":"settings:search","alt+k":"settings:retry","alt+x":"plugin:install","alt+v":"plugin:favorite","alt+z":"plugin:toggle","alt+q":"modelPicker:thisSessionOnly","alt+8":"modelPicker:decreaseEffort"}'
    ;;
  ec-ide)
    old='{"alt+0":"diff:previousSource","alt+1":"app:toggleDiffNoiseFilter","alt+2":"app:toggleDiffPreSession","alt+3":"app:cycleDiffBase","alt+4":"app:toggleReplTab","alt+l":"diff:nextSource","alt+h":"diff:back","alt+r":"help:dismiss","alt+e":"diff:nextFile","alt+n":"diff:previousFile","alt+a":"historySearch:next","alt+u":"diff:dismiss","alt+m":"theme:editCustom","alt+g":"transcript:toggleShowAll","alt+c":"historySearch:cycleScope","alt+s":"theme:toggleSyntaxHighlighting"}'
    ;;
  *) old='{}' ;;
esac

if $prune; then
  if [ ! -f "$target" ]; then
    echo "Não há $target: nada a tirar."
    exit 0
  fi
  if ! jq empty "$target" 2> /dev/null; then
    echo "✘ $target não é JSON válido: nada foi gravado. Corrija o arquivo e rode de novo." >&2
    exit 1
  fi
  if [ ! -w "$target" ]; then
    echo "✘ $target é só de leitura: nada foi gravado." >&2
    exit 1
  fi
  gone=$(jq -r --argjson old "$old" '
    [.bindings[]? | select(.context == "Global") | .bindings // {} | to_entries[]
     | select($old[.key] == .value) | "\(.key) → \(.value)"] | unique | .[]' "$target")
  if [ -z "$gone" ]; then
    echo "Nenhum atalho antigo do $mod em $target."
    exit 0
  fi
  echo "Atalhos antigos do $mod que vão sair de $target:"
  echo "$gone" | sed 's/^/  /'
  if ! $yes; then
    read -r -p "Tirar? [s/N] " answer
    case "$answer" in s | S | sim | Sim) ;; *) echo "Nada mudou."; exit 0 ;; esac
  fi
  cp "$target" "$target.bak"
  tmp=$(mktemp)
  jq --argjson old "$old" '
    .bindings |= map(if .context == "Global"
      then .bindings |= with_entries(select($old[.key] != .value))
      else . end)' "$target" > "$tmp"
  cat "$tmp" > "$target" && rm -f "$tmp"
  echo "✔ Tirados. Cópia anterior em $target.bak."
  exit 0
fi

example=$root/mods/$mod/keybindings.example.json
[ -f "$example" ] || { echo "Não achei $example" >&2; exit 1; }

if [ ! -f "$target" ]; then
  mkdir -p "$(dirname "$target")"
  cp "$example" "$target"
  echo "✔ $target criado com os atalhos do $mod."
  exit 0
fi
if ! jq empty "$target" 2> /dev/null; then
  echo "✘ $target não é JSON válido: nada foi gravado. Corrija o arquivo e rode de novo." >&2
  exit 1
fi
cp "$target" "$target.bak"

wanted=$(jq '[.bindings[] | select(.context == "Global") | .bindings] | add // {}' "$example")
jq -r --argjson want "$wanted" '
  ([.bindings[]? | select(.context == "Global") | .bindings] | add // {}) as $have
  | $want | to_entries[]
  | select($have[.key] != null and $have[.key] != .value)
  | "  ⚠ \(.key) já faz \($have[.key]); mantido (o \(.value) fica sem tecla)"' "$target"

tmp=$(mktemp)
jq --argjson want "$wanted" '
  if any(.bindings[]?; .context == "Global")
  then .bindings |= map(if .context == "Global" then .bindings = ($want + .bindings) else . end)
  else .bindings = ((.bindings // []) + [{ context: "Global", bindings: $want }])
  end' "$target" > "$tmp"
cat "$tmp" > "$target" && rm -f "$tmp"
echo "✔ Atalhos do $mod juntados em $target (cópia anterior em $target.bak)."
if [ "$(jq --argjson old "$old" '[.bindings[]? | select(.context == "Global") | .bindings // {} | to_entries[] | select($old[.key] == .value)] | length' "$target")" -gt 0 ]; then
  echo "  Há atalhos antigos do $mod no arquivo: rode com --prune para tirá-los."
fi
echo "  O Claude Code relê o arquivo sozinho; se não pegar, reinicie."
