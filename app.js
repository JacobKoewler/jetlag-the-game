/* ======================================================================
   Jet Lag: The Game — Hide & Seek Board
   Shared logic for both hider.html and seeker.html.
   Each page sets `window.TEAM = "hider"` or `"seeker"` before loading this file.
   ======================================================================

   SYNC NOTE (read me before relying on this for real multi-device play):
   GitHub Pages is static hosting — there is no server to relay messages.
   This file syncs chat + question-bank state between browser TABS/WINDOWS
   on the SAME device using localStorage + BroadcastChannel. It will NOT
   sync between two different phones out of the box.

   To make it sync across devices, replace the functions in the
   "STORAGE ADAPTER" section below with calls to a realtime backend
   (Firebase Realtime DB / Firestore, Supabase, PartyKit, etc). Everything
   else in this file (rendering, timers, map) stays the same — it only
   calls saveState()/loadState()/broadcast() and listens for 'state-update'.
   ======================================================================= */

const TEAM = window.TEAM || "hider";
const OTHER_TEAM = TEAM === "hider" ? "seeker" : "hider";
const STORAGE_KEY = "jetlag_game_state_v1";

// Hider location is stored under its OWN key (never merged into the shared
// state object above), so it is never broadcast to the seeker board's tab.
// If this ever moves to a real backend, write this to a path/collection the
// seeker's security rules cannot read (e.g. Firestore rule: only hider UID).
const HIDER_LOCATION_KEY = "jetlag_hider_location_v1";

const METRO_LINES_URL = "https://cdn.jsdelivr.net/gh/benbalter/dc-maps@master/maps/metro-lines-regional.geojson";
const METRO_STATIONS_URL = "https://cdn.jsdelivr.net/gh/benbalter/dc-maps@master/maps/metro-stations-regional.geojson";
const METRO_LINE_COLORS = {
  red: "#bf0d3e", blue: "#0077c0", orange: "#ed8b00",
  yellow: "#ffd100", green: "#00a94f", silver: "#a1a2a4"
};
let metroLayerGroup = null;
let metroLoaded = false;

/* ---------------------------- STORAGE ADAPTER ---------------------------- */
// Cross-device sync now runs through Firebase Realtime Database when a valid
// config is provided in firebase-config.js (window.FIREBASE_CONFIG). This is
// REQUIRED for things like seeker GPS sharing to actually appear on a
// different device's board. If no config is set, we fall back to the old
// same-device-only localStorage + BroadcastChannel behavior so the site still
// works out of the box before you finish Firebase setup (see README).
const channel = ("BroadcastChannel" in window) ? new BroadcastChannel("jetlag_game") : null;
const FIREBASE_GAME_PATH = "games/main"; // single shared game room

let useFirebase = false;
let fbRef = null;

// The real Jet Lag question bank, pre-loaded so both boards ship with it by
// default (still fully editable/importable/clearable as before).
const DEFAULT_QUESTIONS = [
  { category: "Matching", text: "Is your nearest Transit Line the same as mine?" },
  { category: "Matching", text: "Is your nearest Station's Name Length the same as mine?" },
  { category: "Matching", text: "Is your nearest Street or Path the same as mine?" },
  { category: "Matching", text: "Is your nearest 1st Admin. Division the same as mine?" },
  { category: "Matching", text: "Is your nearest 2nd Admin. Division the same as mine?" },
  { category: "Matching", text: "Is your nearest 3rd Admin. Division the same as mine?" },
  { category: "Matching", text: "Is your nearest Park the same as mine?" },
  { category: "Matching", text: "Is your nearest Monument the same as mine?" },
  { category: "Matching", text: "Is your nearest Museum the same as mine?" },
  { category: "Matching", text: "Is your nearest Stadium/Arena the same as mine?" },
  { category: "Matching", text: "Is your nearest Golf Course the same as mine?" },
  { category: "Matching", text: "Is your nearest Movie Theater the same as mine?" },
  { category: "Matching", text: "Is your nearest Hospital the same as mine?" },
  { category: "Matching", text: "Is your nearest Library the same as mine?" },
  { category: "Matching", text: "Is your nearest Embassy the same as mine?" },
  { category: "Matching", text: "Is your nearest University the same as mine?" },
  { category: "Matching", text: "Is your nearest High School the same as mine?" },
  { category: "Measuring", text: "Compared to me, are you closer to or further from a State Border" },
  { category: "Measuring", text: "Compared to me, are you closer to or further from a Body of Water" },
  { category: "Measuring", text: "Compared to me, are you closer to or further from a Coastline" },
  { category: "Measuring", text: "Compared to me, are you closer to or further from a Park" },
  { category: "Measuring", text: "Compared to me, are you closer to or further from a Monument" },
  { category: "Measuring", text: "Compared to me, are you closer to or further from a Museum" },
  { category: "Measuring", text: "Compared to me, are you closer to or further from a Stadium/Arena" },
  { category: "Measuring", text: "Compared to me, are you closer to or further from a Golf Course" },
  { category: "Measuring", text: "Compared to me, are you closer to or further from a Movie Theater" },
  { category: "Measuring", text: "Compared to me, are you closer to or further from a Hospital" },
  { category: "Measuring", text: "Compared to me, are you closer to or further from a Library" },
  { category: "Measuring", text: "Compared to me, are you closer to or further from an Embassy" },
  { category: "Measuring", text: "Compared to me, are you closer to or further from a University" },
  { category: "Measuring", text: "Compared to me, are you closer to or further from a High School" },
  { category: "Thermometer", text: "I've just traveled 1/10 Mile. Am I hotter or colder?" },
  { category: "Thermometer", text: "I've just traveled 1/2 Mile. Am I hotter or colder?" },
  { category: "Thermometer", text: "I've just traveled 2 Miles. Am I hotter or colder?" },
  { category: "Radar", text: "Are you within 1/4 miles of me?" },
  { category: "Radar", text: "Are you within 1/2 mile of me?" },
  { category: "Radar", text: "Are you within 1 mile of me?" },
  { category: "Radar", text: "Are you within 2 miles of me?" },
  { category: "Tentacles", text: "Of all the museums within 1/2 mile of me, which are you closest to?" },
  { category: "Tentacles", text: "Of all the Monuments within 1/2 mile of me, which are you closest to?" },
  { category: "Photos", text: "Send a photo of a monument (must be on google maps)" },
  { category: "Photos", text: "Send a photo of a tree." },
  { category: "Photos", text: "Send a photo of the sky." },
  { category: "Photos", text: "Send a photo of you." },
  { category: "Photos", text: "Send a photo of the tallest structure in your sightline." },
  { category: "Photos", text: "Send a photo of any building visible from station." },
  { category: "Photos", text: "Send a photo of the tallest building visible from your station." },
  { category: "Photos", text: "Trace nearest street or path." },
  { category: "Photos", text: "Send a photo of two buildings." },
  { category: "Photos", text: "Send a photo of a restarunt interior." },
  { category: "Photos", text: "Send a photo of your train station platform." },
  { category: "Photos", text: "Send a photo of a park." },
  { category: "Photos", text: "Send a photo of a grocery store aisle." },
  { category: "Photos", text: "Send a photo of a place of worship." },
  { category: "Photos", text: "Send a 1/4 mile of streets traced." },
  { category: "Photos", text: "Send a photo of the biggest body of water in your zone." },
  { category: "Photos", text: "Send a photo of your nearest Embassy." },
];

function defaultState() {
  return {
    questions: DEFAULT_QUESTIONS.map(q => ({ id: crypto.randomUUID(), category: q.category, text: q.text, used: false })),
                             // {id, category, text, used}
    chat: [],                // {id, from, text, ts}
    timer: { running: false, endsAt: null, durationSec: 600, label: "Response Window" },
    boundary: null,          // raw GeoJSON object
    // Seeker GPS is intentionally part of the SHARED state (unlike hider
    // location) because it's meant to be visible on BOTH boards.
    seekerLocation: null,    // {lat, lng, updatedAt} or null when sharing is off
    // Question-elimination engine state (see ELIMINATION ENGINE section below).
    // remainingZone: GeoJSON geometry of where the hider could still be.
    // eliminatedGeojson: GeoJSON geometry of the ruled-out area (boundary minus remainingZone) —
    // only ever RENDERED on the seeker board, per design (hider board never shows it).
    remainingZone: null,
    eliminatedGeojson: null,
    // Thermometer now only needs a manually-marked start point (no auto
    // GPS-distance tracking) — see "Mark Start Point" button on seeker board.
    thermometer: { startLoc: null },
    // The ONE question currently awaiting the hider's manual answer (per
    // user spec: seekers can only ask one question at a time). Holds
    // whatever pre-computed geometry snapshot is needed so the hider's
    // button click can resolve instantly without re-fetching anything.
    // { id, questionId, text, type, askedAt, ...type-specific fields }
    pendingQuestion: null,
    updatedAt: Date.now()
  };
}

