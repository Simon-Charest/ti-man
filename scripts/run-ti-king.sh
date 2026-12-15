#!/usr/bin/env bash
# Runs the TI-King game server and opens the game in a browser when there is
# a desktop. --lan listens on every network address so other computers can
# join. Press Ctrl+C to stop the server.

set -euo pipefail

usage() {
    echo "Usage: $0 [--port N] [--lan] [--no-browser] [--node PATH]"
}

port=9940
listen=127.0.0.1
browser=1
node=node
while [ $# -gt 0 ]; do
    case "$1" in
        -p|--port) port="${2:?--port needs a number}"; shift 2 ;;
        --lan) listen=0.0.0.0; shift ;;
        --no-browser) browser=0; shift ;;
        --node) node="${2:?--node needs a path}"; shift 2 ;;
        -h|--help) usage; exit 0 ;;
        *) echo "Unknown option: $1" >&2; usage >&2; exit 2 ;;
    esac
done

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
game_root="$(dirname "$script_dir")/TI-King"
server="$game_root/server/server.js"
url="http://localhost:$port/"

if ! command -v "$node" >/dev/null 2>&1; then
    echo "Node.js was not found. Install Node.js 18 or later, or pass its path with --node." >&2
    exit 1
fi
if [ ! -f "$server" ]; then
    echo "Server file not found: $server" >&2
    exit 1
fi

# Something already answering on the port would look like a running server.
port_open() {
    (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null
}
if port_open; then
    echo "Port $port is already in use by another program." >&2
    echo "Choose another port with --port, or see what uses it with: sudo ss -ltnp 'sport = :$port'" >&2
    exit 1
fi

cd "$game_root"
PORT="$port" HOST="$listen" "$node" "$server" &
pid=$!

stop() {
    kill "$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null || true
}
trap 'stop; exit 130' INT TERM
trap stop EXIT

# Wait until the server accepts connections before opening the browser.
ready=0
for _ in $(seq 50); do
    kill -0 "$pid" 2>/dev/null || break
    if port_open; then
        ready=1
        break
    fi
    sleep 0.2
done
sleep 0.2
if [ "$ready" -ne 1 ] || ! kill -0 "$pid" 2>/dev/null; then
    echo "The TI-King server did not start on port $port." >&2
    exit 1
fi

if [ "$listen" = 0.0.0.0 ]; then
    for address in $(hostname -I 2>/dev/null || true); do
        case "$address" in
            *:*|127.*|169.254.*) ;;
            *) echo "Other computers can join at http://$address:$port/" ;;
        esac
    done
fi
echo "TI-King is running at $url (Ctrl+C to stop)"

if [ "$browser" -eq 1 ] && [ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]; then
    if command -v xdg-open >/dev/null 2>&1; then
        xdg-open "$url" >/dev/null 2>&1 || true
    fi
fi

wait "$pid"
