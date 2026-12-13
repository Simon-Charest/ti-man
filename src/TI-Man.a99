**************************************
* TI-Man: Pac-Man Clone for TI-99/4A *
**************************************

       IDT  'TI-MAN'
       REF  VSBW,VMBW,VWTR,KSCAN

       JMP  START

WORK   EQU  >8300
KMODE  EQU  >8374
KCODE  EQU  >8375
SOUND  EQU  >8400

WALL   EQU  128
DOT    EQU  136
POWERP EQU  144
PACMAN EQU  152
GATE   EQU  192
BOARDOFF EQU 38
FLASHSTART EQU 12
FLASHRATE EQU 2
GHQUEUE EQU 1
GHWAIT EQU 2
* VDP address of the five free tiles below the ghost pen (row 13, columns 7-11).
READYADDR EQU 461
HIDDENY EQU >C0

START  LIMI 0
       LWPI WORK

* Configure graphics mode, name/pattern/color tables and text colors.
       LI   R0,>0000
       BLWP @VWTR
       LI   R0,>01E0
       BLWP @VWTR
       LI   R0,>0200
       BLWP @VWTR
       LI   R0,>0380
       BLWP @VWTR
       LI   R0,>0401
       BLWP @VWTR
       LI   R0,>0506
       BLWP @VWTR
       LI   R0,>0602
       BLWP @VWTR
       LI   R0,>07F1
       BLWP @VWTR

       LI   R0,>2000
       LI   R1,COLORS
       LI   R2,24
       BLWP @VMBW
       LI   R0,>2018
       LI   R1,GATECOLOR
       LI   R2,1
       BLWP @VMBW

       LI   R0,>0C00
       LI   R1,WALLPAT
       LI   R2,8
       BLWP @VMBW
       LI   R0,>0C40
       LI   R1,DOTPAT
       LI   R2,8
       BLWP @VMBW
       LI   R0,>0C80
       LI   R1,POWERPAT
       LI   R2,8
       BLWP @VMBW
       LI   R0,>0CC0
       LI   R1,PACPAT
       LI   R2,8
       BLWP @VMBW
* Sprite patterns at >1000: 0 closed mouth, 1-4 open mouth facing
* up/right/down/left (the DIR values), 5 ghost, 6 frightened ghost.
       LI   R0,>1000
       LI   R1,SPRPATS
       LI   R2,56
       BLWP @VMBW
       LI   R0,>0E00
       LI   R1,GATEPAT
       LI   R2,8
       BLWP @VMBW

       LI   R0,>0300
       LI   R1,>D000
       BLWP @VSBW
       LI   R0,0
       LI   R1,>2000
       LI   R2,768
CLRSC  BLWP @VSBW
       INC  R0
       DEC  R2
       JNE  CLRSC

* N jumps here to start a new game; the high score is kept.
NEWGAME
       LIMI 0
       BL   @RESETLVL
       LI   R0,1
       LI   R1,UPTXT
       LI   R2,3
       BLWP @VMBW
       LI   R0,13
       LI   R1,HISCORETXT
       LI   R2,10
       BLWP @VMBW
       LI   R0,3
       MOV  R0,@LIVES
       CLR  @SCORE
       CLR  @POWER
       CLR  @FRAME
       BL   @UPDATEHUD
       BL   @SILENCE
       LI   R0,READYADDR
       LI   R1,READYTXT
       LI   R2,5
       BLWP @VMBW
       LI   R0,SFXSTART
       BLWP @PLAYSFXV
       BL   @SFXWAIT
       LI   R0,READYADDR
       LI   R1,BLANKTXT
       LI   R2,5
       BLWP @VMBW
       LI   R0,1
       MOV  R0,@SIRENON

* Poll the keyboard and joystick continuously; movement and ghosts advance every six scans.
MAIN   LIMI 2
       NOP
       LIMI 0
       CLR  R9
       MOVB R9,@KMODE
       BLWP @KSCAN
       BL   @WAITSND
       LI   R8,>FF00
       CB   @KCODE,R8
       JNE  KEYIN
       BL   @READJOY
       JMP  TICK
KEYIN  MOVB @KCODE,R0
       SRL  R0,8
       CI   R0,>0057
       JEQ  UPKEY
       CI   R0,>0044
       JEQ  RIGHTKEY
       CI   R0,>0053
       JEQ  DOWNKEY
       CI   R0,>0041
       JEQ  LEFTKEY
       CI   R0,>0051
       JEQ  QUIT
       CI   R0,>004E
       JEQ  NEWGAME
       JMP  TICK
UPKEY  LI   R0,1
       MOV  R0,@DIR
       JMP  TICK
RIGHTKEY
       LI   R0,2
       MOV  R0,@DIR
       JMP  TICK
DOWNKEY
       LI   R0,3
       MOV  R0,@DIR
       JMP  TICK
LEFTKEY
       LI   R0,4
       MOV  R0,@DIR
TICK   INC  @FRAME
       MOV  @FRAME,R0
       CI   R0,6
       JNE  MAIN
       CLR  @FRAME
       MOV  @POWER,R0
       CI   R0,0
       JLE  NOTPOWER
       DEC  @POWER
       MOV  @POWER,R0
       CI   R0,0
       JGT  POWERACTIVE
       BL   @POWEREXPIRE
       JMP  NOTPOWER
POWERACTIVE
       CI   R0,FLASHSTART
       JGT  NOTPOWER
       BL   @POWERFLASH
NOTPOWER
       BL   @UPDATEMODE
       BL   @MOVEPAC
       BL   @MOVEGHOSTS
       BL   @COLLIDE
       MOV  @DEATH,R0
       CI   R0,0
       JEQ  NODEATH
       BL   @RESPAWN
       JMP  MAIN
NODEATH
       BL   @RELEASEGHOST
       MOV  @REMAIN,R0
       CI   R0,0
       JNE  NOTWIN
       BL   @WIN
NOTWIN
       BL   @ENDTICK
       JMP  MAIN

* Q resets the console to the TI title screen through the reset vector.
QUIT   LIMI 0
       BL   @SILENCE
       BLWP @>0000

* Read joystick 2 through the CRU and set DIR for a single direction.
* Lines are active low: >1000 up, >0800 down, >0400 right, >0200 left
* (>0100 is fire). Diagonals produce combined bits and leave DIR unchanged.
* A move also clears the console screen-blank timer, as a key press does.
READJOY
       LI   R12,>0024
       LI   R0,>0700
       LDCR R0,3
       LI   R12,>0006
       STCR R0,5
       INV  R0
       ANDI R0,>1E00
       LI   R1,1
       CI   R0,>1000
       JEQ  JOYSET
       LI   R1,3
       CI   R0,>0800
       JEQ  JOYSET
       LI   R1,2
       CI   R0,>0400
       JEQ  JOYSET
       LI   R1,4
       CI   R0,>0200
       JNE  JOYDONE
JOYSET MOV  R1,@DIR
       CLR  @>83D6
JOYDONE
       B    *R11

