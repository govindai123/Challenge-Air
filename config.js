/**
 * Challenge Air Dashboard - Frontend configuration
 * ------------------------------------------------
 * 1) Deploy apps-script/Code.gs as a Google Apps Script Web App (see README.md).
 * 2) Paste the Web App URL below as API_BASE_URL.
 * 3) Paste the Google Sheet share/view URL as SHEET_URL (used for "Open Google Sheet" links).
 *
 * When API_BASE_URL is empty, the dashboard runs in DEMO MODE with sample data.
 */
window.APP_CONFIG = {
  // Example: "https://script.google.com/macros/s/AKfycb.../exec"
  API_BASE_URL: "https://script.google.com/macros/s/AKfycbxK3UXBX4aNfMRLTWon8yVPGSAhwPuKk_RRFeI3ytm1l33hCy4ToRmI64XmHUcsB-LlLg/exec",

  // Share link to the Google Sheet "Challenge Air.XLSX"
  SHEET_URL: "https://docs.google.com/spreadsheets/d/1447uALdcC3aiI-DKiDJ9PKLBvjbn1Mnv/edit",

  // Fixed link returned by "Copy shareable link" in the Work Stoppage tab.
  // Paste the exact link you have already shared (Google Sheet Work Stoppage tab or
  // GitHub Pages URL). Leave empty to use the Work Stoppage tab's Google Sheet link automatically.
  SHAREABLE_LINK: "",

  // Optional: tab/gid links (if you want "Open Sheet" to jump to a specific tab).
  // Leave empty to use SHEET_URL.
  SHEET_TABS: {
    WO: "",                    // e.g. ".../edit#gid=0"
    MAINTENANCE: "",
    MATERIAL: "",
    WORK_STOPPAGE: ""
  },

  // Aircraft master (used by the UI)
  AIRCRAFT: [
    { reg: "2TJEU", msn: "35160" },
    { reg: "2TJET", msn: "35157" }
  ],

  // One-time password for first admin login (demo mode uses this too).
  // In production this is enforced in apps-script/Code.gs as ONE_TIME_PASSWORD.
  DEMO_OTP: "8888",

  // Polling/refresh (ms). Set to 0 to disable auto-refresh.
  AUTO_REFRESH_MS: 30000
};
