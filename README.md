# Wall and Loop

A daily logic puzzle for Android, in two linked boards.

1. **Find the walls.** Each number counts the walls in the squares around it, diagonals included.
2. **Draw the loop.** Those walls are the only clues for the second board: draw one closed loop through every other square.

Each board has exactly one answer and never needs a guess. Puzzles run from 6x6 on Monday to 8x8 at the weekend.
This is a rough playable version: no ads, purchases or store listing. The name and the app id are placeholders.

## Layout

| Path | What it is |
|---|---|
| `web/` | The whole game, in plain HTML and JavaScript. Open `web/index.html` in a browser to play. |
| `web/puzzles.js` | 366 puzzles from 27 December 2026, written by `node tools/generate.js`. After the last one they repeat. |
| `app/` | A small Android app (API 26 to 36) that shows `web/` full screen, offline. |
| `test/verify.js` | Counts the answers to every puzzle with methods separate from the app's own solver. |
| `test/bots.js` | Bots that play every day through the screen, plus random tapping. Needs `playwright`. |
| `test/device.sh` | Plays the installed app on an emulator, then sends 5,000 random events. |

## Build

`./gradlew assembleDebug` writes `app/build/outputs/apk/debug/app-debug.apk`. It needs JDK 17 and the Android SDK, platform 36.
Every push runs all the tests. When they pass on the default branch, the APK replaces the one on the `test-build` release.
