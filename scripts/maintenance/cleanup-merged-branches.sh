#!/usr/bin/env bash
set -euo pipefail

# Dünne Hülle — die Implementierung lebt EINMAL in
# cleanup-merged-branches.mjs (Review-Fund3: kein zweites Logik-Duplikat).
# Beide Aufrufnamen bleiben dokumentiert (docs/CI.md §7).
#
# Aufruf:
#   ./scripts/maintenance/cleanup-merged-branches.sh --dry-run
#   ./scripts/maintenance/cleanup-merged-branches.sh --execute
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
exec node "$SCRIPT_DIR/cleanup-merged-branches.mjs" "$@"
