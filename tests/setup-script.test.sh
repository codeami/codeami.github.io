#!/usr/bin/env bash
# Shell test for broman-os/start/setup.sh (runs strictly in --dry-run mode; never installs on this host).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SCRIPT="$ROOT/broman-os/start/setup.sh"

fail() { printf 'FAIL: %s\n' "$*" >&2; exit 1; }
pass() { printf 'PASS: %s\n' "$*"; }

[ -f "$SCRIPT" ] || fail "setup.sh missing at $SCRIPT"

# 1. Bash syntax check, versioning, pinned copy, SHA256SUMS, and CHANGELOG.md
bash -n "$SCRIPT" || fail "bash -n syntax check failed"
pass "setup.sh passes bash -n"

START_DIR="$ROOT/broman-os/start"
SCRIPT_VER="$(sed -n 's/^VERSION="\([^"]*\)"$/\1/p' "$SCRIPT" | head -n 1)"
[ -n "$SCRIPT_VER" ] || fail "setup.sh missing VERSION=\"...\" line"
VER_OUT="$(bash "$SCRIPT" --version)"
[ "$VER_OUT" = "broman-setup $SCRIPT_VER" ] || fail "setup.sh --version returned '$VER_OUT', expected 'broman-setup $SCRIPT_VER'"

PINNED_SCRIPT="$START_DIR/setup-${SCRIPT_VER}.sh"
[ -f "$PINNED_SCRIPT" ] || fail "pinned versioned script missing at $PINNED_SCRIPT"
[ -x "$PINNED_SCRIPT" ] || fail "pinned versioned script is not executable: $PINNED_SCRIPT"
bash -n "$PINNED_SCRIPT" || fail "pinned script $PINNED_SCRIPT failed bash -n"
cmp -s "$SCRIPT" "$PINNED_SCRIPT" || fail "setup.sh and $PINNED_SCRIPT differ"

SHA_FILE="$START_DIR/SHA256SUMS"
[ -f "$SHA_FILE" ] || fail "SHA256SUMS missing at $SHA_FILE"
grep -Eq "^[0-9a-f]{64}  setup-${SCRIPT_VER}\.sh$" "$SHA_FILE" || fail "SHA256SUMS missing valid entry for setup-${SCRIPT_VER}.sh"
if command -v shasum >/dev/null 2>&1; then
  ( cd "$START_DIR" && shasum -a 256 -c SHA256SUMS >/dev/null ) || fail "SHA256SUMS verification failed (shasum)"
elif command -v sha256sum >/dev/null 2>&1; then
  ( cd "$START_DIR" && sha256sum -c SHA256SUMS >/dev/null ) || fail "SHA256SUMS verification failed (sha256sum)"
else
  fail "neither shasum nor sha256sum available to verify SHA256SUMS"
fi

CHANGELOG="$START_DIR/CHANGELOG.md"
[ -f "$CHANGELOG" ] || fail "CHANGELOG.md missing at $CHANGELOG"
grep -Fq "$SCRIPT_VER" "$CHANGELOG" || fail "CHANGELOG.md does not mention $SCRIPT_VER"
grep -Fq "setup-${SCRIPT_VER}.sh" "$CHANGELOG" || fail "CHANGELOG.md does not mention setup-${SCRIPT_VER}.sh"

if grep -Fqi "sends nothing off your Mac" "$SCRIPT"; then
  fail "setup.sh still contains inaccurate 'sends nothing off your Mac' claim"
fi
if grep -Fqi "Tailscale SSH rule" "$SCRIPT"; then
  fail "setup.sh still contains misleading 'Tailscale SSH rule' wording"
fi
pass "versioning ($SCRIPT_VER), pinned copy, SHA256SUMS verification, and CHANGELOG.md passed"

TMP_HOME="$(mktemp -d "${TMPDIR:-/tmp}/setup-test-home.XXXXXX")"
TMP_WORK="$(mktemp -d "${TMPDIR:-/tmp}/setup-test-work.XXXXXX")"
trap 'rm -rf "$TMP_HOME" "$TMP_WORK"' EXIT

# 2. Hard safety rule: refuses to run as root, and never reaches sudo in --dry-run
STUB_ROOT="$TMP_WORK/stub-root"
STUB_SUDO="$TMP_WORK/stub-sudo"
SUDO_LOG="$TMP_WORK/sudo-calls.log"
mkdir -p "$STUB_ROOT" "$STUB_SUDO"
printf '#!/bin/sh\nif [ "$1" = "-u" ]; then echo 0; else echo root; fi\n' > "$STUB_ROOT/id"
printf '#!/bin/sh\necho "$@" >> "%s"\nexit 1\n' "$SUDO_LOG" > "$STUB_SUDO/sudo"
chmod +x "$STUB_ROOT/id" "$STUB_SUDO/sudo"

for mode in "--dry-run" "--on --dry-run" "--off --dry-run" "--claude-only --dry-run"; do
  # shellcheck disable=SC2086
  if ROOT_OUT="$(PATH="$STUB_ROOT:$PATH" HOME="$TMP_HOME" BROMANOS_HOME="$TMP_HOME/BromanOS" BROMAN_REVIEW_DIR="$TMP_HOME/BromanReview" bash "$SCRIPT" $mode 2>&1)"; then
    fail "setup.sh $mode ran as root instead of refusing"
  fi
  printf '%s\n' "$ROOT_OUT" | grep -Fqi 'do not run this script as root' || fail "setup.sh $mode failed as root without the root refusal message"
done
pass "setup.sh refuses to run as root"

# Every run below must behave as a normal user, even when this test itself runs as root (CI container).
STUB_USER="$TMP_WORK/stub-user"
mkdir -p "$STUB_USER"
printf '#!/bin/sh\nif [ "$1" = "-u" ]; then echo 501; else echo tester; fi\n' > "$STUB_USER/id"
chmod +x "$STUB_USER/id"
export PATH="$STUB_USER:$PATH"

for mode in "--dry-run" "--on --dry-run" "--off --dry-run" "--claude-only --dry-run"; do
  # shellcheck disable=SC2086
  SUDO_OUT="$(PATH="$STUB_SUDO:$PATH" HOME="$TMP_HOME" BROMANOS_HOME="$TMP_HOME/BromanOS" BROMAN_REVIEW_DIR="$TMP_HOME/BromanReview" bash "$SCRIPT" $mode 2>&1)"
  if printf '%s\n' "$SUDO_OUT" | grep -Eq 'sudo[[:space:]]+(-i|-s|su|bash|sh)([[:space:]]|$)'; then
    fail "setup.sh $mode output offers a root-shell command"
  fi
done
[ ! -s "$SUDO_LOG" ] || fail "setup.sh --dry-run called sudo: $(cat "$SUDO_LOG")"
pass "--dry-run never calls sudo or offers a root shell"

# 3. Verify --dry-run changes nothing in an isolated HOME and prints a clean PASTE THIS BACK block

OUT_INSTALL="$(HOME="$TMP_HOME" BROMANOS_HOME="$TMP_HOME/BromanOS" bash "$SCRIPT" --dry-run)"
[ ! -e "$TMP_HOME/BromanOS" ] || fail "--dry-run created $TMP_HOME/BromanOS"
[ ! -e "$TMP_HOME/.ssh" ] || fail "--dry-run created $TMP_HOME/.ssh"
if printf '%s\n' "$OUT_INSTALL" | grep -Fq 'broman-pilot'; then
  fail "plain --dry-run previewed adding the pilot SSH key (remote access must stay off)"
fi
OUT_ON="$(HOME="$TMP_HOME" BROMANOS_HOME="$TMP_HOME/BromanOS" bash "$SCRIPT" --on --dry-run)"
[ ! -e "$TMP_HOME/BromanOS" ] || fail "--on --dry-run created $TMP_HOME/BromanOS"
[ ! -e "$TMP_HOME/.ssh" ] || fail "--on --dry-run created $TMP_HOME/.ssh"
printf '%s\n' "$OUT_ON" | grep -Fq 'broman-pilot' || fail "--on --dry-run did not mention broman-pilot SSH key"
printf '%s\n' "$OUT_ON" | grep -Fq 'PasswordAuthentication no' || fail "--on --dry-run did not show PasswordAuthentication no"
printf '%s\n' "$OUT_ON" | grep -Fq 'KbdInteractiveAuthentication no' || fail "--on --dry-run did not show KbdInteractiveAuthentication no"
if HOME="$TMP_HOME" BROMANOS_HOME="$TMP_HOME/BromanOS" bash "$SCRIPT" --on --off --dry-run >/dev/null 2>&1; then
  fail "--on --off together were accepted"
fi
pass "--dry-run writes nothing and leaves remote access off; --on --dry-run previews key-only SSH rules"

check_paste_block() {
  local label="$1"
  local output="$2"
  local block
  block="$(printf '%s\n' "$output" | awk '/^===== PASTE THIS BACK =====$/{flag=1} flag{print} /^===========================$/{flag=0}')"
  [ -n "$block" ] || fail "$label: missing PASTE THIS BACK block"

  local key
  for key in script_version macos_version chip free_disk tailscale_state tailscale_machine bromni_chat remote_access; do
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
printf '%s\n' "$OUT_OFF" | grep -Fq 'broman-pilot' || fail "--off --dry-run did not show broman-pilot key removal"
pass "--off --dry-run reports remote_access: off and key removal"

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

# 6. Hermetic behavioral test (no real sudo, no host writes) for key-only SSH drop-in,
#    authorized_keys add/idempotency, and exact key removal in both --off and remote-off.sh
HERM_HOME="$TMP_WORK/herm-home"
HERM_BIN="$TMP_WORK/herm-bin"
HERM_APP="$TMP_WORK/Tailscale.app"
HERM_DROPIN="$TMP_WORK/sshd_config.d/90-broman-tailscale.conf"
HERM_SSHD_STATE="$TMP_WORK/sshd.enabled"
OTHER_KEY="ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOTHERUSERKEYEXAMPLE000000000000000000000000 owner@mac"
PILOT_KEY='from="100.64.0.0/10,fd7a:115c:a1e0::/48",no-port-forwarding,no-agent-forwarding,no-X11-forwarding ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIIt1MvbeRJwAmmTymKW30qg/rV3cFLjYNR+Pqkv1CkAS broman-pilot'

mkdir -p "$HERM_HOME/.ssh" "$HERM_BIN" "$HERM_APP/Contents/MacOS"
printf '%s\n' "$OTHER_KEY" > "$HERM_HOME/.ssh/authorized_keys"
chmod 700 "$HERM_HOME/.ssh"
chmod 600 "$HERM_HOME/.ssh/authorized_keys"

cat > "$HERM_APP/Contents/MacOS/Tailscale" <<'EOF'
#!/bin/sh
printf '{"BackendState":"Running","Self":{"HostName":"test-macbook"}}\n'
EOF
cat > "$HERM_BIN/uname" <<'EOF'
#!/bin/sh
if [ "${1:-}" = "-m" ]; then echo arm64; else echo Darwin; fi
EOF
cat > "$HERM_BIN/sw_vers" <<'EOF'
#!/bin/sh
echo 15.3
EOF
cat > "$HERM_BIN/open" <<'EOF'
#!/bin/sh
exit 0
EOF
cat > "$HERM_BIN/launchctl" <<EOF
#!/bin/sh
case "\$1" in
  print-disabled)
    if [ -f "$HERM_SSHD_STATE" ]; then echo '"com.openssh.sshd" => enabled'; else echo '"com.openssh.sshd" => disabled'; fi
    ;;
  print)
    [ -f "$HERM_SSHD_STATE" ]
    ;;
  *)
    exit 0
    ;;
