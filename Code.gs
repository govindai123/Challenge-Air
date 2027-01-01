/**
 * Challenge Air Dashboard - Google Apps Script backend
 * ----------------------------------------------------
 * Install:
 * 1. Open the Google Sheet "Challenge Air.XLSX"
 * 2. Extensions -> Apps Script
 * 3. Replace Code.gs with this file
 * 4. Set SPREADSHEET_ID below (or leave as '' to use the bound spreadsheet)
 * 5. Deploy -> New deployment -> Web app
 *    - Execute as: Me
 *    - Who has access: Anyone (or Anyone within your org)
 * 6. Copy the Web App URL into frontend config.js as API_BASE_URL
 *
 * Expected sheet tabs (create if missing; the script will create Work Stoppage):
 * - WO
 * - Maintenance
 * - Material Information
 *
 * NOTE: Column mappings are based on the dashboard spec. If your sheet columns differ,
 * adjust the COLUMN MAP section below.
 */

var API_VERSION = 'CA-API-4-DATEWISE-2'; // Unique marker so the frontend can verify the live deployment.
var SPREADSHEET_ID = '1447uALdcC3aiI-DKiDJ9PKLBvjbn1Mnv'; // Challenge Air.XLSX (works for bound or standalone scripts).
var ONE_TIME_PASSWORD = '8888'; // First-login OTP. Admin must change it on first login.
var USER_SAP_COL = 0; // 0 = auto-detect the "SAP No." column in the User tab by its header.
var TIMEZONE = Session.getScriptTimeZone() || 'Asia/Kolkata';

// Sheet/tab names (WO has a trailing space in the real Challenge Air.xlsx)
var TAB_WO = 'WO ';
var TAB_MAINT = 'Maintenance';
var TAB_MATERIAL = 'Material Information';
var TAB_STOPPAGE = 'Work Stoppage';
var TAB_DATEWISE = 'Date Wise Update';
var TAB_USER = 'User';
var USER_COL = {
  SAP: 0,  // auto-detected from a header containing "SAP" (override with USER_SAP_COL)
  NAME: 2, // fallback B - Name
  ROLE: 3  // fallback C - Role (admin / viewer)
};

// -------------------- Column maps (1-based) --------------------
// Aligned to the actual Challenge Air.xlsx on Desktop + the requested DRC columns.
var WO_COL = {
  SLNO: 1,         // A - Sl. No.
  AC: 2,           // B - A/C (2TJEU / 2TJET)
  DATE: 3,         // C - Date
  CUSTOMER_REF: 4, // D - Customer Req. No./ Ref.
  WP_NO: 5,        // E - AIESL WP no.
  WO_NO: 6,        // F - AIESL WO no. (system-generated: AIESL/WO/JEU-0001, AIESL/WO/JET-0001, ...)
  COUNT: 4,        // D - Customer Req. No./Ref. (spec: "count the number in D column")
  SUBJECT: 7,      // G - Subject
  ISSUE_DATE: 8,   // H - Issue Date
  START_DATE: 9,   // I - Actual work start Date
  PLANNED_END: 10, // J - Planned End Date
  END_DATE: 11     // K - Actual End Date (updated from Date Wise update when Closed)
};

// Aligned to the live "Maintenance" tab of Challenge Air.XLSX:
// A: A/C, B: Date Issue/reported, C: WO No., D: Status, E: DRC No., F: DRC Status,
// G: Description, H: Closing Date, I: Reason (Under Progress), J: Part required,
// K: Consumable Req., L: Remarks, M: Signed Off (User)
var MAINT_COL = {
  AC: 1,            // A - A/C
  DATE: 2,          // B - Date Issue/reported
  WO_NO: 3,         // C - WO No.
  STATUS: 4,        // D - Status
  DRC_NO: 5,        // E - DRC No.
  DRC_STATUS: 6,    // F - DRC Status
  DESCRIPTION: 7,   // G - Description
  CLOSING_DATE: 8,  // H - Closing Date
  REASON: 9,        // I - Reason (Under Progress)
  PART_REQ: 10,     // J - Part required
  CONSUMABLE_REQ: 11, // K - Consumable Req.
  REMARKS: 12,      // L - Remarks
  SIGNED_OFF: 13    // M - Signed Off (User)
};
var MAINT_HEADERS = [
  'A/C', 'Date Issue/reported', 'WO No.', 'Status', 'DRC No.', 'DRC Status',
  'Description', 'Closing Date', 'Reason (Under Progress)', 'Part required',
  'Consumable Req.', 'Remarks', 'Signed Off (User)'
];

var MATERIAL_COL = {
  SLNO: 1,             // A - Sl. No.
  DATE: 2,             // B - Date
  AC: 3,               // C - A/C
  WO_NO: 4,            // D - AIESL WO. No.
  CONSUMABLE_REQ: 5,   // E - Consumable Req
  QTY: 6,              // F - Qty
  CONSUMABLE_AVAIL: 7, // G - Availablity Status (consumable)
  CONSUMABLE_ORDER: 8, // H - Order Status (consumable)
  PART_REQ: 9,         // I - Parts Req.
  PART_AVAIL: 10,      // J - Availablity Status (part)
  PART_ORDER: 11,      // K - Order Status (part)
  ENTERED_BY: 12       // L - Entered By (added by dashboard)
};
var MATERIAL_HEADERS = [
  'Sl. No.', 'Date', 'A/C', 'AIESL WO. No.', 'Consumable Req', 'Qty',
  'Availablity Status', 'Order Status', 'Parts Req.',
  'Availablity Status', 'Order Status', 'Entered By'
];

// Date-wise maintenance updates (open WO / open DRC until closed)
var DATEWISE_HEADERS = [
  'Date', 'A/C', 'Type', 'WO No.', 'DRC No.', 'Item Description',
  'Maintenance Action', 'Status', 'Part Changed',
  'Removed P/N', 'Removed S/N', 'Installed P/N', 'Installed S/N',
  'Position/Location', 'Signed Off (User)', 'Updated At'
];

// -------------------- Web app entry points --------------------
function doGet(e) {
  try {
    var action = (e && e.parameter && e.parameter.action) || '';
    if (action === 'getAll') {
      var payload = getAllData_();
      payload.meta = getMeta_();
      return jsonOut({ ok: true, data: payload });
    }
    if (action === 'ping') {
      return jsonOut({ ok: true, apiVersion: API_VERSION, maintSchemaVersion: 2, dateWiseSchemaVersion: 1, message: 'Challenge Air dashboard API is running (' + API_VERSION + ').' });
    }
    return jsonOut({ ok: false, error: 'Unknown action. Use action=getAll.' });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err && err.message || err) });
  }
}

