#!/usr/bin/env bash
# Configure signed package archives only for the current image build.
set -euo pipefail

configure_sources() {
  local directory="$1" distro="$2" suite="$3" arch="$4"
  local keyring components archive security
  chmod 755 "$directory"
  archive="$directory/archive.txt"
  security="$directory/security.txt"
  case "$distro:$suite" in
    ubuntu:noble)
      keyring=/usr/share/keyrings/ubuntu-archive-keyring.gpg
      components='main restricted universe multiverse'
      case "$arch" in
        amd64|i386)
          cat > "$archive" <<'MIRRORS'
https://azure.archive.ubuntu.com/ubuntu/	priority:1
https://us.archive.ubuntu.com/ubuntu/	priority:2
https://de.archive.ubuntu.com/ubuntu/	priority:2
https://archive.ubuntu.com/ubuntu/	priority:3
MIRRORS
          cp "$archive" "$security"
          printf '%s\n' 'https://security.ubuntu.com/ubuntu/	priority:3' >> "$security"
          ;;
        *)
          printf '%s\n' 'https://ports.ubuntu.com/ubuntu-ports/' > "$archive"
          cp "$archive" "$security"
          ;;
      esac
      ;;
    debian:bookworm)
      keyring=/usr/share/keyrings/debian-archive-keyring.gpg
      components='main'
      cat > "$archive" <<'MIRRORS'
https://deb.debian.org/debian/	priority:1
https://ftp.de.debian.org/debian/	priority:2
https://ftp.us.debian.org/debian/	priority:2
MIRRORS
      cat > "$security" <<'MIRRORS'
https://deb.debian.org/debian-security/	priority:1
https://security.debian.org/debian-security/	priority:2
MIRRORS
      ;;
    *)
      echo "Unsupported image distribution: $distro:$suite" >&2
      return 1
      ;;
  esac
  # Mirror fallback is native APT behavior. All alternatives must provide the
  # same release and pass Ubuntu/Debian's signature and checksum validation.
  cat > "$directory/sources.list" <<APT
deb [signed-by=$keyring] mirror+file:$archive $suite $components
deb [signed-by=$keyring] mirror+file:$archive $suite-updates $components
deb [signed-by=$keyring] mirror+file:$security $suite-security $components
APT
  chmod 644 "$archive" "$security" "$directory/sources.list"
}

run_apt() {
  local directory="$1" limit="$2"
  shift 2
  timeout --kill-after=5s "$limit" apt-get \
    -o "Dir::Etc::sourcelist=$directory/sources.list" \
    -o 'Dir::Etc::sourceparts=-' \
    -o 'Acquire::Retries=1' \
    -o 'Acquire::http::Timeout=15' \
    -o 'Acquire::https::Timeout=15' \
    -o 'Acquire::https::Verify-Peer=true' \
    -o 'Acquire::https::Verify-Host=true' \
    -o 'Acquire::AllowInsecureRepositories=false' \
    -o 'Acquire::Languages=none' "$@"
}

install_dependencies() {
  local directory="$1"
  shift
  # Do not install against stale/partial indexes. On an outage, fail explicitly
  # rather than returning success or silently dropping required packages.
  run_apt "$directory" 240s -o 'APT::Update::Error-Mode=any' update || return $?
  DEBIAN_FRONTEND=noninteractive run_apt "$directory" 600s install -y --no-install-recommends "$@"
}

main() {
  if (( $# == 0 )); then
    echo 'At least one required package must be specified.' >&2
    return 2
  fi
  . /etc/os-release
  local directory
  directory=$(mktemp -d)
  # Expand the validated mktemp path while the local variable is in scope.
  # The EXIT trap can run after main has returned under set -u.
  trap "$(printf 'rm -rf -- %q' "$directory")" EXIT
  configure_sources "$directory" "$ID" "$VERSION_CODENAME" "$(dpkg --print-architecture)"
  install_dependencies "$directory" "$@"
  rm -rf /var/lib/apt/lists/*
  rm -rf "$directory"
  trap - EXIT
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  main "$@"
fi