esac
EOF
cat > "$HERM_BIN/sudo" <<EOF
#!/bin/sh
set -eu
case "\${1:-}" in
  -v) exit 0 ;;
  /usr/bin/install)
    shift
    case "\$*" in
      *"$TMP_WORK"*) install "\$@" ;;
      *) echo "refused install outside tmp: \$*" >&2; exit 1 ;;
    esac
    ;;
  /usr/sbin/sshd)
    exit 0
    ;;
  /bin/launchctl)
    shift
    case "\${1:-}" in
      enable|bootstrap) : > "$HERM_SSHD_STATE" ;;
      bootout|disable) rm -f "$HERM_SSHD_STATE" ;;
    esac
    ;;
  /bin/rm)
    shift
    case "\$*" in
      *"$TMP_WORK"*) rm "\$@" ;;
      *) echo "refused rm outside tmp: \$*" >&2; exit 1 ;;
    esac
    ;;
  *)
    echo "unexpected sudo call: \$*" >&2
    exit 1
    ;;
esac
EOF
chmod +x "$HERM_APP/Contents/MacOS/Tailscale" "$HERM_BIN/uname" "$HERM_BIN/sw_vers" "$HERM_BIN/open" "$HERM_BIN/launchctl" "$HERM_BIN/sudo"

