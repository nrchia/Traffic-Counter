'use strict';

// ══════════════════════════════════════
// CONSTANTS
// ══════════════════════════════════════
const MVT_COLORS = { L: '#3b82f6', T: '#22c55e', R: '#f97316', U: '#a855f7' };
const DIR_ORDER  = ['N', 'S', 'E', 'W'];
const INTERVAL_MS = 15 * 60 * 1000;

// ══════════════════════════════════════
// STATE
// ══════════════════════════════════════
const state = {
  screen: 'setup',
  config: {
    locationName: '',
    countDate: todayISO(),
    northArrowRotation: 0,
    activeDirections: ['N', 'S', 'E', 'W'],
    approaches: {
      N: { streetName: 'North St',  movements: { L: true,  T: true, R: true,  U: false } },
      S: { streetName: 'South St',  movements: { L: true,  T: true, R: true,  U: false } },
      E: { streetName: 'East St',   movements: { L: true,  T: true, R: true,  U: false } },
      W: { streetName: 'West St',   movements: { L: true,  T: true, R: true,  U: false } },
    }
  },
  counts: {},           // key: "ISO_DIR_MVT" → integer
  timerId: null,
  wakeLock: null,
  lastIntervalISO: null,
};

// ══════════════════════════════════════
// UTILITIES
// ══════════════════════════════════════
function todayISO() {
  return new Date().toISOString().split('T')[0];
}

function getIntervalStart(date = new Date()) {
  const d = new Date(date);
  d.setMinutes(Math.floor(d.getMinutes() / 15) * 15);
  d.setSeconds(0, 0);
  return d;
}

