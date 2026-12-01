#!/usr/bin/env bash
set -euo pipefail

if [[ "$(id -u)" -ne 0 ]]; then
  echo "Bootstrap requires a root SSH session." >&2
  exit 20
fi

if ! command -v apt-get >/dev/null 2>&1 || [[ ! -r /etc/os-release ]]; then
  echo "Automatic Docker setup supports Ubuntu/Debian hosts with apt only." >&2
  exit 21
fi

. /etc/os-release
case "${ID:-}" in
  ubuntu)
    docker_repo="https://download.docker.com/linux/ubuntu"
    docker_suite="${UBUNTU_CODENAME:-${VERSION_CODENAME:-}}"
    ;;
  debian)
    docker_repo="https://download.docker.com/linux/debian"
    docker_suite="${VERSION_CODENAME:-}"
    ;;
  *)
    echo "Automatic Docker setup supports Ubuntu/Debian only; detected ${ID:-unknown}." >&2
    exit 22
    ;;
esac

if [[ -z "$docker_suite" ]]; then
  echo "Could not determine the Ubuntu/Debian release codename." >&2
  exit 23
fi

needs_install=0
command -v docker >/dev/null 2>&1 || needs_install=1
docker compose version >/dev/null 2>&1 || needs_install=1

if (( needs_install )); then
  for package in docker.io docker-compose docker-compose-v2 docker-doc docker-buildx podman-docker containerd runc; do
    if dpkg-query -W -f='${db:Status-Status}' "$package" 2>/dev/null | grep -qx installed; then
      echo "Conflicting package '$package' is installed; refusing to replace it automatically." >&2
      exit 24
    fi
  done

  export DEBIAN_FRONTEND=noninteractive
  apt-get update
  apt-get install -y ca-certificates curl
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL "$docker_repo/gpg" -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  cat > /etc/apt/sources.list.d/docker.sources <<EOF
Types: deb
URIs: $docker_repo
Suites: $docker_suite
Components: stable
Architectures: $(dpkg --print-architecture)
Signed-By: /etc/apt/keyrings/docker.asc
EOF
  apt-get update
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi

systemctl enable --now docker
docker info >/dev/null
docker --version
docker compose version