* Sound engine (TMS9919 at >8400). Tone 1 plays effects from tables; tone 2
* plays the background siren, or a faster, lower warble while ghosts are blue.
* SNDSTEP advances both by one sound tick; callers wait about 8 ms between ticks.

* Main-loop delay: four sound ticks, matching the previous 4096-count wait.
WAITSND
       LI   R10,4
WAITSL BLWP @SNDSTEPV
       LI   R9,1024
WAITSD DEC  R9
       JNE  WAITSD
       DEC  R10
       JNE  WAITSL
       B    *R11

* Play the current effect to its end with the siren muted. Uses R9.
SFXWAIT
       CLR  @SIRENON
SFXWL  BLWP @SNDSTEPV
       LI   R9,1024
SFXWD  DEC  R9
       JNE  SFXWD
       MOV  @SFXPTR,R9
       JNE  SFXWL
       B    *R11

* Mute all four sound channels. Uses R1.
SILENCE
       LI   R1,>9F00
       MOVB R1,@SOUND
       LI   R1,>BF00
       MOVB R1,@SOUND
       LI   R1,>DF00
       MOVB R1,@SOUND
       LI   R1,>FF00
       MOVB R1,@SOUND
       CLR  @SFXPTR
       CLR  @SIRENON
       B    *R11

* BLWP @PLAYSFXV with the caller's R0 = effect table. A lower-priority
* effect does not interrupt a higher-priority one that is still playing.
PLAYSFX
       MOV  *R13,R4
       MOV  *R4+,R1
       MOV  @SFXPTR,R0
       JEQ  PLAYSET
       C    R1,@SFXPRI
       JLT  PLAYDONE
PLAYSET
       MOV  R1,@SFXPRI
       MOV  R4,@SFXPTR
       CLR  @SFXLEFT
PLAYDONE
       RTWP

SNDSTEP
       MOV  @SFXPTR,R4
       JEQ  SNDSIREN
       DEC  @SFXLEFT
       JGT  SNDSIREN
       MOV  *R4+,R1
       CI   R1,>FFFF
       JNE  SNDNOTE
       CLR  @SFXPTR
       LI   R3,>9F00
       MOVB R3,@SOUND
       JMP  SNDSIREN
SNDNOTE
       MOV  *R4+,@SFXLEFT
       MOV  R4,@SFXPTR
       LI   R3,>9F00
       MOV  R1,R1
       JEQ  SNDVOL
       LI   R2,>8000
       BL   @SETTONE
       LI   R3,>9100
SNDVOL MOVB R3,@SOUND
SNDSIREN
       MOV  @SIRENON,R0
       JNE  SIRPLAY
       LI   R3,>BF00
       MOVB R3,@SOUND
       RTWP
SIRPLAY
       INC  @SIRPHASE
       MOV  @SIRPHASE,R0
       MOV  @POWER,R1
       JEQ  SIRNORMAL
       ANDI R0,>0007
       SLA  R0,4
       LI   R1,320
       S    R0,R1
       JMP  SIRSET
SIRNORMAL
       SRL  R0,1
       ANDI R0,>001F
       CI   R0,16
       JLT  SIRUP
       NEG  R0
       AI   R0,31
SIRUP  SLA  R0,2
       LI   R1,190
       S    R0,R1
SIRSET LI   R2,>A000
       BL   @SETTONE
       LI   R3,>B900
       MOVB R3,@SOUND
       RTWP

* Write a 10-bit divider in R1 to the tone channel whose latch bits are in R2.
SETTONE
       MOV  R1,R3
       ANDI R3,>000F
       SWPB R3
       SOC  R2,R3
       MOVB R3,@SOUND
       SRL  R1,4
       SWPB R1
       MOVB R1,@SOUND
       B    *R11

* Convert the readable 22 x 17 source map to tile codes and record starts.
CONVERT
       MOV  R11,@CONVLINK
       CLR  @REMAIN
       LI   R8,MAPSRC
       LI   R9,MAP
       LI   R10,374
CONVCOPY
       MOVB *R8+,R0
       MOVB R0,*R9+
       DEC  R10
       JNE  CONVCOPY
       LI   R8,MAP
       LI   R6,1
CONVROW
       LI   R7,1
CONVCOL
       MOVB *R8,R0
       ANDI R0,>FF00
       CI   R0,>2300
       JEQ  CONVWALL
       CI   R0,>2E00
       JEQ  CONVDOT
       CI   R0,>6F00
       JEQ  CONVPOWER
       CI   R0,>5400
       JEQ  CONVPAC
       CI   R0,>4700
       JEQ  CONVGHOST
       CI   R0,>2D00
       JEQ  CONVGATE
       LI   R1,>2000
       JMP  CONVSTORE
CONVWALL
       LI   R1,>8000
       JMP  CONVSTORE
CONVDOT
       LI   R1,>8800
       INC  @REMAIN
       JMP  CONVSTORE
CONVPOWER
       LI   R1,>9000
       INC  @REMAIN
       JMP  CONVSTORE
CONVPAC
       MOV  R6,@PACR
       MOV  R7,@PACC
       MOV  R6,@STARTR
       MOV  R7,@STARTC
       LI   R1,>2000
       JMP  CONVSTORE
CONVGHOST
       MOV  R6,@SPAWNR
       MOV  R7,@SPAWNC
       LI   R0,1
       MOV  R0,@GDIR
       MOV  R0,@GDIR+2
       MOV  R0,@GDIR+4
       MOV  R0,@GDIR+6
       MOV  R6,@GROW
       MOV  R6,@GROW+2
       MOV  R6,@GROW+4
       MOV  R6,@GROW+6
       MOV  R7,@GCOL
       MOV  R7,@GCOL+2
       MOV  R7,@GCOL+4
       MOV  R7,@GCOL+6
       LI   R1,>2000
       JMP  CONVSTORE
CONVGATE
       LI   R1,>C000
CONVSTORE
       MOVB R1,*R8+
       INC  R7
       CI   R7,18
       JNE  CONVCOL
       INC  R6
       CI   R6,23
       JNE  CONVROW
       MOV  @CONVLINK,R11
       B    *R11

* Draw all 374 map cells in their assigned colors.
DRAWBOARD
       MOV  R11,@BOARDLINK
       LI   R8,MAP
       LI   R6,1
BOARDROW
       LI   R7,1
BOARDCOL
       MOVB *R8+,R1
       MOV  R6,R0
       SLA  R0,5
       AI   R0,BOARDOFF
       A    R7,R0
       BLWP @VSBW
       INC  R7
       CI   R7,18
       JNE  BOARDCOL
       INC  R6
       CI   R6,23
       JNE  BOARDROW
       MOV  @BOARDLINK,R11
       B    *R11

* Finish a tick: update the HUD, then move the sprites.
ENDTICK
       MOV  R11,@ENDLINK
       BL   @UPDATEHUD
       MOV  @ENDLINK,R11

