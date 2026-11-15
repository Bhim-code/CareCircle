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
  if (!res.ok) return false;
  const tokens = await res.json();
  session.set({ ...s, accessToken: tokens.accessToken, refreshToken: tokens.refreshToken });
  return true;
}

let refreshing = null;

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
    go('#/sign-in', 'Your session ended. Please sign in again.');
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
  box.append(svg('circle', { cx: size / 2, cy: size / 2, r, fill: 'none', stroke: '#E1E4EA', 'stroke-width': stroke }));
  const arc = svg('circle', { cx: size / 2, cy: size / 2, r, fill: 'none', stroke: '#2E6A5C',
    'stroke-width': stroke, 'stroke-linecap': 'round', 'stroke-dasharray': c, 'stroke-dashoffset': c,
    transform: `rotate(-90 ${size / 2} ${size / 2})`, class: 'ring-arc' });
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

async function download(path, fallbackName) {
  try {
    const res = await api(path, { raw: true });
    const blob = await res.blob();
    const match = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '');
    const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: match ? match[1] : fallbackName });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast('Export downloaded. This export is recorded in the access log.');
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

function navLink(href, label, current) {
  const active = current === href;
  return h('a', {
    href, 'aria-current': active ? 'page' : null,
    class: `block rounded-md px-3 py-2 ${active ? 'bg-sage-soft font-bold text-sage-dark' : 'text-ink hover:bg-white'}`,
  }, label);
}

function shell(current, content) {
  const s = session.get();
  const user = s && s.user;
  const nav = h('nav', { 'aria-label': 'Main', class: 'space-y-1' },
    navLink('#/overview', 'Overview', current),
    can('tasks.view') ? navLink('#/today', 'Today', current) : null,
    can('people.view') ? navLink('#/people', 'People', current) : null,
    can('records.view') ? navLink('#/patients', 'Patients', current) : null,
    can('people.view') ? navLink('#/caregivers', 'Caregivers', current) : null,
    can('people.view') ? navLink('#/roles', 'Roles & permissions', current) : null,
    user && user.role === 'admin' ? navLink('#/companies', 'Companies', current) : null,
    user && user.role === 'admin' ? navLink('#/branding', 'CareCircle logo', current) : null,
    user && user.role !== 'admin' && can('company.settings') ? navLink('#/company', 'Company settings', current) : null,
    can('audit.view') ? navLink('#/access-log', 'Access log', current) : null);
  const signOut = h('button', {
    class: 'text-left text-sm text-muted underline-offset-2 hover:text-ink hover:underline',
    onclick: async () => {
      try { await api('/auth/sign-out', { method: 'POST', retry: false }); } catch { /* already ended */ }
      session.clear();
      go('#/sign-in', 'You are signed out.');
    },
  }, 'Sign out');

  return h('div', { class: 'min-h-screen md:grid md:grid-cols-[15rem_1fr]' },
    h('aside', { class: 'border-b border-rule bg-paper px-4 py-4 md:sticky md:top-0 md:h-screen md:border-b-0 md:border-r md:py-8' },
      h('div', { class: 'px-3' }, brandLogo()),
      s && s.company ? h('div', { class: 'mt-4 flex items-center gap-3 rounded-md border border-rule bg-white px-3 py-2' },
        s.companyLogo
          ? h('img', { src: photoSrc(s.companyLogo), alt: '', class: 'h-9 w-9 shrink-0 rounded object-contain' })
          : h('span', { 'aria-hidden': 'true', class: 'grid h-9 w-9 shrink-0 place-items-center rounded bg-sage-soft font-bold text-sage-dark' }, s.company.trim()[0].toUpperCase()),
        h('span', { class: 'min-w-0 text-sm font-bold leading-tight' }, s.company)) : null,
      h('div', { class: 'mt-4 md:mt-6' }, nav),
      user ? h('div', { class: 'mt-4 border-t border-rule px-3 pt-4 md:absolute md:bottom-8 md:w-[13rem]' },
        h('p', { class: 'font-bold' }, user.name),
        h('p', { class: 'text-sm text-muted' }, user.role === 'admin' ? 'Administrator, all companies' : (s.roleName || 'Supervisor')),
        h('div', { class: 'mt-2' }, signOut)) : null),
    h('main', { id: 'main', tabindex: '-1', class: 'mx-auto w-full min-w-0 max-w-6xl px-4 py-8 md:px-10' }, content));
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
  if (branding) {
    return h('img', { src: photoSrc(branding.logo.uri), alt: branding.appName, class: 'h-7 w-auto max-w-[12rem] object-contain object-left' });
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
        h('label', { for: `brand-${kind}`, class: `${buttonClass} cursor-pointer` }, 'Upload new'), input,
        item.custom ? h('button', { class: 'text-missed underline underline-offset-2', onclick: async () => {
          try {
            await api(`/admin/branding/${kind}`, { method: 'DELETE' });
            toast(`${title}: back to the built-in image.`);
            render();
          } catch (err) { msg.textContent = err.message; }
        } }, 'Use the built-in one') : null),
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
  box.append(ring(24, '#2E6A5C'), ring(40, '#7FB5A6'), clip, ring(24, '#2E6A5C', { 'clip-path': 'url(#brand-top)' }));
  return box;
}

function pageTitle(text, ...after) {
  return h('header', { class: 'mb-8 flex flex-wrap items-end justify-between gap-4' },
    h('h1', { class: 'text-3xl font-bold tracking-tight' }, text), ...after);
}

const inputClass = 'rounded-md border border-rule bg-white px-3 py-2 text-ink';
const buttonClass = 'rounded-md border border-rule bg-white px-3 py-2 font-bold hover:border-sage hover:text-sage-dark';
const primaryClass = 'rounded-md bg-sage px-4 py-2 font-bold text-white hover:bg-sage-dark';

/** What the signed-in person may do (from /admin/me). The API checks again on every request. */
function can(code) {
  const s = session.get();
  return Boolean(s && s.permissions && s.permissions.includes(code));
}

const KIND_NAME = { patient: 'Patient', caregiver: 'Caregiver', supervisor: 'Supervisor', admin: 'Admin', pending: 'Waiting' };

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

