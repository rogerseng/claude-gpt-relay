#!/usr/bin/env bash
# Cerebro: SessionStart hook for Claude Code.
# Prints the Cerebro briefing so it lands in Claude's context at the start of every session.
# Config lives in ~/.config/relay/env:
#   RELAY_URL=https://your-relay.vercel.app
#   RELAY_CLAUDE_TOKEN=relay_claude_...

set -u

# ~/.config/cerebro/env is used when it exists; the original ~/.config/relay/env keeps working.
if [ -z "${RELAY_ENV_FILE:-}" ] && [ -f "$HOME/.config/cerebro/env" ]; then RELAY_ENV_FILE="$HOME/.config/cerebro/env"; fi
CONFIG="${RELAY_ENV_FILE:-$HOME/.config/relay/env}"
if [ -f "$CONFIG" ]; then
  set -a
  # shellcheck disable=SC1090
  . "$CONFIG"
  set +a
fi

if [ -z "${RELAY_URL:-}" ] || [ -z "${RELAY_CLAUDE_TOKEN:-}" ]; then
  echo "Cerebro: not configured. Put RELAY_URL and RELAY_CLAUDE_TOKEN in $CONFIG."
  exit 0
fi

# Claude Code sends the hook a JSON payload on stdin. After a compaction, peek
# so the briefing comes back without marking anything new as seen.
input=""
if [ ! -t 0 ]; then input="$(cat 2>/dev/null || true)"; fi
peek=false
case "$input" in
  *'"source":"compact"'* | *'"source": "compact"'*) peek=true ;;
esac

surface="${RELAY_SURFACE:-code}"
url="${RELAY_URL%/}/api/v1/briefing?format=text&surface=${surface}&peek=${peek}"

if out="$(curl -fsS --max-time "${RELAY_TIMEOUT:-8}" -H "Authorization: Bearer ${RELAY_CLAUDE_TOKEN}" "$url" 2>&1)"; then
  printf '%s\n' "$out"
else
  echo "Cerebro: couldn't load the briefing right now (${out}). Call the relay_briefing tool if you need it."
fi
exit 0