* Draw the player and four ghosts as sprites 0-4 at their current tiles.
* Tile row R, column C sits at pixel Y = 8R+7 (the VDP adds 1) and X = 8C+48.
* The player shows its facing pattern or a closed mouth; queued ghosts and,
* while dying, all ghosts are moved below the screen.
DRAWACT
       LI   R3,SPRBUF
       MOV  @PACR,R0
       SLA  R0,3
       AI   R0,7
       SWPB R0
       MOVB R0,*R3+
       MOV  @PACC,R0
       SLA  R0,3
       AI   R0,48
       SWPB R0
       MOVB R0,*R3+
       CLR  R0
       MOV  @DYING,R1
       JNE  SPRPAC
       MOV  @MOUTH,R1
       JNE  SPRPAC
       MOV  @FACE,R0
SPRPAC SWPB R0
       MOVB R0,*R3+
       LI   R0,>0B00
       MOVB R0,*R3+
       CLR  R5
SPRGLOOP
       MOV  @GROW(R5),R0
       SLA  R0,3
       AI   R0,7
       MOV  @GSTATE(R5),R1
       CI   R1,GHQUEUE
       JNE  SPRGDEAD
       LI   R0,HIDDENY
SPRGDEAD
       MOV  @DYING,R1
       JEQ  SPRGY
       LI   R0,HIDDENY
SPRGY  SWPB R0
       MOVB R0,*R3+
       MOV  @GCOL(R5),R0
       SLA  R0,3
       AI   R0,48
       SWPB R0
       MOVB R0,*R3+
       MOV  @POWER,R1
       JGT  SPRBLUE
       LI   R0,>0500
       MOVB R0,*R3+
       MOV  R5,R1
       SRL  R1,1
       MOVB @SPRCOLS(R1),*R3+
       JMP  SPRGNEXT
SPRBLUE
       LI   R0,>0600
       MOVB R0,*R3+
       LI   R0,>0500
       MOV  @FLASHSTATE,R1
       JEQ  SPRBCOL
       LI   R0,>0F00
SPRBCOL
       MOVB R0,*R3+
SPRGNEXT
       AI   R5,2
       CI   R5,8
       JNE  SPRGLOOP
       LI   R0,>D000
       MOVB R0,*R3
       LI   R0,>0300
       LI   R1,SPRBUF
       LI   R2,21
       BLWP @VMBW
       B    *R11

* Return the tile code at row R0, column R1 in R2.
GETTILE
       MOV  R0,R3
       DEC  R3
       MOV  R3,R4
       SLA  R3,4
       A    R4,R3
       MOV  R1,R4
       DEC  R4
       A    R4,R3
       MOVB @MAP(R3),R2
       SRL  R2,8
       B    *R11

* Draw the map tile at row R0, column R1 (actors are sprites).
DRAWTILE
       MOV  R11,@TILELINK
       MOV  R0,@CELLR
       MOV  R1,@CELLC
       BL   @GETTILE
       SWPB R2
       MOV  R2,R1
       MOV  @CELLR,R0
       SLA  R0,5
       AI   R0,BOARDOFF
       A    @CELLC,R0
       BLWP @VSBW
       MOV  @TILELINK,R11
       B    *R11

* Move Pac-Man one tile in the most recently requested direction.
MOVEPAC
       MOV  R11,@PACL
       MOV  @PACR,R6
       MOV  @PACC,R7
       MOV  R6,@PACOLDROW
       MOV  R7,@PACOLDCOL
       MOV  R6,R0
       MOV  R7,R1
       MOV  @DIR,R2
       CI   R2,1
       JEQ  PACUP
       CI   R2,2
       JEQ  PACRIGHT
       CI   R2,3
       JEQ  PACDOWN
       CI   R2,4
       JEQ  PACLEFT
       JMP  PACDONE
PACUP  DEC  R6
       JMP  PACCHECK
PACRIGHT
       INC  R7
       JMP  PACWRAP
PACDOWN
       INC  R6
       JMP  PACCHECK
PACLEFT
       DEC  R7
PACWRAP
       CI   R7,1
       JHE  PACWRAP2
       LI   R7,17
       JMP  PACCHECK
PACWRAP2
       CI   R7,17
       JLE  PACCHECK
       LI   R7,1
PACCHECK
       CI   R6,1
       JLT  PACDONE
       CI   R6,22
       JGT  PACDONE
       MOV  R6,R0
       MOV  R7,R1
       BL   @GETTILE
       CI   R2,WALL
       JEQ  PACDONE
       CI   R2,GATE
       JEQ  PACDONE
       CI   R2,DOT
       JNE  PACPOWER
       MOV  @SCORE,R3
       AI   R3,10
       MOV  R3,@SCORE
       DEC  @REMAIN
       LI   R0,SFXCHOMPA
       INV  @CHOMPSEL
       JEQ  PACCHOMP
       LI   R0,SFXCHOMPB
PACCHOMP
       BLWP @PLAYSFXV
       JMP  PACCLEAR
PACPOWER
       CI   R2,POWERP
       JNE  PACCLEAR
       MOV  @SCORE,R3
       AI   R3,50
       MOV  R3,@SCORE
       DEC  @REMAIN
       LI   R0,SFXPOWER
       BLWP @PLAYSFXV
       LI   R3,60
       MOV  R3,@POWER
       MOV  R2,@POWEROLD
       LI   R0,FLASHRATE
       MOV  R0,@FLASHDIV
       CLR  @FLASHSTATE
       CLR  @EATCOUNT
       MOV  @POWEROLD,R2
PACCLEAR
       CI   R2,DOT
       JEQ  PACSETFLOOR
       CI   R2,POWERP
       JNE  PACMOVE
PACSETFLOOR
       MOV  R6,R3
       DEC  R3
       MOV  R3,R4
       SLA  R3,4
       A    R4,R3
       MOV  R7,R4
       DEC  R4
       A    R4,R3
       LI   R1,>2000
       MOVB R1,@MAP(R3)
PACMOVE
       MOV  @DIR,@FACE
       INV  @MOUTH
       MOV  @PACR,R0
       MOV  @PACC,R1
       MOV  R6,@PACR
       MOV  R7,@PACC
       BL   @DRAWTILE
       MOV  R6,R0
       MOV  R7,R1
       BL   @DRAWTILE
PACDONE
       MOV  @PACL,R11
       B    *R11

* Use the original row-first chase, with legal-neighbor fallbacks.
MOVEGHOSTS
       MOV  R11,@GHOSTSL
       CLR  R5
GHOSTLOOP
       MOV  @GROW(R5),R0
       MOV  R0,@GHOLDROW(R5)
       MOV  @GCOL(R5),R0
       MOV  R0,@GHOLDCOL(R5)
       MOV  @GSTATE(R5),R0
       CI   R0,0
       JNE  GHOSTNEXT
       BL   @MOVEGHOST
GHOSTNEXT
       AI   R5,2
       CI   R5,8
       JNE  GHOSTLOOP
       MOV  @GHOSTSL,R11
       B    *R11