function doPost(e) {
  try {
    var body = {};
    if (e && e.postData && e.postData.contents) {
      body = JSON.parse(e.postData.contents);
    }
    var action = body.action || '';

    // ---- Admin-only login (SAP no. as user ID, OTP 8888 on first login) ----
    if (action === 'login') {
      var sap = normSap_(body.sapNo || body.userId || '');
      var password = String(body.password || body.pin || '').trim();
      if (!sap || !password) return jsonOut({ ok: false, error: 'Enter your SAP no. and password / one-time password.' });
      var u = findUserBySap_(sap);
      if (!u) return jsonOut({ ok: false, error: 'SAP no. not found in the "User" tab of the Google Sheet.' });
      if (u.role !== 'admin') return jsonOut({ ok: false, error: 'Admin access only. This SAP no. does not have the admin role.' });

      var stored = getPasswordHash_(sap);
      if (!stored) {
        // First login: one-time password must be changed before access is granted.
        if (password !== String(ONE_TIME_PASSWORD)) {
          return jsonOut({ ok: false, error: 'Invalid one-time password. Use ' + ONE_TIME_PASSWORD + ' on first login.' });
        }
        var otpToken = issueToken_(sap, 15, 'OTP');
        return jsonOut({
          ok: true,
          requirePasswordChange: true,
          otpToken: otpToken,
          sapNo: u.sapNo,
          name: u.name,
          role: u.role
        });
      }
      if (!verifyPassword_(sap, password)) {
        return jsonOut({ ok: false, error: 'Invalid password.' });
      }
      return jsonOut({
        ok: true,
        requirePasswordChange: false,
        token: issueToken_(sap, 720, 'AUTH'),
        sapNo: u.sapNo,
        name: u.name,
        role: u.role
      });
    }

    // Complete first-login password change using the OTP token.
    if (action === 'setPassword') {
      var sapNew = normSap_(body.sapNo || body.userId || '');
      var otpTokenIn = String(body.otpToken || '').trim();
      var newPwd = String(body.newPassword || '').trim();
      var tokenSap = readToken_(otpTokenIn, 'OTP');
      if (!tokenSap || normSap_(tokenSap) !== sapNew) {
        return jsonOut({ ok: false, error: 'Session expired. Sign in with the one-time password again.' });
      }
      if (newPwd.length < 6) return jsonOut({ ok: false, error: 'New password must be at least 6 characters.' });
      if (newPwd === String(ONE_TIME_PASSWORD)) return jsonOut({ ok: false, error: 'New password cannot be the one-time password.' });
      savePassword_(sapNew, newPwd);
      revokeToken_(otpTokenIn);
      var uNew = findUserBySap_(sapNew);
      return jsonOut({
        ok: true,
        token: issueToken_(sapNew, 720, 'AUTH'),
        sapNo: sapNew,
        name: uNew ? uNew.name : sapNew,
        role: 'admin'
      });
    }

    // Validate a stored admin session token (used on page reload).
    if (action === 'session') {
      var sessSap = readToken_(String(body.token || '').trim(), 'AUTH');
      if (!sessSap) return jsonOut({ ok: false, error: 'Session expired. Please sign in again.' });
      var su = findUserBySap_(sessSap);
      if (!su || su.role !== 'admin') return jsonOut({ ok: false, error: 'Admin access required.' });
      return jsonOut({ ok: true, sapNo: su.sapNo, name: su.name, role: su.role });
    }

    // Server-side admin check against the "User" tab + session token. Never trust the client role.
    var admin = requireAdmin_(body);
    var userId = admin.sapNo;

    if (action === 'addMaterial') {
      var rec = body.record || {};
      addMaterialRow_(rec, userId);
      // Also refresh work stoppage sheet
      rebuildWorkStoppageSheet_();
      return jsonOut({ ok: true });
    }

    if (action === 'addMaintenance' || action === 'updateMaintenance') {
      var recM = body.record || {};
      if (action === 'addMaintenance') {
        recM.rowNumber = 0; // a new entry never overwrites an explicit row by rowNumber
      } else if (!recM.rowNumber) {
        recM.rowNumber = body.rowNumber || 0;
      }
      var resM = saveMaintenanceEntry_(recM, userId);
      return jsonOut({ ok: true, maintSchemaVersion: 2, drcNo: resM.drcNo, rowNumber: resM.rowNumber, updated: resM.updated, created: resM.created });
    }

    // Update WO status (Maintenance column D) for a given A/C + WO No.
    if (action === 'updateWoStatus') {
      var updated = updateWoStatus_(body, userId);
      return jsonOut({ ok: true, updated: updated });
    }

    // Enter a new DRC record or update an existing DRC / maintenance row.
    if (action === 'saveDrc') {
      var drc = saveDrc_(body, userId);
      return jsonOut({ ok: true, drcNo: drc.drcNo, rowNumber: drc.rowNumber, created: drc.created });
    }

    if (action === 'saveDateWise') {
      var dw = saveDateWise_(body, userId);
      return jsonOut({ ok: true, rowNumber: dw.rowNumber, created: dw.created, updated: dw.updated, propagated: dw.propagated || null });
    }

    if (action === 'rebuildStoppage') {
      rebuildWorkStoppageSheet_();
      return jsonOut({ ok: true });
    }

    return jsonOut({ ok: false, error: 'Unknown action: ' + action });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err && err.message || err) });
  }
}

// -------------------- Helpers --------------------
function ss_() {
  if (SPREADSHEET_ID) return SpreadsheetApp.openById(SPREADSHEET_ID);
  var active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) return active;
  throw new Error('No spreadsheet bound. Set SPREADSHEET_ID.');
}

function sheet_(name) {
  var ss = ss_();
  var s = ss.getSheetByName(name);
  if (!s) {
    // Fallback for whitespace/case differences (e.g. "WO" vs "WO ")
    var sheets = ss.getSheets();
    for (var i = 0; i < sheets.length; i++) {
      if (norm_(sheets[i].getName()) === norm_(name)) { s = sheets[i]; break; }
    }
  }
  if (!s) throw new Error('Sheet tab not found: ' + name + '. Please create it or fix TAB names.');
  return s;
}

