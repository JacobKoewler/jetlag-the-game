# Jet Lag: The Game — Hide & Seek Board

A static, no-build website for running a Jet Lag–style hide and seek game, hostable directly on GitHub Pages.

## Link: https://jacobkoewler.github.io/jetlag-the-game/

## Files
- `index.html` — landing page to pick Hider or Seeker board
- `hider.html` / `seeker.html` — the two team boards (identical layout, different color/role)
- `style.css` — shared styling
- `app.js` — shared logic (question bank, map, chat, timer)

## Layout (each board)
- **Left panel:** Question bank. Add questions one at a time, or import a JSON file (see format below). Click "Ask" to post a question into the chat and mark it used.
- **Middle panel:** OpenStreetMap (via Leaflet). Click the file input in the map header to upload a GeoJSON file defining your game boundary — it will draw and auto-zoom to it. A "DC Metro" checkbox overlays WMATA's metro lines and stations (regional dataset, loaded live from a public GeoJSON source).
- **Right panel:** Team chat + a response-window timer (set minutes + label, Start/Pause/Reset).
- **Hider board only:** a private "My Location" bar under the map — save your hiding spot via GPS, manual lat/lng, or a map click, then toggle "measure distance" to click anywhere and see the distance in miles. This is stored under its own `localStorage` key and is never written to chat or shared state, so it's never visible from the seeker board.

Note: the boards no longer link to each other (by design) — share the two board URLs separately with hiders and seekers.

## Hosting on GitHub Pages
1. Create a repo, add these files to the root (or a `/docs` folder).
2. Repo Settings → Pages → set source to the branch/folder containing these files.
3. Visit the published URL; `index.html` loads by default, and from there pick Hider or Seeker.

## Question bank JSON import format
Either of these works:
```json
["What is the nearest train station to you?", "Are you north or south of the river?"]
```
```json
{
  "Transit": ["What line would I take to reach you?", "How many stops away am I?"],
  "Thermometer": ["Am I closer or farther after moving?"]
}
```

## Boundary file
Upload any valid GeoJSON (Polygon/MultiPolygon/FeatureCollection) exported from geojson.io or similar.

## Cross-device sync (REQUIRED for seeker GPS sharing to work)
By default (no Firebase configured), chat/questions/timer/GPS only sync
between **browser tabs on the same device** via `localStorage` +
`BroadcastChannel` — fine for testing both boards on one laptop, but a
hider's phone will never see a seeker's phone's GPS this way, since
GitHub Pages serves static files with no server to relay anything.

To make GPS sharing (and chat/timer) actually sync across two different
phones, set up the free Firebase Realtime Database backend — takes about
10 minutes:

1. Go to https://console.firebase.google.com → create a free project.
2. **Build → Realtime Database → Create Database.** Start in **test mode**
   (fine for a casual private game — don't put anything sensitive in it,
   since test mode allows open read/write to anyone with the URL).
3. **Project Settings → General → Your apps →** click the Web icon (`</>`)
   to register a web app. Copy the `firebaseConfig` object shown.
4. Open `firebase-config.js` in this repo and paste your values in place
   of the `YOUR_...` placeholders.
5. Upload/commit `firebase-config.js` to your repo (same as the other files).
6. Reload both boards — the app auto-detects the config and switches from
   local-only sync to live Firebase sync. No other code changes needed.

If you skip this setup, everything else still works locally, but the
Seeker's "Share My GPS" button won't show up on a Hider's device unless
they're on the same browser (different tabs).

## Files (updated)
- `firebase-config.js` — your Firebase project keys; enables cross-device sync once filled in.

## Next steps (send details whenever ready)
- Your actual question bank content
- Any Jet Lag-specific rules you want baked in (curses, vetoes, specific timer presets, etc.)