UPDATEMODE
       MOV  R11,@MODELINK
       MOV  @MODEPHASE,R0
       CI   R0,7
       JHE  MODEDONE
       DEC  @MODETIMER
       MOV  @MODETIMER,R0
       CI   R0,0
       JGT  MODEDONE
       INC  @MODEPHASE
       MOV  @MODEPHASE,R0
       CI   R0,7
       JHE  MODEFINAL
       MOV  R0,R1
       ANDI R1,1
       CI   R1,0
       JEQ  MODESCATTER
       CLR  @SCATTER
       LI   R1,200
       MOV  R1,@MODETIMER
       JMP  MODEFLIP
MODESCATTER
       LI   R1,1
       MOV  R1,@SCATTER
       CI   R0,2
       JEQ  MODELONG
       LI   R1,50
       JMP  MODESET
MODELONG
       LI   R1,70
MODESET
       MOV  R1,@MODETIMER
       JMP  MODEFLIP
MODEFINAL
       CLR  @SCATTER
       CLR  @MODETIMER
MODEFLIP
       LI   R0,1
       CLR  R5
MODEFLIPLOOP
       MOV  R0,@GHREV(R5)
       AI   R5,2
       CI   R5,8
       JNE  MODEFLIPLOOP
MODEDONE
       MOV  @MODELINK,R11
       B    *R11

MOVEGHOST
       MOV  R11,@GHOSTL
       MOV  @GROW(R5),R6
       MOV  @GCOL(R5),R7
       MOV  R6,@OLDR
       MOV  R7,@OLDC
       BL   @GETGHTARGET
       MOV  @GDIR(R5),R0
       AI   R0,2
       CI   R0,4
       JLE  GHREVERSE
       AI   R0,-4
GHREVERSE
       MOV  R0,@GHREVDIR
       CLR  @GHOSTFOUND
       CLR  @GHOSTBACK
       LI   R0,>7FFF
       MOV  R0,@GHBESTDIST
       CLR  @GHSTART
       MOV  @POWER,R0
       CI   R0,0
       JLE  GHORDERSTART
       MOV  @FRSEED,R0
       MOV  R0,R1
       SRL  R1,15
       SLA  R0,1
       CI   R1,0
       JEQ  GHSEEDSTORE
       XOR  @FRPOLY,R0
GHSEEDSTORE
       MOV  R0,@FRSEED
       ANDI R0,>0003
       SLA  R0,3
       MOV  R0,@GHSTART
GHORDERSTART
       MOV  @GHREV(R5),R0
       CI   R0,0
       JEQ  GHORDERINIT
       MOV  @GHREVDIR,R0
       MOV  R0,@GHCANDDIR
       BL   @GHCANDIDATE
       MOV  @GHOSTFOUND,R0
       CI   R0,0
       JGT  GHSELECT
       CLR  @GHREV(R5)
       CLR  @GHOSTBACK
GHORDERINIT
       CLR  R8
       CLR  R9
GHORDER
       MOV  @GHSTART,R2
       A    R8,R2
       MOV  @GHROTATE(R2),R0
       MOV  R0,@GHCANDDIR
       BL   @GHCANDIDATE
       AI   R8,2
       INC  R9
       CI   R9,4
       JNE  GHORDER
       MOV  @GHOSTFOUND,R0
       CI   R0,0
       JGT  GHSELECT
       MOV  @GHOSTBACK,R0
       CI   R0,0
       JEQ  GHSTAY
       MOV  @GHBACKROW,R0
       MOV  R0,@GHNEXTROW
       MOV  @GHBACKCOL,R0
       MOV  R0,@GHNEXTCOL
       MOV  @GHBACKDIR,R0
       MOV  R0,@GHNEXTDIR
GHSELECT
       MOV  @GHNEXTROW,R0
       MOV  R0,@GROW(R5)
       MOV  @GHNEXTCOL,R0
       MOV  R0,@GCOL(R5)
       MOV  @GHNEXTDIR,R0
       MOV  R0,@GDIR(R5)
       MOV  @OLDR,R0
       MOV  @OLDC,R1
       BL   @DRAWTILE
       MOV  @GROW(R5),R0
       MOV  @GCOL(R5),R1
       BL   @DRAWTILE
GHSTAY MOV  @GHOSTL,R11
       B    *R11
GHCANDIDATE
       MOV  R11,@CANDLINK
       MOV  @GHCANDDIR,R0
       CI   R0,1
       JEQ  GHCUP
       CI   R0,4
       JEQ  GHCLEFT
       CI   R0,3
       JEQ  GHCDOWN
       JMP  GHCRIGHT
GHCUP
       CI   R6,1
       JEQ  GHCANDDONE
       MOV  R6,R0
       DEC  R0
       MOV  R7,R1
       BL   @TRYMOVE
       JMP  GHCANDDONE
GHCDOWN
       CI   R6,22
       JEQ  GHCANDDONE
       MOV  R6,R0
       INC  R0
       MOV  R7,R1
       BL   @TRYMOVE
       JMP  GHCANDDONE
GHCLEFT
       MOV  R7,R1
       CI   R1,1
       JNE  GHCLEFT1
       LI   R1,17
       JMP  GHCLEFT2
GHCLEFT1
       DEC  R1
GHCLEFT2
       MOV  R6,R0
       BL   @TRYMOVE
       JMP  GHCANDDONE
GHCRIGHT
       MOV  R7,R1
       CI   R1,17
       JNE  GHCRIGHT1
       LI   R1,1
       JMP  GHCRIGHT2
GHCRIGHT1
       INC  R1
GHCRIGHT2
       MOV  R6,R0
       BL   @TRYMOVE
GHCANDDONE
       MOV  @CANDLINK,R11
       B    *R11

TRYMOVE
       MOV  R11,@ROUTELINK
       MOV  R0,@GHCANDROW
       MOV  R1,@GHCANDCOL
       CI   R0,1
       JLT  TRYMOVEDONE
       CI   R0,22
       JGT  TRYMOVEDONE
       CI   R1,1
       JLT  TRYMOVEDONE
       CI   R1,17
       JGT  TRYMOVEDONE
       BL   @GETTILE
       CI   R2,WALL
       JEQ  TRYMOVEDONE
       MOV  @GHCANDDIR,R2
       C    @GHREVDIR,R2
       JNE  TRYNOTBACK
       MOV  @GHREV(R5),R2
       CI   R2,0
       JEQ  TRYBACK
       CLR  @GHREV(R5)
       JMP  GHCALCDIST
TRYNOTBACK
       MOV  @POWER,R2
       CI   R2,0
       JGT  GHFRIGHT
GHCALCDIST
       MOV  @GHCANDROW,R3
       S    @GHTR,R3
       CI   R3,0
       JLT  GHROWNEG
       JMP  GHROWDIST
GHROWNEG
       NEG  R3
GHROWDIST
       SLA  R3,1
       MOV  @SQUARES(R3),R4
       MOV  @GHCANDCOL,R3
       S    @GHTC,R3
       CI   R3,0
       JLT  GHCOLNEG
       JMP  GHCOLDIST
