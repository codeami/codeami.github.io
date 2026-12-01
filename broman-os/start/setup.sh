#!/usr/bin/env bash
# Broman OS Founder Pilot setup script (macOS).
#
# Initial setup (installs Tailscale; remote access stays OFF):
#   curl -fsSL https://codeami.github.io/broman-os/start/setup.sh | bash
#
# Turn remote access ON, only for an agreed setup or patch call:
#   curl -fsSL https://codeami.github.io/broman-os/start/setup.sh | bash -s -- --on
#
# Switch remote access OFF in one step:
#   curl -fsSL https://codeami.github.io/broman-os/start/setup.sh | bash -s -- --off
#   (or offline: bash ~/BromanOS/remote-off.sh)
#
# Install Bromni chat from a local zip delivered during the setup call (SHA-256 verified):
#   bash setup.sh --bundle-path /path/to/bromni-chat.zip --bundle-sha256 <64-hex-sha256>
#
# Preview without changing anything:
#   bash setup.sh --dry-run
#   bash setup.sh --on --dry-run
#   bash setup.sh --off --dry-run
#
# Hard rules:
# - Never runs as root and never opens a root login shell.
# - Prompts for your Mac password only for the single system step that needs it,
#   explaining why first.
# - Writes no API keys and sends nothing off your Mac.
# - Safe to re-run (idempotent).

set -euo pipefail

BROMAN_SETUP_TMP_DIR=""