function signInPage(notice) {
  const email = h('input', { id: 'email', type: 'email', required: true, autocomplete: 'username', class: `${inputClass} w-full` });
  const password = h('input', { id: 'password', type: 'password', required: true, autocomplete: 'current-password', class: `${inputClass} w-full` });
  const message = h('p', { role: 'alert', class: 'min-h-[1.5rem] text-sm text-missed' });
  const submit = h('button', { type: 'submit', class: 'w-full rounded-md bg-sage px-4 py-2.5 font-bold text-white hover:bg-sage-dark' }, 'Sign in');

  const form = h('form', {
    class: 'mt-8 space-y-4', novalidate: true,
    onsubmit: async (event) => {
      event.preventDefault();
      message.textContent = '';
      if (!email.value || !password.value) { message.textContent = 'Enter your email and password.'; return; }
      submit.disabled = true;
      submit.textContent = 'Signing in…';
      try {
        const res = await fetch(`${API}/auth/sign-in`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: email.value, password: password.value }),
        });
        const body = await res.json().catch(() => null);
        if (!res.ok) throw new ApiError(res.status, body);
        if (!['admin', 'supervisor'].includes(body.user.role)) {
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
        submit.textContent = 'Sign in';
      }
    },
  },
  h('div', { class: 'space-y-1' }, h('label', { for: 'email', class: 'font-bold' }, 'Email'), email),
  h('div', { class: 'space-y-1' }, h('label', { for: 'password', class: 'font-bold' }, 'Password'), password),
  message, submit);

  return h('main', { id: 'main', class: 'grid min-h-screen place-items-center px-4' },
    h('div', { class: 'w-full max-w-sm' },
      brandLogo(),
      h('h1', { class: 'mt-8 text-3xl font-bold tracking-tight' }, 'Sign in to the admin panel'),
      h('p', { class: 'mt-2 text-muted' }, 'For supervisors and administrators. Every patient record you open is recorded in the access log.'),
      notice ? h('p', { role: 'status', class: 'mt-6 rounded-md bg-sage-soft px-4 py-3 text-sage-dark' }, notice) : null,
      form));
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

  const figure = (n, label) => h('div', {},
    h('dd', { class: 'text-3xl font-bold' }, n), h('dt', { class: 'text-muted' }, label));

  const waiting = can('people.view') ? (await api('/admin/users?role=pending&pageSize=1')).total : 0;
  const missedTasks = can('tasks.view')
    ? (await api('/admin/today')).reduce((n, d) => n + d.counts.missed, 0) : 0;
  root.replaceChildren(shell('#/overview', [
    missedTasks ? h('a', { href: '#/today?show=attention', class: 'mb-3 flex items-center justify-between gap-4 rounded-md border border-missed/40 bg-missed/5 px-4 py-3 text-missed hover:bg-missed/10' },
      h('span', { class: 'font-bold' }, `${missedTasks} care ${missedTasks === 1 ? 'task was' : 'tasks were'} missed today`),
      h('span', { class: 'underline underline-offset-2' }, 'Open Today')) : null,
    waiting ? h('a', { href: '#/people?role=pending', class: 'mb-6 flex items-center justify-between gap-4 rounded-md border border-due/40 bg-due/10 px-4 py-3 text-due hover:bg-due/15' },
      h('span', { class: 'font-bold' }, `${waiting} ${waiting === 1 ? 'person is' : 'people are'} waiting for a role`),
      h('span', { class: 'underline underline-offset-2' }, 'Assign roles')) : null,
    pageTitle(data.company ? data.company.name : 'All companies',
      h('p', { class: 'text-muted' }, `Times shown in ${TZ}`)),
    h('section', { class: 'grid gap-10 border-b border-rule pb-10 md:grid-cols-[auto_1fr] md:items-center' },
      ring(data.adherenceLast7Days, 196),
      h('div', {},
        h('h2', { class: 'text-xl font-bold' }, "Today's doses"),
        h('p', { class: 'mt-1 text-muted' }, t.total ? `${t.total} scheduled for ${data.company ? 'your company\'s' : 'all'} patients.` : 'No doses are scheduled today.'),
        h('div', { class: 'mt-5' }, bar),
        h('ul', { class: 'mt-4 flex flex-wrap gap-x-6 gap-y-2' },
          parts.map(([k, n]) => h('li', {}, h('span', { class: `font-bold ${STATUS_CLASS[k]}` }, n), ' ', STATUS_LABEL[k].toLowerCase()))),
        t.missed ? h('p', { class: 'mt-4' }, h('a', { href: '#/patients', class: 'text-sage-dark underline underline-offset-2' },
          'Find the patients with missed doses')) : null)),
    h('dl', { class: 'grid grid-cols-2 gap-8 pt-10 md:grid-cols-4' },
      figure(data.patients, 'active patients'),
      figure(data.caregivers, 'active caregivers'),
      figure(data.activeLinks, 'caregiver links'),
      figure(data.entriesLast7Days, 'records written this week')),
  ]));
}

const PEOPLE_TABS = [['', 'Everyone'], ['pending', 'Waiting for a role'], ['patient', 'Patients'],
  ['caregiver', 'Caregivers'], ['supervisor', 'Supervisors']];

