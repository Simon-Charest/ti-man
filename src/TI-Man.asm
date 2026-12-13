;*******************************************************
;* TI-Man: Pac-Man Clone for TI-99/4A (x86-64 Windows) *
;*******************************************************
;
; A native Windows port of the TI-99/4A game in x86-64 assembly (NASM, Win64
; calling convention). It plays like the C# and Python versions: the same
; 22-by-17 maze, ghost rules, 8x8 patterns, TMS9918A colours and TMS9919-style
; sound effects, with the player and ghosts gliding between tiles.
;
; The board is drawn at the TI's own resolution into a 152x200 pixel buffer
; that GDI scales up; text uses a GDI font. Sound is a two-voice square-wave
; synthesizer fed to waveOut from the main loop, and the joystick is read
; through winmm. Build with scripts\run-asm.ps1 (NASM and MinGW gcc).

bits 64
default rel

extern GetModuleHandleA, GetModuleFileNameA, CreateDirectoryA
extern CreateFileA, ReadFile, WriteFile, CloseHandle, Sleep, GetTickCount
extern lstrcpyA, lstrcatA, lstrlenA
extern RegisterClassExA, CreateWindowExA, DefWindowProcA, PeekMessageA
extern TranslateMessage, DispatchMessageA, PostQuitMessage, DestroyWindow
extern LoadCursorA, AdjustWindowRect, GetSystemMetrics, GetDC, ReleaseDC
extern BeginPaint, EndPaint, SetProcessDPIAware, FillRect
extern GetDeviceCaps, CreateCompatibleDC, CreateCompatibleBitmap, SelectObject
extern StretchDIBits, BitBlt, SetStretchBltMode, CreateFontA, SetTextColor
extern SetBkMode, SetTextAlign, TextOutA, GetTextExtentPoint32A, GetStockObject
extern timeGetTime, timeBeginPeriod, timeEndPeriod
extern waveOutOpen, waveOutPrepareHeader, waveOutUnprepareHeader
extern waveOutWrite, waveOutReset, waveOutClose, joyGetPosEx

global main

; Screen in TI pixels: a one-tile border, two HUD rows and a lives row.
ROWS        equ 22
COLS        equ 17
W           equ (COLS + 2) * 8
H           equ (ROWS + 3) * 8
BX0         equ 8
BY0         equ 16

STEP        equ 140             ; milliseconds per move
FRIGHT      equ 40              ; steps ghosts stay blue
FLASH       equ 10              ; final steps they flash white

PH_READY    equ 0
PH_PLAY     equ 1
PH_DYING    equ 2
PH_CLEARED  equ 3
PH_OVER     equ 4

ST_PEN      equ 0
ST_EXIT     equ 1
ST_ACTIVE   equ 2

; Actor record (64 bytes): actors[0] is the player, actors[1..4] the ghosts.
A_R         equ 0               ; tile row
A_C         equ 4               ; tile column
A_DIR       equ 8               ; 1 up, 2 right, 3 down, 4 left
A_FX        equ 12              ; glide start, in TI pixels
A_FY        equ 16
A_MS        equ 20              ; glide start time
A_MMS       equ 24              ; glide length in ms
A_STATE     equ 28
A_FRIGHT    equ 32
A_REL       equ 36              ; step at which a penned ghost may leave
A_PR        equ 40              ; tile before the last ghost move
A_PC        equ 44
A_COL       equ 48              ; RGB colour
A_CR        equ 52              ; scatter corner
A_CC        equ 56
ASIZE       equ 64

; Sound: 22050 Hz mono, 8 ms ticks, four 1024-sample buffers.
RATE        equ 22050
TICKSAMPLES equ 176
BUFSAMPLES  equ 1024
BUFBYTES    equ BUFSAMPLES * 2
FXAMP       equ 5243
SIRAMP      equ 1638

WSTYLE      equ 0x00CA0000      ; WS_OVERLAPPED | WS_CAPTION | WS_SYSMENU | WS_MINIMIZEBOX
WS_VISIBLE  equ 0x10000000

; Every routine that calls another one saves all callee-saved registers and
; reserves 120 bytes: shadow space plus room for up to 14 call arguments.
%macro FRAME 0
    push rbp
    mov rbp, rsp
    push rbx
    push rsi
    push rdi
    push r12
    push r13
    push r14
    push r15
    sub rsp, 120
%endmacro

%macro ENDFRAME 0
    lea rsp, [rbp-56]
    pop r15
    pop r14
    pop r13
    pop r12
    pop rdi
    pop rsi
    pop rbx
    pop rbp
    ret
%endmacro

;------------------------------------------------------------------------------
section .data
;------------------------------------------------------------------------------

maze:
    db "#################"
    db "#.......#.......#"
    db "#o##.##.#.##.##o#"
    db "#.##.##.#.##.##.#"
    db "#...............#"
    db "#.##.#.###.#.##.#"
    db "#....#..#..#....#"
    db "####.## # ##.####"
    db "   #.#     #.#   "
    db "####.# #-# #.####"
    db "    .  #G#  .    "
    db "####.# ### #.####"
    db "   #.#     #.#   "
    db "####.# ### #.####"
    db "#.......#.......#"
    db "#.##.##.#.##.##.#"
    db "#o.#....T....#.o#"
    db "##.#.#.###.#.#.##"
    db "#....#..#..#....#"
    db "#.#####.#.#####.#"
    db "#...............#"
    db "#################"

className   db "TIManAsm", 0
title       db "TI-Man", 0
fontName    db "Consolas", 0
dirSuffix   db "..\data", 0
fileSuffix  db "\high_score.txt", 0
txt1up      db "1UP", 0
txtHigh     db "HIGH SCORE", 0
txtReady    db "READY", 0
txtOver     db "GAME OVER", 0
txtKeys     db "N: NEW GAME  Q: QUIT", 0

; 8x8 patterns, one byte per row, leftmost pixel in bit 7.
pWall       times 8 db 0xFF
pDot        db 0x00, 0x00, 0x00, 0x18, 0x18, 0x00, 0x00, 0x00
pPower      db 0x00, 0x3C, 0x7E, 0x7E, 0x7E, 0x7E, 0x3C, 0x00
pGate       db 0x00, 0x00, 0x00, 0xFF, 0xFF, 0x00, 0x00, 0x00
; Player: 0 closed mouth, 1-4 open mouth facing up/right/down/left.
pPlayer     db 0x3C, 0x7E, 0xFF, 0xFF, 0xFF, 0xFF, 0x7E, 0x3C
            db 0x00, 0x62, 0xE3, 0xF7, 0xDF, 0xFF, 0x7E, 0x3C
            db 0x3C, 0x7E, 0xEE, 0xF8, 0xF0, 0xF8, 0x7E, 0x3C
            db 0x3C, 0x7E, 0xFF, 0xDF, 0xF7, 0xE3, 0x62, 0x00
            db 0x3C, 0x7E, 0x77, 0x1F, 0x0F, 0x1F, 0x7E, 0x3C
pGhost      db 0x3C, 0x7E, 0xDB, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF
pScared     db 0x3C, 0x7E, 0xFF, 0xDB, 0xFF, 0xA5, 0xDB, 0xFF

align 4
; Direction steps (index 0 unused), ghost tie-break order up/left/down/right,
; scatter/chase phase lengths (even phases scatter, then chase forever).
DR          dd 0, -1, 0, 1, 0
DC          dd 0, 0, 1, 0, -1
TIE         dd 1, 4, 3, 2
PHASES      dd 20, 60, 20, 60, 15, 60, 15
; Red, pink, cyan and orange ghosts (TMS9918A colours) and their corners.
GCOL        dd 0xFF7978, 0xC95BBA, 0x42EBF5, 0xD4C154
GCORNER     dd 0, 16, 0, 0, 21, 16, 21, 0

; Sound effects: priority, then (divider, ticks) pairs ending with 0xFFFF.
; Frequency = 111861 / divider; divider 0 is a rest. Same tables as TI-Man.a99.
sChomp1     dd 1, 215, 2, 256, 2, 304, 2, 362, 2, 430, 2, 0xFFFF
sChomp2     dd 1, 430, 2, 362, 2, 304, 2, 256, 2, 215, 2, 0xFFFF
sPower      dd 2, 285, 6, 214, 6, 170, 6, 143, 6, 107, 10, 0xFFFF
sGhost      dd 3, 508, 1, 443, 1, 385, 1, 335, 1, 292, 1, 254, 1
            dd 221, 1, 193, 1, 168, 1, 146, 1, 127, 1, 111, 1
            dd 96, 1, 84, 1, 73, 1, 64, 1, 64, 8, 0xFFFF
