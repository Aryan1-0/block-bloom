# Block Bloom

A block puzzle game that runs on the web, desktop and mobile as one installable PWA.
Drag pieces onto an 8×8 board. A full row or column clears. The game ends when none of your three pieces fit.

- Works fully offline after the first visit (service worker caches every file)
- No login. The best score is stored on the device in localStorage **and** IndexedDB, and the game only ever raises it. It also asks the browser for persistent storage.
- A game in progress is saved after every move, so closing the app keeps your board.
- All sounds and the background music are generated in code (Web Audio). There are no audio files to load.
- Rewards: gems for every line and combo, 17 trophies, and 6 block themes you buy with gems. These are saved on the device too.
- The first game is a guided tutorial (a hand shows the first move). You can replay it from Settings → How to Play.

## Run locally
```
python -m http.server 5173
```
Then open http://localhost:5173. You need a server: service workers don't run from `file://`.

## Install as an app
- **Android (Chrome):** open the site and choose "Install app", or use Settings → Install App in the game.
- **iPhone (Safari):** tap Share, then Add to Home Screen.
- **Desktop (Chrome/Edge):** click the install icon in the address bar.

PWAs only install over **HTTPS**. Free hosts that work: GitHub Pages, Netlify, Vercel, Cloudflare Pages. Upload the folder as-is; there's no build step.

## Files
| Path | What |
|---|---|
| `css/palette.css` | Color palette and design tokens |
| `js/palette.js` | Block colors and the block-sprite renderer |
| `js/pieces.js` | Piece shapes and how often each one appears |
| `js/game.js` | Game logic, rendering, input and UI |
| `js/storage.js` | Local saves (best score, game in progress, settings, stats) |
| `js/audio.js` | Sound effects, generated music and vibration |
| `js/fx.js` | Effects layer: light beams, sparkles, confetti, flying gems, praise text |
| `js/rewards.js` | Gems, trophies and theme unlocks |
| `assets/icons/` | App icons. Rebuild them with `python tools/make_icons.py` |
| `assets/ui/` | Crown, gear, star and replay SVGs |
| `sw.js` | Offline cache. Bump `VERSION` if you add or rename files |

## Later: leaderboard
`storage.js` is the only place that saves scores. To add online scores later, send the score from `saveBest()` to your backend, and keep the local save as the offline fallback.