run_herm() {
  PATH="$HERM_BIN:$PATH" \
  HOME="$HERM_HOME" \
  BROMANOS_HOME="$HERM_HOME/BromanOS" \
  BROMAN_SSH_DROPIN="$HERM_DROPIN" \
  BROMAN_TAILSCALE_APP="$HERM_APP" \
  bash "$@"
}

# Plain install leaves remote access OFF: no key, no drop-in, sshd not enabled
HERM_PLAIN="$(run_herm "$SCRIPT")"
check_paste_block "hermetic install" "$HERM_PLAIN"
printf '%s\n' "$HERM_PLAIN" | grep -Fq 'remote_access: off' || fail "plain install did not report remote_access: off"
[ -f "$HERM_HOME/BromanOS/remote-off.sh" ] || fail "plain install did not write remote-off.sh"
[ ! -e "$HERM_DROPIN" ] || fail "plain install created the SSH drop-in"
[ ! -e "$HERM_SSHD_STATE" ] || fail "plain install enabled sshd"
if grep -Fq 'broman-pilot' "$HERM_HOME/.ssh/authorized_keys"; then
  fail "plain install added the broman-pilot SSH key"
fi
pass "plain install leaves remote access OFF (no key, no drop-in, sshd not enabled)"

# --on twice verifies key installation, drop-in rules, and idempotency
HERM_OUT1="$(run_herm "$SCRIPT" --on)"
check_paste_block "hermetic on" "$HERM_OUT1"
printf '%s\n' "$HERM_OUT1" | grep -Fq 'remote_access: on (macOS Remote Login, Tailscale IPs only)' || fail "hermetic --on did not report macOS Remote Login (Tailscale IPs only) on"