sDeath      dd 4
            dd 124, 2, 133, 2, 143, 2, 154, 2, 165, 2, 178, 2
            dd 141, 2, 152, 2, 163, 2, 175, 2, 188, 2, 202, 2
            dd 160, 2, 172, 2, 185, 2, 199, 2, 213, 2, 229, 2
            dd 182, 2, 196, 2, 210, 2, 226, 2, 243, 2, 261, 2
            dd 207, 2, 223, 2, 239, 2, 257, 2, 276, 2, 296, 2
            dd 236, 2, 253, 2, 272, 2, 292, 2, 313, 2, 336, 2
            dd 268, 2, 287, 2, 309, 2, 331, 2, 356, 2, 382, 2
            dd 304, 2, 327, 2, 351, 2, 377, 2, 405, 2, 434, 2
            dd 0, 10, 621, 10, 0, 6, 746, 16, 0xFFFF
sStart      dd 4, 214, 18, 170, 18, 143, 18, 107, 36, 0, 4
            dd 143, 18, 127, 18, 113, 18, 107, 54, 0xFFFF
sClear      dd 4, 170, 14, 143, 14, 107, 14, 85, 14, 107, 60, 0xFFFF
sOver       dd 4, 427, 38, 570, 38, 854, 88, 0xFFFF

; WAVEFORMATEX: PCM, mono, 22050 Hz, 16-bit.
wfx         dw 1, 1
            dd RATE, RATE * 2
            dw 2, 16, 0

; BITMAPINFO for the top-down 32-bit frame buffer.
align 4
bmi         dd 40, W, -H
            dw 1, 32
            dd 0, 0, 0, 0, 0, 0
            dd 0

joyDev      dd -1

;------------------------------------------------------------------------------
section .bss
;------------------------------------------------------------------------------

alignb 16
fb          resd W * H
map         resb ROWS * COLS
alignb 8
actors      resb ASIZE * 5
hInst       resq 1
hwnd        resq 1
memDC       resq 1
memBmp      resq 1
fontHud     resq 1
fontBig     resq 1
blackBrush  resq 1
waveHandle  resq 1
fxPtr       resq 1
msg         resb 48
ps          resb 80
wcx         resb 80
rect        resd 4
textSize    resd 2
joyInfo     resb 56
waveHdr     resb 48 * 4
waveData    resb BUFBYTES * 4
hsDir       resb 272
hsPath      resb 288
numBuf      resb 32
numRead     resd 1

scale       resd 1
tile        resd 1
clientW     resd 1
clientH     resd 1
quitFlag    resd 1
drawNow     resd 1
startR      resd 1
startC      resd 1
spawnR      resd 1
spawnC      resd 1
score       resd 1
high        resd 1
hsDirty     resd 1
hsOk        resd 1
lives       resd 1
remaining   resd 1
wantDir     resd 1
face        resd 1
stepCount   resd 1
stepNow     resd 1
fright      resd 1
eatCount    resd 1
modeIndex   resd 1
modeLeft    resd 1
chomp       resd 1
joyFireWas  resd 1
joyNextScan resd 1
phase       resd 1
phaseUntil  resd 1
nextStep    resd 1
seed        resd 1
backDir     resd 1
bestDir     resd 1
bestDist    resd 1
curDir      resd 1
candR       resd 1
candC       resd 1

fxLeft      resd 1
fxPri       resd 1
fxInc       resd 1
siren       resd 1
sirenPhase  resd 1
sirenInc    resd 1
ph1         resd 1
ph2         resd 1
sampleInTick resd 1
waveOk      resd 1

;------------------------------------------------------------------------------
section .text
;------------------------------------------------------------------------------

; Program entry (called by the C runtime).
main:
    FRAME
    ; Draw at the display's real resolution: 3 screen pixels per TI pixel at
    ; 100% scaling, more on high-DPI displays.
    call SetProcessDPIAware
    xor ecx, ecx
    call GetDC
    mov rbx, rax
    mov rcx, rax
    mov edx, 90                 ; LOGPIXELSY
    call GetDeviceCaps
    mov esi, eax
    xor ecx, ecx
    mov rdx, rbx
    call ReleaseDC
    lea eax, [rsi+rsi*2]
    add eax, 48
    xor edx, edx
    mov ecx, 96
    div ecx
    cmp eax, 1
    jge .scaled
    mov eax, 1
.scaled:
    mov [scale], eax
    shl eax, 3
    mov [tile], eax
    mov eax, [scale]
    imul eax, eax, W
    mov [clientW], eax
    mov eax, [scale]
    imul eax, eax, H
    mov [clientH], eax

    mov ecx, 1
    call timeBeginPeriod
    call GetTickCount
    or eax, 1
    mov [seed], eax
    call InitHighScore
    call SndOpen
    call NewGame

    ; Register the window class and open a centred, fixed-size window.
    xor ecx, ecx
    call GetModuleHandleA
    mov [hInst], rax
    xor ecx, ecx
    mov edx, 32512              ; IDC_ARROW
    call LoadCursorA
    lea rbx, [wcx]
    mov dword [rbx], 80
    mov dword [rbx+4], 3        ; CS_HREDRAW | CS_VREDRAW
    lea rcx, [WndProc]
    mov [rbx+8], rcx
    mov rcx, [hInst]
    mov [rbx+24], rcx
    mov [rbx+40], rax
    mov ecx, 4                  ; BLACK_BRUSH
    call GetStockObject
    mov [blackBrush], rax
    mov [rbx+48], rax
    lea rcx, [className]
    mov [rbx+64], rcx
    mov rcx, rbx
    call RegisterClassExA
    test eax, eax
    jz .fail

    lea rcx, [rect]
    mov dword [rcx], 0
    mov dword [rcx+4], 0
    mov eax, [clientW]
    mov [rcx+8], eax
    mov eax, [clientH]
    mov [rcx+12], eax
    mov edx, WSTYLE
    xor r8d, r8d
    call AdjustWindowRect
    mov r12d, [rect+8]
    sub r12d, [rect]
    mov r13d, [rect+12]
    sub r13d, [rect+4]
    xor ecx, ecx                ; SM_CXSCREEN
    call GetSystemMetrics
    sub eax, r12d
    sar eax, 1
    mov r14d, eax
    mov ecx, 1                  ; SM_CYSCREEN
    call GetSystemMetrics
    sub eax, r13d
    sar eax, 1
    test eax, eax
    jns .ypos
    xor eax, eax
.ypos:
    mov r15d, eax

    xor ecx, ecx
    lea rdx, [className]
    lea r8, [title]
    mov r9d, WSTYLE | WS_VISIBLE
    mov dword [rsp+32], r14d
    mov dword [rsp+40], r15d
    mov dword [rsp+48], r12d
    mov dword [rsp+56], r13d
    mov qword [rsp+64], 0
    mov qword [rsp+72], 0
    mov rax, [hInst]
    mov [rsp+80], rax
    mov qword [rsp+88], 0
    call CreateWindowExA
    test rax, rax
    jz .fail
    mov [hwnd], rax

    ; Main loop: handle messages, advance the game, feed the sound, draw.
.loop:
    lea rcx, [msg]
    xor edx, edx
    xor r8d, r8d
    xor r9d, r9d
    mov dword [rsp+32], 1       ; PM_REMOVE
    call PeekMessageA
    test eax, eax
    jz .frame
    cmp dword [msg+8], 0x12     ; WM_QUIT
    je .quit
    lea rcx, [msg]
    call TranslateMessage
    lea rcx, [msg]
    call DispatchMessageA
    jmp .loop
.frame:
    cmp dword [quitFlag], 0
    jne .quit
    call GameFrame
    call SndPump
    mov rcx, [hwnd]
    call GetDC
    mov rbx, rax
    mov rcx, rax
    call Render
    mov rcx, [hwnd]
    mov rdx, rbx
    call ReleaseDC
    mov ecx, 4
    call Sleep
    jmp .loop

.quit:
    call SaveHighScore
    call SndClose
    mov ecx, 1
    call timeEndPeriod
    xor eax, eax
    ENDFRAME
.fail:
    mov eax, 1
    ENDFRAME

; Window procedure: keys, painting and closing.
WndProc:
    FRAME
    mov r12, rcx
    mov r13d, edx
    mov r14, r8
    mov r15, r9
    cmp r13d, 0x0002            ; WM_DESTROY
    je .destroy
    cmp r13d, 0x0014            ; WM_ERASEBKGND
    je .erase
    cmp r13d, 0x000F            ; WM_PAINT
    je .paint
    cmp r13d, 0x0100            ; WM_KEYDOWN
    je .key