GHCOLNEG
       NEG  R3
GHCOLDIST
       SLA  R3,1
       MOV  @SQUARES(R3),R0
       A    R0,R4
       MOV  R4,@GHCANDDIST
       MOV  @GHOSTFOUND,R2
       CI   R2,0
       JEQ  GHUPDATE
       MOV  @GHCANDDIST,R0
       MOV  @GHBESTDIST,R1
       C    R0,R1
       JGT  GHUPDATE
       JMP  TRYMOVEDONE
GHFRIGHT
       MOV  @GHOSTFOUND,R2
       CI   R2,0
       JGT  TRYMOVEDONE
       JMP  GHUPDATE
GHUPDATE
       MOV  @GHCANDDIST,R0
       MOV  R0,@GHBESTDIST
       MOV  @GHCANDROW,R0
       MOV  R0,@GHNEXTROW
       MOV  @GHCANDCOL,R0
       MOV  R0,@GHNEXTCOL
       MOV  @GHCANDDIR,R0
       MOV  R0,@GHNEXTDIR
       LI   R0,1
       MOV  R0,@GHOSTFOUND
       JMP  TRYMOVEDONE
TRYBACK
       MOV  @GHOSTBACK,R2
       CI   R2,0
       JNE  TRYMOVEDONE
       MOV  @GHCANDROW,R2
       MOV  R2,@GHBACKROW
       MOV  @GHCANDCOL,R2
       MOV  R2,@GHBACKCOL
       MOV  @GHCANDDIR,R2
       MOV  R2,@GHBACKDIR
       LI   R2,1
       MOV  R2,@GHOSTBACK
TRYMOVEDONE
       MOV  @ROUTELINK,R11
       B    *R11

GETGHTARGET
       MOV  R11,@TARGETLINK
       MOV  @SCATTER,R2
       CI   R2,0
       JEQ  GTCHASE
       MOV  @POWER,R2
       CI   R2,0
       JGT  GTCHASE
       MOV  @SCATROWS(R5),R0
       MOV  @SCATCOLS(R5),R1
       JMP  GTCLAMP
GTCHASE
       MOV  @PACR,R0
       MOV  @PACC,R1
       CI   R5,2
       JNE  GTNOTPINKY
       BL   @PINKYTARGET
       JMP  GTCLAMP
GTNOTPINKY
       CI   R5,4
       JNE  GTNOTINKY
       BL   @INKYTARGET
       JMP  GTCLAMP
GTNOTINKY
       CI   R5,6
       JNE  GTCLAMP
       BL   @CLYDETARGET
GTCLAMP
       CI   R0,1
       JLT  GTROWMIN
       CI   R0,22
       JGT  GTROWMAX
       JMP  GTCOLLOW
GTROWMIN
       LI   R0,1
       JMP  GTCOLLOW
GTROWMAX
       LI   R0,22
GTCOLLOW
       CI   R1,1
       JLT  GTCOLMIN
       CI   R1,17
       JGT  GTCOLMAX
       JMP  GTSTORE
GTCOLMIN
       LI   R1,1
       JMP  GTSTORE
GTCOLMAX
       LI   R1,17
GTSTORE
       MOV  R0,@GHTR
       MOV  R1,@GHTC
       MOV  @TARGETLINK,R11
       B    *R11

PINKYTARGET
       MOV  @DIR,R2
       CI   R2,1
       JEQ  PINKYUP
       CI   R2,2
       JEQ  PINKYRIGHT
       CI   R2,3
       JEQ  PINKYDOWN
       CI   R2,4
       JEQ  PINKYLEFT
       B    *R11
PINKYUP
       AI   R0,-4
       B    *R11
PINKYRIGHT
       AI   R1,4
       B    *R11
PINKYDOWN
       AI   R0,4
       B    *R11
PINKYLEFT
       AI   R1,-4
       B    *R11

INKYTARGET
       MOV  @DIR,R2
       CI   R2,1
       JEQ  INKYUP
       CI   R2,2
       JEQ  INKYRIGHT
       CI   R2,3
       JEQ  INKYDOWN
       CI   R2,4
       JEQ  INKYLEFT
       JMP  INKYREFLECT
INKYUP
       AI   R0,-2
       JMP  INKYREFLECT
INKYRIGHT
       AI   R1,2
       JMP  INKYREFLECT
INKYDOWN
       AI   R0,2
       JMP  INKYREFLECT
INKYLEFT
       AI   R1,-2
INKYREFLECT
       MOV  R0,R3
       A    R0,R3
       S    @GROW,R3
       MOV  R3,R0
       MOV  R1,R4
       A    R1,R4
       S    @GCOL,R4
       MOV  R4,R1
       B    *R11

CLYDETARGET
       MOV  @GROW(R5),R3
       MOV  @PACR,R0
       S    R3,R0
       CI   R0,0
       JLT  CLYDENEGR
       JMP  CLYDEROW
CLYDENEGR
       NEG  R0
CLYDEROW
       MOV  @GCOL(R5),R3
       MOV  @PACC,R1
       S    R3,R1
       CI   R1,0
       JLT  CLYDENEGCOL
       JMP  CLYDECOLUMN
CLYDENEGCOL
       NEG  R1
CLYDECOLUMN
       SLA  R0,1
       MOV  R0,R2
       MOV  @SQUARES(R2),R3
       SLA  R1,1
       MOV  @SQUARES(R1),R4
       A    R4,R3
       CI   R3,64
       JGT  CLYDECHASE
       LI   R0,22
       LI   R1,1
       B    *R11
CLYDECHASE
       MOV  @PACR,R0
       MOV  @PACC,R1
       B    *R11

* Resolve contact after both sides have moved.
COLLIDE
       MOV  R11,@COLLIDEL
       CLR  R5
COLLLOOP
       MOV  @GSTATE(R5),R0
       CI   R0,0
       JNE  COLLNEXT
       MOV  @PACR,R0
       C    @GROW(R5),R0
       JNE  COLLCROSS
       MOV  @PACC,R0
       C    @GCOL(R5),R0
       JEQ  COLLTOUCH
COLLCROSS
       MOV  @PACOLDROW,R0
       C    @GROW(R5),R0
       JNE  COLLNEXT
       MOV  @PACOLDCOL,R0
       C    @GCOL(R5),R0
       JNE  COLLNEXT
       MOV  @PACR,R0
       C    @GHOLDROW(R5),R0
       JNE  COLLNEXT
       MOV  @PACC,R0
       C    @GHOLDCOL(R5),R0
       JNE  COLLNEXT
COLLTOUCH
       MOV  @POWER,R0
       CI   R0,0
       JGT  EATGHOST
       DEC  @LIVES
       LI   R0,1
       MOV  R0,@DEATH
       JMP  COLLDONE
EATGHOST
       MOV  @EATCOUNT,R1
       CI   R1,0
       JEQ  EAT200
       CI   R1,1
       JEQ  EAT400
       CI   R1,2
       JEQ  EAT800
       LI   R1,1600
       JMP  EATSCORE