grep -Fqx "$OTHER_KEY" "$HERM_HOME/.ssh/authorized_keys" || fail "--on removed pre-existing SSH key"
grep -Fqx "$PILOT_KEY" "$HERM_HOME/.ssh/authorized_keys" || fail "install did not add broman-pilot SSH key"
[ "$(grep -Fcx "$PILOT_KEY" "$HERM_HOME/.ssh/authorized_keys")" -eq 1 ] || fail "expected exactly 1 broman-pilot key line after first install"

run_herm "$SCRIPT" --on >/dev/null
[ "$(grep -Fcx "$PILOT_KEY" "$HERM_HOME/.ssh/authorized_keys")" -eq 1 ] || fail "second --on duplicated broman-pilot key line"

[ -f "$HERM_DROPIN" ] || fail "install did not create SSH drop-in"
grep -Fq 'PermitRootLogin no' "$HERM_DROPIN" || fail "drop-in missing PermitRootLogin no"
grep -Fq 'AllowUsers tester@100.64.0.0/10 tester@fd7a:115c:a1e0::/48' "$HERM_DROPIN" || fail "drop-in missing Tailscale AllowUsers"
grep -Fq 'Match Address 100.64.0.0/10,fd7a:115c:a1e0::/48' "$HERM_DROPIN" || fail "drop-in missing Tailscale Match Address"
grep -Fq 'PasswordAuthentication no' "$HERM_DROPIN" || fail "drop-in missing PasswordAuthentication no"
grep -Fq 'KbdInteractiveAuthentication no' "$HERM_DROPIN" || fail "drop-in missing KbdInteractiveAuthentication no"
grep -Fq 'PubkeyAuthentication yes' "$HERM_DROPIN" || fail "drop-in missing PubkeyAuthentication yes"
bash -n "$HERM_HOME/BromanOS/remote-off.sh" || fail "generated remote-off.sh failed bash -n"
grep -Fq 'System Settings -> General -> Sharing -> Remote Login' "$HERM_HOME/BromanOS/remote-off.sh" || fail "remote-off.sh missing System Settings verification hint"
if grep -Fqi 'Tailscale SSH rule' "$HERM_HOME/BromanOS/remote-off.sh"; then
  fail "remote-off.sh still mentions 'Tailscale SSH rule'"
