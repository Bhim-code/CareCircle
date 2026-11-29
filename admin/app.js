/* CareCircle admin panel: plain JavaScript, no build step.
 *
 * Security notes
 * - Everything from the API is put on the page with textContent (the h() helper),
 *   never innerHTML, so a record containing <script> is shown as text.
 * - Tokens are kept in sessionStorage: they disappear when the tab is closed.
 * - Hiding a button is not security. The API refuses supervisors' changes itself.
 */
'use strict';

const API = String(window.CARECIRCLE_API || '').replace(/\/$/, '');
const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const STORE = 'carecircle.admin.session';

// ---------------------------------------------------------------- session

const session = {
  get() { try { return JSON.parse(sessionStorage.getItem(STORE)) || null; } catch { return null; } },
  set(value) { try { sessionStorage.setItem(STORE, JSON.stringify(value)); } catch { /* private mode */ } },
  clear() { try { sessionStorage.removeItem(STORE); } catch { /* ignore */ } },
};

class ApiError extends Error {
  constructor(status, body) {
    super((body && body.error && body.error.message) || `Request failed (${status}).`);
    this.status = status;
    this.code = body && body.error && body.error.code;
    this.fields = (body && body.error && body.error.fields) || {};
  }
}

async function refreshTokens() {
  const s = session.get();
  if (!s || !s.refreshToken) return false;
  const res = await fetch(`${API}/auth/refresh`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken: s.refreshToken }),
  });
  if (!res.ok) {
    // A supervisor turned this account off: keep the server's words for the sign-in page.
    const answer = await res.json().catch(() => null);
    endedBecause = answer && answer.error && answer.error.code === 'account_disabled' ? answer.error.message : null;
    return false;
  }
  const tokens = await res.json();
  session.set({ ...s, accessToken: tokens.accessToken, refreshToken: tokens.refreshToken });
  return true;
}

let refreshing = null;
/** Why the last renewal was refused, when the server said (for example, a turned-off account). */
let endedBecause = null;

async function api(path, { method = 'GET', body, raw = false, retry = true } = {}) {
  const s = session.get();
  const headers = {};
  if (s) headers.Authorization = `Bearer ${s.accessToken}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let res;
  try {
    res = await fetch(`${API}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, { error: { message: `Cannot reach the API at ${API}. Is it running?` } });
  }
  if (res.status === 401 && retry && s) {
    refreshing = refreshing || refreshTokens().finally(() => { refreshing = null; });
    if (await refreshing) return api(path, { method, body, raw, retry: false });
    session.clear();
    go('#/sign-in', endedBecause || 'Your session ended. Please sign in again.');
    throw new ApiError(401, null);
  }
  if (!res.ok) {
    let data = null;
    try { data = await res.json(); } catch { /* not JSON */ }
    throw new ApiError(res.status, data);
  }
  if (raw) return res;
  return res.status === 204 ? null : res.json();
}

// ---------------------------------------------------------------- DOM helpers

/** h('a', {href:'#'}, 'text', child) — builds elements; strings become text nodes. */
function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'style') el.style.cssText = value; // CSSOM: allowed by the page's CSP
    else if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else el.setAttribute(key, value === true ? '' : String(value));
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

function svg(tag, attrs) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

// --- Icons ------------------------------------------------------------------------
// Line icons on a 24-pixel grid (shapes from the Lucide set, ISC licence), drawn inline so
// the panel needs nothing from another site. Each entry: paths, or [tag, attributes].
const ICONS = {
  overview: [['rect', { x: 3, y: 3, width: 7, height: 9, rx: 1 }], ['rect', { x: 14, y: 3, width: 7, height: 5, rx: 1 }], ['rect', { x: 14, y: 12, width: 7, height: 9, rx: 1 }], ['rect', { x: 3, y: 16, width: 7, height: 5, rx: 1 }]],
  bell: ['M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9', 'M10.3 21a1.94 1.94 0 0 0 3.4 0'],
  today: [['rect', { x: 3, y: 4, width: 18, height: 18, rx: 2 }], 'M16 2v4', 'M8 2v4', 'M3 10h18', 'm9 16 2 2 4-4'],
  people: ['M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2', ['circle', { cx: 9, cy: 7, r: 4 }], 'M22 21v-2a4 4 0 0 0-3-3.87', 'M16 3.13a4 4 0 0 1 0 7.75'],
  patient: ['M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z', 'M3.22 12H9.5l.5-1 2 4.5 2-7 1.5 3.5h5.27'],
  caregiver: ['M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2', ['circle', { cx: 9, cy: 7, r: 4 }], 'm16 11 2 2 4-4'],
  shield: ['M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z', 'm9 12 2 2 4-4'],
  building: ['M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z', 'M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2', 'M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2', 'M10 6h4', 'M10 10h4', 'M10 14h4', 'M10 18h4'],
  settings: ['M21 4h-7', 'M10 4H3', 'M21 12h-9', 'M8 12H3', 'M21 20h-5', 'M12 20H3', 'M14 2v4', 'M8 10v4', 'M16 18v4'],
  image: [['rect', { x: 3, y: 3, width: 18, height: 18, rx: 2 }], ['circle', { cx: 9, cy: 9, r: 2 }], 'm21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21'],
  history: ['M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8', 'M3 3v5h5', 'M12 7v5l4 2'],
  logout: ['M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4', 'm16 17 5-5-5-5', 'M21 12H9'],
  search: [['circle', { cx: 11, cy: 11, r: 8 }], 'm21 21-4.3-4.3'],
  plus: ['M5 12h14', 'M12 5v14'],
  download: ['M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'm7 10 5 5 5-5', 'M12 15V3'],
  upload: ['M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'm17 8-5-5-5 5', 'M12 3v12'],
  pencil: ['M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z', 'm15 5 4 4'],
  trash: ['M3 6h18', 'M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6', 'M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2', 'M10 11v6', 'M14 11v6'],
  user: ['M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2', ['circle', { cx: 12, cy: 7, r: 4 }]],
  check: ['M20 6 9 17l-5-5'],
  x: ['M18 6 6 18', 'm6 6 12 12'],
  undo: ['M9 14 4 9l5-5', 'M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11'],
  monitor: [['rect', { x: 2, y: 3, width: 20, height: 14, rx: 2 }], 'M8 21h8', 'M12 17v4'],
  phone: [['rect', { x: 5, y: 2, width: 14, height: 20, rx: 2 }], 'M12 18h.01'],
  tasks: [['rect', { x: 8, y: 2, width: 8, height: 4, rx: 1 }], 'M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2', 'm9 14 2 2 4-4'],
  pill: ['m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7Z', 'm8.5 8.5 7 7'],
  records: ['M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z', 'M14 2v4a2 2 0 0 0 2 2h4', 'M10 9H8', 'M16 13H8', 'M16 17H8'],
  folder: ['M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z'],
  alarm: [['circle', { cx: 12, cy: 13, r: 8 }], 'M12 9v4l2 2', 'M5 3 2 6', 'm22 6-3-3', 'M6.38 18.7 4 21', 'M17.64 18.67 20 21'],
  notebook: ['M2 6h4', 'M2 10h4', 'M2 14h4', 'M2 18h4', 'M6 2h12a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z', 'M10 8h6', 'M10 12h6'],
  pen: ['M12 20h9', 'M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z'],
  plan: ['m3 17 2 2 4-4', 'm3 7 2 2 4-4', 'M13 6h8', 'M13 12h8', 'M13 18h8'],
  alert: ['m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3', 'M12 9v4', 'M12 17h.01'],
  userPlus: ['M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2', ['circle', { cx: 9, cy: 7, r: 4 }], 'M19 8v6', 'M22 11h-6'],
  clock: [['circle', { cx: 12, cy: 12, r: 10 }], 'M12 6v6l4 2'],
  mail: [['rect', { x: 2, y: 4, width: 20, height: 16, rx: 2 }], 'm22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7'],
  lock: [['rect', { x: 3, y: 11, width: 18, height: 11, rx: 2 }], 'M7 11V7a5 5 0 0 1 10 0v4'],
  info: [['circle', { cx: 12, cy: 12, r: 10 }], 'M12 16v-4', 'M12 8h.01'],
  unlink: ['m18.84 12.25 1.72-1.71h-.02a5.004 5.004 0 0 0-.12-7.07 5.006 5.006 0 0 0-6.95 0l-1.72 1.71', 'm5.17 11.75-1.71 1.71a5.004 5.004 0 0 0 .12 7.07 5.006 5.006 0 0 0 6.95 0l1.71-1.71', 'M8 2v3', 'M2 8h3', 'M16 19v3', 'M19 16h3'],
  link: ['M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71', 'M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71'],
  activity: ['M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2'],
  open: ['M15 3h6v6', 'M10 14 21 3', 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6'],
  camera: ['M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z', ['circle', { cx: 12, cy: 13, r: 3 }]],
  skip: ['M5 4l10 8-10 8z', 'M19 5v14'],
  filter: ['M22 3H2l8 9.46V19l4 2v-8.54L22 3z'],
  arrowLeft: ['m12 19-7-7 7-7', 'M19 12H5'],
  menu: ['M4 6h16', 'M4 12h16', 'M4 18h16'],
  panelLeft: [['rect', { x: 3, y: 3, width: 18, height: 18, rx: 2 }], 'M9 3v18', 'm16 15-3-3 3-3'],
  panelOpen: [['rect', { x: 3, y: 3, width: 18, height: 18, rx: 2 }], 'M9 3v18', 'm14 9 3 3-3 3'],
  sun: [['circle', { cx: 12, cy: 12, r: 4 }], 'M12 2v2', 'M12 20v2', 'm4.93 4.93 1.41 1.41', 'm17.66 17.66 1.41 1.41', 'M2 12h2', 'M20 12h2', 'm6.34 17.66-1.41 1.41', 'm19.07 4.93-1.41 1.41'],
  moon: ['M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z'],
  trendUp: ['M16 7h6v6', 'm22 7-8.5 8.5-5-5L2 17'],
  trendDown: ['M16 17h6v-6', 'm22 17-8.5-8.5-5 5L2 7'],
  chart: ['M3 3v16a2 2 0 0 0 2 2h16', 'm19 9-5 5-4-4-3 3'],
  chevron: ['m9 18 6-6-6-6'],
  save: ['M15.2 3a2 2 0 0 1 1.4.6l3.8 3.8a2 2 0 0 1 .6 1.4V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z', 'M17 21v-7a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v7', 'M7 3v4a1 1 0 0 0 1 1h7'],
};

/** An inline icon, hidden from screen readers (the text next to it says what it is). */
function ic(name, cls = 'h-4 w-4') {
  const box = svg('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2,
    'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false', class: `shrink-0 ${cls}` });
  for (const part of ICONS[name] || []) {
    box.append(typeof part === 'string' ? svg('path', { d: part }) : svg(part[0], part[1]));
  }
  return box;
}

/** A small round icon badge, e.g. in front of a section or a notification. */
function iconBadge(name, tone = 'sage') {
  const tones = { sage: 'bg-sage-soft text-sage-dark', due: 'bg-due/10 text-due', missed: 'bg-missed/10 text-missed', muted: 'bg-rule/60 text-muted' };
  return h('span', { class: `grid h-9 w-9 shrink-0 place-items-center rounded-full ${tones[tone]}` }, ic(name, 'h-[1.1rem] w-[1.1rem]'));
}


const fmtDateTime = (iso) => iso ? new Date(iso).toLocaleString(undefined,
  { dateStyle: 'medium', timeStyle: 'short' }) : '—';
const fmtDate = (iso) => iso ? new Date(`${iso}T00:00:00`).toLocaleDateString(undefined,
  { dateStyle: 'medium' }) : 'No date';
const pct = (v) => v === null || v === undefined ? '—' : `${Math.round(v * 100)}%`;

const KIND_LABEL = { medical: 'Medical', behavioural: 'Behavioural', incident: 'Incident', medication: 'Medication' };
const CATEGORY_LABEL = { prescription: 'Prescription', lab_report: 'Lab report', imaging: 'Imaging',
  discharge_summary: 'Discharge summary', other: 'Other' };
const ACTION_LABEL = {
  'patient.view': 'Opened patient', 'reminders.view': 'Viewed reminders', 'entries.view': 'Viewed records',
  'documents.view': 'Viewed documents', 'entries.export': 'Exported records',
  'reminders.export': 'Exported reminders', 'entries.list': 'Read records in the app',
  'users.list': 'Listed accounts', 'user.deactivate': 'Turned off account',
  'user.activate': 'Turned on account', 'admin.denied': 'Tried to open the admin panel',
  'caregiver.view': 'Opened caregiver', 'user.company': 'Changed company',
  'profile.view': 'Opened profile', 'role.assign': 'Changed role', 'permissions.grant': 'Changed permissions',
  'documents.list': 'Viewed documents in the app', 'documents.upload': 'Uploaded a document',
  'tasks.list': 'Viewed care tasks in the app', 'tasks.plan': 'Added a care task from the app',
  'medicine.add': 'Added a medicine', 'medicine.change': 'Changed a medicine dosage',
  'medicine.stop': 'Stopped a medicine', 'medicines.list': 'Looked at medicines', 'tasks.complete': 'Marked a care task', 'tasks.extra': 'Logged extra work',
  'admin.change.denied': 'Tried to change an account',
};
const STATUS_CLASS = { taken: 'text-taken', due: 'text-due', missed: 'text-missed', upcoming: 'text-upcoming', skipped: 'text-muted' };
const STATUS_LABEL = { taken: 'Taken', due: 'Due now', missed: 'Missed', upcoming: 'Upcoming', skipped: 'Skipped' };

function toast(message) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.classList.remove('hidden');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.add('hidden'), 4000);
}

function confirmAction(title, body, okLabel) {
  const dialog = document.getElementById('confirm');
  document.getElementById('confirm-title').textContent = title;
  document.getElementById('confirm-body').textContent = body;
  document.getElementById('confirm-ok').textContent = okLabel;
  dialog.showModal();
  return new Promise((resolve) => dialog.addEventListener('close',
    () => resolve(dialog.returnValue === 'ok'), { once: true }));
}

function errorBox(err) {
  return h('p', { role: 'alert', class: 'rounded-md border border-missed/30 bg-missed/5 px-4 py-3 text-missed' },
    err.message || 'Something went wrong.');
}

function loading() {
  return h('p', { class: 'py-10 text-muted', 'aria-busy': 'true' }, 'Loading…');
}

/** The adherence circle: the share of doses confirmed. */
function ring(value, size = 168, label = 'doses confirmed, last 7 days') {
  const stroke = Math.round(size / 11);
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const box = svg('svg', { width: size, height: size, viewBox: `0 0 ${size} ${size}`, 'aria-hidden': 'true' });
  box.append(svg('circle', { cx: size / 2, cy: size / 2, r, fill: 'none', class: 'stroke-rule', 'stroke-width': stroke }));
  const arc = svg('circle', { cx: size / 2, cy: size / 2, r, fill: 'none', stroke: 'currentColor',
    'stroke-width': stroke, 'stroke-linecap': 'round', 'stroke-dasharray': c, 'stroke-dashoffset': c,
    transform: `rotate(-90 ${size / 2} ${size / 2})`, class: 'ring-arc text-sage' });
  box.append(arc);
  if (value !== null && value !== undefined) {
    requestAnimationFrame(() => requestAnimationFrame(() => arc.setAttribute('stroke-dashoffset', c * (1 - value))));
  }
  return h('figure', { class: 'relative inline-grid place-items-center', style: `width:${size}px;height:${size}px` },
    box,
    h('figcaption', { class: 'absolute inset-0 grid place-content-center text-center' },
      h('span', { class: size >= 180 ? 'text-4xl font-bold' : size > 120 ? 'text-2xl font-bold' : 'text-xl font-bold' },
        value === null || value === undefined ? '—' : pct(value)),
      size > 120 ? h('span', { class: `mx-auto mt-1 text-xs leading-tight text-muted ${size >= 180 ? 'max-w-[7.5rem]' : 'max-w-[5.5rem]'}` },
        value === null || value === undefined ? 'no doses due yet' : label) : null),
    h('span', { class: 'sr-only' }, `${pct(value)} ${label}`));
}

/** Fetch an export from the API: { url, name } of a file in the browser's memory. */
async function fetchFile(path, fallbackName) {
  const res = await api(path, { raw: true });
  const blob = await res.blob();
  const match = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '');
  return { url: URL.createObjectURL(blob), name: match ? match[1] : fallbackName };
}

/**
 * "Your file is ready", with a Download button the person clicks. Browsers block a site that
 * starts a second download on its own; a download the person clicks is never blocked.
 */
function fileReadyDialog({ url, name }) {
  const dialog = h('dialog', { class: 'w-[min(28rem,calc(100%-2rem))] rounded-2xl bg-white p-0 text-ink shadow-2xl', 'aria-labelledby': 'ready-title' });
  const close = () => { dialog.close(); dialog.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000); };
  const get = h('a', { href: url, download: name, class: primaryClass, onclick: () => setTimeout(close, 300) }, ic('download'), 'Download');
  dialog.append(h('div', { class: 'space-y-4 p-6' },
    h('div', { class: 'flex items-center gap-3' }, iconBadge('download'), h('h2', { id: 'ready-title', class: 'text-xl font-bold' }, 'Your file is ready')),
    h('p', { class: 'break-all font-bold' }, name),
    h('p', { class: 'text-sm text-muted' }, 'This export is recorded in the access log.'),
    h('div', { class: 'flex justify-end gap-3' }, h('button', { type: 'button', class: buttonClass, onclick: close }, 'Close'), get)));
  dialog.addEventListener('cancel', () => setTimeout(close, 0));
  document.body.append(dialog);
  dialog.showModal();
  get.focus();
}

async function download(path, fallbackName) {
  try {
    fileReadyDialog(await fetchFile(path, fallbackName));
  } catch (err) {
    if (err.status !== 401) toast(err.message);
  }
}

function query(params) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== '' && v !== null && v !== undefined) q.set(k, v);
  const s = q.toString();
  return s ? `?${s}` : '';
}

// ---------------------------------------------------------------- layout

function navLink(href, label, current, iconName, extra = null) {
  const active = current === href;
  return h('a', {
    href, 'aria-current': active ? 'page' : null,
    class: `group relative flex items-center gap-3 rounded-md px-3 py-2 ${active
      ? 'bg-sage-soft font-bold text-sage-dark before:absolute before:inset-y-1.5 before:left-0 before:w-1 before:rounded-full before:bg-sage'
      : 'text-ink hover:bg-white'}`,
  }, ic(iconName, `h-[1.15rem] w-[1.15rem] ${active ? '' : 'text-muted group-hover:text-sage-dark'}`), h('span', { class: 'flex-1' }, label), extra);
}

/** Computers: slide the side menu out (or back in). Remembered in this browser. */
function setNavCollapsed(collapsed) {
  document.documentElement.classList.toggle('nav-collapsed', collapsed);
  try { localStorage.setItem('cc.navCollapsed', collapsed ? '1' : '0'); } catch { /* fine: not remembered */ }
  document.querySelectorAll('.nav-toggle').forEach((btn) => {
    const label = collapsed ? 'Show the menu' : 'Hide the menu';
    btn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    btn.setAttribute('aria-label', label);
    btn.title = label;
    btn.replaceChildren(ic(collapsed ? 'panelOpen' : 'panelLeft', 'h-5 w-5'));
  });
}

/** Phones: open or close the menu drawer. */
function setNavOpen(open) {
  document.documentElement.classList.toggle('nav-open', open);
  document.querySelectorAll('button[aria-controls="side-nav"]').forEach((btn) => {
    if (!btn.classList.contains('nav-toggle')) btn.setAttribute('aria-expanded', String(open));
  });
  if (open) { const first = document.querySelector('#side-nav nav a'); if (first) first.focus(); }
}

try { if (localStorage.getItem('cc.navCollapsed') === '1') document.documentElement.classList.add('nav-collapsed'); } catch { /* fine */ }
window.addEventListener('hashchange', () => setNavOpen(false));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && document.documentElement.classList.contains('nav-open')) setNavOpen(false);
});

/** A labelled group of menu links (left out when the person can open none of them). */
function navGroup(label, links) {
  const shown = links.filter(Boolean);
  if (!shown.length) return null;
  return h('div', { class: 'space-y-0.5' },
    label ? h('p', { class: 'px-3 pb-1 pt-4 text-xs font-bold text-muted' }, label) : null, shown);
}

// --- Notifications: a count in the menu, and a pop-up when a new one arrives -----------

let unreadCount = 0;
const poppedIds = new Set();

const bellLabel = () => (unreadCount ? `Notifications, ${unreadCount} unread` : 'Notifications');

/** The bell at the top right (icon only). Its red count shows unread notifications. */
function bellControl() {
  return h('button', { type: 'button', class: `bell-btn ${unreadCount ? 'bell-waiting' : ''} glass relative grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink hover:text-sage-dark`,
    'aria-label': bellLabel(), title: 'Notifications', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-controls': 'bell-panel',
    onclick: (e) => { e.stopPropagation(); toggleBellPanel(); } },
  h('span', { class: 'bell-icon inline-flex', onanimationend: (e) => e.currentTarget.classList.remove('bell-ring') }, ic('bell', 'h-5 w-5')),
  h('span', { 'aria-hidden': 'true',
    class: `bell-badge absolute -right-1 -top-1 min-w-[1.3rem] rounded-full bg-missed px-1 text-center text-[0.7rem] font-bold leading-5 text-white ring-2 ring-paper ${unreadCount ? '' : 'hidden'}` },
  unreadCount > 9 ? '9+' : String(unreadCount)));
}

function setUnread(count) {
  const grew = count > unreadCount;
  unreadCount = count;
  document.querySelectorAll('.bell-btn').forEach((btn) => {
    btn.setAttribute('aria-label', bellLabel());
    btn.classList.toggle('bell-waiting', count > 0);
  });
  document.querySelectorAll('.bell-badge').forEach((badge) => {
    badge.textContent = count > 9 ? '9+' : String(count);
    badge.classList.toggle('hidden', !count);
    if (grew) { badge.classList.remove('badge-pop'); void badge.offsetWidth; badge.classList.add('badge-pop'); }
  });
  if (grew) {
    document.querySelectorAll('.bell-icon').forEach((icon) => {
      icon.classList.remove('bell-ring'); void icon.offsetWidth; icon.classList.add('bell-ring');
    });
  }
}

const NOTICE_ICON = { 'permissions.changed': 'shield', 'record.incident': 'alert', 'dose.missed': 'pill',
  'task.missed': 'plan', 'care.linked': 'link', 'care.unlinked': 'unlink' };
const NOTICE_URGENT = new Set(['record.incident', 'dose.missed', 'task.missed']);

/** Where a notification leads: the patient's records or reminders, or the person's page. */
function noticeLink(n) {
  if (!n.aboutUserId) return null;
  if (n.kind === 'record.incident' && can('records.view')) return { href: `#/patients/${n.aboutUserId}/records`, icon: 'records', label: 'Open their records' };
  if (n.kind === 'task.missed' && can('records.view')) return { href: `#/patients/${n.aboutUserId}/plan`, icon: 'plan', label: 'Open their care plan' };
  if (n.kind === 'dose.missed' && can('records.view')) return { href: `#/patients/${n.aboutUserId}/reminders`, icon: 'pill', label: 'Open their reminders' };
  if (can('people.view')) return { href: `#/people/${n.aboutUserId}`, icon: 'user', label: 'Open their page' };
  return null;
}

/** One notification, as a row in the bell's panel and on the Notifications page. */
function noticeRow(n, compact, onDone) {
  const markRead = () => api(`/notifications/${n.id}/read`, { method: 'POST' }).catch(() => {});
  return h('li', { class: `flex items-start gap-3 rounded-xl px-3 py-3 ${n.readAt ? '' : 'bg-white'}` },
    h('span', { class: 'relative' }, iconBadge(NOTICE_ICON[n.kind] || 'bell', n.readAt ? 'muted' : (NOTICE_URGENT.has(n.kind) ? 'missed' : 'sage')),
      n.readAt ? null : h('span', { class: 'absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full border-2 border-white bg-missed', 'aria-hidden': 'true' })),
    h('div', { class: 'min-w-0 flex-1' },
      h('p', { class: `leading-snug ${n.readAt ? '' : 'font-bold'}` }, n.title, n.readAt ? null : h('span', { class: 'sr-only' }, ' (unread)')),
      h('p', { class: `mt-1 text-sm text-muted ${compact ? 'line-clamp-2' : 'max-w-prose'}` }, n.body),
      h('div', { class: 'mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs' },
        h('span', { class: 'inline-flex items-center gap-1 text-muted' }, ic('clock', 'h-3.5 w-3.5'), fmtDateTime(n.createdAt)),
        noticeLink(n) ? h('a', { href: noticeLink(n).href, class: 'inline-flex items-center gap-1 font-bold text-sage-dark hover:underline',
          onclick: () => { markRead(); closeBellPanel(); } }, ic(noticeLink(n).icon, 'h-3.5 w-3.5'), noticeLink(n).label) : null,
        n.readAt ? null : h('button', { class: 'inline-flex items-center gap-1 font-bold text-muted hover:text-ink',
          onclick: async (e) => { e.stopPropagation(); await markRead(); if (onDone) onDone(); } }, ic('check', 'h-3.5 w-3.5'), 'Mark as read'))));
}

function closeBellPanel() {
  const panel = document.getElementById('bell-panel');
  if (panel.classList.contains('hidden')) return;
  panel.classList.add('hidden');
  document.querySelectorAll('.bell-btn').forEach((btn) => btn.setAttribute('aria-expanded', 'false'));
}

async function toggleBellPanel() {
  const panel = document.getElementById('bell-panel');
  if (!panel.classList.contains('hidden')) { closeBellPanel(); return; }
  hideNoticePopup();
  document.querySelectorAll('.bell-btn').forEach((btn) => btn.setAttribute('aria-expanded', 'true'));
  panel.classList.remove('hidden');
  const fill = async () => {
    panel.replaceChildren(h('div', { class: 'glass drop-in rounded-2xl p-4 text-muted' }, 'Loading…'));
    let data;
    try { data = await api('/notifications?limit=6'); } catch { panel.replaceChildren(h('div', { class: 'glass rounded-2xl p-4 text-missed' }, 'Could not load notifications.')); return; }
    setUnread(data.unread);
    panel.replaceChildren(h('section', { role: 'dialog', 'aria-label': 'Notifications', class: 'glass drop-in rounded-2xl p-2' },
      h('div', { class: 'flex items-center justify-between gap-3 px-3 pb-2 pt-2' },
        h('h2', { class: 'font-bold' }, 'Notifications', data.unread ? h('span', { class: 'ml-2 rounded-full bg-missed px-2 text-xs text-white' }, `${data.unread} new`) : null),
        data.unread ? h('button', { class: `${linkActionClass} text-sm`, onclick: async (e) => {
          e.stopPropagation(); await api('/notifications/read-all', { method: 'POST' }); fill();
        } }, ic('check'), 'Mark all as read') : null),
      data.items.length
        ? h('ol', { class: 'max-h-[60vh] space-y-1 overflow-y-auto' }, data.items.map((n) => noticeRow(n, true, fill)))
        : h('p', { class: 'flex flex-col items-center gap-2 px-3 py-8 text-center text-sm text-muted' }, iconBadge('bell', 'muted'), 'Nothing new. You are told here when someone\'s permissions change.'),
      h('a', { href: '#/notifications', onclick: closeBellPanel,
        class: 'mt-1 flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-sm font-bold text-sage-dark hover:bg-white' }, 'See all notifications')));
  };
  await fill();
}

