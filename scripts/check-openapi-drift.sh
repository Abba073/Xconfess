#!/usr/bin/env bash
# check-openapi-drift.sh — Verify API routes and reviewed consumer contract sources.
#
# The checked-in snapshot records the route count and fingerprints of backend
# response sources and frontend consumer types. Generated clients are optional:
# they are ignored by Git and are not required for clean-checkout CI.
#
# Exit codes:
#   0 — snapshot is current or check is skipped (backend not running)
#   1 — drift detected or snapshot is missing
#
# Usage (from repo root):
#   bash scripts/check-openapi-drift.sh
#
# In CI the backend is not running, so the route and source snapshots are checked.
#
# To regenerate the snapshot after updating routes:
#   npx tsx xconfess-frontend/scripts/generate-openapi-client.ts
#   bash scripts/check-openapi-drift.sh --update-snapshot
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
SNAPSHOT_FILE="$SCRIPT_DIR/.api-snapshot.json"
BACKEND_SRC="$REPO_ROOT/xconfess-backend/src"
UPDATE_SNAPSHOT="${1:-}"
DRIFT=0
cd "$REPO_ROOT"
CONTRACT_SOURCE_FILES=(
  "xconfess-backend/src/auth/auth.controller.ts"
  "xconfess-backend/src/auth/dto/login.dto.ts"
  "xconfess-backend/src/auth/dto/register.dto.ts"
  "xconfess-backend/src/confession/confession.controller.ts"
  "xconfess-backend/src/confession/dto/confession-response.dto.ts"
  "xconfess-backend/src/confession/dto/get-confessions.dto.ts"
  "xconfess-backend/src/messages/messages.controller.ts"
  "xconfess-backend/src/messages/messages.service.ts"
  "xconfess-backend/src/messages/dto/message.dto.ts"
  "xconfess-backend/src/notifications/notifications.controller.ts"
  "xconfess-backend/src/notifications/services/notification.service.ts"
  "xconfess-backend/src/notifications/dto/notification.dto.ts"
  "xconfess-backend/src/data-export/data-export.controller.ts"
  "xconfess-backend/src/data-export/data-export.service.ts"
  "xconfess-backend/src/stellar/stellar.controller.ts"
  "xconfess-backend/src/stellar/dto/stellar-config-response.dto.ts"
  "xconfess-backend/src/common/filters/http-exception.filter.ts"
  "xconfess-backend/src/common/validation/api-contracts.fixture.ts"
  "xconfess-backend/src/common/validation/openapi-contract-validator.spec.ts"
  "xconfess-backend/src/common/validation/openapi-contract-validator.ts"
  "xconfess-frontend/app/lib/api/auth.ts"
  "xconfess-frontend/app/lib/api/authService.ts"
  "xconfess-frontend/app/lib/api/confessions.ts"
  "xconfess-frontend/app/(dashboard)/messages/page.tsx"
  "xconfess-frontend/app/types/notifications.ts"
  "xconfess-frontend/app/lib/api/notification.ts"
  "xconfess-frontend/app/lib/api/client.ts"
  "xconfess-frontend/app/lib/api/errors.ts"
  "xconfess-frontend/app/lib/api/stellar.ts"
  "xconfess-frontend/app/lib/types/stellar.ts"
)

echo "=== OpenAPI / API Artifact Drift Check ==="
echo ""

# ---------------------------------------------------------------------------
# Helper: extract route paths declared in NestJS controllers
# Looks for @Get(), @Post(), @Patch(), @Put(), @Delete() decorators and
# their string arguments to build a sorted list of declared routes.
# ---------------------------------------------------------------------------
extract_controller_routes() {
  local src_dir="$1"
  # Find all controller files and extract decorator paths
  find "$src_dir" -name '*.controller.ts' -not -path '*/node_modules/*' \
    -exec grep -hoP "@(Get|Post|Patch|Put|Delete)\('?\K[^')]*(?='?\))" {} \; \
    | grep -v '^\s*$' \
    | sort -u
}