function initFirebaseIfConfigured() {
  const cfg = window.FIREBASE_CONFIG;
  if (!cfg || !cfg.apiKey || cfg.apiKey === "YOUR_API_KEY") {
    console.info("Firebase not configured — using same-device-only sync. See README to enable cross-device sync.");
    return;
  }
  try {
    firebase.initializeApp(cfg);
    fbRef = firebase.database().ref(FIREBASE_GAME_PATH);
    useFirebase = true;

    fbRef.on("value", (snapshot) => {
      const val = snapshot.val();
      if (val) {
        state = { ...defaultState(), ...val };
      } else {
        state = defaultState();
        fbRef.set(state);
      }
      ensureBoundaryNormalized();
      renderAll();
    });
  } catch (e) {
    console.warn("Firebase init failed, falling back to local-only sync.", e);
    useFirebase = false;
  }
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    return { ...defaultState(), ...JSON.parse(raw) };
  } catch (e) {
    console.warn("Failed to load state", e);
    return defaultState();
  }
}

function saveState(state) {
  state.updatedAt = Date.now();
  if (useFirebase && fbRef) {
    fbRef.set(state);
    return;
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  if (channel) channel.postMessage({ type: "state-update" });
}

/* ------------------------------ APP STATE -------------------------------- */
let state = loadState();
let map, boundaryLayer;
let timerInterval = null;
let hiderMarker = null;
let seekerMarker = null;
let seekerWatchId = null;

/* ------------------------- HIDER LOCATION (private) ----------------------- */
// Only ever read/written on the hider board. Kept out of the shared `state`
// object on purpose so it never gets written into seeker's localStorage/chat.
function loadHiderLocation() {
  try {
    const raw = localStorage.getItem(HIDER_LOCATION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function saveHiderLocation(lat, lng) {
  const loc = { lat, lng, savedAt: Date.now() };
  localStorage.setItem(HIDER_LOCATION_KEY, JSON.stringify(loc));
  renderHiderLocation();
  return loc;
}

function renderHiderLocation() {
  if (TEAM !== "hider") return;
  const loc = loadHiderLocation();
  const info = document.getElementById("hider-location-info");

  if (hiderMarker) { map.removeLayer(hiderMarker); hiderMarker = null; }

  if (!loc) {
    if (info) info.textContent = "No location saved yet.";
    return;
  }

  hiderMarker = L.marker([loc.lat, loc.lng], {
    title: "Your saved location"
  }).addTo(map).bindPopup("Saved hiding spot");

  if (info) {
    const t = new Date(loc.savedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    info.textContent = `Saved at ${loc.lat.toFixed(5)}, ${loc.lng.toFixed(5)} (${t})`;
  }
}

// Haversine distance in miles — used for "how far away am I" style questions.
function haversineMiles(lat1, lon1, lat2, lon2) {
  const R = 3958.8; // Earth radius, miles
  const toRad = d => d * Math.PI / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function computeDistanceToSaved(lat, lng) {
  const loc = loadHiderLocation();
  if (!loc) return null;
  return haversineMiles(loc.lat, loc.lng, lat, lng);
}

/* ------------------------- SEEKER LOCATION (shared) ------------------------ */
// Unlike hider location, this lives in the shared `state` object on purpose —
// it's meant to show up on BOTH the seeker board and the hider board.
function renderSeekerLocation() {
  if (seekerMarker) { map.removeLayer(seekerMarker); seekerMarker = null; }

  const loc = state.seekerLocation;
  const statusEl = document.getElementById("seeker-location-info");

  if (!loc) {
    if (statusEl) statusEl.textContent = "GPS sharing is off.";
    return;
  }

  const icon = L.divIcon({
    className: "seeker-gps-icon",
    html: "<span class='seeker-gps-dot'></span>",
    iconSize: [18, 18]
  });

  seekerMarker = L.marker([loc.lat, loc.lng], { icon, title: "Seeker's live location" })
    .addTo(map)
    .bindPopup("Seeker's live location");

  if (statusEl) {
    const t = new Date(loc.updatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    statusEl.textContent = `Last updated ${t} — ${loc.lat.toFixed(5)}, ${loc.lng.toFixed(5)}`;
  }
}

function startSeekerGPS() {
  if (!navigator.geolocation) {
    alert("Geolocation isn't available in this browser.");
    return;
  }
  seekerWatchId = navigator.geolocation.watchPosition(
    (pos) => {
      state.seekerLocation = {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        updatedAt: Date.now()
      };
      saveState(state);
      renderSeekerLocation();
    },
    (err) => {
      alert("Could not get your location: " + err.message);
      stopSeekerGPS();
    },
    { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
  );
}

function stopSeekerGPS() {
  if (seekerWatchId !== null && navigator.geolocation) {
    navigator.geolocation.clearWatch(seekerWatchId);
    seekerWatchId = null;
  }
  state.seekerLocation = null;
  saveState(state);
  renderSeekerLocation();
}

// Manual "pin" mode — lets the seeker set their shared location by clicking
// the map instead of using real GPS. Useful for testing the game (Radar,
// Thermometer, Matching, etc.) from anywhere, not just on-site in DC. Writes
// to the same shared state.seekerLocation field as real GPS, so both boards
// treat it identically; it just isn't continuously updated by watchPosition.
function setSeekerLocationManual(lat, lng) {
  // A manual pin and a live GPS watch are mutually exclusive — stop any
  // active watch so it doesn't immediately overwrite the pinned spot.
  if (seekerWatchId !== null) {
    navigator.geolocation.clearWatch(seekerWatchId);
    seekerWatchId = null;
    const gpsToggle = document.getElementById("seeker-location-gps-toggle");
    if (gpsToggle) {
      gpsToggle.textContent = "Share My GPS";
      gpsToggle.classList.remove("active-gps");
    }
  }
  state.seekerLocation = { lat, lng, updatedAt: Date.now() };
  saveState(state);
  renderSeekerLocation();
}

/* ============================================================================
   QUESTION ELIMINATION ENGINE
   ----------------------------------------------------------------------------
   Parses each question and, after the hiders submit a truthful answer,
   computes the corresponding map area using shared seeker location and public
   geodata. The hider's private saved location is never used by this engine.

   IMPORTANT ASYMMETRY (by design, per user spec):
   - The math needs the hider's PRIVATE location, which only ever lives in
     this browser tab on the hider board (see HIDER LOCATION section above).
   - So actual computation always happens on the HIDER board, triggered by a
     shared `pendingComputation` flag any board can set by clicking "Ask".
   - The RESULT (remaining/eliminated polygon + a plain-language chat message)
     is written to shared state — but the shaded "eliminated area" is only
     ever RENDERED on the SEEKER board (renderElimination() below no-ops on
     the hider board), exactly as requested.

   APPROXIMATIONS (documented, see README):
   - Matching/Tentacles use a Euclidean Voronoi partition (d3-delaunay) of
     the relevant point dataset, clipped to the play boundary — a very close
     stand-in for "nearest of these points," good enough for foot/transit-
     scale play.
   - Measuring (vs. a POI type, State Border, Body of Water, or Coastline)
     uses a sampled distance-field grid rather than an exact medial-axis
     curve — fine-grained enough (~45x45 cells) to look right on the map.
   - "Coastline" is treated the same as "Body of Water" (Potomac/Anacostia
     rivers), and "State Border" uses DC's official boundary line — per your
     instructions.
   - High School uses OSM amenity=school (OSM doesn't reliably separate
     school levels in DC); "nearest Street or Path" has no reliable
     automatic geometry and is intentionally left manual (posts to chat only).
   ========================================================================= */

// The public overpass-api.de endpoint frequently returns 502/504 under load.
// We try a short list of known public mirrors in order, with retries, before
// giving up — this fixes transient "Fetch failed (502)" errors without
// needing any API key or paid service.
const OVERPASS_URLS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass.openstreetmap.ru/api/interpreter",
  "https://overpass.private.coffee/api/interpreter"
];
const OVERPASS_URL = OVERPASS_URLS[0]; // kept for any other reference points
const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";

// subject (as it appears in the CSV, lowercased) -> Overpass tag filter
const POI_OVERPASS_TAGS = {
  "park": '["leisure"="park"]',
  "monument": '["historic"~"monument|memorial"]',
  "museum": '["tourism"="museum"]',
  "stadium/arena": '["leisure"="stadium"]',
  "golf course": '["leisure"="golf_course"]',
  "movie theater": '["amenity"="cinema"]',
  "hospital": '["amenity"="hospital"]',
  "library": '["amenity"="library"]',
  "embassy": '["office"="diplomatic"]',
  "university": '["amenity"="university"]',
  "high school": '["amenity"="school"]'
};

const ADMIN_DIVISION_URLS = {
  "1st admin. division": "https://opendata.dc.gov/api/download/v1/items/c5cd8b40fb784548a6680aead5f919ed/geojson?layers=53", // Wards
  "2nd admin. division": "https://opendata.dc.gov/api/download/v1/items/43abcd2b386345228114505b188d58f1/geojson?layers=54", // ANCs
  "3rd admin. division": "https://opendata.dc.gov/api/download/v1/items/f6c703ebe2534fc3800609a07bad8f5b/geojson?layers=17" // Neighborhood Clusters
};
const ADMIN_DIVISION_NAME_FIELD = {
  "1st admin. division": f => f.properties.NAME || f.properties.WARD_LABEL || `Ward ${f.properties.WARD || ""}`,
  "2nd admin. division": f => f.properties.NAME,
  "3rd admin. division": f => f.properties.NAME || f.properties.NBH_NAMES
};

// Fallback regions for when a saved/live location falls outside DC proper
// (i.e. in Virginia). Per user instruction: treat the VA side as three
// named regions — Rosslyn, Pentagon City, Crystal City — used as a stand-in
// "admin division" for ALL THREE levels (1st/2nd/3rd) since there's no
// official DC ward/ANC/cluster data out there. Boundaries are approximate
// (hand-drawn along Arlington, VA neighborhood lines near the Potomac),
// chosen at the developer's discretion per the user's request.
const VA_FALLBACK_REGIONS = turf.featureCollection([
  turf.polygon([[
    [-77.0815, 38.9020], [-77.0700, 38.9020], [-77.0680, 38.8975],
    [-77.0700, 38.8928], [-77.0815, 38.8928], [-77.0815, 38.9020]
  ]], { NAME: "Rosslyn" }),
  turf.polygon([[
    [-77.0720, 38.8690], [-77.0540, 38.8690], [-77.0540, 38.8580],
    [-77.0720, 38.8580], [-77.0720, 38.8690]
  ]], { NAME: "Pentagon City" }),
  turf.polygon([[
    [-77.0640, 38.8580], [-77.0460, 38.8580], [-77.0460, 38.8450],
    [-77.0640, 38.8450], [-77.0640, 38.8580]
  ]], { NAME: "Crystal City" })
]);

const poiCache = {};        // subject -> turf FeatureCollection of points
const adminCache = {};      // subject -> turf FeatureCollection of polygons
let dcBoundaryLineCache = null;
let riverLineCache = null;

async function fetchJSON(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Fetch failed (${res.status}): ${url}`);
  return res.json();
}

// Runs an Overpass query against several public mirrors in turn, retrying on
// 502/504/429 (the common "server overloaded" responses) with a short delay,
// before finally giving up. Fixes the intermittent "Fetch failed (502)"
// errors from the single default overpass-api.de endpoint.
async function fetchOverpass(query) {
  const encoded = encodeURIComponent(query);
  let lastErr = null;
  for (const base of OVERPASS_URLS) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(`${base}?data=${encoded}`);
        if (res.ok) return res.json();
        // Retryable server-busy codes: try again, then move to next mirror.
        if ([502, 503, 504, 429].includes(res.status)) {
          lastErr = new Error(`Fetch failed (${res.status}): ${base}`);
          await new Promise(r => setTimeout(r, 800 * (attempt + 1)));
          continue;
        }
        throw new Error(`Fetch failed (${res.status}): ${base}`);
      } catch (e) {
        lastErr = e;
        await new Promise(r => setTimeout(r, 500));
      }
    }
  }
  throw new Error(`Overpass is unavailable right now (tried ${OVERPASS_URLS.length} servers). ` +
    `Last error: ${lastErr ? lastErr.message : "unknown"}. Please try the question again in a moment.`);
}

function overpassBBoxFromBoundary() {
  if (!state.boundary) return null;
  const bbox = turf.bbox(state.boundary); // [minX,minY,maxX,maxY]
  return `${bbox[1]},${bbox[0]},${bbox[3]},${bbox[2]}`; // Overpass wants S,W,N,E
}

async function fetchPOIs(subject) {
  const key = subject.toLowerCase();
  if (poiCache[key]) return poiCache[key];
  const tag = POI_OVERPASS_TAGS[key];
  const bbox = overpassBBoxFromBoundary();
  if (!tag || !bbox) return null;
  const query = `[out:json][timeout:25];(node${tag}(${bbox});way${tag}(${bbox});relation${tag}(${bbox}););out center;`;
  const data = await fetchOverpass(query);
  const points = (data.elements || []).map(el => {
    const lat = el.lat ?? el.center?.lat;
    const lon = el.lon ?? el.center?.lon;
    if (lat == null || lon == null) return null;
    return turf.point([lon, lat], { name: el.tags?.name || subject, id: el.id });
  }).filter(Boolean);
  const fc = turf.featureCollection(points);
  // Clip to the actual play boundary so only in-play POIs count.
  const clipped = turf.featureCollection(points.filter(p => turf.booleanPointInPolygon(p, state.boundary)));
  poiCache[key] = clipped.features.length ? clipped : fc;
  return poiCache[key];
}

async function fetchAdminDivision(subject) {
  const key = subject.toLowerCase();
  if (adminCache[key]) return adminCache[key];
  const url = ADMIN_DIVISION_URLS[key];
  if (!url) return null;
  const geo = await fetchJSON(url);
  // Merge in the VA fallback regions (Rosslyn/Pentagon City/Crystal City) so
  // a location across the river still resolves to a named division instead
  // of throwing "outside the dataset". Applies to all three admin levels.
  geo.features = (geo.features || []).concat(VA_FALLBACK_REGIONS.features);
  adminCache[key] = geo;
  return geo;
}

async function fetchDcBoundaryLine() {
  if (dcBoundaryLineCache) return dcBoundaryLineCache;
  const data = await fetchJSON(`${NOMINATIM_URL}?q=${encodeURIComponent("District of Columbia, United States")}&polygon_geojson=1&format=json&limit=1`);
  const poly = data?.[0]?.geojson;
  if (!poly) return null;
  dcBoundaryLineCache = turf.polygonToLine(poly);
  return dcBoundaryLineCache;
}

async function fetchRiverLine() {
  if (riverLineCache) return riverLineCache;
  const bbox = overpassBBoxFromBoundary();
  if (!bbox) return null;
  const query = `[out:json][timeout:25];(way["waterway"="river"]["name"~"Potomac|Anacostia"](${bbox}););out geom;`;
  const data = await fetchOverpass(query);
  const lines = (data.elements || [])
    .filter(el => el.geometry)
    .map(el => turf.lineString(el.geometry.map(pt => [pt.lon, pt.lat])));
  if (!lines.length) return null;
  riverLineCache = turf.featureCollection(lines);
  return riverLineCache;
}

/* ---------------------- Voronoi partition (Matching/Tentacles) ------------- */
function voronoiCells(points, clipPolygon) {
  // points: array of [lng,lat]; returns array of {feature: turf polygon, index}
  // clipPolygon must be a valid Polygon/MultiPolygon — validate once up front
  // rather than letting a bad shape silently break every cell's intersect().
  const validClip = asValidPoly(clipPolygon, "voronoi clip region");
  const bbox = turf.bbox(validClip);
  const delaunay = d3.Delaunay.from(points);
  const voronoi = delaunay.voronoi([bbox[0], bbox[1], bbox[2], bbox[3]]);
  const cells = [];
  for (let i = 0; i < points.length; i++) {
    const cellPoly = voronoi.cellPolygon(i);
    if (!cellPoly) continue;
    try {
      const turfCell = turf.polygon([cellPoly]);
      const clipped = turf.intersect(turfCell, validClip);
      if (clipped) cells.push({ index: i, feature: clipped });
    } catch (e) { /* skip degenerate cells */ }
  }
  return cells;
}

function nearestIndex(points, lngLat) {
  let best = -1, bestDist = Infinity;
  points.forEach((p, i) => {
    const d = haversineMiles(lngLat[1], lngLat[0], p[1], p[0]);
    if (d < bestDist) { bestDist = d; best = i; }
  });
  return best;
}

/* -------------------- Distance-field grid (Measuring) ---------------------- */
// Approximates "closer to / further from nearest X" as a shaded region by
// sampling a grid of cells across the remaining zone.
function distanceFieldToPoints(lngLat, points) {
  let best = Infinity;
  points.forEach(p => { best = Math.min(best, haversineMiles(lngLat[1], lngLat[0], p[1], p[0])); });
  return best;
}
function distanceFieldToLine(lngLat, lineFeatureOrCollection) {
  const pt = turf.point(lngLat);
  if (lineFeatureOrCollection.type === "FeatureCollection") {
    let best = Infinity;
    lineFeatureOrCollection.features.forEach(f => {
      best = Math.min(best, turf.pointToLineDistance(pt, f, { units: "miles" }));
    });
    return best;
  }
  return turf.pointToLineDistance(pt, lineFeatureOrCollection, { units: "miles" });
}

function computeMeasuringMask(remainingPolygon, referencePointsOrLine, seekerDist, keepCloser, isLine) {
  remainingPolygon = asValidPoly(remainingPolygon, "measuring mask base zone");
  const grid = turf.pointGrid(turf.bbox(remainingPolygon), 0.12, { units: "miles", mask: remainingPolygon });
  const matching = grid.features.filter(pt => {
    const d = isLine
      ? distanceFieldToLine(pt.geometry.coordinates, referencePointsOrLine)
      : distanceFieldToPoints(pt.geometry.coordinates, referencePointsOrLine);
    return keepCloser ? d <= seekerDist : d > seekerDist;
  });
  if (!matching.length) return null;
  // Build small squares around each matching grid point and union them —
  // a lightweight way to turn sample points into a shaded polygon region.
  const cellSize = 0.12;
  const squares = matching.map(pt => {
    const [lng, lat] = pt.geometry.coordinates;
    const dLat = cellSize / 69; // ~miles per degree latitude
    const dLng = cellSize / (69 * Math.cos(lat * Math.PI / 180));
    return turf.polygon([[
      [lng - dLng, lat - dLat], [lng + dLng, lat - dLat],
      [lng + dLng, lat + dLat], [lng - dLng, lat + dLat],
      [lng - dLng, lat - dLat]
    ]]);
  });
  let union = squares[0];
  for (let i = 1; i < squares.length; i++) {
    try { union = turf.union(union, squares[i]); } catch (e) { /* skip bad geometry */ }
  }
  try { return turf.intersect(union, remainingPolygon); } catch (e) { return union; }
}

/* ------------------------------ Thermometer bisector ------------------------ */
function bisectByTwoPoints(polygon, p1LngLat, p2LngLat, keepCloserToP2) {
  polygon = asValidPoly(polygon, "thermometer base zone");
  const p1 = turf.point(p1LngLat), p2 = turf.point(p2LngLat);
  const mid = turf.midpoint(p1, p2);
  const bearing = turf.bearing(p1, p2);
  const farDist = 200; // miles — long enough to cross any realistic play area
  const perpA = turf.destination(mid, farDist, bearing + 90, { units: "miles" });
  const perpB = turf.destination(mid, farDist, bearing - 90, { units: "miles" });
  // Build a half-plane rectangle on the p2 side of the bisector line.
  const sideA = turf.destination(perpA, farDist, bearing, { units: "miles" });
  const sideB = turf.destination(perpB, farDist, bearing, { units: "miles" });
  const halfP2 = turf.polygon([[
    perpA.geometry.coordinates, perpB.geometry.coordinates,
    sideB.geometry.coordinates, sideA.geometry.coordinates,
    perpA.geometry.coordinates
  ]]);
  try {
    const p2Half = turf.intersect(polygon, halfP2);
    if (keepCloserToP2) return p2Half;
    return turf.difference(polygon, halfP2);
  } catch (e) {
    return polygon;
  }
}

/* -------------------------- Question type parsing --------------------------- */
function parseQuestion(q) {
  const t = q.text.trim();
  let m;
  if ((m = t.match(/^Is your nearest (.+?) the same as mine\?$/i))) {
    const subject = m[1].toLowerCase();
    if (subject.includes("admin")) return { type: "matching-admin", subject: m[1].toLowerCase() };
    if (subject.includes("transit line")) return { type: "matching-transitline", subject };
    if (subject.includes("station's name length")) return { type: "matching-namelen", subject };
    if (subject.includes("street") || subject.includes("path")) return { type: "manual", subject };
    if (POI_OVERPASS_TAGS[subject]) return { type: "matching-poi", subject };
    return { type: "manual", subject };
  }
  if ((m = t.match(/closer to or further from (?:a|an) (.+)$/i))) {
    const subject = m[1].toLowerCase().replace(/\.$/, "");
    if (subject.includes("state border")) return { type: "measuring-line", subject: "state border" };
    if (subject.includes("body of water")) return { type: "measuring-line", subject: "body of water" };
    if (subject.includes("coastline")) return { type: "measuring-line", subject: "body of water" }; // per user: treat same as water
    if (POI_OVERPASS_TAGS[subject]) return { type: "measuring-poi", subject };
    return { type: "manual", subject };
  }
  if ((m = t.match(/traveled\s+([\d/.]+)\s*Miles?\. Am I hotter or colder\?/i))) {
    return { type: "thermometer", distanceMi: fractionToNumber(m[1]) };
  }
  if ((m = t.match(/within\s+([\d/.]+)\s*miles? of me\?/i))) {
    return { type: "radar", distanceMi: fractionToNumber(m[1]) };
  }
  if ((m = t.match(/Of all the (.+?) within ([\d/.]+) mile of me, which are you closest to\?/i))) {
    return { type: "tentacles", subject: m[1].toLowerCase().replace(/s$/, ""), radiusMi: fractionToNumber(m[2]) };
  }
  if (q.category && q.category.toLowerCase() === "photos") return { type: "photo" };
  return { type: "manual" };
}

function fractionToNumber(str) {
  if (str.includes("/")) {
    const [a, b] = str.split("/").map(Number);
    return a / b;
  }
  return parseFloat(str);
}

/* ----------------------------- Compute + apply ------------------------------ */
// Answers are entered by the hiders. The seeker board applies map geometry
// only after the shared pendingQuestion has an answer.
let isApplyingAnswer = false;
let optionsLoadingId = null;

async function applyAnsweredQuestion(pending) {
  if (TEAM !== "seeker" || isApplyingAnswer || !pending || pending.status !== "answered") return;
  isApplyingAnswer = true;
  try {
    const question = state.questions.find(q => q.id === pending.questionId) ||
      { id: pending.questionId, text: pending.text, category: pending.category };
    const parsed = parseQuestion(question);
    const answer = pending.answer;
    const baseZone = asValidPoly(state.remainingZone || state.boundary, "play boundary / remaining zone");
    const seekerLoc = state.seekerLocation;
    let result = null;

    if (parsed.type === "radar") {
      if (!seekerLoc) throw new Error("Share seeker GPS before using Radar.");
      const circle = asValidPoly(turf.circle([seekerLoc.lng, seekerLoc.lat], parsed.distanceMi, { units: "miles" }), "radar circle");
      result = answer === "Yes" ? turf.intersect(baseZone, circle) : turf.difference(baseZone, circle);

    } else if (parsed.type === "matching-poi") {
      if (!seekerLoc) throw new Error("Share seeker GPS before using Matching questions.");
      const pois = await fetchPOIs(parsed.subject);
      if (!pois?.features?.length) throw new Error(`No "${parsed.subject}" locations were found in the play area.`);
      const pts = pois.features.map(f => f.geometry.coordinates);
      const seekerIdx = nearestIndex(pts, [seekerLoc.lng, seekerLoc.lat]);
      const cells = voronoiCells(pts, baseZone);
      const seekerCell = cells.find(c => c.index === seekerIdx)?.feature;
      result = answer === "Yes" && seekerCell
        ? turf.intersect(baseZone, asValidPoly(seekerCell, "nearest-location cell"))
        : (seekerCell ? turf.difference(baseZone, asValidPoly(seekerCell, "nearest-location cell")) : baseZone);

    } else if (parsed.type === "matching-admin") {
      if (!seekerLoc) throw new Error("Share seeker GPS before using Matching questions.");
      const geo = await fetchAdminDivision(parsed.subject);
      if (!geo) throw new Error(`No admin-division data for "${parsed.subject}".`);
      const seekerFeature = geo.features.find(f =>
        turf.booleanPointInPolygon(turf.point([seekerLoc.lng, seekerLoc.lat]), f));
      if (!seekerFeature) throw new Error("The seeker's location is outside the available admin-division data.");
      const division = asValidPoly(seekerFeature, "seeker's admin-division polygon");
      result = answer === "Yes" ? turf.intersect(baseZone, division) : turf.difference(baseZone, division);

    } else if (parsed.type === "matching-transitline" || parsed.type === "matching-namelen") {
      if (!seekerLoc) throw new Error("Share seeker GPS before using Matching questions.");
      if (!metroLoaded) await loadMetroOverlay();
      const stations = metroStationFeatures();
      if (!stations.length) throw new Error("Metro station data could not be loaded.");
      const groupKey = f => parsed.type === "matching-transitline"
        ? (f.properties.LINE || f.properties.NAME || "").toLowerCase()
        : String((f.properties.NAME || "").length);
      const seekerNearest = stations.reduce((best, f) => {
        const d = haversineMiles(seekerLoc.lat, seekerLoc.lng, f.geometry.coordinates[1], f.geometry.coordinates[0]);
        return !best || d < best.d ? { f, d } : best;
      }, null);
      const targetKey = groupKey(seekerNearest.f);
      const coords = stations.map(f => f.geometry.coordinates);
      const cells = voronoiCells(coords, baseZone).filter(c => groupKey(stations[c.index]) === targetKey);
      let union = cells[0]?.feature || null;
      for (let i = 1; i < cells.length; i++) {
        try { union = turf.union(asValidPoly(union, "matching station union"), asValidPoly(cells[i].feature, "station cell")); } catch (_) {}
      }
      const target = union ? turf.intersect(baseZone, asValidPoly(union, "matching group area")) : baseZone;
      result = answer === "Yes" ? target : turf.difference(baseZone, target);

    } else if (parsed.type === "measuring-poi" || parsed.type === "measuring-line") {
      if (!seekerLoc) throw new Error("Share seeker GPS before using Measuring questions.");
      const isLine = parsed.type === "measuring-line";
      const refData = isLine
        ? (parsed.subject === "state border" ? await fetchDcBoundaryLine() : await fetchRiverLine())
        : (await fetchPOIs(parsed.subject))?.features?.map(f => f.geometry.coordinates);
      if (!refData?.length) throw new Error(`Couldn't load reference data for "${parsed.subject}".`);
      const seekerDist = isLine
        ? distanceFieldToLine([seekerLoc.lng, seekerLoc.lat], refData)
        : distanceFieldToPoints([seekerLoc.lng, seekerLoc.lat], refData);
      result = computeMeasuringMask(baseZone, refData, seekerDist, answer === "Closer", isLine) || baseZone;

    } else if (parsed.type === "thermometer") {
      const th = pending.thermometer || state.thermometer || {};
      if (!th.startLoc || !th.endLoc) throw new Error("The seeker must finish the Thermometer travel distance before the map can update.");
      result = bisectByTwoPoints(baseZone,
        [th.startLoc.lng, th.startLoc.lat],
        [th.endLoc.lng, th.endLoc.lat],
        answer === "Warmer");

    } else if (parsed.type === "tentacles") {
      if (!seekerLoc) throw new Error("Share seeker GPS before using Tentacles.");
      const optionIndex = Number(answer);
      const option = pending.options?.[optionIndex];
      if (!option) throw new Error("The selected Tentacles location is no longer available.");
      const pois = await fetchPOIs(parsed.subject);
      const eligible = (pois?.features || []).filter(f =>
        haversineMiles(seekerLoc.lat, seekerLoc.lng, f.geometry.coordinates[1], f.geometry.coordinates[0]) <= parsed.radiusMi);
      if (!eligible.length) throw new Error("No eligible Tentacles locations remain.");
      const targetIdx = eligible.findIndex(f =>
        Math.abs(f.geometry.coordinates[0] - option.coordinates[0]) < 1e-7 &&
        Math.abs(f.geometry.coordinates[1] - option.coordinates[1]) < 1e-7);
      if (targetIdx < 0) throw new Error("The selected Tentacles location could not be matched to map data.");
      const circle = asValidPoly(turf.circle([seekerLoc.lng, seekerLoc.lat], parsed.radiusMi, { units: "miles" }), "tentacles radius");
      const clip = turf.intersect(baseZone, circle) || baseZone;
      const cells = voronoiCells(eligible.map(f => f.geometry.coordinates), asValidPoly(clip, "tentacles play area"));
      const cell = cells.find(c => c.index === targetIdx)?.feature;
      result = cell ? turf.intersect(baseZone, asValidPoly(cell, "tentacles answer cell")) : baseZone;
    }

    if (result) {
      state.remainingZone = result;
      try {
        state.eliminatedGeojson = turf.difference(asValidPoly(state.boundary, "boundary"), asValidPoly(result, "remaining zone"));
      } catch (_) { state.eliminatedGeojson = null; }
    }
    const q = state.questions.find(q => q.id === pending.questionId);
    if (q) q.used = true;
    state.pendingQuestion = null;
    if (parsed.type === "thermometer") {
      state.thermometer = { active: false, awaitingAnswer: false, distanceMi: null, startLoc: null, endLoc: null };
    }
    saveState(state);
    renderAll();
  } catch (e) {
    console.warn("Answer map update failed", e);
    addSystemMessage(`Answer recorded, but the map could not update: ${e.message}`);
    state.pendingQuestion = null;
    const q = state.questions.find(q => q.id === pending.questionId);
    if (q) q.used = true;
    saveState(state);
    renderAll();
  } finally {
    isApplyingAnswer = false;
  }
}

function renderActiveQuestion() {
  const panel = document.getElementById("active-question-panel");
  if (!panel) return;
  const text = document.getElementById("active-question-text");
  const controls = document.getElementById("active-question-controls");
  const pending = state.pendingQuestion;
  panel.style.display = pending && pending.status === "awaiting" ? "" : "none";
  controls.innerHTML = "";
  if (!pending || pending.status !== "awaiting") return;

  text.textContent = pending.text;
  const q = state.questions.find(q => q.id === pending.questionId) ||
    { text: pending.text, category: pending.category };
  const parsed = parseQuestion(q);
  let values = [];
  const category = (q.category || "").toLowerCase();
  const thermometerQuestion = parsed.type === "thermometer" || category === "thermometer";
  if (parsed.type === "matching-poi" || parsed.type.startsWith("matching-") ||
      category === "matching" || parsed.type === "radar") {
    values = ["Yes", "No"];
  } else if (parsed.type.startsWith("measuring-") || category === "measuring") {
    values = ["Closer", "Further"];
  } else if (thermometerQuestion) {
    values = ["Warmer", "Colder"];
  } else if (parsed.type === "tentacles") {
    if (!pending.optionsReady) {
      const wait = document.createElement("span");
      wait.className = "q-status-badge";
      wait.textContent = "Loading nearby locations…";
      controls.appendChild(wait);
      prepareTentaclesOptions(pending, parsed);
      return;
    }
    if (pending.optionsError || !pending.options?.length) {
      const msg = document.createElement("span");
      msg.className = "q-status-badge";
      msg.textContent = pending.optionsError || "No eligible nearby locations were found.";
      controls.appendChild(msg);
      return;
    }
    const select = document.createElement("select");
    select.id = "hider-answer-select";
    select.innerHTML = `<option value="">Choose the nearest eligible location…</option>` +
      pending.options.map((o, i) => `<option value="${i}">${escapeHtml(o.label)}</option>`).join("");
    controls.appendChild(select);
    values = null;
  } else if (parsed.type !== "photo") {
    const input = document.createElement("input");
    input.type = "text";
    input.id = "hider-free-answer";
    input.placeholder = "Type your truthful answer";
    controls.appendChild(input);
    values = null;
  } else {
    return;
  }

  if (thermometerQuestion && !state.thermometer?.awaitingAnswer) {
    const wait = document.createElement("span");
    wait.className = "q-status-badge";
    wait.textContent = "Waiting for seeker to finish the travel distance";
    controls.appendChild(wait);
    values = [];
  }
  (values || []).forEach(value => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = value;
    button.className = "primary";
    button.addEventListener("click", () => submitHiderAnswer(value));
    controls.appendChild(button);
  });
  const submit = document.createElement("button");
  submit.type = "button";
  submit.className = "primary";
  submit.textContent = "Submit answer";
  submit.addEventListener("click", () => {
    const select = document.getElementById("hider-answer-select");
    const input = document.getElementById("hider-free-answer");
    const value = select ? select.value : input?.value.trim();
    if (value === "" || value == null) return;
    submitHiderAnswer(value);
  });
  if (!values || parsed.type === "tentacles") controls.appendChild(submit);
}

async function prepareTentaclesOptions(pending, parsed) {
  if (optionsLoadingId === pending.id) return;
  optionsLoadingId = pending.id;
  try {
    const loc = state.seekerLocation;
    if (!loc) throw new Error("Seeker location is not shared.");
    const pois = await fetchPOIs(parsed.subject);
    const nearby = (pois?.features || []).filter(f =>
      haversineMiles(loc.lat, loc.lng, f.geometry.coordinates[1], f.geometry.coordinates[0]) <= parsed.radiusMi);
    const options = nearby.map(f => {
      const [lng, lat] = f.geometry.coordinates;
      const name = f.properties?.name || parsed.subject;
      return { label: `${name} (${lat.toFixed(5)}, ${lng.toFixed(5)})`, coordinates: [lng, lat] };
    });
    const current = state.pendingQuestion;
    if (!current || current.id !== pending.id || current.status !== "awaiting") return;
    current.options = options;
    current.optionsReady = true;
    if (!options.length) current.optionsError = "No eligible nearby locations were found.";
    saveState(state);
    renderActiveQuestion();
  } catch (e) {
    const current = state.pendingQuestion;
    if (current?.id === pending.id) {
      current.optionsReady = true;
      current.optionsError = `Choices could not be loaded: ${e.message}`;
      saveState(state);
      renderActiveQuestion();
    }
  } finally {
    optionsLoadingId = null;
  }
}

function submitHiderAnswer(answer) {
  const pending = state.pendingQuestion;
  if (TEAM !== "hider" || !pending || pending.status !== "awaiting") return;
  if (state.timer?.endsAt && Date.now() >= state.timer.endsAt) {
    expireQuestion();
    return;
  }
  const qCategory = (pending.category || "").toLowerCase();
  const isThermometer = parseQuestion({ text: pending.text, category: pending.category }).type === "thermometer" ||
    qCategory === "thermometer";
  if (isThermometer && !state.thermometer?.awaitingAnswer) return;
  pending.status = "answered";
  pending.answer = String(answer);
  const parsed = parseQuestion({ text: pending.text, category: pending.category });
  pending.answerLabel = parsed.type === "tentacles"
    ? (pending.options?.[Number(answer)]?.label || String(answer))
    : String(answer);
  pending.answeredAt = Date.now();
  pending.thermometer = state.thermometer ? JSON.parse(JSON.stringify(state.thermometer)) : null;
  state.timer = { running: false, endsAt: null, durationSec: 600, label: "Response Window" };
  addChatMessage("hider", `[Answer] ${pending.text} — ${pending.answerLabel || pending.answer}`);
  saveState(state);
  renderAll();
}

function expireQuestion() {
  if (!state.pendingQuestion || state.pendingQuestion.status !== "awaiting") return;
  const old = state.pendingQuestion;
  state.pendingQuestion = null;
  state.timer = { running: false, endsAt: null, durationSec: 600, label: "Response Window" };
  if (TEAM === "seeker") addSystemMessage(`Response window expired without an answer: "${old.text}". You can ask it again.`);
  else {
    saveState(state);
    renderAll();
  }
}

function metroStationFeatures() {
  if (!metroLayerGroup) return [];
  const out = [];
  metroLayerGroup.eachLayer(layer => {
    if (layer.feature && layer.feature.geometry?.type === "Point") out.push(layer.feature);
    if (layer.eachLayer) layer.eachLayer(sub => {
      if (sub.feature && sub.feature.geometry?.type === "Point") out.push(sub.feature);
    });
  });
  return out;
}

/* ---------------------------- Elimination render ---------------------------- */
let eliminationLayer = null;
function renderElimination() {
  if (eliminationLayer) { map.removeLayer(eliminationLayer); eliminationLayer = null; }
  // Per spec: shaded eliminated area is SEEKER-BOARD ONLY.
  if (TEAM !== "seeker" || !state.eliminatedGeojson) return;
  eliminationLayer = L.geoJSON(state.eliminatedGeojson, {
    style: { color: "#ff2e63", weight: 1, fillColor: "#ff2e63", fillOpacity: 0.28 }
  }).addTo(map);
}

/* ------------------------------ Thermometer flow ---------------------------- */
function renderThermometer() {
  const statusEl = document.getElementById("thermometer-status");
  if (!statusEl) return;
  const th = state.thermometer || {};
  if (th.active) statusEl.textContent = `Running — travel ${th.distanceMi}mi from start point...`;
  else if (th.awaitingAnswer) statusEl.textContent = "Distance reached — awaiting hider's answer...";
  else statusEl.textContent = "Not running.";
}

function beginThermometer(distanceMi) {
  if (!state.seekerLocation) {
    alert("Turn on GPS sharing first so your start point can be recorded.");
    return;
  }
  state.thermometer = { active: true, awaitingAnswer: false, distanceMi, startLoc: { ...state.seekerLocation }, endLoc: null };
  saveState(state);
  addSystemMessage(`Seeker began a Thermometer — must travel ${distanceMi} mi.`);
  renderThermometer();
}

// Called continuously (seeker board) whenever seekerLocation updates.
function checkThermometerProgress() {
  const th = state.thermometer;
  if (!th || !th.active || !state.seekerLocation) return;
  const d = haversineMiles(th.startLoc.lat, th.startLoc.lng, state.seekerLocation.lat, state.seekerLocation.lng);
  if (d >= th.distanceMi) {
    state.thermometer = { ...th, active: false, awaitingAnswer: true, endLoc: { ...state.seekerLocation } };
    saveState(state);
    addSystemMessage(`Seeker has traveled ${th.distanceMi} mi — waiting for the hider's answer.`);
    renderThermometer();
  }
}

/* ------------------------------ METRO OVERLAY ----------------------------- */
async function loadMetroOverlay() {
  if (metroLoaded) return;
  metroLoaded = true;
  try {
    const [linesRes, stationsRes] = await Promise.all([
      fetch(METRO_LINES_URL),
      fetch(METRO_STATIONS_URL)
    ]);
    const [linesGeo, stationsGeo] = await Promise.all([linesRes.json(), stationsRes.json()]);

    metroLayerGroup = L.layerGroup();

    L.geoJSON(linesGeo, {
      style: (feature) => {
        const lineName = (feature.properties.NAME || feature.properties.LINE || "").toLowerCase();
        const color = Object.keys(METRO_LINE_COLORS).find(c => lineName.includes(c));
        return { color: color ? METRO_LINE_COLORS[color] : "#888", weight: 4, opacity: 0.85 };
      }
    }).addTo(metroLayerGroup);

    L.geoJSON(stationsGeo, {
      pointToLayer: (feature, latlng) => L.circleMarker(latlng, {
        radius: 5,
        color: "#222",
        weight: 1,
        fillColor: "#fff",
        fillOpacity: 1
      }).bindPopup(`${feature.properties.NAME || "Metro Station"}`)
    }).addTo(metroLayerGroup);

  } catch (e) {
    console.warn("Metro overlay failed to load", e);
    addSystemMessage("Could not load DC Metro overlay (offline or source unavailable).");
    metroLoaded = false;
  }
}

async function setMetroOverlayVisible(visible) {
  if (visible) {
    await loadMetroOverlay();
    if (metroLayerGroup && !map.hasLayer(metroLayerGroup)) metroLayerGroup.addTo(map);
  } else if (metroLayerGroup && map.hasLayer(metroLayerGroup)) {
    map.removeLayer(metroLayerGroup);
  }
}

/* ------------------------------ INITIAL SETUP ----------------------------- */
document.addEventListener("DOMContentLoaded", () => {
  document.getElementById("team-badge").textContent = TEAM;
  document.body.classList.add(`team-${TEAM}`);
  document.documentElement.style.setProperty(
    "--accent",
    TEAM === "hider" ? "var(--accent-hider)" : "var(--accent-seeker)"
  );

  initMap();
  ensureBoundaryNormalized();
  renderAll();
  wireUpControls();
  startTimerLoop();
  initFirebaseIfConfigured();

  if (TEAM === "hider") {
    renderHiderLocation();
    map.on("click", (e) => {
      const pickMode = document.getElementById("hider-location-pick-mode");
      const measureMode = document.getElementById("hider-distance-measure-mode");

      if (pickMode?.checked) {
        saveHiderLocation(e.latlng.lat, e.latlng.lng);
        addSystemMessage(`Hider saved a new location (for distance questions).`);
        pickMode.checked = false;
        return;
      }

      if (measureMode?.checked) {
        const dist = computeDistanceToSaved(e.latlng.lat, e.latlng.lng);
        if (dist === null) {
          alert("Save a hiding location first.");
        } else {
          L.popup()
            .setLatLng(e.latlng)
            .setContent(`${dist.toFixed(2)} miles from your saved location`)
            .openOn(map);
        }
        measureMode.checked = false;
      }
    });
  }

  if (TEAM === "seeker") {
    map.on("click", (e) => {
      const pinMode = document.getElementById("seeker-location-pin-mode");
      if (pinMode?.checked) {
        setSeekerLocationManual(e.latlng.lat, e.latlng.lng);
        addSystemMessage(`Seeker set their location by clicking the map (testing mode).`);
      }
    });
  }

  const metroToggle = document.getElementById("metro-overlay-toggle");
  if (metroToggle) {
    metroToggle.addEventListener("change", (e) => setMetroOverlayVisible(e.target.checked));
  }

  if (channel) {
    channel.onmessage = (ev) => {
      if (!useFirebase && ev.data && ev.data.type === "state-update") {
        state = loadState();
        ensureBoundaryNormalized();
        renderAll();
      }
    };
  }

  // Fallback for browsers/contexts without BroadcastChannel: poll storage events
  // (only relevant when Firebase isn't configured — see saveState()).
  window.addEventListener("storage", (e) => {
    if (!useFirebase && e.key === STORAGE_KEY) {
      state = loadState();
      ensureBoundaryNormalized();
      renderAll();
    }
  });
});

function renderAll() {
  renderQuestions();
  renderChat();
  renderTimer();
  renderSeekerLocation();
  renderElimination();
  renderThermometer();
  if (state.boundary) drawBoundary(state.boundary);

  renderActiveQuestion();
  if (TEAM === "seeker") {
    checkThermometerProgress();
    if (state.pendingQuestion?.status === "answered") applyAnsweredQuestion(state.pendingQuestion);
  }
}

/* -------------------------------- MAP ------------------------------------ */
function initMap() {
  map = L.map("map", { zoomControl: true }).setView([40.7128, -74.006], 11);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: "&copy; OpenStreetMap contributors"
  }).addTo(map);
}

function drawBoundary(geojson) {
  if (boundaryLayer) {
    map.removeLayer(boundaryLayer);
  }
  try {
    boundaryLayer = L.geoJSON(geojson, {
      style: {
        color: TEAM === "hider" ? "#2ecc71" : "#e74c3c",
        weight: 3,
        fillOpacity: 0.07
      }
    }).addTo(map);
    map.fitBounds(boundaryLayer.getBounds(), { padding: [20, 20] });
  } catch (e) {
    alert("Could not parse that file as GeoJSON: " + e.message);
  }
}

// Turf's intersect/difference/circle math requires a SINGLE Polygon or
// MultiPolygon feature. Uploaded boundary files are commonly a
// FeatureCollection (sometimes with multiple polygons, or with non-polygon
// features mixed in), which breaks every elimination computation with
// "Input geometry is not a valid Polygon or MultiPolygon". This normalizes
// whatever shape was uploaded into one clean Polygon/MultiPolygon feature.
function normalizeBoundary(json) {
  let polys = [];
  const collect = (geom) => {
    if (!geom) return;
    if (geom.type === "Polygon" || geom.type === "MultiPolygon") polys.push(turf.feature(geom));
  };
  if (json.type === "FeatureCollection") {
    (json.features || []).forEach(f => collect(f.geometry));
  } else if (json.type === "Feature") {
    collect(json.geometry);
  } else if (json.type === "GeometryCollection") {
    (json.geometries || []).forEach(collect);
  } else {
    collect(json); // bare geometry object
  }
  if (!polys.length) throw new Error("No Polygon/MultiPolygon found in that file.");
  let merged = polys[0];
  for (let i = 1; i < polys.length; i++) {
    try { merged = turf.union(merged, polys[i]); } catch (e) { /* skip bad geometry */ }
  }
  return merged;
}

// Checks whether a stored boundary is already a clean Polygon/MultiPolygon
// Feature (what normalizeBoundary() produces) vs. something else (e.g. a
// raw FeatureCollection saved before the normalization fix existed).
function isValidPolyFeature(geom) {
  try {
    if (!geom) return false;
    const t = geom.type === "Feature" ? geom.geometry?.type : geom.type;
    return t === "Polygon" || t === "MultiPolygon";
  } catch (e) {
    return false;
  }
}

// Defensive, idempotent "make this a valid Polygon/MultiPolygon Feature or
// throw a CLEAR error" helper. Used right before every turf.intersect /
// turf.difference / turf.union call in the elimination engine below, not
// just on boundary upload — because ANY geometry feeding those calls
// (DC Open Data admin polygons, Voronoi cells, fallback regions, the
// play boundary itself) can independently come in malformed, and a single
// bad one breaks every question type that shares this code path. If a
// geometry truly can't be salvaged, the thrown message names WHICH input
// and WHAT type it actually was, instead of turf's generic error.
function asValidPoly(geom, label) {
  if (isValidPolyFeature(geom)) return geom.type === "Feature" ? geom : turf.feature(geom);
  try {
    return normalizeBoundary(geom);
  } catch (e) {
    const actualType = geom?.type || typeof geom;
    throw new Error(`"${label}" is not usable geometry (got ${actualType}). ${e.message}`);
  }
}

// Self-heals any OLD boundary already sitting in localStorage/Firebase from
// before the normalization fix (re-uploading app.js does NOT retroactively
// fix data already saved to storage — this does it automatically on load,
// with no need to re-upload the boundary file).
function ensureBoundaryNormalized() {
  let changed = false;

  if (state.boundary && !isValidPolyFeature(state.boundary)) {
    try {
      state.boundary = normalizeBoundary(state.boundary);
      console.info("Auto-fixed a stored boundary that wasn't a Polygon/MultiPolygon.");
    } catch (e) {
      console.warn("Could not auto-normalize stored boundary", e);
      state.boundary = null;
    }
    state.remainingZone = null;
    state.eliminatedGeojson = null;
    changed = true;
  }

  // IMPORTANT: remainingZone is a SEPARATE stored geometry (the running
  // "narrowed down" result of every answered question so far) that can
  // independently end up malformed — e.g. from a turf.intersect/union call
  // that produced a bad shape, or from state saved before this self-heal
  // existed. Every computation reads `state.remainingZone || state.boundary`
  // as its starting shape, so ONE bad remainingZone silently breaks EVERY
  // subsequent question (matching the "everything fails" symptom) — it's
  // not enough to only validate the boundary itself. Resetting it back to
  // the (now-valid) boundary is safe: worst case you lose the narrowing
  // from already-answered questions and need to re-ask them.
  if (state.remainingZone && !isValidPolyFeature(state.remainingZone)) {
    console.warn("Stored remainingZone wasn't a valid Polygon/MultiPolygon — resetting to the full boundary.");
    state.remainingZone = null;
    state.eliminatedGeojson = null;
    changed = true;
  }

  if (changed) saveState(state);
}

function handleBoundaryFile(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const json = JSON.parse(reader.result);
      const normalized = normalizeBoundary(json);
      state.boundary = normalized;
      state.remainingZone = null;
      state.eliminatedGeojson = null;
      saveState(state);
      drawBoundary(normalized);
      addSystemMessage(`${TEAM} loaded a new map boundary file.`);
    } catch (e) {
      alert("Invalid JSON/GeoJSON file: " + e.message);
    }
  };
  reader.readAsText(file);
}