function ensureSheet_(name, headers) {
  var ss = ss_();
  var s = ss.getSheetByName(name);
  if (!s) {
    s = ss.insertSheet(name);
    if (headers && headers.length) {
      s.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
      s.setFrozenRows(1);
    }
  }
  return s;
}

function jsonOut(obj) {
  // Support both shapes: {ok:true,data:{...}} and flattened.
  var payload = obj;
  if (obj && obj.ok && obj.data && typeof obj.data === 'object' && !obj.wo) {
    // flatten for frontend convenience
    payload = { ok: true };
    Object.keys(obj.data).forEach(function (k) { payload[k] = obj.data[k]; });
  }
  return ContentService.createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

function val_(row, col1) {
  if (!col1 || col1 < 1) return '';
  return row[col1 - 1];
}

function str_(v) {
  if (v === null || v === undefined) return '';
  if (Object.prototype.toString.call(v) === '[object Date]') {
    return Utilities.formatDate(v, TIMEZONE, 'yyyy-MM-dd');
  }
  return String(v).trim();
}

function norm_(v) { return str_(v).toLowerCase(); }

function dataRows_(name) {
  var sh = sheet_(name);
  var last = sh.getLastRow();
  var lastCol = sh.getLastColumn();
  if (last < 2 || lastCol < 1) return [];
  return sh.getRange(2, 1, last - 1, lastCol).getValues();
}
function getMeta_() {
  var ss = ss_();
  var url = ss.getUrl();
  var tabKeys = [
    [TAB_WO, 'WO'],
    [TAB_MAINT, 'MAINTENANCE'],
    [TAB_MATERIAL, 'MATERIAL'],
    [TAB_STOPPAGE, 'WORK_STOPPAGE'],
    [TAB_DATEWISE, 'DATEWISE']
  ];
  var tabs = {};
  tabKeys.forEach(function (pair) {
    var sh = ss.getSheetByName(pair[0]);
    if (sh) tabs[pair[1]] = url + '#gid=' + sh.getSheetId();
  });
  return { spreadsheetUrl: url, tabs: tabs };
}

function getAllData_() {
  upgradeMaintenanceHeaders_();
  return {
    apiVersion: API_VERSION,
    maintSchemaVersion: 2,
    wo: getWo_(),
    maintenance: getMaintenance_(),
    material: getMaterial_(),
    stoppage: getWorkStoppage_(),
    dateWise: getDateWise_()
  };
}

/**
 * System-generated AIESL WO number:
 * AIESL/WO/JEU-0001, AIESL/WO/JET-0001, ... (sequence starts at 0001 per A/C).
 * "JEU"/"JET" is derived from the A/C registration (2TJEU -> JEU, 2TJET -> JET).
 */
function woCodeForAc_(ac) {
  var s = str_(ac).toUpperCase();
  var tail = s.replace(/^2T/, '').replace(/[^A-Z]/g, '');
  return tail.slice(0, 3) || 'WO';
}

function systemWoNo_(ac, seq) {
  return 'AIESL/WO/' + woCodeForAc_(ac) + '-' + ('000' + Number(seq)).slice(-4);
}

function woSeqFromRaw_(rawWoNo) {
  var m = String(rawWoNo || '').trim().match(/(\d+)\s*$/);
  if (!m) return 0;
  var n = parseInt(m[1], 10);
  return isNaN(n) ? 0 : n;
}

function getWo_() {
  var rows = safeDataRows_(TAB_WO);
  var maxSeq = {}; // per A/C sequence counter, starting at 0001
  return rows.map(function (r) {
    var ac = str_(val_(r, WO_COL.AC));
    var rawWoNo = str_(val_(r, WO_COL.WO_NO));
    var key = norm_(ac) || '__none__';
    var seq = Math.max(Number(maxSeq[key] || 0) + 1, woSeqFromRaw_(rawWoNo));
    maxSeq[key] = seq;
    var sysWoNo = ac ? systemWoNo_(ac, seq) : rawWoNo;
    return {
      ac: ac,
      woNo: sysWoNo,
      rawWoNo: rawWoNo,
      count: val_(r, WO_COL.COUNT),
      ref: sysWoNo,
      slNo: val_(r, WO_COL.SLNO),
      date: str_(val_(r, WO_COL.DATE)),
      customerRef: str_(val_(r, WO_COL.CUSTOMER_REF)),
      wpNo: str_(val_(r, WO_COL.WP_NO)),
      subject: str_(val_(r, WO_COL.SUBJECT)),
      issueDate: str_(val_(r, WO_COL.ISSUE_DATE)),
      startDate: str_(val_(r, WO_COL.START_DATE)),
      actualEndDate: str_(val_(r, WO_COL.END_DATE))
    };
  }).filter(function (r) { return r.ac || r.woNo; });
}

function getMaintenance_() {
  var rows = safeDataRows_(TAB_MAINT);
  return rows.map(function (r, i) {
    return {
      ac: str_(val_(r, MAINT_COL.AC)),
      woNo: str_(val_(r, MAINT_COL.WO_NO)),
      description: str_(val_(r, MAINT_COL.DESCRIPTION)),
      status: str_(val_(r, MAINT_COL.STATUS)),
      date: str_(val_(r, MAINT_COL.DATE)),
      drcNo: str_(val_(r, MAINT_COL.DRC_NO)),
      drcStatus: str_(val_(r, MAINT_COL.DRC_STATUS)),
      reason: str_(val_(r, MAINT_COL.REASON)),
      closingDate: str_(val_(r, MAINT_COL.CLOSING_DATE)),
      remarks: str_(val_(r, MAINT_COL.REMARKS)),
      signedOff: str_(val_(r, MAINT_COL.SIGNED_OFF)),
      rowNumber: i + 2 // 1-based Google Sheet row number, used for admin inline updates
    };
  }).filter(function (r) { return r.ac || r.woNo || r.drcNo; });
}

function getMaterial_() {
  var rows = safeDataRows_(TAB_MATERIAL);
  return rows.map(function (r) {
    return {
      date: str_(val_(r, MATERIAL_COL.DATE)),
      woNo: str_(val_(r, MATERIAL_COL.WO_NO)),
      ac: str_(val_(r, MATERIAL_COL.AC)),
      consumableReq: str_(val_(r, MATERIAL_COL.CONSUMABLE_REQ)),
      qty: str_(val_(r, MATERIAL_COL.QTY)),
      consumableAvail: str_(val_(r, MATERIAL_COL.CONSUMABLE_AVAIL)),
      consumableOrder: str_(val_(r, MATERIAL_COL.CONSUMABLE_ORDER)),
      partReq: str_(val_(r, MATERIAL_COL.PART_REQ)),
      partAvail: str_(val_(r, MATERIAL_COL.PART_AVAIL)),
      partOrder: str_(val_(r, MATERIAL_COL.PART_ORDER))
    };
  }).filter(function (r) { return r.ac || r.woNo || r.consumableReq || r.partReq; });
}

function safeDataRows_(name) {
  try { return dataRows_(name); }
  catch (e) { return []; }
}

// -------------------- Users / Roles / Auth (from "User" tab) --------------------
function normSap_(v) {
  return str_(v).replace(/[\s\-_]/g, '').toUpperCase();
}

function findHeaderCol_(headers, keys) {
  for (var i = 0; i < headers.length; i++) {
    var h = norm_(headers[i]).replace(/[\s\-_.]/g, '');
    for (var j = 0; j < keys.length; j++) {
      if (h === keys[j]) return i + 1;
    }
  }
  for (var a = 0; a < headers.length; a++) {
    var ha = norm_(headers[a]).replace(/[\s\-_.]/g, '');
    for (var b = 0; b < keys.length; b++) {
      if (ha.indexOf(keys[b]) !== -1) return a + 1;
    }
  }
  return 0;
}

function userColumns_() {
  var sh = sheet_(TAB_USER);
  var headers = sh.getLastRow() > 0 ?
    sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(str_) : [];
  var sap = USER_SAP_COL > 0 ? USER_SAP_COL :
    findHeaderCol_(headers, ['sapno', 'sapnumber', 'sapid', 'sap', 'employeeid', 'empid', 'userid']);
  var name = findHeaderCol_(headers, ['name', 'username', 'employeename']) || USER_COL.NAME;
  var role = findHeaderCol_(headers, ['role', 'userrole', 'access']) || USER_COL.ROLE;
  if (!sap) {
    // Fallback: first column (other than Name/Role) holding 6+ digit SAP numbers.
    var rows = safeDataRows_(TAB_USER);
    for (var c = 1; c <= sh.getLastColumn(); c++) {
      if (c === name || c === role) continue;
      var found = rows.some(function (r) { return str_(val_(r, c)).replace(/[^0-9]/g, '').length >= 6; });
      if (found) { sap = c; break; }
    }
  }
  return { SAP: sap, NAME: name, ROLE: role };
}

function findUserBySap_(sapNo) {
  var cols = userColumns_();
  if (!cols.SAP) {
    throw new Error('No "SAP No." column found in the "User" tab. Add a column named "SAP No." or set USER_SAP_COL in Code.gs.');
  }
  var target = normSap_(sapNo);
  var rows = safeDataRows_(TAB_USER);
  for (var i = 0; i < rows.length; i++) {
    var s = normSap_(val_(rows[i], cols.SAP));
    if (s && s === target) {
      return {
        sapNo: s,
        name: str_(val_(rows[i], cols.NAME)),
        role: norm_(str_(val_(rows[i], cols.ROLE)))
      };
    }
  }
  return null;
}

function requireAdmin_(body) {
  var sap = readToken_(String(body && body.token || '').trim(), 'AUTH');
  if (!sap) throw new Error('Admin login required. Please sign in again.');
  var user = findUserBySap_(sap);
  if (!user) throw new Error('SAP no. not found in the "User" tab.');
  if (user.role !== 'admin') throw new Error('Viewer role is read-only. Admin access required to save records.');
  return user;
}

// Passwords are stored as salted SHA-256 hashes in Script Properties (not in the sheet).
function propKey_(suffix) { return 'CA_' + suffix; }
function pwdKey_(sap) { return propKey_('PWD_' + normSap_(sap).replace(/[^A-Z0-9]/g, '_')); }

function getPasswordHash_(sap) {
  return PropertiesService.getScriptProperties().getProperty(pwdKey_(sap)) || '';
}

function savePassword_(sap, password) {
  var salt = Utilities.getUuid().replace(/-/g, '');
  var hash = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + '::' + password, Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
  PropertiesService.getScriptProperties().setProperty(pwdKey_(sap), salt + ':' + hash);
}

function verifyPassword_(sap, password) {
  var stored = getPasswordHash_(sap);
  if (!stored) return false;
  var parts = stored.split(':');
  if (parts.length !== 2) return false;
  var hash = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, parts[0] + '::' + password, Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
  return hash === parts[1];
}

function tokenKey_(token) { return propKey_('TOK_' + String(token).replace(/[^A-Za-z0-9_]/g, '')); }

function issueToken_(sap, minutes, prefix) {
  var token = prefix + '_' + Utilities.getUuid().replace(/-/g, '');
  var expiry = new Date().getTime() + minutes * 60 * 1000;
  PropertiesService.getScriptProperties().setProperty(tokenKey_(token), normSap_(sap) + '|' + expiry);
  return token;
}

function readToken_(token, prefix) {
  if (!token || prefix && token.indexOf(prefix + '_') !== 0) return '';
  var raw = PropertiesService.getScriptProperties().getProperty(tokenKey_(token)) || '';
  if (!raw) return '';
  var parts = raw.split('|');
  if (parts.length !== 2 || Number(parts[1]) < new Date().getTime()) {
    revokeToken_(token);
    return '';
  }
  return parts[0];
}

function revokeToken_(token) {
  PropertiesService.getScriptProperties().deleteProperty(tokenKey_(token));
}

// -------------------- Writes --------------------
/**
 * The Desktop Challenge Air.xlsx Maintenance tab initially has only 7 columns
 * (SL. No, Date, A/C, WO No., Status, Part required, Consumable Req.) and no DRC columns.
 * Upgrade it once to the dashboard schema (status in D, DRC No. in F, DRC Status in G,
 * Signed Off in L), preserving any existing data rows.
 */
function upgradeMaintenanceHeaders_() {
  var sh = sheet_(TAB_MAINT);
  var lastCol = sh.getLastColumn();
  var headers = lastCol > 0 ? sh.getRange(1, 1, 1, lastCol).getValues()[0].map(str_) : [];
  var joined = headers.join(' ').toLowerCase();
  if (joined.indexOf('date issue') !== -1 && joined.indexOf('closing date') !== -1 &&
      joined.indexOf('description') !== -1 && joined.indexOf('signed off') !== -1) return; // already in live schema

  var oldRows = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, lastCol).getValues() : [];
  var mapped = oldRows.map(function (r) {
    var nr = new Array(MAINT_HEADERS.length);
    for (var i = 0; i < nr.length; i++) nr[i] = '';
    nr[MAINT_COL.AC - 1] = str_(val_(r, 3));         // old C = A/C
    nr[MAINT_COL.WO_NO - 1] = str_(val_(r, 4));      // old D = WO No.
    nr[MAINT_COL.STATUS - 1] = str_(val_(r, 5));     // old E = Status
    nr[MAINT_COL.DATE - 1] = str_(val_(r, 2));       // old B = Date
    nr[MAINT_COL.PART_REQ - 1] = str_(val_(r, 6));   // old F = Part required -> J
    nr[MAINT_COL.CONSUMABLE_REQ - 1] = str_(val_(r, 7)); // old G = Consumable Req. -> K
    return nr;
  });

  sh.clearContents();
  sh.getRange(1, 1, 1, MAINT_HEADERS.length).setValues([MAINT_HEADERS]).setFontWeight('bold');
  sh.setFrozenRows(1);
  if (mapped.length) {
    sh.getRange(2, 1, mapped.length, MAINT_HEADERS.length).setValues(mapped);
  }
}