document.addEventListener('click', (e) => {
  const panel = document.getElementById('bell-panel');
  if (panel && !panel.contains(e.target)) closeBellPanel();
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  const panel = document.getElementById('bell-panel');
  if (panel && !panel.classList.contains('hidden')) { closeBellPanel(); const btn = [...document.querySelectorAll('.bell-btn')].find((b) => b.offsetParent); if (btn) btn.focus(); }
});

function lastPopped() {
  try { return localStorage.getItem(`cc.popped.${session.get().user.id}`) || ''; } catch { return ''; }
}

function rememberPopped(createdAt) {
  try { localStorage.setItem(`cc.popped.${session.get().user.id}`, createdAt); } catch { /* fine: it may pop again */ }
}

function hideNoticePopup() {
  const box = document.getElementById('notice-pop');
  clearTimeout(showNoticePopup.timer);
  if (box.classList.contains('hidden')) return;
  const card = box.firstElementChild;
  if (!card || matchMedia('(prefers-reduced-motion: reduce)').matches) { box.classList.add('hidden'); return; }
  card.classList.add('fade-up');
  setTimeout(() => box.classList.add('hidden'), 320);
}

/** A new notification drops down from the bell, stays a few seconds, then lifts away. */
function showNoticePopup(note, more) {
  const box = document.getElementById('notice-pop');
  if (!document.getElementById('bell-panel').classList.contains('hidden')) return;  // the panel is open: it shows it
  box.replaceChildren(h('div', { role: 'status', 'aria-live': 'polite', class: 'glass drop-in flex gap-3 rounded-2xl p-4' },
    iconBadge('bell'),
    h('div', { class: 'min-w-0 flex-1' },
      h('div', { class: 'flex items-start justify-between gap-3' },
        h('p', { class: 'font-bold leading-snug' }, note.title),
        h('button', { class: 'grid h-7 w-7 shrink-0 place-items-center rounded-full text-muted hover:bg-white hover:text-ink', 'aria-label': 'Close', onclick: hideNoticePopup }, ic('x'))),
      h('p', { class: 'mt-1 line-clamp-2 text-sm text-muted' }, note.body),
      h('button', { class: `${linkActionClass} mt-1 -ml-1.5 text-sm`, onclick: (e) => { e.stopPropagation(); hideNoticePopup(); toggleBellPanel(); } },
        more ? `Open notifications (${more + 1} new)` : 'Open notifications'))));
  box.classList.remove('hidden');
  clearTimeout(showNoticePopup.timer);
  showNoticePopup.timer = setTimeout(hideNoticePopup, 8000);
}

async function checkNotifications() {
  if (!session.get()) return;
  try {
    const data = await api('/notifications?unreadOnly=true&limit=10');
    setUnread(data.unread);
    const since = lastPopped();
    const fresh = data.items.filter((n) => !poppedIds.has(n.id) && n.createdAt > since);
    if (fresh.length) {
      fresh.forEach((n) => poppedIds.add(n.id));
      rememberPopped(fresh[0].createdAt);
      showNoticePopup(fresh[0], fresh.length - 1);
    }
  } catch { /* the next check tries again */ }
}

setInterval(checkNotifications, 30000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkNotifications(); });

async function notificationsPage(root) {
  const data = await api('/notifications?limit=50');
  setUnread(data.unread);
  const list = data.items.length ? h('ol', { class: 'space-y-2' }, data.items.map((n) => h('li', {
    class: `flex flex-wrap items-start gap-4 rounded-2xl border px-4 py-4 ${n.readAt ? 'border-rule bg-transparent' : 'border-sage/30 bg-white'}` },
  h('span', { class: 'relative' }, iconBadge(n.kind === 'permissions.changed' ? 'shield' : 'bell', n.readAt ? 'muted' : 'sage'),
    n.readAt ? null : h('span', { class: 'absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full border-2 border-white bg-missed', 'aria-hidden': 'true' })),
  h('div', { class: 'min-w-0 flex-1' },
    h('p', { class: n.readAt ? '' : 'font-bold' }, n.title, n.readAt ? null : h('span', { class: 'sr-only' }, ' (unread)')),
    h('p', { class: 'mt-1 max-w-prose text-sm text-muted' }, n.body),
    h('p', { class: 'mt-2 inline-flex items-center gap-1.5 text-xs text-muted' }, ic('clock', 'h-3.5 w-3.5'), fmtDateTime(n.createdAt))),
  h('div', { class: 'flex flex-wrap items-center gap-1 text-sm' },
    n.aboutUserId && can('people.view') ? h('a', { href: `#/people/${n.aboutUserId}`, class: linkActionClass,
      onclick: () => api(`/notifications/${n.id}/read`, { method: 'POST' }).catch(() => {}) }, ic('user'), 'Open their page') : null,
    n.readAt ? null : h('button', { class: `${linkActionClass} text-muted`, onclick: async () => {
      await api(`/notifications/${n.id}/read`, { method: 'POST' });
      render();
    } }, ic('check'), 'Mark as read')))))
    : emptyState('bell', 'No notifications yet. You will be told here when someone\'s permissions change.');
  root.replaceChildren(shell('#/notifications', [
    h('div', { class: 'flex flex-wrap items-end justify-between gap-4' }, pageTitle('Notifications'),
      data.unread ? h('button', { class: buttonClass, onclick: async () => {
        await api('/notifications/read-all', { method: 'POST' });
        toast('All marked as read.');
        render();
      } }, ic('check'), 'Mark all as read') : null),
    h('p', { class: 'mb-4 max-w-prose text-muted' }, 'When an admin or a supervisor changes what someone in your company may do, you are told here, and the person is told in their app.'),
    list]));
}

// --- Light and dark ---------------------------------------------------------------------

const isDark = () => document.documentElement.classList.contains('dark');

function setTheme(dark) {
  const root = document.documentElement;
  root.classList.add('theme-switching');
  root.classList.toggle('dark', dark);
  try { localStorage.setItem('cc.theme', dark ? 'dark' : 'light'); } catch { /* fine */ }
  setTimeout(() => root.classList.remove('theme-switching'), 300);
  document.querySelectorAll('.theme-btn').forEach((btn) => {
    btn.setAttribute('aria-label', dark ? 'Use light mode' : 'Use dark mode');
    btn.title = btn.getAttribute('aria-label');
    btn.setAttribute('aria-pressed', String(dark));
    btn.replaceChildren(ic(dark ? 'sun' : 'moon', 'theme-turn h-5 w-5'));
  });
  document.dispatchEvent(new CustomEvent('themechange'));
}

/** The sun / moon button: switches light and dark, and remembers it in this browser. */
function themeControl(extra = '') {
  const dark = isDark();
  return h('button', { type: 'button', class: `theme-btn grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink hover:text-sage-dark ${extra}`,
    'aria-label': dark ? 'Use light mode' : 'Use dark mode', title: dark ? 'Use light mode' : 'Use dark mode', 'aria-pressed': String(dark),
    onclick: () => setTheme(!isDark()) }, ic(dark ? 'sun' : 'moon', 'h-5 w-5'));
}

// Without a saved choice, follow the computer when it switches (e.g. at sunset).
try {
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
    let saved = null;
    try { saved = localStorage.getItem('cc.theme'); } catch { /* fine */ }
    if (!saved) { document.documentElement.classList.toggle('dark', e.matches); document.dispatchEvent(new CustomEvent('themechange')); }
  });
} catch { /* old browser */ }

// --- Live updates (WebSocket) -------------------------------------------------------------
// The server says the moment something changes: a new notification for me, or doses, care
// tasks or people in my company. The page then reloads that part through the normal API.
// If the socket is down, the 30-second check above still finds notifications.

let liveSocket = null;
let liveRetryMs = 1000;
let liveTimer = null;
let liveUp = false;

function setLiveState(up) {
  liveUp = up;
  document.querySelectorAll('.live-state').forEach((el) => {
    el.classList.toggle('hidden', !up);
  });
}

function connectLive() {
  const s = session.get();
  if (!s || liveSocket || !API) return;
  clearTimeout(liveTimer);
  let ws;
  try { ws = new WebSocket(`${API.replace(/^http/i, 'ws')}/notifications/live`); } catch { return; }
  liveSocket = ws;
  ws.addEventListener('open', () => {
    const now = session.get();
    if (now) ws.send(JSON.stringify({ token: now.accessToken })); else ws.close();
  });
  ws.addEventListener('message', (event) => {
    let message;
    try { message = JSON.parse(event.data); } catch { return; }
    if (message.type === 'ready') { liveRetryMs = 1000; setLiveState(true); checkNotifications(); }
    else if (message.type === 'changed') onLiveChange(message.topics || []);
  });
  ws.addEventListener('close', async (event) => {
    if (liveSocket === ws) liveSocket = null;
    setLiveState(false);
    if (!session.get() || event.code === 4429 || ws.cc_stopped) return;
    // 4401: my access token ran out (they last 15 minutes): get a new one, then reconnect.
    if (event.code === 4401) {
      refreshing = refreshing || refreshTokens().finally(() => { refreshing = null; });
      if (!(await refreshing)) return;
    }
    liveTimer = setTimeout(connectLive, liveRetryMs);
    liveRetryMs = Math.min(liveRetryMs * 2, 30000);
  });
}

function disconnectLive() {
  clearTimeout(liveTimer);
  if (liveSocket) { liveSocket.cc_stopped = true; liveSocket.close(); liveSocket = null; }
  setLiveState(false);
}

// Which pages show what. A page reloads quietly when one of its topics changes.
// "roles" and "people" also change what I may do, so most pages listen to "roles".
const LIVE_TOPICS = {
  '/overview': ['doses', 'tasks', 'records', 'people', 'roles'],
  '/today': ['tasks', 'people', 'roles'],
  '/people': ['people', 'roles'], '/patients': ['doses', 'people', 'roles'], '/caregivers': ['people', 'roles'],
  '/roles': ['roles', 'people'], '/notifications': ['notification'],
  '/companies': ['company', 'people'], '/company': ['company'],
};
const PATIENT_TAB_TOPICS = { shifts: ['records'], records: ['records'], documents: ['records'], medicines: ['doses'], reminders: ['doses'], plan: ['tasks'] };

function pageTopics(path) {
  if (LIVE_TOPICS[path]) return LIVE_TOPICS[path];
  const patient = /^\/patients\/[0-9a-f-]{36}(?:\/(\w+))?$/i.exec(path);
  if (patient) return [...(PATIENT_TAB_TOPICS[patient[1] || 'records'] || []), 'people', 'roles'];
  if (/^\/(people|caregivers)\/[0-9a-f-]{36}$/i.test(path)) return ['people', 'roles', 'records'];
  return ['roles'];  // e.g. the access log: only what I may do
}

// Edits not saved yet on this page (typed text, ticked boxes, flipped switches). A live
// reload would throw them away, so it waits and says so instead.
let unsavedEdits = false;
const markUnsaved = () => { unsavedEdits = true; };
document.addEventListener('input', (e) => { if (e.target.closest && e.target.closest('#main')) markUnsaved(); });
document.addEventListener('change', (e) => { if (e.target.closest && e.target.closest('#main')) markUnsaved(); });

let liveRefreshTimer = null;
let lastLiveRender = 0;
let toldAboutChanges = false;

function onLiveChange(topics) {
  if (topics.includes('notification')) checkNotifications();
  const path = (location.hash.slice(1) || '/overview').split('?')[0];
  if (!topics.some((t) => pageTopics(path).includes(t))) return;
  clearTimeout(liveRefreshTimer);
  // Wait a moment so a burst of changes reloads once, and never more than every 3 seconds.
  const wait = Math.max(1200, 3000 - (Date.now() - lastLiveRender));
  liveRefreshTimer = setTimeout(function refresh() {
    if (unsavedEdits) {
      if (!toldAboutChanges) { toast('Someone else changed this page. Save or undo your changes to see theirs.'); toldAboutChanges = true; }
      liveRefreshTimer = setTimeout(refresh, 4000);
      return;
    }
    // Not while a dialog is open, someone is typing, or the tab is hidden: try again shortly.
    const busy = document.querySelector('dialog[open]')
      || (document.activeElement && document.activeElement.closest && document.activeElement.closest('#main input, #main select, #main textarea'));
    if (busy || document.hidden) { liveRefreshTimer = setTimeout(refresh, 4000); return; }
    lastLiveRender = Date.now();
    render({ quiet: true });
  }, wait);
}

document.addEventListener('visibilitychange', () => { if (!document.hidden && session.get() && !liveSocket) connectLive(); });

function shell(current, content) {
  const s = session.get();
  const user = s && s.user;
  const admin = user && user.role === 'admin';
  const nav = h('nav', { 'aria-label': 'Main', class: 'space-y-1' },
    navGroup(null, [
      navLink('#/overview', 'Overview', current, 'overview'),
      can('tasks.view') ? navLink('#/today', 'Today', current, 'today') : null]),
    navGroup('Care', [
      can('records.view') ? navLink('#/patients', 'Patients', current, 'patient') : null,
      can('people.view') ? navLink('#/caregivers', 'Caregivers', current, 'caregiver') : null]),
    navGroup('Team', [
      can('people.view') ? navLink('#/people', 'People', current, 'people') : null,
      can('people.view') ? navLink('#/roles', 'Roles & permissions', current, 'shield') : null]),
    navGroup(admin ? 'Platform' : 'Company', [
      admin ? navLink('#/companies', 'Companies', current, 'building') : null,
      admin ? navLink('#/branding', 'CareCircle logo', current, 'image') : null,
      admin ? navLink('#/email', 'Email', current, 'mail') : null,
      !admin && can('company.settings') ? navLink('#/company', 'Company settings', current, 'settings') : null,
      can('audit.view') ? navLink('#/access-log', 'Access log', current, 'history') : null]));
  const signOut = h('button', {
    class: 'grid h-9 w-9 shrink-0 place-items-center rounded-md text-muted hover:bg-white hover:text-ink',
    'aria-label': 'Sign out', title: 'Sign out',
    onclick: async () => {
      disconnectLive();
      try { await api('/auth/sign-out', { method: 'POST', retry: false }); } catch { /* already ended */ }
      session.clear();
      go('#/sign-in', 'You are signed out.');
    },
  }, ic('logout', 'h-[1.15rem] w-[1.15rem]'));
  const company = s && s.company ? h('div', { class: 'mt-5 flex items-center gap-3 rounded-lg border border-rule bg-white px-3 py-2.5' },
    s.companyLogo
      ? h('img', { src: photoSrc(s.companyLogo), alt: '', class: 'h-9 w-9 shrink-0 rounded object-contain' })
      : iconBadge('building'),
    h('span', { class: 'min-w-0 text-sm font-bold leading-tight' }, s.company)) : null;
  const me = user ? h('div', { class: 'flex items-center gap-3 border-t border-rule pt-4' },
    avatar({ name: user.name }, 'h-9 w-9 text-sm'),
    h('div', { class: 'min-w-0 flex-1' },
      h('p', { class: 'truncate text-sm font-bold' }, user.name),
      h('p', { class: 'truncate text-xs text-muted' }, admin ? 'Platform owner, all companies' : (s.roleName || KIND_NAME[user.role] || 'Supervisor'))),
    signOut) : null;

  const collapsed = document.documentElement.classList.contains('nav-collapsed');
  // Computers: hide or show the side menu. Phones: open the menu drawer.
  const desktopToggle = h('button', { type: 'button', class: 'nav-toggle grid h-10 w-10 shrink-0 place-items-center rounded-full text-muted hover:bg-white hover:text-ink',
    'aria-controls': 'side-nav', 'aria-expanded': collapsed ? 'false' : 'true',
    'aria-label': collapsed ? 'Show the menu' : 'Hide the menu', title: collapsed ? 'Show the menu' : 'Hide the menu',
    onclick: () => setNavCollapsed(!document.documentElement.classList.contains('nav-collapsed')) },
  ic(collapsed ? 'panelOpen' : 'panelLeft', 'h-5 w-5'));
  const menuButton = h('button', { type: 'button', class: `${buttonClass} md:hidden`, 'aria-expanded': 'false', 'aria-controls': 'side-nav',
    onclick: () => setNavOpen(true) }, ic('menu'), 'Menu');
  const closeDrawer = h('button', { type: 'button', class: 'grid h-9 w-9 place-items-center rounded-full text-muted hover:bg-white hover:text-ink md:hidden',
    'aria-label': 'Close the menu', onclick: () => setNavOpen(false) }, ic('x', 'h-5 w-5'));
  const today = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  // Computers: a glass bar that stays at the top; the page scrolls under it.
  const topBar = h('div', { class: 'glass sticky top-3 z-30 mb-8 hidden items-center justify-between gap-4 rounded-2xl px-3 py-2 md:flex' },
    h('div', { class: 'flex items-center gap-3' }, desktopToggle,
      h('div', { class: 'topbar-brand' }, brandLogo()),
      h('p', { class: 'inline-flex items-center gap-2 text-sm text-muted' }, ic('today'), today,
        h('span', { class: `live-state ml-2 inline-flex items-center gap-1.5 rounded-full bg-taken/10 px-2 py-0.5 text-xs font-bold text-taken ${liveUp ? '' : 'hidden'}`,
          title: 'Changes show here as they happen, without reloading.' },
        h('span', { class: 'live-dot h-1.5 w-1.5 rounded-full bg-taken', 'aria-hidden': 'true' }), 'Live'))),
    h('div', { class: 'flex items-center gap-2' }, themeControl('hover:bg-white'), bellControl()));

  return h('div', { class: 'min-h-screen' },
    // Phones: a slim bar with the logo, the bell and the menu button.
    h('header', { class: 'flex items-center justify-between gap-3 border-b border-rule bg-paper px-4 py-3 md:hidden' },
      brandLogo(), h('div', { class: 'flex items-center gap-1' }, themeControl(), bellControl(), menuButton)),
    h('div', { class: 'nav-backdrop', 'aria-hidden': 'true', onclick: () => setNavOpen(false) }),
    h('aside', { id: 'side-nav', class: 'side-nav flex flex-col border-r border-rule bg-paper px-4 py-6 md:py-7' },
      h('div', { class: 'flex items-center justify-between gap-3 px-3' }, brandLogo(), closeDrawer),
      company,
      h('div', { class: 'mt-3 min-h-0 flex-1 overflow-y-auto' }, nav),
      h('div', { class: 'mt-4 px-1' }, me)),
    h('div', { class: 'page-wrap' },
      h('main', { id: 'main', tabindex: '-1', class: 'mx-auto w-full min-w-0 max-w-6xl px-4 pb-10 pt-6 md:px-10 md:pt-3' }, topBar, content)));
}

/** CareCircle's logo comes from the backend (GET /branding), so an admin can change it. */
let branding = null;

async function loadBranding() {
  try {
    const res = await fetch(`${API}/branding`);
    if (!res.ok) return;
    branding = await res.json();
    const icon = document.querySelector('link[rel="icon"]');
    if (icon && branding.mark.custom) { icon.href = photoSrc(branding.mark.uri); icon.type = 'image/png'; }
  } catch { /* keep the built-in look */ }
}

function brandLogo() {
  if (branding && branding.logo.custom) {
    // An uploaded logo may have dark lettering: in dark mode it sits on a light chip.
    return h('span', { class: 'inline-flex rounded-md dark:bg-[#F6F7F9] dark:px-2 dark:py-1' },
      h('img', { src: photoSrc(branding.logo.uri), alt: branding.appName, class: 'h-7 w-auto max-w-[12rem] object-contain object-left' }));
  }
  return h('div', { class: 'flex items-center gap-2' }, brandMark(), h('span', { class: 'text-lg font-bold' }, 'CareCircle'));
}

async function brandingPage(root) {
  await loadBranding();
  if (!branding) { root.replaceChildren(shell('#/branding', [pageTitle('CareCircle logo'), errorBox(new Error('Cannot load the logo.'))])); return; }
  const card = (kind, title, help, previewClass) => {
    const item = branding[kind];
    const msg = h('p', { role: 'alert', class: 'min-h-[1.25rem] text-sm text-missed' });
    const input = h('input', { type: 'file', id: `brand-${kind}`, accept: 'image/png,image/jpeg', class: 'sr-only' });
    input.addEventListener('change', async () => {
      const file = input.files[0];
      msg.textContent = '';
      if (!file) return;
      if (!['image/png', 'image/jpeg'].includes(file.type)) { msg.textContent = 'Choose a PNG or JPEG image.'; return; }
      if (file.size > 2 * 1024 * 1024) { msg.textContent = 'The image must be 2 MB or smaller.'; return; }
      const formData = new FormData();
      formData.append('file', file);
      const res = await fetch(`${API}/admin/branding/${kind}`, { method: 'POST', body: formData,
        headers: { Authorization: `Bearer ${session.get().accessToken}` } });
      if (res.ok) { toast(`${title} saved. The app and this panel show it from now on.`); render(); return; }
      const body = await res.json().catch(() => null);
      msg.textContent = (body && body.error && body.error.message) || 'The image could not be saved.';
    });
    return h('section', { class: 'rounded-lg border border-rule bg-white p-6', 'aria-labelledby': `brand-${kind}-title` },
      h('h2', { id: `brand-${kind}-title`, class: 'text-xl font-bold' }, title),
      h('p', { class: 'mt-1 text-sm text-muted' }, help),
      h('div', { class: 'mt-4 grid h-36 place-items-center rounded-md border border-rule bg-paper p-4' },
        h('img', { src: photoSrc(item.uri), alt: `${title}, ${item.custom ? 'uploaded' : 'built in'}`, class: previewClass })),
      h('p', { class: 'mt-3 text-sm text-muted' }, item.custom ? `Uploaded ${fmtDate(item.updatedAt.slice(0, 10))}.` : 'The built-in CareCircle image.'),
      h('div', { class: 'mt-4 flex flex-wrap items-center gap-3' },
        h('label', { for: `brand-${kind}`, class: `${buttonClass} cursor-pointer` }, ic('upload'), 'Upload new'), input,
        item.custom ? h('button', { class: dangerActionClass, onclick: async () => {
          try {
            await api(`/admin/branding/${kind}`, { method: 'DELETE' });
            toast(`${title}: back to the built-in image.`);
            render();
          } catch (err) { msg.textContent = err.message; }
        } }, ic('undo'), 'Use the built-in one') : null),
      msg);
  };
  root.replaceChildren(shell('#/branding', [pageTitle('CareCircle logo'),
    h('p', { class: 'mb-6 max-w-prose text-muted' },
      'The app and this panel load the logo from the server, so a change shows everywhere without a new app release (phones pick it up the next time the app opens). PNG or JPEG, up to 2 MB; a transparent background works best. Companies set their own logo in their settings.'),
    h('div', { class: 'grid gap-6 lg:grid-cols-2' },
      card('logo', 'Logo with name', 'Wide: the symbol and the name. Shown on sign-in screens and at the top of the menu.', 'max-h-20 max-w-full object-contain'),
      card('mark', 'Symbol', 'Square: the symbol alone. Used where space is small, such as the browser tab.', 'max-h-24 max-w-24 object-contain'))]));
}

function brandMark() {
  // Two linked rings: the dark one passes over the light one at the top.
  const box = svg('svg', { width: 31, height: 22, viewBox: '4 12 56 40', 'aria-hidden': 'true' });
  const ring = (cx, color, extra = {}) => svg('circle', { cx, cy: 32, r: 15, fill: 'none', stroke: color, 'stroke-width': 6.5, ...extra });
  const clip = svg('clipPath', { id: 'brand-top' });
  clip.append(svg('rect', { x: 26, y: 0, width: 40, height: 26 }));
  box.append(ring(24, 'rgb(var(--c-sage))'), ring(40, '#7FB5A6'), clip, ring(24, 'rgb(var(--c-sage))', { 'clip-path': 'url(#brand-top)' }));
  return box;
}

function pageTitle(text, ...after) {
  return h('header', { class: 'mb-8 flex flex-wrap items-end justify-between gap-4' },
    h('h1', { class: 'text-3xl font-bold tracking-tight' }, text), ...after);
}

const inputClass = 'rounded-md border border-rule bg-white px-3 py-2 text-ink';
const buttonClass = 'inline-flex items-center justify-center gap-2 rounded-md border border-rule bg-white px-3 py-2 font-bold hover:border-sage hover:text-sage-dark';
const primaryClass = 'inline-flex items-center justify-center gap-2 rounded-md bg-sage px-4 py-2 font-bold text-white hover:bg-sage-dark';
/** A small text action in lists (Edit, Remove…), with its icon. */
const linkActionClass = 'inline-flex items-center gap-1.5 rounded px-1.5 py-1 font-bold text-sage-dark hover:bg-sage-soft';
const dangerActionClass = 'inline-flex items-center gap-1.5 rounded px-1.5 py-1 font-bold text-missed hover:bg-missed/10';

/** What the signed-in person may do (from /admin/me). The API checks again on every request. */
function can(code) {
  const s = session.get();
  return Boolean(s && s.permissions && s.permissions.includes(code));
}

const KIND_NAME = { patient: 'Patient', caregiver: 'Caregiver', supervisor: 'Supervisor', manager: 'Manager', admin: 'Platform owner', pending: 'Waiting' };
// Who may make people supervisors or managers, and change supervisors: managers and the platform owner.
const runsSupervisors = () => ['admin', 'manager'].includes(myRole());
const isLeader = (kind) => kind === 'supervisor' || kind === 'manager';
/** Roles the signed-in person may give. */
const givableRoles = (roles) => roles.filter((r) => (r.kind !== 'admin' || myRole() === 'admin')
  && (!isLeader(r.kind) || runsSupervisors()));
/** May the signed-in person change this person's role at all? */
const mayChangeRoleOf = (u) => (u.role !== 'admin' || myRole() === 'admin') && (!isLeader(u.role) || runsSupervisors());

