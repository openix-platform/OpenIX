#!/usr/bin/env bash
# =============================================================================
# OpenIX — One-Click Open-Source IXP Management Platform Installer
# Supports Docker & Podman on Ubuntu, Debian, Rocky/AlmaLinux, CloudLinux, RHEL
# =============================================================================
set -euo pipefail

BOLD="\033[1m"
CYAN="\033[36m"
GREEN="\033[32m"
YELLOW="\033[33m"
RED="\033[31m"
RESET="\033[0m"

echo -e "${BOLD}${CYAN}"
echo "  ___                   _____ __  __"
echo " / _ \ _ __   ___ _ __ |_   _|\ \/ /"
echo "| | | | '_ \ / _ \ '_ \  | |   \  / "
echo "| |_| | |_) |  __/ | | |_| |_  /  \ "
echo " \___/| .__/ \___|_| |_|_____|/_/\_\\"
echo "      |_|   Open-Source IXP Platform v3.0"
echo -e "${RESET}"

# 1. Detect container engine (Docker or Podman)
ENGINE=""
if command -v docker >/dev/null 2>&1; then
  ENGINE="docker"
elif command -v podman >/dev/null 2>&1; then
  ENGINE="podman"
else
  echo -e "${YELLOW}[!] Neither Docker nor Podman was found.${RESET}"
  if (( EUID != 0 )); then
    echo "Install Docker or Podman through your distribution's package manager first." >&2
    exit 1
  fi
  if command -v apt-get >/dev/null 2>&1; then
    ENGINE=docker
  elif command -v dnf >/dev/null 2>&1; then
    ENGINE=podman
  else
    echo "No supported package manager. Install Docker or Podman before continuing." >&2
    exit 1
  fi
  read -r -p "Install ${ENGINE} from configured distribution repositories? [y/N]: " INSTALL_ENGINE
  [[ "$INSTALL_ENGINE" =~ ^[Yy]$ ]] || exit 1
  if [[ "$ENGINE" == docker ]]; then
    apt-get update
    apt-get install -y --no-install-recommends docker.io
    systemctl enable --now docker
  else
    dnf -y --setopt='*.gpgcheck=1' install podman
  fi
fi

echo -e "${GREEN}[+] Container runtime detected: ${ENGINE}${RESET}"

# 2. Ask for HTTP listen port & networking mode
DEFAULT_PORT="${OPENIX_PORT:-8080}"
read -r -p "Enter OpenIX listen port [${DEFAULT_PORT}]: " PORT_INPUT
OPENIX_PORT="${PORT_INPUT:-$DEFAULT_PORT}"

if ! [[ "$OPENIX_PORT" =~ ^[0-9]+$ ]] || [ "$OPENIX_PORT" -lt 1 ] || [ "$OPENIX_PORT" -gt 65535 ]; then
  echo -e "${RED}[x] Invalid port: ${OPENIX_PORT}${RESET}"
  exit 1
fi

DEFAULT_NET="bridge"
read -r -p "Container network mode (bridge / host) [${DEFAULT_NET}]: " NET_INPUT
NET_MODE="${NET_INPUT:-$DEFAULT_NET}"

# 3. Generate cryptographically strong JWT secret if .env does not exist
if [ -f ".env" ] && grep -q "^OPENIX_JWT_SECRET=" .env; then
  JWT_SECRET=$(grep "^OPENIX_JWT_SECRET=" .env | cut -d'=' -f2-)
  echo -e "${GREEN}[+] Preserving existing OPENIX_JWT_SECRET from .env${RESET}"
else
  JWT_SECRET=$(openssl rand -hex 32 2>/dev/null || python3 -c "import secrets; print(secrets.token_hex(32))")
  cat > .env <<EOF
OPENIX_PORT=${OPENIX_PORT}
OPENIX_JWT_SECRET=${JWT_SECRET}
OPENIX_DATA_DIR=/data
EOF
  chmod 600 .env
  echo -e "${GREEN}[+] Generated secure .env (mode 600)${RESET}"
fi

# 4. Build image & start container
echo -e "${CYAN}[*] Building OpenIX container image (React 18 + FastAPI)...${RESET}"
${ENGINE} build -t openix:latest .

${ENGINE} rm -f openix-platform >/dev/null 2>&1 || true

echo -e "${CYAN}[*] Starting OpenIX on port ${OPENIX_PORT}...${RESET}"
if [ "$NET_MODE" = "host" ]; then
  ${ENGINE} run -d \
    --name openix-platform \
    --restart unless-stopped \
    --network host \
    -v openix_data:/data \
    --env-file .env \
    openix:latest \
    uvicorn main:app --app-dir /app/backend --host 0.0.0.0 --port "${OPENIX_PORT}"
else
  ${ENGINE} run -d \
    --name openix-platform \
    --restart unless-stopped \
    -p "${OPENIX_PORT}:8080" \
    -v openix_data:/data \
    --env-file .env \
    openix:latest
fi

sleep 3
SERVER_IP=$(hostname -I 2>/dev/null | awk '{print $1}' || echo "localhost")
echo ""
echo -e "${BOLD}${GREEN}=================================================================${RESET}"
echo -e "${BOLD}${GREEN} OpenIX v3.0 is running!${RESET}"
echo -e " Setup Wizard : ${CYAN}http://${SERVER_IP}:${OPENIX_PORT}/setup${RESET}"
echo -e " Health Check : ${CYAN}http://${SERVER_IP}:${OPENIX_PORT}/api/v1/health${RESET}"
echo -e " OpenAPI Docs : ${CYAN}http://${SERVER_IP}:${OPENIX_PORT}/docs${RESET}"
echo -e " Logs Command : ${YELLOW}${ENGINE} logs -f openix-platform${RESET}"
echo -e "${BOLD}${GREEN}=================================================================${RESET}"