async function peoplePage(root, { role, title, route }) {
  const params = new URLSearchParams(location.hash.split('?')[1] || '');
  const state = { q: params.get('q') || '', page: Number(params.get('page')) || 1, role: role || params.get('role') || '' };
  const me = session.get().user;

  const search = h('input', { type: 'search', value: state.q, placeholder: 'Search by name or email',
    'aria-label': 'Search by name or email', class: `${inputClass} w-full sm:w-80` });
  const form = h('form', { role: 'search', class: 'flex flex-wrap gap-3',
    onsubmit: (e) => { e.preventDefault(); go(`${route}${query({ q: search.value.trim(), role: role ? '' : state.role })}`); } },
  search, h('button', { class: buttonClass }, 'Search'));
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
  const addButton = can('people.create') ? h('button', { class: primaryClass, onclick: () => addPersonDialog(roles) }, 'Add person') : null;

  root.replaceChildren(shell(route, [pageTitle(title, addButton), tabs, form, tableHost]));

  try {
    const companies = me.role === 'admin' ? await api('/admin/organizations') : [];
    const data = await api(`/admin/users${query({ role: state.role, q: state.q, page: state.page, pageSize: 25 })}`);
    if (!data.items.length) {
      tableHost.replaceChildren(h('p', { class: 'py-10 text-muted' },
        state.q ? `No one matches "${state.q}". Check the spelling or search by email.`
          : state.role === 'pending' ? 'Nobody is waiting for a role.' : 'No one here yet.'));
      return;
    }
    const assignable = roles.filter((r) => r.kind !== 'admin' || me.role === 'admin');
    const rows = data.items.map((u) => {
      const self = u.id === me.id;
      const roleCell = can('roles.assign') && !self && (u.role !== 'admin' || me.role === 'admin')
        ? h('div', { class: 'flex flex-col gap-1' }, roleSelect(u, assignable, render),
          u.role === 'pending' && u.requestedRole ? h('span', { class: 'text-xs text-due' }, `Asked for: ${u.requestedRole}`) : null)
        : roleBadge(u);
      let companyCell = null;
      if (me.role === 'admin') {
        companyCell = u.company ? u.company.name : h('span', { class: 'text-muted' }, u.role === 'admin' ? 'All' : 'None');
        if (u.role !== 'admin') {
          const select = h('select', { 'aria-label': `Company for ${u.name}`, class: `${inputClass} py-1 text-sm` },
            u.role === 'supervisor' ? null : h('option', { value: '' }, 'No company'),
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
      const actions = h('div', { class: 'flex items-center gap-3 text-sm' },
        can('people.edit') ? h('a', { href: `#/people/${u.id}?edit=1`, class: 'underline underline-offset-2 hover:text-sage-dark' }, 'Edit') : null,
        can('people.deactivate') && !self && u.isActive ? h('button', {
          class: 'text-missed underline underline-offset-2',
          onclick: () => deletePerson(u),
        }, 'Delete') : null);
      return h('tr', { class: 'border-t border-rule align-middle' },
        h('td', { class: 'py-3 pr-4' }, h('div', { class: 'flex items-center gap-3' }, avatar(u),
          h('div', {}, nameLink(u, role), self ? h('span', { class: 'ml-2 text-xs text-muted' }, '(you)') : null))),
        h('td', { class: 'py-3 pr-4 text-muted' }, u.email),
        h('td', { class: 'py-3 pr-4' }, roleCell),
        me.role === 'admin' ? h('td', { class: 'py-3 pr-4' }, companyCell) : null,
        h('td', { class: 'py-3 pr-4' }, statusCell),
        h('td', { class: 'py-3 pr-4 text-muted whitespace-nowrap' }, fmtDate(u.createdAt.slice(0, 10))),
        h('td', { class: 'py-3 pr-4' }, h('a', { href: `#/people/${u.id}`, class: 'font-bold text-sage-dark underline-offset-2 hover:underline' }, 'Profile')),
        h('td', { class: 'py-3' }, actions));
    });
    const head = ['Name', 'Email', 'Role', me.role === 'admin' ? 'Company' : null, 'Account', 'Joined', 'Profile', '']
      .filter((x) => x !== null);
    tableHost.replaceChildren(
      h('div', { class: 'overflow-x-auto' }, h('table', { class: 'w-full text-left' },
        h('thead', {}, h('tr', { class: 'text-sm text-muted' }, head.map((c) => h('th', { scope: 'col', class: 'pb-2 pr-4 font-normal' }, c)))),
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
    roles.filter((r) => r.kind !== 'admin' || me.role === 'admin').map((r) => h('option', { value: r.id }, r.name))) : null;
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
          roleId: role && role.value ? role.value : null } });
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
const CHANGE_LABEL = { created: 'Account created', role: 'Role changed', permissions: 'Extra permissions changed',
  active: 'Account turned on/off', details: 'Details edited', photo: 'Photo changed', company: 'Company changed' };

const FIELD_LABEL = { name: 'name', phone: 'phone', date_of_birth: 'date of birth', address: 'address',
  emergency_contact_name: 'emergency contact', emergency_contact_phone: 'emergency contact phone', notes: 'notes' };

function describeChange(c, catalog) {
  const a = c.after || {}; const b = c.before || {};
  const permName = (code) => { const p = (catalog || []).find((x) => x.code === code); return p ? p.description : code; };
  if (c.change === 'role') return `${(b.role && b.role.name) || 'Waiting'} to ${(a.role && a.role.name) || '?'}`;
  if (c.change === 'active') return a.isActive ? 'Turned on' : 'Turned off';
  if (c.change === 'permissions') return (a.extra || []).length ? `Now: ${a.extra.map(permName).join(', ')}` : 'All extra permissions removed';
  if (c.change === 'details') return Object.keys(a).map((k) => `${FIELD_LABEL[k] || k}: ${b[k] ?? '—'} to ${a[k] ?? '—'}`).join('; ');
  if (c.change === 'created') return `${a.name}, ${a.role}`;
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
  const photoControls = can('people.edit') ? h('div', { class: 'mt-3 flex gap-3 text-sm' },
    h('label', { for: 'photo-file', class: 'cursor-pointer underline underline-offset-2 hover:text-sage-dark' }, u.photoUri ? 'Change photo' : 'Add photo'),
    fileInput,
    u.photoUri ? h('button', { class: 'text-missed underline underline-offset-2', onclick: async () => {
      try { await api(`/admin/users/${u.id}/photo`, { method: 'DELETE' }); toast('Photo removed.'); reload(); } catch (err) { toast(err.message); }
    } }, 'Remove') : null) : null;

  // Details
  const inputs = {};
  const detailRows = [['name', 'Full name', 'text'], ...PROFILE_FIELDS].map(([key, label, type]) => {
    const value = key === 'name' ? u.name : (p[key] || '');
    if (!editing || !can('people.edit')) return fact(label, value || '—');
    inputs[key] = h('input', { id: `f-${key}`, type, value, class: `${inputClass} w-full`, maxlength: key === 'address' ? 300 : 100 });
    return h('div', { class: 'flex flex-col gap-1' }, h('label', { for: `f-${key}`, class: 'text-sm text-muted' }, label), inputs[key]);
  });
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
    try {
      await api(`/admin/users/${u.id}`, { method: 'PATCH', body });
      toast('Details saved.');
      go(`#/people/${u.id}`);
    } catch (err) { detailMsg.textContent = Object.entries(err.fields || {}).map(([k, v]) => `${k}: ${v}`).join(' ') || err.message; }
  } },
  h(editing ? 'div' : 'dl', { class: 'grid gap-x-10 gap-y-4 sm:grid-cols-2' }, detailRows, notes),
  editing ? h('div', { class: 'mt-4 flex items-center gap-3' }, h('button', { class: primaryClass }, 'Save details'),
    h('a', { href: `#/people/${u.id}`, class: 'underline underline-offset-2' }, 'Cancel'), detailMsg) : null);

  // Role
  const assignable = roles.filter((r) => r.kind !== 'admin' || me.role === 'admin');
  const roleBlock = h('section', { class: 'mt-10' },
    h('h2', { class: 'border-b border-rule pb-3 text-xl font-bold' }, 'Role'),
    h('div', { class: 'mt-4 flex flex-wrap items-center gap-4' },
      can('roles.assign') && !self && (u.role !== 'admin' || me.role === 'admin') ? roleSelect(u, assignable, reload) : roleBadge(u),
      u.role === 'pending' && u.requestedRole ? h('span', { class: 'text-due' }, `Asked for: ${u.requestedRole}`) : null,
      self ? h('span', { class: 'text-sm text-muted' }, 'You cannot change your own role.') : null),
    p.activeLinks ? h('p', { class: 'mt-2 text-sm text-muted' }, `${p.activeLinks} active care link${p.activeLinks === 1 ? '' : 's'}. Changing between patient and caregiver ends them.`) : null);

  // Permissions
  const fromRole = new Set(p.rolePermissions);
  const extra = new Set(p.extraPermissions);
  const canGrant = can('permissions.grant') && !self && u.role !== 'pending' && u.role !== 'admin';
  const boxes = {};
  const groups = [...new Set(catalog.map((c) => c.group))];
  const permMsg = h('p', { role: 'alert', class: 'text-sm text-missed' });
  const permForm = h('form', { class: 'mt-4', onsubmit: async (e) => {
    e.preventDefault();
    const chosen = Object.entries(boxes).filter(([code, el]) => el.checked && !fromRole.has(code)).map(([code]) => code);
    try {
      await api(`/admin/users/${u.id}/permissions`, { method: 'PUT', body: { permissions: chosen } });
      toast('Permissions saved.');
      reload();
    } catch (err) { permMsg.textContent = err.message; }
  } },
  groups.map((group) => h('fieldset', { class: 'mb-4' },
    h('legend', { class: 'mb-2 font-bold' }, group),
    h('div', { class: 'grid gap-2 sm:grid-cols-2' }, catalog.filter((c) => c.group === group).map((c) => {
      const inRole = fromRole.has(c.code);
      const notForKind = c.group === 'Admin panel' && (u.role === 'patient' || u.role === 'caregiver');
      const box = h('input', { type: 'checkbox', id: `perm-${c.code}`, class: 'mt-1 h-4 w-4 accent-[#2E6A5C]',
        checked: inRole || extra.has(c.code) ? true : null, disabled: inRole || !canGrant || notForKind ? true : null });
      boxes[c.code] = box;
      return h('label', { for: `perm-${c.code}`, class: 'flex items-start gap-2' }, box,
        h('span', {}, c.description,
          inRole ? h('span', { class: 'ml-1 text-xs text-muted' }, `(from ${u.roleName || 'role'})`)
            : extra.has(c.code) ? h('span', { class: 'ml-1 text-xs font-bold text-sage-dark' }, '(extra)') : null));
    })))),
  canGrant ? h('div', { class: 'flex items-center gap-3' }, h('button', { class: primaryClass }, 'Save permissions'), permMsg) : null);
  const permBlock = h('section', { class: 'mt-10' },
    h('h2', { class: 'border-b border-rule pb-3 text-xl font-bold' }, 'Permissions'),
    h('p', { class: 'mt-3 max-w-prose text-sm text-muted' }, u.role === 'pending'
      ? 'Give this person a role first.'
      : self ? 'You cannot change your own permissions.'
        : `Greyed-out boxes come from the ${u.roleName || ''} role (change them on Roles & permissions). Tick others to give only this person extra permissions.`),
    permForm);

  // History
  const history = h('section', { class: 'mt-10' },
    h('h2', { class: 'border-b border-rule pb-3 text-xl font-bold' }, 'History'),
    p.history.length ? h('ol', { class: 'divide-y divide-rule' }, p.history.map((c) => h('li', { class: 'flex flex-wrap justify-between gap-2 py-3' },
      h('span', {}, h('span', { class: 'font-bold' }, CHANGE_LABEL[c.change] || c.change), ' ', h('span', { class: 'text-muted' }, describeChange(c, catalog))),
      h('span', { class: 'text-sm text-muted' }, `${fmtDateTime(c.at)}${c.by ? `, by ${c.by.name}` : ''}`))))
      : h('p', { class: 'py-4 text-muted' }, 'No changes yet.'));

  const links = h('p', { class: 'mt-4 flex flex-wrap gap-4 text-sm' },
    u.role === 'patient' && can('records.view') ? h('a', { href: `#/patients/${u.id}`, class: 'text-sage-dark underline underline-offset-2' }, 'Open health records') : null,
    u.role === 'caregiver' ? h('a', { href: `#/caregivers/${u.id}`, class: 'text-sage-dark underline underline-offset-2' }, 'Patients they look after') : null,
    can('people.edit') && !editing ? h('a', { href: `#/people/${u.id}?edit=1`, class: 'underline underline-offset-2' }, 'Edit details') : null,
    can('people.deactivate') && !self && u.isActive ? h('button', { class: 'text-missed underline underline-offset-2',
      onclick: () => deletePerson(u, reload) }, 'Delete account') : null);

  root.replaceChildren(shell('#/people', [
    h('p', { class: 'mb-4' }, h('a', { href: '#/people', class: 'text-muted underline-offset-2 hover:underline' }, 'All people')),
    h('header', { class: 'flex flex-wrap items-start gap-6' },
      h('div', {}, avatar(u, 'h-28 w-28 text-3xl'), photoControls),
      h('div', { class: 'min-w-0 flex-1' },
        h('h1', { class: 'text-3xl font-bold tracking-tight' }, u.name),
        h('p', { class: 'mt-1 text-muted' }, u.email),
        h('div', { class: 'mt-3 flex flex-wrap items-center gap-4' }, roleBadge(u),
          can('people.deactivate') && !self ? accessSwitch(u) : h('span', {}, u.isActive ? 'Active' : 'Turned off'),
          u.company ? h('span', { class: 'text-muted' }, u.company.name) : null),
        links)),
    h('section', { class: 'mt-10' }, h('h2', { class: 'border-b border-rule pb-3 text-xl font-bold' }, 'Details'), detailsForm),
    roleBlock, permBlock, history]));
  if (editing && inputs.name) inputs.name.focus();
}

async function rolesPage(root) {
  const [roles, catalog] = await Promise.all([api('/admin/roles'), api('/admin/permissions')]);
  const me = session.get();
  const editable = (r) => can('roles.manage') && r.kind !== 'admin' && r.id !== me.user.roleId;
  const state = Object.fromEntries(roles.map((r) => [r.id, new Set(r.permissions)]));
  const dirty = new Set();
  const saveBar = h('div', { class: 'sticky bottom-0 mt-4 hidden items-center gap-3 border-t border-rule bg-paper py-3' });
  const refreshBar = () => {
    saveBar.classList.toggle('hidden', !dirty.size);
    saveBar.classList.toggle('flex', Boolean(dirty.size));
    saveBar.replaceChildren(
      h('span', {}, `Unsaved changes to ${[...dirty].map((id) => roles.find((r) => r.id === id).name).join(', ')}`),
      h('button', { class: primaryClass, onclick: async () => {
        try {
          for (const id of dirty) await api(`/admin/roles/${id}`, { method: 'PATCH', body: { permissions: [...state[id]] } });
          toast('Permissions saved. They apply at once to everyone with these roles.');
          render();
        } catch (err) { toast(err.message); }
      } }, 'Save changes'),
      h('button', { class: buttonClass, onclick: () => render() }, 'Undo'));
  };

  const groups = [...new Set(catalog.map((c) => c.group))];
  const table = h('div', { class: 'overflow-x-auto' }, h('table', { class: 'w-full text-left' },
    h('thead', {}, h('tr', { class: 'align-bottom text-sm' },
      h('th', { scope: 'col', class: 'pb-3 pr-4 font-normal text-muted' }, 'Permission'),
      roles.map((r) => h('th', { scope: 'col', class: 'px-2 pb-3 text-center' },
        h('div', { class: 'font-bold' }, r.name),
        h('div', { class: 'text-xs font-normal text-muted' }, `${KIND_NAME[r.kind]}, ${r.people} ${r.people === 1 ? 'person' : 'people'}`),
        !r.isSystem && can('roles.manage') ? h('button', { class: 'mt-1 text-xs text-missed underline underline-offset-2',
          onclick: async () => {
            const ok = await confirmAction(`Delete the ${r.name} role?`, r.people ? 'People still have this role. Give them another role first.' : 'This cannot be undone.', 'Delete role');
            if (!ok) return;
            try { await api(`/admin/roles/${r.id}`, { method: 'DELETE' }); toast(`${r.name} deleted.`); render(); } catch (err) { toast(err.message); }
          } }, 'Delete') : null)))),
    groups.map((group) => h('tbody', {},
      h('tr', {}, h('th', { scope: 'rowgroup', colspan: roles.length + 1, class: 'pt-5 pb-2 font-bold' }, group)),
      catalog.filter((c) => c.group === group).map((c) => h('tr', { class: 'border-t border-rule' },
        h('th', { scope: 'row', class: 'py-2 pr-4 font-normal' }, c.description),
        roles.map((r) => {
          const notForKind = c.group === 'Admin panel' && (r.kind === 'patient' || r.kind === 'caregiver');
          const box = h('input', { type: 'checkbox', 'aria-label': `${r.name}: ${c.description}`, class: 'h-4 w-4 accent-[#2E6A5C]',
            title: notForKind ? 'Only supervisor roles can use the admin panel' : null,
            checked: state[r.id].has(c.code) ? true : null, disabled: editable(r) && !notForKind ? null : true });
          box.addEventListener('change', () => {
            if (box.checked) state[r.id].add(c.code); else state[r.id].delete(c.code);
            dirty.add(r.id);
            refreshBar();
          });
          return h('td', { class: 'px-2 py-2 text-center' }, box);
        })))))));

  // New role
  const name = h('input', { id: 'role-name', maxlength: 60, class: inputClass, placeholder: 'e.g. Night nurse' });
  const kind = h('select', { id: 'role-kind', class: inputClass },
    [['caregiver', 'Caregiver'], ['patient', 'Patient'], ['supervisor', 'Supervisor (admin panel)']].map(([v, l]) => h('option', { value: v }, l)));
  const copy = h('select', { id: 'role-copy', class: inputClass },
    h('option', { value: '' }, 'Start empty'), roles.filter((r) => r.kind !== 'admin').map((r) => h('option', { value: r.id }, `Copy ${r.name}`)));
  const msg = h('p', { role: 'alert', class: 'text-sm text-missed' });
  const createForm = can('roles.manage') ? h('form', { class: 'mt-10 border-t border-rule pt-6', novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    if (!name.value.trim()) { msg.textContent = 'Give the role a name.'; return; }
    const source = roles.find((r) => r.id === copy.value);
    try {
      await api('/admin/roles', { method: 'POST', body: { name: name.value.trim(), kind: kind.value,
        permissions: source ? source.permissions : (kind.value === 'supervisor' ? ['panel.access'] : []) } });
      toast(`${name.value.trim()} role created. Tick its permissions in the table.`);
      render();
    } catch (err) { msg.textContent = Object.values(err.fields || {})[0] || err.message; }
  } },
  h('h2', { class: 'text-xl font-bold' }, 'New role'),
  h('p', { class: 'mt-1 max-w-prose text-sm text-muted' }, 'The kind decides how the app treats people with this role (patients get reminders; caregivers look after patients; supervisors use this panel). The permissions decide what they may do.'),
  h('div', { class: 'mt-4 flex flex-wrap items-end gap-3' },
    h('div', { class: 'flex flex-col gap-1' }, h('label', { for: 'role-name', class: 'text-sm text-muted' }, 'Name'), name),
    h('div', { class: 'flex flex-col gap-1' }, h('label', { for: 'role-kind', class: 'text-sm text-muted' }, 'Kind'), kind),
    h('div', { class: 'flex flex-col gap-1' }, h('label', { for: 'role-copy', class: 'text-sm text-muted' }, 'Permissions'), copy),
    h('button', { class: primaryClass }, 'Create role')), msg) : null;

  root.replaceChildren(shell('#/roles', [
    pageTitle('Roles & permissions'),
    h('p', { class: 'max-w-prose text-muted' }, can('roles.manage')
      ? 'Tick what each role may do. Changes apply to everyone with that role. Your own role is locked so you cannot change your own permissions.'
      : 'What each role may do.'),
    h('div', { class: 'mt-6' }, table), saveBar, createForm]));
}

