# TI-King

TI-King is a battle royale maze-chase game in the style of the TI-99/4A, for
1 to 4 players in one shared maze. It runs in a web browser and is played over
the internet through a small Node.js server, at <https://ti-king.slcti.ca/>.
It is a separate game from TI-Man, in the same repository.

## How to play

- Up to four players share one maze: **P1 yellow** starts bottom left,
  **P2 pink** bottom right, **P3 blue** top right and **P4 red** top left. Every
  round is played on a **stage picked at random** (never the same twice in a
  row): TI-King's own maze or one of the 15 stages from
  [pyman](https://github.com/Simon-Charest/pyman), kept as-is in
  [shared/stages.json](shared/stages.json). Openings at any edge lead to the
  opposite edge.
- The ghosts, **red, pink, cyan and orange**, move at 80% of a small player's
  speed: two at first, then one more every 20 seconds, up to four.
- A ghost knocks a player out of the round.
- Players of the **same size** (both small, or both big) **bounce** off each
  other: both are pushed back, even one that was standing still, and their
  controls wait until the bounce is over.
- The ghost pen in the middle of every stage is closed by white gates: the
  ghosts come out, players never get in.
- **Dots come in batches.** A round starts with the stage's own dots and
  power pellets, if it has any. After that (or from the start, on a stage
  without any), each batch is a few short strings (3 to 7 dots) along the
  corridors, at random places, with a power pellet at the end of one of them
  when none is left on the board. When the last dot of a batch is eaten, the
  next batch pops up somewhere else.
- **Fruits** pop up now and then (every 15 to 30 seconds) on a free tile away
  from the players: cherries, a strawberry, an orange, an apple or grapes,
  at random. A fruit stays about 10 seconds; nobody gets anything for eating
  it but the sound.
- A **power pellet** makes its eater big for about 7 seconds. A big player is
  **20% faster**, eats ghosts and players without power; two big players
  bounce. While somebody is big, the ghosts and the small players turn blue:
  big players eat them, and a small player and a blue ghost pass through each
  other. Another pellet makes its eater big too and restarts the power of
  everyone already big, so all powers end together.
- The **last player standing wins the round**, and the game goes on, round
  after round, counting each player's wins. It ends when nobody is left.
- **One player**: you play against a **CPU** player in the first free slot.
  It eats the nearest dots, keeps away from ghosts and stronger players, runs
  for a power pellet when chased and hunts while powered. As soon as someone
  joins, the CPU makes way at the next round; if the others leave, it comes
  back.

## Rooms and players

Each game takes place in a **room** with a four-letter code. Opening
<https://ti-king.slcti.ca/> joins the oldest open room that still has a free
place, even during a game (you then watch and play from the next round); a
new open room is made only when none has one.
A link with a code (for example `https://ti-king.slcti.ca/#BCDF`) goes to that
room, and **NEW** (under the room list) makes a private room that strangers
are never sent to; if a game nobody plays in already exists, NEW goes there
(and makes it private) instead of adding another empty game. Entering a room copies its link, ready to share so others
can join it. A room has 4 player slots, filled from any mix of:

- the 4 key sets on one keyboard,
- up to 4 USB controllers,
- other browsers anywhere on the internet.

Every browser talks to the server, even when all four players share one
computer. WASD, TFGH, IJKL and the arrows always play P1 to P4 when that slot
is free; controllers and remote players take the first free slot. Anyone who
arrives during a game watches it; pressing a key or controller button there
queues that player, who joins **at the next round** with no wins. Leaving
works the same way: a player who leaves during a game (B on a controller)
plays out the round and is gone at the next one. A connection that drops
comes back to its slot if it reconnects within 8 seconds. The lobby shows
the last game's **TI-King**: the player with the most wins.

Right of the game, under **GAMES**, the page lists every active game, open
or private, with how many people play in each, as `ABCD:2`; click one to go
there. The server keeps the list and sends it to every browser whenever a
game changes. Private only means that matchmaking never sends strangers
there.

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
| Stop the game for everyone, back to the title screen (wins are kept for the next game) | Esc or Backspace | Back / Select |
| Leave (lobby only) | Esc or Backspace (all local players) | B |

On a phone or tablet the page turns to **mobile mode**: an on-screen cross
like a NES controller's (a finger can slide from one arm to the next) and a
round red button that joins and starts. They sit under the game held
upright, and on each side of it held sideways. Add `?mobile=1` to the
address to force it on a computer, or `?mobile=0` to turn it off.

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

From Windows, in the repository folder:

```powershell
.\TI-King\deploy.ps1
.\TI-King\deploy.ps1 -Email you@example.com   # Let's Encrypt expiry warnings
```

It commits every local change (`-Message "..."` sets the message), pushes
`main` to GitHub, which is what the server deploys, connects to
`scharest@slcti.ca` with SSH, clones or pulls the repository into
`~/source/ti-man` there, runs [deploy/install.sh](deploy/install.sh), then
checks that <https://ti-king.slcti.ca/> answers. Run it again for every update.

sudo on the server asks for your password only when the installer is new or
has changed. That run installs a root-owned copy of it as
`/usr/local/sbin/ti-king-install` and a sudo rule
(`/etc/sudoers.d/ti-king-deploy`) that lets your account run that copy, and
nothing else, without a password; later deploys use it. To undo, delete both
files.

The installer, which can also be run by hand on the server
(`bash TI-King/deploy/install.sh --domain ti-king.slcti.ca`), works on Debian
and Ubuntu and is safe to repeat:

- copies the game to `/opt/ti-king` and runs it as the `ti-king` systemd
  service, under its own system user, on `127.0.0.1:9940`;
- adds the site to nginx, or to Apache if Apache is the web server already
  running (it installs nginx if there is neither);
- with an nginx stream router already on port 443 (routing by name with
  `ssl_preread`), serves HTTPS on `127.0.0.1:9941` and adds
  `ti-king.slcti.ca` to the router's `map` (keeping a backup);
- gets a Let's Encrypt certificate, renewed automatically, and redirects
  HTTP to HTTPS;
- opens ports 80 and 443 if the ufw firewall is on.

Needs: a DNS record for `ti-king.slcti.ca` pointing to the server, ports 80
and 443 reaching it from the internet, and Node.js 18 or later installed for
the whole system (not only through nvm). Options such as `-Server`, `-User`,
`-SshPort`, `-Domain`, `-Port` and `-RemoteDir` change the defaults.

## How it works

| File | Role |
| --- | --- |
| [shared/game.js](shared/game.js) | Maze and rules, loaded by the server and the browser |
| [server/server.js](server/server.js) | Serves the page, runs the rooms and their games |
| [server/websocket.js](server/websocket.js) | A small WebSocket server (RFC 6455), no libraries |
| [client/index.html](client/index.html) | The page |
| [client/client.js](client/client.js) | Drawing, sound, keyboards, controllers, connection |
| [test/test.js](test/test.js) | Tests |
| [deploy.ps1](deploy.ps1) | Deploys from Windows over SSH |
| [deploy/install.sh](deploy/install.sh) | Installs or updates the game on the server |

The server is in charge: it runs each game at 7 steps per second and sends
every browser a snapshot after each step. Browsers send only key presses and
draw the snapshots: each player and ghost walks the tiles it is sent at a
steady speed, so snapshots that come early or late do not make it jump or
stop, and it hurries a little when it falls behind. A turn that reaches the
server one step after the player passed the opening is still taken, from the
opening, so a little lag does not make players miss corners. Graphics
use the TMS9918A palette with 8x8 patterns (16x16 when powered, like
magnified TI sprites) and sound uses TMS9919-style square-wave tones.

## Making a stage

Open **/stage.html** on the running server (for example
<http://localhost:9940/stage.html>), choose a picture of a maze with
**BROWSE...** (or paste or drop one). The page at once finds
the grid from the picture, then the walls, dots (`.`), power pellets (`o`)
and the ghosts' pen (where it puts the `G`), and writes the stage on the
right, checked with the game's own rules. Copy it into
[shared/stages.json](shared/stages.json) and restart the server. Crop the
picture to the maze first. The page needs to read the picture's pixels,
which Firefox's fingerprinting protection does not allow.

## The start tune

The tune that plays before each round is [shared/music.txt](shared/music.txt),
written as **guitar tab**: one line per string (`e|--8--|`, top to bottom
e B G D A E in standard tuning), a number for a fret, and every character but
`|` one column of time. A line such as `64 ms` sets the length of a column.
A note lasts until the next one of its voice; notes in the same column are
separate voices, the highest first, up to three (a melody over a bass, say).
Tab blocks one after another carry the tune on. Plain notes also work
(`E5 D#5 C#5`, one per sixteenth, `.` to hold, `-` for a rest).

To try a tune, open **/piano.html** on the running server (for example
<http://localhost:9940/piano.html>): it plays the tune with the game's sound,
lights up each note on a piano as it plays, lets you play notes by hand (mouse
or keyboard), writing each one into the tune, and saves your tune as `music.txt`.

Keep it to about 3 seconds, the length of the READY screen. Browsers load it
with the page, so an edit shows on the next refresh; if it cannot be read,
TI-King plays its own tune.

## Author

Simon Charest
