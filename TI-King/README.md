# TI-King

TI-King is a battle royale maze-chase game in the style of the TI-99/4A, for
1 to 4 players in one shared maze. It runs in a web browser and is played over
the internet through a small Node.js server, at <https://ti-king.slcti.ca/>.
It is a separate game from TI-Man, in the same repository.

## How to play

- Up to four players, **yellow, pink, cyan and red**, start in the corners of
  one maze. Ghosts leave the pen in the middle: two at first, then one more
  every 20 seconds, up to four.
- A ghost knocks a player out of the round.
- Players without power **bounce** off each other.
- A **power pellet** makes its eater big for about 7 seconds. A powered player
  eats ghosts and players without power. When two powered players meet, the
  one with more power left wins. The ghosts turn blue and can be eaten by
  anyone while somebody is powered.
- The **last player standing wins the round**. The first to win 3 rounds is
  crowned **TI-King**.
- The maze refills when every dot is eaten.
- **One player**: 3 lives; survive and score as long as you can.

| Points | |
| --- | --- |
| Dot | 10 |
| Power pellet | 50 |
| Ghost | 200, 400, 800, 1600 in a row |
| Player | 500 |

## Rooms and players

Each game takes place in a **room** with a four-letter code. Opening the site
creates a room; share the link (for example `https://ti-king.slcti.ca/#BCDF`)
so others can join it. A room has 4 player slots, filled from any mix of:

- the 4 key sets on one keyboard,
- up to 4 USB controllers,
- other browsers anywhere on the internet.

Every browser talks to the server, even when all four players share one
computer. Players join only **in the lobby, between games**. Anyone who arrives
during a game watches it and can join the next one. A player who leaves during
a game is out for the rest of it; a connection that drops comes back to its
slot if it reconnects within 8 seconds. If only one player is left, that
player is the TI-King.

## Controls

| Player | Up | Left | Down | Right |
| --- | --- | --- | --- | --- |
| P1 | W | A | S | D |
| P2 | T | F | G | H |
| P3 | I | J | K | L |
| P4 | ↑ | ← | ↓ | → (or numpad 8, 4, 5, 6) |

| Action | Keyboard | Controller |
| --- | --- | --- |
| Join | Any key of a set | A, or any direction |
| Steer | Direction keys | D-pad or left stick |
| Start the game | Enter or Space | Start |
| Leave (lobby only) | Esc or Backspace (all local players) | B |

Players never need to hold a key: a tap turns at the next corner, and the
player keeps going until a wall. This also helps on keyboards that cannot
register many keys at once.

## Run it locally

Needs [Node.js](https://nodejs.org/) 18 or later; there is nothing to install.
From the repository folder, this starts the server and opens the game in your
browser (Ctrl+C stops it):

```powershell
.\scripts\run-ti-king.ps1           # this computer only
.\scripts\run-ti-king.ps1 -Lan      # other computers on your network can join
.\scripts\run-ti-king.ps1 -Port 8080 -NoBrowser
```

Or, without the script:

```powershell
cd TI-King
npm start
```

Open <http://localhost:9940/> in one or more browser tabs. To let other
computers on your network join, start it with `HOST=0.0.0.0` (PowerShell:
`$env:HOST = "0.0.0.0"; npm start`) and open `http://<your-ip>:9940/`.

`npm test` checks the maze, plays hundreds of random games and runs the server
with real WebSocket clients (Node 22 or later for that part).

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `9940` | Port to listen on |
| `HOST` | `127.0.0.1` | Address to listen on |

## Deploy to ti-king.slcti.ca

On a Linux server with Node.js and nginx:

1. Point a DNS `A` record for `ti-king.slcti.ca` at the server.
2. Copy the `TI-King` folder to `/opt/ti-king` and create a `ti-king` user
   (`sudo useradd --system ti-king`).
3. Install [deploy/ti-king.service](deploy/ti-king.service) as a systemd
   service: `sudo systemctl enable --now ti-king`.
4. Install [deploy/nginx.conf](deploy/nginx.conf) as an nginx site and get the
   HTTPS certificate with `sudo certbot --nginx -d ti-king.slcti.ca`.

Apache works too: proxy `/` to `http://127.0.0.1:9940/` and `/ws` to
`ws://127.0.0.1:9940/ws` (modules `proxy_http` and `proxy_wstunnel`).

## How it works

| File | Role |
| --- | --- |
| [shared/game.js](shared/game.js) | Maze and rules, loaded by the server and the browser |
| [server/server.js](server/server.js) | Serves the page, runs the rooms and their games |
| [server/websocket.js](server/websocket.js) | A small WebSocket server (RFC 6455), no libraries |
| [client/index.html](client/index.html) | The page |
| [client/client.js](client/client.js) | Drawing, sound, keyboards, controllers, connection |
| [test/test.js](test/test.js) | Tests |

The server is in charge: it runs each game at 7 steps per second and sends
every browser a snapshot after each step. Browsers send only key presses and
draw the snapshots, gliding the players and ghosts between tiles. Graphics
use the TMS9918A palette with 8x8 patterns (16x16 when powered, like
magnified TI sprites) and sound uses TMS9919-style square-wave tones.

## Author

Simon Charest
