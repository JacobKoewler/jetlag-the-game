/* ======================================================================
   Firebase config — REQUIRED for cross-device sync (chat, questions,
   timer, and especially seeker GPS sharing between separate phones).

   Without this filled in, the game still works, but only within tabs on
   the SAME device/browser (useful for quick local testing).

   SETUP (free, ~10 minutes):
   1. Go to https://console.firebase.google.com and create a free project.
   2. In the project, click "Build > Realtime Database" > Create Database.
      - Start in TEST MODE for now (fine for a casual private game; anyone
        with your URL could read/write state, so don't use real secrets).
   3. In Project Settings > General > "Your apps", click the Web icon (</>)
      to register a web app. Copy the firebaseConfig object it gives you.
   4. Paste the values below, replacing the placeholders.
   5. Commit/upload this file to your repo alongside the others.

   That's it — hider.html and seeker.html already load this file and the
   Firebase SDK before app.js, and app.js auto-detects a valid config.
   ====================================================================== */

window.FIREBASE_CONFIG = {
  apiKey: "AIzaSyB67mlZv8xY6D0xEFB0llHU3xLoIDN02fY",
  authDomain: "jetlag-the-game-3caef.firebaseapp.com",
  databaseURL: "https://jetlag-the-game-3caef-default-rtdb.firebaseio.com",
  projectId: "jetlag-the-game-3caef",
  storageBucket: "jetlag-the-game-3caef.firebasestorage.app",
  messagingSenderId: "432058401436",
  appId: "1:432058401436:web:9393ac221ea2ee95776359"
};