function photoSrc(uri) { return uri.startsWith('http') ? uri : `${API}${uri}`; }

function avatar(person, size = 'h-9 w-9 text-sm') {
  if (person.photoUri) {
    return h('img', { src: photoSrc(person.photoUri), alt: '', class: `${size} shrink-0 rounded-full object-cover` });
  }
  const initials = person.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
  return h('span', { 'aria-hidden': 'true', class: `${size} grid shrink-0 place-items-center rounded-full bg-sage-soft font-bold text-sage-dark` }, initials);
}

function roleBadge(u) {
  if (u.role === 'pending') {
    return h('span', { class: 'inline-flex items-center gap-1 rounded-full bg-due/10 px-2.5 py-0.5 text-sm font-bold text-due' },
      'Waiting for a role', u.requestedRole ? h('span', { class: 'font-normal' }, `(asked: ${u.requestedRole})`) : null);
  }
  return h('span', {}, u.roleName || KIND_NAME[u.role]);
}

/** A role picker. Changing kind (e.g. patient to caregiver) asks first. */
function roleSelect(u, roles, onDone) {
  const select = h('select', { 'aria-label': `Role for ${u.name}`, class: `${inputClass} py-1 text-sm` },
    u.role === 'pending' ? h('option', { value: '' }, 'Choose a role…') : null,
    roles.map((r) => h('option', { value: r.id, selected: r.id === u.roleId ? true : null }, r.name)));
  select.addEventListener('change', async () => {
    const role = roles.find((r) => r.id === select.value);
    if (!role) return;
    const kindChange = u.role !== 'pending' && role.kind !== u.role;
    const ok = await confirmAction(`Make ${u.name} a ${role.name}?`,
      kindChange
        ? `${u.name} is now a ${KIND_NAME[u.role].toLowerCase()}. Changing to ${KIND_NAME[role.kind].toLowerCase()} ends their care links (their own records are kept). They will be signed out and must sign in again.`
        : `${u.name} gets the ${role.name} role and its permissions. They will be signed out and must sign in again.`,
      'Change role');
    if (!ok) { select.value = u.roleId || ''; return; }
    try {
      await api(`/admin/users/${u.id}/role`, { method: 'PUT', body: { roleId: role.id } });
      toast(`${u.name} is now a ${role.name}.`);
      onDone();
    } catch (err) { if (err.status !== 401) toast(err.message); select.value = u.roleId || ''; }
  });
  return select;
}

// ---------------------------------------------------------------- pages

// --- Pages anyone can open: forgot password, and choosing a password from an email link -----

/** The frame of the signed-out pages: logo, theme button and one card. */
function publicFrame(...card) {
  return h('main', { id: 'main', class: 'relative grid min-h-screen place-items-center px-4 py-10' },
    h('div', { class: 'absolute right-4 top-4' }, themeControl('hover:bg-white')),
    h('div', { class: 'w-full max-w-md' },
      h('div', { class: 'mb-6 flex justify-center' }, brandLogo()),
      h('div', { class: 'rounded-xl border border-rule bg-white p-8 shadow-[0_1px_2px_rgba(28,36,51,0.06)]' }, ...card)));
}

async function postPublic(path, body) {
  let res;
  try {
    res = await fetch(`${API}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch { throw new Error(`Cannot reach CareCircle right now. Check your internet connection and try again.`); }
  if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => null));
}

function forgotPasswordPage() {
  const email = h('input', { id: 'fp-email', type: 'email', required: true, autocomplete: 'username', class: `${inputClass} w-full` });
  const message = h('p', { role: 'alert', class: 'min-h-[1.5rem] text-sm text-missed' });
  const submit = h('button', { type: 'submit', class: `${primaryClass} w-full py-2.5` }, 'Send me a link');
  const card = h('div', {});
  const form = h('form', { class: 'mt-6 space-y-4', novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    message.textContent = '';
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.value.trim())) { message.textContent = 'Enter the email you sign in with.'; email.focus(); return; }
    submit.disabled = true;
    try {
      await postPublic('/auth/password-reset', { email: email.value.trim() });
      // The same answer whether or not the account exists, like the server.
      card.replaceChildren(
        h('h1', { class: 'text-2xl font-bold tracking-tight' }, 'Check your email'),
        h('p', { class: 'mt-3 text-muted' }, `If ${email.value.trim()} has a CareCircle account, we have sent it a link to choose a new password. The link works for 30 minutes. Check your spam folder if it does not arrive.`),
        h('p', { class: 'mt-6' }, h('a', { href: '#/sign-in', class: 'text-sage-dark underline underline-offset-2' }, 'Back to sign in')));
    } catch (err) { message.textContent = err.message; submit.disabled = false; }
  } },
  h('div', { class: 'space-y-1' }, h('label', { for: 'fp-email', class: 'font-bold' }, 'Email'), email),
  message, submit,
  h('p', { class: 'text-center text-sm' }, h('a', { href: '#/sign-in', class: 'text-sage-dark underline underline-offset-2' }, 'Back to sign in')));
  card.append(h('h1', { class: 'text-2xl font-bold tracking-tight' }, 'Forgot your password?'),
    h('p', { class: 'mt-2 text-muted' }, 'Enter the email you sign in with, for the app or this panel. We will send you a link to choose a new password.'),
    form);
  return publicFrame(card);
}

const isPhone = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

/** Opened from the email link (#/reset-password?token=…): password resets and new accounts. */
function resetPasswordPage() {
  const token = new URLSearchParams(location.hash.split('?')[1] || '').get('token') || '';
  const card = h('div', {});
  if (!token) {
    card.append(h('h1', { class: 'text-2xl font-bold tracking-tight' }, 'This link is not complete'),
      h('p', { class: 'mt-3 text-muted' }, 'Open the link from your email again, or ask for a new one.'),
      h('p', { class: 'mt-6' }, h('a', { href: '#/forgot-password', class: primaryClass }, 'Ask for a new link')));
    return publicFrame(card);
  }
  const password = h('input', { id: 'rp-password', type: 'password', autocomplete: 'new-password', minlength: 8, class: `${inputClass} w-full` });
  const again = h('input', { id: 'rp-again', type: 'password', autocomplete: 'new-password', class: `${inputClass} w-full` });
  const message = h('p', { role: 'alert', class: 'min-h-[1.5rem] text-sm text-missed' });
  const submit = h('button', { type: 'submit', class: `${primaryClass} w-full py-2.5` }, 'Save password');
  const form = h('form', { class: 'mt-6 space-y-4', novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    message.textContent = '';
    if (password.value.length < 8) { message.textContent = 'Use at least 8 characters.'; password.focus(); return; }
    if (password.value !== again.value) { message.textContent = 'The two passwords are not the same.'; again.focus(); return; }
    submit.disabled = true;
    try {
      await postPublic('/auth/password-reset/confirm', { token, newPassword: password.value });
      history.replaceState(null, '', '#/reset-password');  // the link is used up: keep it out of the address bar
      card.replaceChildren(
        h('div', { class: 'flex items-center gap-3' }, iconBadge('check'), h('h1', { class: 'text-2xl font-bold tracking-tight' }, 'Password saved')),
        h('p', { class: 'mt-3 text-muted' }, 'Sign in with your new password in the CareCircle app. If you run a care team or family group, sign in here.'),
        h('p', { class: 'mt-6' }, h('a', { href: '#/sign-in', class: primaryClass }, 'Sign in to the admin panel')));
    } catch (err) {
      if (err.fields && err.fields.token) {
        card.replaceChildren(h('h1', { class: 'text-2xl font-bold tracking-tight' }, 'This link has expired'),
          h('p', { class: 'mt-3 text-muted' }, 'Links work once, for a limited time. Ask for a new one and use it straight away.'),
          h('p', { class: 'mt-6' }, h('a', { href: '#/forgot-password', class: primaryClass }, 'Ask for a new link')));
        return;
      }
      message.textContent = Object.values(err.fields || {})[0] || err.message;
      submit.disabled = false;
    }
  } },
  h('div', { class: 'space-y-1' }, h('label', { for: 'rp-password', class: 'font-bold' }, 'New password'), password,
    h('p', { class: 'text-sm text-muted' }, 'At least 8 characters.')),
  h('div', { class: 'space-y-1' }, h('label', { for: 'rp-again', class: 'font-bold' }, 'Type it again'), again),
  message, submit);
  card.append(...[h('h1', { class: 'text-2xl font-bold tracking-tight' }, 'Choose a password'),
    h('p', { class: 'mt-2 text-muted' }, 'For your CareCircle account. You will be signed out on your other devices.'),
    isPhone() ? h('p', { class: 'mt-4 rounded-md bg-paper px-4 py-3 text-sm' }, 'Have the CareCircle app on this phone? ',
      h('a', { href: `carecircle://reset-password?token=${encodeURIComponent(token)}`, class: 'font-bold text-sage-dark underline underline-offset-2' }, 'Open in the app')) : null,
    form].filter(Boolean));
  return publicFrame(card);
}

function signInPage(notice) {
  const email = h('input', { id: 'email', type: 'email', required: true, autocomplete: 'username', class: `${inputClass} w-full pl-10` });
  const password = h('input', { id: 'password', type: 'password', required: true, autocomplete: 'current-password', class: `${inputClass} w-full pl-10` });
  const withIcon = (iconName, input) => h('div', { class: 'relative' },
    h('span', { class: 'pointer-events-none absolute inset-y-0 left-3 flex items-center text-muted' }, ic(iconName)), input);
  const message = h('p', { role: 'alert', class: 'min-h-[1.5rem] text-sm text-missed' });
  const submit = h('button', { type: 'submit', class: `${primaryClass} w-full py-2.5` }, 'Sign in');

  const form = h('form', {
    class: 'mt-8 space-y-4', novalidate: true,
    onsubmit: async (event) => {
      event.preventDefault();
      message.textContent = '';
      if (!email.value || !password.value) { message.textContent = 'Enter your email and password.'; return; }
      submit.disabled = true;
      submit.replaceChildren('Signing in…');
      try {
        const res = await fetch(`${API}/auth/sign-in`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: email.value, password: password.value }),
        });
        const body = await res.json().catch(() => null);
        if (!res.ok) throw new ApiError(res.status, body);
        if (!['admin', 'manager', 'supervisor'].includes(body.user.role)) {
          // Not staff: end that session straight away.
          await fetch(`${API}/auth/sign-out`, { method: 'POST', headers: { Authorization: `Bearer ${body.accessToken}` } });
          throw new Error('This panel is for supervisors and administrators. Patients and caregivers use the CareCircle app.');
        }
        session.set(body);  // the company and its logo come with /admin/me on the next page
        go('#/overview');
      } catch (err) {
        message.textContent = err instanceof TypeError ? `Cannot reach the API at ${API}. Is it running?` : err.message;
      } finally {
        submit.disabled = false;
        submit.replaceChildren('Sign in');
      }
    },
  },
  h('div', { class: 'space-y-1' }, h('label', { for: 'email', class: 'font-bold' }, 'Email'), withIcon('mail', email)),
  h('div', { class: 'space-y-1' }, h('label', { for: 'password', class: 'font-bold' }, 'Password'), withIcon('lock', password)),
  message, submit,
  h('p', { class: 'text-center text-sm' }, h('a', { href: '#/forgot-password', class: 'text-sage-dark underline underline-offset-2' }, 'Forgot your password?')));

  return h('main', { id: 'main', class: 'relative grid min-h-screen place-items-center px-4 py-10' },
    h('div', { class: 'absolute right-4 top-4' }, themeControl('hover:bg-white')),
    h('div', { class: 'w-full max-w-md' },
      h('div', { class: 'mb-6 flex justify-center' }, brandLogo()),
      h('div', { class: 'rounded-xl border border-rule bg-white p-8 shadow-[0_1px_2px_rgba(28,36,51,0.06)]' },
        h('h1', { class: 'text-2xl font-bold tracking-tight' }, 'Sign in to the admin panel'),
        h('p', { class: 'mt-2 text-muted' }, 'For supervisors and administrators.'),
        notice ? h('p', { role: 'status', class: 'mt-6 flex items-center gap-2 rounded-md bg-sage-soft px-4 py-3 text-sage-dark' }, ic('info'), notice) : null,
        form),
      h('p', { class: 'mt-5 flex items-start justify-center gap-2 text-center text-sm text-muted' }, ic('shield', 'mt-0.5 h-4 w-4'),
        'Every patient record you open is written to the access log.')));
}

/** Day labels for the trend: "Tue, Nov 10" in this browser's language. */
const fmtDay = (iso, opts = { weekday: 'short', month: 'short', day: 'numeric' }) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, opts);

/** Share confirmed over a run of days (null when nothing was due). */
function shareOf(points) {
  const due = points.reduce((n, p) => n + p.due, 0);
  return due ? points.reduce((n, p) => n + p.taken, 0) / due : null;
}

/**
 * The daily adherence line (one series, so no legend: the tile's title names it).
 * Drawn at the box's real width and redrawn when it changes, so labels never shrink.
 * Days with nothing due are gaps, not zeros. Hover or arrow keys show a day's numbers;
 * a hidden table gives screen readers every value.
 */
