/**
 * Challenge Air / AIESL Maintenance Dashboard
 * --------------------------------------------
 * Frontend-only (GitHub Pages friendly). Reads/writes via Google Apps Script Web App.
 * When no API_BASE_URL is configured, runs in DEMO MODE with sample data so the UI is usable.
 */
(function () {
  'use strict';

  var CFG = window.APP_CONFIG || {};
  var AIRCRAFT = CFG.AIRCRAFT || [
    { reg: '2TJEU', msn: '35160' },
    { reg: '2TJET', msn: '35157' }
  ];

  // -------------------- State --------------------
  var state = {
    selectedReg: (AIRCRAFT[0] && AIRCRAFT[0].reg) || '2TJEU',
    activeTab: 'overview',
    isAdmin: false,
    role: 'viewer',
    adminUser: '',   // SAP no. of signed-in admin
    adminName: '',
    adminToken: '',
    pendingOtpToken: '',
    pendingSap: '',
    editingDrcRow: 0,
    loading: false,
    // Data arrays from backend (or demo)
    wo: [],           // WO tab rows
    maintenance: [],  // Maintenance tab rows
    material: [],     // Material Information tab rows
    stoppage: []      // Work Stoppage rows
  };

  // -------------------- Demo data --------------------
  // These mirror the described sheet structure. They make the dashboard usable on first load.
  function buildDemoData() {
    var today = isoDate(new Date());
    state.wo = [
      { ac: '2TJEU', woNo: 'AIESL-CA-001', ref: 'WO-001', note: 'Issued' },
      { ac: '2TJEU', woNo: 'AIESL-CA-002', ref: 'WO-002', note: 'Issued' },
      { ac: '2TJEU', woNo: 'AIESL-CA-003', ref: 'WO-003', note: 'Issued' },
      { ac: '2TJEU', woNo: 'AIESL-CA-004', ref: 'WO-004', note: 'Issued' },
      { ac: '2TJEU', woNo: 'AIESL-CA-005', ref: 'WO-005', note: 'Issued' },
      { ac: '2TJET', woNo: 'AIESL-CA-101', ref: 'WO-101', note: 'Issued' },
      { ac: '2TJET', woNo: 'AIESL-CA-102', ref: 'WO-102', note: 'Issued' },
      { ac: '2TJET', woNo: 'AIESL-CA-103', ref: 'WO-103', note: 'Issued' }
    ];
    state.maintenance = [
      { ac: '2TJEU', woNo: 'AIESL-CA-001', status: 'Closed', date: '2026-03-05', drcNo: '2TJEU/001', drcStatus: 'Closed', reason: '', signedOff: 'ADMIN' },
      { ac: '2TJEU', woNo: 'AIESL-CA-002', status: 'Closed', date: '2026-03-08', drcNo: '2TJEU/002', drcStatus: 'Closed', reason: '', signedOff: 'ADMIN' },
      { ac: '2TJEU', woNo: 'AIESL-CA-003', status: 'Under Progress', date: '2026-03-12', drcNo: '2TJEU/003', drcStatus: 'Open', reason: 'Awaiting consumable receipt', signedOff: 'ADMIN' },
      { ac: '2TJEU', woNo: 'AIESL-CA-004', status: 'Open', date: '2026-03-15', drcNo: '2TJEU/004', drcStatus: 'Open', reason: '', signedOff: 'ADMIN' },
      { ac: '2TJEU', woNo: 'AIESL-CA-005', status: 'Under Progress', date: '2026-03-18', drcNo: '2TJEU/005', drcStatus: 'Under Progress', reason: 'Part on order', signedOff: 'ADMIN' },
      { ac: '2TJET', woNo: 'AIESL-CA-101', status: 'Closed', date: '2026-03-06', drcNo: '2TJET/001', drcStatus: 'Closed', reason: '', signedOff: 'ADMIN' },
      { ac: '2TJET', woNo: 'AIESL-CA-102', status: 'Under Progress', date: '2026-03-14', drcNo: '2TJET/002', drcStatus: 'Open', reason: 'Troubleshooting in progress', signedOff: 'ADMIN' },
      { ac: '2TJET', woNo: 'AIESL-CA-103', status: 'Open', date: '2026-03-20', drcNo: '', drcStatus: '', reason: '', signedOff: 'ADMIN' }
    ];
    state.material = [
      { date: '2026-03-10', ac: '2TJEU', woNo: 'AIESL-CA-003', consumableReq: 'Grease MIL-PRF-23827', qty: 2, consumableAvail: 'Not Available', consumableOrder: 'On Order', partReq: '', partAvail: '', partOrder: '' },
      { date: '2026-03-11', ac: '2TJEU', woNo: 'AIESL-CA-005', consumableReq: '', qty: '', consumableAvail: '', consumableOrder: '', partReq: 'Brake Assy P/N 2601012-3', partAvail: 'Not Available', partOrder: 'On Order' },
      { date: '2026-03-12', ac: '2TJEU', woNo: 'AIESL-CA-004', consumableReq: 'Sealant PR-1440', qty: 1, consumableAvail: 'Available', consumableOrder: 'Received', partReq: '', partAvail: '', partOrder: 'N/A' },
      { date: '2026-03-14', ac: '2TJET', woNo: 'AIESL-CA-102', consumableReq: 'Cleaning Solvent', qty: 5, consumableAvail: 'Not Available', consumableOrder: 'On Order', partReq: 'Filter Element P/N FA-220', partAvail: 'Not Available', partOrder: 'On Order' },
      { date: '2026-03-16', ac: '2TJET', woNo: 'AIESL-CA-103', consumableReq: 'Hydraulic Fluid', qty: 10, consumableAvail: 'Available', consumableOrder: 'Received', partReq: '', partAvail: '', partOrder: '' }
    ];
    syncStoppageFromMaterial();
  }

  // -------------------- Utilities --------------------
  function $(id) { return document.getElementById(id); }
  function q(sel, root) { return (root || document).querySelector(sel); }
  function qa(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function isoDate(d) {
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }
  function niceDate(value) {
    if (!value) return '';
    var d = new Date(value);
    if (isNaN(d.getTime())) return String(value);
    return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
  function norm(s) { return String(s == null ? '' : s).trim().toLowerCase(); }
  function isOnOrder(v) { return norm(v) === 'on order'; }
  function statusPill(status) {
    var s = norm(status);
    var cls = 'pill-gray';
    if (s === 'closed' || s === 'received' || s === 'available') cls = 'pill-green';
    else if (s === 'open' || s === 'not available') cls = 'pill-amber';
    else if (s === 'under progress' || s === 'on order' || s === 'partial') cls = 'pill-blue';
    if (!status) return '<span class="pill pill-gray">—</span>';
    return '<span class="pill ' + cls + '">' + esc(status) + '</span>';
  }
  function toast(msg, type) {
    var wrap = $('toastWrap');
    var el = document.createElement('div');
    el.className = 'toast ' + (type || 'info');
    el.textContent = msg;
    wrap.appendChild(el);
    setTimeout(function () { el.remove(); }, 3200);
  }
  function getAc(reg) {
    reg = reg || state.selectedReg;
    for (var i = 0; i < AIRCRAFT.length; i++) if (AIRCRAFT[i].reg === reg) return AIRCRAFT[i];
    return AIRCRAFT[0] || { reg: reg, msn: '' };
  }
  function acLabel(reg) {
    var a = getAc(reg);
    return a.reg + ' (MSN ' + a.msn + ')';
  }
  function hasBackend() { return !!(CFG.API_BASE_URL && String(CFG.API_BASE_URL).trim()); }
  // -------------------- API --------------------
  function ensureJson(res) {
    var ct = res.headers.get('content-type') || '';
    if (ct.indexOf('application/json') === -1 && ct.indexOf('text/javascript') === -1) {
      throw new Error('Backend is not reachable anonymously. In Apps Script redeploy as "Who has access: Anyone".');
    }
    return res.json();
  }
  async function apiGet(action) {
    var url = CFG.API_BASE_URL + '?action=' + encodeURIComponent(action) + '&_ts=' + Date.now();
    var res = await fetch(url, { method: 'GET', cache: 'no-store' });
    if (!res.ok) throw new Error('Request failed (' + res.status + ')');
    return ensureJson(res);
  }
  // Use text/plain body to avoid CORS preflight issues with Apps Script.
  async function apiPost(payload) {
    var res = await fetch(CFG.API_BASE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) throw new Error('Request failed (' + res.status + ')');
    return ensureJson(res);
  }
  function adminPost(extra) {
    var payload = Object.assign({}, extra || {});
    if (hasBackend()) payload.token = state.adminToken;
    return apiPost(payload);
  }

  function normalizeMaterialRows(rows) {
    var knownRegs = {};
    AIRCRAFT.forEach(function (a) { knownRegs[norm(a.reg)] = a.reg; });
    return (rows || []).map(function (r) {
      var ac = String(r.ac || '').trim();
      var woNo = String(r.woNo || '').trim();
      // Compensate for backend column-shift (A/C value landing in WO No. column).
      if (!ac && knownRegs[norm(woNo)]) {
        return {
          date: r.date || '',
          ac: woNo,
          woNo: String(r.consumableReq || '').trim(),
          consumableReq: r.qty || '',
          qty: r.consumableAvail || '',
          consumableAvail: r.consumableOrder || '',
          consumableOrder: r.partReq || '',
          partReq: r.partAvail || '',
          partAvail: r.partOrder || '',
          partOrder: ''
        };
      }
      return r;
    });
  }

  function looksLikeDate(v) {
    return /^\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4}$/.test(String(v || '').trim());
  }
  function normalizeMaintenanceRows(rows) {
    var statuses = { open: 1, closed: 1, 'under progress': 1 };
    return (rows || []).map(function (r) {
      // Compensate for older backend mapping where B(Date Issue) landed in woNo,
      // G(Description) in drcStatus and H(Closing Date) in reason.
      if (looksLikeDate(r.woNo) && looksLikeDate(r.reason) && !statuses[norm(r.drcStatus)]) {
        return {
          ac: r.ac || '',
          date: r.woNo || '',
          woNo: r.date || '',
          status: r.status || '',
          drcNo: r.drcNo || '',
          drcStatus: '',
          description: r.drcStatus || '',
          closingDate: r.reason || '',
          reason: '',
          signedOff: r.signedOff || '',
          rowNumber: r.rowNumber
        };
      }
      return r;
    });
  }

  async function loadAllData() {
    if (!hasBackend()) {
      buildDemoData();
      setConnStatus('demo');
      renderAll();
      return;
    }
    setConnStatus('loading');
    try {
      // Cache-bust so the browser/proxy always fetches the latest Google Sheet state.
      var data = await apiGet('getAll');
      // Expect { ok:true, wo:[], maintenance:[], material:[], stoppage:[] }
      if (data && data.ok === false) throw new Error(data.error || 'Backend error');
      state.wo = Array.isArray(data.wo) ? data.wo : [];
      state.maintenance = normalizeMaintenanceRows(Array.isArray(data.maintenance) ? data.maintenance : []);
      state.material = normalizeMaterialRows(Array.isArray(data.material) ? data.material : []);
      state.stoppage = Array.isArray(data.stoppage) ? data.stoppage : [];
      state.meta = data.meta || null;
      // If backend doesn't maintain stoppage, derive it.
      if (!state.stoppage.length) syncStoppageFromMaterial();
      if (state.meta) CFG.SHEET_TABS = Object.assign({}, CFG.SHEET_TABS || {}, state.meta.tabs || {});
      if (state.meta && state.meta.spreadsheetUrl) CFG.SHEET_URL = state.meta.spreadsheetUrl;
      setConnStatus('live');
      $('lastSync').textContent = 'Synced ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      renderAll();
    } catch (err) {
      console.error(err);
      setConnStatus('error');
      // Fall back to demo data so the UI remains visible, but keep error indicator.
      if (!state.wo.length && !state.maintenance.length && !state.material.length) {
        buildDemoData();
        renderAll();
      }
      toast('Could not load live data (' + (err.message || 'error') + '). Showing last/demo data.', 'error');
    }
  }

  function setConnStatus(mode) {
    var pill = $('connPill');
    var label = $('connLabel');
    pill.classList.remove('live', 'error');
    if (mode === 'live') { pill.classList.add('live'); label.textContent = 'Live (Google Sheet)'; }
    else if (mode === 'error') { pill.classList.add('error'); label.textContent = 'Connection issue'; }
    else if (mode === 'loading') { label.textContent = 'Syncing...'; }
    else { label.textContent = 'Demo mode'; }
  }

  // -------------------- Derived / metrics --------------------
  function getWoFor(reg) { return state.wo.filter(function (r) { return norm(r.ac) === norm(reg); }); }
  function getMaintFor(reg) { return state.maintenance.filter(function (r) { return norm(r.ac) === norm(reg); }); }

  // Material rows may not carry an A/C column in the real sheet. Resolve ownership by:
  // 1) explicit A/C value, 2) WO No. matched against WO/Maintenance tabs, 3) unassigned rows.
  function woBelongsToAc(woNo, reg) {
    var n = norm(woNo);
    if (!n) return false;
    var all = state.wo.concat(state.maintenance);
    return all.some(function (r) { return norm(r.ac) === norm(reg) && norm(r.woNo) === n; });
  }
  function getMaterialFor(reg) {
    return state.material.filter(function (r) {
      if (String(r.ac || '').trim()) return norm(r.ac) === norm(reg);
      if (String(r.woNo || '').trim()) {
        // If the WO number is known to belong to the other aircraft, hide it.
        // If it can't be resolved (common when WO/Maintenance tabs don't carry the same ref),
        // show it so backend/sheet-entered rows are never silently dropped.
        var other = AIRCRAFT.filter(function (a) { return norm(a.reg) !== norm(reg); })[0];
        if (other && woBelongsToAc(r.woNo, other.reg) && !woBelongsToAc(r.woNo, reg)) return false;
        return true;
      }
      return true; // unassigned material rows apply to both aircraft
    });
  }

  function computeMetrics(reg) {
    var wo = getWoFor(reg);
    var maint = getMaintFor(reg);
    var mat = getMaterialFor(reg);

    // (a) Number of WO issued: WO tab col B per AC, count number in D col for each AC.
    // If D contains numeric counts, sum them; otherwise count rows for this A/C.
    var woIssued = 0;
    if (wo.length) {
      var numeric = wo.filter(function (r) {
        var n = Number(r.count);
        return r.count !== undefined && r.count !== null && String(r.count).trim() !== '' &&
               !isNaN(n) && isFinite(n);
      });
      if (numeric.length) {
        woIssued = numeric.reduce(function (sum, r) { return sum + Number(r.count); }, 0);
      } else {
        woIssued = wo.filter(function (r) { return String(r.ac || '').trim(); }).length;
      }
    } else {
      // Fallback: unique WO numbers in maintenance for this AC.
      var uniq = {};
      maint.forEach(function (r) { if (r.woNo) uniq[norm(r.woNo)] = 1; });
      woIssued = Object.keys(uniq).length;
    }

    // (b) WO Closed: Maintenance tab D col status = Closed.
    var woClosed = maint.filter(function (r) { return norm(r.status) === 'closed'; }).length;

    // (c) DRC Open: Maintenance tab F (total DRC) / G (status) -> count open status.
    var drcOpen = maint.filter(function (r) { return norm(r.drcStatus) === 'open'; }).length;
    // (d) DRC Closed.
    var drcClosed = maint.filter(function (r) { return norm(r.drcStatus) === 'closed'; }).length;

    // (e) Required consumables: Material Information, consumable in D col, order status in G col = On Order.
    var consumablesOnOrder = mat.filter(function (r) {
      return String(r.consumableReq || '').trim() && isOnOrder(r.consumableOrder);
    }).length;

    // (h) Part Required: Material Information, part in H col, order status in J col = On Order.
    var partsOnOrder = mat.filter(function (r) {
      return String(r.partReq || '').trim() && isOnOrder(r.partOrder);
    }).length;

    return {
      woIssued: woIssued,
      woClosed: woClosed,
      drcOpen: drcOpen,
      drcClosed: drcClosed,
      consumablesOnOrder: consumablesOnOrder,
      partsOnOrder: partsOnOrder
    };
  }

  function syncStoppageFromMaterial() {
    // Build stoppage list from material rows where consumable or part order status is On Order.
    var rows = [];
    state.material.forEach(function (m) {
      var hasCons = String(m.consumableReq || '').trim() && isOnOrder(m.consumableOrder);
      var hasPart = String(m.partReq || '').trim() && isOnOrder(m.partOrder);
      if (!hasCons && !hasPart) return;
      // Resolve A/C via explicit column or WO reference; fall back to 'Unassigned'.
      var ac = String(m.ac || '').trim();
      var drcNo = '';
      for (var i = 0; i < state.maintenance.length; i++) {
        var mm = state.maintenance[i];
        var matchAc = ac ? (norm(mm.ac) === norm(ac)) : true;
        if (matchAc && norm(mm.woNo) === norm(m.woNo) && mm.drcNo) { drcNo = mm.drcNo; if (!ac) ac = mm.ac; break; }
      }
      if (!ac && m.woNo) {
        var woMatch = state.wo.concat(state.maintenance).filter(function (r) { return norm(r.woNo) === norm(m.woNo) && r.ac; })[0];
        if (woMatch) ac = woMatch.ac;
      }
      ac = ac || 'Unassigned';

      if (hasCons) {
        rows.push({
          date: m.date || '', ac: ac, woNo: m.woNo || '', drcNo: drcNo,
          itemType: 'Consumable', item: m.consumableReq || '', qty: m.qty || '',
          orderStatus: m.consumableOrder || '', reason: 'Consumable on order'
        });
      }
      if (hasPart) {
        rows.push({
          date: m.date || '', ac: ac, woNo: m.woNo || '', drcNo: drcNo,
          itemType: 'Part', item: m.partReq || '', qty: m.qty || '',
          orderStatus: m.partOrder || '', reason: 'Part on order'
        });
      }
    });
    state.stoppage = rows;
  }
  // -------------------- Rendering --------------------
  function renderAll() {
    renderAcContext();
    renderOverview();
    renderMaterialTable();
    renderMaintTable();
    renderStoppageTable();
    renderWoPreview();
  }

  function renderAcContext() {
    var ac = getAc();
    $('acCardReg').textContent = ac.reg;
    $('acCardMsn').textContent = ac.msn;
    $('ovAcLabel').textContent = acLabel();
    $('matAcLabel').textContent = acLabel();
    $('maintAcLabel').textContent = acLabel();
    $('ovReg').textContent = ac.reg;
    $('ovMsn').textContent = ac.msn;
    $('printStoppageAc').textContent = acLabel();

    // Keep selects in sync
    var acSelect = $('acSelect');
    if (acSelect.value !== ac.reg) acSelect.value = ac.reg;
    var woAcReg = $('woAcReg');
    if (woAcReg) woAcReg.value = ac.reg;
    var woMsn = $('woMsn');
    if (woMsn && !woMsn.dataset.touched) woMsn.value = ac.msn;
    var wsAc = $('wsAc');
    if (wsAc) wsAc.value = ac.reg;
    var drcAc = $('drcAc');
    if (drcAc) drcAc.value = ac.reg;

    // Sheet links
    applySheetLinks();
  }

  function applySheetLinks() {
    var base = (CFG.SHEET_URL || '').trim();
    var tabs = CFG.SHEET_TABS || {};
    var mat = tabs.MATERIAL || base;
    var maint = tabs.MAINTENANCE || base;
    var stop = tabs.WORK_STOPPAGE || base;
    setLink('matSheetLink', mat);
    setLink('maintSheetLink', maint);
    setLink('stoppageSheetLink', stop);
  }
  function setLink(id, href) {
    var el = $(id);
    if (!el) return;
    if (href) { el.href = href; el.classList.remove('disabled'); el.style.opacity = ''; el.style.pointerEvents = ''; }
    else { el.href = '#'; el.style.opacity = '0.55'; el.style.pointerEvents = 'none'; }
  }

  function toggleEmbed(panelId, frameId, tabKey) {
    var panel = $(panelId);
    var frame = $(frameId);
    if (panel.style.display !== 'none') {
      panel.style.display = 'none';
      return;
    }
    var src = embedUrlFor(tabKey);
    if (!src) {
      toast('Set SHEET_URL in config.js to embed the Google Sheet.', 'info');
      openModal('setupModal');
      return;
    }
    frame.src = src;
    panel.style.display = '';
    panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function embedUrlFor(tabKey) {
    var tabs = CFG.SHEET_TABS || {};
    var href = tabs[tabKey] || CFG.SHEET_URL || '';
    if (!href) return '';
    var match = href.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
    if (!match) return '';
    var gidMatch = href.match(/[?#].*gid=(\d+)/);
    var gid = gidMatch ? gidMatch[1] : '0';
    return 'https://docs.google.com/spreadsheets/d/' + match[1] + '/preview?widget=true&headers=false#gid=' + gid;
  }

  function renderOverview() {
    var m = computeMetrics(state.selectedReg);
    $('kpiWoIssued').textContent = m.woIssued;
    $('kpiWoClosed').textContent = m.woClosed;
    $('kpiDrcOpen').textContent = m.drcOpen;
    $('kpiDrcClosed').textContent = m.drcClosed;
    $('kpiConsumables').textContent = m.consumablesOnOrder;
    $('kpiParts').textContent = m.partsOnOrder;

    // Bars (relative to WO issued / total DRC where sensible)
    var woMax = Math.max(m.woIssued, 1);
    var drcTotal = Math.max(m.drcOpen + m.drcClosed, 1);
    setBar('barWoIssued', 'barWoIssuedVal', m.woIssued, 100);
    setBar('barWoClosed', 'barWoClosedVal', m.woClosed, (m.woClosed / woMax) * 100);
    setBar('barDrcOpen', 'barDrcOpenVal', m.drcOpen, (m.drcOpen / drcTotal) * 100);
    setBar('barDrcClosed', 'barDrcClosedVal', m.drcClosed, (m.drcClosed / drcTotal) * 100);
  }
  function setBar(barId, valId, val, pct) {
    $(valId).textContent = val;
    $(barId).style.width = Math.max(0, Math.min(100, pct)) + '%';
  }

  function renderMaterialTable() {
    var q = norm(($('matSearch').value || ''));
    var rows = getMaterialFor(state.selectedReg).filter(function (r) {
      if (!q) return true;
      var hay = [r.date, r.ac, r.woNo, r.consumableReq, r.consumableAvail, r.consumableOrder, r.partReq, r.partAvail, r.partOrder].join(' ').toLowerCase();
      return hay.indexOf(q) !== -1;
    });
    var tbody = $('matTableBody');
    if (!rows.length) {
      tbody.innerHTML = '<tr class="empty-row"><td colspan="10">No material records found for ' + esc(state.selectedReg) + '.</td></tr>';
    } else {
      tbody.innerHTML = rows.map(function (r) {
        return '<tr>' +
          '<td>' + esc(niceDate(r.date)) + '</td>' +
          '<td><strong>' + esc(r.ac || '') + '</strong></td>' +
          '<td class="mono">' + esc(r.woNo) + '</td>' +
          '<td>' + esc(r.consumableReq) + '</td>' +
          '<td>' + esc(r.qty) + '</td>' +
          '<td>' + statusPill(r.consumableAvail) + '</td>' +
          '<td>' + statusPill(r.consumableOrder) + '</td>' +
          '<td>' + esc(r.partReq) + '</td>' +
          '<td>' + statusPill(r.partAvail) + '</td>' +
          '<td>' + statusPill(r.partOrder) + '</td>' +
        '</tr>';
      }).join('');
    }
    $('matCount').textContent = rows.length + ' record' + (rows.length === 1 ? '' : 's');
  }

  function renderMaintTable() {
    var q = norm(($('maintSearch').value || ''));
    var rows = getMaintFor(state.selectedReg).filter(function (r) {
      if (!q) return true;
      var hay = [r.ac, r.date, r.woNo, r.description, r.status, r.closingDate, r.drcNo, r.drcStatus, r.reason, r.signedOff].join(' ').toLowerCase();
      return hay.indexOf(q) !== -1;
    });
    var tbody = $('maintTableBody');
    if (!rows.length) {
      tbody.innerHTML = '<tr class="empty-row"><td colspan="' + (state.isAdmin ? 11 : 10) + '">No maintenance records found for ' + esc(state.selectedReg) + '.</td></tr>';
    } else {
      tbody.innerHTML = rows.map(function (r) {
        return '<tr>' +
          '<td><strong>' + esc(r.ac) + '</strong></td>' +
          '<td>' + esc(niceDate(r.date)) + '</td>' +
          '<td class="mono">' + esc(r.woNo) + '</td>' +
          '<td>' + esc(r.description || '') + '</td>' +
          '<td>' + statusPill(r.status) + '</td>' +
          '<td>' + esc(niceDate(r.closingDate)) + '</td>' +
          '<td class="mono">' + esc(r.drcNo || '—') + '</td>' +
          '<td>' + statusPill(r.drcStatus) + '</td>' +
          '<td>' + esc(r.reason || '') + '</td>' +
          '<td>' + esc(r.signedOff || '') + '</td>' +
          '<td class="admin-only-col"><button type="button" class="btn btn-ghost btn-small" data-edit-maint="' + esc(r.rowNumber || '') + '">Edit</button></td>' +
        '</tr>';
      }).join('');
    }
    $('maintCount').textContent = rows.length + ' record' + (rows.length === 1 ? '' : 's');
  }

  function renderStoppageTable() {
    // Stoppage is derived from material (all aircraft) but we show selected AC by default; include AC column.
    syncStoppageFromMaterial();
    var rows = state.stoppage.filter(function (r) {
      return norm(r.ac) === norm(state.selectedReg) || norm(r.ac) === 'unassigned';
    });
    var tbody = $('stoppageTableBody');
    if (!rows.length) {
      tbody.innerHTML = '<tr class="empty-row"><td colspan="9">No work stoppage items for ' + esc(state.selectedReg) + '. (Items appear when a consumable/part order status is "On Order".)</td></tr>';
    } else {
      tbody.innerHTML = rows.map(function (r) {
        return '<tr>' +
          '<td>' + esc(niceDate(r.date)) + '</td>' +
          '<td><strong>' + esc(r.ac) + '</strong></td>' +
          '<td class="mono">' + esc(r.woNo) + '</td>' +
          '<td class="mono">' + esc(r.drcNo || '—') + '</td>' +
          '<td>' + esc(r.itemType) + '</td>' +
          '<td>' + esc(r.item) + '</td>' +
          '<td>' + esc(r.qty) + '</td>' +
          '<td>' + statusPill(r.orderStatus) + '</td>' +
          '<td>' + esc(r.reason) + '</td>' +
        '</tr>';
      }).join('');
    }
    $('stoppageCount').textContent = rows.length + ' item' + (rows.length === 1 ? '' : 's') + ' on hold';
    $('printStoppageDate').textContent = new Date().toLocaleString('en-GB');
  }
  // -------------------- WO form / preview --------------------
  function renderWoPreview() {
    var ac = getAc($('woAcReg').value || state.selectedReg);
    var v = function (id) { var el = $(id); return el ? el.value : ''; };
    var msn = v('woMsn') || ac.msn;
    var reg = v('woAcReg') || ac.reg;

    var title = esc(v('woTitle')) || '<span style="color:#888">[Title / Description of work]</span>';
    var instruction = esc(v('woInstruction')) || '<span style="color:#888">[Work instruction]</span>';
    var material = esc(v('woMaterial')) || '';

    var today = v('woDate') || isoDate(new Date());

    $('woSheet').innerHTML =
      '<div class="wo-sheet-header">' +
        '<div class="wo-sheet-company">AI ENGINEERING SERVICES LIMITED (AIESL)</div>' +
        '<div class="wo-sheet-company-sub">(A Government of India Company - CIN: U74210DL2004GOI125114)<br>' +
        '2nd Floor, CRA Building, Safdarjung Airport, New Delhi - 110003 | Ph: 011-24600705 / 011-20863703 | Email: mmd.nr@aiesl.in</div>' +
        '<div class="wo-sheet-approval">DGCA India CAR-145 Approval Certificate No.: IND.145.D00019</div>' +
        '<div class="wo-sheet-title-row">' +
          '<div>' +
            '<div class="wo-title-main">WORK ORDER</div>' +
            '<div style="font-size:8px;color:#444;margin-top:2px;">Form No.: AIESL/CAR-145/WO | Issue: 01 | Rev.: 00</div>' +
          '</div>' +
          '<div class="wo-title-meta">' +
            '<div class="wo-title-meta-row"><span class="wo-label">WP No.:</span> <span class="wo-meta-val">' + esc(v('woWpNo')) + '</span></div>' +
            '<div class="wo-title-meta-row"><span class="wo-label">WO No.:</span> <span class="wo-meta-val">' + esc(v('woNo')) + '</span></div>' +
          '</div>' +
        '</div>' +
      '</div>' +

      '<table class="wo-grid">' +
        '<colgroup><col style="width:18%"><col style="width:32%"><col style="width:18%"><col style="width:32%"></colgroup>' +
        '<tr>' +
          '<td class="wo-label">A/C Reg. No.</td><td class="wo-val">' + esc(reg) + '</td>' +
          '<td class="wo-label">Customer</td><td class="wo-val">' + esc(v('woCustomer') || 'Challenge Air') + '</td>' +
        '</tr>' +
        '<tr>' +
          '<td class="wo-label">A/C MSN</td><td class="wo-val">' + esc(msn) + '</td>' +
          '<td class="wo-label">ESN</td><td class="wo-val">' + esc(v('woEsn')) + '</td>' +
        '</tr>' +
        '<tr>' +
          '<td class="wo-label">Customer WO No./Ref.</td><td class="wo-val">' + esc(v('woCustomerRef')) + '</td>' +
          '<td class="wo-label">ATA</td><td class="wo-val">' + esc(v('woAta')) + '</td>' +
        '</tr>' +
        '<tr>' +
          '<td class="wo-label">Loc / Position</td><td class="wo-val">' + esc(v('woLoc')) + '</td>' +
          '<td class="wo-label">Date</td><td class="wo-val">' + esc(niceDate(today)) + '</td>' +
        '</tr>' +
        '<tr>' +
          '<td class="wo-label">Referral Manual No.</td><td class="wo-val">' + esc(v('woRefManual')) + '</td>' +
          '<td class="wo-label">Rev. No. &amp; Date</td><td class="wo-val">' + esc(v('woRev')) + '</td>' +
        '</tr>' +
        '<tr>' +
          '<td class="wo-label">Skill</td><td class="wo-val">' + esc(v('woSkill')) + '</td>' +
          '<td class="wo-label">Prepared by / Approved by</td><td class="wo-val">' + esc(v('woPreparedBy')) + (v('woApprovedBy') ? ' / ' + esc(v('woApprovedBy')) : '') + '</td>' +
        '</tr>' +
      '</table>' +

      '<div class="wo-section-title">Title / Description of Work</div>' +
      '<div class="wo-block">' + title + '</div>' +

      '<div class="wo-section-title">Special Tool / GSE</div>' +
      '<div class="wo-block">' + (esc(v('woSpecialTool')) || '<span style="color:#888">N/A</span>') + '</div>' +

      '<div class="wo-section-title">Material / Part Details</div>' +
      '<div class="wo-block">' + (material || '<span style="color:#888">N/A</span>') + '</div>' +

      '<table class="wo-instruction-rows">' +
        '<thead><tr>' +
          '<th style="width:8%">Sl. No.</th>' +
          '<th style="width:62%">Description of Work Instruction</th>' +
          '<th style="width:12%">Tech.</th>' +
          '<th style="width:18%">AME Sign &amp; Stamp</th>' +
        '</tr></thead>' +
        '<tbody><tr>' +
          '<td style="text-align:center;">1</td>' +
          '<td class="instr-cell">' + instruction + '</td>' +
          '<td></td>' +
          '<td></td>' +
        '</tr></tbody>' +
      '</table>' +

      '<div class="wo-section-title">PARTS REMOVAL &amp; INSTALLATION RECORD</div>' +
      '<table class="wo-instruction-rows wo-parts-table">' +
        '<thead><tr>' +
          '<th style="width:5%">Item</th>' +
          '<th style="width:12%">Removed P/N</th>' +
          '<th style="width:11%">Removed S/N</th>' +
          '<th style="width:9%">TSN / TSI</th>' +
          '<th style="width:14%">Condition / Reason</th>' +
          '<th style="width:12%">Installed P/N</th>' +
          '<th style="width:11%">Installed S/N</th>' +
          '<th style="width:14%">Cert / 8130 / Trace</th>' +
          '<th style="width:12%">By / Date</th>' +
        '</tr></thead>' +
        '<tbody>' +
          [1,2,3,4,5,6].map(function (n) {
            return '<tr><td style="text-align:center;">' + n + '</td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr>';
          }).join('') +
        '</tbody>' +
      '</table>' +
      '<div class="wo-footer-note" style="margin-top:4px;">Ensure all installed parts have valid traceability / airworthiness approval documentation attached (8130-3, EASA Form 1, or equivalent) and the original copy is attached with this work order.</div>' +

      '<div class="wo-section-title">DEFECTS, DEVIATIONS &amp; ADDITIONAL/DEFERRAL WORK DETAILS</div>' +
      '<table class="wo-grid wo-defect-grid">' +
        '<colgroup><col style="width:24%"><col style="width:26%"><col style="width:24%"><col style="width:26%"></colgroup>' +
        '<tr>' +
          '<td class="wo-label">Additional Work / Defect Description</td>' +
          '<td class="wo-val" colspan="3" style="height:42px;vertical-align:top;">Describe finding, cause, corrective action and any engineering disposition:</td>' +
        '</tr>' +
        '<tr>' +
          '<td class="wo-label">Total no. of DRC/NRC / Extra Work attached</td><td class="wo-val"></td>' +
          '<td class="wo-label">Engineering Order No.</td><td class="wo-val"></td>' +
        '</tr>' +
        '<tr>' +
          '<td class="wo-label">Deviation / Concession</td><td class="wo-val"></td>' +
          '<td class="wo-label">Customer Approval</td><td class="wo-val"></td>' +
        '</tr>' +
        '<tr>' +
          '<td class="wo-label">Occurrence Report</td><td class="wo-val">☐ Not required &nbsp; ☐ Filed - Ref: ____________</td>' +
          '<td class="wo-label">Regulator Notified</td><td class="wo-val">☐ DGCA India &nbsp; ☐ EASA &nbsp; ☐ FAA &nbsp; ☐ Other: ______ &nbsp; ☐ N/A</td>' +
        '</tr>' +
      '</table>' +

      '<div class="wo-cert-block">' +
        '<strong>FINAL CERTIFICATION &amp; RELEASE TO SERVICE</strong><br>' +
        'Certified that the work specified except as otherwise specified was carried out in accordance with CAR 145 and in respect to that the aircraft/aircraft component is considered ready for release to service.' +
        '<div class="wo-cert-row">' +
          '<div><span class="wo-label">Approval No.:</span> IND.145.D00019</div>' +
          '<div><span class="wo-label">Date:</span> ____________________</div>' +
          '<div><span class="wo-label">AME Sign/Stamp:</span> ____________________</div>' +
        '</div>' +
      '</div>' +
      '<div class="wo-footer-note">' +
        'Inspection Office/QC Remarks: Scrutiny Done / Scanned and uploaded to ERP Server / Handed over to Customer.' +
        '<div style="margin-top:14px;"><span class="wo-label">Sign &amp; Stamped:</span> ________________________________</div>' +
      '</div>';
  }

  function clearWoForm() {
    var ids = ['woWpNo','woNo','woCustomerRef','woAta','woEsn','woLoc','woRefManual','woRev','woSkill','woPreparedBy','woApprovedBy','woDate','woSpecialTool','woMaterial','woInstruction','woTitle'];
    ids.forEach(function (id) { var el = $(id); if (el) el.value = ''; });
    $('woCustomer').value = 'Challenge Air';
    $('woAcReg').value = state.selectedReg;
    $('woMsn').value = getAc().msn;
    $('woMsn').dataset.touched = '';
    renderWoPreview();
  }
  // -------------------- Actions / Events --------------------
  function bindEvents() {
    // Nav
    qa('.nav-item[data-tab]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        setActiveTab(btn.getAttribute('data-tab'));
        closeMobileSidebar();
      });
    });

    // Mobile nav toggle
    $('mobileNavToggle').addEventListener('click', function () {
      var sb = $('sidebar');
      var open = sb.classList.toggle('open');
      $('mobileNavToggle').setAttribute('aria-expanded', open ? 'true' : 'false');
    });

    // Aircraft select
    $('acSelect').addEventListener('change', function (e) {
      state.selectedReg = e.target.value;
      // sync WO form defaults when user hasn't typed MSN manually
      if (!$('woMsn').dataset.touched) $('woMsn').value = getAc().msn;
      $('woAcReg').value = state.selectedReg;
      renderAll();
    });

    // Refresh
    $('refreshBtn').addEventListener('click', function () { loadAllData(); });
    $('btnStoppageRefresh').addEventListener('click', function () { loadAllData(); });

    // Embedded Google Sheet views
    $('btnMatEmbed').addEventListener('click', function () {
      toggleEmbed('matEmbedPanel', 'matEmbedFrame', 'MATERIAL');
    });
    $('btnMaintEmbed').addEventListener('click', function () {
      toggleEmbed('maintEmbedPanel', 'maintEmbedFrame', 'MAINTENANCE');
    });
    qa('[data-close-embed]').forEach(function (el) {
      el.addEventListener('click', function () {
        var panel = $(el.getAttribute('data-close-embed'));
        if (panel) panel.style.display = 'none';
      });
    });

    // Search filters
    $('matSearch').addEventListener('input', renderMaterialTable);
    $('maintSearch').addEventListener('input', renderMaintTable);

    // Admin
    $('adminBtn').addEventListener('click', function () {
      if (state.isAdmin) {
        // sign out
        state.isAdmin = false;
        state.role = 'viewer';
        state.adminUser = '';
        state.adminName = '';
        state.adminToken = '';
        try { sessionStorage.removeItem('ca_admin'); } catch (e) {}
        syncAdminUi();
        if (state.activeTab === 'wo') setActiveTab('overview');
        toast('Signed out. Admin access disabled.', 'info');
        return;
      }
      openModal('adminModal');
    });
    $('adminForm').addEventListener('submit', handleAdminLogin);

    // Material modal
    $('btnAddMaterial').addEventListener('click', function () {
      if (!ensureAdmin()) return;
      prepMaterialForm();
      openModal('materialModal');
    });
    $('materialForm').addEventListener('submit', handleMaterialSave);

    // Maintenance modal
    $('btnAddMaint').addEventListener('click', function () {
      if (!ensureAdmin()) return;
      prepMaintForm();
      openModal('maintModal');
    });
    $('maintForm').addEventListener('submit', handleMaintSave);
    $('maintWoStatus').addEventListener('change', syncMaintReasonVisibility);
    $('maintDrcStatus').addEventListener('change', syncMaintReasonVisibility);
    $('maintAc').addEventListener('change', updateMaintDrcPreview);

    // Admin: Update WO Status
    $('btnUpdateWoStatus').addEventListener('click', function () {
      if (!ensureAdmin('Admin login required to update WO status.')) return;
      prepWoStatusForm();
      openModal('woStatusModal');
    });
    $('woStatusForm').addEventListener('submit', handleWoStatusSave);
    $('wsAc').addEventListener('change', function () { populateWoDatalist('wsWoList', $('wsAc').value); });
    $('wsStatus').addEventListener('change', syncWoStatusReasonVisibility);

    // Admin: Enter / Update DRC Records
    $('btnAddDrc').addEventListener('click', function () {
      if (!ensureAdmin('Admin login required to enter DRC records.')) return;
      prepDrcForm();
      openModal('drcModal');
    });
    $('drcForm').addEventListener('submit', handleDrcSave);
    $('drcAc').addEventListener('change', function () {
      populateWoDatalist('drcWoList', $('drcAc').value);
      if (!$('drcNoInput').value) $('drcNoInput').placeholder = 'Auto-generated (e.g. ' + ($('drcAc').value || state.selectedReg) + '/001)';
    });
    $('drcWoStatus').addEventListener('change', syncDrcReasonVisibility);
    $('drcStatusInput').addEventListener('change', syncDrcReasonVisibility);
    $('maintTableBody').addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('[data-edit-maint]') : null;
      if (!btn) return;
      if (!ensureAdmin('Admin login required to edit maintenance records.')) return;
      var rowNum = Number(btn.getAttribute('data-edit-maint') || 0);
      var row = state.maintenance.filter(function (r) { return Number(r.rowNumber) === rowNum; })[0] || null;
      prepDrcForm(row || null, rowNum || 0);
      openModal('drcModal');
    });

    // WO form
    $('woForm').addEventListener('input', function (e) {
      if (e.target && e.target.id === 'woMsn') e.target.dataset.touched = '1';
      if (e.target && e.target.id === 'woAcReg') {
        // when AC changes in form, update MSN if not manually touched
        var ac = getAc(e.target.value);
        if (!$('woMsn').dataset.touched) $('woMsn').value = ac.msn;
      }
      renderWoPreview();
    });
    $('woForm').addEventListener('change', renderWoPreview);
    $('btnWoClear').addEventListener('click', clearWoForm);
    $('btnWoPrint').addEventListener('click', function () { printSection('wo'); });

    // Stoppage
    $('btnStoppagePrint').addEventListener('click', function () { printSection('stoppage'); });
    $('btnCopyStoppageLink').addEventListener('click', copyStoppageLink);

    // Modal close handlers
    qa('[data-close-modal]').forEach(function (el) {
      el.addEventListener('click', function () {
        closeModal(el.getAttribute('data-close-modal'));
      });
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        qa('.modal.show').forEach(function (m) { closeModal(m.id); });
      }
    });
  }

  function setActiveTab(tab) {
    if (tab === 'wo' && !state.isAdmin) tab = 'overview';
    state.activeTab = tab;
    qa('.nav-item[data-tab]').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-tab') === tab);
    });
    qa('.tab-panel').forEach(function (p) {
      p.classList.toggle('active', p.id === 'tab-' + tab);
    });
    var label = {
      overview: 'Overview',
      material: 'Material Information',
      wo: 'Create Additional WO',
      maintenance: 'Maintenance Records',
      stoppage: 'Work Stoppage'
    }[tab] || 'Overview';
    $('mobileNavLabel').textContent = label;
  }

  function closeMobileSidebar() {
    $('sidebar').classList.remove('open');
    $('mobileNavToggle').setAttribute('aria-expanded', 'false');
  }

  function openModal(id) {
    var m = $(id);
    if (!m) return;
    m.classList.add('show');
    m.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    // focus first input
    var first = m.querySelector('input:not([readonly]):not([type="hidden"]), select, textarea, button');
    if (first) setTimeout(function () { first.focus(); }, 30);
  }
  function closeModal(id) {
    var m = $(id);
    if (!m) return;
    m.classList.remove('show');
    m.setAttribute('aria-hidden', 'true');
    if (id === 'adminModal') resetAdminModal();
    if (!qa('.modal.show').length) document.body.style.overflow = '';
  }

  function ensureAdmin(message) {
    if (state.isAdmin) return true;
    toast(message || 'Admin login required.', 'info');
    openModal('adminModal');
    return false;
  }

  function syncAdminUi() {
    document.body.classList.toggle('is-admin', state.isAdmin);
    $('adminBtnLabel').textContent = state.isAdmin ? ('Admin: ' + state.adminUser) : 'Admin login';
    // Visibility of .admin-only-nav, .admin-only and .admin-only-col is controlled by body.is-admin in CSS.
    renderMaintTable();
  }

  function resetAdminModal() {
    state.pendingOtpToken = '';
    state.pendingSap = '';
    if (!$('adminForm')) return;
    $('adminForm').reset();
    $('adminLoginStep').hidden = false;
    $('adminPwdStep').hidden = true;
    $('adminSubmitBtn').textContent = 'Sign in';
    $('adminFormMsg').className = 'form-message';
    $('adminFormMsg').textContent = '';
  }

  function showPasswordStep(sap, msg) {
    state.pendingSap = sap;
    $('adminLoginStep').hidden = true;
    $('adminPwdStep').hidden = false;
    $('adminSubmitBtn').textContent = 'Set password & sign in';
    showFormMsg(msg, 'First login detected. Set your permanent password (minimum 6 characters).', 'info');
    setTimeout(function () { $('adminNewPwd').focus(); }, 30);
  }

  function completeAdminLogin(sapNo, name, token) {
    state.isAdmin = true;
    state.role = 'admin';
    state.adminUser = sapNo;
    state.adminName = name || '';
    state.adminToken = token || '';
    state.pendingOtpToken = '';
    state.pendingSap = '';
    try {
      sessionStorage.setItem('ca_admin', JSON.stringify({ sapNo: sapNo, name: name || '', token: token || '' }));
    } catch (e) {}
    closeModal('adminModal');
    syncAdminUi();
    toast('Admin signed in (SAP ' + sapNo + ').', 'success');
  }

  async function restoreAdminSession() {
    if (!hasBackend()) return;
    var saved = null;
    try { saved = JSON.parse(sessionStorage.getItem('ca_admin') || 'null'); } catch (e) {}
    if (!saved || !saved.token) return;
    try {
      var res = await apiPost({ action: 'session', token: saved.token });
      if (res && res.ok) {
        state.isAdmin = true;
        state.role = 'admin';
        state.adminUser = res.sapNo || saved.sapNo;
        state.adminName = res.name || saved.name || '';
        state.adminToken = saved.token;
        syncAdminUi();
      } else {
        try { sessionStorage.removeItem('ca_admin'); } catch (e) {}
      }
    } catch (err) {
      // Ignore; the user can sign in manually.
    }
  }

  async function handleAdminLogin(e) {
    e.preventDefault();
    var msg = $('adminFormMsg');
    msg.className = 'form-message';
    msg.textContent = '';

    // Step 2: first-login password setup
    if (state.pendingOtpToken) {
      var p1 = $('adminNewPwd').value;
      var p2 = $('adminConfirmPwd').value;
      if (p1.length < 6) { showFormMsg(msg, 'New password must be at least 6 characters.', 'error'); return; }
      if (p1 !== p2) { showFormMsg(msg, 'Passwords do not match.', 'error'); return; }
      if (p1 === String(CFG.DEMO_OTP || '8888')) { showFormMsg(msg, 'New password cannot be the one-time password.', 'error'); return; }
      if (hasBackend()) {
        try {
          var resPwd = await apiPost({
            action: 'setPassword',
            sapNo: state.pendingSap,
            otpToken: state.pendingOtpToken,
            newPassword: p1
          });
          if (!resPwd || resPwd.ok === false) throw new Error((resPwd && resPwd.error) || 'Could not set password.');
          completeAdminLogin(resPwd.sapNo || state.pendingSap, resPwd.name || '', resPwd.token || '');
        } catch (err) {
          showFormMsg(msg, 'Could not set password: ' + err.message, 'error');
        }
      } else {
        try { localStorage.setItem('ca_demo_pwd_' + state.pendingSap, p1); } catch (err) {}
        completeAdminLogin(state.pendingSap, '', 'DEMO');
      }
      return;
    }

    // Step 1: SAP no. + password / one-time password
    var sap = $('adminId').value.trim();
    var pwd = $('adminPin').value;
    if (!sap || !pwd) {
      showFormMsg(msg, 'Please enter SAP no. and password / one-time password.', 'error');
      return;
    }

    if (hasBackend()) {
      try {
        var res = await apiPost({ action: 'login', sapNo: sap, password: pwd });
        if (!res || res.ok === false) throw new Error((res && res.error) || 'Invalid credentials.');
        if (res.requirePasswordChange) {
          state.pendingOtpToken = res.otpToken;
          showPasswordStep(res.sapNo || sap, msg);
          return;
        }
        completeAdminLogin(res.sapNo || sap, res.name || '', res.token || '');
      } catch (err) {
        showFormMsg(msg, 'Login failed: ' + err.message, 'error');
      }
    } else {
      // Demo mode: any SAP no. with OTP 8888 on first login, then local password.
      var demoKey = 'ca_demo_pwd_' + sap;
      var savedPwd = null;
      try { savedPwd = localStorage.getItem(demoKey); } catch (err) {}
      if (!savedPwd) {
        if (pwd !== String(CFG.DEMO_OTP || '8888')) {
          showFormMsg(msg, 'Demo mode: first login with any SAP no. and OTP ' + String(CFG.DEMO_OTP || '8888') + '.', 'error');
          return;
        }
        state.pendingOtpToken = 'DEMO';
        showPasswordStep(sap, msg);
        return;
      }
      if (pwd !== savedPwd) {
        showFormMsg(msg, 'Invalid password.', 'error');
        return;
      }
      completeAdminLogin(sap, '', 'DEMO');
    }
  }

  function showFormMsg(el, text, type) {
    el.textContent = text;
    el.className = 'form-message show ' + (type || 'info');
  }
  // -------------------- Material form --------------------
  function prepMaterialForm() {
    $('materialForm').reset();
    $('matDate').value = isoDate(new Date());
    $('matAc').value = state.selectedReg;
    $('matFormMsg').className = 'form-message';
    $('matFormMsg').textContent = '';
  }

  async function handleMaterialSave(e) {
    e.preventDefault();
    if (!ensureAdmin()) return;
    var msg = $('matFormMsg');
    msg.className = 'form-message';

    var record = {
      date: $('matDate').value,
      ac: $('matAc').value,
      woNo: $('matWoNo').value.trim(),
      consumableReq: $('matConsumableReq').value.trim(),
      qty: $('matQty').value,
      consumableAvail: $('matConsumableAvail').value,
      consumableOrder: $('matConsumableOrder').value,
      partReq: $('matPartReq').value.trim(),
      partAvail: $('matPartAvail').value,
      partOrder: $('matPartOrder').value
    };

    if (!record.date || !record.ac || !record.woNo) {
      showFormMsg(msg, 'Date, A/C Reg. and AIESL WO No. are required.', 'error');
      return;
    }

    var btn = $('matSaveBtn');
    btn.disabled = true;
    btn.textContent = 'Saving...';

    try {
      if (hasBackend()) {
        var res = await adminPost({
          action: 'addMaterial',
          userId: state.adminUser,
          record: record
        });
        if (!res || res.ok === false) throw new Error((res && res.error) || 'Save failed');
        // refresh to reflect server truth
        await loadAllData();
      } else {
        // Demo/local
        state.material.unshift(record);
        syncStoppageFromMaterial();
        // Also simulate adding to Work Stoppage tab when on order
        renderAll();
      }
      closeModal('materialModal');
      toast('Material record saved.', 'success');
      // If we are on stoppage tab, it is already re-rendered; highlight if on-order
      if (isOnOrder(record.consumableOrder) || isOnOrder(record.partOrder)) {
        toast('Work stoppage list updated (On Order item).', 'info');
      }
    } catch (err) {
      console.error(err);
      showFormMsg(msg, 'Could not save: ' + err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Save to Google Sheet';
    }
  }

  // -------------------- Maintenance form --------------------
  function prepMaintForm() {
    $('maintForm').reset();
    $('maintDate').value = isoDate(new Date());
    $('maintAc').value = state.selectedReg;
    $('maintDesc').value = '';
    $('maintClosingDate').value = '';
    $('maintWoStatus').value = 'Open';
    $('maintDrcStatus').value = '';
    $('maintReason').value = '';
    $('maintFormMsg').className = 'form-message';
    $('maintFormMsg').textContent = '';
    syncMaintReasonVisibility();
    updateMaintDrcPreview();
  }

  function syncMaintReasonVisibility() {
    var woStatus = $('maintWoStatus').value;
    var drcStatus = $('maintDrcStatus').value;
    var show = (norm(woStatus) === 'under progress' || norm(drcStatus) === 'under progress');
    $('maintReasonWrap').style.display = show ? '' : 'none';
    $('maintReason').required = show;
    updateMaintDrcPreview();
  }

  function nextDrcNoFor(ac) {
    // Generate next DRC sequence per A/C in format REG/001
    var maxN = 0;
    var prefix = ac + '/';
    state.maintenance.forEach(function (r) {
      if (norm(r.ac) !== norm(ac)) return;
      var v = String(r.drcNo || '').trim();
      if (v.toUpperCase().indexOf(prefix.toUpperCase()) === 0) {
        var n = parseInt(v.slice(prefix.length), 10);
        if (!isNaN(n) && n > maxN) maxN = n;
      }
    });
    return prefix + String(maxN + 1).padStart(3, '0');
  }

  function updateMaintDrcPreview() {
    var drcStatus = $('maintDrcStatus').value;
    var ac = $('maintAc').value || state.selectedReg;
    if (drcStatus) {
      // Preview next number (actual is confirmed by backend on save)
      $('maintDrcNo').value = nextDrcNoFor(ac);
    } else {
      $('maintDrcNo').value = '';
    }
  }

  async function handleMaintSave(e) {
    e.preventDefault();
    if (!ensureAdmin()) return;
    var msg = $('maintFormMsg');
    msg.className = 'form-message';

    var record = {
      ac: $('maintAc').value,
      woNo: $('maintWoNo').value.trim(),
      description: $('maintDesc').value.trim(),
      status: $('maintWoStatus').value,
      date: $('maintDate').value,
      drcNo: $('maintDrcNo').value.trim(),
      drcStatus: $('maintDrcStatus').value,
      reason: $('maintReason').value.trim(),
      closingDate: $('maintClosingDate').value,
      signedOff: state.adminUser || ''
    };

    if (!record.ac || !record.woNo || !record.status || !record.date) {
      showFormMsg(msg, 'A/C, WO No., WO Status and Date are required.', 'error');
      return;
    }
    var needsReason = (norm(record.status) === 'under progress' || norm(record.drcStatus) === 'under progress');
    if (needsReason && !record.reason) {
      showFormMsg(msg, 'Please enter a reason for "Under Progress".', 'error');
      return;
    }
    // If DRC status is provided but no DRC number, generate one.
    if (record.drcStatus && !record.drcNo) {
      record.drcNo = nextDrcNoFor(record.ac);
      $('maintDrcNo').value = record.drcNo;
    }
    // If no DRC status, no DRC number.
    if (!record.drcStatus) record.drcNo = '';

    var btn = $('maintSaveBtn');
    btn.disabled = true;
    btn.textContent = 'Saving...';

    try {
      if (hasBackend()) {
        var res = await adminPost({
          action: 'addMaintenance',
          userId: state.adminUser,
          record: record
        });
        if (!res || res.ok === false) throw new Error((res && res.error) || 'Save failed');
        // If backend assigned a DRC number, trust it
        if (res.drcNo) record.drcNo = res.drcNo;
        await loadAllData();
      } else {
        state.maintenance.unshift({
          ac: record.ac, woNo: record.woNo, description: record.description,
          status: record.status, date: record.date, drcNo: record.drcNo,
          drcStatus: record.drcStatus, reason: record.reason,
          closingDate: record.closingDate, signedOff: record.signedOff
        });
        renderAll();
      }
      closeModal('maintModal');
      toast('Maintenance record saved.', 'success');
    } catch (err) {
      console.error(err);
      showFormMsg(msg, 'Could not save: ' + err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Save to Google Sheet';
    }
  }
  // -------------------- Admin: Update WO Status & DRC Records --------------------
  function populateWoDatalist(listId, ac) {
    var el = $(listId);
    if (!el) return;
    var seen = {};
    var opts = state.wo.concat(state.maintenance).filter(function (r) {
      if (!r.woNo) return false;
      if (ac && String(r.ac || '').trim() && norm(r.ac) !== norm(ac)) return false;
      return true;
    }).map(function (r) {
      var v = String(r.woNo).trim();
      if (!v || seen[norm(v)]) return '';
      seen[norm(v)] = 1;
      return '<option value="' + esc(v) + '"></option>';
    }).filter(Boolean);
    el.innerHTML = opts.join('');
  }

  function prepWoStatusForm() {
    $('woStatusForm').reset();
    $('wsAc').value = state.selectedReg;
    $('wsDate').value = isoDate(new Date());
    $('wsClosingDate').value = '';
    $('wsDesc').value = '';
    $('wsReason').value = '';
    populateWoDatalist('wsWoList', state.selectedReg);
    $('wsFormMsg').className = 'form-message';
    $('wsFormMsg').textContent = '';
    syncWoStatusReasonVisibility();
  }

  function syncWoStatusReasonVisibility() {
    var show = norm($('wsStatus').value) === 'under progress';
    $('wsReasonWrap').style.display = show ? '' : 'none';
    $('wsReason').required = show;
  }

  async function handleWoStatusSave(e) {
    e.preventDefault();
    if (!ensureAdmin('Admin login required to update WO status.')) return;
    var msg = $('wsFormMsg');
    msg.className = 'form-message';
    var payload = {
      ac: $('wsAc').value,
      woNo: $('wsWoNo').value.trim(),
      status: $('wsStatus').value,
      date: $('wsDate').value,
      closingDate: $('wsClosingDate').value,
      description: $('wsDesc').value.trim(),
      reason: $('wsReason').value.trim()
    };
    if (!payload.ac || !payload.woNo || !payload.status) {
      showFormMsg(msg, 'A/C, WO No. and WO Status are required.', 'error');
      return;
    }
    if (norm(payload.status) === 'under progress' && !payload.reason) {
      showFormMsg(msg, 'Please enter a reason for "Under Progress".', 'error');
      return;
    }
    var btn = $('wsSaveBtn');
    btn.disabled = true;
    btn.textContent = 'Updating...';
    try {
      if (hasBackend()) {
        var res = await adminPost(Object.assign({ action: 'updateWoStatus' }, payload));
        if (!res || res.ok === false) throw new Error((res && res.error) || 'Update failed');
        await loadAllData();
      } else {
        var matched = state.maintenance.filter(function (r) {
          return norm(r.ac) === norm(payload.ac) && norm(r.woNo) === norm(payload.woNo);
        });
        if (!matched.length) {
          state.maintenance.unshift(Object.assign({ drcNo: '', drcStatus: '', signedOff: state.adminUser }, payload));
        } else {
          matched.forEach(function (r) {
            r.status = payload.status;
            if (payload.date) r.date = payload.date;
            if (payload.reason) r.reason = payload.reason;
            r.signedOff = state.adminUser;
          });
        }
        renderAll();
      }
      closeModal('woStatusModal');
      toast('WO status updated.', 'success');
    } catch (err) {
      showFormMsg(msg, 'Could not update WO status: ' + err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Update WO Status';
    }
  }

  function prepDrcForm(row, rowNumber) {
    state.editingDrcRow = Number(rowNumber || (row && row.rowNumber) || 0);
    $('drcForm').reset();
    $('drcAc').value = (row && row.ac) || state.selectedReg;
    $('drcWoNo').value = (row && row.woNo) || '';
    $('drcWoStatus').value = (row && row.status) || '';
    $('drcStatusInput').value = (row && row.drcStatus) || 'Open';
    $('drcNoInput').value = (row && row.drcNo) || '';
    $('drcDate').value = (row && row.date) || isoDate(new Date());
    $('drcClosingDate').value = (row && row.closingDate) || '';
    $('drcDesc').value = (row && row.description) || '';
    $('drcReason').value = (row && row.reason) || '';
    populateWoDatalist('drcWoList', $('drcAc').value);
    $('drcModalTitle').textContent = state.editingDrcRow ? 'Update DRC Record' : 'Enter DRC Record';
    $('drcSaveBtn').textContent = state.editingDrcRow ? 'Update DRC Record' : 'Save DRC Record';
    $('drcFormMsg').className = 'form-message';
    $('drcFormMsg').textContent = '';
    if (!state.editingDrcRow && !$('drcNoInput').value) {
      $('drcNoInput').placeholder = 'Auto-generated (e.g. ' + ($('drcAc').value || state.selectedReg) + '/001)';
    }
    syncDrcReasonVisibility();
  }

  function syncDrcReasonVisibility() {
    var show = (norm($('drcWoStatus').value) === 'under progress' || norm($('drcStatusInput').value) === 'under progress');
    $('drcReasonWrap').style.display = show ? '' : 'none';
    $('drcReason').required = show;
  }

  async function handleDrcSave(e) {
    e.preventDefault();
    if (!ensureAdmin('Admin login required to enter DRC records.')) return;
    var msg = $('drcFormMsg');
    msg.className = 'form-message';
    var payload = {
      rowNumber: state.editingDrcRow,
      ac: $('drcAc').value,
      woNo: $('drcWoNo').value.trim(),
      woStatus: $('drcWoStatus').value,
      drcStatus: $('drcStatusInput').value,
      drcNo: $('drcNoInput').value.trim(),
      date: $('drcDate').value,
      closingDate: $('drcClosingDate').value,
      description: $('drcDesc').value.trim(),
      reason: $('drcReason').value.trim()
    };
    if (!payload.ac || !payload.woNo || !payload.drcStatus) {
      showFormMsg(msg, 'A/C, WO No. and DRC Status are required.', 'error');
      return;
    }
    if (norm(payload.woStatus) === 'under progress' || norm(payload.drcStatus) === 'under progress') {
      if (!payload.reason) {
        showFormMsg(msg, 'Please enter a reason for "Under Progress".', 'error');
        return;
      }
    }
    var btn = $('drcSaveBtn');
    btn.disabled = true;
    btn.textContent = 'Saving...';
    try {
      if (hasBackend()) {
        var res = await adminPost(Object.assign({ action: 'saveDrc' }, payload));
        if (!res || res.ok === false) throw new Error((res && res.error) || 'Save failed');
        await loadAllData();
      } else {
        var target = state.maintenance.filter(function (r) {
          return payload.rowNumber ? Number(r.rowNumber) === payload.rowNumber :
            (norm(r.ac) === norm(payload.ac) && norm(r.drcNo) === norm(payload.drcNo) && !!payload.drcNo);
        })[0];
        var drcNo = payload.drcNo || nextDrcNoFor(payload.ac);
        if (target) {
          target.drcNo = drcNo;
          target.drcStatus = payload.drcStatus;
          if (payload.woStatus) target.status = payload.woStatus;
          if (payload.date) target.date = payload.date;
          if (payload.reason || norm(payload.drcStatus) === 'under progress') target.reason = payload.reason;
          target.signedOff = state.adminUser;
        } else {
          state.maintenance.unshift({
            ac: payload.ac, woNo: payload.woNo,
            status: payload.woStatus || 'Open', date: payload.date || isoDate(new Date()),
            drcNo: drcNo, drcStatus: payload.drcStatus, reason: payload.reason,
            signedOff: state.adminUser
          });
        }
        renderAll();
      }
      closeModal('drcModal');
      toast(state.editingDrcRow ? 'DRC record updated.' : 'DRC record saved.', 'success');
    } catch (err) {
      showFormMsg(msg, 'Could not save DRC record: ' + err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = state.editingDrcRow ? 'Update DRC Record' : 'Save DRC Record';
    }
  }

  // -------------------- Print / Share --------------------
  function printSection(which) {
    document.body.classList.remove('print-wo', 'print-stoppage');
    if (which === 'wo') {
      // ensure preview is up to date
      renderWoPreview();
      document.body.classList.add('print-wo');
    } else if (which === 'stoppage') {
      renderStoppageTable();
      document.body.classList.add('print-stoppage');
    }
    // Give layout a tick then print
    setTimeout(function () {
      window.print();
      // cleanup after print dialog closes (some browsers block; also onafterprint)
      setTimeout(function () {
        document.body.classList.remove('print-wo', 'print-stoppage');
      }, 300);
    }, 60);
  }

  window.addEventListener('afterprint', function () {
    document.body.classList.remove('print-wo', 'print-stoppage');
  });

  async function copyStoppageLink() {
    // Single stable shareable link — does NOT change with the selected aircraft or on refresh.
    // Priority: explicit SHAREABLE_LINK > Work Stoppage sheet tab link > sheet URL > dashboard Work Stoppage view.
    var tabs = CFG.SHEET_TABS || {};
    var link = String(CFG.SHAREABLE_LINK || '').trim() ||
               String(tabs.WORK_STOPPAGE || '').trim() ||
               String(CFG.SHEET_URL || '').trim();
    if (!link) {
      link = window.location.origin + window.location.pathname + '?tab=stoppage';
    }
    try {
      await navigator.clipboard.writeText(link);
      toast('Shareable link copied.', 'success');
    } catch (e) {
      // Fallback
      var ta = document.createElement('textarea');
      ta.value = link;
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); toast('Shareable link copied.', 'success'); }
      catch (err) { prompt('Copy this link:', link); }
      document.body.removeChild(ta);
    }
  }

  // -------------------- Deep link / init --------------------
  function applyQueryParams() {
    var params = new URLSearchParams(window.location.search);
    var ac = params.get('ac');
    var tab = params.get('tab');
    if (ac) {
      var found = AIRCRAFT.some(function (a) { return norm(a.reg) === norm(ac); });
      if (found) state.selectedReg = ac.toUpperCase();
    }
    if (tab && ['overview','material','wo','maintenance','stoppage'].indexOf(tab) !== -1) {
      state.activeTab = tab;
    }
  }

  function initFromConfig() {
    // Populate aircraft selects from config
    var acSelect = $('acSelect');
    acSelect.innerHTML = AIRCRAFT.map(function (a) {
      return '<option value="' + esc(a.reg) + '">' + esc(a.reg) + ' &nbsp;·&nbsp; MSN ' + esc(a.msn) + '</option>';
    }).join('');

    // WO reg select
    var woReg = $('woAcReg');
    woReg.innerHTML = AIRCRAFT.map(function (a) {
      return '<option value="' + esc(a.reg) + '">' + esc(a.reg) + '</option>';
    }).join('');

    // Material/maint/WO status/DRC AC selects
    var matAc = $('matAc');
    var maintAc = $('maintAc');
    var wsAc = $('wsAc');
    var drcAc = $('drcAc');
    var opts = AIRCRAFT.map(function (a) {
      return '<option value="' + esc(a.reg) + '">' + esc(a.reg) + ' (MSN ' + esc(a.msn) + ')</option>';
    }).join('');
    matAc.innerHTML = opts;
    maintAc.innerHTML = opts;
    wsAc.innerHTML = opts;
    drcAc.innerHTML = opts;

    // Default dates
    $('woDate').value = isoDate(new Date());
    $('matDate').value = isoDate(new Date());
    $('maintDate').value = isoDate(new Date());

    // Default WO fields
    $('woAcReg').value = state.selectedReg;
    $('woMsn').value = getAc().msn;
    $('woCustomer').value = 'Challenge Air';
  }

  function showSetupIfNeeded() {
    // Show a small non-blocking hint on first load in demo mode.
    if (!hasBackend()) {
      // Open setup modal only when user clicks? We'll add a subtle toast and also wire the conn pill.
      // Make conn pill clickable to open setup.
      $('connPill').style.cursor = 'pointer';
      $('connPill').addEventListener('click', function () { openModal('setupModal'); });
      $('connPill').title = 'Demo mode - click for backend setup instructions';
    } else {
      $('connPill').style.cursor = 'default';
    }
  }

  async function init() {
    applyQueryParams();
    initFromConfig();
    bindEvents();
    syncAdminUi();
    setActiveTab(state.activeTab);

    // Apply selected AC to UI
    $('acSelect').value = state.selectedReg;
    $('woAcReg').value = state.selectedReg;
    $('woMsn').value = getAc().msn;

    showSetupIfNeeded();
    renderWoPreview();
    await loadAllData();
    await restoreAdminSession();

    // Optional auto-refresh
    var ms = Number(CFG.AUTO_REFRESH_MS || 0);
    if (ms > 0 && hasBackend()) {
      setInterval(function () { loadAllData(); }, ms);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

})();