function addMaterialRow_(rec, userId) {
  var sh = sheet_(TAB_MATERIAL);
  ensureHeader_(sh, MATERIAL_HEADERS);
  var row = [];
  var slNo = Math.max(0, sh.getLastRow() - 1) + 1;
  row[MATERIAL_COL.SLNO - 1] = slNo;
  row[MATERIAL_COL.DATE - 1] = rec.date || '';
  row[MATERIAL_COL.AC - 1] = rec.ac || '';
  row[MATERIAL_COL.WO_NO - 1] = rec.woNo || '';
  row[MATERIAL_COL.CONSUMABLE_REQ - 1] = rec.consumableReq || '';
  row[MATERIAL_COL.QTY - 1] = rec.qty || '';
  row[MATERIAL_COL.CONSUMABLE_AVAIL - 1] = rec.consumableAvail || '';
  row[MATERIAL_COL.CONSUMABLE_ORDER - 1] = rec.consumableOrder || '';
  row[MATERIAL_COL.PART_REQ - 1] = rec.partReq || '';
  row[MATERIAL_COL.PART_AVAIL - 1] = rec.partAvail || '';
  row[MATERIAL_COL.PART_ORDER - 1] = rec.partOrder || '';
  row[MATERIAL_COL.ENTERED_BY - 1] = userId || '';
  sh.appendRow(padRow_(row, Math.max(sh.getLastColumn(), MATERIAL_HEADERS.length)));
}