function trendChart(points) {
  const box = h('div', { class: 'relative mt-4 select-none outline-none', tabindex: '0',
    'aria-label': 'Daily share of doses confirmed. Use the left and right arrow keys to read each day.' });
  const tip = h('div', { class: 'pointer-events-none absolute z-10 hidden min-w-[11rem] rounded-lg border border-rule bg-white px-3 py-2 text-sm shadow-lg', 'aria-hidden': 'true' });
  const spoken = h('p', { class: 'sr-only', 'aria-live': 'polite' });
  const table = h('table', { class: 'sr-only' },
    h('caption', {}, 'Doses confirmed per day, last 14 days'),
    h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Day'), h('th', { scope: 'col' }, 'Confirmed'), h('th', { scope: 'col' }, 'Due'), h('th', { scope: 'col' }, 'Share'))),
    h('tbody', {}, points.map((p) => h('tr', {}, h('th', { scope: 'row' }, fmtDay(p.day)), h('td', {}, p.taken), h('td', {}, p.due), h('td', {}, pct(p.rate))))));
  let active = null;
  let geom = null;

  const describe = (p) => p.due ? `${p.taken} of ${p.due} ${p.due === 1 ? 'dose' : 'doses'} confirmed (${pct(p.rate)})` : 'No doses were due';

  function show(i) {
    if (!geom) return;
    active = i;
    const p = points[i];
    const x = geom.x(i);
    geom.cross.setAttribute('x1', x); geom.cross.setAttribute('x2', x);
    geom.cross.classList.remove('hidden');
    geom.dots.forEach((d) => d.setAttribute('r', d.dataset.i === String(i) ? 6 : 4));
    tip.replaceChildren(h('p', { class: 'font-bold' }, i === points.length - 1 ? `Today, ${fmtDay(p.day, { month: 'short', day: 'numeric' })}` : fmtDay(p.day)),
      h('p', { class: 'text-muted' }, describe(p)));
    tip.classList.remove('hidden');
    const left = Math.min(Math.max(x - tip.offsetWidth / 2, 0), geom.width - tip.offsetWidth);
    tip.style.left = `${left}px`;
    tip.style.top = `${Math.max(geom.y(p.rate ?? 0) - tip.offsetHeight - 14, -8)}px`;
  }
  function hide() {
    active = null;
    if (!geom) return;
    geom.cross.classList.add('hidden');
    geom.dots.forEach((d) => d.setAttribute('r', 4));
    tip.classList.add('hidden');
  }

  function draw() {
    const width = box.clientWidth;
    if (!width) return;
    const height = 200;
    const pad = { left: 40, right: 12, top: 12, bottom: 28 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;
    const step = plotW / Math.max(points.length - 1, 1);
    const x = (i) => pad.left + i * step;
    const y = (v) => pad.top + (1 - v) * plotH;
    const chart = svg('svg', { width, height, viewBox: `0 0 ${width} ${height}`, 'aria-hidden': 'true', class: 'block overflow-visible' });

    // Recessive grid: 0, 50 and 100 per cent.
    for (const v of [0, 0.5, 1]) {
      chart.append(svg('line', { x1: pad.left, x2: width - pad.right, y1: y(v), y2: y(v), class: 'stroke-rule', 'stroke-width': 1 }));
      const label = svg('text', { x: pad.left - 8, y: y(v) + 4, 'text-anchor': 'end', class: 'fill-muted text-[11px]' });
      label.textContent = `${v * 100}%`;
      chart.append(label);
    }
    // Day labels: as many as fit without touching; today is always named.
    const every = Math.max(1, Math.ceil(56 / step));
    points.forEach((p, i) => {
      const last = i === points.length - 1;
      if (!last && ((points.length - 1 - i) % every !== 0 || points.length - 1 - i < every)) return;
      const label = svg('text', { x: x(i), y: height - 8, 'text-anchor': last ? 'end' : 'middle', class: `text-[11px] ${last ? 'fill-ink font-bold' : 'fill-muted'}` });
      label.textContent = last ? 'Today' : fmtDay(p.day, { month: 'short', day: 'numeric' });
      chart.append(label);
    });

    const cross = svg('line', { y1: pad.top, y2: pad.top + plotH, class: 'hidden stroke-muted', 'stroke-width': 1, 'stroke-dasharray': '3 3' });
    chart.append(cross);

    // The line, broken where a day had nothing due.
    let run = [];
    const runs = [];
    points.forEach((p, i) => { if (p.rate === null) { if (run.length) runs.push(run); run = []; } else run.push(i); });
    if (run.length) runs.push(run);
    for (const r of runs) {
      if (r.length < 2) continue;
      const line = svg('path', { d: r.map((i, k) => `${k ? 'L' : 'M'}${x(i)},${y(points[i].rate)}`).join(' '),
        fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', class: 'trend-line text-sage' });
      chart.append(line);
      requestAnimationFrame(() => line.style.setProperty('--len', String(Math.ceil(line.getTotalLength()))));
    }
    const dots = points.map((p, i) => p.rate === null ? null : svg('circle', { cx: x(i), cy: y(p.rate), r: 4,
      fill: 'currentColor', class: 'text-sage stroke-white', 'stroke-width': 2, 'data-i': i })).filter(Boolean);
    dots.forEach((d) => chart.append(d));

    // Hover targets: one column per day, wider than the dot.
    points.forEach((p, i) => {
      chart.append(svg('rect', { x: x(i) - step / 2, y: 0, width: step, height, fill: 'transparent', 'data-i': i }));
    });
    chart.addEventListener('pointermove', (e) => {
      const t = e.target.closest('rect[data-i]');
      if (t) show(Number(t.dataset.i));
    });
    chart.addEventListener('pointerleave', hide);

    geom = { x, y, cross, dots, width };
    box.replaceChildren(chart, tip, spoken, table);
    if (active !== null) show(active);
  }

  box.addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const last = points.length - 1;
    const i = e.key === 'Home' ? 0 : e.key === 'End' ? last
      : Math.min(last, Math.max(0, (active ?? last + (e.key === 'ArrowLeft' ? 1 : -1)) + (e.key === 'ArrowLeft' ? -1 : 1)));
    show(i);
    spoken.textContent = `${fmtDay(points[i].day)}: ${describe(points[i])}`;
  });
  box.addEventListener('blur', hide);
  new ResizeObserver(() => draw()).observe(box);
  return box;
}

/** The tile around the trend: the line, and how this week compares with the one before. */
function trendTile(points, tileClass) {
  const thisWeek = shareOf(points.slice(-7));
  const lastWeek = shareOf(points.slice(0, 7));
  let compare = null;
  if (thisWeek !== null && lastWeek !== null) {
    const diff = Math.round((thisWeek - lastWeek) * 100);
    compare = h('p', { class: 'inline-flex items-center gap-2 text-sm text-muted' },
      ic(diff > 0 ? 'trendUp' : diff < 0 ? 'trendDown' : 'activity', `h-4 w-4 ${diff > 0 ? 'text-taken' : diff < 0 ? 'text-missed' : 'text-muted'}`),
      diff === 0 ? `Same as the week before (${pct(lastWeek)})`
        : `${diff > 0 ? 'Up' : 'Down'} ${Math.abs(diff)} ${Math.abs(diff) === 1 ? 'point' : 'points'} on the week before (${pct(lastWeek)})`);
  }
  const anyDue = points.some((p) => p.due);
  return h('section', { class: `rounded-2xl border border-rule bg-white p-5 ${tileClass}`, 'aria-labelledby': 'trend-title' },
    h('div', { class: 'flex flex-wrap items-center justify-between gap-3' },
      h('div', { class: 'flex items-center gap-3' }, iconBadge('chart'),
        h('div', {}, h('h2', { id: 'trend-title', class: 'text-lg font-bold leading-tight' }, 'Doses confirmed, day by day'),
          h('p', { class: 'text-sm text-muted' }, 'Last 14 days'))),
      compare),
    anyDue ? trendChart(points)
      : h('p', { class: 'mt-6 rounded-xl bg-paper px-4 py-8 text-center text-muted' }, 'No doses were due in the last 14 days, so there is nothing to draw yet.'));
}

async function overviewPage(root) {
  const data = await api(`/admin/overview${query({ timezone: TZ })}`);
  const t = data.remindersToday;
  const parts = [['taken', t.taken], ['skipped', t.skipped || 0], ['due', t.due], ['missed', t.missed], ['upcoming', t.upcoming]];
  const bar = h('div', { class: 'flex h-3 w-full overflow-hidden rounded-full bg-rule', role: 'img',
    'aria-label': parts.map(([k, n]) => `${n} ${STATUS_LABEL[k].toLowerCase()}`).join(', ') },
  t.total ? parts.filter(([, n]) => n).map(([k, n]) => h('span', {
    class: { taken: 'bg-taken', skipped: 'bg-muted/50', due: 'bg-due', missed: 'bg-missed', upcoming: 'bg-upcoming/40' }[k],
    style: `width:${(n / t.total) * 100}%`,
  })) : null);

  // Bento grid: one large tile for the week's adherence, a wide tile for today's doses,
  // tiles for what needs attention, and one small tile per count.
  const tile = (cls, ...children) => h('div', { class: `rounded-2xl border border-rule bg-white p-5 ${cls}` }, ...children);
  const stat = (n, label, iconName, href) => h(href ? 'a' : 'div', { href,
    class: `flex flex-col justify-between gap-4 rounded-2xl border border-rule bg-white p-5 ${href ? 'hover:border-sage' : ''}` },
  iconBadge(iconName), h('div', {}, h('p', { class: 'text-3xl font-bold leading-none' }, n), h('p', { class: 'mt-1.5 text-sm text-muted' }, label)));
  const attention = (href, tone, iconName, text, action) => h('a', { href,
    class: `flex flex-col justify-between gap-4 rounded-2xl border p-5 ${tone === 'missed' ? 'border-missed/25 bg-missed/5 text-missed hover:bg-missed/10' : 'border-due/25 bg-due/10 text-due hover:bg-due/15'}` },
  iconBadge(iconName, tone), h('div', {}, h('p', { class: 'font-bold leading-snug' }, text), h('p', { class: 'mt-1 text-sm underline underline-offset-2' }, action)));

  const waiting = can('people.view') ? (await api('/admin/users?role=pending&pageSize=1')).total : 0;
  const missedTasks = can('tasks.view')
    ? (await api('/admin/today')).reduce((n, d) => n + d.counts.missed, 0) : 0;
  const needs = [
    missedTasks ? attention('#/today?show=attention', 'missed', 'alert', `${missedTasks} care ${missedTasks === 1 ? 'task was' : 'tasks were'} missed today`, 'Open Today') : null,
    waiting ? attention('#/people?role=pending', 'due', 'userPlus', `${waiting} ${waiting === 1 ? 'person is' : 'people are'} waiting for a role`, 'Assign roles') : null,
  ].filter(Boolean);
  root.replaceChildren(shell('#/overview', [
    pageTitle(data.company ? data.company.name : 'All companies',
      h('p', { class: 'inline-flex items-center gap-2 text-sm text-muted' }, ic('clock'), `Times shown in ${TZ}`)),
    h('div', { class: 'grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4' },
      tile('col-span-2 flex items-center justify-center lg:row-span-2', ring(data.adherenceLast7Days, 196)),
      tile('col-span-2',
        h('div', { class: 'flex items-center gap-3' }, iconBadge('pill'), h('h2', { class: 'text-lg font-bold' }, "Today's doses")),
        h('p', { class: 'mt-2 text-muted' }, t.total ? `${t.total} scheduled for ${data.company ? 'your company\'s' : 'all'} patients.` : 'No doses are scheduled today.'),
        h('div', { class: 'mt-4' }, bar),
        h('ul', { class: 'mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm' },
          parts.map(([k, n]) => h('li', {}, h('span', { class: `font-bold ${STATUS_CLASS[k]}` }, n), ' ', STATUS_LABEL[k].toLowerCase()))),
        t.missed ? h('p', { class: 'mt-3 text-sm' }, h('a', { href: '#/patients', class: 'font-bold text-sage-dark underline underline-offset-2' },
          'Find the patients with missed doses')) : null),
      needs.length ? needs.map((n) => h('div', { class: `col-span-2 flex [&>a]:w-full ${needs.length === 1 ? '' : 'sm:col-span-1'}` }, n))
        : tile('col-span-2 flex items-center gap-3', iconBadge('check'),
          h('div', {}, h('p', { class: 'font-bold' }, 'Nothing needs attention'), h('p', { class: 'text-sm text-muted' }, 'No missed care tasks and nobody waiting for a role.'))),
      data.adherenceTrend ? trendTile(data.adherenceTrend, 'col-span-2 lg:col-span-4') : null,
      stat(data.patients, 'active patients', 'patient', can('records.view') ? '#/patients' : null),
      stat(data.caregivers, 'active caregivers', 'caregiver', can('people.view') ? '#/caregivers' : null),
      stat(data.activeLinks, 'caregiver links', 'link', null),
      stat(data.entriesLast7Days, 'records written this week', 'records', null)),
  ]));
}

const PEOPLE_TABS = [['', 'Everyone'], ['pending', 'Waiting for a role'], ['patient', 'Patients'],
  ['caregiver', 'Caregivers'], ['supervisor', 'Supervisors'], ['manager', 'Managers']];

async function peoplePage(root, { role, title, route }) {
  const params = new URLSearchParams(location.hash.split('?')[1] || '');
  const state = { q: params.get('q') || '', page: Number(params.get('page')) || 1, role: role || params.get('role') || '' };
  const me = session.get().user;

  const search = h('input', { type: 'search', value: state.q, placeholder: 'Search by name or email',
    'aria-label': 'Search by name or email', class: `${inputClass} w-full sm:w-80` });
  const form = h('form', { role: 'search', class: 'flex flex-wrap gap-3',
    onsubmit: (e) => { e.preventDefault(); go(`${route}${query({ q: search.value.trim(), role: role ? '' : state.role })}`); } },
  search, h('button', { class: buttonClass }, ic('search'), 'Search'));
  const tableHost = h('div', { class: 'mt-6' }, loading());

  const [roles, waiting] = await Promise.all([
    api('/admin/roles'),
    role ? Promise.resolve(null) : api('/admin/users?role=pending&pageSize=1'),
  ]);
  const tabs = role ? null : h('nav', { 'aria-label': 'Filter people', class: 'mb-6 flex flex-wrap gap-2' },
    PEOPLE_TABS.map(([value, label]) => h('a', {
      href: `${route}${query({ role: value })}`, 'aria-current': state.role === value ? 'page' : null,
      class: `rounded-full border px-3 py-1 text-sm ${state.role === value ? 'border-sage bg-sage-soft font-bold text-sage-dark' : 'border-rule bg-white hover:border-sage'}`,
    }, label, value === 'pending' && waiting && waiting.total ? h('span', { class: 'ml-1.5 rounded-full bg-due px-1.5 text-xs font-bold text-white' }, waiting.total) : null)));
  const addButton = can('people.create') ? h('button', { class: primaryClass, onclick: () => addPersonDialog(roles) }, ic('userPlus'), 'Add person') : null;

  root.replaceChildren(shell(route, [pageTitle(title, addButton), tabs, form, tableHost]));

  try {
    const companies = me.role === 'admin' ? await api('/admin/organizations') : [];
    const data = await api(`/admin/users${query({ role: state.role, q: state.q, page: state.page, pageSize: 25 })}`);
    if (!data.items.length) {
      tableHost.replaceChildren(emptyState(state.q ? 'search' : 'people',
        state.q ? `No one matches "${state.q}". Check the spelling or search by email.`
          : state.role === 'pending' ? 'Nobody is waiting for a role.' : 'No one here yet.'));
      return;
    }
    const assignable = givableRoles(roles);
    const rows = data.items.map((u) => {
      const self = u.id === me.id;
      const roleCell = can('roles.assign') && !self && mayChangeRoleOf(u)
        ? h('div', { class: 'flex flex-col gap-1' }, roleSelect(u, assignable, render),
          u.role === 'pending' && u.requestedRole ? h('span', { class: 'text-xs text-due' }, `Asked for: ${u.requestedRole}`) : null)
        : roleBadge(u);
      let companyCell = null;
      if (me.role === 'admin') {
        companyCell = u.company ? u.company.name : h('span', { class: 'text-muted' }, u.role === 'admin' ? 'All companies' : 'None');
        if (u.role !== 'admin') {
          const select = h('select', { 'aria-label': `Company for ${u.name}`, class: `${inputClass} py-1 text-sm` },
            isLeader(u.role) ? null : h('option', { value: '' }, 'No company'),
            companies.map((c) => h('option', { value: c.id, selected: u.company && u.company.id === c.id ? true : null }, c.name)));
          select.addEventListener('change', async () => {
            const target = companies.find((c) => c.id === select.value);
            const ok = await confirmAction(`Move ${u.name}?`,
              target ? `${u.name} will belong to ${target.name}. Only that company's supervisors will see them.`
                : `${u.name} will not belong to any company. Only admins will see them.`, 'Move');
            if (!ok) { render(); return; }
            try {
              await api(`/admin/users/${u.id}`, { method: 'PATCH', body: { organizationId: select.value || null } });
              toast(target ? `${u.name} now belongs to ${target.name}.` : `${u.name} no longer belongs to a company.`);
            } catch (err) { toast(err.message); }
            render();
          });
          companyCell = select;
        }
      }
      const statusCell = can('people.deactivate') && !self ? accessSwitch(u)
        : (u.isActive ? 'Active' : h('span', { class: 'text-missed' }, 'Turned off'));
      // Icon buttons keep the row short; each has a spoken name and a tooltip.
      const iconAction = (tag, attrs, iconName, label, danger = false) => h(tag, { ...attrs, 'aria-label': label, title: label,
        class: `grid h-8 w-8 place-items-center rounded-md ${danger ? 'text-missed hover:bg-missed/10' : 'text-sage-dark hover:bg-sage-soft'}` },
      ic(iconName, 'h-[1.05rem] w-[1.05rem]'));
      const actions = h('div', { class: 'flex items-center justify-end gap-0.5' },
        iconAction('a', { href: `#/people/${u.id}` }, 'user', `Open ${u.name}'s profile`),
        can('people.edit') ? iconAction('a', { href: `#/people/${u.id}?edit=1` }, 'pencil', `Edit ${u.name}`) : null,
        can('people.deactivate') && !self && u.isActive ? iconAction('button', { onclick: () => deletePerson(u) }, 'trash', `Delete ${u.name}'s account`, true) : null);
      return h('tr', { class: 'border-t border-rule align-middle' },
        h('td', { class: 'py-3 pr-4' }, h('div', { class: 'flex items-center gap-3' }, avatar(u),
          h('div', { class: 'whitespace-nowrap' }, nameLink(u, role), self ? h('span', { class: 'ml-2 text-xs text-muted' }, '(you)') : null))),
        h('td', { class: 'py-3 pr-4 text-muted' }, u.email),
        h('td', { class: 'py-3 pr-4' }, roleCell),
        me.role === 'admin' ? h('td', { class: 'py-3 pr-4' }, companyCell) : null,
        h('td', { class: 'py-3 pr-4' }, statusCell),
        // Admins see an extra Company column, so the join date waits for a wide screen.
        h('td', { class: `py-3 pr-4 text-muted whitespace-nowrap ${me.role === 'admin' ? 'hidden 2xl:table-cell' : ''}` }, fmtDate(u.createdAt.slice(0, 10))),
        h('td', { class: 'py-3' }, actions));
    });
    const head = ['Name', 'Email', 'Role', me.role === 'admin' ? 'Company' : null, 'Account', 'Joined', '']
      .filter((x) => x !== null);
    tableHost.replaceChildren(
      h('div', { class: 'overflow-x-auto' }, h('table', { class: 'w-full text-left' },
        h('thead', {}, h('tr', { class: 'text-sm text-muted' }, head.map((c) => h('th', { scope: 'col',
          class: `pb-2 pr-4 font-normal ${c === 'Joined' && me.role === 'admin' ? 'hidden 2xl:table-cell' : ''}` }, c === '' ? h('span', { class: 'sr-only' }, 'Actions') : c)))),
        h('tbody', {}, rows))),
      pager(data, (page) => go(`${route}${query({ q: state.q, role: role ? '' : state.role, page })}`)));
  } catch (err) {
    if (err.status !== 401) tableHost.replaceChildren(errorBox(err));
  }
}

/** On the Patients page a name opens their records; on Caregivers, their patients. */
function nameLink(u, pageRole) {
  const href = pageRole === 'patient' && u.role === 'patient' && can('records.view') ? `#/patients/${u.id}`
    : pageRole === 'caregiver' && u.role === 'caregiver' ? `#/caregivers/${u.id}` : null;
  return href ? h('a', { href, class: 'font-bold text-sage-dark underline-offset-2 hover:underline' }, u.name)
    : h('span', { class: 'font-bold' }, u.name);
}

async function deletePerson(u, after) {
  const ok = await confirmAction(`Delete ${u.name}'s account?`,
    'The account is turned off: they are signed out everywhere and cannot sign in. Their health records and history are kept, and you can turn the account back on later.',
    'Delete account');
  if (!ok) return;
  try {
    await api(`/admin/users/${u.id}`, { method: 'DELETE' });
    toast(`${u.name}'s account is deleted (turned off). Records are kept.`);
    if (after) after(); else render();
  } catch (err) { if (err.status !== 401) toast(err.message); }
}

/** "Add person" form in a dialog. They get an email to choose their password. */
function addPersonDialog(roles) {
  const me = session.get().user;
  const field = (id, label, input, hint) => h('div', { class: 'flex flex-col gap-1' },
    h('label', { for: id, class: 'font-bold' }, label), input, hint ? h('span', { class: 'text-sm text-muted' }, hint) : null);
  const name = h('input', { id: 'np-name', required: true, maxlength: 100, class: inputClass });
  const email = h('input', { id: 'np-email', type: 'email', required: true, maxlength: 254, class: inputClass });
  const phone = h('input', { id: 'np-phone', type: 'tel', maxlength: 30, class: inputClass });
  const role = can('roles.assign') ? h('select', { id: 'np-role', class: inputClass },
    h('option', { value: '' }, 'No role yet (waiting)'),
    givableRoles(roles).map((r) => h('option', { value: r.id }, r.name))) : null;
  // The platform owner chooses the company (e.g. a new company's first manager).
  const companySelect = me.role === 'admin' ? h('select', { id: 'np-company', class: inputClass },
    h('option', { value: '' }, 'No company')) : null;
  if (companySelect) {
    api('/admin/organizations').then((list) => list.forEach((c) => companySelect.append(h('option', { value: c.id }, c.name))))
      .catch(() => { /* the field stays with "No company" */ });
  }
  const message = h('p', { role: 'alert', class: 'min-h-[1.25rem] text-sm text-missed' });
  const dialog = h('dialog', { class: 'w-[min(32rem,calc(100%-2rem))] rounded-lg p-0 text-ink' });
  const form = h('form', { class: 'space-y-4 p-6', novalidate: true,
    onsubmit: async (e) => {
      e.preventDefault();
      message.textContent = '';
      if (!name.value.trim() || !email.value.trim()) { message.textContent = 'Enter a name and an email.'; return; }
      try {
        const made = await api('/admin/users', { method: 'POST', body: {
          name: name.value.trim(), email: email.value.trim(), phone: phone.value.trim() || null,
          roleId: role && role.value ? role.value : null,
          ...(companySelect ? { organizationId: companySelect.value || null } : {}) } });
        dialog.close();
        toast(`${made.person.name} is added. We emailed them a link to choose a password.`);
        go(`#/people/${made.person.id}`);
      } catch (err) {
        message.textContent = Object.values(err.fields || {})[0] || err.message;
      }
    } },
  h('h2', { class: 'text-lg font-bold' }, 'Add a person'),
  field('np-name', 'Full name', name),
  field('np-email', 'Email', email, 'They get an email with a link to choose their password.'),
  field('np-phone', 'Phone (optional)', phone),
  role ? field('np-role', 'Role', role) : null,
  companySelect ? field('np-company', 'Company', companySelect, 'Managers and supervisors need one. To start a new company, create it on Companies first.') : null,
  message,
  h('div', { class: 'flex justify-end gap-3' },
    h('button', { type: 'button', class: 'rounded-md px-4 py-2 hover:bg-paper', onclick: () => dialog.close() }, 'Cancel'),
    h('button', { class: primaryClass }, 'Add person')));
  dialog.append(form);
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  name.focus();
}

/** On/off switch for an account. Off signs the person out everywhere at once. */
function accessSwitch(u) {
  const on = u.isActive;
  const button = h('button', {
    type: 'button', role: 'switch', 'aria-checked': on ? 'true' : 'false',
    'aria-label': `${u.name}'s account`,
    class: `relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${on ? 'bg-sage' : 'bg-rule'}`,
    onclick: async () => {
      if (on) {
        const ok = await confirmAction(`Turn off ${u.name}'s account?`,
          'They are signed out on every device at once and cannot sign in until you turn the account back on.',
          'Turn off account');
        if (!ok) return;
      }
      button.disabled = true;
      try {
        await api(`/admin/users/${u.id}`, { method: 'PATCH', body: { isActive: !on } });
        toast(on ? `${u.name}'s account is turned off.` : `${u.name}'s account is turned on.`);
        render();
      } catch (err) {
        if (err.status !== 401) toast(err.message);
        button.disabled = false;
      }
    },
  }, h('span', { class: `inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-[22px]' : 'translate-x-0.5'}` }));
  return h('div', { class: 'flex items-center gap-3' }, button,
    h('span', { class: on ? 'text-ink' : 'text-missed' }, on ? 'Active' : 'Turned off'));
}

function pager(data, goTo) {
  const pages = Math.max(1, Math.ceil(data.total / data.pageSize));
  if (pages === 1) return h('p', { class: 'mt-4 text-sm text-muted' }, `${data.total} shown`);
  return h('nav', { 'aria-label': 'Pages', class: 'mt-6 flex items-center gap-4' },
    h('button', { class: buttonClass, disabled: data.page <= 1 ? true : null, onclick: () => goTo(data.page - 1) }, 'Previous'),
    h('span', { class: 'text-muted' }, `Page ${data.page} of ${pages} (${data.total} total)`),
    h('button', { class: buttonClass, disabled: data.page >= pages ? true : null, onclick: () => goTo(data.page + 1) }, 'Next'));
}

const PROFILE_FIELDS = [
  ['phone', 'Phone', 'tel'], ['dateOfBirth', 'Date of birth', 'date'], ['address', 'Address', 'text'],
  ['emergencyContactName', 'Emergency contact', 'text'], ['emergencyContactPhone', 'Emergency contact phone', 'tel'],
];
const CHANGE_LABEL = { created: 'Account created', role: 'Role changed', permissions: 'Permissions changed',
  active: 'Account turned on/off', details: 'Details edited', photo: 'Photo changed', company: 'Company changed',
  email: 'Email changed' };

const FIELD_LABEL = { name: 'name', phone: 'phone', date_of_birth: 'date of birth', address: 'address',
  emergency_contact_name: 'emergency contact', emergency_contact_phone: 'emergency contact phone', notes: 'notes' };

function describeChange(c, catalog) {
  const a = c.after || {}; const b = c.before || {};
  const permName = (code) => { const p = (catalog || []).find((x) => x.code === code); return p ? p.description : code; };
  if (c.change === 'role') return `${(b.role && b.role.name) || 'Waiting'} to ${(a.role && a.role.name) || '?'}`;
  if (c.change === 'active') return a.isActive ? 'Turned on' : 'Turned off';
  if (c.change === 'permissions') {
    const parts = [];
    if ((a.extra || []).length) parts.push(`given: ${a.extra.map(permName).join(', ')}`);
    if ((a.revoked || []).length) parts.push(`removed: ${a.revoked.map(permName).join(', ')}`);
    return parts.length ? parts.join('; ') : 'Back to what the role gives';
  }
  if (c.change === 'details') return Object.keys(a).map((k) => `${FIELD_LABEL[k] || k}: ${b[k] ?? '—'} to ${a[k] ?? '—'}`).join('; ');
  if (c.change === 'created') return `${a.name}, ${a.role}`;
  if (c.change === 'email') return `${b.email} to ${a.email}`;
  if (c.change === 'photo') return a.photo === 'removed' ? 'Photo removed' : 'New photo';
  return '';
}

async function profilePage(root, userId) {
  const [p, catalog, roles] = await Promise.all([
    api(`/admin/users/${encodeURIComponent(userId)}`), api('/admin/permissions'), api('/admin/roles')]);
  const u = p.person;
  const me = session.get().user;
  const self = u.id === me.id;
  const editing = new URLSearchParams(location.hash.split('?')[1] || '').get('edit') === '1';
  const reload = () => render();

  // Photo
  const fileInput = h('input', { type: 'file', accept: 'image/jpeg,image/png', class: 'sr-only', id: 'photo-file' });
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { toast('The photo must be 5 MB or smaller.'); return; }
    const formData = new FormData();
    formData.append('file', file);
    const s = session.get();
    const res = await fetch(`${API}/admin/users/${u.id}/photo`, { method: 'POST', body: formData,
      headers: { Authorization: `Bearer ${s.accessToken}` } });
    if (res.ok) { toast('Photo saved.'); reload(); } else {
      const body = await res.json().catch(() => null);
      toast((body && body.error && body.error.message) || 'The photo could not be saved.');
    }
  });
  const photoControls = can('people.edit') ? h('div', { class: 'mt-3 flex flex-col items-start gap-1 text-sm' },
    h('label', { for: 'photo-file', class: `${linkActionClass} cursor-pointer` }, ic('camera'), u.photoUri ? 'Change photo' : 'Add photo'),
    fileInput,
    u.photoUri ? h('button', { class: dangerActionClass, onclick: async () => {
      try { await api(`/admin/users/${u.id}/photo`, { method: 'DELETE' }); toast('Photo removed.'); reload(); } catch (err) { toast(err.message); }
    } }, ic('trash'), 'Remove') : null) : null;

  // Details
  const inputs = {};
  const detailRows = [['name', 'Full name', 'text'], ...PROFILE_FIELDS].map(([key, label, type]) => {
    const value = key === 'name' ? u.name : (p[key] || '');
    if (!editing || !can('people.edit')) return fact(label, value || '—');
    inputs[key] = h('input', { id: `f-${key}`, type, value, class: `${inputClass} w-full`, maxlength: key === 'address' ? 300 : 100 });
    return h('div', { class: 'flex flex-col gap-1' }, h('label', { for: `f-${key}`, class: 'text-sm text-muted' }, label), inputs[key]);
  });
  // Email: a supervisor's or manager's only by a manager or the platform owner.
  const mayEditEmail = can('people.edit') && (u.role !== 'admin' || myRole() === 'admin')
    && (!isLeader(u.role) || self || runsSupervisors());
  const emailInput = editing && mayEditEmail
    ? h('input', { id: 'f-email', type: 'email', value: u.email, autocomplete: 'off', class: `${inputClass} w-full`, maxlength: 254 }) : null;
  if (emailInput) {
    detailRows.splice(1, 0, h('div', { class: 'flex flex-col gap-1' },
      h('label', { for: 'f-email', class: 'text-sm text-muted' }, 'Email (they sign in with this)'), emailInput));
  }
  const notes = editing && can('people.edit')
    ? h('div', { class: 'flex flex-col gap-1 sm:col-span-2' }, h('label', { for: 'f-notes', class: 'text-sm text-muted' }, 'Notes'),
      inputs.notes = h('textarea', { id: 'f-notes', rows: 3, maxlength: 2000, class: `${inputClass} w-full` }, p.notes || ''))
    : (p.notes ? h('div', { class: 'sm:col-span-2' }, fact('Notes', p.notes)) : null);
  const detailMsg = h('p', { role: 'alert', class: 'text-sm text-missed' });
  const detailsForm = h('form', { class: 'mt-4', novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    const body = {};
    for (const [key, el] of Object.entries(inputs)) body[key] = el.value.trim() || null;
    if (!body.name) { detailMsg.textContent = 'A name is required.'; return; }
    const newEmail = emailInput ? emailInput.value.trim().toLowerCase() : u.email;
    if (newEmail !== u.email) {
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(newEmail)) { detailMsg.textContent = 'Enter a valid email address.'; return; }
      const ok = await confirmAction(`Change ${u.name}'s email?`,
        `From now on ${self ? 'you sign' : 'they sign'} in with ${newEmail}, and CareCircle emails go there. The password stays the same. Both ${u.email} and ${newEmail} will get an email about it.`,
        'Change email');
      if (!ok) return;
      body.email = newEmail;
    }
    try {
      await api(`/admin/users/${u.id}`, { method: 'PATCH', body });
      toast(body.email ? 'Details saved. Both email addresses have been told.' : 'Details saved.');
      go(`#/people/${u.id}`);
    } catch (err) { detailMsg.textContent = Object.entries(err.fields || {}).map(([k, v]) => `${k}: ${v}`).join(' ') || err.message; }
  } },
  h(editing ? 'div' : 'dl', { class: 'grid gap-x-10 gap-y-4 sm:grid-cols-2' }, detailRows, notes),
  editing ? h('div', { class: 'mt-4 flex items-center gap-3' }, h('button', { class: primaryClass }, ic('check'), 'Save details'),
    h('a', { href: `#/people/${u.id}`, class: 'underline underline-offset-2' }, 'Cancel'), detailMsg) : null);

  // Role
  const assignable = givableRoles(roles);
  const roleBlock = h('section', { class: 'mt-10' },
    sectionTitle('shield', 'Role'),
    h('div', { class: 'mt-4 flex flex-wrap items-center gap-4' },
      can('roles.assign') && !self && mayChangeRoleOf(u) ? roleSelect(u, assignable, reload) : roleBadge(u),
      u.role === 'pending' && u.requestedRole ? h('span', { class: 'text-due' }, `Asked for: ${u.requestedRole}`) : null,
      self ? h('span', { class: 'text-sm text-muted' }, 'You cannot change your own role.') : null),
    p.activeLinks ? h('p', { class: 'mt-2 text-sm text-muted' }, `${p.activeLinks} active care link${p.activeLinks === 1 ? '' : 's'}. Changing between patient and caregiver ends them.`) : null);

  // Permissions: what this person may do now. A manager ticks to give, unticks to take away.
  const permBlock = permissionsSection(u, p, catalog, reload);

  // History
  const history = h('section', { class: 'mt-10' },
    sectionTitle('history', 'History'),
    p.history.length ? h('ol', { class: 'divide-y divide-rule' }, p.history.map((c) => h('li', { class: 'flex flex-wrap justify-between gap-2 py-3' },
      h('span', {}, h('span', { class: 'font-bold' }, CHANGE_LABEL[c.change] || c.change), ' ', h('span', { class: 'text-muted' }, describeChange(c, catalog))),
      h('span', { class: 'text-sm text-muted' }, `${fmtDateTime(c.at)}${c.by ? `, by ${c.by.name}` : ''}`))))
      : h('p', { class: 'py-4 text-muted' }, 'No changes yet.'));

  const links = h('p', { class: 'mt-4 flex flex-wrap gap-2 text-sm' },
    u.role === 'patient' && can('records.view') ? h('a', { href: `#/patients/${u.id}`, class: buttonClass }, ic('records'), 'Open health records') : null,
    u.role === 'caregiver' ? h('a', { href: `#/caregivers/${u.id}`, class: buttonClass }, ic('patient'), 'Patients they look after') : null,
    can('people.edit') && !editing ? h('a', { href: `#/people/${u.id}?edit=1`, class: buttonClass }, ic('pencil'), 'Edit details') : null,
    can('people.deactivate') && !self && u.isActive ? h('button', { class: `${buttonClass} text-missed hover:border-missed hover:text-missed`,
      onclick: () => deletePerson(u, reload) }, ic('trash'), 'Delete account') : null);

  root.replaceChildren(shell('#/people', [
    h('p', { class: 'mb-4' }, h('a', { href: '#/people', class: 'inline-flex items-center gap-1.5 text-muted hover:text-ink' }, ic('arrowLeft'), 'All people')),
    h('header', { class: 'flex flex-wrap items-start gap-6' },
      h('div', {}, avatar(u, 'h-28 w-28 text-3xl'), photoControls),
      h('div', { class: 'min-w-0 flex-1' },
        h('h1', { class: 'text-3xl font-bold tracking-tight' }, u.name),
        h('p', { class: 'mt-1 flex min-w-0 items-center gap-2 break-all text-muted' }, ic('mail'), u.email),
        h('div', { class: 'mt-3 flex flex-wrap items-center gap-4' }, roleBadge(u),
          can('people.deactivate') && !self ? accessSwitch(u) : h('span', {}, u.isActive ? 'Active' : 'Turned off'),
          u.company ? h('span', { class: 'inline-flex items-center gap-1.5 text-muted' }, ic('building'), u.company.name) : null),
        links)),
    h('section', { class: 'mt-10' }, sectionTitle('user', 'Details'), detailsForm),
    signatureSection(u, self), roleBlock, permBlock, history]));
  if (editing && inputs.name) inputs.name.focus();
}

/** Which app a permission is used in, as a small label. */
const APP_LABEL = { web: 'Web app', mobile: 'Mobile app', both: 'Mobile and web app' };

/** A read-only yes/no mark, used where a box cannot be changed (so it never looks clickable). */
function permMark(on, label) {
  return h('span', { class: `inline-flex h-5 w-5 shrink-0 items-center justify-center rounded ${on ? 'bg-sage-soft text-sage-dark' : 'text-muted'}`,
    role: 'img', 'aria-label': label, title: label }, on ? ic('check', 'h-3.5 w-3.5') : '–');
}

const GROUP_ICON = { web: 'monitor', mobile: 'phone', both: 'tasks' };

/** A section heading with its icon and a rule under it. */
function sectionTitle(iconName, text, ...after) {
  return h('div', { class: 'flex flex-wrap items-center justify-between gap-3 border-b border-rule pb-3' },
    h('h2', { class: 'flex items-center gap-2.5 text-xl font-bold' }, ic(iconName, 'h-5 w-5 text-sage-dark'), text), ...after);
}

/** What an empty list says, with an icon, so it reads as a state and not as a missing page. */
function emptyState(iconName, text, action = null) {
  return h('div', { class: 'flex flex-col items-center gap-3 rounded-lg border border-dashed border-rule px-6 py-10 text-center' },
    iconBadge(iconName, 'muted'), h('p', { class: 'max-w-sm text-muted' }, text), action);
}