EAT200
       LI   R1,200
       JMP  EATSCORE
EAT400
       LI   R1,400
       JMP  EATSCORE
EAT800
       LI   R1,800
EATSCORE
       MOV  @SCORE,R0
       A    R1,R0
       MOV  R0,@SCORE
       INC  @EATCOUNT
       LI   R0,SFXGHOST
       BLWP @PLAYSFXV
       LI   R0,GHQUEUE
       MOV  R0,@GSTATE(R5)
       CLR  @GHREV(R5)
       MOV  @SPAWNR,R0
       MOV  R0,@GROW(R5)
       MOV  @SPAWNC,R0
       MOV  R0,@GCOL(R5)
       LI   R0,1
       MOV  R0,@GDIR(R5)
       MOV  @PACR,R0
       MOV  @PACC,R1
       BL   @DRAWTILE
       MOV  @SPAWNR,R0
       MOV  @SPAWNC,R1
       BL   @DRAWTILE
       BL   @RELEASEGHOST
       JMP  COLLDONE
COLLNEXT
       AI   R5,2
       CI   R5,8
       JNE  COLLLOOP
COLLDONE
       MOV  @COLLIDEL,R11
       B    *R11

* In the last ticks of the power effect, blue ghosts flash white.
POWERFLASH
       DEC  @FLASHDIV
       JGT  POWERFLASHDONE
       LI   R0,FLASHRATE
       MOV  R0,@FLASHDIV
       INV  @FLASHSTATE
POWERFLASHDONE
       B    *R11

POWEREXPIRE
       MOV  R11,@POWERLINK
       CLR  @FLASHSTATE
       CLR  @FLASHDIV
       CLR  @EATCOUNT
       MOV  @SPAWNR,R0
       MOV  @SPAWNC,R1
       BL   @DRAWTILE
       MOV  @POWERLINK,R11
       B    *R11

RELEASEGHOST
       MOV  R11,@RELEASELINK
       MOV  @POWER,R0
       CI   R0,0
       JGT  RELPOWER
       CLR  R5
RELSPACE
       MOV  @GSTATE(R5),R0
       CI   R0,0
       JNE  RELSPNEXT
       MOV  @GROW(R5),R0
       C    @SPAWNR,R0
       JNE  RELSPGATE
       MOV  @GCOL(R5),R0
       C    @SPAWNC,R0
       JEQ  RELDEMOTE
RELSPGATE
       MOV  @SPAWNR,R0
       DEC  R0
       C    @GROW(R5),R0
       JNE  RELSPNEXT
       MOV  @GCOL(R5),R0
       C    @SPAWNC,R0
       JEQ  RELDONE
RELSPNEXT
       AI   R5,2
       CI   R5,8
       JNE  RELSPACE
       CLR  R5
RELWAITQ
       MOV  @GSTATE(R5),R0
       CI   R0,GHWAIT
       JEQ  RELACTIVATE
       AI   R5,2
       CI   R5,8
       JNE  RELWAITQ
       CLR  R5
RELQUEUE
       MOV  @GSTATE(R5),R0
       CI   R0,GHQUEUE
       JEQ  RELACTIVATE
       AI   R5,2
       CI   R5,8
       JNE  RELQUEUE
       JMP  RELDONE
RELACTIVATE
       CLR  @GSTATE(R5)
       MOV  @SPAWNR,R0
       MOV  R0,@GROW(R5)
       MOV  @SPAWNC,R0
       MOV  R0,@GCOL(R5)
       JMP  RELDRAW
RELPOWER
       CLR  R5
RELPWRSPACE
       MOV  @GSTATE(R5),R0
       CI   R0,0
       JNE  RELPWRNEXT
       MOV  @GROW(R5),R0
       C    @SPAWNR,R0
       JNE  RELPWRNEXT
       MOV  @GCOL(R5),R0
       C    @SPAWNC,R0
       JEQ  RELDEMOTE
RELPWRNEXT
       AI   R5,2
       CI   R5,8
       JNE  RELPWRSPACE
       CLR  R5
RELVISIBLE
       MOV  @GSTATE(R5),R0
       CI   R0,GHWAIT
       JEQ  RELDONE
       AI   R5,2
       CI   R5,8
       JNE  RELVISIBLE
       CLR  R5
RELPOWERQ
       MOV  @GSTATE(R5),R0
       CI   R0,GHQUEUE
       JEQ  RELMAKEWAIT
       AI   R5,2
       CI   R5,8
       JNE  RELPOWERQ
       JMP  RELDONE
RELMAKEWAIT
       LI   R0,GHWAIT
       MOV  R0,@GSTATE(R5)
RELDRAW
       MOV  @SPAWNR,R0
       MOV  @SPAWNC,R1
       BL   @DRAWTILE
       JMP  RELDONE
RELDEMOTE
       CLR  R5
RELDEMOTELOOP
       MOV  @GSTATE(R5),R0
       CI   R0,GHWAIT
       JNE  RELDEMNEXT
       LI   R0,GHQUEUE
       MOV  R0,@GSTATE(R5)
RELDEMNEXT
       AI   R5,2
       CI   R5,8
       JNE  RELDEMOTELOOP
       JMP  RELDRAW
RELDONE
       MOV  @RELEASELINK,R11
       B    *R11

RESPAWN
       MOV  R11,@RESPAWNL
       SETO @DYING
       BL   @DRAWACT
       LI   R0,SFXDEATH
       BLWP @PLAYSFXV
       BL   @SFXWAIT
       BL   @UPDATEHUD
       MOV  @LIVES,R0
       CI   R0,0
       JGT  RSPCONT
       BL   @GAMEOVER
RSPCONT
       CLR  @DYING
       LI   R0,2
       MOV  R0,@FACE
       CLR  @MOUTH
       LI   R0,1
       MOV  R0,@SIRENON
       CLR  @DEATH
       MOV  @STARTR,R0
       MOV  R0,@PACR
       MOV  @STARTC,R0
       MOV  R0,@PACC
       MOV  @SPAWNR,R0
       MOV  R0,@GROW
       MOV  R0,@GROW+2
       MOV  R0,@GROW+4
       MOV  R0,@GROW+6
       MOV  @SPAWNC,R0
       MOV  R0,@GCOL
       MOV  R0,@GCOL+2
       MOV  R0,@GCOL+4
       MOV  R0,@GCOL+6
       LI   R0,1
       MOV  R0,@GDIR
       MOV  R0,@GDIR+2
       MOV  R0,@GDIR+4
       MOV  R0,@GDIR+6
       LI   R0,GHQUEUE
       MOV  R0,@GSTATE
       MOV  R0,@GSTATE+2
       MOV  R0,@GSTATE+4
       MOV  R0,@GSTATE+6
       CLR  @GHREV
       CLR  @GHREV+2
       CLR  @GHREV+4
       CLR  @GHREV+6
       CLR  @EATCOUNT
       BL   @DRAWBOARD
       BL   @RELEASEGHOST
       BL   @DRAWACT
       BL   @UPDATEHUD
       MOV  @RESPAWNL,R11
       B    *R11