fi
pass "hermetic --on adds key-only SSH drop-in and the exact prefixed broman-pilot key idempotently; remote-off.sh is valid"

# Verify setup.sh --off removes only the broman-pilot key and the drop-in
HERM_OFF_OUT="$(run_herm "$SCRIPT" --off)"
check_paste_block "hermetic off" "$HERM_OFF_OUT"
printf '%s\n' "$HERM_OFF_OUT" | grep -Fq 'remote_access: off' || fail "hermetic --off did not report remote_access: off"
[ ! -e "$HERM_DROPIN" ] || fail "setup.sh --off did not remove SSH drop-in"
grep -Fqx "$OTHER_KEY" "$HERM_HOME/.ssh/authorized_keys" || fail "setup.sh --off removed pre-existing SSH key"
if grep -Fqx "$PILOT_KEY" "$HERM_HOME/.ssh/authorized_keys"; then
  fail "setup.sh --off left broman-pilot SSH key in authorized_keys"
fi
pass "setup.sh --off removes exact broman-pilot key and drop-in while keeping other keys"

# Turn on again and verify offline remote-off.sh removes the exact broman-pilot key and drop-in too
run_herm "$SCRIPT" --on >/dev/null
grep -Fqx "$PILOT_KEY" "$HERM_HOME/.ssh/authorized_keys" || fail "second --on did not re-add broman-pilot key"
run_herm "$HERM_HOME/BromanOS/remote-off.sh" >/dev/null
[ ! -e "$HERM_DROPIN" ] || fail "remote-off.sh did not remove SSH drop-in"
grep -Fqx "$OTHER_KEY" "$HERM_HOME/.ssh/authorized_keys" || fail "remote-off.sh removed pre-existing SSH key"
if grep -Fqx "$PILOT_KEY" "$HERM_HOME/.ssh/authorized_keys"; then
  fail "remote-off.sh left broman-pilot SSH key in authorized_keys"
fi
pass "remote-off.sh removes exact broman-pilot key and drop-in while keeping other keys"