function permissionsSection(u, p, catalog, reload) {
  const fromRole = new Set(p.rolePermissions);
  const extra = new Set(p.extraPermissions);
  const revoked = new Set(p.revokedPermissions || []);
  const has = new Set(p.effectivePermissions);
  const locked = p.permissionsLockedReason;
  const staffKind = isLeader(u.role) || u.role === 'admin';
  // Patients and caregivers cannot open the web app, so its permissions are not shown for them.
  const shown = catalog.filter((c) => staffKind || c.app !== 'web');
  const groups = [...new Set(shown.map((c) => c.group))];
  const boxes = {};
  const permMsg = h('p', { role: 'alert', class: 'text-sm text-missed' });
  const pill = (text, cls) => h('span', { class: `mt-1 inline-block rounded-full px-2 py-0.5 text-xs font-bold ${cls}` }, text);
  const note = (c) => {
    if (revoked.has(c.code)) return pill('Removed for this person', 'bg-missed/10 text-missed');
    if (extra.has(c.code)) return pill('Given to this person', 'bg-sage-soft text-sage-dark');
    if (fromRole.has(c.code)) return h('span', { class: 'mt-1 block text-xs text-muted' }, `From the ${u.roleName || ''} role`);
    return null;
  };
  const row = (c) => {
    const text = h('span', { class: 'min-w-0' }, h('span', { class: 'block leading-snug' }, c.description), note(c));
    if (locked) {
      return h('div', { class: 'flex items-start gap-3 rounded-md px-3 py-2.5' }, permMark(has.has(c.code), has.has(c.code) ? 'Has this' : 'Does not have this'), text);
    }
    const box = h('input', { type: 'checkbox', id: `perm-${c.code}`, class: 'mt-0.5 h-5 w-5 shrink-0 accent-sage',
      checked: has.has(c.code) ? true : null });
    boxes[c.code] = box;
    return h('label', { for: `perm-${c.code}`, class: 'flex cursor-pointer items-start gap-3 rounded-md px-3 py-2.5 hover:bg-paper' }, box, text);
  };
  const chosenChanges = () => {
    const ticked = new Set(Object.entries(boxes).filter(([, el]) => el.checked).map(([code]) => code));
    return {
      body: { permissions: [...ticked].filter((code) => !fromRole.has(code)),
        revoked: [...fromRole].filter((code) => boxes[code] && !ticked.has(code)) },
      given: [...ticked].filter((code) => !has.has(code)),
      removed: [...has].filter((code) => boxes[code] && !ticked.has(code)),
    };
  };
  const form = h('form', { class: 'mt-4', onsubmit: async (e) => {
    e.preventDefault();
    permMsg.textContent = '';
    const change = chosenChanges();
    if (!change.given.length && !change.removed.length) { permMsg.textContent = 'Nothing changed.'; return; }
    if (!(await confirmPermissionChange(u, change, catalog))) return;
    try {
      await api(`/admin/users/${u.id}/permissions`, { method: 'PUT', body: change.body });
      toast(`Permissions saved for ${u.name}.`);
      reload();
    } catch (err) { permMsg.textContent = err.message; }
  } },
  h('div', { class: 'space-y-4' }, groups.map((group) => {
    const first = shown.find((c) => c.group === group);
    return h('fieldset', { class: 'rounded-lg border border-rule bg-white p-4' },
      h('legend', { class: 'flex items-center gap-2 px-1 font-bold' }, ic(GROUP_ICON[first.app] || 'shield', 'h-[1.1rem] w-[1.1rem] text-sage-dark'), group),
      h('div', { class: 'grid gap-x-4 sm:grid-cols-2' }, shown.filter((c) => c.group === group).map(row)));
  })),
  locked ? null : h('div', { class: 'mt-4 flex flex-wrap items-center gap-3' },
    h('button', { class: primaryClass }, ic('check'), 'Save permissions'),
    h('button', { type: 'button', class: buttonClass, onclick: () => reload() }, ic('undo'), 'Undo'), permMsg));
  return h('section', { class: 'mt-10' },
    sectionTitle('lock', 'Permissions'),
    locked ? h('p', { class: 'mt-3 flex max-w-prose items-start gap-2 rounded-md bg-rule/40 px-3 py-2.5 text-sm' }, ic('lock', 'mt-0.5 h-4 w-4 text-muted'), locked) : null,
    h('p', { class: 'mt-3 max-w-prose text-sm text-muted' }, locked ? null : (staffKind
      ? `Ticked = ${u.name} may do it. Untick to take a permission away from only this person; tick to give one their role does not have. The ${u.roleName || ''} role itself is changed on Roles & permissions.`
      : `Ticked = ${u.name} may do it in the mobile app. Untick to take a permission away from only this person; tick to give one their role does not have. The web app (admin panel) is only for supervisors.`)),
    form);
}

/** Asks before saving, saying exactly what changes. */
function confirmPermissionChange(u, change, catalog) {
  const name = (code) => (catalog.find((c) => c.code === code) || { description: code }).description;
  const lines = [];
  if (change.given.length) lines.push(`Give: ${change.given.map(name).join('; ')}.`);
  if (change.removed.length) lines.push(`Take away: ${change.removed.map(name).join('; ')}.`);
  const company = u.company ? u.company.name : 'their company';
  lines.push(isLeader(u.role)
    ? `${u.name} and the other supervisors and managers of ${company} will be notified, by email too.`
    : `${u.name} will be notified in the app and by email, and so will the supervisors and managers of ${company}.`);
  return confirmAction(`Are you sure you want to change ${u.name}'s permissions?`, lines.join(' '), 'Yes, save and notify');
}

const KIND_ICON = { patient: 'patient', caregiver: 'caregiver', supervisor: 'shield', manager: 'building', admin: 'lock' };
const KIND_HELP = {
  patient: 'Gets medicine reminders and keeps their own records in the app.',
  caregiver: 'Looks after their assigned patients in the app: doses, records and care tasks.',
  supervisor: 'Runs the care team from this admin panel.',
  manager: 'Runs the whole company: every permission, including supervisors\' roles and permissions.',
  admin: 'Above all companies: creates companies and their first manager.',
};

/** Does this permission mean anything for people of this kind? The web app is staff only. */
const appliesTo = (c, kind) => !(c.app === 'web' && (kind === 'patient' || kind === 'caregiver'));

/** A labelled on/off switch. */
function toggleSwitch(on, label, onChange) {
  const btn = h('button', { type: 'button', role: 'switch', class: 'switch', 'aria-checked': String(on), 'aria-label': label });
  btn.addEventListener('click', () => {
    const next = btn.getAttribute('aria-checked') !== 'true';
    btn.setAttribute('aria-checked', String(next));
    onChange(next);
  });
  return btn;
}

/** "New role" in a dialog: name, what kind of person it is for, and where to start. */
function newRoleDialog(roles, onCreated) {
  const dialog = h('dialog', { class: 'w-[min(34rem,calc(100%-2rem))] rounded-2xl bg-white p-0 text-ink shadow-2xl', 'aria-labelledby': 'new-role-title' });
  const name = h('input', { id: 'role-name', maxlength: 60, class: `${inputClass} w-full`, placeholder: 'For example: Night nurse', autocomplete: 'off' });
  const msg = h('p', { role: 'alert', class: 'min-h-[1.25rem] text-sm text-missed' });
  let kind = 'caregiver';
  const start = h('select', { id: 'role-start', class: `${inputClass} w-full` });
  const fillStart = () => start.replaceChildren(
    h('option', { value: '' }, kind === 'supervisor' ? 'Only "Sign in to the admin panel"' : 'No permissions yet'),
    roles.filter((r) => r.kind === kind).map((r) => h('option', { value: r.id }, `The same as ${r.name}`)));
  const kindCards = h('div', { class: `grid gap-2 ${myRole() === 'admin' ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`, role: 'radiogroup', 'aria-labelledby': 'role-kind-label' },
    ['caregiver', 'patient', ...(myRole() === 'admin' ? ['supervisor'] : [])].map((k) => {
      const input = h('input', { type: 'radio', name: 'role-kind', value: k, class: 'peer sr-only', checked: k === kind ? true : null,
        onchange: () => { kind = k; fillStart(); } });
      return h('label', { class: 'block cursor-pointer' }, input,
        h('span', { class: 'flex h-full flex-col gap-2 rounded-xl border border-rule p-3 transition-colors hover:border-sage peer-checked:border-sage peer-checked:bg-sage-soft peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-sage' },
          h('span', { class: 'flex items-center gap-2 font-bold' }, ic(KIND_ICON[k], 'h-4 w-4 text-sage-dark'), KIND_NAME[k]),
          h('span', { class: 'text-xs leading-snug text-muted' }, KIND_HELP[k])));
    }));
  fillStart();
  const close = () => { dialog.close(); dialog.remove(); };
  const form = h('form', { class: 'p-6', novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    msg.textContent = '';
    if (!name.value.trim()) { msg.textContent = 'Give the role a name.'; name.focus(); return; }
    const source = roles.find((r) => r.id === start.value);
    try {
      const created = await api('/admin/roles', { method: 'POST', body: { name: name.value.trim(), kind,
        permissions: source ? source.permissions : (kind === 'supervisor' ? ['panel.access'] : []) } });
      close();
      toast(`${created.name} role created. Switch on what it may do.`);
      onCreated(created);
    } catch (err) { msg.textContent = Object.values(err.fields || {})[0] || err.message; }
  } },
  h('div', { class: 'flex items-start justify-between gap-4' },
    h('div', { class: 'flex items-center gap-3' }, iconBadge('plus'),
      h('div', {}, h('h2', { id: 'new-role-title', class: 'text-xl font-bold' }, 'New role'),
        h('p', { class: 'text-sm text-muted' }, 'You can change its permissions after creating it.'))),
    h('button', { type: 'button', class: 'grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted hover:bg-paper hover:text-ink', 'aria-label': 'Close', onclick: close }, ic('x'))),
  h('div', { class: 'mt-6 space-y-1.5' }, h('label', { for: 'role-name', class: 'font-bold' }, 'Name'), name),
  h('div', { class: 'mt-5 space-y-1.5' }, h('p', { id: 'role-kind-label', class: 'font-bold' }, 'Who is it for?'), kindCards),
  h('div', { class: 'mt-5 space-y-1.5' }, h('label', { for: 'role-start', class: 'font-bold' }, 'Start with'), start),
  h('div', { class: 'mt-4' }, msg),
  h('div', { class: 'mt-2 flex justify-end gap-3' },
    h('button', { type: 'button', class: buttonClass, onclick: close }, 'Cancel'),
    h('button', { class: primaryClass }, ic('plus'), 'Create role')));
  dialog.append(form);
  dialog.addEventListener('cancel', () => setTimeout(() => dialog.remove(), 0));
  document.body.append(dialog);
  dialog.showModal();
  name.focus();
}

async function rolesPage(root) {
  const [roles, catalog] = await Promise.all([api('/admin/roles'), api('/admin/permissions')]);
  const me = session.get();
  const params = new URLSearchParams(location.hash.split('?')[1] || '');
  // Why a role cannot be changed by you, or null if it can.
  const lockedWhy = (r) => {
    if (!can('roles.manage')) return 'You can see what this role may do, but not change it.';
    if (r.kind === 'admin') return 'The platform owner always has every permission.';
    if (r.kind === 'manager') return 'Managers always have every permission in their company.';
    if (r.id === me.user.roleId) return 'This is your own role. Ask an admin to change it.';
    if (r.kind === 'supervisor' && me.user.role !== 'admin') return me.user.role === 'manager'
      ? 'Roles are shared by every company, so only the platform owner changes the Supervisor role. To change one supervisor, open them on People.'
      : 'Only the platform owner changes the Supervisor role.';
    return null;
  };
  const state = Object.fromEntries(roles.map((r) => [r.id, new Set(r.permissions)]));
  const dirty = new Set();
  let selected = roles.find((r) => r.id === params.get('role'))
    || roles.find((r) => !lockedWhy(r) && r.kind === 'caregiver') || roles.find((r) => !lockedWhy(r)) || roles[0];
  const peopleText = (n) => `${n} ${n === 1 ? 'person' : 'people'}`;
  const changeCount = (r) => {
    const was = new Set(r.permissions);
    return [...state[r.id]].filter((c) => !was.has(c)).length + [...was].filter((c) => !state[r.id].has(c)).length;
  };

  // --- the save bar: floats at the bottom while anything is unsaved
  const saveBar = h('div', { class: 'glass sticky bottom-4 z-20 mt-6 hidden flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3' });
  const refreshBar = () => {
    for (const r of roles) if (dirty.has(r.id) && !changeCount(r)) dirty.delete(r.id);
    saveBar.classList.toggle('hidden', !dirty.size);
    saveBar.classList.toggle('flex', Boolean(dirty.size));
    const total = [...dirty].reduce((n, id) => n + changeCount(roles.find((r) => r.id === id)), 0);
    saveBar.replaceChildren(
      h('p', { class: 'flex items-center gap-2 text-sm' }, iconBadge('pencil', 'due'),
        h('span', {}, h('span', { class: 'font-bold' }, `${total} unsaved ${total === 1 ? 'change' : 'changes'}`),
          h('span', { class: 'text-muted' }, ` to ${[...dirty].map((id) => roles.find((r) => r.id === id).name).join(', ')}`))),
      h('div', { class: 'flex gap-2' },
        h('button', { class: buttonClass, onclick: () => render() }, ic('undo'), 'Undo'),
        h('button', { class: primaryClass, onclick: async () => {
          const name = (code) => (catalog.find((c) => c.code === code) || { description: code }).description;
          const lines = [...dirty].map((id) => {
            const r = roles.find((x) => x.id === id);
            const was = new Set(r.permissions);
            const given = [...state[id]].filter((c) => !was.has(c)).map(name);
            const taken = [...was].filter((c) => !state[id].has(c)).map(name);
            return `${r.name} (${peopleText(r.people)}): ${[given.length ? `give ${given.join('; ')}` : '', taken.length ? `take away ${taken.join('; ')}` : ''].filter(Boolean).join(', ')}.`;
          });
          lines.push('Everyone with these roles will be notified, and so will their supervisors.');
          if (!(await confirmAction('Save these permission changes?', lines.join(' '), 'Yes, save and notify'))) return;
          try {
            for (const id of dirty) await api(`/admin/roles/${id}`, { method: 'PATCH', body: { permissions: [...state[id]] } });
            toast('Saved. The changes apply at once to everyone with these roles.');
            render();
          } catch (err) { toast(err.message); }
        } }, ic('check'), 'Save changes')));
    roleList.querySelectorAll('[data-role]').forEach((el) => {
      el.querySelector('.unsaved').classList.toggle('hidden', !dirty.has(el.dataset.role));
    });
  };

  // --- left: the roles
  const roleList = h('nav', { 'aria-label': 'Roles', class: '-mx-4 flex gap-2 overflow-x-auto px-4 pb-2 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0 lg:pb-0' },
    roles.map((r) => h('button', { type: 'button', 'data-role': r.id,
      class: 'role-pick group flex min-w-[13rem] items-center gap-3 rounded-xl border border-rule bg-white p-3 text-left transition-colors hover:border-sage aria-[current=true]:border-sage aria-[current=true]:bg-sage-soft lg:min-w-0',
      'aria-current': String(r.id === selected.id), onclick: () => select(r) },
    iconBadge(KIND_ICON[r.kind] || 'shield'),
    h('span', { class: 'min-w-0 flex-1' },
      h('span', { class: 'block truncate font-bold' }, r.name),
      h('span', { class: 'block truncate text-xs text-muted' }, r.name === KIND_NAME[r.kind] ? peopleText(r.people) : `${KIND_NAME[r.kind]}, ${peopleText(r.people)}`)),
    h('span', { class: 'unsaved hidden h-2 w-2 shrink-0 rounded-full bg-due', title: 'Unsaved changes' }),
    lockedWhy(r) ? h('span', { class: 'text-muted', title: lockedWhy(r) }, ic('lock', 'h-4 w-4')) : null,
    ic('chevron', 'hidden h-4 w-4 text-muted lg:block'))));

  // --- right: what the chosen role may do
  const detail = h('div', { class: 'min-w-0' });
  function drawDetail() {
    const r = selected;
    const why = lockedWhy(r);
    const shown = catalog.filter((c) => appliesTo(c, r.kind));
    const onCount = shown.filter((c) => state[r.id].has(c.code)).length;
    const groups = [...new Set(shown.map((c) => c.group))];
    const header = h('div', { class: 'rounded-2xl border border-rule bg-white p-5' },
      h('div', { class: 'flex flex-wrap items-start justify-between gap-4' },
        h('div', { class: 'flex min-w-0 items-center gap-4' },
          h('span', { class: 'grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-sage-soft text-sage-dark' }, ic(KIND_ICON[r.kind] || 'shield', 'h-6 w-6')),
          h('div', { class: 'min-w-0' },
            h('h2', { class: 'truncate text-2xl font-bold tracking-tight' }, r.name),
            h('p', { class: 'mt-0.5 flex flex-wrap items-center gap-2 text-sm text-muted' },
              r.name !== KIND_NAME[r.kind] ? h('span', { class: 'rounded-full border border-rule px-2 py-0.5 text-xs font-bold text-ink' }, `${KIND_NAME[r.kind]} role`) : null,
              h('span', {}, peopleText(r.people)),
              r.isSystem ? h('span', {}, 'Built in') : h('span', {}, 'Made by your team')))),
        !r.isSystem && can('roles.manage') ? h('button', { class: `${dangerActionClass} text-sm`, onclick: async () => {
          const ok = await confirmAction(`Delete the ${r.name} role?`, r.people ? 'People still have this role. Give them another role first.' : 'This cannot be undone.', 'Delete role');
          if (!ok) return;
          try { await api(`/admin/roles/${r.id}`, { method: 'DELETE' }); toast(`${r.name} deleted.`); go('#/roles'); } catch (err) { toast(err.message); }
        } }, ic('trash', 'h-4 w-4'), 'Delete role') : null),
      r.description ? h('p', { class: 'mt-4 max-w-prose text-muted' }, r.description) : (KIND_HELP[r.kind] ? h('p', { class: 'mt-4 max-w-prose text-muted' }, KIND_HELP[r.kind]) : null),
      h('div', { class: 'mt-4 flex items-center gap-3' },
        h('div', { class: 'h-2 flex-1 overflow-hidden rounded-full bg-rule' }, h('div', { class: 'h-full rounded-full bg-sage', style: `width:${shown.length ? (onCount / shown.length) * 100 : 0}%` })),
        h('p', { class: 'shrink-0 text-sm text-muted' }, h('span', { class: 'on-count font-bold text-ink' }, onCount), ` of ${shown.length} on`)),
      why ? h('p', { class: 'mt-4 flex items-center gap-2 rounded-xl bg-paper px-3 py-2.5 text-sm text-muted' }, ic('lock', 'h-4 w-4 shrink-0'), why) : null);

    const sections = groups.map((group) => {
      const items = shown.filter((c) => c.group === group);
      const on = items.filter((c) => state[r.id].has(c.code)).length;
      return h('section', { class: 'rounded-2xl border border-rule bg-white', 'aria-label': group },
        h('header', { class: 'flex items-center justify-between gap-3 border-b border-rule px-5 py-3.5' },
          h('h3', { class: 'flex items-center gap-2.5 font-bold' }, ic(GROUP_ICON[items[0].app] || 'shield', 'h-5 w-5 text-sage-dark'), group),
          h('span', { class: 'shrink-0 rounded-full bg-paper px-2.5 py-0.5 text-xs font-bold text-muted' }, `${on} of ${items.length}`)),
        h('ul', { class: 'divide-y divide-rule' }, items.map((c) => {
          const has = state[r.id].has(c.code);
          const control = why
            ? h('span', { class: `shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold ${has ? 'bg-sage-soft text-sage-dark' : 'bg-paper text-muted'}`,
              'aria-label': `${has ? 'On' : 'Off'}. ${why}` }, has ? 'On' : 'Off')
            : toggleSwitch(has, c.description, (next) => {
              if (next) state[r.id].add(c.code); else state[r.id].delete(c.code);
              dirty.add(r.id);
              refreshBar();
              unsavedEdits = dirty.size > 0;
              drawCounts();
            });
          return h('li', { class: 'flex items-center justify-between gap-4 px-5 py-3' },
            h('span', { class: 'min-w-0' }, c.description), control);
        })));
    });
    function drawCounts() {
      // Keep the counts true without redrawing the switches (and losing focus).
      const fresh = shown.filter((c) => state[r.id].has(c.code)).length;
      const bar = header.querySelector('.bg-sage.h-full');
      if (bar) bar.style.width = `${shown.length ? (fresh / shown.length) * 100 : 0}%`;
      const count = header.querySelector('.on-count');
      if (count) count.textContent = fresh;
      detail.querySelectorAll('section').forEach((sec, i) => {
        const items = shown.filter((c) => c.group === groups[i]);
        sec.querySelector('header span.rounded-full').textContent = `${items.filter((c) => state[r.id].has(c.code)).length} of ${items.length}`;
      });
    }
    detail.replaceChildren(h('div', { class: 'space-y-4' }, header, sections));
  }
  function select(r) {
    selected = r;
    roleList.querySelectorAll('[data-role]').forEach((el) => el.setAttribute('aria-current', String(el.dataset.role === r.id)));
    history.replaceState(null, '', `#/roles?role=${r.id}`);
    drawDetail();
  }

  const addButton = can('roles.manage') ? h('button', { class: primaryClass,
    onclick: () => newRoleDialog(roles, (created) => go(`#/roles?role=${created.id}`)) }, ic('plus'), 'New role') : null;

  root.replaceChildren(shell('#/roles', [
    pageTitle('Roles & permissions', addButton),
    h('p', { class: '-mt-4 mb-6 max-w-prose text-muted' }, can('roles.manage')
      ? 'Choose a role to see what it may do. A change applies to everyone with that role; to change only one person, open them on People.'
      : 'What each role may do.'),
    h('div', { class: 'grid gap-6 lg:grid-cols-[17rem_minmax(0,1fr)] lg:items-start' },
      h('div', { class: 'min-w-0 lg:sticky lg:top-24' }, h('p', { class: 'mb-2 hidden text-sm font-bold text-muted lg:block' }, 'Roles'), roleList),
      h('div', { class: 'min-w-0' }, detail, saveBar))]));
  drawDetail();
  refreshBar();
}

async function caregiverPage(root, caregiverId) {
  const data = await api(`/admin/caregivers/${encodeURIComponent(caregiverId)}`);
  const c = data.caregiver;
  const canLink = can('links.manage');
  const list = data.patients.length ? h('div', { class: 'overflow-x-auto' }, h('table', { class: 'w-full text-left' },
    h('thead', {}, h('tr', { class: 'text-sm text-muted' }, ['Patient', 'Email', 'Assigned since', 'Doses confirmed, 7 days', ...(canLink ? [''] : [])]
      .map((t) => h('th', { scope: 'col', class: 'pb-2 pr-4 font-normal' }, t)))),
    h('tbody', {}, data.patients.map((p) => h('tr', { class: 'border-t border-rule' },
      h('td', { class: 'py-3 pr-4' }, h('a', { href: `#/patients/${p.id}`, class: 'font-bold text-sage-dark underline-offset-2 hover:underline' }, p.name)),
      h('td', { class: 'py-3 pr-4 text-muted' }, p.email),
      h('td', { class: 'py-3 pr-4' }, p.linkedSince ? fmtDate(p.linkedSince.slice(0, 10)) : '—'),
      h('td', { class: 'py-3 pr-4 font-bold' }, pct(p.adherenceLast7Days)),
      canLink ? h('td', { class: 'py-3 text-right' }, h('button', { class: `${dangerActionClass} text-sm`, onclick: () => removeAssignment(p, c) },
        ic('unlink', 'h-4 w-4'), 'Remove')) : null)))))
    : h('p', { class: 'py-6 text-muted' }, 'Not assigned to any patients in this company yet.');

  root.replaceChildren(shell('#/caregivers', [
    h('p', { class: 'mb-4' }, h('a', { href: '#/caregivers', class: 'text-muted underline-offset-2 hover:underline' }, 'All caregivers')),
    h('h1', { class: 'text-3xl font-bold tracking-tight' }, c.name),
    h('dl', { class: 'mt-6 grid gap-x-10 gap-y-4 sm:grid-cols-2' },
      fact('Email', c.email),
      fact('Company', c.company ? c.company.name : 'None'),
      fact('Records written this week', String(data.entriesWrittenLast7Days)),
      fact('Account', accessSwitch(c))),
    h('div', { class: 'mt-10 flex flex-wrap items-center justify-between gap-3 border-b border-rule pb-3' },
      h('h2', { class: 'text-xl font-bold' }, `Patients (${data.patients.length})`),
      canLink && c.isActive ? h('button', { class: buttonClass, onclick: () => linkPatientTo(c, data.patients.map((x) => x.id)) },
        ic('plus'), 'Assign to patients') : null),
    h('div', { class: 'mt-4' }, list),
    data.otherCompanyPatients ? h('p', { class: 'mt-4 text-sm text-muted' },
      `Also looks after ${data.otherCompanyPatients} patient${data.otherCompanyPatients === 1 ? '' : 's'} in another company (not shown).`) : null,
  ]));
}

/** The platform owner: how CareCircle sends email, and a test. The password is never shown. */
async function emailPage(root) {
  const e = await api('/admin/email');
  const row = (label, value) => h('div', { class: 'flex flex-col gap-0.5 sm:flex-row sm:gap-4' },
    h('dt', { class: 'w-44 shrink-0 text-muted' }, label), h('dd', { class: 'min-w-0 break-words font-bold' }, value));
  const result = h('div', { 'aria-live': 'polite' });
  const testBtn = h('button', { class: primaryClass, onclick: async () => {
    testBtn.disabled = true;
    result.replaceChildren(h('p', { class: 'mt-4 text-muted' }, 'Sending…'));
    try {
      const r = await api('/admin/email/test', { method: 'POST' });
      result.replaceChildren(r.sent
        ? h('p', { class: 'mt-4 flex items-start gap-2 rounded-xl bg-taken/10 px-4 py-3 text-taken' }, ic('check', 'mt-0.5 h-4 w-4 shrink-0'),
          e.configured ? `Sent to ${r.to}. Check that inbox, and its spam folder.` : `Written to the API's log instead of sent, because email is not set up.`)
        : h('p', { class: 'mt-4 flex items-start gap-2 rounded-xl bg-missed/10 px-4 py-3 text-missed' }, ic('alert', 'mt-0.5 h-4 w-4 shrink-0'), `Not sent. ${r.problem}`));
    } catch (err) { result.replaceChildren(h('p', { class: 'mt-4 text-missed' }, err.message)); }
    testBtn.disabled = false;
  } }, ic('mail'), 'Send a test email to me');
  root.replaceChildren(shell('#/email', [
    pageTitle('Email'),
    h('p', { class: '-mt-4 mb-6 max-w-prose text-muted' }, 'How CareCircle sends missed-dose alerts, notifications and password links. These come from the SMTP settings in the server\'s .env file; change them there and restart the API.'),
    h('section', { class: 'rounded-2xl border border-rule bg-white p-6' },
      h('div', { class: 'flex items-center gap-3' }, iconBadge(e.configured ? 'check' : 'alert', e.configured ? 'sage' : 'due'),
        h('h2', { class: 'text-lg font-bold' }, e.configured ? 'Email is set up' : 'Email is not set up: messages are only written to the API\'s log')),
      h('dl', { class: 'mt-5 space-y-3' },
        row('Sends from', e.sender),
        row('Mail server', e.configured ? `${e.host}, port ${e.port}${e.starttls ? ', encrypted (STARTTLS)' : ''}` : 'None (SMTP_HOST is empty)'),
        row('Signs in as', e.username || 'Nobody'),
        row('Password', e.passwordSet ? 'Set (never shown here)' : 'Not set'),
        row('Admin panel address', e.adminPanelUrl),
        row('Password links go to', e.passwordLinks.replace('?token=…', ''))),
      h('div', { class: 'mt-6' }, testBtn), result),
    h('p', { class: 'mt-4 max-w-prose text-sm text-muted' }, 'With Gmail, SMTP_PASSWORD is an App Password (Google account, Security, App passwords), not the normal password, and SMTP_FROM uses the same address.')]));
}

