# Shared paths for verify-jean helpers. Source from the other scripts.
# shellcheck shell=bash

SKILL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REPO_ROOT="$(cd "$SKILL_DIR/../../.." && pwd)"
RUN_DIR="$SKILL_DIR/.run"
ENV_FILE="$RUN_DIR/env"
PID_FILE="$RUN_DIR/pid"
LOG_FILE="$RUN_DIR/jean-server.log"
ARTIFACTS_DIR="$SKILL_DIR/artifacts"
REAL_APP_DATA="${HOME}/Library/Application Support/com.jean.desktop"

load_run_env() {
  if [[ ! -f "$ENV_FILE" ]]; then
    echo "verify-jean: no run env at $ENV_FILE (run scripts/launch first)" >&2
    return 1
  fi
  # shellcheck disable=SC1090
  source "$ENV_FILE"
}

assert_isolated_data_dir() {
  local dir="$1"
  if [[ -z "$dir" ]]; then
    echo "verify-jean: empty JEAN_DATA_DIR" >&2
    return 1
  fi
  case "$dir" in
    "$REAL_APP_DATA"|"$REAL_APP_DATA"/*)
      echo "verify-jean: refusing to use the user's Jean data dir: $dir" >&2
      return 1
      ;;
  esac
  case "$dir" in
    /tmp/jean-verify-*|"${TMPDIR%/}"/jean-verify-*)
      ;;
    *)
      echo "verify-jean: data dir is not an isolated jean-verify path: $dir" >&2
      return 1
      ;;
  esac
}

run_pid_alive() {
  local pid="$1"
  [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null
}
