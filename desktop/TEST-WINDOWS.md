# Testing the wrapper on a Windows PC

About 15 minutes. Nothing here needs Steam except the last part. Someone must be logged in at the desktop: a remote shell
has no screen, so the window and the key presses fail there.

## 1. Copy

1. Copy `TheRoamer-win64.zip` and `check.mjs` to the PC.
2. Right-click the zip, **Properties**, tick **Unblock**, OK. (Without it Windows shows "Windows protected your PC". That is
   expected for an unsigned program: More info, Run anyway.)
3. Unzip to a short path, for example `C:\roamer`.

## 2. The automatic part (needs Node 22 or later)

Close other games. In PowerShell:

```
node check.mjs C:\roamer\TheRoamer\TheRoamer.exe --out=C:\roamer\check
```

Do not touch the keyboard or mouse. It opens the game, starts a run on seed 6, measures the frame rate, presses F5, Ctrl+W
and the other browser keys, presses F11 twice, quits, starts again and looks for the save. About 3 minutes. It ends with
`CHECK: all passed` or a count of failures.

Look at the two `frame rate` lines: `fps` should be close to the monitor's refresh rate (Settings, Display, Advanced
display). 60 on a 144 Hz monitor is a finding.

It uses the PC's real save slot. On a PC with a run worth keeping, copy `%LOCALAPPDATA%\The Roamer` somewhere first.

## 3. By hand

Start `TheRoamer.exe` normally and write yes or no for each:

1. It opens fullscreen with no white flash, with the title "The Roamer" and the truck icon on the taskbar.
2. The menu shows the world behind it, and **quit** sits under "settings" and looks like the other items.
3. A pad works without touching the keyboard first: menu, driving, rumble. Which pad, cable or Bluetooth?
4. There is sound, also when only the pad was used.
5. Driving with the mouse camera: the pointer is captured, and Escape pauses the game. It does not leave fullscreen.
6. Right click shows no menu. Ctrl+mouse wheel and touchpad pinch do not zoom.
7. Alt+Tab away and back: the keys and the pad still work.
8. Drive for a minute, press Alt+F4, start again: **continue** is on the menu and puts you where you were.
9. In Task Manager, Performance, the game loads the real graphics card. On a laptop with two, say which one.

## 4. Through Steam, without a Steamworks account

Steam, Games, **Add a Non-Steam Game to My Library**, pick `TheRoamer.exe`, and launch it from Steam.

1. It starts, and Steam shows it as running. After quitting, Steam shows it as stopped.
2. The pad works in the game. **This is the most important line of the whole test.** If it does not: in Steam, right-click the
   game, Properties, Controller, **Disable Steam Input**, and try again. Report both results.
3. Shift+Tab does nothing. That is expected (`NOTES.md`).

## 5. Report

Send the folder `C:\roamer\check` (`check.json`, `menu.png`, `run.png`), the numbered answers from parts 3 and 4, and:
Windows version, graphics card, monitor refresh rate, pad.

If the window stays black, start it once from PowerShell like this and say whether that changes anything:

```
$env:ROAMER_ENGINE_FLAGS='--use-angle=gl'; C:\roamer\TheRoamer\TheRoamer.exe --debug
```