.default:
    mov rcx, r12
    mov edx, r13d
    mov r8, r14
    mov r9, r15
    call DefWindowProcA
    ENDFRAME
.destroy:
    mov dword [quitFlag], 1
    xor ecx, ecx
    call PostQuitMessage
    xor eax, eax
    ENDFRAME
.erase:
    mov eax, 1
    ENDFRAME
.paint:
    mov rcx, r12
    lea rdx, [ps]
    call BeginPaint
    mov rcx, rax
    call Render
    mov rcx, r12
    lea rdx, [ps]
    call EndPaint
    xor eax, eax
    ENDFRAME
.key:
    mov eax, r14d
    mov ecx, 1
    cmp eax, 'W'
    je .dir
    cmp eax, 0x26               ; VK_UP
    je .dir
    mov ecx, 2
    cmp eax, 'D'
    je .dir
    cmp eax, 0x27               ; VK_RIGHT
    je .dir
    mov ecx, 3
    cmp eax, 'S'
    je .dir
    cmp eax, 0x28               ; VK_DOWN
    je .dir
    mov ecx, 4
    cmp eax, 'A'
    je .dir
    cmp eax, 0x25               ; VK_LEFT
    je .dir
    cmp eax, 'N'
    je .new
    cmp eax, 'Q'
    je .close
    cmp eax, 0x1B               ; VK_ESCAPE
    je .close
    jmp .default
.dir:
    mov [wantDir], ecx
    xor eax, eax
    ENDFRAME
.new:
    call NewGame
    xor eax, eax
    ENDFRAME
.close:
    mov rcx, r12
    call DestroyWindow
    xor eax, eax
    ENDFRAME

;------------------------------------------------------------------------------
; Game state
;------------------------------------------------------------------------------

NewGame:
    FRAME
    mov dword [score], 0
    mov dword [lives], 3
    call LoadMaze
    call ResetActors
    lea rcx, [sStart]
    call StartReady
    ENDFRAME

; Copy the maze into map (0 empty, 1 wall, 2 dot, 3 power pellet, 4 gate)
; and find the player start (T) and ghost spawn (G).
LoadMaze:
    mov dword [remaining], 0
    lea r8, [maze]
    lea r9, [map]
    xor ecx, ecx
.cell:
    movzx eax, byte [r8+rcx]
    xor edx, edx
    cmp al, '#'
    jne .notWall
    mov edx, 1
    jmp .store
.notWall:
    cmp al, '.'
    jne .notDot
    mov edx, 2
    inc dword [remaining]
    jmp .store
.notDot:
    cmp al, 'o'
    jne .notPower
    mov edx, 3
    inc dword [remaining]
    jmp .store
.notPower:
    cmp al, '-'
    jne .notGate
    mov edx, 4
    jmp .store
.notGate:
    cmp al, 'T'
    jne .notStart
    mov eax, ecx
    xor edx, edx
    mov r10d, COLS
    div r10d
    mov [startR], eax
    mov [startC], edx
    xor edx, edx
    jmp .store
.notStart:
    cmp al, 'G'
    jne .store
    mov eax, ecx
    xor edx, edx
    mov r10d, COLS
    div r10d
    mov [spawnR], eax
    mov [spawnC], edx
    xor edx, edx
.store:
    mov [r9+rcx], dl
    inc ecx
    cmp ecx, ROWS * COLS
    jl .cell
    ret

ResetActors:
    FRAME
    lea rbx, [actors]
    mov rcx, rbx
    mov edx, [startR]
    mov r8d, [startC]
    call ActorPlace
    mov dword [rbx+A_DIR], 0
    mov dword [wantDir], 0
    mov dword [face], 2
    mov dword [stepCount], 0
    mov dword [fright], 0
    mov dword [eatCount], 0
    mov dword [modeIndex], 0
    mov eax, [PHASES]
    mov [modeLeft], eax
    lea rbx, [actors+ASIZE]
    lea r12, [GCOL]
    lea r13, [GCORNER]
    xor esi, esi
.ghost:
    mov rcx, rbx
    mov edx, [spawnR]
    mov r8d, [spawnC]
    call ActorPlace
    mov eax, [spawnR]
    mov [rbx+A_PR], eax
    mov eax, [spawnC]
    mov [rbx+A_PC], eax
    mov dword [rbx+A_DIR], 1
    mov dword [rbx+A_STATE], ST_PEN
    mov dword [rbx+A_FRIGHT], 0
    lea eax, [rsi*8]            ; ghosts leave the pen eight steps apart
    mov [rbx+A_REL], eax
    mov eax, [r12+rsi*4]
    mov [rbx+A_COL], eax
    mov eax, [r13+rsi*8]
    mov [rbx+A_CR], eax
    mov eax, [r13+rsi*8+4]
    mov [rbx+A_CC], eax
    add rbx, ASIZE
    inc esi
    cmp esi, 4
    jl .ghost
    ENDFRAME

; rcx = jingle to play, or 0 for a short silent pause.
StartReady:
    FRAME
    mov rbx, rcx
    mov dword [phase], PH_READY
    call SndSilence
    mov r12d, 1200
    test rbx, rbx
    jz .wait
    mov rcx, rbx
    call SndPlay
    mov rcx, rbx
    call EffectMs
    lea r12d, [rax+150]
.wait:
    call timeGetTime
    add eax, r12d
    mov [phaseUntil], eax
    ENDFRAME

; Called every frame: joystick, phase timers and game steps.
GameFrame:
    FRAME
    call timeGetTime
    mov r12d, eax
    call JoyRead
    test eax, eax
    jz .noJoy
    mov [wantDir], eax
.noJoy:
    mov r13d, edx
    test r13d, r13d
    jz .noFire
    cmp dword [joyFireWas], 0
    jne .noFire
    cmp dword [phase], PH_OVER
    jne .noFire
    call NewGame
.noFire:
    mov [joyFireWas], r13d

    mov eax, [phase]
    cmp eax, PH_READY
    je .ready
    cmp eax, PH_PLAY
    je .play
    cmp eax, PH_DYING
    je .dying
    cmp eax, PH_CLEARED
    je .cleared
    jmp .done

.ready:
    mov eax, r12d
    sub eax, [phaseUntil]
    js .done
    mov dword [phase], PH_PLAY
    mov [nextStep], r12d
    mov dword [siren], 1
    jmp .done

.play:
    ; Catch up at most three steps if the window was busy.
    xor esi, esi
.stepLoop:
    cmp esi, 3
    jge .stepsDone
    cmp dword [phase], PH_PLAY
    jne .stepsDone
    mov eax, r12d
    sub eax, [nextStep]
    js .stepsDone
    mov ecx, [nextStep]
    add dword [nextStep], STEP
    call Step
    inc esi
    jmp .stepLoop
.stepsDone:
    mov eax, r12d
    sub eax, [nextStep]
    js .done
    lea eax, [r12+STEP]
    mov [nextStep], eax
    jmp .done

.dying:
    mov eax, r12d
    sub eax, [phaseUntil]
    js .done
    dec dword [lives]
    cmp dword [lives], 0
    jg .respawn
    mov dword [phase], PH_OVER
    call SndSilence
    lea rcx, [sOver]
    call SndPlay
    call SaveHighScore
    jmp .done
.respawn:
    call ResetActors
    xor ecx, ecx
    call StartReady
    jmp .done

.cleared:
    mov eax, r12d
    sub eax, [phaseUntil]
    js .done
    call LoadMaze
    call ResetActors
    xor ecx, ecx
    call StartReady
.done:
    ENDFRAME

; One game step; ecx = the time the step is due (start of the glides).
Step:
    FRAME
    mov [stepNow], ecx
    inc dword [stepCount]
    call UpdateMode
    cmp dword [fright], 0
    jle .notFright
    dec dword [fright]
    jnz .notFright
    lea rbx, [actors+ASIZE]
    mov esi, 4
.calm:
    mov dword [rbx+A_FRIGHT], 0
    add rbx, ASIZE
    dec esi
    jnz .calm
    mov dword [siren], 1
.notFright:
    lea rax, [actors]
    mov r12d, [rax+A_R]
    mov r13d, [rax+A_C]
    call MovePlayer
    mov ecx, -1
    mov edx, -1
    call Collide
    test eax, eax
    jnz .done
    call MoveGhosts
    mov ecx, r12d
    mov edx, r13d
    call Collide
    test eax, eax
    jnz .done
    call ReleaseGhosts
    cmp dword [remaining], 0
    jne .done
    mov dword [phase], PH_CLEARED
    call SndSilence
    lea rcx, [sClear]
    call SndPlay
    lea rcx, [sClear]
    call EffectMs
    lea r14d, [rax+600]
    call timeGetTime
    add eax, r14d
    mov [phaseUntil], eax