# ---------------------------------------------------------------------------
# Check 1: snapshot file exists
# ---------------------------------------------------------------------------
echo "─── Check 1: snapshot file ───"
if [[ ! -f "$SNAPSHOT_FILE" ]]; then
  echo "  ❌ Missing snapshot: $SNAPSHOT_FILE"
  echo ""
  echo "  Run the following to create the initial snapshot:"
  echo "    npx tsx xconfess-frontend/scripts/generate-openapi-client.ts"
  echo "    bash scripts/check-openapi-drift.sh --update-snapshot"
  exit 1
fi
echo "  ✅ Snapshot file found"
echo ""

# ---------------------------------------------------------------------------
# Check 2: generated client files exist
# ---------------------------------------------------------------------------
echo "─── Check 2: generated client files ───"
GENERATED_DIR="$REPO_ROOT/xconfess-frontend/app/lib/api/generated"
MISSING_FILES=()

for f in types.ts api.ts index.ts; do
  if [[ ! -f "$GENERATED_DIR/$f" ]]; then
    MISSING_FILES+=("$f")
  fi
done

if [[ ${#MISSING_FILES[@]} -eq 3 ]]; then
  echo "  ℹ  Generated outputs are absent (they are intentionally not committed)"
  echo "     The checked-in contract fixtures are validated separately in CI."
elif [[ ${#MISSING_FILES[@]} -gt 0 ]]; then
  echo "  ❌ Missing generated files in $GENERATED_DIR:"
  for f in "${MISSING_FILES[@]}"; do
    echo "     - $f"
  done
  echo ""
  echo "  Regenerate with:"
  echo "    npx tsx xconfess-frontend/scripts/generate-openapi-client.ts"
  DRIFT=1
else
  echo "  ✅ All generated client files present"
fi
echo ""

# ---------------------------------------------------------------------------
# Check 3: controller route count consistency
# The snapshot records the number of controller routes at generation time.
# If the current count differs, regeneration is required.
# ---------------------------------------------------------------------------
echo "─── Check 3: controller route consistency ───"

if ! command -v python3 &>/dev/null; then
  echo "  ⚠  python3 not found — skipping snapshot comparison"
else
  SNAPSHOT_ROUTE_COUNT=$(python3 -c "
import json, sys
try:
    with open('$SNAPSHOT_FILE') as f:
        data = json.load(f)
    print(data.get('controllerRouteCount', -1))
except Exception as e:
    print(-1)
" 2>/dev/null)

  CURRENT_ROUTES=$(extract_controller_routes "$BACKEND_SRC")
  CURRENT_ROUTE_COUNT=$(echo "$CURRENT_ROUTES" | grep -c '.' || echo 0)

  echo "  Snapshot route count: $SNAPSHOT_ROUTE_COUNT"
  echo "  Current route count:  $CURRENT_ROUTE_COUNT"

  if [[ "$SNAPSHOT_ROUTE_COUNT" -eq -1 ]]; then
    echo "  ⚠  Could not read snapshot route count — snapshot may be malformed"
    DRIFT=1
  elif [[ "$SNAPSHOT_ROUTE_COUNT" -ne "$CURRENT_ROUTE_COUNT" ]]; then
    echo "  ❌ Route count mismatch — API routes have been added or removed"
    echo "     Regenerate the client and update the snapshot:"
    echo "       npx tsx xconfess-frontend/scripts/generate-openapi-client.ts"
    echo "       bash scripts/check-openapi-drift.sh --update-snapshot"
    DRIFT=1
  else
    echo "  ✅ Route count matches snapshot"
  fi
fi
echo ""

# ---------------------------------------------------------------------------
# Check 4: source fingerprints for contract-critical files
# Any source change requires reviewing the fixtures and refreshing this baseline.
# ---------------------------------------------------------------------------
echo "─── Check 4: consumer contract source fingerprints ───"
CURRENT_CONTRACT_HASH=$(
  sha256sum -- "${CONTRACT_SOURCE_FILES[@]}" | sha256sum | awk '{print $1}'
)
SNAPSHOT_CONTRACT_HASH=$(python3 -c \
  "import json,sys; print(json.load(open(sys.argv[1])).get('contractSourceHash', ''))" \
  "$SNAPSHOT_FILE")
if [[ -z "$SNAPSHOT_CONTRACT_HASH" || "$CURRENT_CONTRACT_HASH" != "$SNAPSHOT_CONTRACT_HASH" ]]; then
  echo "  ❌ Contract sources changed or their fingerprint is missing."
  echo "     Review API_CONTRACT_FIXTURES and refresh the snapshot if intentional."
  DRIFT=1
else
  echo "  ✅ Backend and consumer contract sources match the snapshot"
fi
echo ""

# ---------------------------------------------------------------------------
# Check 5: snapshot timestamp vs generated files (freshness)
# If generated files are older than the most recently modified controller,
# they may be stale.
# ---------------------------------------------------------------------------
echo "─── Check 5: generated file freshness ───"

NEWEST_CONTROLLER=$(find "$BACKEND_SRC" -name '*.controller.ts' -not -path '*/node_modules/*' \
  -printf '%T@ %p\n' 2>/dev/null | sort -rn | head -1 | awk '{print $2}' || true)

if [[ -n "$NEWEST_CONTROLLER" && -f "$GENERATED_DIR/api.ts" ]]; then
  if [[ "$NEWEST_CONTROLLER" -nt "$GENERATED_DIR/api.ts" ]]; then
    echo "  ⚠  $(basename "$NEWEST_CONTROLLER") is newer than generated api.ts"
    echo "     Consider regenerating the client if routes changed."
  else
    echo "  ✅ Generated files are at least as new as the newest controller"
  fi
else
  echo "  ℹ  Generated api.ts is absent — freshness check is not applicable"
fi
echo ""

# ---------------------------------------------------------------------------
# --update-snapshot: write a new snapshot based on current source
# ---------------------------------------------------------------------------
if [[ "$UPDATE_SNAPSHOT" == "--update-snapshot" ]]; then
  echo "─── Updating snapshot ───"
  CURRENT_ROUTES=$(extract_controller_routes "$BACKEND_SRC")
  CURRENT_ROUTE_COUNT=$(echo "$CURRENT_ROUTES" | grep -c '.' || echo 0)
  CURRENT_CONTRACT_HASH=$(
    sha256sum -- "${CONTRACT_SOURCE_FILES[@]}" | sha256sum | awk '{print $1}'
  )

  python3 - "$SNAPSHOT_FILE" "$CURRENT_ROUTE_COUNT" "$CURRENT_CONTRACT_HASH" <<'PY'
import datetime
import json
import pathlib
import sys

snapshot_path = pathlib.Path(sys.argv[1])
route_count = int(sys.argv[2])
snapshot = {
    "generatedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(),
    "controllerRouteCount": route_count,
    "contractSourceHash": sys.argv[3],
    "note": "Refresh only after reviewing the API consumer contract fixtures.",
}
snapshot_path.write_text(json.dumps(snapshot, indent=2) + "\n")
print(f"  Snapshot written: {snapshot_path}")
PY
  echo ""
  echo "  ✅ Snapshot updated. Review it with the API contract fixtures before committing."
  exit 0
fi

# ---------------------------------------------------------------------------
# Summary
# ---------------------------------------------------------------------------
if [[ "$DRIFT" -ne 0 ]]; then
  echo "❌ API artifact drift detected."
  echo "   Regenerate the OpenAPI client and re-run this check:"
  echo "     npx tsx xconfess-frontend/scripts/generate-openapi-client.ts"
  echo "     bash scripts/check-openapi-drift.sh --update-snapshot"
  echo ""
  echo "   See docs/API_ARTIFACT_GENERATION.md for details."
  exit 1
else
  echo "✅ API artifact checks passed."
  exit 0
fi