async function companiesPage(root) {
  const companies = await api('/admin/organizations');
  const name = h('input', { id: 'company-name', required: true, maxlength: 100, class: `${inputClass} w-full sm:w-72` });
  const message = h('p', { role: 'alert', class: 'min-h-[1.25rem] text-sm text-missed' });
  const form = h('form', { class: 'mt-2 flex flex-wrap items-end gap-3', novalidate: true,
    onsubmit: async (e) => {
      e.preventDefault();
      message.textContent = '';
      if (!name.value.trim()) { message.textContent = 'Enter the company name.'; return; }
      try {
        const created = await api('/admin/organizations', { method: 'POST', body: { name: name.value.trim() } });
        toast(`${created.name} created. Now add its manager on People: Add person, role Manager, company ${created.name}.`);
        render();
      } catch (err) { message.textContent = (err.fields && err.fields.name) || err.message; }
    } },
  h('div', { class: 'flex flex-col gap-1' }, h('label', { for: 'company-name', class: 'text-sm text-muted' }, 'New company'), name),
  h('button', { class: buttonClass }, ic('plus'), 'Create company'));

  const table = companies.length ? h('div', { class: 'overflow-x-auto' }, h('table', { class: 'w-full text-left' },
    h('thead', {}, h('tr', { class: 'text-sm text-muted' }, ['Company', 'Managers', 'Supervisors', 'Caregivers', 'Patients', 'Missed-dose alerts', 'Created']
      .map((t) => h('th', { scope: 'col', class: 'pb-2 pr-4 font-normal' }, t)))),
    h('tbody', {}, companies.map((c) => h('tr', { class: 'border-t border-rule' },
      h('td', { class: 'py-3 pr-4 font-bold' }, h('span', { class: 'flex items-center gap-3' },
        c.logoUri ? h('img', { src: photoSrc(c.logoUri), alt: '', class: 'h-8 w-8 rounded object-contain' })
          : h('span', { 'aria-hidden': 'true', class: 'h-8 w-8 rounded bg-sage-soft' }), c.name,
        c.kind === 'family' ? h('span', { class: 'rounded-full bg-paper px-2 py-0.5 text-xs font-bold text-muted', title: 'Made by a family member at sign-up, who runs it as its manager.' }, 'Family') : null)),
      h('td', { class: 'py-3 pr-4' }, c.managers ? c.managers : h('span', { class: 'font-bold text-due' }, 'None yet')),
      h('td', { class: 'py-3 pr-4' }, c.supervisors),
      h('td', { class: 'py-3 pr-4' }, c.caregivers),
      h('td', { class: 'py-3 pr-4' }, c.patients),
      h('td', { class: 'py-3 pr-4' }, `${alertTimes(c)} `,
        can('company.settings') ? h('a', { href: `#/company${query({ id: c.id })}`, class: linkActionClass }, ic('settings'), 'Change') : null),
      h('td', { class: 'py-3 pr-4 text-muted' }, fmtDate(c.createdAt.slice(0, 10))))))))
    : h('p', { class: 'py-6 text-muted' }, 'No companies yet. Create the first one above.');

  root.replaceChildren(shell('#/companies', [
    pageTitle('Companies'),
    h('p', { class: 'max-w-prose text-muted' }, "Each company is run by its own manager, and its managers and supervisors see only that company. To set up a company: create it here, then on People choose Add person, pick the Manager role and this company. They get an email to choose their password."),
    form, message, h('div', { class: 'mt-6' }, table)]));
}

function myRole() {
  const s = session.get();
  return s && s.user ? s.user.role : null;
}

function alertTimes(c) {
  return `${c.missedDoseAfterMinutes} min, supervisors +${c.missedDoseEscalateAfterMinutes}`;
}

async function companySettingsPage(root) {
  const companies = await api('/admin/organizations');
  const wanted = hashParams().id;
  const c = companies.find((x) => x.id === wanted) || (companies.length === 1 ? companies[0] : null);
  const back = myRole() === 'admin'
    ? h('p', { class: 'mb-4' }, h('a', { href: '#/companies', class: 'inline-flex items-center gap-1.5 text-muted hover:text-ink' }, ic('arrowLeft'), 'All companies')) : null;
  if (!c) {
    root.replaceChildren(shell('#/company', [back, pageTitle('Company settings'), h('p', { class: 'text-muted' }, 'Choose a company on the Companies page.')]));
    return;
  }
  const field = (id, label, value, min, help) => {
    const input = h('input', { id, type: 'number', inputmode: 'numeric', min, max: 240, step: 1, required: true, value,
      'aria-describedby': `${id}-help`, class: `${inputClass} w-28` });
    return [input, h('div', { class: 'flex flex-col gap-1' },
      h('label', { for: id, class: 'font-bold' }, label),
      h('div', { class: 'flex items-center gap-2' }, input, h('span', { class: 'text-muted' }, 'minutes')),
      h('p', { id: `${id}-help`, class: 'text-sm text-muted' }, help))];
  };
  const [after, afterField] = field('missed-after', 'A dose counts as missed after', c.missedDoseAfterMinutes, 1,
    'Counted from the dose time. The linked caregivers are alerted then. 1 to 240.');
  const [escalate, escalateField] = field('missed-escalate', 'Then alert supervisors after another', c.missedDoseEscalateAfterMinutes, 0,
    'If the dose is still not confirmed. 0 alerts supervisors at the same time as caregivers. Patients with no caregiver: supervisors are alerted at once.');
  const summary = h('p', { class: 'rounded-md bg-sage-soft px-4 py-3' });
  const explain = () => {
    const a = Number(after.value), b = Number(escalate.value);
    summary.textContent = Number.isInteger(a) && Number.isInteger(b) && a >= 1 && b >= 0
      ? `Example: a dose at 8:00 not confirmed by ${clock(8 * 60 + a)} alerts the caregivers, and by ${clock(8 * 60 + a + b)} the supervisors.`
      : 'Enter whole minutes.';
  };
  after.addEventListener('input', explain);
  escalate.addEventListener('input', explain);
  explain();
  const msg = h('p', { role: 'alert', class: 'min-h-[1.25rem] text-sm text-missed' });
  const form = h('form', { class: 'mt-4 max-w-xl space-y-5', novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    msg.textContent = '';
    const body = { missedDoseAfterMinutes: Number(after.value), missedDoseEscalateAfterMinutes: Number(escalate.value) };
    if (!Number.isInteger(body.missedDoseAfterMinutes) || body.missedDoseAfterMinutes < 1 || body.missedDoseAfterMinutes > 240) {
      msg.textContent = 'Missed after: enter 1 to 240 minutes.'; after.focus(); return;
    }
    if (!Number.isInteger(body.missedDoseEscalateAfterMinutes) || body.missedDoseEscalateAfterMinutes < 0 || body.missedDoseEscalateAfterMinutes > 240) {
      msg.textContent = 'Supervisors: enter 0 to 240 minutes.'; escalate.focus(); return;
    }
    try {
      const saved = await api(`/admin/organizations/${c.id}`, { method: 'PATCH', body });
      toast(`Saved. Doses count as missed after ${saved.missedDoseAfterMinutes} minutes; supervisors are told ${saved.missedDoseEscalateAfterMinutes} minutes later.`);
      render();
    } catch (err) { msg.textContent = Object.values(err.fields || {})[0] || err.message; }
  } },
  afterField, escalateField, summary, msg,
  can('company.settings') ? h('button', { class: primaryClass }, ic('check'), 'Save') : h('p', { class: 'text-muted' }, 'You can see these settings but not change them.'));
  if (!can('company.settings')) form.querySelectorAll('input').forEach((i) => { i.disabled = true; });

  root.replaceChildren(shell('#/company', [back, pageTitle(myRole() === 'admin' ? c.name : 'Company settings'),
    h('div', { class: 'space-y-6' },
      h('div', { class: 'rounded-lg border border-rule bg-white p-6' }, logoSection(c)),
      shiftsSection(c),
      h('section', { class: 'rounded-lg border border-rule bg-white p-6', 'aria-labelledby': 'alerts-title' },
        h('h2', { id: 'alerts-title', class: 'flex items-center gap-2.5 text-xl font-bold' }, ic('alarm', 'h-5 w-5 text-sage-dark'), 'Missed-dose alerts'),
        h('p', { class: 'mt-1 max-w-prose text-muted' },
          `When ${c.name} is told about a missed medicine dose. Applies to all of its patients, from the next check (within a minute).`),
        form))]));
}

function logoSection(c) {
  const editable = can('company.settings');
  const msg = h('p', { role: 'alert', class: 'min-h-[1.25rem] text-sm text-missed' });
  const input = h('input', { type: 'file', id: 'logo-file', accept: 'image/png,image/jpeg', class: 'sr-only' });
  input.addEventListener('change', async () => {
    const file = input.files[0];
    msg.textContent = '';
    if (!file) return;
    if (!['image/png', 'image/jpeg'].includes(file.type)) { msg.textContent = 'Choose a PNG or JPEG image.'; return; }
    if (file.size > 2 * 1024 * 1024) { msg.textContent = 'The logo must be 2 MB or smaller.'; return; }
    const formData = new FormData();
    formData.append('file', file);
    const res = await fetch(`${API}/admin/organizations/${c.id}/logo`, { method: 'POST', body: formData,
      headers: { Authorization: `Bearer ${session.get().accessToken}` } });
    if (res.ok) { toast('Logo saved. Everyone in the company sees it in the panel and the app.'); render(); return; }
    const body = await res.json().catch(() => null);
    msg.textContent = (body && body.error && body.error.message) || 'The logo could not be saved.';
  });
  const preview = c.logoUri
    ? h('img', { src: photoSrc(c.logoUri), alt: `${c.name} logo`, class: 'h-24 w-24 rounded-md border border-rule bg-white object-contain p-2' })
    : h('div', { class: 'grid h-24 w-24 place-items-center rounded-md border border-dashed border-rule text-muted', title: 'No logo yet' },
      h('span', { class: 'flex flex-col items-center gap-1 text-xs' }, ic('image', 'h-6 w-6'), 'No logo'));
  return h('section', { 'aria-labelledby': 'logo-title' },
    h('h2', { id: 'logo-title', class: 'flex items-center gap-2.5 text-xl font-bold' }, ic('image', 'h-5 w-5 text-sage-dark'), 'Logo'),
    h('p', { class: 'mt-1 max-w-prose text-muted' }, 'Shown to your supervisors in this panel and to your patients and caregivers in the app. PNG or JPEG, up to 2 MB; a square image works best.'),
    h('div', { class: 'mt-4 flex flex-wrap items-center gap-5' }, preview,
      editable ? h('div', { class: 'flex flex-wrap items-center gap-3' },
        h('label', { for: 'logo-file', class: `${buttonClass} cursor-pointer` }, ic('upload'), c.logoUri ? 'Change logo' : 'Upload logo'), input,
        c.logoUri ? h('button', { class: dangerActionClass, onclick: async () => {
          try {
            await api(`/admin/organizations/${c.id}/logo`, { method: 'DELETE' });
            toast('Logo removed.');
            render();
          } catch (err) { msg.textContent = err.message; }
        } }, ic('trash'), 'Remove') : null) : null),
    msg);
}

function clock(minutes) {
  const m = ((minutes % 1440) + 1440) % 1440;
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
}

// --- Assigning caregivers to patients ------------------------------------------------------

/**
 * Pick one or more people from a list, in a dialog: a search box and a ticked list.
 * onPick(ids) saves; an error shows in the dialog.
 */
function pickPeopleDialog({ title, intro, label, people, emptyText, okLabel, onPick }) {
  const dialog = h('dialog', { class: 'w-[min(32rem,calc(100%-2rem))] rounded-2xl bg-white p-0 text-ink shadow-2xl', 'aria-labelledby': 'pick-title' });
  const close = () => { dialog.close(); dialog.remove(); };
  const msg = h('p', { role: 'alert', class: 'min-h-[1.25rem] text-sm text-missed' });
  const chosen = new Set();
  const save = h('button', { class: primaryClass, disabled: true }, ic('link'), okLabel(0));
  const count = h('span', { class: 'text-sm text-muted', 'aria-live': 'polite' });
  const refresh = () => {
    save.disabled = chosen.size === 0;
    save.replaceChildren(ic('link'), okLabel(chosen.size));
    count.textContent = chosen.size ? `${chosen.size} chosen` : '';
  };
  const rows = people.map((u) => {
    const box = h('input', { type: 'checkbox', value: u.id, class: 'h-5 w-5 shrink-0 accent-sage',
      onchange: () => { if (box.checked) chosen.add(u.id); else chosen.delete(u.id); refresh(); } });
    const row = h('label', { class: 'flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 hover:bg-paper', 'data-name': `${u.name} ${u.email}`.toLowerCase() },
      box, avatar(u), h('span', { class: 'min-w-0' }, h('span', { class: 'block truncate font-bold' }, u.name),
        h('span', { class: 'block truncate text-sm text-muted' }, u.email)));
    return { row, box, u };
  });
  const search = h('input', { type: 'search', placeholder: 'Search by name or email', 'aria-label': 'Search', class: `${inputClass} w-full`,
    oninput: () => {
      const q = search.value.trim().toLowerCase();
      rows.forEach(({ row }) => row.classList.toggle('hidden', Boolean(q) && !row.dataset.name.includes(q)));
    } });
  const allBox = h('input', { type: 'checkbox', class: 'h-5 w-5 accent-sage', onchange: () => {
    rows.forEach(({ row, box, u }) => {
      if (row.classList.contains('hidden')) return;
      box.checked = allBox.checked;
      if (allBox.checked) chosen.add(u.id); else chosen.delete(u.id);
    });
    refresh();
  } });
  const form = h('form', { class: 'p-6', novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    msg.textContent = '';
    if (!chosen.size) { msg.textContent = 'Tick at least one.'; return; }
    save.disabled = true;
    try { await onPick([...chosen]); close(); } catch (err) { msg.textContent = err.message; save.disabled = false; }
  } },
  h('div', { class: 'flex items-start justify-between gap-4' },
    h('div', { class: 'flex items-center gap-3' }, iconBadge('link'),
      h('h2', { id: 'pick-title', class: 'text-xl font-bold' }, title)),
    h('button', { type: 'button', class: 'grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted hover:bg-paper hover:text-ink', 'aria-label': 'Close', onclick: close }, ic('x'))),
  h('p', { class: 'mt-3 text-muted' }, intro),
  people.length
    ? h('fieldset', { class: 'mt-5' },
      h('legend', { class: 'mb-2 font-bold' }, label),
      people.length > 6 ? h('div', { class: 'mb-2' }, search) : null,
      h('label', { class: 'flex cursor-pointer items-center gap-3 border-b border-rule px-3 pb-2 text-sm text-muted' }, allBox, 'Tick all'),
      h('div', { class: 'mt-1 max-h-72 overflow-y-auto' }, rows.map((r) => r.row)))
    : h('p', { class: 'mt-5 rounded-xl bg-paper px-4 py-3 text-muted' }, emptyText),
  h('div', { class: 'mt-3' }, msg),
  h('div', { class: 'mt-2 flex items-center justify-end gap-3' }, count,
    h('button', { type: 'button', class: buttonClass, onclick: close }, 'Cancel'), save));
  dialog.append(form);
  dialog.addEventListener('cancel', () => setTimeout(() => dialog.remove(), 0));
  document.body.append(dialog);
  dialog.showModal();
  (people.length > 6 ? search : (rows[0] ? rows[0].box : save)).focus();
}

const joinNames = (list) => list.length === 1 ? list[0] : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
const sameCompany = (a, b) => (a.company ? a.company.id : null) === (b.company ? b.company.id : null);

async function linkCaregiverTo(patient, alreadyIds) {
  const all = (await api('/admin/users?role=caregiver&active=true&pageSize=200')).items;
  const people = all.filter((u) => !alreadyIds.includes(u.id) && sameCompany(u, patient));
  pickPeopleDialog({
    title: `Assign caregivers to ${patient.name}`,
    intro: `Tick one or more. They can then see ${patient.name}'s reminders, records and care plan in the app, and get alerts about them. Everyone is notified.`,
    label: 'Caregivers', people, okLabel: (n) => n > 1 ? `Assign ${n} caregivers` : 'Assign caregiver',
    emptyText: 'Every caregiver of this company is already assigned to them, or there are none yet. Add caregivers on People.',
    onPick: async (ids) => {
      await api(`/admin/patients/${patient.id}/caregivers`, { method: 'POST', body: { caregiverIds: ids } });
      const who = joinNames(ids.map((id) => people.find((u) => u.id === id).name));
      toast(`${who} ${ids.length > 1 ? 'are' : 'is'} now assigned to ${patient.name}. Everyone has been notified.`);
      render();
    },
  });
}

async function linkPatientTo(caregiver, alreadyIds) {
  const all = (await api('/admin/users?role=patient&active=true&pageSize=200')).items;
  const people = all.filter((u) => !alreadyIds.includes(u.id) && sameCompany(u, caregiver));
  pickPeopleDialog({
    title: `Assign ${caregiver.name} to patients`,
    intro: `Tick one or more. ${caregiver.name} can then see their reminders, records and care plans in the app, and gets alerts about them. Everyone is notified.`,
    label: 'Patients', people, okLabel: (n) => n > 1 ? `Assign ${n} patients` : 'Assign patient',
    emptyText: 'They are already assigned to every patient of this company, or there are none yet.',
    onPick: async (ids) => {
      const r = await api(`/admin/caregivers/${caregiver.id}/patients`, { method: 'POST', body: { patientIds: ids } });
      toast(`${caregiver.name} is now assigned to ${joinNames(r.assigned.map((p) => p.name))}. Everyone has been notified.`);
      render();
    },
  });
}

async function removeAssignment(patient, caregiver) {
  const ok = await confirmAction(`Remove ${caregiver.name} from ${patient.name}'s care?`,
    `${caregiver.name} will no longer see ${patient.name}'s reminders, records or care plan in the app, and will stop getting alerts about them. Records already written stay. Both will be notified.`,
    'Remove');
  if (!ok) return;
  try {
    await api(`/admin/patients/${patient.id}/caregivers/${caregiver.id}`, { method: 'DELETE' });
    toast(`${caregiver.name} is no longer assigned to ${patient.name}.`);
    render();
  } catch (err) { toast(err.message); }
}

/** On a patient's page: the caregivers assigned to them, with Assign and Remove for supervisors. */
function caregiversCard(patient, caregivers) {
  const canLink = can('links.manage') && patient.isActive;
  return h('section', { class: 'mt-6 rounded-xl border border-rule bg-white p-6', 'aria-labelledby': 'cg-title' },
    h('div', { class: 'flex flex-wrap items-center justify-between gap-3' },
      h('h2', { id: 'cg-title', class: 'flex items-center gap-2.5 text-lg font-bold' }, ic('caregiver', 'h-5 w-5 text-sage-dark'),
        `Caregivers (${caregivers.length})`),
      canLink ? h('button', { class: buttonClass, onclick: () => linkCaregiverTo(patient, caregivers.map((c) => c.id)) },
        ic('plus'), 'Assign caregivers') : null),
    caregivers.length
      ? h('ul', { class: 'mt-3 divide-y divide-rule' }, caregivers.map((c) => h('li', { class: 'flex items-center gap-3 py-3' },
        avatar(c),
        h('div', { class: 'min-w-0 flex-1' },
          can('people.view') ? h('a', { href: `#/caregivers/${c.id}`, class: 'font-bold text-sage-dark underline-offset-2 hover:underline' }, c.name)
            : h('span', { class: 'font-bold' }, c.name),
          h('p', { class: 'truncate text-sm text-muted' }, c.email)),
        can('links.manage') ? h('button', { class: `${dangerActionClass} text-sm`, onclick: () => removeAssignment(patient, c) },
          ic('unlink', 'h-4 w-4'), 'Remove') : null)))
      : h('p', { class: 'mt-3 text-muted' }, canLink
        ? 'No caregiver is assigned yet. Assign one so someone gets their reminders and alerts.'
        : 'No caregiver is assigned yet.'));
}

async function patientPage(root, patientId, tab) {
  const detail = await api(`/admin/patients/${encodeURIComponent(patientId)}`);
  const p = detail.patient;
  const tabs = [['records', 'Records', 'records'], ['shifts', 'Shift notes', 'notebook'], ['medicines', 'Medicines', 'pill'], ['reminders', 'Reminders', 'alarm'],
    ['documents', 'Documents', 'folder'], ...(can('tasks.view') ? [['plan', 'Care plan', 'plan']] : [])];
  const body = h('section', { class: 'mt-6' }, loading());

  const tabNav = h('nav', { 'aria-label': 'Patient data', class: 'mt-10 flex gap-6 overflow-x-auto border-b border-rule' },
    tabs.map(([key, label, iconName]) => h('a', {
      href: `#/patients/${p.id}/${key}`, 'aria-current': tab === key ? 'page' : null,
      class: `-mb-px inline-flex shrink-0 items-center gap-2 border-b-2 pb-3 ${tab === key ? 'border-sage font-bold text-sage-dark' : 'border-transparent text-muted hover:text-ink'}`,
    }, ic(iconName), label)));

  const facts = h('dl', { class: 'grid gap-x-10 gap-y-5 sm:grid-cols-2' },
    fact('Email', p.email, 'mail'),
    fact('Time zone', p.timezone, 'clock'),
    fact('Medicines', detail.medicines.filter((m) => !m.stoppedAt).length
      ? h('ul', { class: 'space-y-0.5' }, detail.medicines.filter((m) => !m.stoppedAt).map((m) => h('li', {},
        h('span', { class: 'font-bold' }, m.name), m.dosage ? ` ${m.dosage}` : '', h('span', { class: 'text-muted' }, ` at ${m.times.join(', ')}${m.endDate ? `, until ${fmtDate(m.endDate)}` : ''}`))))
      : 'None taken now', 'pill'),
    fact('Records', String(detail.entriesTotal), 'records'),
    fact('Account', p.isActive ? 'Active' : 'Turned off', 'activity'));

  root.replaceChildren(shell('#/patients', [
    h('p', { class: 'mb-4' }, h('a', { href: '#/patients', class: 'inline-flex items-center gap-1.5 text-muted hover:text-ink' }, ic('arrowLeft'), 'All patients')),
    h('div', { class: 'grid gap-8 rounded-xl border border-rule bg-white p-6 md:grid-cols-[1fr_auto] md:items-start' },
      h('div', {}, h('div', { class: 'flex items-center gap-4' }, avatar(p, 'h-14 w-14 text-lg'),
        h('h1', { class: 'text-3xl font-bold tracking-tight' }, p.name)), h('div', { class: 'mt-6' }, facts),
      can('records.export') ? h('div', { class: 'mt-6' }, h('button', { class: buttonClass, onclick: () => exportDialog(p) },
        ic('download'), 'Export records')) : null),
      ring(detail.adherenceLast7Days, 150)),
    caregiversCard(p, detail.caregivers),
    tabNav, body]));

  try {
    if (tab === 'plan') await carePlanTab(body, p);
    else if (tab === 'shifts') await shiftNotesTab(body, p);
    else if (tab === 'medicines') await medicinesTab(body, p);
    else if (tab === 'reminders') await remindersTab(body, p);
    else if (tab === 'documents') await documentsTab(body, p);
    else await recordsTab(body, p);
  } catch (err) {
    if (err.status !== 401) body.replaceChildren(errorBox(err));
  }
}

function fact(label, value, iconName = null) {
  return h('div', { class: iconName ? 'flex items-start gap-3' : '' },
    iconName ? h('span', { class: 'mt-0.5 text-sage-dark' }, ic(iconName, 'h-[1.1rem] w-[1.1rem]')) : null,
    h('div', { class: 'min-w-0' }, h('dt', { class: 'text-sm text-muted' }, label), h('dd', { class: 'mt-0.5 break-words' }, value)));
}

function dateFilters(prefix, values, onApply, extra) {
  const from = h('input', { type: 'date', value: values.from || '', id: `${prefix}-from`, class: inputClass });
  const to = h('input', { type: 'date', value: values.to || '', id: `${prefix}-to`, class: inputClass });
  const form = h('form', { class: 'flex flex-wrap items-end gap-3', onsubmit: (e) => { e.preventDefault(); onApply({ from: from.value, to: to.value, ...(extra ? extra.read() : {}) }); } },
    extra ? extra.el : null,
    h('div', { class: 'flex flex-col gap-1' }, h('label', { for: `${prefix}-from`, class: 'text-sm text-muted' }, 'From'), from),
    h('div', { class: 'flex flex-col gap-1' }, h('label', { for: `${prefix}-to`, class: 'text-sm text-muted' }, 'To'), to),
    h('button', { class: buttonClass }, ic('filter'), 'Apply'));
  return form;
}

function hashParams() {
  return Object.fromEntries(new URLSearchParams(location.hash.split('?')[1] || ''));
}


// --- Signed records: exports, shift notes and signatures --------------------------------