.done:
    ENDFRAME

; Advance the scatter/chase timer; ghosts reverse when the phase changes.
UpdateMode:
    FRAME
    cmp dword [modeIndex], 7
    jge .done
    dec dword [modeLeft]
    jg .done
    inc dword [modeIndex]
    mov eax, [modeIndex]
    cmp eax, 7
    jge .reverse
    lea rcx, [PHASES]
    mov eax, [rcx+rax*4]
    mov [modeLeft], eax
.reverse:
    lea rbx, [actors+ASIZE]
    mov esi, 4
.ghost:
    cmp dword [rbx+A_STATE], ST_ACTIVE
    jne .next
    cmp dword [rbx+A_FRIGHT], 0
    jne .next
    mov ecx, [rbx+A_DIR]
    call Reverse
    mov [rbx+A_DIR], eax
.next:
    add rbx, ASIZE
    dec esi
    jnz .ghost
.done:
    ENDFRAME

MovePlayer:
    FRAME
    lea rbx, [actors]
    lea r14, [DR]
    lea r15, [DC]
    ; Take the requested direction as soon as that way is open.
    mov esi, [wantDir]
    test esi, esi
    jz .keepDir
    mov ecx, [rbx+A_R]
    add ecx, [r14+rsi*4]
    mov edx, [rbx+A_C]
    add edx, [r15+rsi*4]
    call Cell
    cmp eax, 1
    je .keepDir
    cmp eax, 4
    je .keepDir
    mov [rbx+A_DIR], esi
.keepDir:
    mov esi, [rbx+A_DIR]
    test esi, esi
    jz .done
    mov r12d, [rbx+A_R]
    add r12d, [r14+rsi*4]
    mov ecx, [rbx+A_C]
    add ecx, [r15+rsi*4]
    call WrapCol
    mov r13d, eax
    mov ecx, r12d
    mov edx, r13d
    call Cell
    cmp eax, 1
    je .done
    cmp eax, 4
    je .done
    mov edi, eax
    mov rcx, rbx
    mov edx, r12d
    mov r8d, r13d
    mov r9d, STEP
    call ActorMoveTo
    mov [face], esi
    cmp edi, 2
    je .dot
    cmp edi, 3
    je .power
    jmp .done

.dot:
    imul eax, r12d, COLS
    add eax, r13d
    lea rcx, [map]
    mov byte [rcx+rax], 0
    dec dword [remaining]
    mov ecx, 10
    call AddScore
    xor dword [chomp], 1
    lea rcx, [sChomp1]
    cmp dword [chomp], 0
    jne .chomp
    lea rcx, [sChomp2]
.chomp:
    call SndPlay
    jmp .done

.power:
    imul eax, r12d, COLS
    add eax, r13d
    lea rcx, [map]
    mov byte [rcx+rax], 0
    dec dword [remaining]
    mov ecx, 50
    call AddScore
    mov dword [fright], FRIGHT
    mov dword [eatCount], 0
    lea rbx, [actors+ASIZE]
    mov esi, 4
.scare:
    cmp dword [rbx+A_STATE], ST_PEN
    je .scareNext
    mov dword [rbx+A_FRIGHT], 1
    mov ecx, [rbx+A_DIR]
    call Reverse
    mov [rbx+A_DIR], eax
.scareNext:
    add rbx, ASIZE
    dec esi
    jnz .scare
    lea rcx, [sPower]
    call SndPlay
    mov dword [siren], 2
.done:
    ENDFRAME

; Each ghost takes the open neighbour closest to its target, avoiding a
; reversal unless it is the only way, with ties broken up/left/down/right.
MoveGhosts:
    FRAME
    lea rbx, [actors+ASIZE]
    xor r12d, r12d
.ghost:
    mov eax, [rbx+A_R]
    mov [rbx+A_PR], eax
    mov eax, [rbx+A_C]
    mov [rbx+A_PC], eax
    mov eax, [rbx+A_STATE]
    cmp eax, ST_PEN
    je .next
    cmp eax, ST_EXIT
    jne .active
    ; Leaving the pen: straight up through the gate.
    mov rcx, rbx
    mov edx, [rbx+A_R]
    dec edx
    mov r8d, [rbx+A_C]
    mov r9d, STEP
    call ActorMoveTo
    mov eax, [spawnR]
    dec eax
    cmp [rbx+A_R], eax
    jge .next
    mov dword [rbx+A_STATE], ST_ACTIVE
    mov dword [rbx+A_DIR], 4
    jmp .next

.active:
    ; Frightened ghosts move at half speed.
    cmp dword [rbx+A_FRIGHT], 0
    je .chooseMove
    test dword [stepCount], 1
    jnz .next
.chooseMove:
    mov rcx, rbx
    mov edx, r12d
    call Target
    mov r14d, eax
    mov r15d, edx
    mov ecx, [rbx+A_DIR]
    call Reverse
    mov [backDir], eax
    mov dword [bestDir], 0
    mov dword [bestDist], 0x7FFFFFFF
    xor edi, edi                ; pass 0 avoids reversing, pass 1 allows it
.pass:
    xor esi, esi
.tie:
    lea rax, [TIE]
    mov eax, [rax+rsi*4]
    mov [curDir], eax
    test edi, edi
    jnz .try
    cmp eax, [backDir]
    je .tieNext
.try:
    mov ecx, [curDir]
    lea rax, [DR]
    mov edx, [rbx+A_R]
    add edx, [rax+rcx*4]
    mov [candR], edx
    lea rax, [DC]
    mov edx, [rbx+A_C]
    add edx, [rax+rcx*4]
    mov ecx, edx
    call WrapCol
    mov [candC], eax
    mov ecx, [candR]
    mov edx, [candC]
    call Cell
    cmp eax, 1
    je .tieNext
    cmp eax, 4
    je .tieNext
    mov eax, r14d
    sub eax, [candR]
    imul eax, eax
    mov ecx, r15d
    sub ecx, [candC]
    imul ecx, ecx
    add eax, ecx
    cmp eax, [bestDist]
    jge .tieNext
    mov [bestDist], eax
    mov eax, [curDir]
    mov [bestDir], eax
.tieNext:
    inc esi
    cmp esi, 4
    jl .tie
    cmp dword [bestDir], 0
    jne .chosen
    inc edi
    cmp edi, 2
    jl .pass
    jmp .next
.chosen:
    mov esi, [bestDir]
    mov [rbx+A_DIR], esi
    lea rax, [DR]
    mov r13d, [rbx+A_R]
    add r13d, [rax+rsi*4]
    lea rax, [DC]
    mov ecx, [rbx+A_C]
    add ecx, [rax+rsi*4]
    call WrapCol
    mov r8d, eax
    mov edx, r13d
    mov rcx, rbx
    mov r9d, STEP
    cmp dword [rbx+A_FRIGHT], 0
    je .move
    mov r9d, 2 * STEP
.move:
    call ActorMoveTo
.next:
    add rbx, ASIZE
    inc r12d
    cmp r12d, 4
    jl .ghost
    ENDFRAME

; rcx = ghost, edx = ghost number 0-3. Returns eax = target row, edx = column.
Target:
    FRAME
    mov rbx, rcx
    mov r12d, edx
    cmp dword [rbx+A_FRIGHT], 0
    je .calm
    ; Frightened: a random tile.
    call Rand
    xor edx, edx
    mov ecx, ROWS
    div ecx
    mov r13d, edx
    call Rand
    xor edx, edx
    mov ecx, COLS
    div ecx
    mov eax, r13d
    ENDFRAME
.calm:
    mov eax, [modeIndex]
    cmp eax, 7
    jge .chase
    test eax, 1
    jnz .chase
.corner:
    mov eax, [rbx+A_CR]
    mov edx, [rbx+A_CC]
    ENDFRAME
.chase:
    lea rsi, [actors]
    mov ecx, [rsi+A_DIR]
    test ecx, ecx
    jnz .heading
    mov ecx, [face]
.heading:
    lea rax, [DR]
    mov r8d, [rax+rcx*4]
    lea rax, [DC]
    mov r9d, [rax+rcx*4]
    mov r10d, [rsi+A_R]
    mov r11d, [rsi+A_C]
    cmp r12d, 0
    jne .pink
    ; Red chases the player.
    mov eax, r10d
    mov edx, r11d
    ENDFRAME