UPDATEHUD
       MOV  R11,@HUDLINK
       MOV  @SCORE,R0
       MOV  @HISCORE,R1
       C    R0,R1
       JLE  HUDSCORE
       MOV  R0,@HISCORE
HUDSCORE
       MOV  @SCORE,R0
       LI   R2,33
       BL   @SHOWDIGITS
       MOV  @HISCORE,R0
       LI   R2,48
       BL   @SHOWDIGITS

       MOV  @LIVES,R1
       LI   R0,>02C1
       CI   R1,1
       JLT  LIFE1OFF
       LI   R1,>9800
       JMP  LIFE1WRITE
LIFE1OFF
       LI   R1,>2000
LIFE1WRITE
       BLWP @VSBW
       MOV  @LIVES,R1
       LI   R0,>02C3
       CI   R1,2
       JLT  LIFE2OFF
       LI   R1,>9800
       JMP  LIFE2WRITE
LIFE2OFF
       LI   R1,>2000
LIFE2WRITE
       BLWP @VSBW
       MOV  @LIVES,R1
       LI   R0,>02C5
       CI   R1,3
       JLT  LIFE3OFF
       LI   R1,>9800
       JMP  LIFE3WRITE
LIFE3OFF
       LI   R1,>2000
LIFE3WRITE
       BLWP @VSBW
       MOV  @HUDLINK,R11
       B    *R11

SHOWDIGITS
       MOV  R11,@DIGLINK
       MOV  R2,@DIGADDR
       CLR  R1
SDTENK CI   R0,10000
       JH   SD10SUB
       JEQ  SD10SUB
       JMP  SDTHOU
SD10SUB
       AI   R0,-10000
       INC  R1
       JMP  SDTENK
SDTHOU MOV  R1,@DIG0
       CLR  R1
SDTHLP CI   R0,1000
       JH   SDTHSUB
       JEQ  SDTHSUB
       JMP  SDHUND
SDTHSUB
       AI   R0,-1000
       INC  R1
       JMP  SDTHLP
SDHUND MOV  R1,@DIG1
       CLR  R1
SDHLP  CI   R0,100
       JH   SDHSUB
       JEQ  SDHSUB
       JMP  SDTENS
SDHSUB
       AI   R0,-100
       INC  R1
       JMP  SDHLP
SDTENS MOV  R1,@DIG2
       CLR  R1
SDTLP  CI   R0,10
       JH   SDTSUB
       JEQ  SDTSUB
       JMP  SDONES
SDTSUB
       AI   R0,-10
       INC  R1
       JMP  SDTLP
SDONES MOV  R1,@DIG3
       MOV  R0,@DIG4
       MOV  @DIG0,R1
       SLA  R1,8
       AI   R1,>3000
       MOV  @DIGADDR,R0
       BLWP @VSBW
       INC  @DIGADDR
       MOV  @DIG1,R1
       SLA  R1,8
       AI   R1,>3000
       MOV  @DIGADDR,R0
       BLWP @VSBW
       INC  @DIGADDR
       MOV  @DIG2,R1
       SLA  R1,8
       AI   R1,>3000
       MOV  @DIGADDR,R0
       BLWP @VSBW
       INC  @DIGADDR
       MOV  @DIG3,R1
       SLA  R1,8
       AI   R1,>3000
       MOV  @DIGADDR,R0
       BLWP @VSBW
       INC  @DIGADDR
       MOV  @DIG4,R1
       SLA  R1,8
       AI   R1,>3000
       MOV  @DIGADDR,R0
       BLWP @VSBW
       MOV  @DIGLINK,R11
       B    *R11

GAMEOVER
       BL   @SILENCE
       LI   R0,>018B
       LI   R1,OVERMSG
       LI   R2,9
       BLWP @VMBW
* Wait for N (new game) or Q (quit).
GAMELOOP
       LIMI 2
       NOP
       LIMI 0
       CLR  R9
       MOVB R9,@KMODE
       BLWP @KSCAN
       MOVB @KCODE,R0
       SRL  R0,8
       CI   R0,>004E
       JNE  GAMENOTN
       B    @NEWGAME
GAMENOTN
       CI   R0,>0051
       JNE  GAMELOOP
       B    @QUIT
WIN    MOV  R11,@WINLINK
       LI   R0,SFXCLEAR
       BLWP @PLAYSFXV
       BL   @SFXWAIT
       BL   @RESETLVL
       LI   R0,1
       MOV  R0,@SIRENON
       MOV  @WINLINK,R11
       B    *R11

* Reset the maze, actors and timers for a new level or a new game.
RESETLVL
       MOV  R11,@RSTLINK
       LI   R0,2
       MOV  R0,@FACE
       CLR  @MOUTH
       CLR  @POWER
       CLR  @FLASHSTATE
       CLR  @FLASHDIV
       CLR  @EATCOUNT
       CLR  @REMAIN
       CLR  @DEATH
       CLR  @DYING
       CLR  @FRAME
       CLR  @DIR
       CLR  @GSTATE
       CLR  @GSTATE+2
       CLR  @GSTATE+4
       CLR  @GSTATE+6
       CLR  @MODEPHASE
       LI   R0,70
       MOV  R0,@MODETIMER
       LI   R0,1
       MOV  R0,@SCATTER
       CLR  @GHREV
       CLR  @GHREV+2
       CLR  @GHREV+4
       CLR  @GHREV+6
       BL   @CONVERT
       BL   @DRAWBOARD
       BL   @RELEASEGHOST
       BL   @DRAWACT
       MOV  @RSTLINK,R11
       B    *R11

* Keyboard directions use W/A/S/D or joystick 2, with Q to stop the program.

COLORS BYTE >F1,>F1,>F1,>F1,>F1,>F1,>F1,>F1
       BYTE >F1,>F1,>F1,>F1,>F1,>F1,>F1,>F1
       BYTE >51,>F1,>F1,>B1,>91,>D1,>71,>A1
* Sprite colours for red, pink, cyan and orange ghosts.
SPRCOLS
       BYTE >09,>0D,>07,>0A
SPRPATS
       BYTE >3C,>7E,>FF,>FF,>FF,>FF,>7E,>3C
       BYTE >00,>62,>E3,>F7,>DF,>FF,>7E,>3C
       BYTE >3C,>7E,>EE,>F8,>F0,>F8,>7E,>3C
       BYTE >3C,>7E,>FF,>DF,>F7,>E3,>62,>00
       BYTE >3C,>7E,>77,>1F,>0F,>1F,>7E,>3C
       BYTE >3C,>7E,>DB,>FF,>FF,>FF,>FF,>FF
       BYTE >3C,>7E,>FF,>DB,>FF,>A5,>DB,>FF
READYTXT
       TEXT 'READY'
BLANKTXT
       TEXT '     '
       EVEN
SPRBUF BSS  22
WALLPAT
       BYTE >FF,>FF,>FF,>FF,>FF,>FF,>FF,>FF