function addMaintenanceRow_(rec, userId) {
  var sh = sheet_(TAB_MAINT);
  upgradeMaintenanceHeaders_();

  var type = String(rec.entryType || '').toUpperCase();
  var isDrc = type === 'DRC' || (!type && !!(str_(rec.drcStatus) || str_(rec.drcNo)));
  var description = str_(rec.description || '');
  var drcNo = '';
  var drcStatus = '';
  var woStatus = '';

  if (isDrc) {
    if (!description) throw new Error('DRC Description is required. A DRC without description is not counted.');
    drcStatus = str_(rec.drcStatus || '');
    if (!drcStatus) throw new Error('DRC Status is required for a DRC entry.');
    drcNo = nextDrcNo_(str_(rec.ac || '')); // always server-assigned unique number on append
  } else {
    woStatus = str_(rec.status || '');
  }

  var row = [];
  row[MAINT_COL.AC - 1] = rec.ac || '';
  row[MAINT_COL.WO_NO - 1] = isDrc ? '' : (rec.woNo || ''); // DRC rows never write WO No.
  row[MAINT_COL.DESCRIPTION - 1] = description;
  row[MAINT_COL.STATUS - 1] = woStatus; // never set WO status on a DRC row
  row[MAINT_COL.DATE - 1] = rec.date || '';
  row[MAINT_COL.DRC_NO - 1] = drcNo;     // never set DRC fields on a WO row
  row[MAINT_COL.DRC_STATUS - 1] = drcStatus;
  row[MAINT_COL.REASON - 1] = rec.reason || '';
  row[MAINT_COL.CLOSING_DATE - 1] = rec.closingDate || '';
  row[MAINT_COL.SIGNED_OFF - 1] = userId || rec.signedOff || '';
  sh.appendRow(padRow_(row, Math.max(sh.getLastColumn(), MAINT_HEADERS.length)));
  return drcNo;
}

function isoNow_() {
  return Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd');
}

function setMaintCells_(sh, rowNum, fields) {
  var map = {
    ac: MAINT_COL.AC, woNo: MAINT_COL.WO_NO, description: MAINT_COL.DESCRIPTION,
    status: MAINT_COL.STATUS, date: MAINT_COL.DATE,
    drcNo: MAINT_COL.DRC_NO, drcStatus: MAINT_COL.DRC_STATUS,
    reason: MAINT_COL.REASON, closingDate: MAINT_COL.CLOSING_DATE,
    signedOff: MAINT_COL.SIGNED_OFF
  };
  Object.keys(fields).forEach(function (k) {
    if (map[k] && fields[k] !== undefined) sh.getRange(rowNum, map[k]).setValue(fields[k]);
  });
}

function maintRowHasDrc_(rowVals) {
  return !!(str_(val_(rowVals, MAINT_COL.DRC_NO)) || str_(val_(rowVals, MAINT_COL.DRC_STATUS)));
}

/**
 * Single maintenance window entry: updates EITHER a Work Order OR a DRC, never both.
 * - WO entry: writes WO status/description/dates/reason only (never touches DRC columns).
 * - DRC entry: writes DRC status/description/dates/reason only (never touches WO Status col D).
 *   DRC description is mandatory; a DRC without description is never saved/counted as a DRC.
 */
