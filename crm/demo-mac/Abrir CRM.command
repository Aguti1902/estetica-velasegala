#!/bin/bash
# Abre la versión de prueba del CRM de Clíniques Vela-Segalà en este Mac.
# Doble clic para abrir. Para cerrarlo, cierra esta ventana.
cd "$(dirname "$0")"

# Busca Node.js (nvm, Homebrew o instalación normal)
export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh" >/dev/null 2>&1
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"

if ! command -v node >/dev/null 2>&1; then
  echo ""
  echo "  Falta Node.js en este Mac. Descárgalo de https://nodejs.org (versión LTS),"
  echo "  instálalo y vuelve a hacer doble clic en «Abrir CRM»."
  echo ""
  open "https://nodejs.org/es/download"
  read -n 1 -s -r -p "  Pulsa una tecla para cerrar…"
  exit 1
fi

node servidor.mjs
