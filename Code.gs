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

var SPREADSHEET_ID = ''; // Optional. Leave blank when this script is bound to the sheet.
var ADMIN_PIN = '1234';  // Change this. Used for admin login from the dashboard.
var TIMEZONE = Session.getScriptTimeZone() || 'Asia/Kolkata';

// Sheet/tab names (WO has a trailing space in the real Challenge Air.xlsx)
var TAB_WO = 'WO ';
var TAB_MAINT = 'Maintenance';
var TAB_MATERIAL = 'Material Information';
var TAB_STOPPAGE = 'Work Stoppage';
var TAB_USER = 'User';
var USER_COL = {
  NAME: 2, // B - Name
  ROLE: 3  // C - Role (admin / viewer)
};

// -------------------- Column maps (1-based) --------------------
// Aligned to the actual Challenge Air.xlsx on Desktop + the requested DRC columns.
var WO_COL = {
  AC: 2,       // B - A/C (2TJEU / 2TJET)
  WO_NO: 6,    // F - AIESL WO no. (JEU-0001, JET-0001, ...)
  COUNT: 4     // D - Customer Req. No./Ref. (spec: "count the number in D column")
};

var MAINT_COL = {
  AC: 1,         // A - A/C
  WO_NO: 2,      // B - WO No.
  STATUS: 4,     // D - Status (spec: "D column of Maintenance tab i.e status")
  DATE: 5,       // E - Date
  DRC_NO: 6,     // F - DRC No. (spec: save generated DRC no in F)
  DRC_STATUS: 7, // G - DRC Status (open/closed/under progress)
  REASON: 8,     // H - Reason for Under Progress
  SIGNED_OFF: 12 // L - Signed Off (user ID)
};
var MAINT_HEADERS = [
  'A/C', 'WO No.', 'Description', 'Status', 'Date',
  'DRC No.', 'DRC Status', 'Reason (Under Progress)',
  'Part required', 'Consumable Req.', 'Remarks', 'Signed Off (User)'
];

var MATERIAL_COL = {
  SLNO: 1,             // A - Sl. No.
  DATE: 2,             // B - Date
  WO_NO: 3,            // C - AIESL WO. No.
  AC: 0,               // no A/C column in the source sheet; inferred via WO No.
  CONSUMABLE_REQ: 4,   // D - Consumable Req
  QTY: 5,              // E - Qty
  CONSUMABLE_AVAIL: 6, // F - Availablity Status (consumable)
  CONSUMABLE_ORDER: 7, // G - Order Status (consumable)
  PART_REQ: 8,         // H - Parts Req.
  PART_AVAIL: 9,       // I - Availablity Status (part)
  PART_ORDER: 10,      // J - Order Status (part)
  ENTERED_BY: 11       // K - Entered By (added by dashboard)
};
var MATERIAL_HEADERS = [
  'Sl. No.', 'Date', 'AIESL WO. No.', 'Consumable Req', 'Qty',
  'Availablity Status', 'Order Status', 'Parts Req.',
  'Availablity Status', 'Order Status', 'Entered By'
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
      return jsonOut({ ok: true, message: 'Challenge Air dashboard API is running.' });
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

    if (action === 'login') {
      var name = String(body.userId || '').trim();
      var pin = String(body.pin || '').trim();
      if (!name || !pin) return jsonOut({ ok: false, error: 'Enter user name and PIN.' });
      var user = findUser_(name);
      if (!user) return jsonOut({ ok: false, error: 'User not found in the "User" tab of the Google Sheet.' });
      if (user.role === 'admin' && pin !== String(ADMIN_PIN)) {
        return jsonOut({ ok: false, error: 'Invalid admin PIN.' });
      }
      return jsonOut({ ok: true, userId: user.name, role: user.role });
    }

    // Server-side role check against the "User" tab — never trust the client role.
    var userId = String(body.userId || '').trim();
    requireAdmin_(userId);

    if (action === 'addMaterial') {
      var rec = body.record || {};
      addMaterialRow_(rec, userId);
      // Also refresh work stoppage sheet
      rebuildWorkStoppageSheet_();
      return jsonOut({ ok: true });
    }

    if (action === 'addMaintenance') {
      var recM = body.record || {};
      var drcNo = addMaintenanceRow_(recM, userId);
      return jsonOut({ ok: true, drcNo: drcNo });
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
    [TAB_STOPPAGE, 'WORK_STOPPAGE']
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
    wo: getWo_(),
    maintenance: getMaintenance_(),
    material: getMaterial_(),
    stoppage: getWorkStoppage_()
  };
}

