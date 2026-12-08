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

function defaultState() {
  return {
    questions: [],          // {id, category, text, used}
    chat: [],                // {id, from, text, ts}
    timer: { running: false, endsAt: null, durationSec: 600, label: "Response Window" },
    boundary: null,          // raw GeoJSON object
    // Seeker GPS is intentionally part of the SHARED state (unlike hider
    // location) because it's meant to be visible on BOTH boards.
    seekerLocation: null,    // {lat, lng, updatedAt} or null when sharing is off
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

  const metroToggle = document.getElementById("metro-overlay-toggle");
  if (metroToggle) {
    metroToggle.addEventListener("change", (e) => setMetroOverlayVisible(e.target.checked));
  }

  if (channel) {
    channel.onmessage = (ev) => {
      if (!useFirebase && ev.data && ev.data.type === "state-update") {
        state = loadState();
        renderAll();
      }
    };
  }

  // Fallback for browsers/contexts without BroadcastChannel: poll storage events
  // (only relevant when Firebase isn't configured — see saveState()).
  window.addEventListener("storage", (e) => {
    if (!useFirebase && e.key === STORAGE_KEY) {
      state = loadState();
      renderAll();
    }
  });
});

function renderAll() {
  renderQuestions();
  renderChat();
  renderTimer();
  renderSeekerLocation();
  if (state.boundary) drawBoundary(state.boundary);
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

function handleBoundaryFile(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const json = JSON.parse(reader.result);
      state.boundary = json;
      saveState(state);
      drawBoundary(json);
      addSystemMessage(`${TEAM} loaded a new map boundary file.`);
    } catch (e) {
      alert("Invalid JSON/GeoJSON file: " + e.message);
    }
  };
  reader.readAsText(file);
}

/* ---------------------------- QUESTION BANK ------------------------------- */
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
    const catDiv = document.createElement("div");
    catDiv.className = "question-category";
    catDiv.innerHTML = `<div class="question-category-title">${escapeHtml(cat)} <span>${categories[cat].length}</span></div>`;
    const list = document.createElement("div");
    list.className = "question-list";

    categories[cat].forEach(q => {
      const item = document.createElement("div");
      item.className = "question-item" + (q.used ? " used" : "");
      item.innerHTML = `
        <div class="q-text">${escapeHtml(q.text)}</div>
        <div class="q-actions">
          <button data-action="ask" data-id="${q.id}" title="Send to chat">Ask</button>
          <button data-action="toggle" data-id="${q.id}" title="Mark used/unused">${q.used ? "Undo" : "Used"}</button>
          <button data-action="delete" data-id="${q.id}" title="Delete">Delete</button>
        </div>`;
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
        state.questions = state.questions.filter(q2 => q2.id !== id);
      } else if (action === "ask") {
        addChatMessage(TEAM, `[Question] ${q.text}`);
        q.used = true;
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
  labelEl.textContent = state.timer.label;

  if (!state.timer.running || !state.timer.endsAt) {
    el.textContent = formatSeconds(state.timer.durationSec);
    return;
  }
  const remaining = Math.max(0, Math.round((state.timer.endsAt - Date.now()) / 1000));
  el.textContent = formatSeconds(remaining);
  if (remaining === 0 && state.timer.running) {
    state.timer.running = false;
    saveState(state);
    addSystemMessage(`${state.timer.label} has ended.`);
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

  // Add single question
  document.getElementById("add-question-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const text = document.getElementById("new-question-text").value;
    const category = document.getElementById("new-question-category").value;
    if (!text.trim()) return;
    addQuestion(text, category);
    e.target.reset();
  });

  // Import question bank JSON
  document.getElementById("import-questions-file").addEventListener("change", (e) => {
    if (e.target.files[0]) importQuestionsJSON(e.target.files[0]);
    e.target.value = "";
  });

  // Clear question bank
  document.getElementById("clear-questions-btn").addEventListener("click", () => {
    if (confirm("Clear the entire question bank?")) {
      state.questions = [];
      saveState(state);
      renderQuestions();
    }
  });

  // Chat send
  document.getElementById("chat-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const input = document.getElementById("chat-input");
    if (!input.value.trim()) return;
    addChatMessage(TEAM, input.value.trim());
    input.value = "";
  });

  // Timer controls
  document.getElementById("timer-start-btn").addEventListener("click", () => {
    const mins = parseFloat(document.getElementById("timer-minutes").value) || 10;
    state.timer.durationSec = Math.round(mins * 60);
    state.timer.endsAt = Date.now() + state.timer.durationSec * 1000;
    state.timer.running = true;
    state.timer.label = document.getElementById("timer-label-input").value || "Response Window";
    saveState(state);
    addSystemMessage(`${state.timer.label} started: ${mins} min.`);
    renderTimer();
  });

  document.getElementById("timer-stop-btn").addEventListener("click", () => {
    state.timer.running = false;
    saveState(state);
    renderTimer();
  });

  document.getElementById("timer-reset-btn").addEventListener("click", () => {
    state.timer.running = false;
    state.timer.endsAt = null;
    saveState(state);
    renderTimer();
  });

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