async function caregiverPage(root, caregiverId) {
  const data = await api(`/admin/caregivers/${encodeURIComponent(caregiverId)}`);
  const c = data.caregiver;
  const list = data.patients.length ? h('div', { class: 'overflow-x-auto' }, h('table', { class: 'w-full text-left' },
    h('thead', {}, h('tr', { class: 'text-sm text-muted' }, ['Patient', 'Email', 'Looking after them since', 'Doses confirmed, 7 days']
      .map((t) => h('th', { scope: 'col', class: 'pb-2 pr-4 font-normal' }, t)))),
    h('tbody', {}, data.patients.map((p) => h('tr', { class: 'border-t border-rule' },
      h('td', { class: 'py-3 pr-4' }, h('a', { href: `#/patients/${p.id}`, class: 'font-bold text-sage-dark underline-offset-2 hover:underline' }, p.name)),
      h('td', { class: 'py-3 pr-4 text-muted' }, p.email),
      h('td', { class: 'py-3 pr-4' }, p.linkedSince ? fmtDate(p.linkedSince.slice(0, 10)) : '—'),
      h('td', { class: 'py-3 pr-4 font-bold' }, pct(p.adherenceLast7Days)))))))
    : h('p', { class: 'py-6 text-muted' }, 'Not looking after any patients in this company yet.');

  root.replaceChildren(shell('#/caregivers', [
    h('p', { class: 'mb-4' }, h('a', { href: '#/caregivers', class: 'text-muted underline-offset-2 hover:underline' }, 'All caregivers')),
    h('h1', { class: 'text-3xl font-bold tracking-tight' }, c.name),
    h('dl', { class: 'mt-6 grid gap-x-10 gap-y-4 sm:grid-cols-2' },
      fact('Email', c.email),
      fact('Company', c.company ? c.company.name : 'None'),
      fact('Records written this week', String(data.entriesWrittenLast7Days)),
      fact('Account', accessSwitch(c))),
    h('h2', { class: 'mt-10 border-b border-rule pb-3 text-xl font-bold' }, `Patients (${data.patients.length})`),
    h('div', { class: 'mt-4' }, list),
    data.otherCompanyPatients ? h('p', { class: 'mt-4 text-sm text-muted' },
      `Also looks after ${data.otherCompanyPatients} patient${data.otherCompanyPatients === 1 ? '' : 's'} in another company (not shown).`) : null,
  ]));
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
        toast(`${created.name} created. Put people in it from All accounts.`);
        render();
      } catch (err) { message.textContent = (err.fields && err.fields.name) || err.message; }
    } },
  h('div', { class: 'flex flex-col gap-1' }, h('label', { for: 'company-name', class: 'text-sm text-muted' }, 'New company'), name),
  h('button', { class: buttonClass }, 'Create company'));

  const table = companies.length ? h('div', { class: 'overflow-x-auto' }, h('table', { class: 'w-full text-left' },
    h('thead', {}, h('tr', { class: 'text-sm text-muted' }, ['Company', 'Patients', 'Caregivers', 'Supervisors', 'Missed-dose alerts', 'Created']
      .map((t) => h('th', { scope: 'col', class: 'pb-2 pr-4 font-normal' }, t)))),
    h('tbody', {}, companies.map((c) => h('tr', { class: 'border-t border-rule' },
      h('td', { class: 'py-3 pr-4 font-bold' }, h('span', { class: 'flex items-center gap-3' },
        c.logoUri ? h('img', { src: photoSrc(c.logoUri), alt: '', class: 'h-8 w-8 rounded object-contain' })
          : h('span', { 'aria-hidden': 'true', class: 'h-8 w-8 rounded bg-sage-soft' }), c.name)),
      h('td', { class: 'py-3 pr-4' }, c.patients),
      h('td', { class: 'py-3 pr-4' }, c.caregivers),
      h('td', { class: 'py-3 pr-4' }, c.supervisors),
      h('td', { class: 'py-3 pr-4' }, `${alertTimes(c)} `,
        can('company.settings') ? h('a', { href: `#/company${query({ id: c.id })}`, class: 'text-sage-dark underline underline-offset-2' }, 'Change') : null),
      h('td', { class: 'py-3 pr-4 text-muted' }, fmtDate(c.createdAt.slice(0, 10))))))))
    : h('p', { class: 'py-6 text-muted' }, 'No companies yet. Create the first one above.');

  root.replaceChildren(shell('#/companies', [
    pageTitle('Companies'),
    h('p', { class: 'max-w-prose text-muted' }, "Each company's supervisors see only that company's patients and caregivers. Put people into a company from All accounts."),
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
    ? h('p', { class: 'mb-4' }, h('a', { href: '#/companies', class: 'text-muted underline-offset-2 hover:underline' }, 'All companies')) : null;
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
  can('company.settings') ? h('button', { class: primaryClass }, 'Save') : h('p', { class: 'text-muted' }, 'You can see these settings but not change them.'));
  if (!can('company.settings')) form.querySelectorAll('input').forEach((i) => { i.disabled = true; });

  root.replaceChildren(shell('#/company', [back, pageTitle(myRole() === 'admin' ? c.name : 'Company settings'),
    logoSection(c),
    h('h2', { class: 'mt-10 text-xl font-bold' }, 'Missed-dose alerts'),
    h('p', { class: 'mt-1 max-w-prose text-muted' },
      `When ${c.name} is told about a missed medicine dose. Applies to all of its patients, from the next check (within a minute).`),
    form]));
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
    : h('div', { class: 'grid h-24 w-24 place-items-center rounded-md border border-dashed border-rule text-sm text-muted' }, 'No logo');
  return h('section', { 'aria-labelledby': 'logo-title' },
    h('h2', { id: 'logo-title', class: 'text-xl font-bold' }, 'Logo'),
    h('p', { class: 'mt-1 max-w-prose text-muted' }, 'Shown to your supervisors in this panel and to your patients and caregivers in the app. PNG or JPEG, up to 2 MB; a square image works best.'),
    h('div', { class: 'mt-4 flex flex-wrap items-center gap-5' }, preview,
      editable ? h('div', { class: 'flex flex-wrap items-center gap-3' },
        h('label', { for: 'logo-file', class: `${buttonClass} cursor-pointer` }, c.logoUri ? 'Change logo' : 'Upload logo'), input,
        c.logoUri ? h('button', { class: 'text-missed underline underline-offset-2', onclick: async () => {
          try {
            await api(`/admin/organizations/${c.id}/logo`, { method: 'DELETE' });
            toast('Logo removed.');
            render();
          } catch (err) { msg.textContent = err.message; }
        } }, 'Remove') : null) : null),
    msg);
}

function clock(minutes) {
  const m = ((minutes % 1440) + 1440) % 1440;
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
}

async function patientPage(root, patientId, tab) {
  const detail = await api(`/admin/patients/${encodeURIComponent(patientId)}`);
  const p = detail.patient;
  const tabs = [['records', 'Records'], ['medicines', 'Medicines'], ['reminders', 'Reminders'], ['documents', 'Documents'],
    ...(can('tasks.view') ? [['plan', 'Care plan']] : [])];
  const body = h('section', { class: 'mt-6' }, loading());

  const tabNav = h('nav', { 'aria-label': 'Patient data', class: 'mt-10 flex gap-6 border-b border-rule' },
    tabs.map(([key, label]) => h('a', {
      href: `#/patients/${p.id}/${key}`, 'aria-current': tab === key ? 'page' : null,
      class: `-mb-px border-b-2 pb-3 ${tab === key ? 'border-sage font-bold text-sage-dark' : 'border-transparent text-muted hover:text-ink'}`,
    }, label)));

  const facts = h('dl', { class: 'grid gap-x-10 gap-y-4 sm:grid-cols-2' },
    fact('Email', p.email),
    fact('Time zone', p.timezone),
    fact('Caregivers', detail.caregivers.length ? detail.caregivers.map((c) => c.name).join(', ') : 'None linked'),
    fact('Medicines', detail.medicines.length
      ? detail.medicines.map((m) => `${m.name}${m.dosage ? ` (${m.dosage})` : ''} at ${m.times.join(', ')}${m.stoppedAt ? ` (stopped ${fmtDateTime(m.stoppedAt)})`
        : m.endDate ? ` (until ${fmtDate(m.endDate)})` : ''}`).join('; ')
      : 'None added'),
    fact('Records', String(detail.entriesTotal)),
    fact('Account', p.isActive ? 'Active' : 'Turned off'));

  root.replaceChildren(shell('#/patients', [
    h('p', { class: 'mb-4' }, h('a', { href: '#/patients', class: 'text-muted underline-offset-2 hover:underline' }, 'All patients')),
    h('div', { class: 'grid gap-8 md:grid-cols-[1fr_auto] md:items-start' },
      h('div', {}, h('h1', { class: 'text-3xl font-bold tracking-tight' }, p.name), h('div', { class: 'mt-6' }, facts)),
      ring(detail.adherenceLast7Days, 150)),
    tabNav, body]));

  try {
    if (tab === 'plan') await carePlanTab(body, p);
    else if (tab === 'medicines') await medicinesTab(body, p);
    else if (tab === 'reminders') await remindersTab(body, p);
    else if (tab === 'documents') await documentsTab(body, p);
    else await recordsTab(body, p);
  } catch (err) {
    if (err.status !== 401) body.replaceChildren(errorBox(err));
  }
}

function fact(label, value) {
  return h('div', {}, h('dt', { class: 'text-sm text-muted' }, label), h('dd', { class: 'mt-0.5' }, value));
}

function dateFilters(prefix, values, onApply, extra) {
  const from = h('input', { type: 'date', value: values.from || '', id: `${prefix}-from`, class: inputClass });
  const to = h('input', { type: 'date', value: values.to || '', id: `${prefix}-to`, class: inputClass });
  const form = h('form', { class: 'flex flex-wrap items-end gap-3', onsubmit: (e) => { e.preventDefault(); onApply({ from: from.value, to: to.value, ...(extra ? extra.read() : {}) }); } },
    extra ? extra.el : null,
    h('div', { class: 'flex flex-col gap-1' }, h('label', { for: `${prefix}-from`, class: 'text-sm text-muted' }, 'From'), from),
    h('div', { class: 'flex flex-col gap-1' }, h('label', { for: `${prefix}-to`, class: 'text-sm text-muted' }, 'To'), to),
    h('button', { class: buttonClass }, 'Apply'));
  return form;
}

function hashParams() {
  return Object.fromEntries(new URLSearchParams(location.hash.split('?')[1] || ''));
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
    onclick: () => download(`/admin/patients/${p.id}/entries.csv${params}`, 'records.csv') }, 'Export CSV');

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
    onclick: () => download(`/admin/patients/${p.id}/reminders.csv${params}`, 'reminders.csv') }, 'Export CSV');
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
        class: 'font-bold text-sage-dark underline underline-offset-2' }, 'Open') : null))))
    : h('p', { class: 'py-10 text-muted' }, 'No documents for this patient.'));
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
  const actions = h('div', { class: 'flex flex-wrap justify-end gap-3 text-sm' });
  if (can('tasks.complete')) {
    if (!c && t.status !== 'upcoming') {
      actions.append(
        h('button', { class: 'font-bold text-sage-dark underline underline-offset-2', onclick: async () => {
          try { await api(`/admin/tasks/${t.taskId}/complete`, { method: 'POST', body: { day } }); toast(`"${t.title}" marked as done.`); onChange(); }
          catch (err) { toast(err.message); }
        } }, 'Mark done'),
        h('button', { class: 'underline underline-offset-2', onclick: () => skipDialog(t, onChange, day) }, 'Skip'));
    } else if (!c && t.status === 'upcoming') {
      actions.append(h('button', { class: 'text-muted underline underline-offset-2', onclick: async () => {
        try { await api(`/admin/tasks/${t.taskId}/complete`, { method: 'POST', body: { day } }); toast(`"${t.title}" marked as done.`); onChange(); }
        catch (err) { toast(err.message); }
      } }, 'Mark done early'));
    } else if (c && c.doneBy.id === me.id && Date.now() - new Date(c.doneAt).getTime() < 24 * 3600 * 1000) {
      actions.append(h('button', { class: 'text-muted underline underline-offset-2', onclick: async () => {
        try { await api(`/admin/tasks/${t.taskId}/complete?day=${day}`, { method: 'DELETE' }); toast('Undone.'); onChange(); }
        catch (err) { toast(err.message); }
      } }, 'Undo'));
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
      h('button', { class: 'underline underline-offset-2', onclick: () => host.replaceChildren(dosageForm(m, () => medicinesTab(host, p))) }, 'Change dosage'),
      h('button', { class: 'text-missed underline underline-offset-2', onclick: async () => {
        const ok = await confirmAction(`Stop ${m.name}?`, 'No more reminders from now. Past doses and what was taken are kept.', 'Stop medicine');
        if (!ok) return;
        try { await api(`/admin/medicines/${m.id}`, { method: 'DELETE' }); toast(`${m.name} stopped.`); medicinesTab(host, p); } catch (err) { toast(err.message); }
      } }, 'Stop')) : null)))
    : h('p', { class: 'py-6 text-muted' }, 'No medicines added yet.');
  host.replaceChildren(
    h('div', { class: 'flex flex-wrap items-center justify-between gap-3' },
      h('p', { class: 'max-w-prose text-muted' }, 'The patient is reminded at each time and confirms in the app. Medicines are added by supervisors here, or by linked caregivers in the app.'),
      editable ? h('button', { class: primaryClass, onclick: () => host.replaceChildren(medicineForm(p, () => medicinesTab(host, p))) }, 'Add medicine') : null),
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
      h('button', { class: 'underline underline-offset-2', onclick: () => host.replaceChildren(taskForm(p, t, () => carePlanTab(host, p))) }, 'Change'),
      h('button', { class: 'text-missed underline underline-offset-2', onclick: async () => {
        const ok = await confirmAction(`Remove "${t.title}" from the plan?`, 'It stops from now. Past days and what was done are kept.', 'Remove task');
        if (!ok) return;
        try { await api(`/admin/tasks/${t.id}`, { method: 'DELETE' }); toast(`"${t.title}" removed.`); carePlanTab(host, p); } catch (err) { toast(err.message); }
      } }, 'Remove')) : null)))
    : h('p', { class: 'py-6 text-muted' }, 'No care tasks planned yet.');
  host.replaceChildren(
    h('div', { class: 'flex flex-wrap items-center justify-between gap-3' },
      h('p', { class: 'text-muted' }, 'What should be done for this client, and when. Caregivers tick these off in the app.'),
      editable ? h('button', { class: primaryClass, onclick: () => host.replaceChildren(taskForm(p, null, () => carePlanTab(host, p))) }, 'Add task') : null),
    h('div', { class: 'mt-4' }, list),
    h('p', { class: 'mt-4' }, h('a', { href: '#/today', class: 'text-sage-dark underline underline-offset-2' }, "See today's progress")));
}

