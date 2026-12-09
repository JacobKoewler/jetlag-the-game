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

**Seeker board — testing location (not real GPS):** under "My Live Location," check "Set my location by clicking the map" to drop your shared location anywhere on the map with a click — no GPS/phone required. This writes to the same shared `seekerLocation` used by real GPS sharing, so Radar, Measuring, Matching, Tentacles, and Thermometer all work normally for testing even when you aren't physically in the game area. Turning on real GPS sharing (the button) automatically overrides/disables pin mode, and vice versa — only one location source is active at a time.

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

## Question-elimination engine
The question bank now ships pre-loaded with your real Jet Lag question set
(Matching, Measuring, Thermometer, Radar, Tentacles, Photos). Clicking **Ask**
on a question automatically computes and shades the area it rules out,
**only on the seeker board** (the hider board never shows the shaded zone —
by design, so hiders can't reverse-engineer their own hiding spot from it).

How each category resolves:
- **Radar** — circle around the hider's saved location; true keeps the
  inside, false removes it.
- **Thermometer** — fully automatic. The seeker clicks **Begin Thermometer**
  on their board, picks 1/10, 1/2, or 2 miles, and their GPS start point is
  logged. Once they've traveled that far, the hider board silently compares
  distance-to-start vs. distance-to-end using the hider's private saved spot
  and posts "warmer"/"colder" to chat, narrowing the zone with a bisector
  line. No manual input from the hider required.
- **Matching (POIs, Transit Line, Station Name Length)** — pulls live
  OpenStreetMap data via the Overpass API (or the DC Metro overlay dataset
  for transit questions), builds a Voronoi "nearest point" partition of the
  play area, and keeps/removes the hider's cell depending on whether the
  seeker's nearest point matches.
- **Matching (1st/2nd/3rd Admin. Division)** — uses DC Open Data's real
  Ward / ANC / Neighborhood Cluster polygons. For locations across the river
  in Virginia (outside the DC dataset), it falls back to three hand-drawn
  regions — **Rosslyn**, **Pentagon City**, and **Crystal City** — used as
  the stand-in division at all three levels, per your instruction. These
  boundaries are approximate (drawn at the developer's discretion along
  Arlington, VA neighborhood lines) rather than official polygons; nudge the
  coordinates in `VA_FALLBACK_REGIONS` in `app.js` if you want them tighter
  to a specific street. If a location falls outside DC *and* all three VA
  fallback regions, the question is flagged unresolvable rather than
  silently guessing.
- **Measuring** — same Voronoi-style "nearest reference" idea, but shades a
  closer/further region instead of a single cell. State Border uses DC's
  real boundary line; Body of Water and Coastline both use the
  Potomac/Anacostia river geometry (per your instruction to treat them the
  same).
- **Tentacles** — same mechanism as Matching-POI, but restricted to POIs
  within the stated radius of the seeker first.
- **Photos** — no map effect; just posts to chat and gets crossed off the
  list once asked, since these are judged by the actual photo sent in chat.
- **"Nearest Street or Path"** — left as a manual judgment call (posts to
  chat only). Street-network nearest-segment geometry is unreliable to
  compute client-side, so use the existing hider distance-measure tool by
  eye for this one.

All of this needs a game boundary uploaded first (geometry is clipped to
it), and most categories need the seeker to have GPS sharing turned on,
since the comparisons are seeker-location vs. hider-location. If a
question can't be auto-resolved (missing data, no boundary, etc.) it posts
a clear reason to chat instead of failing silently.

## Next steps (send details whenever ready)
- Any Jet Lag-specific rules you want baked in (curses, vetoes, specific timer presets, etc.)
- Let me know after a live test if any category's shading looks off, especially Measuring (grid-based approximation) or Matching/Tentacles near zone edges (Voronoi approximation) — these are documented approximations, not exact medial-axis geometry, and can be tuned.