main() {
  local DRY_RUN=0
  local MODE="install"
  local BUNDLE_PATH=""
  local BUNDLE_SHA256=""
  local BROMAN_HOME="${BROMANOS_HOME:-$HOME/BromanOS}"
  local BROMNI_DIR="$BROMAN_HOME/bromni-chat"
  local SSH_DROPIN="${BROMAN_SSH_DROPIN:-/etc/ssh/sshd_config.d/90-broman-tailscale.conf}"
  local PILOT_SSH_PUBKEY='from="100.64.0.0/10,fd7a:115c:a1e0::/48",no-port-forwarding,no-agent-forwarding,no-X11-forwarding ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIIt1MvbeRJwAmmTymKW30qg/rV3cFLjYNR+Pqkv1CkAS broman-pilot'
  local TAILSCALE_PKG_URL="https://pkgs.tailscale.com/stable/Tailscale-latest-macos.pkg"
  local TAILSCALE_APP="${BROMAN_TAILSCALE_APP:-/Applications/Tailscale.app}"
  local TAILSCALE_CLI=""
  local SUDO_GRANTED=0

  say() { printf '%s\n' "$*"; }
  step() { printf '\n[Step %s] %s\n' "$1" "$2"; }
  stop() { printf 'Stopped: %s\n' "$*" >&2; exit 1; }

  cleanup() {
    if [ -n "${BROMAN_SETUP_TMP_DIR:-}" ] && [ -d "${BROMAN_SETUP_TMP_DIR:-}" ]; then
      rm -rf "$BROMAN_SETUP_TMP_DIR"
    fi
  }
  trap cleanup EXIT

  usage() {
    cat <<'EOF'
Usage:
  setup.sh [--dry-run] [--bundle-path <local.zip> [--bundle-sha256 <hex>]]
  setup.sh --on [--dry-run]
  setup.sh --off [--dry-run]
  setup.sh --help

Options:
  --on                      Turn on remote access for an agreed setup or patch call (adds the
                            pilot key and enables Tailscale-only Remote Login). Off by default.
  --off                     Turn off remote access in one step (stops macOS Remote Login
                            and removes the Tailscale-only SSH rule).
  --bundle-path <zip>       Install Bromni chat only from a local zip after SHA-256 check.
  --bundle-sha256 <hex>     Expected 64-char SHA-256 hex digest for --bundle-path
                            (if omitted, reads <zip>.sha256 next to the zip).
  --dry-run                 Print what each step would do without changing this Mac.
  --help, -h                Show this help text.
EOF
  }

  while [ "$#" -gt 0 ]; do
    case "$1" in
      --dry-run)
        DRY_RUN=1
        shift
        ;;
      --on)
        [ "$MODE" != "off" ] || stop "use either --on or --off, not both."
        MODE="on"
        shift
        ;;
      --off)
        [ "$MODE" != "on" ] || stop "use either --on or --off, not both."
        MODE="off"
        shift
        ;;
      --bundle-path)
        [ "$#" -ge 2 ] || stop "--bundle-path requires a file path."
        BUNDLE_PATH="$2"
        shift 2
        ;;
      --bundle-sha256)
        [ "$#" -ge 2 ] || stop "--bundle-sha256 requires a 64-character hex digest."
        BUNDLE_SHA256="$2"
        shift 2
        ;;
      --help|-h)
        usage
        exit 0
        ;;
      *)
        stop "unknown option '$1'. Run with --help to see supported options."
        ;;
    esac
  done

  if [ "$(id -u)" -eq 0 ]; then
    stop "do not run this script as root or through a root shell. Run it as your normal Mac user."
  fi

  local OS_NAME
  OS_NAME="$(uname -s 2>/dev/null || echo unknown)"
  if [ "$DRY_RUN" -eq 0 ] && [ "$OS_NAME" != "Darwin" ]; then
    stop "this installer is for macOS (detected: $OS_NAME). Use --dry-run to preview."
  fi

  local CURRENT_USER
  CURRENT_USER="$(id -un)"

  compute_sha256() {
    local file="$1"
    if command -v shasum >/dev/null 2>&1; then
      shasum -a 256 "$file" </dev/null | awk '{print tolower($1)}'
    elif command -v sha256sum >/dev/null 2>&1; then
      sha256sum "$file" </dev/null | awk '{print tolower($1)}'
    else
      stop "neither shasum nor sha256sum is available to verify files."
    fi
  }

  find_tailscale_cli() {
    if [ -x "$TAILSCALE_APP/Contents/MacOS/Tailscale" ]; then
      TAILSCALE_CLI="$TAILSCALE_APP/Contents/MacOS/Tailscale"
    elif command -v tailscale >/dev/null 2>&1; then
      TAILSCALE_CLI="$(command -v tailscale)"
    else
      TAILSCALE_CLI=""
    fi
  }

  ensure_sudo_once() {
    local reason="$1"
    if [ "$SUDO_GRANTED" -eq 1 ]; then
      return 0
    fi
    if [ "$DRY_RUN" -eq 1 ]; then
      say "  [dry-run] Would ask once for your Mac password: $reason"
      return 0
    fi
    say ""
    say "  Password needed once (as your normal user, never a root shell):"
    say "  Why: $reason"
    if (: </dev/tty) 2>/dev/null; then
      sudo -v </dev/tty || stop "Mac password check failed or was cancelled. Nothing further was changed."
    else
      sudo -v || stop "Mac password check failed or was cancelled. Nothing further was changed."
    fi
    SUDO_GRANTED=1
  }

  expected_sshd_dropin() {
    cat <<EOF
# Managed by Broman pilot setup.sh -- remove with: setup.sh --off
PermitRootLogin no
AllowUsers ${CURRENT_USER}@100.64.0.0/10 ${CURRENT_USER}@fd7a:115c:a1e0::/48
Match Address 100.64.0.0/10,fd7a:115c:a1e0::/48
  PasswordAuthentication no
  KbdInteractiveAuthentication no
  PubkeyAuthentication yes
EOF
  }

  add_pilot_ssh_key() {
    local ssh_dir="$HOME/.ssh"
    local auth_keys="$ssh_dir/authorized_keys"
    if [ "$DRY_RUN" -eq 1 ]; then
      say "  [dry-run] Would add the broman-pilot SSH public key to $auth_keys (chmod 700 $ssh_dir, chmod 600 $auth_keys)"
      return 0
    fi
    mkdir -p "$ssh_dir"
    chmod 700 "$ssh_dir"
    if [ -f "$auth_keys" ] && grep -Fqx "$PILOT_SSH_PUBKEY" "$auth_keys" 2>/dev/null; then
      chmod 600 "$auth_keys"
      say "  Pilot SSH public key (broman-pilot) is already in $auth_keys (skipping)."
      return 0
    fi
    if [ -f "$auth_keys" ] && [ -s "$auth_keys" ] && [ "$(tail -c 1 "$auth_keys" | wc -l | tr -d ' ')" -eq 0 ]; then
      printf '\n' >> "$auth_keys"
    fi
    printf '%s\n' "$PILOT_SSH_PUBKEY" >> "$auth_keys"
    chmod 600 "$auth_keys"
    say "  Added the broman-pilot SSH public key to $auth_keys (key-only login; your Mac password is never shared)."
  }

  remove_pilot_ssh_key() {
    local auth_keys="$HOME/.ssh/authorized_keys"
    if [ "$DRY_RUN" -eq 1 ]; then
      say "  [dry-run] Would remove the broman-pilot SSH public key line from $auth_keys (leaving any other keys untouched)"
      return 0
    fi
    if [ ! -f "$auth_keys" ]; then
      say "  No $auth_keys file found (no pilot key to remove)."
      return 0
    fi
    if ! grep -Fqx "$PILOT_SSH_PUBKEY" "$auth_keys" 2>/dev/null; then
      say "  Pilot SSH public key (broman-pilot) is already absent from $auth_keys."
      return 0
    fi
    local tmp_keys
    tmp_keys="$(mktemp "$HOME/.ssh/authorized_keys.broman.XXXXXX")"
    grep -Fvx "$PILOT_SSH_PUBKEY" "$auth_keys" > "$tmp_keys" || true
    chmod 600 "$tmp_keys"
    mv "$tmp_keys" "$auth_keys"
    say "  Removed the broman-pilot SSH public key from $auth_keys (other keys untouched)."
  }

  is_sshd_active() {
    if [ "$OS_NAME" != "Darwin" ]; then
      return 1
    fi
    if launchctl print-disabled system 2>/dev/null | grep -Eq '"com\.openssh\.sshd"[[:space:]]*=>[[:space:]]*(disabled|true)'; then
      return 1
    fi
    if launchctl print system/com.openssh.sshd >/dev/null 2>&1; then
      return 0
    fi
    return 1
  }

  remote_access_status() {
    if [ "$MODE" = "off" ] && [ "$DRY_RUN" -eq 1 ]; then
      printf 'off\n'
      return 0
    fi
    if [ "$OS_NAME" = "Darwin" ] && [ -f "$SSH_DROPIN" ] && is_sshd_active; then
      printf 'on (Tailscale-only SSH)\n'
    elif [ "$OS_NAME" = "Darwin" ] && is_sshd_active; then
      printf 'on (Remote Login)\n'
    else
      printf 'off\n'
    fi
  }

  tailscale_status_info() {
    find_tailscale_cli
    if [ -z "$TAILSCALE_CLI" ]; then
      printf 'NotInstalled|not-connected\n'
      return 0
    fi
    local raw_json=""
    raw_json="$("$TAILSCALE_CLI" status --json </dev/null 2>/dev/null || true)"
    if [ -z "$raw_json" ]; then
      printf 'Stopped|not-connected\n'
      return 0
    fi
    local parsed=""
    if command -v python3 >/dev/null 2>&1; then
      parsed="$(printf '%s' "$raw_json" | python3 -c '
import json, re, sys
try:
    data = json.load(sys.stdin)
except Exception:
    print("Stopped|not-connected")
    raise SystemExit(0)
state = str(data.get("BackendState") or "Stopped")
state = re.sub(r"[^A-Za-z0-9_-]", "", state) or "Stopped"
self_node = data.get("Self") or {}
host = str(self_node.get("HostName") or "").strip()
# Keep only the short machine hostname; strip any domain, email, or IP address.
host = host.split(".")[0].split("@")[0]
host = re.sub(r"[^A-Za-z0-9_-]", "", host)
if not host or re.fullmatch(r"[0-9]+", host):
    host = "not-connected"
print(f"{state}|{host}")
' 2>/dev/null || true)"
    fi
    if [ -n "$parsed" ]; then
      printf '%s\n' "$parsed"
    else
      printf 'Installed|not-connected\n'
    fi
  }

  bromni_chat_health() {
    local entry="$BROMNI_DIR/scripts/bromni-direct.mjs"
    if [ ! -f "$entry" ]; then
      printf 'not installed yet\n'
      return 0
    fi
    if ! command -v node >/dev/null 2>&1; then
      printf 'installed (node missing)\n'
      return 0
    fi
    if node --check "$entry" </dev/null >/dev/null 2>&1; then
      printf 'ok\n'
    else
      printf 'check failed\n'
    fi
  }

  print_paste_back() {
    local mac_ver chip_raw chip_label free_disk ts_info ts_state ts_machine bromni_state rem_state
    if [ "$OS_NAME" = "Darwin" ] && command -v sw_vers >/dev/null 2>&1; then
      mac_ver="$(sw_vers -productVersion 2>/dev/null || echo unknown)"
    else
      mac_ver="non-macOS ($(uname -s 2>/dev/null || echo unknown))"
    fi

    chip_raw="$(uname -m 2>/dev/null || echo unknown)"
    case "$chip_raw" in
      arm64|aarch64) chip_label="arm64 (Apple Silicon)" ;;
      x86_64) chip_label="x86_64 (Intel)" ;;
      *) chip_label="$chip_raw" ;;
    esac

    free_disk="$(df -h "$HOME" </dev/null 2>/dev/null | awk 'NR==2 {print $4 " available"}' || echo unknown)"
    [ -n "$free_disk" ] || free_disk="unknown"

    ts_info="$(tailscale_status_info)"
    ts_state="${ts_info%%|*}"
    ts_machine="${ts_info#*|}"
    bromni_state="$(bromni_chat_health)"
    rem_state="$(remote_access_status)"

    say ""
    say "===== PASTE THIS BACK ====="
    say "macos_version: $mac_ver"
    say "chip: $chip_label"
    say "free_disk: $free_disk"
    say "tailscale_state: $ts_state"
    say "tailscale_machine: $ts_machine"
    say "bromni_chat: $bromni_state"
    say "remote_access: $rem_state"
    say "==========================="
  }

  write_offline_off_helper() {
    local helper="$BROMAN_HOME/remote-off.sh"
    if [ "$DRY_RUN" -eq 1 ]; then
      say "  [dry-run] Would ensure $BROMAN_HOME exists and write offline switch-off script at $helper"
      return 0
    fi
    mkdir -p "$BROMAN_HOME"
    cat > "$helper" <<'EOF'
#!/usr/bin/env bash
# Offline one-step switch to turn off Broman pilot remote access on this Mac.
set -euo pipefail
if [ "$(id -u)" -eq 0 ]; then
  printf 'Stopped: run this as your normal Mac user, not as root.\n' >&2
  exit 1
fi
PILOT_SSH_PUBKEY='from="100.64.0.0/10,fd7a:115c:a1e0::/48",no-port-forwarding,no-agent-forwarding,no-X11-forwarding ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIIt1MvbeRJwAmmTymKW30qg/rV3cFLjYNR+Pqkv1CkAS broman-pilot'
SSH_DROPIN="${BROMAN_SSH_DROPIN:-/etc/ssh/sshd_config.d/90-broman-tailscale.conf}"
AUTH_KEYS="$HOME/.ssh/authorized_keys"
if [ -f "$AUTH_KEYS" ] && grep -Fqx "$PILOT_SSH_PUBKEY" "$AUTH_KEYS" 2>/dev/null; then
  TMP_KEYS="$(mktemp "$HOME/.ssh/authorized_keys.broman.XXXXXX")"
  grep -Fvx "$PILOT_SSH_PUBKEY" "$AUTH_KEYS" > "$TMP_KEYS" || true
  chmod 600 "$TMP_KEYS"
  mv "$TMP_KEYS" "$AUTH_KEYS"
  printf 'Removed the broman-pilot SSH public key from %s.\n' "$AUTH_KEYS"
fi
NEEDS_SUDO=0
if [ -f "$SSH_DROPIN" ]; then
  NEEDS_SUDO=1
elif ! launchctl print-disabled system 2>/dev/null | grep -Eq '"com\.openssh\.sshd"[[:space:]]*=>[[:space:]]*(disabled|true)' && launchctl print system/com.openssh.sshd >/dev/null 2>&1; then
  NEEDS_SUDO=1
fi
if [ "$NEEDS_SUDO" -eq 1 ]; then
  printf 'Switching off macOS Remote Login (SSH) and removing the Tailscale SSH rule...\n'
  printf 'Your Mac password is needed once to stop Remote Login.\n'
  if (: </dev/tty) 2>/dev/null; then
    sudo -v </dev/tty
  else
    sudo -v
  fi
  sudo /bin/launchctl bootout system /System/Library/LaunchDaemons/ssh.plist </dev/null 2>/dev/null || true
  sudo /bin/launchctl disable system/com.openssh.sshd </dev/null 2>/dev/null || true
  sudo /bin/rm -f "$SSH_DROPIN" </dev/null
fi
printf 'Remote access is now OFF on this Mac.\n'
printf 'Also click "Revoke share" for this Mac in Tailscale: https://login.tailscale.com/admin/machines\n'
EOF
    chmod 700 "$helper"
    say "  Saved offline switch-off script: $helper"
  }

  run_off_mode() {
    say "Broman Pilot — Switch Remote Access OFF"
    [ "$DRY_RUN" -eq 0 ] || say "(DRY-RUN MODE: no changes will be made)"

    step "1/2" "Remove pilot SSH key, stop macOS Remote Login (SSH), and remove the Tailscale-only SSH rule"
    remove_pilot_ssh_key
    local needs_off=0
    if [ "$DRY_RUN" -eq 1 ]; then
      say "  [dry-run] Would run: sudo /bin/launchctl bootout system /System/Library/LaunchDaemons/ssh.plist"
      say "  [dry-run] Would run: sudo /bin/launchctl disable system/com.openssh.sshd"
      say "  [dry-run] Would run: sudo /bin/rm -f $SSH_DROPIN"
    else
      if [ -f "$SSH_DROPIN" ] || is_sshd_active; then
        needs_off=1
      fi
      if [ "$needs_off" -eq 1 ]; then
        ensure_sudo_once "stop and disable macOS Remote Login (SSH) and delete $SSH_DROPIN"
        sudo /bin/launchctl bootout system /System/Library/LaunchDaemons/ssh.plist </dev/null 2>/dev/null || true
        sudo /bin/launchctl disable system/com.openssh.sshd </dev/null 2>/dev/null || true
        sudo /bin/rm -f "$SSH_DROPIN" </dev/null
        say "  Remote Login (SSH) stopped, disabled, and $SSH_DROPIN removed."
      else
        say "  Remote access is already OFF (nothing to change)."
      fi
    fi

    step "2/2" "Verify remote access state and Tailscale share reminder"
    say "  Remote Login status: $(remote_access_status)"
    say "  Final click (10 seconds): open https://login.tailscale.com/admin/machines and click Revoke share for this Mac."
    print_paste_back
  }

  run_on_mode() {
    say "Broman Pilot — Switch Remote Access ON (agreed setup or patch call only)"
    [ "$DRY_RUN" -eq 0 ] || say "(DRY-RUN MODE: no changes will be made)"

    step "1/1" "Add the pilot SSH key and enable Remote Login restricted strictly to Tailscale"
    enable_tailscale_ssh
    say "  Switch it OFF when the call ends: bash $BROMAN_HOME/remote-off.sh (or setup.sh --off)"
    print_paste_back
  }

  install_tailscale() {
    find_tailscale_cli
    if [ -d "$TAILSCALE_APP" ] && [ -n "$TAILSCALE_CLI" ]; then
      say "  Tailscale is already installed at $TAILSCALE_APP (skipping download)."
      return 0
    fi
    if [ "$DRY_RUN" -eq 1 ]; then
      say "  [dry-run] Would download official Tailscale package from $TAILSCALE_PKG_URL"
      say "  [dry-run] Would verify Apple Developer ID Installer signature (Tailscale Inc.) with pkgutil --check-signature"
      say "  [dry-run] Would install via: sudo /usr/sbin/installer -pkg <tmp>/Tailscale-latest-macos.pkg -target /"
      return 0
    fi

    BROMAN_SETUP_TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/broman-setup.XXXXXX")"
    local pkg_file="$BROMAN_SETUP_TMP_DIR/Tailscale-latest-macos.pkg"
    say "  Downloading official Tailscale Standalone macOS package..."
    curl -fsSL "$TAILSCALE_PKG_URL" -o "$pkg_file" </dev/null

    say "  Verifying Apple Developer ID signature on the downloaded Tailscale package..."
    local sig_out
    sig_out="$(/usr/sbin/pkgutil --check-signature "$pkg_file" </dev/null 2>&1 || true)"
    if ! printf '%s' "$sig_out" | grep -q "signed by a developer certificate issued by Apple for distribution"; then
      stop "Tailscale package signature check failed. Nothing was installed."
    fi
    if ! printf '%s' "$sig_out" | grep -q "Developer ID Installer: Tailscale Inc."; then
      stop "Tailscale package is not signed by Tailscale Inc. Nothing was installed."
    fi
    say "  Signature verified: Developer ID Installer: Tailscale Inc."

    ensure_sudo_once "install the signed official Tailscale package into /Applications and configure Tailscale-only Remote Login"
    say "  Installing Tailscale into /Applications..."
    sudo /usr/sbin/installer -pkg "$pkg_file" -target / </dev/null
    say "  Tailscale installed."
    find_tailscale_cli
  }

  enable_tailscale_ssh() {
    local desired
    desired="$(expected_sshd_dropin)"

    add_pilot_ssh_key

    if [ "$DRY_RUN" -eq 1 ]; then
      say "  [dry-run] Would write $SSH_DROPIN with key-only Tailscale SSH rules:"
      while IFS= read -r line; do
        say "    $line"
      done <<< "$desired"
      say "  [dry-run] Would validate sshd config with: sudo /usr/sbin/sshd -t"
      say "  [dry-run] Would enable macOS Remote Login via: sudo /bin/launchctl enable system/com.openssh.sshd && sudo /bin/launchctl bootstrap system /System/Library/LaunchDaemons/ssh.plist"
      return 0
    fi

    local config_matches=0
    if [ -f "$SSH_DROPIN" ] && [ "$(cat "$SSH_DROPIN")" = "$desired" ]; then
      config_matches=1
    fi

    if [ "$config_matches" -eq 1 ] && is_sshd_active; then
      say "  Tailscale-only Remote Login is already configured and running (nothing to change)."
      return 0
    fi

    ensure_sudo_once "configure Tailscale-only Remote Login ($SSH_DROPIN) and enable macOS Remote Login"

    if [ "$config_matches" -eq 0 ]; then
      say "  Writing Tailscale-only SSH rule at $SSH_DROPIN (user: $CURRENT_USER, Tailscale CGNAT/ULA only, root login disabled)..."
      local stage_conf
      stage_conf="$(mktemp "${TMPDIR:-/tmp}/broman-sshd.XXXXXX")"
      printf '%s\n' "$desired" > "$stage_conf"
      sudo /usr/bin/install -d -m 755 "$(dirname "$SSH_DROPIN")" </dev/null
      sudo /usr/bin/install -m 644 "$stage_conf" "$SSH_DROPIN" </dev/null
      rm -f "$stage_conf"

      if ! sudo /usr/sbin/sshd -t </dev/null >/dev/null 2>&1; then
        sudo /bin/rm -f "$SSH_DROPIN" </dev/null
        stop "sshd configuration check failed; reverted $SSH_DROPIN."
      fi
      say "  sshd configuration check passed."
    fi

    say "  Enabling macOS Remote Login (SSH) restricted to Tailscale..."
    sudo /bin/launchctl enable system/com.openssh.sshd </dev/null
    if ! launchctl print system/com.openssh.sshd >/dev/null 2>&1; then
      sudo /bin/launchctl bootstrap system /System/Library/LaunchDaemons/ssh.plist </dev/null
    fi
    say "  Tailscale-only Remote Login is ON."
  }

  install_bromni_bundle() {
    if [ -z "$BUNDLE_PATH" ]; then
      say "  No local Bromni chat bundle passed yet (we copy it over Tailscale during your setup call and verify its SHA-256)."
      say "  Current Bromni chat status: $(bromni_chat_health)"
      return 0
    fi

    [ -f "$BUNDLE_PATH" ] || stop "bundle file not found: $BUNDLE_PATH"

    local expected_sha="$BUNDLE_SHA256"
    if [ -z "$expected_sha" ]; then
      local sidecar="${BUNDLE_PATH}.sha256"
      [ -f "$sidecar" ] || stop "provide --bundle-sha256 <64-hex> or place a matching ${sidecar} file beside the zip."
      expected_sha="$(awk 'NF>=1 {print tolower($1); exit}' "$sidecar")"
    else
      expected_sha="$(printf '%s' "$expected_sha" | tr '[:upper:]' '[:lower:]')"
    fi

    if ! printf '%s' "$expected_sha" | grep -Eq '^[0-9a-f]{64}$'; then
      stop "invalid SHA-256 digest '$expected_sha' (expected 64 hex characters)."
    fi

    say "  Checking SHA-256 of $BUNDLE_PATH..."
    local actual_sha
    actual_sha="$(compute_sha256 "$BUNDLE_PATH")"
    if [ "$actual_sha" != "$expected_sha" ]; then
      stop "SHA-256 mismatch for $BUNDLE_PATH (expected $expected_sha, got $actual_sha). Nothing was installed."
    fi
    say "  SHA-256 verified."

    if [ "$DRY_RUN" -eq 1 ]; then
      say "  [dry-run] Would extract verified Bromni chat bundle into $BROMNI_DIR (Bromni chat only, no other plugins, no API keys)."
      return 0
    fi

    command -v unzip >/dev/null 2>&1 || stop "unzip is not available on this Mac."

    # Reject unsafe paths and anything outside Bromni chat files.
    local entry_list
    entry_list="$(unzip -Z1 "$BUNDLE_PATH" </dev/null)" || stop "could not read zip archive: $BUNDLE_PATH"
    while IFS= read -r item; do
      [ -n "$item" ] || continue
      case "$item" in
        /*|*../*|../*|*/..|..)
          stop "unsafe path '$item' inside bundle archive. Nothing was installed."
          ;;
      esac
    done <<< "$entry_list"

    if [ -z "${BROMAN_SETUP_TMP_DIR:-}" ] || [ ! -d "${BROMAN_SETUP_TMP_DIR:-}" ]; then
      BROMAN_SETUP_TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/broman-setup.XXXXXX")"
    fi
    local extract_dir="$BROMAN_SETUP_TMP_DIR/bundle"
    mkdir -p "$extract_dir"
    unzip -q "$BUNDLE_PATH" -d "$extract_dir" </dev/null

    local src_root="$extract_dir"
    if [ ! -f "$src_root/scripts/bromni-direct.mjs" ]; then
      local found_entry
      found_entry="$(find "$extract_dir" -maxdepth 3 -path '*/scripts/bromni-direct.mjs' | head -n 1 || true)"
      [ -n "$found_entry" ] || stop "bundle does not contain scripts/bromni-direct.mjs (Bromni chat). Nothing was installed."
      src_root="$(dirname "$(dirname "$found_entry")")"
    fi

    if [ -d "$src_root/plugins" ] || [ -d "$src_root/app" ]; then
      stop "bundle contains extra Broman plugins; this installer accepts Bromni chat only. Nothing was installed."
    fi

    if [ -f "$src_root/CHECKSUMS.sha256" ]; then
      say "  Verifying internal CHECKSUMS.sha256..."
      if command -v shasum >/dev/null 2>&1; then
        ( cd "$src_root" && shasum -a 256 -c CHECKSUMS.sha256 >/dev/null 2>&1 ) || stop "internal CHECKSUMS.sha256 check failed. Nothing was installed."
      else
        ( cd "$src_root" && sha256sum -c CHECKSUMS.sha256 >/dev/null 2>&1 ) || stop "internal CHECKSUMS.sha256 check failed. Nothing was installed."
      fi
      say "  Internal checksums verified."
    fi

    mkdir -p "$BROMAN_HOME"
    local stage="$BROMNI_DIR.stage.$$"
    local backup="$BROMNI_DIR.prev.$$"
    rm -rf "$stage"
    mkdir -p "$stage/scripts" "$stage/direct"
    cp "$src_root/scripts/bromni-direct"*.mjs "$stage/scripts/"
    if [ -d "$src_root/direct" ]; then
      cp -R "$src_root/direct/." "$stage/direct/"
    fi

    cat > "$stage/start.sh" <<'EOF'