function taskForm(p, task, done) {
  const title = h('input', { id: 't-title', maxlength: 100, value: task ? task.title : '', class: `${inputClass} w-full` });
  const time = h('input', { id: 't-time', type: 'time', value: task && task.time ? task.time : '', class: inputClass });
  const grace = h('select', { id: 't-grace', class: inputClass }, [15, 30, 60, 120, 240].map((m) => h('option', { value: m, selected: (task ? task.graceMinutes : 60) === m ? true : null }, `${m} minutes`)));
  const dayBoxes = DAY_NAMES.map((name, i) => {
    const box = h('input', { type: 'checkbox', id: `t-day-${i + 1}`, value: i + 1, class: 'h-4 w-4 accent-[#2E6A5C]', checked: !task || task.days.includes(i + 1) ? true : null });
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

async function render() {
  const root = document.getElementById('app');
  if (!branding) await loadBranding();
  const path = (location.hash.slice(1) || '/overview').split('?')[0];
  const signedIn = Boolean(session.get());

  if (path === '/sign-in' || !signedIn) {
    const notice = pendingNotice;
    pendingNotice = null;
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
  root.replaceChildren(shell(path, loading()));
  try {
    const profile = /^\/people\/([0-9a-f-]{36})$/i.exec(path);
    const patient = /^\/patients\/([0-9a-f-]{36})(?:\/(records|medicines|reminders|documents|plan))?$/i.exec(path);
    const caregiver = /^\/caregivers\/([0-9a-f-]{36})$/i.exec(path);
    if (path === '/overview') await overviewPage(root);
    else if (path === '/patients') await peoplePage(root, { role: 'patient', title: 'Patients', route: '#/patients' });
    else if (path === '/caregivers') await peoplePage(root, { role: 'caregiver', title: 'Caregivers', route: '#/caregivers' });
    else if (path === '/people' || path === '/accounts') await peoplePage(root, { title: 'People', route: '#/people' });
    else if (profile) await profilePage(root, profile[1]);
    else if (path === '/roles') await rolesPage(root);
    else if (path === '/today') await todayPage(root);
    else if (path === '/companies') await companiesPage(root);
    else if (path === '/company') await companySettingsPage(root);
    else if (path === '/branding') await brandingPage(root);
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
  const main = document.getElementById('main');
  if (main && document.activeElement === document.body) main.focus({ preventScroll: true });
}

window.addEventListener('hashchange', render);
render();