.pink:
    cmp r12d, 1
    jne .cyan
    ; Pink aims four tiles ahead.
    lea eax, [r10+r8*4]
    lea edx, [r11+r9*4]
    ENDFRAME
.cyan:
    cmp r12d, 2
    jne .orange
    ; Cyan reflects the red ghost across a point two tiles ahead.
    lea eax, [r10+r8*2]
    shl eax, 1
    sub eax, [rsi+ASIZE+A_R]
    lea edx, [r11+r9*2]
    shl edx, 1
    sub edx, [rsi+ASIZE+A_C]
    ENDFRAME
.orange:
    ; Orange chases from far away and retreats to its corner when close.
    mov eax, r10d
    sub eax, [rbx+A_R]
    imul eax, eax
    mov ecx, r11d
    sub ecx, [rbx+A_C]
    imul ecx, ecx
    add eax, ecx
    cmp eax, 64
    jle .corner
    mov eax, r10d
    mov edx, r11d
    ENDFRAME

; Let the next ghost out once no ghost is in the gate and none are blue.
ReleaseGhosts:
    cmp dword [fright], 0
    jg .done
    lea rax, [actors+ASIZE]
    mov ecx, 4
.exiting:
    cmp dword [rax+A_STATE], ST_EXIT
    je .done
    add rax, ASIZE
    dec ecx
    jnz .exiting
    lea rax, [actors+ASIZE]
    mov ecx, 4
    mov edx, [stepCount]
.penned:
    cmp dword [rax+A_STATE], ST_PEN
    jne .nextPen
    cmp edx, [rax+A_REL]
    jl .nextPen
    mov dword [rax+A_STATE], ST_EXIT
    ret
.nextPen:
    add rax, ASIZE
    dec ecx
    jnz .penned
.done:
    ret