function getWo_() {
  var rows = safeDataRows_(TAB_WO);
  return rows.map(function (r) {
    return {
      ac: str_(val_(r, WO_COL.AC)),
      woNo: str_(val_(r, WO_COL.WO_NO)),
      count: val_(r, WO_COL.COUNT),
      ref: str_(val_(r, WO_COL.WO_NO))
    };
  }).filter(function (r) { return r.ac || r.woNo; });
}

function getMaintenance_() {
  var rows = safeDataRows_(TAB_MAINT);
  return rows.map(function (r) {
    return {
      ac: str_(val_(r, MAINT_COL.AC)),
      woNo: str_(val_(r, MAINT_COL.WO_NO)),
      status: str_(val_(r, MAINT_COL.STATUS)),
      date: str_(val_(r, MAINT_COL.DATE)),
      drcNo: str_(val_(r, MAINT_COL.DRC_NO)),
      drcStatus: str_(val_(r, MAINT_COL.DRC_STATUS)),
      reason: str_(val_(r, MAINT_COL.REASON)),
      signedOff: str_(val_(r, MAINT_COL.SIGNED_OFF))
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

// -------------------- Users / Roles (from "User" tab) --------------------
function findUser_(name) {
  var rows = safeDataRows_(TAB_USER);
  var target = norm_(name);
  for (var i = 0; i < rows.length; i++) {
    var n = str_(val_(rows[i], USER_COL.NAME));
    if (n && norm_(n) === target) {
      return { name: n, role: norm_(str_(val_(rows[i], USER_COL.ROLE))) };
    }
  }
  return null;
}

function requireAdmin_(userId) {
  var user = findUser_(userId);
  if (!user) throw new Error('User not found in the "User" tab.');
  if (user.role !== 'admin') throw new Error('Viewer role is read-only. Admin access required to save records.');
  return user;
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
  if (joined.indexOf('drc') !== -1 && joined.indexOf('signed off') !== -1) return; // already upgraded

  var oldRows = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, lastCol).getValues() : [];
  var mapped = oldRows.map(function (r) {
    var nr = new Array(MAINT_HEADERS.length);
    for (var i = 0; i < nr.length; i++) nr[i] = '';
    nr[MAINT_COL.AC - 1] = str_(val_(r, 3));         // old C = A/C
    nr[MAINT_COL.WO_NO - 1] = str_(val_(r, 4));      // old D = WO No.
    nr[MAINT_COL.STATUS - 1] = str_(val_(r, 5));     // old E = Status
    nr[MAINT_COL.DATE - 1] = str_(val_(r, 2));       // old B = Date
    nr[8] = str_(val_(r, 6));                        // old F = Part required -> I
    nr[9] = str_(val_(r, 7));                        // old G = Consumable Req. -> J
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

  // Generate DRC number server-side to avoid collisions.
  var drcNo = String(rec.drcNo || '').trim();
  var drcStatus = String(rec.drcStatus || '').trim();
  if (drcStatus && !drcNo) {
    drcNo = nextDrcNo_(String(rec.ac || '').trim());
  }
  if (!drcStatus) {
    drcNo = ''; // no DRC status => no DRC number
  }

  var row = [];
  row[MAINT_COL.AC - 1] = rec.ac || '';
  row[MAINT_COL.WO_NO - 1] = rec.woNo || '';
  // col C left as-is (description) not collected by form
  row[MAINT_COL.STATUS - 1] = rec.status || '';
  row[MAINT_COL.DATE - 1] = rec.date || '';
  row[MAINT_COL.DRC_NO - 1] = drcNo;
  row[MAINT_COL.DRC_STATUS - 1] = drcStatus;
  row[MAINT_COL.REASON - 1] = rec.reason || '';
  row[MAINT_COL.SIGNED_OFF - 1] = userId || rec.signedOff || '';
  sh.appendRow(padRow_(row, Math.max(sh.getLastColumn(), 12)));
  return drcNo;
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