DOTPAT BYTE >00,>00,>00,>18,>18,>00,>00,>00
POWERPAT
       BYTE >00,>3C,>7E,>7E,>7E,>7E,>3C,>00
PACPAT BYTE >3C,>7E,>EE,>F8,>F0,>F8,>7E,>3C
GHOSTPAT
       BYTE >3C,>7E,>DB,>FF,>FF,>FF,>FF,>FF
GATEPAT
       BYTE >00,>00,>00,>FF,>FF,>00,>00,>00
UPTXT  TEXT '1UP'
HISCORETXT
       TEXT 'HIGH SCORE'
OVERMSG
       TEXT 'GAME OVER'
GHROTATE
       DATA 1,4,3,2,4,3,2,1
       DATA 3,2,1,4,2,1,4,3
SCATROWS
       DATA 1,1,22,22
SCATCOLS
       DATA 17,1,17,1
SQUARES
       DATA 0,1,4,9,16,25,36,49,64,81,100,121
       DATA 144,169,196,225,256,289,324,361,400,441

* Pellet chomp, falling half.
SFXCHOMPA
       DATA 1
       DATA 215,2,256,2,304,2,362,2,430,2
       DATA >FFFF
* Pellet chomp, rising half.
SFXCHOMPB
       DATA 1
       DATA 430,2,362,2,304,2,256,2,215,2
       DATA >FFFF
* Power pellet: rising arpeggio.
SFXPOWER
       DATA 2
       DATA 285,6,214,6,170,6,143,6,107,10
       DATA >FFFF
* Ghost eaten: fast rising sweep.
SFXGHOST
       DATA 3
       DATA 508,1,443,1,385,1,335,1,292,1,254,1
       DATA 221,1,193,1,168,1,146,1,127,1,111,1
       DATA 96,1,84,1,73,1,64,1,64,8
       DATA >FFFF
* Death: eight falling wobbles, then two low notes.
SFXDEATH
       DATA 4
       DATA 124,2,133,2,143,2,154,2,165,2,178,2
       DATA 141,2,152,2,163,2,175,2,188,2,202,2
       DATA 160,2,172,2,185,2,199,2,213,2,229,2
       DATA 182,2,196,2,210,2,226,2,243,2,261,2
       DATA 207,2,223,2,239,2,257,2,276,2,296,2
       DATA 236,2,253,2,272,2,292,2,313,2,336,2
       DATA 268,2,287,2,309,2,331,2,356,2,382,2
       DATA 304,2,327,2,351,2,377,2,405,2,434,2
       DATA 0,10,621,10,0,6,746,16
       DATA >FFFF
* Game start jingle.
SFXSTART
       DATA 4
       DATA 214,18,170,18,143,18,107,36,0,4,143,18
       DATA 127,18,113,18,107,54
       DATA >FFFF
* Maze cleared fanfare.
SFXCLEAR
       DATA 4
       DATA 170,14,143,14,107,14,85,14,107,60
       DATA >FFFF

SNDWS  BSS  32
SNDSTEPV DATA SNDWS,SNDSTEP
PLAYSFXV DATA SNDWS,PLAYSFX
SFXPTR DATA 0
SFXLEFT DATA 0
SFXPRI DATA 0
SIRENON DATA 0
SIRPHASE DATA 0
CHOMPSEL DATA 0

DIR    DATA 0
FACE   DATA 2
MOUTH  DATA 0
DYING  DATA 0
ENDLINK DATA 0
RSTLINK DATA 0
FRAME  DATA 0
SCORE  DATA 0
HISCORE DATA 0
LIVES  DATA 3
POWER  DATA 0
FLASHSTATE DATA 0
FLASHDIV DATA 0
EATCOUNT DATA 0
POWEROLD DATA 0
REMAIN DATA 0
DEATH  DATA 0
PACR   DATA 16
PACC   DATA 9
PACOLDROW DATA 0
PACOLDCOL DATA 0
STARTR DATA 16
STARTC DATA 9
SPAWNR DATA 11
SPAWNC DATA 9
GROW   DATA 11,11,11,11
GCOL   DATA 9,9,9,9
GHOLDROW DATA 0,0,0,0
GHOLDCOL DATA 0,0,0,0
GDIR   DATA 1,1,1,1
SCATTER DATA 1
MODEPHASE DATA 0
MODETIMER DATA 70
MODELINK DATA 0
GHSTART DATA 0
FRSEED DATA >ACE1
FRPOLY DATA >002D
GHREV  DATA 0,0,0,0
GSTATE DATA 0,0,0,0
OLDR   DATA 0
OLDC   DATA 0
CELLR  DATA 0
CELLC  DATA 0
DIG0   DATA 0
DIG1   DATA 0
DIG2   DATA 0
DIG3   DATA 0
DIG4   DATA 0
DIGLINK DATA 0
DIGADDR DATA 0
CONVLINK DATA 0
BOARDLINK DATA 0
TILELINK DATA 0
PACL   DATA 0
GHOSTSL DATA 0
GHOSTL DATA 0
COLLIDEL DATA 0
HUDLINK DATA 0
RESPAWNL DATA 0
POWERLINK DATA 0
RELEASELINK DATA 0
GHOSTFOUND DATA 0
GHOSTBACK DATA 0
GHREVDIR DATA 0
GHCANDDIR DATA 0
GHCANDROW DATA 0
GHCANDCOL DATA 0
GHCANDDIST DATA 0
GHBESTDIST DATA 0
GHNEXTROW DATA 0
GHNEXTCOL DATA 0
GHNEXTDIR DATA 0
GHBACKROW DATA 0
GHBACKCOL DATA 0
GHBACKDIR DATA 0
GHTR   DATA 0
GHTC   DATA 0
ROUTELINK DATA 0
CANDLINK DATA 0
TARGETLINK DATA 0
WINLINK DATA 0

MAPSRC TEXT '#################'
       TEXT '#.......#.......#'
       TEXT '#o##.##.#.##.##o#'
       TEXT '#.##.##.#.##.##.#'
       TEXT '#...............#'
       TEXT '#.##.#.###.#.##.#'
       TEXT '#....#..#..#....#'
       TEXT '####.## # ##.####'
       TEXT '   #.#     #.#   '
       TEXT '####.# #-# #.####'
       TEXT '    .  #G#  .    '
       TEXT '####.# ### #.####'
       TEXT '   #.#     #.#   '
       TEXT '####.# ### #.####'
       TEXT '#.......#.......#'
       TEXT '#.##.##.#.##.##.#'
       TEXT '#o.#....T....#.o#'
       TEXT '##.#.#.###.#.#.##'
       TEXT '#....#..#..#....#'
       TEXT '#.#####.#.#####.#'
       TEXT '#...............#'
       TEXT '#################'
GATECOLOR
       BYTE >F1

       EVEN
MAP    BSS 374

       COPY "kscan_ea.asm"
       COPY "vsbw_ea.asm"
       COPY "vmbw_ea.asm"
       COPY "vwtr_ea.asm"
       END