; Same tile, or (after the ghosts move; ecx/edx = the player's previous tile)
; a head-on swap. Eats blue ghosts; returns eax = 1 if the player was caught.
Collide:
    FRAME
    mov r12d, ecx
    mov r13d, edx
    lea rsi, [actors]
    lea rbx, [actors+ASIZE]
    mov edi, 4
.ghost:
    cmp dword [rbx+A_STATE], ST_PEN
    je .next
    mov eax, [rbx+A_R]
    cmp eax, [rsi+A_R]
    jne .swap
    mov eax, [rbx+A_C]
    cmp eax, [rsi+A_C]
    je .hit
.swap:
    cmp [rbx+A_R], r12d
    jne .next
    cmp [rbx+A_C], r13d
    jne .next
    mov eax, [rbx+A_PR]
    cmp eax, [rsi+A_R]
    jne .next
    mov eax, [rbx+A_PC]
    cmp eax, [rsi+A_C]
    jne .next
.hit:
    cmp dword [rbx+A_FRIGHT], 0
    je .caught
    ; 200, 400, 800, then 1600 points.
    mov ecx, [eatCount]
    cmp ecx, 3
    jle .points
    mov ecx, 3
.points:
    mov eax, 200
    shl eax, cl
    mov ecx, eax
    call AddScore
    inc dword [eatCount]
    mov dword [rbx+A_FRIGHT], 0
    mov dword [rbx+A_STATE], ST_PEN
    mov rcx, rbx
    mov edx, [spawnR]
    mov r8d, [spawnC]
    call ActorPlace
    mov eax, [spawnR]
    mov [rbx+A_PR], eax
    mov eax, [spawnC]
    mov [rbx+A_PC], eax
    mov eax, [stepCount]
    add eax, 8
    mov [rbx+A_REL], eax
    lea rcx, [sGhost]
    call SndPlay
.next:
    add rbx, ASIZE
    dec edi
    jnz .ghost
    xor eax, eax
    ENDFRAME
.caught:
    mov dword [phase], PH_DYING
    call SndSilence
    lea rcx, [sDeath]
    call SndPlay
    lea rcx, [sDeath]
    call EffectMs
    lea r14d, [rax+400]
    call timeGetTime
    add eax, r14d
    mov [phaseUntil], eax
    mov eax, 1
    ENDFRAME

;------------------------------------------------------------------------------
; Small helpers (leaf routines: they use only rax, rcx, rdx and r8-r11)
;------------------------------------------------------------------------------

; ecx = points. High Score never falls below Score.
AddScore:
    add [score], ecx
    mov eax, [score]
    cmp eax, [high]
    jle .done
    mov [high], eax
    mov dword [hsDirty], 1
.done:
    ret

; ecx = direction. Returns the opposite direction (0 stays 0).
Reverse:
    test ecx, ecx
    jz .none
    lea eax, [rcx+1]
    and eax, 3
    inc eax
    ret
.none:
    xor eax, eax
    ret

; ecx = column. The tunnel wraps from one side to the other.
WrapCol:
    mov eax, ecx
    test eax, eax
    jns .notLeft
    mov eax, COLS - 1
    ret
.notLeft:
    cmp eax, COLS
    jl .done
    xor eax, eax
.done:
    ret

; ecx = row, edx = column. Returns the cell type; outside the maze is a wall.
Cell:
    cmp ecx, 0
    jl .wall
    cmp ecx, ROWS
    jge .wall
    test edx, edx
    jns .notLeft
    mov edx, COLS - 1
    jmp .read
.notLeft:
    cmp edx, COLS
    jl .read
    xor edx, edx
.read:
    imul ecx, ecx, COLS
    add ecx, edx
    lea rax, [map]
    movzx eax, byte [rax+rcx]
    ret
.wall:
    mov eax, 1
    ret

; xorshift32 pseudo-random number in eax.
Rand:
    mov eax, [seed]
    mov ecx, eax
    shl ecx, 13
    xor eax, ecx
    mov ecx, eax
    shr ecx, 17
    xor eax, ecx
    mov ecx, eax
    shl ecx, 5
    xor eax, ecx
    mov [seed], eax
    ret

; rcx = actor, edx = row, r8d = column. Place without gliding.
ActorPlace:
    mov [rcx+A_R], edx
    mov [rcx+A_C], r8d
    mov eax, r8d
    shl eax, 3
    mov [rcx+A_FX], eax
    mov eax, edx
    shl eax, 3
    mov [rcx+A_FY], eax
    mov dword [rcx+A_MS], 0
    mov dword [rcx+A_MMS], 1
    ret

; rcx = actor, edx = row, r8d = column, r9d = glide time in ms.
; The tunnel wraps without gliding across the screen.
ActorMoveTo:
    mov eax, [rcx+A_C]
    shl eax, 3
    mov [rcx+A_FX], eax
    mov eax, [rcx+A_R]
    shl eax, 3
    mov [rcx+A_FY], eax
    mov eax, r8d
    sub eax, [rcx+A_C]
    cmp eax, 1
    jg .wrap
    cmp eax, -1
    jge .set
.wrap:
    mov eax, r8d
    shl eax, 3
    mov [rcx+A_FX], eax
.set:
    mov [rcx+A_R], edx
    mov [rcx+A_C], r8d
    mov eax, [stepNow]
    mov [rcx+A_MS], eax
    mov [rcx+A_MMS], r9d
    ret

; rcx = actor, edx = now. Returns eax = x, edx = y in TI pixels on the board.
ActorPos:
    mov r8d, edx
    sub r8d, [rcx+A_MS]
    jns .notEarly
    xor r8d, r8d
.notEarly:
    mov r9d, [rcx+A_MMS]
    cmp r8d, r9d
    jle .clamped
    mov r8d, r9d
.clamped:
    mov eax, [rcx+A_C]
    shl eax, 3
    sub eax, [rcx+A_FX]
    imul eax, r8d
    cdq
    idiv r9d
    add eax, [rcx+A_FX]
    mov r10d, eax
    mov eax, [rcx+A_R]
    shl eax, 3
    sub eax, [rcx+A_FY]
    imul eax, r8d
    cdq
    idiv r9d
    add eax, [rcx+A_FY]
    mov edx, eax
    mov eax, r10d
    ret

; rcx = effect table. Returns its length in ms.
EffectMs:
    lea rdx, [rcx+4]
    xor eax, eax
.note:
    cmp dword [rdx], 0xFFFF
    je .done
    add eax, [rdx+4]
    add rdx, 8
    jmp .note
.done:
    shl eax, 3                  ; 8 ms per tick
    ret

; ecx = value, rdx = buffer. Writes five zero-padded digits.
Fmt5:
    mov r11, rdx
    mov eax, ecx
    xor edx, edx
    mov r8d, 100000
    div r8d
    mov eax, edx
    mov r8d, 10
    mov r9d, 5
.digit:
    xor edx, edx
    div r8d
    add dl, '0'
    mov [r11+r9-1], dl
    dec r9d
    jnz .digit
    mov byte [r11+5], 0
    ret

; ecx = value, rdx = 32-byte buffer. Writes the decimal number; eax = length.
IntToStr:
    mov r11, rdx
    mov eax, ecx
    lea r8, [r11+31]
    mov r9, r8
    mov r10d, 10
.digit:
    xor edx, edx
    div r10d
    add dl, '0'
    dec r8
    mov [r8], dl
    test eax, eax
    jnz .digit
    mov rcx, r9
    sub rcx, r8
    xor edx, edx
.copy:
    cmp rdx, rcx
    jge .end
    mov r10b, [r8+rdx]
    mov [r11+rdx], r10b
    inc rdx
    jmp .copy
.end:
    mov byte [r11+rcx], 0
    mov eax, ecx
    ret

;------------------------------------------------------------------------------
; Joystick: the first connected game controller, through winmm.
; Returns eax = direction (0 none) and edx = 1 while the first button is down.
;------------------------------------------------------------------------------

JoyRead:
    FRAME
    lea rbx, [joyInfo]
    cmp dword [joyDev], 0
    jge .read
    ; No controller yet: look for one every two seconds.
    call timeGetTime
    mov ecx, eax
    sub ecx, [joyNextScan]
    js .none
    add eax, 2000
    mov [joyNextScan], eax
    xor esi, esi
.scan:
    mov dword [rbx], 52
    mov dword [rbx+4], 0xFF     ; JOY_RETURNALL
    mov ecx, esi
    mov rdx, rbx
    call joyGetPosEx
    test eax, eax
    jz .found
    inc esi
    cmp esi, 16
    jl .scan
    jmp .none
.found:
    mov [joyDev], esi
.read:
    mov dword [rbx], 52
    mov dword [rbx+4], 0xFF
    mov ecx, [joyDev]
    mov rdx, rbx
    call joyGetPosEx
    test eax, eax
    jz .ok
    mov dword [joyDev], -1
    jmp .none
.ok:
    mov edi, [rbx+32]           ; buttons
    and edi, 1
    mov eax, [rbx+40]           ; POV hat in hundredths of a degree
    cmp eax, 36000
    jae .axes
    xor ecx, ecx
    test eax, eax
    jnz .pov90
    mov ecx, 1
    jmp .povDone
.pov90:
    cmp eax, 9000
    jne .pov180
    mov ecx, 2
    jmp .povDone
.pov180:
    cmp eax, 18000
    jne .pov270
    mov ecx, 3
    jmp .povDone
.pov270:
    cmp eax, 27000
    jne .povDone
    mov ecx, 4
.povDone:
    mov eax, ecx
    mov edx, edi
    ENDFRAME
.axes:
    ; Stick: one direction at a time; diagonals leave the direction unchanged.
    xor ecx, ecx
    xor r8d, r8d
    mov eax, [rbx+8]
    cmp eax, 16384
    jae .notLeft
    inc ecx
    mov r8d, 4
.notLeft:
    cmp eax, 49152
    jbe .yAxis
    inc ecx
    mov r8d, 2
.yAxis:
    mov eax, [rbx+12]
    cmp eax, 16384
    jae .notUp
    inc ecx
    mov r8d, 1
.notUp:
    cmp eax, 49152
    jbe .count
    inc ecx
    mov r8d, 3
.count:
    xor eax, eax
    cmp ecx, 1
    jne .axesDone
    mov eax, r8d
.axesDone:
    mov edx, edi
    ENDFRAME
.none:
    xor eax, eax
    xor edx, edx
    ENDFRAME

;------------------------------------------------------------------------------
; High score, shared with the C# and Python versions:
; %LOCALAPPDATA%\TI-Man\highscore.txt
;------------------------------------------------------------------------------

; The high score lives in data\high_score.txt in the project folder, shared by
; all PC versions. The exe is in build\, so the folder is <exe folder>\..\data.
InitHighScore:
    FRAME
    xor ecx, ecx
    lea rdx, [hsDir]
    mov r8d, 260
    call GetModuleFileNameA
    test eax, eax
    jz .done
    cmp eax, 240
    jae .done
    lea rsi, [hsDir]            ; cut after the last backslash
    xor edx, edx
    xor ecx, ecx
.scan:
    mov al, [rsi+rcx]
    test al, al
    jz .cut
    inc ecx
    cmp al, '\'
    jne .scan
    mov edx, ecx
    jmp .scan
.cut:
    mov byte [rsi+rdx], 0
    lea rcx, [hsDir]
    lea rdx, [dirSuffix]
    call lstrcatA
    lea rcx, [hsPath]
    lea rdx, [hsDir]
    call lstrcpyA
    lea rcx, [hsPath]
    lea rdx, [fileSuffix]
    call lstrcatA
    mov dword [hsOk], 1

    lea rcx, [hsPath]
    mov edx, 0x80000000         ; GENERIC_READ
    mov r8d, 1                  ; FILE_SHARE_READ
    xor r9d, r9d
    mov qword [rsp+32], 3       ; OPEN_EXISTING
    mov qword [rsp+40], 0x80    ; FILE_ATTRIBUTE_NORMAL
    mov qword [rsp+48], 0
    call CreateFileA
    cmp rax, -1
    je .done
    mov rbx, rax
    mov rcx, rbx
    lea rdx, [numBuf]
    mov r8d, 15
    lea r9, [numRead]
    mov qword [rsp+32], 0
    call ReadFile
    mov rcx, rbx
    call CloseHandle
    lea rsi, [numBuf]
    mov ecx, [numRead]
    xor eax, eax
    xor edx, edx
.digit:
    cmp edx, ecx
    jge .parsed
    movzx r8d, byte [rsi+rdx]
    sub r8d, '0'
    cmp r8d, 9
    ja .parsed
    imul eax, eax, 10
    add eax, r8d
    inc edx
    jmp .digit
.parsed:
    mov [high], eax
.done:
    ENDFRAME

SaveHighScore:
    FRAME
    cmp dword [hsDirty], 0
    je .done
    cmp dword [hsOk], 0
    je .done
    lea rcx, [hsDir]
    xor edx, edx
    call CreateDirectoryA
    lea rcx, [hsPath]
    mov edx, 0x40000000         ; GENERIC_WRITE
    xor r8d, r8d
    xor r9d, r9d
    mov qword [rsp+32], 2       ; CREATE_ALWAYS
    mov qword [rsp+40], 0x80
    mov qword [rsp+48], 0
    call CreateFileA
    cmp rax, -1
    je .done
    mov rbx, rax
    mov ecx, [high]
    lea rdx, [numBuf]
    call IntToStr
    mov r8d, eax
    mov rcx, rbx
    lea rdx, [numBuf]
    lea r9, [numRead]
    mov qword [rsp+32], 0
    call WriteFile
    mov rcx, rbx
    call CloseHandle
    mov dword [hsDirty], 0
.done:
    ENDFRAME

;------------------------------------------------------------------------------
; Sound: voice 1 plays effect tables, voice 2 the siren, like the TMS9919's
; tone channels. One tick is 8 ms; long effects (priority 4) mute the siren.
;------------------------------------------------------------------------------

SndOpen:
    FRAME
    lea rcx, [waveHandle]
    mov edx, -1                 ; WAVE_MAPPER
    lea r8, [wfx]
    xor r9d, r9d
    mov qword [rsp+32], 0
    mov qword [rsp+40], 0       ; CALLBACK_NULL: buffers are polled
    call waveOutOpen
    test eax, eax
    jnz .done
    lea rbx, [waveHdr]
    lea rsi, [waveData]
    xor edi, edi
.header:
    mov [rbx], rsi              ; lpData
    mov dword [rbx+8], BUFBYTES ; dwBufferLength
    mov rcx, [waveHandle]
    mov rdx, rbx
    mov r8d, 48
    call waveOutPrepareHeader
    or dword [rbx+24], 1        ; WHDR_DONE: ready to be filled
    add rbx, 48
    add rsi, BUFBYTES
    inc edi
    cmp edi, 4
    jl .header
    mov dword [waveOk], 1
.done:
    ENDFRAME

; Refill and queue every buffer the sound card has finished.
SndPump:
    FRAME
    cmp dword [waveOk], 0
    je .done
    lea rbx, [waveHdr]
    xor esi, esi
.header:
    test dword [rbx+24], 1
    jz .next
    mov rcx, [rbx]
    call SndFill
    and dword [rbx+24], ~1
    mov rcx, [waveHandle]
    mov rdx, rbx
    mov r8d, 48
    call waveOutWrite
.next:
    add rbx, 48
    inc esi
    cmp esi, 4
    jl .header
.done:
    ENDFRAME

SndClose:
    FRAME
    cmp dword [waveOk], 0
    je .done
    mov rcx, [waveHandle]
    call waveOutReset
    lea rbx, [waveHdr]
    xor esi, esi
.header:
    mov rcx, [waveHandle]
    mov rdx, rbx
    mov r8d, 48
    call waveOutUnprepareHeader
    add rbx, 48
    inc esi
    cmp esi, 4
    jl .header
    mov rcx, [waveHandle]
    call waveOutClose
    mov dword [waveOk], 0
.done:
    ENDFRAME

; rcx = 16-bit sample buffer. Mixes two square waves.
SndFill:
    FRAME
    mov rdi, rcx
    mov esi, BUFSAMPLES
.sample:
    cmp dword [sampleInTick], 0
    jne .noTick
    call SndTick
.noTick:
    inc dword [sampleInTick]
    cmp dword [sampleInTick], TICKSAMPLES
    jl .mix
    mov dword [sampleInTick], 0
.mix:
    xor eax, eax
    mov ecx, [fxInc]
    test ecx, ecx
    jz .siren
    mov edx, [ph1]
    mov r8d, FXAMP
    test edx, edx
    jns .fxHigh
    neg r8d
.fxHigh:
    add eax, r8d
    add edx, ecx
    mov [ph1], edx
.siren:
    mov ecx, [sirenInc]
    test ecx, ecx
    jz .store
    mov edx, [ph2]
    mov r8d, SIRAMP
    test edx, edx
    jns .sirHigh
    neg r8d
.sirHigh:
    add eax, r8d
    add edx, ecx
    mov [ph2], edx
.store:
    mov [rdi], ax
    add rdi, 2
    dec esi
    jnz .sample
    ENDFRAME

; Advance the effect and the siren by one 8 ms tick.
SndTick:
    FRAME
    mov rbx, [fxPtr]
    test rbx, rbx
    jz .siren
    dec dword [fxLeft]
    jg .siren
    mov ecx, [rbx]
    cmp ecx, 0xFFFF
    jne .note
    mov qword [fxPtr], 0
    mov dword [fxInc], 0
    jmp .siren
.note:
    mov eax, [rbx+4]
    mov [fxLeft], eax
    add rbx, 8
    mov [fxPtr], rbx
    xor eax, eax
    test ecx, ecx
    jz .rest
    call ToneInc
.rest:
    mov [fxInc], eax
.siren:
    cmp qword [fxPtr], 0
    je .notMuted
    cmp dword [fxPri], 4
    jge .mute
.notMuted:
    mov eax, [siren]
    test eax, eax
    jz .mute
    inc dword [sirenPhase]
    mov edx, [sirenPhase]
    cmp eax, 2
    jne .normal
    ; Blue ghosts: a lower, faster warble.
    and edx, 7
    shl edx, 4
    mov ecx, 320
    sub ecx, edx
    jmp .set
.normal:
    ; A siren that rises and falls.
    shr edx, 1
    and edx, 31
    cmp edx, 16
    jl .rising
    neg edx
    add edx, 31
.rising:
    shl edx, 2
    mov ecx, 190
    sub ecx, edx
.set:
    call ToneInc
    mov [sirenInc], eax
    ENDFRAME
.mute:
    mov dword [sirenInc], 0
    ENDFRAME

; ecx = TMS9919 divider. Returns the 32-bit phase step for 111861 / divider Hz.
ToneInc:
    mov rax, 111861
    shl rax, 32
    mov r8d, ecx
    imul r8, r8, RATE
    xor edx, edx
    div r8
    ret

; rcx = effect table. A lower-priority effect does not interrupt a
; higher-priority one that is still playing.
SndPlay:
    cmp qword [fxPtr], 0
    je .start
    mov eax, [rcx]
    cmp eax, [fxPri]
    jl .done
.start:
    mov eax, [rcx]
    mov [fxPri], eax
    lea rax, [rcx+4]
    mov [fxPtr], rax
    mov dword [fxLeft], 0
    mov dword [fxInc], 0
.done:
    ret

SndSilence:
    mov qword [fxPtr], 0
    mov dword [fxInc], 0
    mov dword [siren], 0
    ret

;------------------------------------------------------------------------------
; Drawing
;------------------------------------------------------------------------------

; rcx = window DC. Draws the board into the frame buffer, scales it into an
; off-screen bitmap, adds the text, then copies it to the window.
Render:
    FRAME
    mov r12, rcx
    test r12, r12
    jz .done
    cmp qword [memDC], 0
    jne .ready
    mov rcx, r12
    call CreateCompatibleDC
    mov [memDC], rax
    mov rcx, r12
    mov edx, [clientW]
    mov r8d, [clientH]
    call CreateCompatibleBitmap
    mov [memBmp], rax
    mov rcx, [memDC]
    mov rdx, rax
    call SelectObject
    mov eax, [tile]
    imul eax, eax, 7
    xor edx, edx
    mov ecx, 10
    div ecx
    mov ecx, eax
    call MakeFont
    mov [fontHud], rax
    mov eax, [tile]
    imul eax, eax, 95
    xor edx, edx
    mov ecx, 100
    div ecx
    mov ecx, eax
    call MakeFont
    mov [fontBig], rax
    mov rcx, [memDC]
    mov edx, 1                  ; TRANSPARENT
    call SetBkMode
.ready:
    call timeGetTime
    mov [drawNow], eax
    call DrawScene
    mov rcx, [memDC]
    mov edx, 3                  ; COLORONCOLOR: sharp pixels
    call SetStretchBltMode
    mov rcx, [memDC]
    xor edx, edx
    xor r8d, r8d
    mov r9d, [clientW]
    mov eax, [clientH]
    mov dword [rsp+32], eax
    mov dword [rsp+40], 0
    mov dword [rsp+48], 0
    mov dword [rsp+56], W
    mov dword [rsp+64], H
    lea rax, [fb]
    mov [rsp+72], rax
    lea rax, [bmi]
    mov [rsp+80], rax
    mov dword [rsp+88], 0       ; DIB_RGB_COLORS
    mov dword [rsp+96], 0x00CC0020 ; SRCCOPY
    call StretchDIBits
    call DrawTexts
    mov rcx, r12
    xor edx, edx
    xor r8d, r8d
    mov r9d, [clientW]
    mov eax, [clientH]
    mov dword [rsp+32], eax
    mov rax, [memDC]
    mov [rsp+40], rax
    mov dword [rsp+48], 0
    mov dword [rsp+56], 0
    mov dword [rsp+64], 0x00CC0020
    call BitBlt
.done:
    ENDFRAME

; ecx = height in pixels. Returns a bold Consolas font.
MakeFont:
    FRAME
    xor edx, edx
    xor r8d, r8d
    xor r9d, r9d
    mov qword [rsp+32], 700     ; FW_BOLD
    mov qword [rsp+40], 0
    mov qword [rsp+48], 0
    mov qword [rsp+56], 0
    mov qword [rsp+64], 0
    mov qword [rsp+72], 0
    mov qword [rsp+80], 0
    mov qword [rsp+88], 0
    mov qword [rsp+96], 0
    lea rax, [fontName]
    mov [rsp+104], rax
    call CreateFontA
    ENDFRAME

DrawScene:
    FRAME
    lea rdi, [fb]
    mov ecx, W * H
    xor eax, eax
    rep stosd

    ; Walls flash white while the cleared-maze fanfare plays.
    mov r12d, 0x7D76FC
    cmp dword [phase], PH_CLEARED
    jne .wallColour
    mov eax, [drawNow]
    xor edx, edx
    mov ecx, 250
    div ecx
    test eax, 1
    jz .wallColour
    mov r12d, 0xFFFFFF
.wallColour:
    ; Power pellets blink during play.
    xor r13d, r13d
    cmp dword [phase], PH_PLAY
    jne .maze
    mov eax, [drawNow]
    xor edx, edx
    mov ecx, 200
    div ecx
    and eax, 1
    mov r13d, eax
.maze:
    xor r14d, r14d
.row:
    xor r15d, r15d
.col:
    imul eax, r14d, COLS
    add eax, r15d
    lea rcx, [map]
    movzx eax, byte [rcx+rax]
    test eax, eax
    jz .nextCol
    mov edx, 0xFFFFFF
    cmp eax, 1
    jne .notWall
    lea rcx, [pWall]
    mov edx, r12d
    jmp .draw
.notWall:
    cmp eax, 2
    jne .notDot
    lea rcx, [pDot]
    jmp .draw
.notDot:
    cmp eax, 3
    jne .gate
    test r13d, r13d
    jnz .nextCol
    lea rcx, [pPower]
    jmp .draw
.gate:
    lea rcx, [pGate]
.draw:
    lea r8d, [r15*8+BX0]
    lea r9d, [r14*8+BY0]
    call DrawPattern
.nextCol:
    inc r15d
    cmp r15d, COLS
    jl .col
    inc r14d
    cmp r14d, ROWS
    jl .row

    ; Ghosts are hidden while dying, after clearing the maze and at Game Over.
    mov eax, [phase]
    cmp eax, PH_DYING
    je .player
    cmp eax, PH_CLEARED
    je .player
    cmp eax, PH_OVER
    je .player
    lea rbx, [actors+4*ASIZE]
    mov esi, 4
.ghost:
    mov rcx, rbx
    mov edx, [drawNow]
    call ActorPos
    lea r8d, [rax+BX0]
    lea r9d, [rdx+BY0]
    cmp dword [rbx+A_FRIGHT], 0
    je .normalGhost
    ; Blue, flashing white in the last steps.
    mov edx, 0x5455ED
    mov eax, [fright]
    cmp eax, FLASH
    jg .scared
    test eax, 1
    jnz .scared
    mov edx, 0xFFFFFF
.scared:
    lea rcx, [pScared]
    call DrawPattern
    jmp .nextGhost
.normalGhost:
    mov edx, [rbx+A_COL]
    lea rcx, [pGhost]
    call DrawPattern
.nextGhost:
    sub rbx, ASIZE
    dec esi
    jnz .ghost

.player:
    cmp dword [phase], PH_OVER
    je .lives
    lea rbx, [actors]
    mov edi, [face]
    cmp dword [phase], PH_DYING
    jne .mouth
    xor edi, edi
    jmp .drawPlayer
.mouth:
    ; The mouth closes for the second half of each move.
    cmp dword [phase], PH_PLAY
    jne .drawPlayer
    mov eax, [drawNow]
    sub eax, [rbx+A_MS]
    js .drawPlayer
    cmp eax, [rbx+A_MMS]
    jge .drawPlayer
    shl eax, 1
    cmp eax, [rbx+A_MMS]
    jl .drawPlayer
    xor edi, edi
.drawPlayer:
    mov rcx, rbx
    mov edx, [drawNow]
    call ActorPos
    lea r8d, [rax+BX0]
    lea r9d, [rdx+BY0]
    lea rcx, [pPlayer]
    lea rcx, [rcx+rdi*8]
    mov edx, 0xE6CE80
    call DrawPattern

.lives:
    ; Spare lives along the bottom.
    mov esi, [lives]
    dec esi
    cmp esi, 5
    jle .lifeCount
    mov esi, 5
.lifeCount:
    xor edi, edi
.life:
    cmp edi, esi
    jge .done
    lea rcx, [pPlayer+32]
    mov edx, 0xE6CE80
    mov r8d, edi
    shl r8d, 4
    add r8d, BX0
    mov r9d, BY0 + ROWS * 8
    call DrawPattern
    inc edi
    jmp .life
.done:
    ENDFRAME

; rcx = pattern, edx = RGB colour, r8d = x, r9d = y in TI pixels.
DrawPattern:
    push rbx
    push rsi
    push rdi
    lea rdi, [fb]
    xor r10d, r10d
.row:
    mov eax, r9d
    add eax, r10d
    cmp eax, 0
    jl .nextRow
    cmp eax, H
    jge .nextRow
    imul eax, eax, W
    movzx r11d, byte [rcx+r10]
    xor ebx, ebx
.bit:
    test r11d, 0x80
    jz .nextBit
    mov esi, r8d
    add esi, ebx
    cmp esi, 0
    jl .nextBit
    cmp esi, W
    jge .nextBit
    add esi, eax
    mov [rdi+rsi*4], edx
.nextBit:
    shl r11d, 1
    inc ebx
    cmp ebx, 8
    jl .bit
.nextRow:
    inc r10d
    cmp r10d, 8
    jl .row
    pop rdi
    pop rsi
    pop rbx
    ret

; Score, High Score and the READY / GAME OVER banners, in GDI text.
DrawTexts:
    FRAME
    mov rbx, [memDC]
    mov rcx, rbx
    mov rdx, [fontHud]
    call SelectObject
    mov r12d, [tile]
    mov r13d, r12d
    shr r13d, 3
    mov rcx, rbx
    xor edx, edx                ; TA_LEFT | TA_TOP
    call SetTextAlign
    mov rcx, rbx
    mov edx, 0x7879FF           ; light red (COLORREF is BGR)
    call SetTextColor
    mov rcx, rbx
    mov edx, r12d
    mov r8d, r13d
    lea r9, [txt1up]
    mov dword [rsp+32], 3
    call TextOutA
    mov rcx, rbx
    mov edx, 0xFFFFFF
    call SetTextColor
    mov ecx, [score]
    lea rdx, [numBuf]
    call Fmt5
    mov rcx, rbx
    mov edx, r12d
    mov r8d, r12d
    sub r8d, r13d
    lea r9, [numBuf]
    mov dword [rsp+32], 5
    call TextOutA

    mov rcx, rbx
    mov edx, 6                  ; TA_CENTER | TA_TOP
    call SetTextAlign
    mov r14d, [clientW]
    shr r14d, 1
    mov rcx, rbx
    mov edx, 0x7879FF
    call SetTextColor
    mov rcx, rbx
    mov edx, r14d
    mov r8d, r13d
    lea r9, [txtHigh]
    mov dword [rsp+32], 10
    call TextOutA
    mov rcx, rbx
    mov edx, 0xFFFFFF
    call SetTextColor
    mov ecx, [high]
    lea rdx, [numBuf]
    call Fmt5
    mov rcx, rbx
    mov edx, r14d
    mov r8d, r12d
    sub r8d, r13d
    lea r9, [numBuf]
    mov dword [rsp+32], 5
    call TextOutA

    mov rcx, rbx
    mov rdx, [fontBig]
    call SelectObject
    mov eax, [phase]
    cmp eax, PH_READY
    jne .notReady
    lea rcx, [txtReady]
    mov edx, 0x80CEE6           ; light yellow
    mov r8d, [spawnR]
    add r8d, 2
    call Banner
    jmp .done
.notReady:
    cmp eax, PH_OVER
    jne .done
    lea rcx, [txtOver]
    mov edx, 0x7879FF
    mov r8d, [spawnR]
    add r8d, 2
    call Banner
    lea rcx, [txtKeys]
    mov edx, 0xFFFFFF
    mov r8d, [spawnR]
    add r8d, 4
    call Banner
.done:
    ENDFRAME

; rcx = text, edx = COLORREF, r8d = maze row. Centred text on a black bar.
Banner:
    FRAME
    mov rsi, rcx
    mov r12d, edx
    mov r13d, r8d
    mov rbx, [memDC]
    mov rcx, rsi
    call lstrlenA
    mov edi, eax
    mov rcx, rbx
    mov rdx, rsi
    mov r8d, edi
    lea r9, [textSize]
    call GetTextExtentPoint32A
    ; Vertical centre of the row: (2 + row) * tile + tile / 2.
    mov eax, r13d
    add eax, 2
    imul eax, [tile]
    mov ecx, [tile]
    shr ecx, 1
    add eax, ecx
    mov ecx, [textSize+4]
    shr ecx, 1
    sub eax, ecx
    mov r14d, eax
    mov r15d, [clientW]
    shr r15d, 1
    mov eax, [textSize]
    shr eax, 1
    add eax, 4
    mov ecx, r15d
    sub ecx, eax
    mov [rect], ecx
    mov ecx, r15d
    add ecx, eax
    mov [rect+8], ecx
    mov [rect+4], r14d
    mov eax, r14d
    add eax, [textSize+4]
    mov [rect+12], eax
    mov rcx, rbx
    lea rdx, [rect]
    mov r8, [blackBrush]
    call FillRect
    mov rcx, rbx
    mov edx, r12d
    call SetTextColor
    mov rcx, rbx
    mov edx, r15d
    mov r8d, r14d
    mov r9, rsi
    mov dword [rsp+32], edi
    call TextOutA
    ENDFRAME
