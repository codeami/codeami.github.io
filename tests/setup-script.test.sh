#!/usr/bin/env bash
# Shell test for broman-os/start/setup.sh (runs strictly in --dry-run mode; never installs on this host).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SCRIPT="$ROOT/broman-os/start/setup.sh"
HTML="$ROOT/broman-os/start/index.html"

fail() { printf 'FAIL: %s\n' "$*" >&2; exit 1; }
pass() { printf 'PASS: %s\n' "$*"; }

[ -f "$SCRIPT" ] || fail "setup.sh missing at $SCRIPT"
[ -f "$HTML" ] || fail "index.html missing at $HTML"

# 1. Bash syntax check
bash -n "$SCRIPT" || fail "bash -n syntax check failed"
pass "setup.sh passes bash -n"

# 2. Hard safety rule: no line contains sudo -i or root shell escalations
if grep -En 'sudo[[:space:]]+(-i|-s|su|bash|sh)\b' "$SCRIPT"; then
  fail "setup.sh contains a forbidden root-shell invocation"
fi
pass "setup.sh contains no sudo -i or root shell commands"

# 3. Verify --dry-run changes nothing in an isolated HOME and prints a clean PASTE THIS BACK block
TMP_HOME="$(mktemp -d "${TMPDIR:-/tmp}/setup-test-home.XXXXXX")"
TMP_WORK="$(mktemp -d "${TMPDIR:-/tmp}/setup-test-work.XXXXXX")"
trap 'rm -rf "$TMP_HOME" "$TMP_WORK"' EXIT

OUT_INSTALL="$(HOME="$TMP_HOME" BROMANOS_HOME="$TMP_HOME/BromanOS" bash "$SCRIPT" --dry-run)"
[ ! -e "$TMP_HOME/BromanOS" ] || fail "--dry-run created $TMP_HOME/BromanOS"
pass "--dry-run exits 0 and writes nothing to disk"

check_paste_block() {
  local label="$1"
  local output="$2"
  local block
  block="$(printf '%s\n' "$output" | awk '/^===== PASTE THIS BACK =====$/{flag=1} flag{print} /^===========================$/{flag=0}')"
  [ -n "$block" ] || fail "$label: missing PASTE THIS BACK block"

  local key
  for key in macos_version chip free_disk tailscale_state tailscale_machine bromni_chat remote_access; do
    printf '%s\n' "$block" | grep -Eq "^${key}: .+" || fail "$label: missing or empty field '$key' in paste-back block"
  done

  # Must never leak IPv4 addresses, emails, or API keys in paste-back block
  if printf '%s\n' "$block" | grep -Eq '([0-9]{1,3}\.){3}[0-9]{1,3}'; then
    fail "$label: paste-back block leaked an IPv4 address"
  fi
  if printf '%s\n' "$block" | grep -q '@'; then
    fail "$label: paste-back block leaked an email or @ handle"
  fi
  if printf '%s\n' "$block" | grep -Eiq '(sk-|AIza|ghp_|tskey-|password|secret)'; then
    fail "$label: paste-back block leaked a credential marker"
  fi
  pass "$label: paste-back block format and redaction checks passed"
}

check_paste_block "install --dry-run" "$OUT_INSTALL"
printf '%s\n' "$OUT_INSTALL" | grep -Fq 'bromni_chat: not installed yet' || fail "expected bromni_chat: not installed yet in dry-run"
pass "install --dry-run reports bromni_chat: not installed yet"

# 4. Verify --off --dry-run
OUT_OFF="$(HOME="$TMP_HOME" BROMANOS_HOME="$TMP_HOME/BromanOS" bash "$SCRIPT" --off --dry-run)"
check_paste_block "off --dry-run" "$OUT_OFF"
printf '%s\n' "$OUT_OFF" | grep -Fq 'remote_access: off' || fail "--off --dry-run did not report remote_access: off"
printf '%s\n' "$OUT_OFF" | grep -Fq 'com.openssh.sshd' || fail "--off --dry-run did not show sshd disable step"
pass "--off --dry-run reports remote_access: off"

# 5. Verify --bundle-path SHA-256 check (pass on matching digest, fail on mismatch)
DUMMY_ZIP="$TMP_WORK/bromni-chat-dummy.zip"
printf 'dummy-zip-bytes-for-sha256-test\n' > "$DUMMY_ZIP"
if command -v shasum >/dev/null 2>&1; then
  GOOD_SHA="$(shasum -a 256 "$DUMMY_ZIP" | awk '{print $1}')"
else
  GOOD_SHA="$(sha256sum "$DUMMY_ZIP" | awk '{print $1}')"
fi
BAD_SHA="0000000000000000000000000000000000000000000000000000000000000000"

OUT_BUNDLE="$(HOME="$TMP_HOME" BROMANOS_HOME="$TMP_HOME/BromanOS" bash "$SCRIPT" --dry-run --bundle-path "$DUMMY_ZIP" --bundle-sha256 "$GOOD_SHA")"
printf '%s\n' "$OUT_BUNDLE" | grep -Fq 'SHA-256 verified.' || fail "--bundle-path --dry-run did not verify matching SHA-256"
pass "--bundle-path --dry-run accepts matching SHA-256"

if HOME="$TMP_HOME" BROMANOS_HOME="$TMP_HOME/BromanOS" bash "$SCRIPT" --dry-run --bundle-path "$DUMMY_ZIP" --bundle-sha256 "$BAD_SHA" >/dev/null 2>&1; then
  fail "--bundle-path accepted a wrong SHA-256"
fi
pass "--bundle-path rejects mismatched SHA-256"

# 6. Verify index.html has noindex, UPI_ID_PLACEHOLDER, pilot draft tags, and no sudo -i
grep -Fq '<meta name="robots" content="noindex">' "$HTML" || fail "index.html missing noindex meta"
grep -Fq 'UPI_ID_PLACEHOLDER' "$HTML" || fail "index.html missing UPI_ID_PLACEHOLDER"
grep -Fq 'pilot draft' "$HTML" || fail "index.html missing pilot draft markers"
if grep -En 'sudo[[:space:]]+-i\b' "$HTML"; then
  fail "index.html contains sudo -i"
fi
pass "index.html static checks passed"

printf '\nAll setup-script tests passed.\n'