/* ---------------------------- QUESTION BANK ------------------------------- */
// Which categories are collapsed is purely a local display preference (not
// shared game state) — persisted per-browser so it survives reloads but
// never syncs to the other team/device.
const COLLAPSED_CATS_KEY = `jetlag_collapsed_categories_${TEAM}`;
function loadCollapsedCats() {
  try {
    return new Set(JSON.parse(localStorage.getItem(COLLAPSED_CATS_KEY) || "[]"));
  } catch (e) {
    return new Set();
  }
}
function saveCollapsedCats(set) {
  localStorage.setItem(COLLAPSED_CATS_KEY, JSON.stringify([...set]));
}
let collapsedCategories = loadCollapsedCats();

function renderQuestions() {
  const container = document.getElementById("question-bank");
  container.innerHTML = "";

  if (state.questions.length === 0) {
    container.innerHTML = `<div class="empty-hint">
      No questions loaded yet. Use "Add Question" below, or Import a JSON list,
      once you've prepared your Jet Lag question set.
    </div>`;
    return;
  }

  const categories = {};
  state.questions.forEach(q => {
    const cat = q.category || "Uncategorized";
    (categories[cat] = categories[cat] || []).push(q);
  });

  Object.keys(categories).sort().forEach(cat => {
    const isCollapsed = collapsedCategories.has(cat);
    const catDiv = document.createElement("div");
    catDiv.className = "question-category" + (isCollapsed ? " collapsed" : "");
    const title = document.createElement("div");
    title.className = "question-category-title";
    title.innerHTML = `<span class="cat-toggle-arrow">${isCollapsed ? "&#9656;" : "&#9662;"}</span> ${escapeHtml(cat)} <span>${categories[cat].length}</span>`;
    title.addEventListener("click", () => {
      if (collapsedCategories.has(cat)) collapsedCategories.delete(cat);
      else collapsedCategories.add(cat);
      saveCollapsedCats(collapsedCategories);
      renderQuestions();
    });
    catDiv.appendChild(title);
    const list = document.createElement("div");
    list.className = "question-list";
    if (isCollapsed) list.style.display = "none";

    categories[cat].forEach(q => {
      const item = document.createElement("div");
      item.className = "question-item" + (q.used ? " used" : "");
      // Only the SEEKER can ask/toggle/delete questions — this is the seeker's
      // tool for interrogating the hider. The hider board shows the same list
      // read-only (so hiders can see what's in play) with no action buttons.
      const actions = TEAM === "seeker"
        ? `<div class="q-actions">
            <button data-action="ask" data-id="${q.id}" title="Ask and start the 10-minute response window" ${state.pendingQuestion ? "disabled" : ""}>Ask</button>
            <button data-action="toggle" data-id="${q.id}" title="Mark used/unused">${q.used ? "Undo" : "Used"}</button>
            <button data-action="delete" data-id="${q.id}" title="Delete">Delete</button>
          </div>`
        : `<div class="q-actions"><span class="q-status-badge">${q.used ? "Used" : "Available"}</span></div>`;
      item.innerHTML = `
        <div class="q-text">${escapeHtml(q.text)}</div>
        ${actions}`;
      list.appendChild(item);
    });

    catDiv.appendChild(list);
    container.appendChild(catDiv);
  });

  container.querySelectorAll("button[data-action]").forEach(btn => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.id;
      const action = btn.dataset.action;
      const q = state.questions.find(q => q.id === id);
      if (!q) return;

      if (action === "toggle") {
        q.used = !q.used;
      } else if (action === "delete") {
        if (state.pendingQuestion?.questionId === id) return;
        state.questions = state.questions.filter(q2 => q2.id !== id);
      } else if (action === "ask") {
        if (state.pendingQuestion) {
          addSystemMessage("A question is already awaiting the hiders' answer.");
          return;
        }
        const parsed = parseQuestion(q);
        if (parsed.type === "photo" || (q.category || "").toLowerCase() === "photos") {
          addSystemMessage("Photo questions are handled outside the board.");
          return;
        }
        const now = Date.now();
        let thermo = null;
        if (parsed.type === "thermometer") {
          const th = state.thermometer || {};
          thermo = { startLoc: th.startLoc || null, endLoc: th.endLoc || null };
        }
        state.pendingQuestion = {
          id: crypto.randomUUID(), questionId: q.id, text: q.text,
          category: q.category, type: parsed.type, status: "awaiting",
          askedAt: now, options: parsed.type === "tentacles" ? [] : undefined,
          thermometer: thermo
        };
        state.timer = { running: true, endsAt: now + 600 * 1000, durationSec: 600, label: "Response Window" };
        addChatMessage("seeker", `[Question] ${q.text}`);
        saveState(state);
        renderAll();
        return;
      }

      saveState(state);
      renderAll();
    });
  });
}