function fmtTime(date) {
  return date.toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function fmtInterval(date) {
  const s = getIntervalStart(date);
  const e = new Date(s.getTime() + INTERVAL_MS);
  const f = d => d.toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit' });
  return `${f(s)}–${f(e)}`;
}

function countKey(dir, mvt, date = new Date()) {
  return `${getIntervalStart(date).toISOString()}_${dir}_${mvt}`;
}

function currentCount(dir, mvt) {
  return state.counts[countKey(dir, mvt)] || 0;
}

function totalCount(dir, mvt) {
  const suffix = `_${dir}_${mvt}`;
  return Object.entries(state.counts)
    .filter(([k]) => k.endsWith(suffix))
    .reduce((s, [, v]) => s + v, 0);
}

function activeApproaches() {
  return DIR_ORDER
    .filter(d => state.config.activeDirections.includes(d))
    .map(d => ({ dir: d, ...state.config.approaches[d] }));
}

function enabledMvts(dir) {
  return ['L', 'T', 'R', 'U'].filter(m => state.config.approaches[dir].movements[m]);
}

function allIntervals() {
  const keys = Object.keys(state.counts);
  if (!keys.length) return [];
  const isos = [...new Set(keys.map(k => k.split('_')[0]))].sort();
  const min  = new Date(isos[0]);
  const max  = new Date(isos[isos.length - 1]);
  const out  = [];
  for (let d = new Date(min); d <= max; d = new Date(d.getTime() + INTERVAL_MS)) {
    out.push(new Date(d));
  }
  return out;
}

function saveState() {
  try {
    localStorage.setItem('tc', JSON.stringify({ config: state.config, counts: state.counts }));
  } catch(e) {}
}

function loadState() {
  try {
    const s = JSON.parse(localStorage.getItem('tc'));
    if (s) {
      Object.assign(state.config, s.config);
      Object.assign(state.counts, s.counts || {});
    }
  } catch(e) {}
}

// ══════════════════════════════════════
// SETUP SCREEN
// ══════════════════════════════════════
function renderSetup() {
  document.getElementById('setup-screen').classList.remove('hidden');
  document.getElementById('counting-screen').classList.add('hidden');

  document.getElementById('location-name').value = state.config.locationName;
  document.getElementById('count-date').value     = state.config.countDate || todayISO();

  DIR_ORDER.forEach(dir => {
    const el = document.getElementById(`toggle-${dir}`);
    if (el) el.checked = state.config.activeDirections.includes(dir);
  });

  renderApproachConfigs();
  initNorthArrow();

  const notice = document.getElementById('resume-notice');
  if (Object.keys(state.counts).length > 0) {
    notice.classList.remove('hidden');
  } else {
    notice.classList.add('hidden');
  }
}

function renderApproachConfigs() {
  const container = document.getElementById('approach-configs');
  container.innerHTML = '';

  DIR_ORDER.filter(d => state.config.activeDirections.includes(d)).forEach(dir => {
    const ap  = state.config.approaches[dir];
    const div = document.createElement('div');
    div.className = 'approach-config';
    div.innerHTML = `
      <div class="approach-config-header">
        <div class="dir-badge">${dir}</div>
        <input class="street-name-input" type="text"
               value="${ap.streetName}"
               placeholder="${dir} Street name"
               oninput="updateStreetName('${dir}', this.value)">
      </div>
      <div class="movement-toggles">
        ${['L','T','R','U'].map(m => `
          <button class="mvt-toggle ${ap.movements[m] ? 'active' : ''}"
                  style="${ap.movements[m] ? `background:${MVT_COLORS[m]}` : ''}"
                  onclick="toggleMovement('${dir}','${m}',this)">${m}</button>
        `).join('')}
        <span class="mvt-label">${enabledMvts(dir).join(', ')}</span>
      </div>`;
    container.appendChild(div);
  });
}

// ── Direction toggle ──
function toggleDirection(dir, on) {
  const active = state.config.activeDirections;
  if (!on && active.length <= 3) {
    document.getElementById(`toggle-${dir}`).checked = true;
    showBanner('Minimum 3 approaches required');
    return;
  }
  if (on) { if (!active.includes(dir)) active.push(dir); }
  else     { state.config.activeDirections = active.filter(d => d !== dir); }
  renderApproachConfigs();
  saveState();
}

// ── Street name / movement ──
function updateStreetName(dir, val) {
  state.config.approaches[dir].streetName = val;
  saveState();
}

function toggleMovement(dir, mvt, btn) {
  const mvts = state.config.approaches[dir].movements;
  const count = Object.values(mvts).filter(Boolean).length;
  if (mvts[mvt] && count <= 1) return;
  mvts[mvt] = !mvts[mvt];
  btn.classList.toggle('active', mvts[mvt]);
  btn.style.background = mvts[mvt] ? MVT_COLORS[mvt] : '';
  const label = btn.closest('.approach-config').querySelector('.mvt-label');
  if (label) label.textContent = enabledMvts(dir).join(', ');
  saveState();
}

// ══════════════════════════════════════
// NORTH ARROW
// ══════════════════════════════════════
function initNorthArrow() {
  const el = document.getElementById('north-arrow-control');
  if (!el) return;

  let dragging = false;

  function angleFromEvent(clientX, clientY) {
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width  / 2;
    const cy = r.top  + r.height / 2;
    const a  = Math.atan2(clientX - cx, -(clientY - cy)) * 180 / Math.PI;
    return (a + 360) % 360;
  }

  function applyAngle(a) {
    state.config.northArrowRotation = a;
    const arrow = document.getElementById('arrow-icon');
    if (arrow) arrow.style.transform = `translate(-50%, -55%) rotate(${a}deg)`;
    const lbl = document.getElementById('arrow-degrees');
    if (lbl) lbl.textContent = `${Math.round(a)}°`;
    saveState();
  }

  el.addEventListener('touchstart', e => { dragging = true; e.preventDefault(); }, { passive: false });
  el.addEventListener('touchmove',  e => {
    if (!dragging) return;
    applyAngle(angleFromEvent(e.touches[0].clientX, e.touches[0].clientY));
    e.preventDefault();
  }, { passive: false });
  el.addEventListener('touchend', () => { dragging = false; });

  el.addEventListener('mousedown', () => { dragging = true; });
  document.addEventListener('mousemove', e => { if (dragging) applyAngle(angleFromEvent(e.clientX, e.clientY)); });
  document.addEventListener('mouseup',   () => { dragging = false; });

  // Apply saved rotation
  applyAngle(state.config.northArrowRotation);
}

// ── North arrow on counting screen ──
function initCountNorthArrow() {
  const el = document.getElementById('count-north-arrow');
  if (!el) return;

  let dragging = false;

  function angleFrom(clientX, clientY) {
    const r  = el.getBoundingClientRect();
    const cx = r.left + r.width  / 2;
    const cy = r.top  + r.height / 2;
    const a  = Math.atan2(clientX - cx, -(clientY - cy)) * 180 / Math.PI;
    return (a + 360) % 360;
  }

  function applyAngle(a) {
    state.config.northArrowRotation = a;
    updateCountArrowDisplay();
    // Also keep setup screen arrow in sync if user goes back
    const setupArrow = document.getElementById('arrow-icon');
    if (setupArrow) setupArrow.style.transform = `translate(-50%, -55%) rotate(${a}deg)`;
    const setupDeg = document.getElementById('arrow-degrees');
    if (setupDeg) setupDeg.textContent = `${Math.round(a)}°`;
    saveState();
  }

  el.addEventListener('touchstart', e => { dragging = true; e.preventDefault(); }, { passive: false });
  el.addEventListener('touchmove',  e => {
    if (!dragging) return;
    applyAngle(angleFrom(e.touches[0].clientX, e.touches[0].clientY));
    e.preventDefault();
  }, { passive: false });
  el.addEventListener('touchend', () => { dragging = false; });

  el.addEventListener('mousedown', () => { dragging = true; });
  document.addEventListener('mousemove', e => { if (dragging) applyAngle(angleFrom(e.clientX, e.clientY)); });
  document.addEventListener('mouseup',   () => { dragging = false; });

  updateCountArrowDisplay();
}

function updateCountArrowDisplay() {
  const icon = document.getElementById('count-arrow-icon');
  if (icon) icon.style.transform = `rotate(${state.config.northArrowRotation}deg)`;
}


// ══════════════════════════════════════
// RESUME / CLEAR
// ══════════════════════════════════════
function resumeSession() {
  state.config.locationName = document.getElementById('location-name').value;
  state.config.countDate    = document.getElementById('count-date').value;
  state.screen = 'counting';
  renderCounting();
}

function clearSession() {
  state.counts = {};
  document.getElementById('resume-notice').classList.add('hidden');
  saveState();
}

// ══════════════════════════════════════
// START COUNTING
// ══════════════════════════════════════
function startCounting() {
  state.config.locationName = document.getElementById('location-name').value;
  state.config.countDate    = document.getElementById('count-date').value;
  state.screen = 'counting';
  renderCounting();
  saveState();
}

// ══════════════════════════════════════
// COUNTING SCREEN
// ══════════════════════════════════════
function renderCounting() {
  document.getElementById('setup-screen').classList.add('hidden');
  document.getElementById('counting-screen').classList.remove('hidden');

  const locEl = document.getElementById('counting-location');
  if (locEl) locEl.textContent = state.config.locationName || '';

  renderIntersection();
  renderSVG();
  startTimer();
  requestWakeLock();
  initCountNorthArrow();
  updateCountArrowDisplay();
}

function renderIntersection() {
  DIR_ORDER.forEach(dir => {
    const container = document.getElementById(`approach-${dir}`);
    if (!container) return;

    const ap = activeApproaches().find(a => a.dir === dir);
    if (!ap) {
      container.innerHTML = '';
      return;
    }

    const mvts    = enabledMvts(dir);
    const isVert  = (dir === 'E' || dir === 'W');
    const dirArrow = { N: '↓', S: '↑', E: '←', W: '→' }[dir];

    container.innerHTML = `
      <div class="approach-label">${dirArrow} ${ap.streetName}</div>
      <div class="movement-buttons ${isVert ? 'vert' : 'horiz'}">
        ${mvts.map(m => `
          <button class="count-btn"
                  id="btn-${dir}-${m}"
                  data-dir="${dir}"
                  data-mvt="${m}"
                  style="background:${MVT_COLORS[m]}">
            <span class="btn-mvt">${m}</span>
            <span class="btn-count" id="cnt-${dir}-${m}">${currentCount(dir, m)}</span>
            <span class="btn-total" id="tot-${dir}-${m}">(${totalCount(dir, m)})</span>
          </button>`).join('')}
      </div>`;
  });

  // Attach touch handlers (prevents 300ms delay + double-fire)
  let lastTouch = 0;
  document.querySelectorAll('.count-btn').forEach(btn => {
    btn.addEventListener('touchstart', e => {
      e.preventDefault();
      lastTouch = Date.now();
      increment(btn.dataset.dir, btn.dataset.mvt, btn);
    }, { passive: false });

    btn.addEventListener('click', e => {
      // desktop only — skip if touch just fired
      if (Date.now() - lastTouch < 500) return;
      increment(btn.dataset.dir, btn.dataset.mvt, btn);
    });
  });
}

function increment(dir, mvt, btnEl) {
  const key = countKey(dir, mvt);
  state.counts[key] = (state.counts[key] || 0) + 1;

  const cntEl = document.getElementById(`cnt-${dir}-${mvt}`);
  const totEl = document.getElementById(`tot-${dir}-${mvt}`);
  if (cntEl) cntEl.textContent = state.counts[key];
  if (totEl) totEl.textContent = `(${totalCount(dir, mvt)})`;

  // Flash animation
  const btn = btnEl || document.getElementById(`btn-${dir}-${mvt}`);
  if (btn) {
    btn.classList.add('tapped');
    setTimeout(() => btn.classList.remove('tapped'), 140);
  }

  if (navigator.vibrate) navigator.vibrate(35);
  saveState();
}

function refreshAllCounts() {
  activeApproaches().forEach(({ dir }) => {
    enabledMvts(dir).forEach(m => {
      const cntEl = document.getElementById(`cnt-${dir}-${m}`);
      const totEl = document.getElementById(`tot-${dir}-${m}`);
      if (cntEl) cntEl.textContent = currentCount(dir, m);
      if (totEl) totEl.textContent = `(${totalCount(dir, m)})`;
    });
  });
}

// ══════════════════════════════════════
// SVG DIAGRAM
// ══════════════════════════════════════
function renderSVG() {
  const ap  = activeApproaches();
  const has = dir => ap.some(a => a.dir === dir);
  const svg = document.getElementById('intersection-svg');
  if (!svg) return;

  const cx = 55, cy = 55, rw = 36;
  const road = '#334155', line = '#fbbf24';
  let h = '';

  if (has('N')) h += `<rect x="${cx-rw/2}" y="0"       width="${rw}" height="${cy-rw/2}" fill="${road}"/>`;
  if (has('S')) h += `<rect x="${cx-rw/2}" y="${cy+rw/2}" width="${rw}" height="${cy-rw/2}" fill="${road}"/>`;
  if (has('E')) h += `<rect x="${cx+rw/2}" y="${cy-rw/2}" width="${cx-rw/2}" height="${rw}" fill="${road}"/>`;
  if (has('W')) h += `<rect x="0"         y="${cy-rw/2}" width="${cx-rw/2}" height="${rw}" fill="${road}"/>`;
  h += `<rect x="${cx-rw/2}" y="${cy-rw/2}" width="${rw}" height="${rw}" fill="${road}"/>`;
  h += `<line x1="${cx}" y1="0" x2="${cx}" y2="110" stroke="${line}" stroke-width="1.5" stroke-dasharray="5,4"/>`;
  h += `<line x1="0" y1="${cy}" x2="110" y2="${cy}" stroke="${line}" stroke-width="1.5" stroke-dasharray="5,4"/>`;

  svg.innerHTML = h;
}

// ══════════════════════════════════════
// TIMER
// ══════════════════════════════════════
function startTimer() {
  if (state.timerId) clearInterval(state.timerId);
  state.lastIntervalISO = getIntervalStart().toISOString();
  state.timerId = setInterval(tick, 1000);
  tick();
}

function tick() {
  const now = new Date();
  const clockEl    = document.getElementById('clock');
  const intervalEl = document.getElementById('interval-display');
  if (clockEl)    clockEl.textContent    = fmtTime(now);
  if (intervalEl) intervalEl.textContent = `Interval: ${fmtInterval(now)}`;

  const iso = getIntervalStart(now).toISOString();
  if (state.lastIntervalISO && iso !== state.lastIntervalISO) {
    state.lastIntervalISO = iso;
    refreshAllCounts();    // reset displayed current-interval counts
    showBanner(`New interval: ${fmtInterval(now)}`);
  }
}

// ══════════════════════════════════════
// BANNER
// ══════════════════════════════════════
function showBanner(msg) {
  const el = document.getElementById('banner');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('visible');
  setTimeout(() => el.classList.remove('visible'), 3000);
}

// ══════════════════════════════════════
// WAKE LOCK
// ══════════════════════════════════════
async function requestWakeLock() {
  if ('wakeLock' in navigator) {
    try { state.wakeLock = await navigator.wakeLock.request('screen'); } catch(e) {}
  }
}
function releaseWakeLock() {
  if (state.wakeLock) { state.wakeLock.release(); state.wakeLock = null; }
}

// ══════════════════════════════════════
// END / EXPORT
// ══════════════════════════════════════
function endCounting() {
  if (!confirm('End counting session and export to Excel?')) return;
  if (!Object.keys(state.counts).length) { alert('No counts recorded yet.'); return; }

  clearInterval(state.timerId);
  releaseWakeLock();
  exportXLSX();

  if (confirm('Export complete! Start a new session? (Clears current counts)')) {
    state.counts = {};
    state.screen = 'setup';
    saveState();
    renderSetup();
  }
}

function exportXLSX() {
  const keys = Object.keys(state.counts);
  if (!keys.length) { alert('No counts to export.'); return; }

  // ── Build explicit column definitions ──
  // colDefs[i] = { dir, mvt, label } where i+1 = Excel column index (col 0 = Time)
  const colDefs = [];
  const approaches = activeApproaches();
  approaches.forEach(ap => {
    enabledMvts(ap.dir).forEach(mvt => {
      colDefs.push({ dir: ap.dir, mvt, name: ap.streetName || ap.dir });
    });
  });

  // ── Row 1: street names, merged across each approach's movements ──
  const row1 = ['Time'];
  approaches.forEach(ap => {
    const mvts = enabledMvts(ap.dir);
    if (!mvts.length) return;
    row1.push(ap.streetName || ap.dir);          // first cell = street name
    for (let i = 1; i < mvts.length; i++) row1.push(''); // blanks for merge
  });

  // ── Row 2: movement labels ──
  const row2 = ['Interval', ...colDefs.map(cd => cd.mvt)];

  // ── Collect all interval ISO strings from stored keys ──
  // Key format: "2024-03-05T08:00:00.000Z_N_L"
  // The ISO string never contains '_', so split('_')[0] is safe
  const isoSet = new Set(keys.map(k => k.substring(0, k.indexOf('_'))));
  const sortedISOs = [...isoSet].sort();

  // ── Fill all 15-min slots between first and last interval ──
  const dataRows = [];
  const first = new Date(sortedISOs[0]);
  const last  = new Date(sortedISOs[sortedISOs.length - 1]);

  for (let d = new Date(first); d <= last; d = new Date(d.getTime() + INTERVAL_MS)) {
    const iso    = d.toISOString();
    const label  = fmtInterval(d);
    const values = colDefs.map(cd => state.counts[`${iso}_${cd.dir}_${cd.mvt}`] || 0);
    dataRows.push([label, ...values]);
  }

  // ── Merge cells for street name header row ──
  const merges = [];
  let mergeCol = 1; // column A (index 0) is Time
  approaches.forEach(ap => {
    const mvts = enabledMvts(ap.dir);
    if (!mvts.length) return;
    if (mvts.length > 1) {
      merges.push({ s: { r: 0, c: mergeCol }, e: { r: 0, c: mergeCol + mvts.length - 1 } });
    }
    mergeCol += mvts.length;
  });

  // ── Build and write workbook ──
  const aoa = [row1, row2, ...dataRows];
  const wb  = XLSX.utils.book_new();
  const ws  = XLSX.utils.aoa_to_sheet(aoa);

  if (merges.length) ws['!merges'] = merges;
  ws['!cols'] = [{ wch: 14 }, ...colDefs.map(() => ({ wch: 9 }))];

  XLSX.utils.book_append_sheet(wb, ws, 'Traffic Count');

  const loc = (state.config.locationName || 'Count').replace(/\s+/g, '_');
  const dt  = (state.config.countDate || todayISO()).replace(/-/g, '');
  XLSX.writeFile(wb, `TrafficCount_${loc}_${dt}.xlsx`);
}


// ══════════════════════════════════════
// INIT
// ══════════════════════════════════════
document.addEventListener('DOMContentLoaded', () => {
  loadState();
  if (!state.config.countDate) state.config.countDate = todayISO();
  renderSetup();

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
});