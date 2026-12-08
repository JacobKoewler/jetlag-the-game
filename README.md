# Jet Lag: The Game — Hide & Seek Board

A static, no-build website for running a Jet Lag–style hide and seek game, hostable directly on GitHub Pages.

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

## ⚠️ Important: chat sync is local-only (for now)
This board has no backend. Chat and question-bank state sync automatically
between **browser tabs/windows on the same device** using `localStorage` +
`BroadcastChannel` — handy for testing both boards side by side on one laptop.

It will **not** sync between two separate phones/devices, since GitHub Pages
serves static files only. To get real cross-device sync later, swap the
"STORAGE ADAPTER" section at the top of `app.js` for a realtime backend such
as Firebase Realtime Database, Firestore, or Supabase — the rest of the app
(rendering, timer, map) doesn't need to change.

## Next steps (send details whenever ready)
- Your actual question bank content
- Any Jet Lag-specific rules you want baked in (curses, vetoes, specific timer presets, etc.)
- Whether you want real cross-device sync (I can wire up Firebase for free-tier use)