function saveMaintenanceEntry_(rec, sap) {
  upgradeMaintenanceHeaders_();
  var sh = sheet_(TAB_MAINT);
  var type = String(rec.entryType || '').toUpperCase() === 'DRC' ? 'DRC' : 'WO';
  var ac = str_(rec.ac || '');
  var woNo = str_(rec.woNo || '');
  var description = str_(rec.description || '');
  var reason = str_(rec.reason || '');
  // Back-dated entries are allowed: issue/reported date and closing date are stored exactly
  // as supplied by the admin (no "not in the future"/"not in the past" restriction).
  var date = str_(rec.date || '');
  var closingDate = str_(rec.closingDate || '');
  var rowNumber = Number(rec.rowNumber || 0);

  if (!ac || !date) throw new Error('A/C and Date of Issue/Reported are required.');

  var all = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, MAINT_HEADERS.length).getValues() : [];

  if (type === 'DRC') {
    var drcStatus = str_(rec.drcStatus || '');
    if (!drcStatus) throw new Error('DRC Status is required for a DRC entry.');
    if (!description) throw new Error('DRC Description is required. Without it, the entry is not counted as a DRC.');
    if (norm_(drcStatus) === 'under progress' && !reason) throw new Error('Please enter a reason for "Under Progress".');

    // Only an explicit row edit updates an existing DRC row. Never match by preview drcNo
    // on addMaintenance, and never touch a pure WO row from a DRC entry.
    var targetD = 0;
    if (rowNumber >= 2 && rowNumber <= sh.getLastRow() && maintRowHasDrc_(sh.getRange(rowNumber, 1, 1, MAINT_HEADERS.length).getValues()[0])) {
      targetD = rowNumber;
    }

    if (targetD) {
      // Update DRC fields on this DRC row ONLY. Never touch WO No. (col C) or WO Status (col D).
      var fieldsD = {
        ac: ac,
        drcNo: str_(sh.getRange(targetD, MAINT_COL.DRC_NO).getValue()) || nextDrcNo_(ac),
        drcStatus: drcStatus, description: description, reason: reason,
        date: date, closingDate: closingDate, signedOff: sap
      };
      setMaintCells_(sh, targetD, fieldsD);
      return { drcNo: fieldsD.drcNo, rowNumber: targetD, updated: 1, created: false };
    }

    // New standalone DRC row: WO No. (col C) and WO Status (col D) are left blank.
    addMaintenanceRow_({
      entryType: 'DRC', ac: ac, woNo: '', status: '', date: date,
      drcNo: '', drcStatus: drcStatus, reason: reason,
      description: description, closingDate: closingDate
    }, sap);
    var newRowNum = sh.getLastRow();
    return { drcNo: str_(sh.getRange(newRowNum, MAINT_COL.DRC_NO).getValue()), rowNumber: newRowNum, updated: 0, created: true };
  }

  // ---- WO entry: never touches DRC columns (E/F) or DRC rows ----
  if (!woNo) throw new Error('WO No. is required for a work order entry.');
  var woStatus = str_(rec.status || rec.woStatus || '');
  if (!woStatus) throw new Error('WO Status is required for a work order entry.');
  if (norm_(woStatus) === 'under progress' && !reason) throw new Error('Please enter a reason for "Under Progress".');

  var updatedW = 0;
  var lastRowW = 0;
  for (var w = 0; w < all.length; w++) {
    var rNum = w + 2;
    if (maintRowHasDrc_(all[w])) continue; // never update a DRC row from a WO entry
    var matchRow;
    if (rowNumber >= 2) {
      matchRow = (rNum === rowNumber); // row Edit updates only that WO row
    } else {
      matchRow = norm_(val_(all[w], MAINT_COL.AC)) === norm_(ac) && norm_(val_(all[w], MAINT_COL.WO_NO)) === norm_(woNo);
    }
    if (!matchRow) continue;
    // Write WO fields ONLY. Never touch DRC No. (col E) or DRC Status (col F).
    var fW = { ac: ac, status: woStatus, date: date, description: description, reason: reason, closingDate: closingDate, signedOff: sap };
    setMaintCells_(sh, rNum, fW);
    updatedW++;
    lastRowW = rNum;
  }

  if (updatedW) return { drcNo: '', rowNumber: lastRowW, updated: updatedW, created: false };

  addMaintenanceRow_({
    entryType: 'WO', ac: ac, woNo: woNo, status: woStatus, date: date,
    description: description, closingDate: closingDate, reason: reason,
    drcNo: '', drcStatus: ''
  }, sap);
  return { drcNo: '', rowNumber: sh.getLastRow(), updated: 0, created: true };
}

/** Admin: update WO Status (Maintenance column D) for every row of an A/C + WO No. */
function updateWoStatus_(body, sap) {
  upgradeMaintenanceHeaders_();
  var sh = sheet_(TAB_MAINT);
  var ac = str_(body.ac || '');
  var woNo = str_(body.woNo || '');
  var status = str_(body.status || '');
  var reason = str_(body.reason || '');
  var date = str_(body.date || '');
  var description = str_(body.description || '');
  var closingDate = str_(body.closingDate || '');
  if (!ac || !woNo || !status) throw new Error('A/C, WO No. and WO Status are required.');

  var rows = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, MAINT_HEADERS.length).getValues() : [];
  var updated = 0;
  for (var i = 0; i < rows.length; i++) {
    if (maintRowHasDrc_(rows[i])) continue; // WO status updates never modify DRC rows
    if (norm_(val_(rows[i], MAINT_COL.AC)) === norm_(ac) &&
        norm_(val_(rows[i], MAINT_COL.WO_NO)) === norm_(woNo)) {
      var rowNum = i + 2;
      var fields = { status: status, signedOff: sap };
      if (date) fields.date = date;
      if (description) fields.description = description;
      if (closingDate) fields.closingDate = closingDate;
      if (reason) fields.reason = reason;
      setMaintCells_(sh, rowNum, fields);
      updated++;
    }
  }
  if (!updated) {
    // Start tracking this WO in the Maintenance tab.
    addMaintenanceRow_({ entryType: 'WO', ac: ac, woNo: woNo, status: status, date: date || isoNow_(), description: description, closingDate: closingDate, reason: reason }, sap);
    return 1;
  }
  return updated;
}

/** Admin: enter a new DRC record or update an existing DRC / maintenance row. */
function saveDrc_(body, sap) {
  return saveMaintenanceEntry_({
    entryType: 'DRC',
    rowNumber: Number(body.rowNumber || 0),
    ac: body.ac || '',
    woNo: body.woNo || '',
    drcNo: body.drcNo || '',
    drcStatus: body.drcStatus || '',
    description: body.description || '',
    date: body.date || isoNow_(),
    closingDate: body.closingDate || '',
    reason: body.reason || ''
  }, sap);
}