# 7. Verify --claude-only --dry-run (no install, no writes, no Tailscale/SSH/sudo)
#    and hermetic --claude-only (writes ~/BromanReview/CLAUDE.md with full read-only review contract)
check_claude_paste_block() {
  local label="$1"
  local output="$2"
  local block
  block="$(printf '%s\n' "$output" | awk '/^===== PASTE THIS BACK =====$/{flag=1} flag{print} /^===========================$/{flag=0}')"
  [ -n "$block" ] || fail "$label: missing PASTE THIS BACK block"

  local key
  for key in script_version mode macos_version chip free_disk claude_code review_folder remote_access; do
    printf '%s\n' "$block" | grep -Eq "^${key}: .+" || fail "$label: missing or empty field '$key' in paste-back block"
  done
  printf '%s\n' "$block" | grep -Fq 'mode: claude-only' || fail "$label: expected mode: claude-only"
  printf '%s\n' "$block" | grep -Fq 'remote_access: none (claude-only)' || fail "$label: expected remote_access: none (claude-only)"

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

CLAUDE_DRY_HOME="$TMP_WORK/claude-dry-home"
mkdir -p "$CLAUDE_DRY_HOME"
OUT_CLAUDE_DRY="$(PATH="$STUB_USER:/usr/bin:/bin" HOME="$CLAUDE_DRY_HOME" BROMAN_REVIEW_DIR="$CLAUDE_DRY_HOME/BromanReview" bash "$SCRIPT" --claude-only --dry-run)"
[ ! -e "$CLAUDE_DRY_HOME/BromanReview" ] || fail "--claude-only --dry-run created $CLAUDE_DRY_HOME/BromanReview"
[ ! -e "$CLAUDE_DRY_HOME/BromanOS" ] || fail "--claude-only --dry-run created $CLAUDE_DRY_HOME/BromanOS"
[ ! -e "$CLAUDE_DRY_HOME/.ssh" ] || fail "--claude-only --dry-run created $CLAUDE_DRY_HOME/.ssh"
printf '%s\n' "$OUT_CLAUDE_DRY" | grep -Fq 'curl -fsSL https://claude.ai/install.sh | bash' || fail "--claude-only --dry-run did not print Anthropic official installer command"
printf '%s\n' "$OUT_CLAUDE_DRY" | grep -Fq 'https://code.claude.com/docs/en/setup' || fail "--claude-only --dry-run did not print official docs URL"
printf '%s\n' "$OUT_CLAUDE_DRY" | grep -Fq 'BromanReview/CLAUDE.md' || fail "--claude-only --dry-run did not mention BromanReview/CLAUDE.md"
if printf '%s\n' "$OUT_CLAUDE_DRY" | grep -Fq 'broman-pilot'; then
  fail "--claude-only --dry-run mentioned broman-pilot SSH key"
fi
if printf '%s\n' "$OUT_CLAUDE_DRY" | grep -Fq 'Tailscale-latest-macos.pkg'; then
  fail "--claude-only --dry-run mentioned Tailscale installer"
fi
check_claude_paste_block "claude-only --dry-run" "$OUT_CLAUDE_DRY"
printf '%s\n' "$OUT_CLAUDE_DRY" | grep -Fq 'claude_code: not installed yet' || fail "--claude-only --dry-run expected claude_code: not installed yet"
printf '%s\n' "$OUT_CLAUDE_DRY" | grep -Fq 'review_folder: not created yet' || fail "--claude-only --dry-run expected review_folder: not created yet"
pass "--claude-only --dry-run installs nothing, writes nothing, and previews Anthropic official installer"

for bad_combo in "--claude-only --on --dry-run" "--claude-only --off --dry-run" "--claude-only --dry-run --bundle-path $DUMMY_ZIP"; do
  # shellcheck disable=SC2086
  if HOME="$CLAUDE_DRY_HOME" bash "$SCRIPT" $bad_combo >/dev/null 2>&1; then
    fail "conflicting flags '$bad_combo' were accepted"
  fi
done
pass "--claude-only rejects conflicting mode/bundle flags"

# Hermetic --claude-only run with stub claude + failing curl/sudo proves zero network/sudo/Tailscale/SSH
CLAUDE_HERM_HOME="$TMP_WORK/claude-herm-home"
CLAUDE_HERM_BIN="$TMP_WORK/claude-herm-bin"
CURL_LOG="$TMP_WORK/claude-curl.log"
CLAUDE_SUDO_LOG="$TMP_WORK/claude-sudo.log"
mkdir -p "$CLAUDE_HERM_HOME" "$CLAUDE_HERM_BIN"
cat > "$CLAUDE_HERM_BIN/claude" <<'EOF'
#!/bin/sh
if [ "${1:-}" = "--version" ]; then echo "2.1.100 (Claude Code)"; fi
EOF
cat > "$CLAUDE_HERM_BIN/curl" <<EOF
#!/bin/sh
echo "\$@" >> "$CURL_LOG"
exit 1
EOF
cat > "$CLAUDE_HERM_BIN/sudo" <<EOF
#!/bin/sh
echo "\$@" >> "$CLAUDE_SUDO_LOG"
exit 1
EOF
chmod +x "$CLAUDE_HERM_BIN/claude" "$CLAUDE_HERM_BIN/curl" "$CLAUDE_HERM_BIN/sudo"

OUT_CLAUDE_HERM="$(PATH="$CLAUDE_HERM_BIN:$HERM_BIN:$STUB_USER:/usr/bin:/bin" HOME="$CLAUDE_HERM_HOME" BROMAN_REVIEW_DIR="$CLAUDE_HERM_HOME/BromanReview" bash "$SCRIPT" --claude-only)"
[ ! -s "$CURL_LOG" ] || fail "hermetic --claude-only called curl when claude was already installed"
[ ! -s "$CLAUDE_SUDO_LOG" ] || fail "hermetic --claude-only called sudo"
[ ! -e "$CLAUDE_HERM_HOME/BromanOS" ] || fail "hermetic --claude-only created BromanOS"
[ ! -e "$CLAUDE_HERM_HOME/.ssh" ] || fail "hermetic --claude-only created .ssh"
check_claude_paste_block "hermetic claude-only" "$OUT_CLAUDE_HERM"
printf '%s\n' "$OUT_CLAUDE_HERM" | grep -Fq 'claude_code: installed (2.1.100 Claude Code)' || fail "hermetic --claude-only did not report installed claude version"
printf '%s\n' "$OUT_CLAUDE_HERM" | grep -Fq 'review_folder: ready' || fail "hermetic --claude-only did not report review_folder: ready"

REVIEW_MD_CONTRACT="$CLAUDE_HERM_HOME/BromanReview/CLAUDE.md"
[ -f "$REVIEW_MD_CONTRACT" ] || fail "hermetic --claude-only did not write $REVIEW_MD_CONTRACT"
grep -Fqi 'read-only' "$REVIEW_MD_CONTRACT" || fail "CLAUDE.md missing read-only rule"
grep -Fq 'NEVER edit, overwrite, rename, move, delete, or upload' "$REVIEW_MD_CONTRACT" || fail "CLAUDE.md missing explicit no-edit/no-move/no-upload rule"
grep -Fq 'Anthropic' "$REVIEW_MD_CONTRACT" || fail "CLAUDE.md missing disclosure that Claude Code sends read file contents to Anthropic"
grep -Fq -- '--permission-mode plan' "$REVIEW_MD_CONTRACT" || fail "CLAUDE.md missing read-only plan mode note"
grep -Fq '.gsheet' "$REVIEW_MD_CONTRACT" || fail "CLAUDE.md missing .gsheet shortcut handling"
grep -Fq 'drive.google.com' "$REVIEW_MD_CONTRACT" || fail "CLAUDE.md missing drive.google.com export steps"
for heading in \
  "Structure & Ownership" \
  "Formulas & Compatibility" \
  "What Current Tools or Assistants Fill" \
  "What Breaks or Drifts" \
  "Compliant Fit, Accounts & Quota" \
  "Pass / Fail Handoff Card" \
  "REVIEW.md" \
  "What to send Ashish" \
  "NO personal data"; do
  grep -Fq "$heading" "$REVIEW_MD_CONTRACT" || fail "CLAUDE.md missing required section/rule: $heading"
done
if grep -Eiq 'protein|\bRs\.?\s?[0-9]|₹|\$[[:space:]]?[0-9]|sk-|AIza|ghp_|tskey-' "$REVIEW_MD_CONTRACT"; then
  fail "CLAUDE.md leaked client-specific wording, prices, or credential markers"
fi
pass "hermetic --claude-only creates ~/BromanReview/CLAUDE.md with verified read-only 6-point review contract"

# Idempotency: re-running --claude-only must not touch user spreadsheets or REVIEW.md
printf 'user-sheet-bytes\n' > "$CLAUDE_HERM_HOME/BromanReview/sample.xlsx"
printf 'existing-report\n' > "$CLAUDE_HERM_HOME/BromanReview/REVIEW.md"
PATH="$CLAUDE_HERM_BIN:$HERM_BIN:$STUB_USER:/usr/bin:/bin" HOME="$CLAUDE_HERM_HOME" BROMAN_REVIEW_DIR="$CLAUDE_HERM_HOME/BromanReview" bash "$SCRIPT" --claude-only >/dev/null
[ "$(cat "$CLAUDE_HERM_HOME/BromanReview/sample.xlsx")" = "user-sheet-bytes" ] || fail "re-running --claude-only modified user spreadsheet"
[ "$(cat "$CLAUDE_HERM_HOME/BromanReview/REVIEW.md")" = "existing-report" ] || fail "re-running --claude-only overwrote existing REVIEW.md"
pass "re-running --claude-only is idempotent and leaves user files untouched"

# 8. Verify default no-remote download -> shasum -c SHA256SUMS -> --claude-only flow
#    and verify start/index.html keeps the default section first and optional remote help collapsed
FLOW_DIR="$TMP_WORK/no-remote-flow"
mkdir -p "$FLOW_DIR"
cp "$PINNED_SCRIPT" "$SHA_FILE" "$FLOW_DIR/"
if command -v shasum >/dev/null 2>&1; then
  ( cd "$FLOW_DIR" && shasum -a 256 -c SHA256SUMS >/dev/null ) || fail "default no-remote shasum -a 256 -c SHA256SUMS failed"
else
  ( cd "$FLOW_DIR" && sha256sum -c SHA256SUMS >/dev/null ) || fail "default no-remote sha256sum -c SHA256SUMS failed"
fi
FLOW_OUT="$(PATH="$STUB_USER:/usr/bin:/bin" HOME="$CLAUDE_DRY_HOME" BROMAN_REVIEW_DIR="$CLAUDE_DRY_HOME/BromanReview" bash "$FLOW_DIR/setup-${SCRIPT_VER}.sh" --claude-only --dry-run)"
check_claude_paste_block "verified no-remote default flow" "$FLOW_OUT"

START_HTML="$START_DIR/index.html"
[ -f "$START_HTML" ] || fail "start page missing at $START_HTML"
PINNED_SHA="$(awk '{print $1; exit}' "$SHA_FILE")"
[ "$(grep -Fc "$PINNED_SHA" "$START_HTML")" -ge 2 ] || fail "start/index.html does not display the pinned SHA256SUMS digest ($PINNED_SHA) in both sections"
NO_REMOTE_LINE="$(grep -n 'id="no-remote"' "$START_HTML" | head -n 1 | cut -d: -f1)"
OPT_REMOTE_LINE="$(grep -n 'id="optional-remote-help"' "$START_HTML" | head -n 1 | cut -d: -f1)"
[ -n "$NO_REMOTE_LINE" ] || fail "start/index.html missing #no-remote default section"
[ -n "$OPT_REMOTE_LINE" ] || fail "start/index.html missing #optional-remote-help section"
[ "$NO_REMOTE_LINE" -lt "$OPT_REMOTE_LINE" ] || fail "start/index.html #no-remote must appear before #optional-remote-help"
OPT_TAG="$(grep 'id="optional-remote-help"' "$START_HTML" | head -n 1)"
if printf '%s\n' "$OPT_TAG" | grep -Eq '\bopen\b'; then
  fail "start/index.html #optional-remote-help must be collapsed by default (no open attribute)"
fi
grep -Fq 'shasum -a 256 -c SHA256SUMS' "$START_HTML" || fail "start/index.html missing shasum -a 256 -c SHA256SUMS command"
grep -Fq 'bash setup-v1.sh --claude-only' "$START_HTML" || fail "start/index.html missing bash setup-v1.sh --claude-only"
grep -Fq 'bash ~/BromanOS/remote-off.sh' "$START_HTML" || fail "start/index.html missing offline remote-off.sh command"
pass "default no-remote flow verified and start/index.html structure (default first, optional collapsed) passed"

printf '\nAll setup-script tests passed.\n'