function addQuestion(text, category) {
  state.questions.push({
    id: crypto.randomUUID(),
    text: text.trim(),
    category: category.trim() || "Uncategorized",
    used: false
  });
  saveState(state);
  renderQuestions();
}

function importQuestionsJSON(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(reader.result);
      // Accepts either: [{text, category}] or {category: [text, text]}
      let imported = [];
      if (Array.isArray(data)) {
        imported = data.map(item => ({
          id: crypto.randomUUID(),
          text: typeof item === "string" ? item : item.text,
          category: typeof item === "string" ? "Imported" : (item.category || "Imported"),
          used: false
        }));
      } else if (typeof data === "object") {
        Object.entries(data).forEach(([cat, arr]) => {
          arr.forEach(text => imported.push({
            id: crypto.randomUUID(),
            text,
            category: cat,
            used: false
          }));
        });
      }
      state.questions = state.questions.concat(imported);
      saveState(state);
      renderQuestions();
    } catch (e) {
      alert("Invalid question JSON: " + e.message);
    }
  };
  reader.readAsText(file);
}

/* --------------------------------- CHAT ----------------------------------- */
function renderChat() {
  const container = document.getElementById("chat-messages");
  container.innerHTML = "";
  state.chat.forEach(m => {
    const div = document.createElement("div");
    div.className = `chat-msg from-${m.from}`;
    const time = new Date(m.ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    if (m.from === "system") {
      div.textContent = m.text;
    } else {
      div.innerHTML = `<span class="meta">${m.from.toUpperCase()} · ${time}</span>${escapeHtml(m.text)}`;
    }
    container.appendChild(div);
  });
  container.scrollTop = container.scrollHeight;
}

function addChatMessage(from, text) {
  state.chat.push({ id: crypto.randomUUID(), from, text, ts: Date.now() });
  saveState(state);
  renderChat();
}

function addSystemMessage(text) {
  addChatMessage("system", text);
}

/* -------------------------------- TIMER ------------------------------------ */
function renderTimer() {
  const el = document.getElementById("timer-display");
  const labelEl = document.getElementById("timer-label");
  if (!el || !labelEl) return;
  labelEl.textContent = state.timer?.label || "Response Window";
  if (!state.timer?.running || !state.timer.endsAt) {
    el.textContent = formatSeconds(state.timer?.durationSec || 600);
    return;
  }
  const remaining = Math.max(0, Math.ceil((state.timer.endsAt - Date.now()) / 1000));
  el.textContent = formatSeconds(remaining);
  if (remaining === 0 && state.timer.running && TEAM === "seeker") {
    if (state.pendingQuestion?.status === "awaiting") expireQuestion();
    else {
      state.timer = { running: false, endsAt: null, durationSec: 600, label: "Response Window" };
      saveState(state);
      renderTimer();
    }
  }
}

function formatSeconds(total) {
  const m = Math.floor(total / 60).toString().padStart(2, "0");
  const s = (total % 60).toString().padStart(2, "0");
  return `${m}:${s}`;
}

function startTimerLoop() {
  if (timerInterval) clearInterval(timerInterval);
  timerInterval = setInterval(() => {
    if (state.timer.running) renderTimer();
  }, 500);
}

/* ------------------------------- CONTROLS ---------------------------------- */
function wireUpControls() {
  // Boundary upload
  document.getElementById("boundary-file").addEventListener("change", (e) => {
    if (e.target.files[0]) handleBoundaryFile(e.target.files[0]);
  });

  // Add single question (seeker board only — these controls don't exist on hider.html)
  const addQuestionForm = document.getElementById("add-question-form");
  if (addQuestionForm) {
    addQuestionForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const text = document.getElementById("new-question-text").value;
      const category = document.getElementById("new-question-category").value;
      if (!text.trim()) return;
      addQuestion(text, category);
      e.target.reset();
    });
  }

  // Import question bank JSON (seeker board only)
  const importQuestionsFile = document.getElementById("import-questions-file");
  if (importQuestionsFile) {
    importQuestionsFile.addEventListener("change", (e) => {
      if (e.target.files[0]) importQuestionsJSON(e.target.files[0]);
      e.target.value = "";
    });
  }

  // Clear question bank (seeker board only)
  const clearQuestionsBtn = document.getElementById("clear-questions-btn");
  if (clearQuestionsBtn) {
    clearQuestionsBtn.addEventListener("click", () => {
      if (confirm("Clear the entire question bank?")) {
        state.questions = [];
        saveState(state);
        renderQuestions();
      }
    });
  }

  // Chat send
  document.getElementById("chat-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const input = document.getElementById("chat-input");
    if (!input.value.trim()) return;
    addChatMessage(TEAM, input.value.trim());
    input.value = "";
  });

  // The question flow owns the response timer.

  // Hider: use browser GPS to save location
  const gpsBtn = document.getElementById("hider-location-gps-btn");
  if (gpsBtn) {
    gpsBtn.addEventListener("click", () => {
      if (!navigator.geolocation) {
        alert("Geolocation isn't available in this browser.");
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          saveHiderLocation(pos.coords.latitude, pos.coords.longitude);
          map.setView([pos.coords.latitude, pos.coords.longitude], 15);
          addSystemMessage(`Hider saved a new location (for distance questions).`);
        },
        (err) => alert("Could not get your location: " + err.message)
      );
    });
  }

  // Hider: manual lat/lng entry
  const manualForm = document.getElementById("hider-location-manual-form");
  if (manualForm) {
    manualForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const lat = parseFloat(document.getElementById("hider-location-lat").value);
      const lng = parseFloat(document.getElementById("hider-location-lng").value);
      if (Number.isNaN(lat) || Number.isNaN(lng)) return;
      saveHiderLocation(lat, lng);
      map.setView([lat, lng], 15);
      addSystemMessage(`Hider saved a new location (for distance questions).`);
      manualForm.reset();
    });
  }

  // Seeker: toggle live GPS sharing (visible on both boards)
  const seekerGpsToggle = document.getElementById("seeker-location-gps-toggle");
  if (seekerGpsToggle) {
    seekerGpsToggle.addEventListener("click", () => {
      if (seekerWatchId === null) {
        startSeekerGPS();
        seekerGpsToggle.textContent = "Stop Sharing GPS";
        seekerGpsToggle.classList.add("active-gps");
        addSystemMessage("Seeker turned ON live GPS sharing.");
      } else {
        stopSeekerGPS();
        seekerGpsToggle.textContent = "Share My GPS";
        seekerGpsToggle.classList.remove("active-gps");
        addSystemMessage("Seeker turned OFF live GPS sharing.");
      }
    });
  }

  // Seeker: begin a Thermometer leg
  const thermoBtn = document.getElementById("thermometer-begin-btn");
  if (thermoBtn) {
    thermoBtn.addEventListener("click", () => {
      const dist = parseFloat(document.getElementById("thermometer-distance").value);
      beginThermometer(dist);
    });
  }

  // Reset whole game state
  document.getElementById("reset-game-btn").addEventListener("click", () => {
    if (confirm("Reset ALL game data (questions, chat, timer, map)? This cannot be undone.")) {
      if (seekerWatchId !== null) stopSeekerGPS();
      state = defaultState();
      saveState(state);
      renderAll();
      if (boundaryLayer) { map.removeLayer(boundaryLayer); boundaryLayer = null; }
    }
  });
}

/* -------------------------------- HELPERS ----------------------------------- */
function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}