function nextDrcNo_(ac) {
  if (!ac) return '';
  var rows = safeDataRows_(TAB_MAINT);
  var maxN = 0;
  var prefix = ac + '/';
  rows.forEach(function (r) {
    var rowAc = str_(val_(r, MAINT_COL.AC));
    if (norm_(rowAc) !== norm_(ac)) return;
    var v = str_(val_(r, MAINT_COL.DRC_NO));
    if (v.toUpperCase().indexOf(prefix.toUpperCase()) === 0) {
      var n = parseInt(v.substring(prefix.length), 10);
      if (!isNaN(n) && n > maxN) maxN = n;
    }
  });
  var next = maxN + 1;
  return prefix + ('000' + next).slice(-3);
}

function padRow_(row, len) {
  var out = [];
  for (var i = 0; i < len; i++) out.push(row[i] !== undefined ? row[i] : '');
  return out;
}

function ensureHeader_(sh, headers) {
  if (sh.getLastRow() === 0) {
    sh.appendRow(headers);
    sh.setFrozenRows(1);
  }
}
// -------------------- Work Stoppage --------------------
function getWorkStoppage_() {
  // Derive from Material Information: rows where consumable or part order status is "On Order".
  var material = getMaterial_();
  var maint = getMaintenance_();
  var out = [];

  material.forEach(function (m) {
    var consOnOrder = norm_(m.consumableOrder) === 'on order' && str_(m.consumableReq);
    var partOnOrder = norm_(m.partOrder) === 'on order' && str_(m.partReq);
    if (!consOnOrder && !partOnOrder) return;

    var ac = str_(m.ac);
    var drcNo = '';
    for (var i = 0; i < maint.length; i++) {
      var matchAc = ac ? (norm_(maint[i].ac) === norm_(ac)) : true;
      if (matchAc && norm_(maint[i].woNo) === norm_(m.woNo)) {
        if (maint[i].drcNo) drcNo = maint[i].drcNo;
        if (!ac && maint[i].ac) ac = maint[i].ac;
        break;
      }
    }
    if (!ac && m.woNo) {
      var woAll = getWo_().concat(maint);
      for (var j = 0; j < woAll.length; j++) {
        if (norm_(woAll[j].woNo) === norm_(m.woNo) && woAll[j].ac) { ac = woAll[j].ac; break; }
      }
    }
    ac = ac || 'Unassigned';

    if (consOnOrder) {
      out.push({
        date: m.date, ac: ac, woNo: m.woNo, drcNo: drcNo,
        itemType: 'Consumable', item: m.consumableReq, qty: m.qty,
        orderStatus: m.consumableOrder, reason: 'Consumable on order'
      });
    }
    if (partOnOrder) {
      out.push({
        date: m.date, ac: ac, woNo: m.woNo, drcNo: drcNo,
        itemType: 'Part', item: m.partReq, qty: m.qty,
        orderStatus: m.partOrder, reason: 'Part on order'
      });
    }
  });

  return out;
}

function rebuildWorkStoppageSheet_() {
  var headers = ['Date', 'A/C Reg', 'AIESL WO No.', 'DRC No.', 'Item Type', 'Item / Description', 'Qty', 'Order Status', 'Reason for Stoppage', 'Last Updated'];
  var sh = ensureSheet_(TAB_STOPPAGE, headers);

  // Clear existing data rows
  var last = sh.getLastRow();
  var lastCol = Math.max(sh.getLastColumn(), headers.length);
  if (last > 1) {
    sh.getRange(2, 1, last - 1, lastCol).clearContent();
  }
  // Ensure header
  sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
  sh.setFrozenRows(1);

  var rows = getWorkStoppage_();
  if (!rows.length) return;

  var now = Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd HH:mm');
  var values = rows.map(function (r) {
    return [r.date, r.ac, r.woNo, r.drcNo, r.itemType, r.item, r.qty, r.orderStatus, r.reason, now];
  });
  sh.getRange(2, 1, values.length, headers.length).setValues(values);
}

/**
 * Optional: install a trigger to rebuild Work Stoppage automatically.
 * Run this once from the Apps Script editor.
 */
