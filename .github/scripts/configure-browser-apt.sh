#!/usr/bin/env bash
# GitHub-hosted browser job only: never change deployment host sources.
set -euo pipefail
. /etc/os-release
if [[ "$ID" != ubuntu || "$VERSION_CODENAME" != noble ]]; then
  echo "Browser dependency setup expects Ubuntu 24.04 (noble)." >&2
  exit 1
fi

# Probe independently hosted Ubuntu archives. HTTPS alone is not a substitute
# for signature verification: APT must still verify Ubuntu's archive keyring.
probe() {
  local mirror="$1"
  shift
  local suite
  for suite in "$@"; do
    curl -fsSL --proto '=https' --proto-redir '=https' --connect-timeout 4 --max-time 8 \
      -o /dev/null "$mirror/dists/$suite/InRelease" || return 1
  done
}
archive_candidates=(
  https://azure.archive.ubuntu.com/ubuntu
  https://archive.ubuntu.com/ubuntu
  https://us.archive.ubuntu.com/ubuntu
  https://de.archive.ubuntu.com/ubuntu
)
security_candidates=(
  https://security.ubuntu.com/ubuntu
  https://azure.archive.ubuntu.com/ubuntu
  https://archive.ubuntu.com/ubuntu
  https://us.archive.ubuntu.com/ubuntu
  https://de.archive.ubuntu.com/ubuntu
)
archive=()
security=()
for mirror in "${archive_candidates[@]}"; do
  if probe "$mirror" noble noble-updates; then
    archive+=("$mirror")
  fi
done
for mirror in "${security_candidates[@]}"; do
  if probe "$mirror" noble-security; then
    security+=("$mirror")
  fi
done
if (( ${#archive[@]} == 0 || ${#security[@]} == 0 )); then
  echo "No reachable signed Ubuntu archive/security mirror. Browser setup cannot continue." >&2
  exit 1
fi
printf '%s\n' "${archive[@]}" | sudo tee /etc/apt/expense-ci-mirrors.txt
printf '%s\n' "${security[@]}" | sudo tee /etc/apt/expense-ci-security-mirrors.txt
# Limit this ephemeral runner to the release's signed Ubuntu sources. The
# mirror+file transport can switch mirrors if an individual download fails.
sudo tee /etc/apt/expense-ci.list >/dev/null <<'APT'
deb [signed-by=/usr/share/keyrings/ubuntu-archive-keyring.gpg] mirror+file:/etc/apt/expense-ci-mirrors.txt noble main restricted universe multiverse
deb [signed-by=/usr/share/keyrings/ubuntu-archive-keyring.gpg] mirror+file:/etc/apt/expense-ci-mirrors.txt noble-updates main restricted universe multiverse
deb [signed-by=/usr/share/keyrings/ubuntu-archive-keyring.gpg] mirror+file:/etc/apt/expense-ci-security-mirrors.txt noble-security main restricted universe multiverse
APT
sudo tee /etc/apt/apt.conf.d/99-expense-ci >/dev/null <<'APT'
Dir::Etc::sourcelist "/etc/apt/expense-ci.list";
Dir::Etc::sourceparts "-";
Acquire::Retries "1";
Acquire::http::Timeout "15";
Acquire::https::Timeout "15";
Acquire::Languages "none";
APT::Update::Error-Mode "any";
APT