#!/usr/bin/env bash
# Starts Bromni chat locally on 127.0.0.1 (no API keys stored here).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
exec node "$HERE/scripts/bromni-direct.mjs" --host 127.0.0.1 --port "${BROMNI_PORT:-4395}" --no-prewarm
EOF
    chmod 700 "$stage/start.sh"

    if [ -e "$BROMNI_DIR" ]; then
      mv "$BROMNI_DIR" "$backup"
      if ! mv "$stage" "$BROMNI_DIR"; then
        mv "$backup" "$BROMNI_DIR"
        stop "could not replace $BROMNI_DIR; previous copy restored."
      fi
      rm -rf "$backup"
    else
      mv "$stage" "$BROMNI_DIR"
    fi
    say "  Installed Bromni chat only into $BROMNI_DIR (zero API keys written)."
  }

  if [ "$MODE" = "off" ]; then
    run_off_mode
    exit 0
  fi

  if [ "$MODE" = "on" ]; then
    run_on_mode
    exit 0
  fi

  say "Broman Pilot — Mac Setup (Tailscale; remote access stays OFF)"
  [ "$DRY_RUN" -eq 0 ] || say "(DRY-RUN MODE: no files, settings, or network calls will be made)"

  step "1/5" "Create user folder ($BROMAN_HOME) and offline switch-off script"
  write_offline_off_helper

  step "2/5" "Check / install Tailscale from official signed macOS package"
  install_tailscale

  step "3/5" "Remote access stays OFF (no SSH key added, Remote Login not enabled)"
  say "  Run setup.sh --on only when we agree a setup or patch call."

  step "4/5" "Check Bromni chat (installed from verified local bundle during setup call)"
  install_bromni_bundle

  step "5/5" "Open Tailscale app (if needed) and print paste-back summary"
  if [ "$DRY_RUN" -eq 1 ]; then
    say "  [dry-run] Would launch Tailscale app if not running so you can sign into your own personal Tailscale account."
  else
    if [ -d "$TAILSCALE_APP" ]; then
      open -g -a "$TAILSCALE_APP" </dev/null 2>/dev/null || true
    fi
    local ts_after
    ts_after="$(tailscale_status_info)"
    if [ "${ts_after%%|*}" != "Running" ]; then
      say "  Next click: open the Tailscale icon in your Mac menu bar and sign into your own personal Tailscale account."
    fi
    say "  When ready for our call: open https://login.tailscale.com/admin/machines and share this one Mac with us, then run setup.sh --on."
    say "  To switch remote access OFF anytime in one step: bash $BROMAN_HOME/remote-off.sh"
  fi

  print_paste_back
}

main "$@"