function installDailyStoppageTrigger() {
  var triggers = ScriptApp.getProjectTriggers();
  triggers.forEach(function (t) {
    if (t.getHandlerFunction() === 'rebuildWorkStoppageSheet_') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('rebuildWorkStoppageSheet_').timeBased().everyDays(1).atHour(6).create();
}

// -------------------- Date Wise Update --------------------
function getDateWise_() {
  var sh = ensureSheet_(TAB_DATEWISE, DATEWISE_HEADERS);
  var last = sh.getLastRow();
  if (last < 2) return [];
  var rows = sh.getRange(2, 1, last - 1, DATEWISE_HEADERS.length).getValues();
  return rows.map(function (r, i) {
    return {
      rowNumber: i + 2,
      date: str_(val_(r, 1)),
      ac: str_(val_(r, 2)),
      type: str_(val_(r, 3)),
      woNo: str_(val_(r, 4)),
      drcNo: str_(val_(r, 5)),
      itemDescription: str_(val_(r, 6)),
      action: str_(val_(r, 7)),
      status: str_(val_(r, 8)),
      partChanged: str_(val_(r, 9)),
      removedPn: str_(val_(r, 10)),
      removedSn: str_(val_(r, 11)),
      installedPn: str_(val_(r, 12)),
      installedSn: str_(val_(r, 13)),
      position: str_(val_(r, 14)),
      signedOff: str_(val_(r, 15)),
      updatedAt: str_(val_(r, 16))
    };
  }).filter(function (r) { return r.date || r.ac || r.woNo || r.drcNo || r.action; });
}

/**
 * Save a date-wise maintenance action for an open WO or an open DRC.
 * The sign-off is always the server-verified admin SAP/user ID (never client-supplied).
 */
function saveDateWise_(body, sap) {
  var sh = ensureSheet_(TAB_DATEWISE, DATEWISE_HEADERS);
  sh.getRange(1, 1, 1, DATEWISE_HEADERS.length).setValues([DATEWISE_HEADERS]).setFontWeight('bold');
  sh.setFrozenRows(1);

  var rec = body.record || {};
  var type = String(rec.type || '').toUpperCase() === 'DRC' ? 'DRC' : 'WO';
  var ac = str_(rec.ac || '');
  var refNo = str_(type === 'DRC' ? (rec.drcNo || '') : (rec.woNo || ''));
  var date = str_(rec.date || isoNow_());
  var action = str_(rec.action || '');
  var status = String(rec.status || '').trim().toLowerCase() === 'closed' ? 'Closed' : 'Open';
  var partChanged = String(rec.partChanged || '').trim().toLowerCase() === 'yes' ? 'Yes' : 'No';

  if (!ac || !refNo) throw new Error('Select an open ' + (type === 'DRC' ? 'DRC' : 'Work Order') + ' to update.');
  if (!date) throw new Error('Date is required.');
  if (!action) throw new Error('Maintenance action is required.');

  var partFields = partChanged === 'Yes' ? {
    removedPn: str_(rec.removedPn || ''),
    removedSn: str_(rec.removedSn || ''),
    installedPn: str_(rec.installedPn || ''),
    installedSn: str_(rec.installedSn || ''),
    position: str_(rec.position || '')
  } : { removedPn: '', removedSn: '', installedPn: '', installedSn: '', position: '' };

  if (partChanged === 'Yes' &&
      (!partFields.removedPn || !partFields.removedSn || !partFields.installedPn || !partFields.installedSn || !partFields.position)) {
    throw new Error('When Part Changed is Yes, fill Removed P/N, Removed S/N, Installed P/N, Installed S/N and Position/Location.');
  }

  var now = Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd HH:mm:ss');
  var values = [
    date, ac, type,
    type === 'WO' ? refNo : '',
    type === 'DRC' ? refNo : '',
    str_(rec.itemDescription || ''),
    action, status, partChanged,
    partFields.removedPn, partFields.removedSn,
    partFields.installedPn, partFields.installedSn,
    partFields.position,
    sap, // server-verified login user ID sign-off
    now
  ];

  var rowNumber = Number(rec.rowNumber || 0);
  var saved;
  if (rowNumber >= 2 && rowNumber <= sh.getLastRow()) {
    sh.getRange(rowNumber, 1, 1, DATEWISE_HEADERS.length).setValues([values]);
    saved = { rowNumber: rowNumber, created: false, updated: 1 };
  } else {
    sh.appendRow(values);
    saved = { rowNumber: sh.getLastRow(), created: true, updated: 0 };
  }

  // Only a Closed date-wise update propagates to the WO and Maintenance tabs.
  // WO Details: Actual End Date (WO tab col K) = date of maintenance activity.
  // Maintenance Records: Closing Date (col H) = date of activity, Remarks (col L) =
  // closing maintenance action (only this closing entry, not every date-wise entry),
  // and the WO/DRC status is set to Closed.
  if (status === 'Closed') {
    saved.propagated = propagateDateWiseClosure_(type, ac, refNo, date, action, sap);
  }
  return saved;
}

function woCanonFromRaw_(ac, rawWoNo) {
  var s = str_(rawWoNo).trim();
  if (!s) return '';
  var seq = woSeqFromRaw_(s);
  if (!seq) return s;
  return systemWoNo_(ac, seq);
}

function woNosEquivalent_(ac1, wo1, ac2, wo2) {
  var a = woCanonFromRaw_(ac1, wo1);
  var b = woCanonFromRaw_(ac2, wo2);
  return !!a && !!b && norm_(a) === norm_(b);
}

function propagateDateWiseClosure_(type, ac, refNo, date, action, sap) {
  var result = { woRows: 0, maintRows: 0 };
  var targetWo = type === 'WO' ? woCanonFromRaw_(ac, refNo) : '';

  if (type === 'WO') {
    var woSh = sheet_(TAB_WO);
    var woLast = woSh.getLastRow();
    if (woLast >= 2) {
      var woRows = woSh.getRange(2, 1, woLast - 1, Math.max(woSh.getLastColumn(), WO_COL.END_DATE)).getValues();
      var maxSeq = {};
      for (var i = 0; i < woRows.length; i++) {
        var rowAc = str_(val_(woRows[i], WO_COL.AC));
        var raw = str_(val_(woRows[i], WO_COL.WO_NO));
        var key = norm_(rowAc) || '__none__';
        var seq = Math.max(Number(maxSeq[key] || 0) + 1, woSeqFromRaw_(raw));
        maxSeq[key] = seq;
        var sysWo = rowAc ? systemWoNo_(rowAc, seq) : raw;
        var matches = (!!targetWo && norm_(sysWo) === norm_(targetWo)) ||
          (norm_(rowAc) === norm_(ac) && woNosEquivalent_(rowAc, raw, ac, refNo));
        if (matches) {
          woSh.getRange(i + 2, WO_COL.END_DATE).setValue(date);
          result.woRows++;
        }
      }
    }
  }

  upgradeMaintenanceHeaders_();
  var mSh = sheet_(TAB_MAINT);
  var mLast = mSh.getLastRow();
  if (mLast >= 2) {
    var mRows = mSh.getRange(2, 1, mLast - 1, MAINT_HEADERS.length).getValues();
    for (var j = 0; j < mRows.length; j++) {
      var row = mRows[j];
      var rowAcM = str_(val_(row, MAINT_COL.AC));
      if (norm_(rowAcM) !== norm_(ac)) continue;
      var isDrc = maintRowHasDrc_(row);
      if (type === 'DRC') {
        if (!isDrc || norm_(str_(val_(row, MAINT_COL.DRC_NO))) !== norm_(refNo)) continue;
        mSh.getRange(j + 2, MAINT_COL.DRC_STATUS).setValue('Closed');
      } else {
        if (isDrc) continue;
        if (!woNosEquivalent_(rowAcM, str_(val_(row, MAINT_COL.WO_NO)), ac, refNo)) continue;
        mSh.getRange(j + 2, MAINT_COL.STATUS).setValue('Closed');
      }
      mSh.getRange(j + 2, MAINT_COL.CLOSING_DATE).setValue(date);
      mSh.getRange(j + 2, MAINT_COL.REMARKS).setValue(action);
      if (sap) mSh.getRange(j + 2, MAINT_COL.SIGNED_OFF).setValue(sap);
      result.maintRows++;
    }
  }
  return result;
}