const EXPORT_REPORTS = [
  ['medication', 'Medicines', 'pill', 'For a month: the medication record, with the initials of who gave each dose. For a year: doses and adherence by month.'],
  ['tasks', 'Care tasks', 'plan', 'Done on time, late and not done, by task and by caregiver.'],
  ['shift-notes', 'Shift notes', 'notebook', 'Every shift: the date and shift, what the caregiver wrote, and their signature. Shifts with no note are shown.'],
];
const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const monthName = (ym) => new Date(`${ym}-01T12:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

/** A group of radio buttons drawn as cards. options: [value, label, help?]. */
function choiceGroup(name, legend, options, value, onChange) {
  return h('fieldset', { class: 'space-y-2' }, h('legend', { class: 'mb-2 font-bold' }, legend),
    h('div', { class: 'grid gap-2' }, options.map(([v, label, help, iconName]) => h('label', {
      class: 'flex cursor-pointer items-start gap-3 rounded-lg border border-rule px-3 py-2.5 hover:border-sage has-[:checked]:border-sage has-[:checked]:bg-sage-soft' },
    h('input', { type: 'radio', name, value: v, checked: v === value ? true : null, class: 'mt-1 h-4 w-4 accent-sage',
      onchange: () => onChange && onChange(v) }),
    iconName ? h('span', { class: 'mt-0.5 text-sage-dark' }, ic(iconName)) : null,
    h('span', {}, h('span', { class: 'block font-bold' }, label), help ? h('span', { class: 'block text-sm text-muted' }, help) : null)))));
}

/** Download a month or a year of a client's medicines, care tasks or shift notes, as a PDF or CSV. */
function exportDialog(p, report = 'medication', month = thisMonth()) {
  const dialog = h('dialog', { class: 'w-[min(36rem,calc(100%-2rem))] rounded-2xl bg-white p-0 text-ink shadow-2xl', 'aria-labelledby': 'export-title' });
  const close = () => { dialog.close(); dialog.remove(); };
  const year = new Date().getFullYear();
  const monthInput = h('input', { type: 'month', id: 'export-month', value: month, max: thisMonth(), class: `${inputClass} w-full`, required: true });
  const yearInput = h('select', { id: 'export-year', class: `${inputClass} w-full` },
    Array.from({ length: 6 }, (_, i) => year - i).map((y) => h('option', { value: y }, String(y))));
  const monthBox = h('div', { class: 'flex flex-col gap-1' }, h('label', { for: 'export-month', class: 'text-sm text-muted' }, 'Month'), monthInput);
  const yearBox = h('div', { class: 'hidden flex-col gap-1' }, h('label', { for: 'export-year', class: 'text-sm text-muted' }, 'Year'), yearInput);
  const showPeriod = (kind) => { monthBox.classList.toggle('hidden', kind !== 'month'); monthBox.classList.toggle('flex', kind === 'month');
    yearBox.classList.toggle('hidden', kind !== 'year'); yearBox.classList.toggle('flex', kind === 'year'); };
  const msg = h('p', { role: 'alert', class: 'min-h-[1.25rem] text-sm text-missed' });
  const save = h('button', { class: primaryClass }, ic('download'), 'Download');
  const form = h('form', { class: 'space-y-5 p-6', novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    const data = new FormData(form);
    const period = data.get('period') === 'year' ? yearInput.value : monthInput.value;
    if (!/^\d{4}(-\d{2})?$/.test(period)) { msg.textContent = 'Pick a month.'; monthInput.focus(); return; }
    save.disabled = true;
    save.replaceChildren(ic('download'), 'Preparing…');
    try {
      const file = await fetchFile(`/admin/patients/${p.id}/exports/${data.get('report')}${query({ period, format: data.get('format') })}`,
        `${data.get('report')}-${period}.${data.get('format')}`);
      close();
      fileReadyDialog(file);
    } catch (err) {
      if (err.status === 401) return;
      msg.textContent = err.message;
      save.disabled = false;
      save.replaceChildren(ic('download'), 'Download');
    }
  } },
  h('div', { class: 'flex items-start justify-between gap-4' },
    h('div', { class: 'flex items-center gap-3' }, iconBadge('download'), h('h2', { id: 'export-title', class: 'text-xl font-bold' }, `Export ${p.name}'s records`)),
    h('button', { type: 'button', class: 'grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted hover:bg-paper hover:text-ink', 'aria-label': 'Close', onclick: close }, ic('x'))),
  choiceGroup('report', 'What', EXPORT_REPORTS.map(([v, label, iconName, help]) => [v, label, help, iconName]), report),
  h('div', { class: 'grid gap-4 sm:grid-cols-2' },
    choiceGroup('period', 'For', [['month', 'One month'], ['year', 'A whole year']], 'month', showPeriod),
    h('div', { class: 'flex flex-col justify-end gap-3' }, monthBox, yearBox)),
  choiceGroup('format', 'As', [['pdf', 'PDF', 'To print, sign or send'], ['csv', 'CSV', 'To open in Excel']], 'pdf'),
  h('p', { class: 'text-sm text-muted' }, 'Every export is recorded in the access log.'),
  msg,
  h('div', { class: 'flex justify-end gap-3' }, h('button', { type: 'button', class: buttonClass, onclick: close }, 'Cancel'), save));
  dialog.append(form);
  dialog.addEventListener('cancel', () => setTimeout(() => dialog.remove(), 0));
  document.body.append(dialog);
  dialog.showModal();
}

const MOOD_LABEL = { settled: 'Settled', restless: 'Restless', upset: 'Upset', asleep: 'Asleep' };

function signatureCell(name, initials, signature) {
  return h('div', {},
    h('div', { class: 'signature text-xl leading-tight' }, signature),
    h('div', { class: 'mt-1 flex items-center gap-1.5 text-sm text-muted' },
      h('span', { class: 'rounded border border-sage px-1 text-xs font-bold text-sage-dark' }, initials), name));
}

/** A month of shift notes: one row per shift, newest first, with the shifts that have no note. */
async function shiftNotesTab(host, p) {
  const month = /^\d{4}-\d{2}$/.test(hashParams().month || '') ? hashParams().month : thisMonth();
  const page = await api(`/admin/patients/${p.id}/shift-notes?month=${month}`);
  const rows = [...page.notes.map((n) => ({ day: n.day, shift: n.shift, note: n })),
    ...page.missing.map((m) => ({ day: m.day, shift: m.shift, note: null }))]
    .sort((a, b) => (b.day + b.shift.start).localeCompare(a.day + a.shift.start) || (a.note && b.note ? b.note.writtenAt.localeCompare(a.note.writtenAt) : 0));
  const picker = h('input', { type: 'month', id: 'sn-month', value: month, max: thisMonth(), class: inputClass });
  const filters = h('form', { class: 'flex flex-wrap items-end gap-3', onsubmit: (e) => { e.preventDefault(); if (picker.value) go(`#/patients/${p.id}/shifts?month=${picker.value}`); } },
    h('div', { class: 'flex flex-col gap-1' }, h('label', { for: 'sn-month', class: 'text-sm text-muted' }, 'Month'), picker),
    h('button', { class: buttonClass }, ic('filter'), 'Show'));
  const exportButton = can('records.export') ? h('button', { class: buttonClass, onclick: () => exportDialog(p, 'shift-notes', month) }, ic('download'), 'Export') : null;
  const late = page.notes.filter((n) => n.late).length;
  const fixed = page.notes.filter((n) => n.correctedAt).length;
  const summary = h('p', { class: 'mt-4 text-muted' }, `${monthName(month)}: ${page.notes.length} notes`,
    page.missing.length ? h('span', { class: 'font-bold text-missed' }, `, ${page.missing.length} ${page.missing.length === 1 ? 'shift' : 'shifts'} with no note`) : '',
    late ? `, ${late} written late` : '', fixed ? `, ${fixed} corrected` : '', '.');
  const table = rows.length ? h('div', { class: 'mt-4 overflow-x-auto rounded-lg border border-rule' }, h('table', { class: 'w-full text-left' },
    h('thead', { class: 'bg-sage-soft text-sm' }, h('tr', {}, ['Date and shift', 'How the client was during the shift', 'Signature', h('span', { class: 'sr-only' }, 'Actions')]
      .map((c) => h('th', { scope: 'col', class: 'px-4 py-2.5 font-bold' }, c)))),
    h('tbody', {}, rows.map(({ day, shift, note }) => h('tr', { class: `border-t border-rule align-top ${note ? '' : 'bg-missed/5'}` },
      h('td', { class: 'whitespace-nowrap px-4 py-3' }, h('div', { class: 'font-bold' }, fmtDate(day)), h('div', { class: 'text-sm text-muted' }, shift.label)),
      note ? h('td', { class: 'max-w-prose px-4 py-3' },
        note.mood ? h('span', { class: 'mb-1 inline-block rounded-full bg-paper px-2 text-sm text-muted' }, MOOD_LABEL[note.mood]) : null,
        h('p', { class: 'whitespace-pre-line' }, note.text),
        note.correctedAt ? h('p', { class: 'mt-2 text-sm text-due' },
          `Corrected by ${note.correctedBy.name} on ${fmtDateTime(note.correctedAt)}. Reason: ${note.correctionReason.replace(/[.!?]$/, '')}. The caregiver wrote: “${note.originalText}”`) : null,
        h('p', { class: `mt-1 text-sm ${note.late ? 'font-bold text-due' : 'text-muted'}` }, `Written at ${fmtDateTime(note.writtenAt)}${note.late ? ' (late)' : ''}`))
        : h('td', { class: 'px-4 py-3 font-bold text-missed', colspan: 2 }, 'No note written for this shift.'),
      note ? h('td', { class: 'px-4 py-3' }, signatureCell(note.writtenBy.name, note.initials, note.signature)) : null,
      h('td', { class: 'px-4 py-3 text-right' }, note && can('shiftnotes.correct')
        ? h('button', { class: `${linkActionClass} text-muted`, onclick: () => correctNoteDialog(note, p) }, ic('pen'), 'Correct') : null))))))
    : h('p', { class: 'py-10 text-muted' }, 'No shifts in this month yet.');
  host.replaceChildren(h('div', { class: 'flex flex-wrap items-end justify-between gap-4' }, filters, exportButton), summary, table,
    h('p', { class: 'mt-3 text-sm text-muted' }, 'Caregivers write one note for each shift in the app, signed with their initials. A note written more than 2 hours after its shift ended is marked late.'));
}

function correctNoteDialog(note, p) {
  const dialog = h('dialog', { class: 'w-[min(36rem,calc(100%-2rem))] rounded-2xl bg-white p-0 text-ink shadow-2xl', 'aria-labelledby': 'fix-title' });
  const close = () => { dialog.close(); dialog.remove(); };
  const text = h('textarea', { id: 'fix-text', rows: 6, maxlength: 2000, class: `${inputClass} w-full` });
  text.value = note.text;
  const reason = h('input', { id: 'fix-reason', maxlength: 200, class: `${inputClass} w-full`, placeholder: 'For example: checked against the door alarm log' });
  const msg = h('p', { role: 'alert', class: 'min-h-[1.25rem] text-sm text-missed' });
  dialog.append(h('form', { class: 'space-y-4 p-6', novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    if (!reason.value.trim()) { msg.textContent = 'Say why you are correcting it.'; reason.focus(); return; }
    try {
      await api(`/admin/shift-notes/${note.id}`, { method: 'PATCH', body: { text: text.value, reason: reason.value } });
      close(); toast(`Corrected. ${note.writtenBy.name} has been told, and the original words are kept.`); render();
    } catch (err) { msg.textContent = Object.values(err.fields || {})[0] || err.message; }
  } },
  h('div', { class: 'flex items-center gap-3' }, iconBadge('pen'), h('h2', { id: 'fix-title', class: 'text-xl font-bold' }, 'Correct a shift note')),
  h('p', { class: 'text-muted' }, `${note.writtenBy.name}'s note about ${p.name}, ${fmtDate(note.day)}, ${note.shift.label}. Their own words stay on the record and on exports, with your reason.`),
  h('div', { class: 'flex flex-col gap-1' }, h('label', { for: 'fix-text', class: 'font-bold' }, 'Corrected note'), text),
  h('div', { class: 'flex flex-col gap-1' }, h('label', { for: 'fix-reason', class: 'font-bold' }, 'Reason'), reason),
  msg,
  h('div', { class: 'flex justify-end gap-3' }, h('button', { type: 'button', class: buttonClass, onclick: close }, 'Cancel'),
    h('button', { class: primaryClass }, ic('check'), 'Save correction'))));
  dialog.addEventListener('cancel', () => setTimeout(() => dialog.remove(), 0));
  document.body.append(dialog);
  dialog.showModal();
  reason.focus();
}

/** Initials and signature: set once by the person; after that only a supervisor or manager changes them. */
function signatureDialog({ title, intro, initials, signature, warning, okLabel, save }) {
  const dialog = h('dialog', { class: 'w-[min(30rem,calc(100%-2rem))] rounded-2xl bg-white p-0 text-ink shadow-2xl', 'aria-labelledby': 'sig-title' });
  const close = () => { dialog.close(); dialog.remove(); };
  const ini = h('input', { id: 'sig-initials', value: initials || '', maxlength: 4, autocomplete: 'off', class: `${inputClass} w-28 text-lg font-bold uppercase` });
  const sig = h('input', { id: 'sig-text', value: signature || '', maxlength: 60, autocomplete: 'off', class: `${inputClass} w-full` });
  const preview = h('div', { class: 'signature min-h-[2.5rem] text-3xl', 'aria-live': 'polite' }, signature || '');
  sig.addEventListener('input', () => { preview.textContent = sig.value; });
  const msg = h('p', { role: 'alert', class: 'min-h-[1.25rem] text-sm text-missed' });
  dialog.append(h('form', { class: 'space-y-4 p-6', novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    if (!/^[A-Za-z]{1,4}$/.test(ini.value.trim())) { msg.textContent = 'Initials: 1 to 4 letters, A to Z.'; ini.focus(); return; }
    if (sig.value.trim().length < 2) { msg.textContent = 'Type the signature.'; sig.focus(); return; }
    try { await save(ini.value.trim().toUpperCase(), sig.value.trim()); close(); render(); }
    catch (err) { msg.textContent = [err.message, ...Object.values(err.fields || {})].join(' '); }
  } },
  h('div', { class: 'flex items-center gap-3' }, iconBadge('pen'), h('h2', { id: 'sig-title', class: 'text-xl font-bold' }, title)),
  h('p', { class: 'text-muted' }, intro),
  h('div', { class: 'flex flex-col gap-1' }, h('label', { for: 'sig-initials', class: 'font-bold' }, 'Initials'), ini,
    h('span', { class: 'text-sm text-muted' }, 'Unique in the company: when two names match, the second gets an extra letter.')),
  h('div', { class: 'flex flex-col gap-1' }, h('label', { for: 'sig-text', class: 'font-bold' }, 'Signature'), sig),
  h('div', { class: 'rounded-lg border border-dashed border-rule px-4 py-2' }, preview),
  warning ? h('p', { class: 'rounded-md bg-due/10 px-3 py-2 text-sm' }, warning) : null,
  msg,
  h('div', { class: 'flex justify-end gap-3' }, h('button', { type: 'button', class: buttonClass, onclick: close }, 'Cancel'),
    h('button', { class: primaryClass }, ic('check'), okLabel))));
  dialog.addEventListener('cancel', () => setTimeout(() => dialog.remove(), 0));
  document.body.append(dialog);
  dialog.showModal();
  ini.focus();
}

function signatureSection(u, self) {
  if (u.role === 'patient' || u.role === 'pending') return null;
  const set = Boolean(u.signatureSetAt);
  let action = null;
  if (self && !set) {
    action = h('button', { class: buttonClass, onclick: async () => {
      const mine = await api('/me/signature');
      signatureDialog({ title: 'Set your signature', okLabel: 'Save my signature',
        intro: 'Medicine records, care tasks and shift notes you sign show these initials and this signature.',
        initials: mine.initials, signature: u.name,
        warning: 'You can set this only once. After that, only your manager can change it.',
        save: async (initials, signature) => { await api('/me/signature', { method: 'PUT', body: { initials, signature } }); toast('Your signature is saved.'); } });
    } }, ic('pen'), 'Set my signature');
  } else if (!self && can('shiftnotes.correct')) {
    action = h('button', { class: buttonClass, onclick: () => signatureDialog({ title: `Change ${u.name}'s signature`, okLabel: 'Save',
      intro: `Records ${u.name} already signed keep the old signature. ${u.name} is told about the change.`,
      initials: u.initials, signature: u.signature || u.name,
      save: async (initials, signature) => { await api(`/admin/users/${u.id}/signature`, { method: 'PUT', body: { initials, signature } }); toast(`${u.name}'s signature is changed, and they have been told.`); } }) },
    ic('pen'), set ? 'Change' : 'Set for them');
  }
  return h('section', { class: 'mt-10' }, sectionTitle('pen', 'Signature', action),
    set ? h('div', { class: 'mt-4 flex flex-wrap items-center gap-6' },
      h('span', { class: 'rounded border-2 border-sage px-2 py-0.5 text-lg font-bold text-sage-dark' }, u.initials),
      h('span', { class: 'signature text-3xl' }, u.signature),
      h('span', { class: 'text-sm text-muted' }, `Set on ${new Date(u.signatureSetAt).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}. ${self ? 'Only your manager can change it.' : 'Only a supervisor or manager can change it.'}`))
      : h('p', { class: 'mt-4 text-muted' }, self ? 'Not set yet. Set it before you sign records.'
        : `Not set yet. ${u.name} is asked to set it before signing their first record in the app.`));
}

/** The company's care shifts: caregivers write one note per shift. */
function shiftsSection(c) {
  const rows = h('div', { class: 'space-y-3' });
  const label = (start, end) => {
    const fmt = (t) => { if (!t) return '?'; const [hh, mm] = t.split(':').map(Number); const h12 = hh % 12 || 12;
      return `${h12}${mm ? `:${String(mm).padStart(2, '0')}` : ''} ${hh < 12 ? 'am' : 'pm'}`; };
    return `${fmt(start)} to ${fmt(end)}${end && start && end <= start ? ', overnight' : ''}`;
  };
  const addRow = (shift) => {
    const start = h('input', { type: 'time', step: 60, value: shift.start, required: true, 'aria-label': 'Starts', class: inputClass });
    const end = h('input', { type: 'time', step: 60, value: shift.end, required: true, 'aria-label': 'Ends', class: inputClass });
    const text = h('span', { class: 'text-sm text-muted' }, label(shift.start, shift.end));
    const update = () => { text.textContent = label(start.value, end.value); };
    start.addEventListener('input', update); end.addEventListener('input', update);
    const row = h('div', { class: 'flex flex-wrap items-center gap-3' }, start, h('span', { class: 'text-muted' }, 'to'), end, text,
      can('company.settings') ? h('button', { type: 'button', class: `${linkActionClass} text-muted`, 'aria-label': 'Remove this shift',
        onclick: () => { if (rows.children.length > 1) row.remove(); else toast('Keep at least one shift.'); } }, ic('trash')) : null);
    row.read = () => ({ start: start.value, end: end.value });
    rows.append(row);
  };
  (c.shifts.length ? c.shifts : [{ start: '07:00', end: '15:00' }]).forEach(addRow);
  const msg = h('p', { role: 'alert', class: 'min-h-[1.25rem] text-sm text-missed' });
  const form = h('form', { class: 'mt-4 max-w-xl space-y-4', novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    const shifts = [...rows.children].map((r) => r.read());
    if (shifts.some((s) => !s.start || !s.end)) { msg.textContent = 'Fill in every start and end time.'; return; }
    try {
      const saved = await api(`/admin/organizations/${c.id}`, { method: 'PATCH', body: { shifts } });
      toast(`Saved: ${saved.shifts.map((s) => label(s.start, s.end)).join('; ')}.`); render();
    } catch (err) { msg.textContent = Object.values(err.fields || {})[0] || err.message; }
  } }, rows,
  can('company.settings') ? h('button', { type: 'button', class: `${linkActionClass}`, onclick: () => { if (rows.children.length < 6) addRow({ start: '', end: '' }); else toast('Up to 6 shifts.'); } }, ic('plus'), 'Add a shift') : null,
  msg,
  can('company.settings') ? h('button', { class: primaryClass }, ic('check'), 'Save shifts') : null);
  if (!can('company.settings')) form.querySelectorAll('input').forEach((i) => { i.disabled = true; });
  return h('section', { class: 'rounded-lg border border-rule bg-white p-6', 'aria-labelledby': 'shifts-title' },
    h('h2', { id: 'shifts-title', class: 'flex items-center gap-2.5 text-xl font-bold' }, ic('notebook', 'h-5 w-5 text-sage-dark'), 'Care shifts'),
    h('p', { class: 'mt-1 max-w-prose text-muted' }, 'Caregivers write one signed note about each client for every shift. A shift that ends at or before its start runs overnight.'),
    form);
}

async function recordsTab(host, p) {
  const f = hashParams();
  const kind = h('select', { id: 'kind', class: inputClass },
    [['', 'All kinds'], ...Object.entries(KIND_LABEL)].map(([v, l]) => h('option', { value: v, selected: v === (f.kind || '') ? true : null }, l)));
  const filters = dateFilters('rec', f, (v) => go(`#/patients/${p.id}/records${query(v)}`), {
    el: h('div', { class: 'flex flex-col gap-1' }, h('label', { for: 'kind', class: 'text-sm text-muted' }, 'Kind'), kind),
    read: () => ({ kind: kind.value }),
  });
  const params = query({ kind: f.kind, from: f.from, to: f.to });
  const exportButton = h('button', { class: buttonClass,
    onclick: () => download(`/admin/patients/${p.id}/entries.csv${params}`, 'records.csv') }, ic('download'), 'Export CSV');

  const entries = await api(`/admin/patients/${p.id}/entries${params}`);
  const list = entries.length ? h('ol', { class: 'divide-y divide-rule' }, entries.map((e) => h('li', { class: 'py-5' },
    h('div', { class: 'flex flex-wrap items-baseline justify-between gap-2' },
      h('h3', { class: 'font-bold' }, e.title),
      h('span', { class: 'text-sm text-muted' }, fmtDateTime(e.occurredAt))),
    h('p', { class: 'mt-1 text-sm text-muted' },
      `${KIND_LABEL[e.kind]} record by ${e.recordedBy.name} (${e.recordedBy.role})`,
      e.editedAt ? `, edited ${fmtDateTime(e.editedAt)} by ${e.editedBy.name}` : ''),
    e.notes ? h('p', { class: 'mt-2 max-w-prose whitespace-pre-line' }, e.notes) : null,
    h('dl', { class: 'mt-2 flex flex-wrap gap-x-6 gap-y-1 text-sm' },
      [['Severity', e.severity], ['Mood', e.mood], ['Medicine', e.medicineName], ['Location', e.location],
        ['Witness', e.witnessName], ['Action taken', e.actionTaken]]
        .filter(([, v]) => v).map(([k, v]) => h('div', { class: 'flex gap-1' }, h('dt', { class: 'text-muted' }, `${k}:`), h('dd', {}, v)))),
    e.photoUri ? h('p', { class: 'mt-2' }, h('a', {
      href: e.photoUri.startsWith('http') ? e.photoUri : `${API}${e.photoUri}`, target: '_blank', rel: 'noopener noreferrer',
      class: 'text-sm text-sage-dark underline underline-offset-2' }, 'Open photo (link works for a few minutes)')) : null)))
    : h('p', { class: 'py-10 text-muted' }, f.kind || f.from || f.to ? 'No records match these filters.' : 'No written records yet.');

  host.replaceChildren(h('div', { class: 'flex flex-wrap items-end justify-between gap-4' }, filters, exportButton),
    h('div', { class: 'mt-6' }, list));
}

async function remindersTab(host, p) {
  const f = hashParams();
  const params = query({ from: f.from, to: f.to });
  const filters = dateFilters('rem', f, (v) => go(`#/patients/${p.id}/reminders${query(v)}`));
  const exportButton = h('button', { class: buttonClass,
    onclick: () => download(`/admin/patients/${p.id}/reminders.csv${params}`, 'reminders.csv') }, ic('download'), 'Export CSV');
  const reminders = await api(`/admin/patients/${p.id}/reminders${params}`);
  const table = reminders.length ? h('div', { class: 'overflow-x-auto' }, h('table', { class: 'w-full text-left' },
    h('thead', {}, h('tr', { class: 'text-sm text-muted' }, ['Scheduled', 'Medicine', 'Status', 'Confirmed']
      .map((c) => h('th', { scope: 'col', class: 'pb-2 pr-4 font-normal' }, c)))),
    h('tbody', {}, reminders.map((r) => h('tr', { class: 'border-t border-rule' },
      h('td', { class: 'py-3 pr-4' }, fmtDateTime(r.scheduledAt)),
      h('td', { class: 'py-3 pr-4' }, r.medicineName),
      h('td', { class: `py-3 pr-4 font-bold ${STATUS_CLASS[r.status]}` }, STATUS_LABEL[r.status]),
      h('td', { class: 'py-3 pr-4 text-muted' }, r.acknowledgedAt ? fmtDateTime(r.acknowledgedAt) : '—'))))))
    : h('p', { class: 'py-10 text-muted' }, 'No reminders in this period.');
  host.replaceChildren(h('div', { class: 'flex flex-wrap items-end justify-between gap-4' }, filters, exportButton),
    h('div', { class: 'mt-6' }, table));
}

const fmtSize = (n) => n === null || n === undefined ? '' : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;

async function documentsTab(host, p) {
  const docs = await api(`/admin/patients/${p.id}/documents`);
  host.replaceChildren(docs.length ? h('ul', { class: 'divide-y divide-rule' }, docs.map((d) => h('li', { class: `flex flex-wrap items-start justify-between gap-3 py-4 ${d.deletedAt ? 'opacity-60' : ''}` },
    h('div', {},
      h('div', {}, h('span', { class: 'font-bold' }, d.title), h('span', { class: 'ml-3 text-sm text-muted' }, CATEGORY_LABEL[d.category] || d.category),
        d.deletedAt ? h('span', { class: 'ml-3 rounded-full bg-missed/10 px-2 py-0.5 text-xs font-bold text-missed' }, `Deleted ${fmtDate(d.deletedAt.slice(0, 10))}`) : null),
      h('p', { class: 'mt-1 text-sm text-muted' },
        d.uploadedBy ? `Uploaded by ${d.uploadedBy.name} (${d.uploadedBy.role}), ${fmtDateTime(d.uploadedAt)}` : 'Added without a file',
        d.fileType ? `, ${d.fileType === 'pdf' ? 'PDF' : 'photo'} ${fmtSize(d.sizeBytes)}` : '')),
    h('div', { class: 'flex items-center gap-4' },
      h('span', { class: 'text-muted' }, fmtDate(d.recordedOn)),
      d.fileUri ? h('a', { href: photoSrc(d.fileUri), target: '_blank', rel: 'noopener noreferrer',
        class: linkActionClass }, ic('open'), 'Open') : null))))
    : emptyState('folder', 'No documents for this patient yet. They are added from the CareCircle app.'));
}

// ---------------------------------------------------------------- care tasks

const TASK_STATUS = {
  done: ['Done', 'bg-taken/10 text-taken'], late: ['Done late', 'bg-due/10 text-due'],
  skipped: ['Skipped', 'bg-upcoming/10 text-upcoming'], missed: ['Missed', 'bg-missed/10 text-missed'],
  due: ['Due now', 'bg-due/10 text-due'], upcoming: ['Later', 'bg-rule text-muted'],
};
const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const SKIP_REASONS = ['Client refused', 'Client in hospital', 'Client away (family, appointment)', 'Not needed today'];

function daysText(days) {
  if (days.length === 7) return 'Every day';
  if (days.join() === '1,2,3,4,5') return 'Weekdays';
  if (days.join() === '6,7') return 'Weekends';
  return days.map((d) => DAY_NAMES[d - 1]).join(', ');
}

function statusPill(status) {
  const [label, cls] = TASK_STATUS[status];
  return h('span', { class: `inline-block rounded-full px-2.5 py-0.5 text-sm font-bold ${cls}` }, label);
}

const isoToday = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };

/** Ask for a reason, then mark skipped. */
function skipDialog(task, onDone, day) {
  const dialog = h('dialog', { class: 'w-[min(28rem,calc(100%-2rem))] rounded-lg p-0 text-ink' });
  const choice = h('select', { id: 'skip-reason', class: `${inputClass} w-full` }, SKIP_REASONS.map((r) => h('option', {}, r)), h('option', { value: '' }, 'Other (write below)'));
  const note = h('textarea', { id: 'skip-note', rows: 2, maxlength: 200, class: `${inputClass} w-full` });
  const msg = h('p', { role: 'alert', class: 'text-sm text-missed' });
  dialog.append(h('form', { class: 'space-y-4 p-6', onsubmit: async (e) => {
    e.preventDefault();
    const reason = [choice.value, note.value.trim()].filter(Boolean).join(': ');
    if (!reason) { msg.textContent = 'Say why it was not done.'; return; }
    try {
      await api(`/admin/tasks/${task.taskId}/complete`, { method: 'POST', body: { day, status: 'skipped', reason } });
      dialog.close(); toast(`"${task.title}" marked as skipped.`); onDone();
    } catch (err) { msg.textContent = err.message; }
  } },
  h('h2', { class: 'text-lg font-bold' }, `Skip "${task.title}"?`),
  h('div', { class: 'flex flex-col gap-1' }, h('label', { for: 'skip-reason', class: 'font-bold' }, 'Reason'), choice),
  h('div', { class: 'flex flex-col gap-1' }, h('label', { for: 'skip-note', class: 'text-sm text-muted' }, 'Details (optional)'), note),
  msg,
  h('div', { class: 'flex justify-end gap-3' },
    h('button', { type: 'button', class: 'rounded-md px-4 py-2 hover:bg-paper', onclick: () => dialog.close() }, 'Cancel'),
    h('button', { class: primaryClass }, 'Mark skipped'))));
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}

function taskRow(t, day, onChange) {
  const me = session.get().user;
  const c = t.completion;
  const who = c ? `${c.doneBy.name}, ${new Date(c.doneAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}` : null;
  const actions = h('div', { class: 'flex items-center justify-end gap-2 whitespace-nowrap text-sm' });
  if (can('tasks.complete')) {
    if (!c && t.status !== 'upcoming') {
      actions.append(
        h('button', { class: `${buttonClass} py-1 text-sm`, onclick: async () => {
          try { await api(`/admin/tasks/${t.taskId}/complete`, { method: 'POST', body: { day } }); toast(`"${t.title}" marked as done.`); onChange(); }
          catch (err) { toast(err.message); }
        } }, ic('check'), 'Mark done'),
        h('button', { class: `${linkActionClass} text-muted`, onclick: () => skipDialog(t, onChange, day) }, ic('skip'), 'Skip'));
    } else if (!c && t.status === 'upcoming') {
      actions.append(h('button', { class: `${linkActionClass} text-muted`, onclick: async () => {
        try { await api(`/admin/tasks/${t.taskId}/complete`, { method: 'POST', body: { day } }); toast(`"${t.title}" marked as done.`); onChange(); }
        catch (err) { toast(err.message); }
      } }, ic('check'), 'Mark done early'));
    } else if (c && c.doneBy.id === me.id && Date.now() - new Date(c.doneAt).getTime() < 24 * 3600 * 1000) {
      actions.append(h('button', { class: `${linkActionClass} text-muted`, onclick: async () => {
        try { await api(`/admin/tasks/${t.taskId}/complete?day=${day}`, { method: 'DELETE' }); toast('Undone.'); onChange(); }
        catch (err) { toast(err.message); }
      } }, ic('undo'), 'Undo'));
    }
  }
  return h('tr', { class: 'border-t border-rule align-top' },
    h('td', { class: 'py-3 pr-4 whitespace-nowrap font-bold' }, t.time || 'Any time'),
    h('td', { class: 'py-3 pr-4' }, h('div', { class: 'font-bold' }, t.title),
      t.instructions ? h('div', { class: 'max-w-prose text-sm text-muted' }, t.instructions) : null),
    h('td', { class: 'py-3 pr-4' }, statusPill(t.status)),
    h('td', { class: 'py-3 pr-4 text-sm' },
      c ? h('div', {}, who) : null,
      c && c.reason ? h('div', { class: 'text-upcoming' }, c.reason) : null,
      c && c.note ? h('div', { class: 'text-muted' }, c.note) : null),
    h('td', { class: 'py-3' }, actions));
}

async function todayPage(root) {
  const f = hashParams();
  const day = f.day || isoToday();
  const attention = f.show === 'attention';
  const rows = await api(`/admin/today${query({ day: f.day })}`);
  const dayInput = h('input', { type: 'date', value: day, max: isoToday(), 'aria-label': 'Day', class: inputClass });
  dayInput.addEventListener('change', () => go(`#/today${query({ day: dayInput.value, show: f.show })}`));
  const filter = h('div', { class: 'flex gap-2' }, [['', 'All tasks'], ['attention', 'Needs attention']].map(([v, l]) =>
    h('a', { href: `#/today${query({ day: f.day, show: v })}`, 'aria-current': (f.show || '') === v ? 'page' : null,
      class: `rounded-full border px-3 py-1 text-sm ${(f.show || '') === v ? 'border-sage bg-sage-soft font-bold text-sage-dark' : 'border-rule bg-white hover:border-sage'}` }, l)));
  const total = rows.reduce((acc, r) => { for (const k of Object.keys(r.counts)) acc[k] = (acc[k] || 0) + r.counts[k]; return acc; }, {});
  const summary = h('p', { class: 'mt-2 text-muted' },
    rows.length ? `${total.done + total.late} done, ${total.skipped} skipped, ${total.missed} missed, ${total.due} due now, ${total.upcoming} later`
      : 'No care tasks planned.');

  const sections = rows.map((r) => {
    const tasks = attention ? r.tasks.filter((t) => t.status === 'missed' || t.status === 'due') : r.tasks;
    if (attention && !tasks.length) return null;
    return h('section', { class: 'mt-8' },
      h('div', { class: 'flex flex-wrap items-baseline justify-between gap-3 border-b border-rule pb-2' },
        h('h2', { class: 'text-xl font-bold' }, can('records.view')
          ? h('a', { href: `#/patients/${r.patient.id}/plan`, class: 'hover:text-sage-dark hover:underline' }, r.patient.name) : r.patient.name),
        h('span', { class: 'text-sm text-muted' }, `${r.counts.done + r.counts.late} of ${r.tasks.length} done${r.counts.missed ? `, ${r.counts.missed} missed` : ''}`)),
      tasks.length ? h('div', { class: 'overflow-x-auto' }, h('table', { class: 'w-full min-w-[44rem] table-fixed text-left' },
        h('colgroup', {}, h('col', { class: 'w-24' }), h('col', {}), h('col', { class: 'w-32' }), h('col', { class: 'w-56' }), h('col', { class: 'w-40' })),
        h('tbody', {}, tasks.map((t) => taskRow(t, r.day, render))))) : null,
      !attention && r.extras.length ? h('div', { class: 'mt-3 rounded-md bg-sage-soft/60 px-4 py-3' },
        h('h3', { class: 'text-sm font-bold text-sage-dark' }, 'Extra work (not in the plan)'),
        h('ul', { class: 'mt-1 space-y-1 text-sm' }, r.extras.map((e) => h('li', {},
          h('span', { class: 'font-bold' }, e.title), ` by ${e.doneBy.name}, ${new Date(e.doneAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`,
          e.note ? h('span', { class: 'text-muted' }, ` (${e.note})`) : null)))) : null);
  }).filter(Boolean);

  root.replaceChildren(shell('#/today', [
    pageTitle('Today', h('div', { class: 'flex flex-wrap items-center gap-3' }, filter, dayInput)),
    summary,
    sections.length ? sections : h('p', { class: 'py-10 text-muted' }, attention ? 'Nothing needs attention.' : 'Plan tasks from a client\'s Care plan tab (Patients, then a client).'),
  ]));
}

async function medicinesTab(host, p) {
  const medicines = await api(`/admin/patients/${p.id}/medicines`);
  const editable = can('medicines.manage');
  const list = medicines.length ? h('ul', { class: 'divide-y divide-rule' }, medicines.map((m) => h('li', { class: 'flex flex-wrap items-start justify-between gap-3 py-4' },
    h('div', {},
      h('div', {}, h('span', { class: `font-bold ${m.stoppedAt ? 'text-muted line-through' : ''}` }, m.name),
        m.dosage ? h('span', { class: 'ml-3' }, m.dosage) : null),
      h('p', { class: 'text-sm text-muted' }, `At ${m.times.join(', ')}, from ${fmtDate(m.startDate)}${m.endDate ? ` until ${fmtDate(m.endDate)}` : ''}`),
      m.stoppedAt ? h('p', { class: 'text-sm text-missed' }, `Stopped ${fmtDateTime(m.stoppedAt)}`) : null,
      m.addedBy ? h('p', { class: 'text-sm text-muted' }, `Added by ${m.addedBy.name} (${m.addedBy.role})`) : null),
    editable && !m.stoppedAt ? h('div', { class: 'flex gap-3 text-sm' },
      h('button', { class: linkActionClass, onclick: () => host.replaceChildren(dosageForm(m, () => medicinesTab(host, p))) }, ic('pencil'), 'Change dosage'),
      h('button', { class: dangerActionClass, onclick: async () => {
        const ok = await confirmAction(`Stop ${m.name}?`, 'No more reminders from now. Past doses and what was taken are kept.', 'Stop medicine');
        if (!ok) return;
        try { await api(`/admin/medicines/${m.id}`, { method: 'DELETE' }); toast(`${m.name} stopped.`); medicinesTab(host, p); } catch (err) { toast(err.message); }
      } }, ic('x'), 'Stop')) : null)))
    : emptyState('pill', 'No medicines added yet.');
  host.replaceChildren(
    h('div', { class: 'flex flex-wrap items-center justify-between gap-3' },
      h('p', { class: 'max-w-prose text-muted' }, 'The patient is reminded at each time and confirms in the app. Medicines are added by supervisors here, or by linked caregivers in the app.'),
      editable ? h('button', { class: primaryClass, onclick: () => host.replaceChildren(medicineForm(p, () => medicinesTab(host, p))) }, ic('plus'), 'Add medicine') : null),
    h('div', { class: 'mt-4' }, list));
}

function medicineForm(p, done) {
  const today = new Date().toISOString().slice(0, 10);
  const name = h('input', { id: 'm-name', maxlength: 100, class: `${inputClass} w-full` });
  const dosage = h('input', { id: 'm-dosage', maxlength: 100, placeholder: 'e.g. 500 mg, 1 tablet with food', class: `${inputClass} w-full` });
  const times = h('input', { id: 'm-times', placeholder: 'e.g. 08:00, 20:00', class: `${inputClass} w-full` });
  const start = h('input', { id: 'm-start', type: 'date', value: today, class: inputClass });
  const end = h('input', { id: 'm-end', type: 'date', class: inputClass });
  const msg = h('p', { role: 'alert', class: 'text-sm text-missed' });
  return h('form', { class: 'max-w-2xl space-y-4', novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    const list = times.value.split(/[ ,;]+/).map((t) => t.trim()).filter(Boolean)
      .map((t) => (/^\d:\d\d$/.test(t) ? `0${t}` : t));
    if (!name.value.trim()) { msg.textContent = 'Give the medicine a name.'; return; }
    if (!list.length) { msg.textContent = 'Add at least one time, like 08:00.'; return; }
    const body = { name: name.value.trim(), dosage: dosage.value.trim() || null, times: list,
      startDate: start.value || today, endDate: end.value || null };
    try {
      await api(`/admin/patients/${p.id}/medicines`, { method: 'POST', body });
      toast(`${body.name} added. ${p.name} will be reminded at ${list.join(', ')}.`);
      done();
    } catch (err) { msg.textContent = Object.values(err.fields || {})[0] || err.message; }
  } },
  h('h3', { class: 'text-lg font-bold' }, `Add a medicine for ${p.name}`),
  h('div', { class: 'flex flex-col gap-1' }, h('label', { for: 'm-name', class: 'font-bold' }, 'Medicine'), name),
  h('div', { class: 'flex flex-col gap-1' }, h('label', { for: 'm-dosage', class: 'font-bold' }, 'Dosage (optional)'), dosage),
  h('div', { class: 'flex flex-col gap-1' }, h('label', { for: 'm-times', class: 'font-bold' }, `Times in ${p.timezone} time, 24-hour`), times),
  h('div', { class: 'flex flex-wrap gap-4' },
    h('div', { class: 'flex flex-col gap-1' }, h('label', { for: 'm-start', class: 'font-bold' }, 'Start'), start),
    h('div', { class: 'flex flex-col gap-1' }, h('label', { for: 'm-end', class: 'font-bold' }, 'End (optional)'), end)),
  msg,
  h('div', { class: 'flex gap-3' }, h('button', { class: primaryClass }, 'Add medicine'),
    h('button', { type: 'button', class: buttonClass, onclick: done }, 'Cancel')));
}

function dosageForm(m, done) {
  const dosage = h('input', { id: 'm-new-dosage', maxlength: 100, value: m.dosage || '', class: `${inputClass} w-full` });
  const msg = h('p', { role: 'alert', class: 'text-sm text-missed' });
  return h('form', { class: 'max-w-xl space-y-4', novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    try {
      await api(`/admin/medicines/${m.id}`, { method: 'PATCH', body: { dosage: dosage.value.trim() || null } });
      toast(`Dosage of ${m.name} changed.`);
      done();
    } catch (err) { msg.textContent = Object.values(err.fields || {})[0] || err.message; }
  } },
  h('h3', { class: 'text-lg font-bold' }, `Change the dosage of ${m.name}`),
  h('p', { class: 'text-sm text-muted' }, 'To change the times, stop this medicine and add it again, so past doses keep their schedule.'),
  h('div', { class: 'flex flex-col gap-1' }, h('label', { for: 'm-new-dosage', class: 'font-bold' }, 'Dosage'), dosage),
  msg,
  h('div', { class: 'flex gap-3' }, h('button', { class: primaryClass }, 'Save'),
    h('button', { type: 'button', class: buttonClass, onclick: done }, 'Cancel')));
}

async function carePlanTab(host, p) {
  const tasks = await api(`/admin/patients/${p.id}/tasks`);
  const editable = can('tasks.manage');
  const list = tasks.length ? h('ul', { class: 'divide-y divide-rule' }, tasks.map((t) => h('li', { class: 'flex flex-wrap items-start justify-between gap-3 py-4' },
    h('div', {},
      h('div', {}, h('span', { class: 'mr-3 font-bold' }, t.time || 'Any time'), h('span', { class: 'font-bold' }, t.title)),
      h('p', { class: 'text-sm text-muted' }, `${daysText(t.days)}, from ${fmtDate(t.startDate)}${t.endDate ? ` until ${fmtDate(t.endDate)}` : ''}${t.time ? `, missed after ${t.graceMinutes} min` : ''}`),
      t.createdBy ? h('p', { class: `text-sm ${t.createdBy.role === 'caregiver' ? 'text-sage-dark' : 'text-muted'}` },
        `Added by ${t.createdBy.name}${t.createdBy.role === 'caregiver' ? ' (caregiver, from the app)' : ''}`) : null,
      t.instructions ? h('p', { class: 'mt-1 max-w-prose text-sm' }, t.instructions) : null),
    editable ? h('div', { class: 'flex gap-3 text-sm' },
      h('button', { class: linkActionClass, onclick: () => host.replaceChildren(taskForm(p, t, () => carePlanTab(host, p))) }, ic('pencil'), 'Change'),
      h('button', { class: dangerActionClass, onclick: async () => {
        const ok = await confirmAction(`Remove "${t.title}" from the plan?`, 'It stops from now. Past days and what was done are kept.', 'Remove task');
        if (!ok) return;
        try { await api(`/admin/tasks/${t.id}`, { method: 'DELETE' }); toast(`"${t.title}" removed.`); carePlanTab(host, p); } catch (err) { toast(err.message); }
      } }, ic('trash'), 'Remove')) : null)))
    : emptyState('plan', 'No care tasks planned yet.');
  host.replaceChildren(
    h('div', { class: 'flex flex-wrap items-center justify-between gap-3' },
      h('p', { class: 'text-muted' }, 'What should be done for this client, and when. Caregivers tick these off in the app.'),
      editable ? h('button', { class: primaryClass, onclick: () => host.replaceChildren(taskForm(p, null, () => carePlanTab(host, p))) }, ic('plus'), 'Add task') : null),
    h('div', { class: 'mt-4' }, list),
    h('p', { class: 'mt-4' }, h('a', { href: '#/today', class: 'text-sage-dark underline underline-offset-2' }, "See today's progress")));
}

function taskForm(p, task, done) {
  const title = h('input', { id: 't-title', maxlength: 100, value: task ? task.title : '', class: `${inputClass} w-full` });
  const time = h('input', { id: 't-time', type: 'time', value: task && task.time ? task.time : '', class: inputClass });
  const grace = h('select', { id: 't-grace', class: inputClass }, [15, 30, 60, 120, 240].map((m) => h('option', { value: m, selected: (task ? task.graceMinutes : 60) === m ? true : null }, `${m} minutes`)));
  const dayBoxes = DAY_NAMES.map((name, i) => {
    const box = h('input', { type: 'checkbox', id: `t-day-${i + 1}`, value: i + 1, class: 'h-4 w-4 accent-sage', checked: !task || task.days.includes(i + 1) ? true : null });
    return [box, h('label', { for: `t-day-${i + 1}`, class: 'flex items-center gap-1.5' }, box, name)];
  });
  const instructions = h('textarea', { id: 't-instructions', rows: 3, maxlength: 2000, class: `${inputClass} w-full` }, task && task.instructions ? task.instructions : '');
  const msg = h('p', { role: 'alert', class: 'text-sm text-missed' });
  return h('form', { class: 'max-w-2xl space-y-4', novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    const days = dayBoxes.filter(([b]) => b.checked).map(([b]) => Number(b.value));
    if (!title.value.trim()) { msg.textContent = 'Give the task a name.'; return; }
    if (!days.length) { msg.textContent = 'Choose at least one day.'; return; }
    const body = { title: title.value.trim(), instructions: instructions.value.trim() || null, time: time.value || null,
      days, graceMinutes: Number(grace.value) };
    try {
      if (task) await api(`/admin/tasks/${task.id}`, { method: 'PATCH', body });
      else await api(`/admin/patients/${p.id}/tasks`, { method: 'POST', body });
      toast(task ? 'Task changed. A new time or days apply from now; past days keep the old plan.' : `"${body.title}" added to the plan.`);
      done();
    } catch (err) { msg.textContent = Object.values(err.fields || {})[0] || err.message; }
  } },
  h('h3', { class: 'text-lg font-bold' }, task ? `Change "${task.title}"` : 'Add a task'),
  h('div', { class: 'flex flex-col gap-1' }, h('label', { for: 't-title', class: 'font-bold' }, 'Task'), title),
  h('div', { class: 'flex flex-wrap gap-4' },
    h('div', { class: 'flex flex-col gap-1' }, h('label', { for: 't-time', class: 'font-bold' }, 'Time (leave empty for any time)'), time),
    h('div', { class: 'flex flex-col gap-1' }, h('label', { for: 't-grace', class: 'font-bold' }, 'Counts as missed after'), grace)),
  h('fieldset', {}, h('legend', { class: 'mb-1 font-bold' }, 'Days'), h('div', { class: 'flex flex-wrap gap-4' }, dayBoxes.map(([, l]) => l))),
  h('div', { class: 'flex flex-col gap-1' }, h('label', { for: 't-instructions', class: 'font-bold' }, 'Instructions for the caregiver (optional)'), instructions),
  msg,
  h('div', { class: 'flex gap-3' }, h('button', { class: primaryClass }, task ? 'Save changes' : 'Add task'),
    h('button', { type: 'button', class: buttonClass, onclick: done }, 'Cancel')));
}

async function accessLogPage(root) {
  const f = hashParams();
  const page = Number(f.page) || 1;
  const outcome = h('select', { 'aria-label': 'Outcome', class: inputClass },
    [['', 'Everything'], ['allowed', 'Allowed only'], ['denied', 'Refused only']]
      .map(([v, l]) => h('option', { value: v, selected: v === (f.outcome || '') ? true : null }, l)));
  outcome.addEventListener('change', () => go(`#/access-log${query({ outcome: outcome.value, patientId: f.patientId })}`));
  const host = h('div', { class: 'mt-6' }, loading());
  root.replaceChildren(shell('#/access-log', [
    pageTitle('Access log', outcome),
    h('p', { class: 'max-w-prose text-muted' }, 'Every time a caregiver, supervisor or admin looks at a patient\'s data, a line is added here. Lines cannot be edited or deleted.'),
    host]));
  try {
    const data = await api(`/admin/access-log${query({ outcome: f.outcome, patientId: f.patientId, page, pageSize: 50 })}`);
    if (!data.items.length) { host.replaceChildren(h('p', { class: 'py-10 text-muted' }, 'Nothing recorded yet.')); return; }
    host.replaceChildren(h('div', { class: 'overflow-x-auto' }, h('table', { class: 'w-full text-left' },
      h('thead', {}, h('tr', { class: 'text-sm text-muted' }, ['When', 'Who', 'What', 'Patient']
        .map((c) => h('th', { scope: 'col', class: 'pb-2 pr-4 font-normal' }, c)))),
      h('tbody', {}, data.items.map((row) => h('tr', { class: 'border-t border-rule align-top' },
        h('td', { class: 'py-3 pr-4 whitespace-nowrap' }, fmtDateTime(row.at)),
        h('td', { class: 'py-3 pr-4' }, row.viewer.name, h('span', { class: 'block text-sm capitalize text-muted' }, row.viewer.role)),
        h('td', { class: `py-3 pr-4 ${row.outcome === 'denied' ? 'text-missed' : ''}` },
          ACTION_LABEL[row.action] || row.action, row.outcome === 'denied' ? ' (refused)' : ''),
        h('td', { class: 'py-3 pr-4' }, row.patient
          ? (row.patient.role === 'patient'
            ? h('a', { href: `#/patients/${row.patient.id}`, class: 'text-sage-dark underline-offset-2 hover:underline' }, row.patient.name)
            : row.patient.name)
          : h('span', { class: 'text-muted' }, '—'))))))),
    pager(data, (n) => go(`#/access-log${query({ outcome: f.outcome, patientId: f.patientId, page: n })}`)));
  } catch (err) {
    if (err.status !== 401) host.replaceChildren(errorBox(err));
  }
}

// ---------------------------------------------------------------- router

let pendingNotice = null;

function go(hash, notice) {
  if (notice) pendingNotice = notice;
  if (location.hash === hash) render(); else location.hash = hash;
}

// The page you are on, without its tab or filters: switching a patient's tab, or changing a
// filter, keeps you where you were on the page instead of jumping to the top.
let shownPage = null;
const pageOf = (path) => (/^\/patients\/[0-9a-f-]{36}/i.exec(path) || [path])[0];

async function render({ quiet = false } = {}) {
  const root = document.getElementById('app');
  const scrollY = window.scrollY;
  unsavedEdits = false;
  toldAboutChanges = false;
  clearTimeout(liveRefreshTimer);  // this render shows the latest already
  if (!branding) await loadBranding();
  const path = (location.hash.slice(1) || '/overview').split('?')[0];
  const signedIn = Boolean(session.get());

  if (path === '/forgot-password' || path === '/reset-password') {
    disconnectLive();
    root.replaceChildren(path === '/forgot-password' ? forgotPasswordPage() : resetPasswordPage());
    const first = root.querySelector('input');
    if (first) first.focus();
    return;
  }
  if (path === '/sign-in' || !signedIn) {
    const notice = pendingNotice;
    pendingNotice = null;
    disconnectLive();
    root.replaceChildren(signInPage(notice));
    if (path !== '/sign-in') history.replaceState(null, '', '#/sign-in');
    document.getElementById('email').focus();
    return;
  }

  try {
    // Refresh what I may do on every page, so changes by others apply at once.
    const meInfo = await api('/admin/me');
    session.set({ ...session.get(), permissions: meInfo.permissions, user: { ...session.get().user, roleId: meInfo.person.roleId },
      roleName: meInfo.person.roleName, company: meInfo.company ? meInfo.company.name : null,
      companyLogo: meInfo.company ? meInfo.company.logoUri : null });
  } catch (err) {
    if (err.status === 403) { session.clear(); go('#/sign-in', 'Your account no longer has access to the admin panel.'); }
    if (err.status !== 401 && err.status !== 403) root.replaceChildren(errorBox(err));
    return;
  }
  const samePage = !quiet && pageOf(path) === shownPage && Boolean(document.getElementById('main'));
  shownPage = pageOf(path);
  if (samePage) quiet = true;  // draw the new tab in place, and keep the scroll position
  if (!quiet) root.replaceChildren(shell(path, loading()));
  connectLive();
  if (!quiet) checkNotifications();
  try {
    const profile = /^\/people\/([0-9a-f-]{36})$/i.exec(path);
    const patient = /^\/patients\/([0-9a-f-]{36})(?:\/(records|shifts|medicines|reminders|documents|plan))?$/i.exec(path);
    const caregiver = /^\/caregivers\/([0-9a-f-]{36})$/i.exec(path);
    if (path === '/overview') await overviewPage(root);
    else if (path === '/patients') await peoplePage(root, { role: 'patient', title: 'Patients', route: '#/patients' });
    else if (path === '/caregivers') await peoplePage(root, { role: 'caregiver', title: 'Caregivers', route: '#/caregivers' });
    else if (path === '/people' || path === '/accounts') await peoplePage(root, { title: 'People', route: '#/people' });
    else if (profile) await profilePage(root, profile[1]);
    else if (path === '/roles') await rolesPage(root);
    else if (path === '/today') await todayPage(root);
    else if (path === '/companies') await companiesPage(root);
    else if (path === '/email') await emailPage(root);
    else if (path === '/company') await companySettingsPage(root);
    else if (path === '/branding') await brandingPage(root);
    else if (path === '/notifications') await notificationsPage(root);
    else if (caregiver) await caregiverPage(root, caregiver[1]);
    else if (path === '/access-log') await accessLogPage(root);
    else if (patient) await patientPage(root, patient[1], patient[2] || 'records');
    else root.replaceChildren(shell(path, [pageTitle('Page not found'), h('a', { href: '#/overview', class: 'underline' }, 'Go to the overview')]));
  } catch (err) {
    if (err.status === 401) return;
    const message = err.status === 404
      ? 'This person does not exist, belongs to another company, or the link is wrong.' : err.message;
    root.replaceChildren(shell(path, [pageTitle('Could not load this page'), errorBox({ message })]));
  }
  if (quiet) {
    window.scrollTo(0, scrollY);
    if (samePage) {  // keep keyboard users on the tab they chose
      const tab = document.querySelector('[aria-current="page"][href^="#/patients/"]');
      if (tab && document.activeElement === document.body) tab.focus({ preventScroll: true });
    }
    return;
  }
  const main = document.getElementById('main');
  if (main && document.activeElement === document.body) main.focus({ preventScroll: true });
}

window.addEventListener('hashchange', render);
render();
