# TI-Man

TI-Man is an original, turn-based maze-chase game written for the built-in
TI BASIC on the TI-99/4A. It uses standard BASIC screen and keyboard calls and
does not require Extended BASIC, a memory expansion, or custom hardware. The
same BASIC program is intended to run on a TI-99/4A and in Classic99.

![TI-Man gameplay screenshot](img/ti-man.png)

## Build and run in Classic99

`TI-Man.bas` is a numbered TI BASIC source listing. The single `run.ps1` script
compiles it into a TI BASIC/TIFILES program in Classic99's existing `DSK1`
folder, also creates a `.DSK` image, and launches Classic99. Run it from
PowerShell in this folder:

```powershell
# PC
.\bin\run.ps1

# TI-99/4A
# Press any key to begin
# 1 for TI Basic
OLD DSK1.TI-MAN
RUN
# Controls: W, A, S, D to move, Q to quit
```

The script requires Python and xdt99 (`xbas99.py` and `xdm99.py`), which is
separate from Classic99. It looks for xdt99 in `C:\xdt99` by default; use
`-Xdt99Path` if it is installed elsewhere. The program file is written to
`C:\classic99\DSK1\TI-MAN`, and the disk image to `C:\classic99\TI-MAN.DSK`.
The generated `TI-MAN.tfi` and `.DSK` are staged in the ignored `build\`
directory before being copied to Classic99. The runner removes the old
`DSK1\TIMAN` entry but leaves other DSK1 files untouched.

Classic99 can load the program directly from its folder-backed DSK1 drive:
make sure DSK1 is set to **Files (FIAD)** and points to `C:\classic99\DSK1`,
then enter `OLD DSK1.TI-MAN` and `RUN` at the TI BASIC prompt. This avoids
mounting the `.DSK` image. To use the image instead, set DSK1 to
**TI Controller (DSK)** and point it to `C:\classic99\TI-MAN.DSK`.
The runner starts Classic99 with `C:\classic99` as its working directory, so
the default relative drive path `.\DSK1\` resolves to the existing disk folder.
The runner does not send keyboard input. At the startup screen, press any key
to continue, then press `1` to select TI BASIC. At the prompt, enter
`OLD DSK1.TI-MAN`, then `RUN`. Make sure DSK1 is configured either as
**Files (FIAD)** pointing to `C:\classic99\DSK1` or as **TI Controller (DSK)**
pointing to `C:\classic99\TI-MAN.DSK`.

The script rebuilds and replaces its outputs from the current BASIC source on
every normal run. Use `.\bin\run.ps1 -SkipBuild` to launch Classic99 without
xdt99; this requires the staged `build\TI-MAN.tfi` and an existing `TI-MAN`
program in DSK1, and skips rebuilding the disk image. Use `-OutputImage` or
`-FiadDirectory` to choose other paths.

Use **W** to move up, **A** left, **S** down, and **D** right. Each accepted
move advances all four creatures one turn. The top row labels the score `1UP`
and the best score `HIGH SCORE`; their digits appear directly below. Lives
icons sit one row above the bottom of the screen, to the left of the maze.
**Q** ends the game.

The maze in `TI-Man.bas` uses 22 rows of 17 characters: `#` is a wall, `.` a
regular pellet (displayed as a small centered dot), `o` a power pellet
(displayed as a larger centered circle), spaces are open floor, `T` is the
player start, and one `G` marks the shared spawn for all four ghosts. The
sprites are identified in order as W (red), X (pink), Y (cyan), and Z (orange).
Pellets are worth 10 points and power pellets 50. A power pellet makes all four
ghosts vulnerable for 30 turns; catches in that same power-up score 200, 400,
1200, then 1600 points. W chases the player, X aims four tiles ahead of the
player's last move, Y targets beyond the player relative to W, and Z chases
within eight grid steps or returns toward the shared spawn. These targets are
calculated directly without scanning the maze for pellets. Open left/right
edges wrap around to the opposite side.

## Compatibility notes

The program is deliberately limited to built-in TI BASIC features:
`CALL CLEAR`, `CALL SCREEN`, `CALL COLOR`, `CALL CHAR`, `CALL HCHAR`,
`CALL KEY`, `DATA`/`READ`, arrays, and standard string/numeric functions. It
draws on the 32-column text screen, so no Extended BASIC graphics or
cartridge-specific routines are needed.

The display uses a black background, solid blue walls, white text, centered
pellet dots and round power-ups, a yellow right-facing open-mouth player
sprite, and colored ghost sprites with rounder tops and flatter bottoms.

## Ghosts

| Color | Name (NA) | Name (JP) |
| --- | --- | --- |
| Red | Shadow "Blinky" | Oikake "Chaser" |
| Pink | Speedy "Pinky" | Machibuse "Ambusher" |
| Cyan | Bashful "Inky" | Kimagure "Fickle" |
| Orange | Pokey "Clyde" | Otoboke "Stupid" |

## Author

- [Simon Charest](mailto:simoncharest@gmail.com), Developer

## Technologies

- [Visual Studio Code](https://code.visualstudio.com/)
- [Claude](https://claude.ai/)
- [TI-BASIC](https://en.wikipedia.org/wiki/TI-BASIC)
- [PowerShell](https://learn.microsoft.com/en-us/powershell/)
- [Classic99](https://harmlesslion.com/software/classic99/)
- [GitHub](https://github.com/Simon-Charest/ti-man)

## Acknowledgments

| Credit | Details |
| --- | --- |
| Title | [Pac-Man](https://en.wikipedia.org/wiki/Pac-Man) \| Puck Man (JP) |
| Developer | [Namco](https://en.wikipedia.org/wiki/Namco) |
| Publishers | Namco (JP/DE) & [Midway Manufacturing](https://en.wikipedia.org/wiki/Midway_Games) (NA/FRA) |
| Designer | [Toru Iwatani](https://en.wikipedia.org/wiki/T%C5%8Dru_Iwatani) |
| Programmers | Shigeo Funaki & Shigeichi Ishimura |
| Artist | [Hiroshi Ono](https://en.wikipedia.org/wiki/Hiroshi_Ono_(artist)) |
| Composers | Shigeichi Ishimura & Toshio Kai |
| Releases | 1980-05-22 (JP) & 1980-10 (US) |
