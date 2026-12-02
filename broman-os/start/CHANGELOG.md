# Broman Pilot Setup Script Changelog

Published versioned scripts (`setup-v1.sh`, `setup-v2.sh`, etc.) are never edited after publish.
Any future change publishes a new versioned file, adds its checksum to `SHA256SUMS`, and adds an entry here.
`setup.sh` always mirrors the latest published version for convenience, while pinned commands use `setup-v<N>.sh`.

## v1 (2026-12-02) — `setup-v1.sh`

- First pinned, versioned release (`VERSION="v1"`, `--version` flag, `script_version` in paste-back output).
- Modes:
  - `--claude-only`: installs Claude Code via Anthropic's official installer (`claude.ai/install.sh`) and writes `~/BromanReview/CLAUDE.md` (with clear note that Claude Code sends contents of files it reads to Anthropic and that `CLAUDE.md` is an instruction file, not a technical lock; notes read-only plan mode `--permission-mode plan`).
  - Default install: creates `~/BromanOS/remote-off.sh` and installs the official Apple-signed Tailscale macOS package (`pkgs.tailscale.com`). Remote access stays OFF (no SSH key added, macOS Remote Login not enabled).
  - `--on`: adds the `broman-pilot` SSH public key (restricted to Tailscale IPv4/IPv6 ranges, forwarding disabled) and enables macOS Remote Login (`sshd`) via `/etc/ssh/sshd_config.d/90-broman-tailscale.conf` (key-only, no root login). Does not use Tailscale SSH.
  - `--off` and offline `~/BromanOS/remote-off.sh`: removes the `broman-pilot` SSH key, stops and disables macOS Remote Login, deletes `/etc/ssh/sshd_config.d/90-broman-tailscale.conf`, and prints verification steps.
- Clarified network behavior: sends no data to Broman servers; network calls are only to official Tailscale or Anthropic installers during install modes (`--on`, `--off`, and `remote-off.sh` make zero network calls).
