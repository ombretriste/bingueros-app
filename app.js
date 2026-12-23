'use strict';

// BingAPP: los planes de tus cuadrillas. Todo lo que se sincroniza viaja cifrado (AES-GCM) con una
// clave derivada de la contraseña de cada cuadrilla; el servidor solo guarda bloques ilegibles.
const APP_VERSION = '0.6.1';
const track = (path) => { try { window.va?.('pageview', { path }); } catch (_) { /* sin analítica */ } };
const trackLabel = (label) => track(`/${String(label).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-')}`);

const GROUPS_KEY = 'bingapp:groups';   // [{ name, group, auth, key }]
const ACTIVE_KEY = 'bingapp:active';   // hash de la cuadrilla activa
const DISPLAY_KEY = 'bingapp:display';
const INSTALL_HINT_KEY = 'bingapp:installHint';
const PUSH_KEY = 'bingapp:push';       // { device, on, plans, chat, eve, day } (solo este dispositivo)
const API = 'api/sync';
const PUSH_API = 'api/push';
const ITERATIONS = 200000;
const CATEGORIES = ['cena', 'fiesta', 'concierto', 'viaje', 'deporte', 'cultura', 'escapada', 'otro'];
const EMOJIS = { cena: '🍽️', fiesta: '🎉', concierto: '🎵', viaje: '✈️', deporte: '⚽', cultura: '🎭', escapada: '🌄', otro: '✨' };
const CAT_NAMES = { cena: 'Cena', fiesta: 'Fiesta', concierto: 'Concierto', viaje: 'Viaje', deporte: 'Deporte', cultura: 'Cultura', escapada: 'Escapada', otro: 'Otro' };
const TITLE_IDEAS = {
  cena: ['Cena de cuadrilla', 'Pintxos', 'Cena en casa'], fiesta: ['Fiesta', 'Cumpleaños', 'Fin de año'],
  concierto: ['Concierto', 'Festival'], viaje: ['Viaje', 'Puente', 'Vacaciones'], deporte: ['Partido', 'Pádel', 'Ruta en bici'],
  cultura: ['Cine', 'Teatro', 'Exposición'], escapada: ['Escapada rural', 'Casa rural', 'Día de playa'], otro: ['Quedada', 'Café', 'Vermú'],
};
const COLORS = ['#ff5e62', '#ff9f0a', '#ffd60a', '#30d158', '#64d2ff', '#0a84ff', '#bf5af2', '#ff375f'];

const $ = (id) => document.getElementById(id);
const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
function localISO(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
const today = () => localISO();
const fmtDate = (d, opts = { weekday: 'short', day: 'numeric', month: 'short' }) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString('es-ES', opts) : 'Sin fecha');
const cap = (t) => (t ? t[0].toUpperCase() + t.slice(1) : t);
const fmtLong = (d) => cap(fmtDate(d, { weekday: 'long', day: 'numeric', month: 'long' }));
const daysUntil = (d) => Math.round((new Date(`${d}T12:00:00`) - new Date(`${today()}T12:00:00`)) / 864e5);
const read = (k, fallback) => { try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch (_) { return fallback; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (_) { return false; } };
const isTouch = matchMedia('(pointer: coarse)').matches;
function toast(s) {
  document.querySelector('.toast')?.remove();
  const el = document.createElement('div');
  el.className = 'toast';
  el.setAttribute('role', 'status');
  el.textContent = s;
  document.body.append(el);
  setTimeout(() => el.remove(), 3000);
}

const safeColor = (value) => (/^#[0-9a-f]{6}$/i.test(String(value || '')) ? value : '#ff5e62');
const safeEmoji = (value) => Array.from(String(value || '').trim()).slice(0, 8).join('');
const safeName = (value) => String(value || '').trim().slice(0, 40);
const safePhoto = (v) => (typeof v === 'string' && v.length < 90000 && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(v) ? v : '');
const initial = (name) => (Array.from(String(name || '?').trim())[0] || '?').toUpperCase();

// ---------- Iconos de línea ----------
const ICONS = {
  user: '<circle cx="12" cy="8.5" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/>',
  group: '<circle cx="9" cy="8" r="3"/><path d="M3.5 19v-1.2A4.8 4.8 0 0 1 8.3 13h1.4a4.8 4.8 0 0 1 4.8 4.8V19M16 5.5a3 3 0 0 1 0 5.8M16.5 13a4 4 0 0 1 4 4V19"/>',
  palette: '<path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.6-.9 1.2-1.8-.5-1-.1-2.2 1.1-2.2H17a4 4 0 0 0 4-4c0-5.5-4-10-9-10z"/><circle cx="7.5" cy="11" r="1.2"/><circle cx="10" cy="7" r="1.2"/><circle cx="15" cy="7.5" r="1.2"/>',
  save: '<path d="M12 4v11M7.5 11l4.5 4.5 4.5-4.5"/><path d="M4.5 16v2.5A1.5 1.5 0 0 0 6 20h12a1.5 1.5 0 0 0 1.5-1.5V16"/>',
  load: '<path d="M12 15.5V4.5M7.5 9L12 4.5 16.5 9"/><path d="M4.5 16v2.5A1.5 1.5 0 0 0 6 20h12a1.5 1.5 0 0 0 1.5-1.5V16"/>',
  logout: '<path d="M14 4.5H6.5A1.5 1.5 0 0 0 5 6v12a1.5 1.5 0 0 0 1.5 1.5H14"/><path d="M10 12h10M16.5 8.5 20 12l-3.5 3.5"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9.3a2.5 2.5 0 0 1 4.9.7c0 1.7-2.5 2.2-2.5 3.8"/><circle cx="12" cy="17" r=".6" fill="currentColor"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5"/><circle cx="12" cy="7.8" r=".6" fill="currentColor"/>',
  chevron: '<path d="M9 5l7 7-7 7"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-2.8 1.17V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-2.9-1.08l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 3.09 14H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.28-2.9l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 10 3.09V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 2.8 1.18l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 20.91 10H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  down: '<path d="M6 9l6 6 6-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  pin: '<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  note: '<path d="M6 3.5h9l3.5 3.5v13.5H6z"/><path d="M9 11h6M9 15h6"/>',
  vote: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.6.5 1.1 1.3 1.1 2.2h5c0-.9.5-1.7 1.1-2.2A6 6 0 0 0 12 3z"/>',
  chat: '<path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h8A2.5 2.5 0 0 1 17 6.5v5a2.5 2.5 0 0 1-2.5 2.5H9l-4 3v-3.2A2.5 2.5 0 0 1 4 11.5z"/>',
  wallet: '<rect x="3.5" y="6" width="17" height="13" rx="2.5"/><path d="M3.5 10h17M15.5 14.5h2"/>',
  share: '<path d="M12 3.5v11M8 7.5l4-4 4 4"/><path d="M7 10.5H6a1.5 1.5 0 0 0-1.5 1.5v7A1.5 1.5 0 0 0 6 20.5h12a1.5 1.5 0 0 0 1.5-1.5v-7a1.5 1.5 0 0 0-1.5-1.5h-1"/>',
  more: '<circle cx="12" cy="5.5" r="1.5" fill="currentColor"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/><circle cx="12" cy="18.5" r="1.5" fill="currentColor"/>',
  add: '<rect x="4" y="4" width="16" height="16" rx="3.5"/><path d="M12 8.5v7M8.5 12h7"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  trash: '<path d="M4.5 7h15M10 11v6M14 11v6"/><path d="M6.5 7l1 13h9l1-13M9.5 7V4.5h5V7"/>',
  camera: '<path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2.3l1.5-2h5.4l1.5 2h2.3A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z"/><circle cx="12" cy="12.5" r="3.5"/>',
  image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="9" cy="10" r="1.8"/><path d="M4 17l5-4.5 4 3.5 3-2.5 4.5 4"/>',
  file: '<path d="M7 3.5h7l4.5 4.5v12.5H7a1.5 1.5 0 0 1-1.5-1.5V5A1.5 1.5 0 0 1 7 3.5z"/><path d="M14 3.5V8h4.5"/>',
  expand: '<path d="M4.5 9V4.5H9M15 4.5h4.5V9M19.5 15v4.5H15M9 19.5H4.5V15"/>',
  shrink: '<path d="M9 4.5V9H4.5M19.5 9H15V4.5M15 19.5V15h4.5M4.5 15H9v4.5"/>',
  open: '<path d="M14 4.5h5.5V10M19.5 4.5 11 13"/><path d="M18 14v4.5A1.5 1.5 0 0 1 16.5 20h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  send: '<path d="M4.5 12 20 4.5 15 20l-3-6.5z"/><path d="M12 13.5 20 4.5"/>',
  swap: '<path d="M7 4.5 3.5 8 7 11.5M3.5 8h13M17 12.5l3.5 3.5-3.5 3.5M20.5 16h-13"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
  cloud: '<path d="M7 18.5h10a4 4 0 0 0 .5-8 5.5 5.5 0 0 0-10.6-1.2A4.6 4.6 0 0 0 7 18.5z"/>',
  ticket: '<path d="M4 7.5A1.5 1.5 0 0 1 5.5 6h13A1.5 1.5 0 0 1 20 7.5V10a2 2 0 0 0 0 4v2.5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 16.5V14a2 2 0 0 0 0-4z"/><path d="M9.5 6v12" stroke-dasharray="2 2.5"/>',
  sparkle: '<path d="M12 3.5l1.8 5 5 1.8-5 1.8-1.8 5-1.8-5-5-1.8 5-1.8z"/><path d="M18.5 15.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z"/>',
};
const icon = (name, size = 22) =>
  `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;

// Iconos de la barra de abajo: dibujo de línea con una parte rellena que se tiñe en la pestaña activa.
const TAB_ICONS = {
  planes: '<rect class="fill" x="3.5" y="5" width="17" height="15.5" rx="3.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/><path d="M12 12.4l1.1 2.2 2.4.3-1.8 1.6.5 2.4-2.2-1.2-2.2 1.2.5-2.4-1.8-1.6 2.4-.3z"/>',
  propuestas: '<path class="fill" d="M12 3a6 6 0 0 0-3.6 10.8c.6.5 1.1 1.3 1.1 2.2h5c0-.9.5-1.7 1.1-2.2A6 6 0 0 0 12 3z"/><path d="M9.5 18.5h5M10.5 21h3"/>',
  chat: '<path class="fill" d="M3.5 6.5A2.5 2.5 0 0 1 6 4h8.5A2.5 2.5 0 0 1 17 6.5v5a2.5 2.5 0 0 1-2.5 2.5H9l-4 3v-3.3a2.5 2.5 0 0 1-1.5-2.2z"/><path d="M17 9h1A2.5 2.5 0 0 1 20.5 11.5v4a2.5 2.5 0 0 1-1 2V20l-3-2h-4a2.5 2.5 0 0 1-2.2-1.4"/>',
  cuadrilla: '<circle class="fill" cx="12" cy="8.5" r="3.2"/><path class="fill" d="M6.5 19.5a5.5 5.5 0 0 1 11 0z"/><circle cx="5.5" cy="10.5" r="2.2"/><circle cx="18.5" cy="10.5" r="2.2"/><path d="M2.5 18a3.6 3.6 0 0 1 4.2-3.5M21.5 18a3.6 3.6 0 0 0-4.2-3.5"/>',
};
document.querySelectorAll('[data-ic]').forEach((el) => {
  el.innerHTML = `<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${TAB_ICONS[el.dataset.ic]}</svg>`;
});

// ---------- Cuadrillas (varias) y sus datos ----------
// Cada cuadrilla guarda sus datos por separado: bingapp:g:<16 primeros del hash>:<campo>.
const gk = (g, f) => `bingapp:g:${g.group.slice(0, 16)}:${f}`;

// Versión 0.2 y anteriores: una sola cuadrilla con claves sueltas. Se pasan al formato nuevo.
(function migrate() {
  const old = read('bingapp:session', null);
  if (!old?.group || read(GROUPS_KEY, null)) return;
  write(GROUPS_KEY, [{ name: old.name, group: old.group, auth: old.auth, key: old.key }]);
  const map = { 'bingapp:v1': 'data', 'bingapp:chat': 'chat', 'bingapp:chatSeq': 'chatSeq', 'bingapp:chatRead': 'chatRead', 'bingapp:chatQueue': 'queue', 'bingapp:meId': 'me' };
  for (const [from, to] of Object.entries(map)) {
    const v = localStorage.getItem(from);
    if (v !== null) localStorage.setItem(gk(old, to), v);
    localStorage.removeItem(from);
  }
  localStorage.removeItem('bingapp:session');
  localStorage.setItem(ACTIVE_KEY, old.group);
})();

function cleanMember(p) {
  return { ...p, name: safeName(p.name), emoji: safeEmoji(p.emoji), color: safeColor(p.color), photo: safePhoto(p.photo) };
}
function cleanData(d) {
  const out = d && typeof d === 'object' ? d : {};
  out.members = (Array.isArray(out.members) ? out.members : []).filter((p) => p && p.id).map(cleanMember);
  out.plans = Array.isArray(out.plans) ? out.plans.filter((p) => p && p.id) : [];
  const info = out.info && typeof out.info === 'object' ? out.info : {};
  out.info = { emoji: safeEmoji(info.emoji), photo: safePhoto(info.photo), color: safeColor(info.color), updatedAt: Number(info.updatedAt) || 0 };
  return out;
}

let groups = read(GROUPS_KEY, []).filter((g) => g && /^[a-f0-9]{64}$/.test(g.group || ''));
const stores = new Map();
function store(g) {
  if (!stores.has(g.group)) {
    stores.set(g.group, {
      data: cleanData(read(gk(g, 'data'), null)),
      chat: read(gk(g, 'chat'), []),
      meId: localStorage.getItem(gk(g, 'me')),
      chatSeq: Number(localStorage.getItem(gk(g, 'chatSeq')) || 0),
      chatRead: Number(localStorage.getItem(gk(g, 'chatRead')) || 0),
      rev: 0, syncing: false, again: false, timer: 0, notes: [],
    });
  }
  return stores.get(g.group);
}
let active = groups.find((g) => g.group === localStorage.getItem(ACTIVE_KEY)) || groups[0] || null;
let S = active ? store(active) : null;
let tab = 'planes';
let screenMode = null; // 'help' cuando se ven las instrucciones
const me = () => S?.data.members.find((m) => m.id === S.meId);
const member = (id, st = S) => st?.data.members.find((m) => m.id === id);
const saveGroups = () => write(GROUPS_KEY, groups.map(({ name, group, auth, key }) => ({ name, group, auth, key })));

function persist(g = active) {
  if (!g) return;
  const st = store(g);
  write(gk(g, 'data'), st.data);
  queuePush(g);
  updateSwState();
}
const saveChat = (g, st) => {
  st.chat = st.chat.slice().sort((a, b) => (a.seq || Number.MAX_SAFE_INTEGER) - (b.seq || Number.MAX_SAFE_INTEGER)).slice(-1500);
  write(gk(g, 'chat'), st.chat);
};

// ---------- Avatares ----------
function avatar(m, size = 36, cls = '') {
  const style = `width:${size}px;height:${size}px;--av:${safeColor(m?.color)}`;
  if (m?.photo) return `<span class="av ${cls}" style="${style}"><img src="${esc(m.photo)}" alt=""></span>`;
  if (m?.emoji) return `<span class="av emoji ${cls}" style="${style};font-size:${Math.round(size * 0.56)}px">${esc(m.emoji)}</span>`;
  return `<span class="av letter ${cls}" style="${style};font-size:${Math.round(size * 0.44)}px">${esc(initial(m?.name))}</span>`;
}
function groupAvatar(g, size = 36) {
  const info = store(g).data.info || {};
  return avatar({ name: g.name, photo: info.photo, emoji: info.emoji, color: info.color }, size, 'sq');
}
const avatarStack = (list, size = 26, max = 4) =>
  `<span class="av-stack">${list.slice(0, max).map((m) => avatar(m, size)).join('')}${list.length > max ? `<span class="av more" style="width:${size}px;height:${size}px">+${list.length - max}</span>` : ''}</span>`;

// Foto → cuadrado JPEG pequeño (va dentro de los datos cifrados de la cuadrilla).
async function loadImage(file) {
  try {
    return await createImageBitmap(file);
  } catch (_) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('img')); };
      img.src = url;
    });
  }
}
async function photoToDataURL(file, size = 192) {
  const img = await loadImage(file);
  const w = img.width || img.naturalWidth;
  const h = img.height || img.naturalHeight;
  const side = Math.min(w, h);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  canvas.getContext('2d').drawImage(img, (w - side) / 2, (h - side) / 2, side, side, 0, 0, size, size);
  img.close?.();
  return canvas.toDataURL('image/jpeg', 0.8);
}
function pickPhoto() {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = async () => {
      const file = input.files[0];
      if (!file) return resolve(null);
      try { resolve(await photoToDataURL(file)); } catch (_) { toast('No se pudo leer esa imagen. Prueba con otra.'); resolve(null); }
    };
    input.click();
  });
}

// ---------- Hojas ----------
function closeSheet() { document.querySelectorAll('.sheet-backdrop').forEach((b) => b.remove()); }
function newSheet(center = false, cls = '') {
  closeSheet();
  const back = document.createElement('div');
  back.className = `sheet-backdrop${center ? ' center' : ''} ${cls}`;
  document.body.append(back);
  back.addEventListener('click', (e) => { if (e.target === back) back.remove(); });
  return back;
}
// Hoja con título y botón de cerrar (para las de la app: plan, perfil, cuadrilla…)
function openSheet(title, body, cls = '') {
  const back = newSheet(false);
  back.innerHTML = `<section class="sheet ${cls}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <div class="sheet-head"><h2>${esc(title)}</h2><button class="round-btn" type="button" data-close aria-label="Cerrar">${icon('close', 18)}</button></div>
    <div class="sheet-body">${body}</div></section>`;
  back.querySelector('[data-close]').addEventListener('click', () => back.remove());
  return back.querySelector('.sheet');
}

// ---------- Cabecera, pestañas y botón + ----------
function updateChrome() {
  const logged = !!active;
  const help = screenMode === 'help';
  $('brand').hidden = logged && !help ? true : help;
  $('group-btn').hidden = !logged || help;
  $('back-btn').hidden = !help;
  $('bell-btn').hidden = !logged || help;
  $('bell-btn').classList.toggle('off', !pushPrefs.on);
  $('screen-title').hidden = !help;
  if (help) $('screen-title').textContent = 'Instrucciones de uso';
  if (logged && !help) {
    $('group-btn').innerHTML = `${groupAvatar(active, 36)}<span class="gb-name">${esc(active.name)}</span>${groups.length > 1 ? `<span class="gb-chev">${icon('down', 16)}</span>` : `<span class="gb-chev">${icon('down', 16)}</span>`}`;
  }
  const dots = $('group-dots');
  dots.hidden = !logged || help || groups.length < 2;
  dots.innerHTML = groups.map((g) => `<i class="${g === active ? 'on' : ''}"></i>`).join('');
  document.body.classList.toggle('logged-out', !logged);
  document.body.classList.toggle('in-help', help);
  document.body.classList.toggle('in-chat', logged && !help && tab === 'chat');
  $('tabbar').hidden = !logged || help;
  const showAdd = logged && !help && (tab === 'planes' || tab === 'propuestas');
  $('add-btn').hidden = !showAdd;
  $('add-label').textContent = tab === 'propuestas' ? 'Nueva propuesta' : 'Nuevo plan';
  document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  updateBadges();
}
function updateBadges() {
  if (!S) return;
  const unread = unreadCount(active);
  const ub = $('unread-badge');
  ub.hidden = !unread;
  ub.textContent = unread > 99 ? '99+' : String(unread);
  const pending = S.data.plans.filter((p) => !p.deleted && p.status === 'propuesta' && !p.votes?.[S.meId]?.optionIds?.length).length;
  const vb = $('vote-badge');
  vb.hidden = !pending;
  vb.textContent = String(pending);
}
const unreadCount = (g) => {
  const st = store(g);
  return st.chat.filter((m) => Number(m.seq) > st.chatRead && m.by !== st.meId).length;
};

function render() {
  updateChrome();
  const host = $('view');
  if (!active) return renderWelcome(host);
  if (screenMode === 'help') return renderHelp(host);
  if (tab === 'chat' && $('chat-form')) { updateChatLog(); return; }
  if (tab === 'planes') renderPlans(host);
  else if (tab === 'propuestas') renderProposals(host);
  else if (tab === 'chat') renderChat(host);
  else renderGroup(host);
}
function go(nextTab) {
  screenMode = null;
  tab = nextTab;
  trackLabel(nextTab);
  render();
  window.scrollTo(0, 0);
  if (tab === 'chat') pullChat(active);
}
document.querySelectorAll('.tab-btn').forEach((b) => b.addEventListener('click', () => go(b.dataset.tab)));
$('add-btn').addEventListener('click', () => planWizard(null, tab === 'propuestas' ? 'proposal' : 'plan'));
$('group-btn').addEventListener('click', () => groupSwitcher());
$('bell-btn').addEventListener('click', () => pushSheet());
$('back-btn').addEventListener('click', () => { screenMode = null; render(); window.scrollTo(0, 0); });

// ---------- Cambiar de cuadrilla (deslizando o desde la cabecera) ----------
function switchGroup(g, dir = 0) {
  if (!g || g === active) return;
  closeSheet();
  active = g;
  S = store(g);
  localStorage.setItem(ACTIVE_KEY, g.group);
  screenMode = null;
  const host = $('view');
  render();
  if (dir) {
    host.classList.remove('slide-l', 'slide-r');
    void host.offsetWidth;
    host.classList.add(dir > 0 ? 'slide-l' : 'slide-r');
  }
  window.scrollTo(0, 0);
  if (!S.meId || !member(S.meId)) chooseMember();
  syncGroup(g);
}
(function swipeGroups() {
  const host = $('view');
  let x0 = 0, y0 = 0, dx = 0, tracking = false, horizontal = null;
  host.addEventListener('touchstart', (e) => {
    tracking = false;
    if (groups.length < 2 || screenMode || document.querySelector('.sheet-backdrop') || e.touches.length !== 1) return;
    if (e.target.closest('input, textarea, select, .h-scroll, .chat-log')) return;
    const t = e.touches[0];
    if (t.clientX < 24 || t.clientX > innerWidth - 24) return; // bordes: gestos del sistema
    x0 = t.clientX; y0 = t.clientY; dx = 0; horizontal = null; tracking = true;
  }, { passive: true });
  host.addEventListener('touchmove', (e) => {
    if (!tracking) return;
    const t = e.touches[0];
    dx = t.clientX - x0;
    const dy = t.clientY - y0;
    if (horizontal === null && (Math.abs(dx) > 10 || Math.abs(dy) > 10)) horizontal = Math.abs(dx) > Math.abs(dy) * 1.4;
    if (!horizontal) return;
    host.style.transition = 'none';
    host.style.transform = `translateX(${dx * 0.85}px)`;
    host.style.opacity = String(1 - Math.min(0.5, Math.abs(dx) / 600));
  }, { passive: true });
  host.addEventListener('touchend', () => {
    if (!tracking) return;
    tracking = false;
    host.style.transition = '';
    host.style.transform = '';
    host.style.opacity = '';
    if (!horizontal || Math.abs(dx) < 70) return;
    const i = groups.indexOf(active);
    const next = groups[(i + (dx < 0 ? 1 : -1) + groups.length) % groups.length];
    switchGroup(next, dx < 0 ? 1 : -1);
  });
})();

function groupSwitcher() {
  const back = newSheet(false);
  back.innerHTML = `<section class="sheet fam-sheet" role="dialog" aria-modal="true" aria-label="Tus cuadrillas">
    <h2 class="sheet-title">Tus cuadrillas</h2>
    <p class="muted small">${groups.length > 1 ? 'También puedes cambiar deslizando la pantalla a los lados.' : 'Puedes estar en varias cuadrillas y pasar de una a otra deslizando la pantalla.'}</p>
    <div class="list">${groups.map((g, i) => {
      const n = unreadCount(g);
      return `<button class="row" type="button" data-g="${i}">${groupAvatar(g, 44)}<span class="row-main"><b>${esc(g.name)}</b><small>${store(g).data.members.length} personas${n ? ` · ${n} sin leer` : ''}</small></span>${g === active ? `<span class="row-check">${icon('check', 20)}</span>` : `<span class="row-chev">${icon('chevron', 18)}</span>`}</button>`;
    }).join('')}</div>
    <div class="list">
      <button class="row" type="button" data-act="edit"><span class="row-ic">${icon('camera', 20)}</span><span class="row-main"><b>Icono de «${esc(active.name)}»</b></span><span class="row-chev">${icon('chevron', 18)}</span></button>
      <button class="row" type="button" data-act="add"><span class="row-ic">${icon('plus', 20)}</span><span class="row-main"><b>Añadir otra cuadrilla</b></span><span class="row-chev">${icon('chevron', 18)}</span></button>
    </div>
    <div class="sheet-actions"><button class="done-btn" type="button">Listo</button></div>
  </section>`;
  back.querySelectorAll('[data-g]').forEach((b) => b.addEventListener('click', () => {
    const g = groups[Number(b.dataset.g)];
    closeSheet();
    switchGroup(g, groups.indexOf(g) > groups.indexOf(active) ? 1 : -1);
  }));
  back.querySelector('[data-act="edit"]').addEventListener('click', () => groupIconSheet());
  back.querySelector('[data-act="add"]').addEventListener('click', () => addGroupSheet());
  back.querySelector('.done-btn').addEventListener('click', closeSheet);
}

// ---------- Entrar o crear una cuadrilla ----------
const MIN_PASSWORD = 10; // solo al crear una cuadrilla: a las que ya existen se entra con la suya
function loginFormHTML(id) {
  return `<form id="${id}" class="login-card">
    <label class="field"><span>Nombre de la cuadrilla</span><input name="name" autocomplete="organization" required placeholder="Los del jueves" /></label>
    <label class="field"><span>Contraseña compartida</span><input name="password" type="password" autocomplete="current-password" required /></label>
    <label class="field invite-wrap" hidden><span>Repite la contraseña</span><input name="password2" type="password" autocomplete="new-password" /></label>
    <button class="primary-btn" type="submit">Entrar</button>
    <button class="text-btn switch-btn" type="button">Crear una cuadrilla nueva</button>
    <p class="muted small login-hint">La contraseña es la misma para toda la cuadrilla.</p>
  </form>`;
}
function wireLoginForm(form) {
  let registering = false;
  const submit = form.querySelector('.primary-btn');
  form.querySelector('.switch-btn').addEventListener('click', () => {
    registering = !registering;
    form.querySelector('.invite-wrap').hidden = !registering;
    form.querySelector('.login-hint').textContent = registering
      ? `Elige un nombre y una contraseña de al menos ${MIN_PASSWORD} caracteres (mejor varias palabras) y pásaselos a tus amigos para que entren.`
      : 'La contraseña es la misma para toda la cuadrilla.';
    form.querySelector('.switch-btn').textContent = registering ? 'Ya tengo cuadrilla: entrar' : 'Crear una cuadrilla nueva';
    submit.textContent = registering ? 'Crear cuadrilla' : 'Entrar';
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const values = new FormData(form);
    const name = safeName(values.get('name'));
    const password = String(values.get('password'));
    if (!name || !password) return;
    if (registering && password.length < MIN_PASSWORD) return toast(`La contraseña debe tener al menos ${MIN_PASSWORD} caracteres`);
    if (registering && password !== String(values.get('password2'))) return toast('Las contraseñas no coinciden');
    submit.disabled = true;
    submit.textContent = registering ? 'Creando…' : 'Entrando…';
    try {
      await joinGroup(name, password, registering);
    } catch (error) {
      toast(errorMessage(error));
    } finally {
      submit.disabled = false;
      submit.textContent = registering ? 'Crear cuadrilla' : 'Entrar';
    }
  });
}
async function joinGroup(name, password, create = false) {
  const normalized = name.trim().toLowerCase();
  const group = await sha256hex(`bingapp:${normalized}`);
  const existing = groups.find((g) => g.group === group);
  if (existing) { closeSheet(); switchGroup(existing, 1); toast('Ya estás en esa cuadrilla'); return; }
  const authBits = await derive(password, `bingapp-auth:${normalized}`);
  const keyBits = await derive(password, `bingapp-key:${normalized}`);
  const next = { name, group, auth: hex(authBits), key: b64(keyBits) };
  if (create) await api('register', {}, next);
  // Comprueba la contraseña con el servidor antes de guardar nada.
  const remote = await api('pull', {}, next);
  if (remote.blob) await decrypt(remote.blob, next);
  groups.push(next);
  saveGroups();
  closeSheet();
  active = next;
  S = store(next);
  localStorage.setItem(ACTIVE_KEY, next.group);
  screenMode = null;
  tab = 'planes';
  render();
  await syncGroup(next, true);
  joinPush(next);
  if (!S.meId || !member(S.meId)) chooseMember();
}
function renderWelcome(host) {
  host.innerHTML = `<section class="welcome">
    <div class="welcome-mark">${window.BingLogo?.svg?.(64) || ''}</div>
    <h1>Planes que salen mejor <em>en grupo</em></h1>
    <p class="muted">Tus cuadrillas, sus planes, el chat y el bote, en un solo sitio.</p>
    ${loginFormHTML('login-form')}
  </section>`;
  wireLoginForm($('login-form'));
}
function addGroupSheet() {
  const back = newSheet(false);
  back.innerHTML = `<section class="sheet fam-sheet" role="dialog" aria-modal="true" aria-label="Añadir cuadrilla">
    <h2 class="sheet-title">Añadir otra cuadrilla</h2>
    <p class="muted small">Entra con el nombre y la contraseña de otra cuadrilla, o crea una nueva. Pasarás de una a otra deslizando la pantalla.</p>
    ${loginFormHTML('add-form')}
  </section>`;
  wireLoginForm(back.querySelector('#add-form'));
}

// ---------- ¿Quién eres? y perfil ----------
function chooseMember() {
  if (document.querySelector('.sheet[aria-label="¿Quién eres?"]')) return;
  const back = newSheet(false);
  const people = S.data.members;
  let color = COLORS[people.length % COLORS.length];
  let photo = '';
  back.innerHTML = `<section class="sheet fam-sheet" role="dialog" aria-modal="true" aria-label="¿Quién eres?">
    <h2 class="sheet-title">¿Quién eres en «${esc(active.name)}»?</h2>
    ${people.length ? `<p class="muted small">Elige tu perfil:</p><div class="member-choices h-scroll">${people.map((p) => `<button class="member-choice" type="button" data-member="${esc(p.id)}">${avatar(p, 56)}<b>${esc(p.name)}</b></button>`).join('')}</div><p class="muted small">…o crea uno nuevo:</p>` : '<p class="muted small">Crea tu perfil para esta cuadrilla.</p>'}
    <form id="member-form" class="profile-form">
      <div class="pf-head"><span id="pf-av">${avatar({ name: '?', color }, 72)}</span><button class="ghost-btn small-btn" type="button" id="pf-photo">${icon('camera', 18)} Foto</button></div>
      <label class="field"><span>Tu nombre</span><input name="name" required maxlength="40" placeholder="Tu nombre" /></label>
      <div class="color-row">${COLORS.map((c) => `<button type="button" class="color-dot${c === color ? ' on' : ''}" data-color="${c}" style="--c:${c}" aria-label="Color"></button>`).join('')}</div>
      <button class="primary-btn" type="submit">Crear mi perfil</button>
    </form>
  </section>`;
  const form = back.querySelector('#member-form');
  const refresh = () => { back.querySelector('#pf-av').innerHTML = avatar({ name: form.elements.name.value || '?', color, photo }, 72); };
  form.elements.name.addEventListener('input', refresh);
  back.querySelectorAll('[data-color]').forEach((b) => b.addEventListener('click', () => {
    color = b.dataset.color;
    back.querySelectorAll('[data-color]').forEach((x) => x.classList.toggle('on', x === b));
    refresh();
  }));
  back.querySelector('#pf-photo').addEventListener('click', async () => { const p = await pickPhoto(); if (p) { photo = p; refresh(); } });
  back.querySelectorAll('[data-member]').forEach((b) => b.addEventListener('click', () => setMe(b.dataset.member)));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const name = safeName(form.elements.name.value);
    if (!name) return;
    const person = { id: uid(), name, emoji: '', photo, color, updatedAt: Date.now() };
    S.data.members.push(person);
    persist();
    setMe(person.id);
  });
}
function setMe(id) {
  S.meId = id;
  localStorage.setItem(gk(active, 'me'), id);
  closeSheet();
  render();
  syncGroup(active, true);
  updateSwState();
}
function profileSheet() {
  const person = me();
  if (!person) return chooseMember();
  const draft = { ...person };
  const back = newSheet(false);
  const draw = () => {
    back.innerHTML = `<section class="sheet fam-sheet" role="dialog" aria-modal="true" aria-label="Mi perfil">
      <h2 class="sheet-title">Mi perfil en «${esc(active.name)}»</h2>
      <div class="pf-big">${avatar(draft, 96)}</div>
      <div class="pf-actions">
        <button class="ghost-btn small-btn" type="button" data-pf="photo">${icon('camera', 18)} ${draft.photo ? 'Cambiar foto' : 'Poner foto'}</button>
        ${draft.photo || draft.emoji ? '<button class="ghost-btn small-btn" type="button" data-pf="clear">Usar mi inicial</button>' : ''}
      </div>
      <label class="field"><span>Nombre</span><input name="name" value="${esc(draft.name)}" maxlength="40" /></label>
      <label class="field"><span>Emoji (opcional, si no hay foto)</span><input name="emoji" value="${esc(draft.emoji)}" maxlength="8" placeholder="Ninguno: se ve tu inicial" /></label>
      <p class="opt-label">Color</p>
      <div class="color-row">${COLORS.map((c) => `<button type="button" class="color-dot${c === draft.color ? ' on' : ''}" data-color="${c}" style="--c:${c}" aria-label="Color"></button>`).join('')}</div>
      <div class="sheet-actions"><button class="ghost-btn" type="button" data-pf="cancel">Cancelar</button><button class="done-btn" type="button" data-pf="save">Guardar</button></div>
    </section>`;
    const nameInput = back.querySelector('[name="name"]');
    const emojiInput = back.querySelector('[name="emoji"]');
    const sync = () => { draft.name = safeName(nameInput.value) || draft.name; draft.emoji = safeEmoji(emojiInput.value); };
    nameInput.addEventListener('change', () => { sync(); draw(); });
    emojiInput.addEventListener('change', () => { sync(); draw(); });
    back.querySelectorAll('[data-color]').forEach((b) => b.addEventListener('click', () => { sync(); draft.color = b.dataset.color; draw(); }));
    back.querySelector('[data-pf="photo"]').addEventListener('click', async () => { sync(); const p = await pickPhoto(); if (p) { draft.photo = p; draw(); } });
    back.querySelector('[data-pf="clear"]')?.addEventListener('click', () => { sync(); draft.photo = ''; draft.emoji = ''; draw(); });
    back.querySelector('[data-pf="cancel"]').addEventListener('click', closeSheet);
    back.querySelector('[data-pf="save"]').addEventListener('click', () => {
      sync();
      Object.assign(person, { name: draft.name, emoji: draft.emoji, photo: draft.photo, color: draft.color, updatedAt: Date.now() });
      persist();
      closeSheet();
      render();
      toast('Perfil guardado');
    });
  };
  draw();
}
function groupIconSheet() {
  const info = { ...S.data.info };
  const back = newSheet(false);
  const draw = () => {
    const preview = avatar({ name: active.name, photo: info.photo, emoji: info.emoji, color: info.color }, 96, 'sq');
    back.innerHTML = `<section class="sheet fam-sheet" role="dialog" aria-modal="true" aria-label="Icono de la cuadrilla">
      <h2 class="sheet-title">Icono de «${esc(active.name)}»</h2>
      <p class="muted small">Lo verá toda la cuadrilla. Con foto, emoji o, si no pones nada, la inicial del nombre.</p>
      <div class="pf-big">${preview}</div>
      <div class="pf-actions">
        <button class="ghost-btn small-btn" type="button" data-gi="photo">${icon('camera', 18)} ${info.photo ? 'Cambiar foto' : 'Poner foto'}</button>
        ${info.photo || info.emoji ? '<button class="ghost-btn small-btn" type="button" data-gi="clear">Usar la inicial</button>' : ''}
      </div>
      <label class="field"><span>Emoji (si no hay foto)</span><input name="emoji" value="${esc(info.emoji)}" maxlength="8" placeholder="🍻 🏔️ ⚽ …" /></label>
      <p class="opt-label">Color</p>
      <div class="color-row">${COLORS.map((c) => `<button type="button" class="color-dot${c === info.color ? ' on' : ''}" data-color="${c}" style="--c:${c}" aria-label="Color"></button>`).join('')}</div>
      <div class="sheet-actions"><button class="ghost-btn" type="button" data-gi="cancel">Cancelar</button><button class="done-btn" type="button" data-gi="save">Guardar</button></div>
    </section>`;
    const emojiInput = back.querySelector('[name="emoji"]');
    emojiInput.addEventListener('change', () => { info.emoji = safeEmoji(emojiInput.value); draw(); });
    back.querySelectorAll('[data-color]').forEach((b) => b.addEventListener('click', () => { info.emoji = safeEmoji(emojiInput.value); info.color = b.dataset.color; draw(); }));
    back.querySelector('[data-gi="photo"]').addEventListener('click', async () => { info.emoji = safeEmoji(emojiInput.value); const p = await pickPhoto(); if (p) { info.photo = p; draw(); } });
    back.querySelector('[data-gi="clear"]')?.addEventListener('click', () => { info.photo = ''; info.emoji = ''; draw(); });
    back.querySelector('[data-gi="cancel"]').addEventListener('click', closeSheet);
    back.querySelector('[data-gi="save"]').addEventListener('click', () => {
      info.emoji = safeEmoji(emojiInput.value);
      S.data.info = { ...info, updatedAt: Date.now() };
      persist();
      closeSheet();
      render();
      toast('Icono guardado');
    });
  };
  draw();
}

// ---------- Planes ----------
const alivePlans = () => S.data.plans.filter((p) => !p.deleted);
function upcoming() {
  return alivePlans().filter((p) => p.status === 'plan' && p.date && (p.endDate || p.date) >= today())
    .sort((a, b) => a.date.localeCompare(b.date) || String(a.time || '').localeCompare(String(b.time || '')));
}
const goingList = (p) => Object.entries(p.rsvp || {}).filter(([, r]) => r.v === 'si').map(([id]) => member(id)).filter(Boolean);
function mapsHref(loc) {
  if (!loc) return '';
  if (/^https:\/\/[^\s]+$/i.test(loc.url || '')) return loc.url;
  const q = loc.lat != null && loc.lng != null ? `${loc.lat},${loc.lng}` : loc.name || '';
  return /iPhone|iPad|iPod/i.test(navigator.userAgent) ? `https://maps.apple.com/?q=${encodeURIComponent(q)}` : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}
const whenText = (p) => (p.date ? `${fmtDate(p.date)}${p.endDate && p.endDate !== p.date ? ` – ${fmtDate(p.endDate)}` : ''}${p.time ? ` · ${p.time}` : ''}` : 'Sin fecha');
const countdown = (p) => {
  const d = daysUntil(p.date);
  if (d <= 0) return { big: 'Hoy', small: p.time ? `a las ${p.time}` : '¡es hoy!' };
  if (d === 1) return { big: 'Mañana', small: p.time ? `a las ${p.time}` : '' };
  return { big: String(d), small: 'días' };
};

function planRow(p) {
  const going = goingList(p);
  const mine = p.rsvp?.[S.meId]?.v;
  return `<button class="row plan-row" type="button" data-open-plan="${esc(p.id)}">
    <span class="cat-tile cat-${esc(p.category || 'otro')}">${esc(EMOJIS[p.category] || '✨')}</span>
    <span class="row-main"><b>${esc(p.title)}</b><small>${esc(whenText(p))}${p.place?.name ? ` · ${esc(p.place.name)}` : ''}</small>
      ${!mine && p.status === 'plan' && p.date && p.date >= today() ? '<em class="pending-tag">Sin responder</em>' : ''}</span>
    <span class="row-side">${going.length ? avatarStack(going, 24, 3) : ''}<span class="row-chev">${icon('chevron', 16)}</span></span>
  </button>`;
}
function renderPlans(host) {
  const list = upcoming();
  const next = list[0];
  const undated = alivePlans().filter((p) => p.status === 'plan' && !p.date);
  const past = alivePlans().filter((p) => p.status === 'plan' && p.date && (p.endDate || p.date) < today()).sort((a, b) => b.date.localeCompare(a.date));
  const month = list.filter((p) => p.date.slice(0, 7) === today().slice(0, 7)).length;
  const proposals = alivePlans().filter((p) => p.status === 'propuesta').length;
  const unanswered = list.filter((p) => !p.rsvp?.[S.meId]).length;
  const sections = { 'Esta semana': [], 'Este mes': [], 'Más adelante': [] };
  list.slice(1).forEach((p) => {
    const d = daysUntil(p.date);
    sections[d < 7 ? 'Esta semana' : p.date.slice(0, 7) === today().slice(0, 7) ? 'Este mes' : 'Más adelante'].push(p);
  });
  if (undated.length) sections['Sin fecha'] = undated;

  let hero;
  if (next) {
    const cd = countdown(next);
    const going = goingList(next);
    hero = `<button class="next-card cat-${esc(next.category || 'otro')}" type="button" data-next="${esc(next.id)}" aria-label="Resumen del próximo plan">
      <span class="nc-shine"></span>
      <span class="nc-top"><span class="nc-pill">${icon('sparkle', 14)} Próximo plan</span><span class="nc-count"><b>${esc(cd.big)}</b><small>${esc(cd.small)}</small></span></span>
      <span class="nc-body"><span class="nc-emoji">${esc(EMOJIS[next.category] || '✨')}</span>
        <span class="nc-text"><span class="nc-title">${esc(next.title)}</span><span class="nc-when">${esc(fmtLong(next.date))}${next.time ? ` · ${esc(next.time)}` : ''}</span>${next.place?.name ? `<span class="nc-where">${icon('pin', 14)} ${esc(next.place.name)}</span>` : ''}</span></span>
      <span class="nc-foot">${going.length ? `${avatarStack(going, 26, 5)}<span>${going.length} ${going.length === 1 ? 'va' : 'van'}</span>` : '<span>Aún nadie ha dicho que va</span>'}<span class="nc-tap">Ver resumen ${icon('chevron', 14)}</span></span>
    </button>`;
  } else {
    hero = `<section class="empty-hero"><span class="eh-emoji">🗓️</span><h2>¿Qué hacemos?</h2><p class="muted">No hay planes a la vista. Pulsa <b>Nuevo plan</b> y pon la primera idea sobre la mesa.</p></section>`;
  }
  const askPush = !pushPrefs.on && !read('bingapp:pushHint', false);
  host.innerHTML = `${askPush ? `<div class="push-banner"><button type="button" class="pb-main" data-push>${icon('bell', 22)}<span><b>Activa los avisos</b><small>Planes nuevos, mensajes y recordatorios, para que no se te pase nada</small></span></button><button type="button" class="round-btn ghost" data-push-x aria-label="Ahora no">${icon('close', 16)}</button></div>` : ''}${hero}
    <div class="stats">
      <div class="stat"><span>Este mes</span><b>${month}</b></div>
      <button class="stat" type="button" data-go="propuestas"><span>Propuestas</span><b>${proposals}</b></button>
      <div class="stat${unanswered ? ' warn' : ''}"><span>Por responder</span><b>${unanswered}</b></div>
    </div>
    ${Object.entries(sections).filter(([, xs]) => xs.length).map(([name, xs]) => `<p class="list-label">${esc(name)}</p><div class="list">${xs.map(planRow).join('')}</div>`).join('')}
    ${past.length ? `<details class="past"><summary><span>Ya vividos · ${past.length}</span>${icon('down', 16)}</summary><div class="list">${past.map(planRow).join('')}</div></details>` : ''}
    <div class="bottom-space"></div>`;
  host.querySelector('[data-next]')?.addEventListener('click', () => nextPlanPopup(next));
  host.querySelector('[data-push]')?.addEventListener('click', pushSheet);
  host.querySelector('[data-push-x]')?.addEventListener('click', () => { write('bingapp:pushHint', true); render(); });
  host.querySelector('[data-go]')?.addEventListener('click', () => go('propuestas'));
  wirePlanRows(host);
}
function wirePlanRows(host) {
  host.querySelectorAll('[data-open-plan]').forEach((b) => b.addEventListener('click', (e) => {
    e.preventDefault();
    openPlan(S.data.plans.find((p) => p.id === b.dataset.openPlan));
  }));
}
function setRsvp(p, v) {
  p.rsvp = { ...p.rsvp, [S.meId]: { v, at: Date.now() } };
  p.updatedAt = Date.now();
  persist();
}
const RSVP = [['si', 'Voy'], ['quiza', 'Quizá'], ['no', 'No voy']];
function rsvpSeg(p) {
  const mine = p.rsvp?.[S.meId]?.v;
  return `<div class="seg rsvp-seg" role="group" aria-label="¿Vas?">${RSVP.map(([v, l]) => `<button type="button" data-rsvp="${v}" class="${mine === v ? 'on' : ''} r-${v}">${l}</button>`).join('')}</div>`;
}

// Resumen emergente del próximo plan
function nextPlanPopup(p) {
  if (!p) return;
  trackLabel('resumen-proximo-plan');
  const back = newSheet(true, 'popup');
  const draw = () => {
    const cur = S.data.plans.find((x) => x.id === p.id);
    if (!cur) return closeSheet();
    const going = goingList(cur);
    const maybe = Object.entries(cur.rsvp || {}).filter(([, r]) => r.v === 'quiza').map(([id]) => member(id)).filter(Boolean);
    const cd = countdown(cur);
    back.innerHTML = `<section class="sheet summary-pop cat-${esc(cur.category || 'otro')}" role="dialog" aria-modal="true" aria-label="Resumen del plan">
      <div class="sp-hero"><span class="sp-emoji">${esc(EMOJIS[cur.category] || '✨')}</span><span class="sp-count">${esc(cd.big)}${cd.small ? ` <small>${esc(cd.small)}</small>` : ''}</span></div>
      <h2>${esc(cur.title)}</h2>
      <div class="sp-facts">
        <p>${icon('calendar', 18)}<span>${esc(fmtLong(cur.date))}${cur.endDate && cur.endDate !== cur.date ? ` – ${esc(fmtLong(cur.endDate))}` : ''}</span></p>
        ${cur.time ? `<p>${icon('clock', 18)}<span>A las ${esc(cur.time)}</span></p>` : ''}
        ${cur.place?.name ? `<p>${icon('pin', 18)}<a href="${esc(mapsHref(cur.place))}" target="_blank" rel="noopener noreferrer">${esc(cur.place.name)}</a></p>` : ''}
        <p>${icon('group', 18)}<span>${going.length ? `${going.map((m) => esc(m.name)).join(', ')} ${going.length === 1 ? 'va' : 'van'}` : 'Aún nadie ha confirmado'}${maybe.length ? ` · ${maybe.length} quizá` : ''}</span></p>
        ${cur.notes ? `<p>${icon('note', 18)}<span class="clamp">${esc(cur.notes)}</span></p>` : ''}
      </div>
      <p class="opt-label">¿Vas?</p>
      ${rsvpSeg(cur)}
      <div class="sheet-actions"><button class="ghost-btn" type="button" data-x>Cerrar</button><button class="done-btn" type="button" data-full>Ver plan</button></div>
    </section>`;
    back.querySelectorAll('[data-rsvp]').forEach((b) => b.addEventListener('click', () => { setRsvp(cur, b.dataset.rsvp); draw(); render(); }));
    back.querySelector('[data-x]').addEventListener('click', closeSheet);
    back.querySelector('[data-full]').addEventListener('click', () => openPlan(cur));
  };
  draw();
}

// ---------- Propuestas ----------
const voteCount = (p, id) => Object.values(p.votes || {}).filter((v) => v.optionIds?.includes(id)).length;
function renderProposals(host) {
  const list = alivePlans().filter((p) => p.status === 'propuesta').sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  host.innerHTML = `<section class="page-head"><h1>Propuestas</h1><p class="muted">Votad las fechas que os vienen bien y, cuando esté claro, confirmad el plan.</p></section>
    ${list.map((p) => {
      const total = Math.max(1, S.data.members.length);
      const author = member(p.createdBy);
      return `<article class="card proposal">
        <button class="prop-head" type="button" data-open-plan="${esc(p.id)}"><span class="cat-tile cat-${esc(p.category || 'otro')}">${esc(EMOJIS[p.category] || '✨')}</span>
          <span class="row-main"><b>${esc(p.title)}</b><small>${author ? `Propone ${esc(author.name)}` : 'Propuesta'}${p.place?.name ? ` · ${esc(p.place.name)}` : ''}</small></span><span class="row-chev">${icon('chevron', 16)}</span></button>
        <div class="options">${(p.dateOptions || []).map((o) => {
          const voters = Object.entries(p.votes || {}).filter(([, v]) => v.optionIds?.includes(o.id)).map(([id]) => member(id)).filter(Boolean);
          const mine = p.votes?.[S.meId]?.optionIds?.includes(o.id);
          return `<button class="opt${mine ? ' on' : ''}" type="button" data-vote="${esc(o.id)}" data-plan="${esc(p.id)}">
            <span class="opt-bar" style="width:${Math.round((voters.length / total) * 100)}%"></span>
            <span class="opt-check">${mine ? icon('check', 16) : ''}</span>
            <span class="opt-date">${esc(fmtDate(o.date))}${o.time ? ` · ${esc(o.time)}` : ''}</span>
            <span class="opt-voters">${voters.length ? avatarStack(voters, 22, 3) : ''}<b>${voters.length}</b></span>
          </button>`;
        }).join('') || '<p class="muted small pad">Aún no hay fechas. Ábrela para añadir opciones.</p>'}</div>
        <div class="prop-actions"><span class="muted small">Toca las fechas que te vienen bien</span><button class="done-btn small-btn" type="button" data-convert="${esc(p.id)}">Confirmar plan</button></div>
      </article>`;
    }).join('') || '<section class="empty-hero"><span class="eh-emoji">💡</span><h2>¿Una idea en el aire?</h2><p class="muted">Pulsa <b>Nueva propuesta</b>, propón varias fechas y deja que la cuadrilla vote.</p></section>'}
    <div class="bottom-space"></div>`;
  host.querySelectorAll('[data-vote]').forEach((b) => b.addEventListener('click', () => {
    const p = S.data.plans.find((x) => x.id === b.dataset.plan);
    const old = p.votes?.[S.meId]?.optionIds || [];
    const id = b.dataset.vote;
    p.votes = { ...p.votes, [S.meId]: { optionIds: old.includes(id) ? old.filter((x) => x !== id) : [...old, id], at: Date.now() } };
    p.updatedAt = Date.now();
    persist();
    render();
  }));
  host.querySelectorAll('[data-convert]').forEach((b) => b.addEventListener('click', () => confirmProposal(S.data.plans.find((x) => x.id === b.dataset.convert))));
  wirePlanRows(host);
}
function confirmProposal(p) {
  const opts = (p.dateOptions || []).slice().sort((a, b) => voteCount(p, b.id) - voteCount(p, a.id));
  const back = newSheet(true);
  back.innerHTML = `<section class="sheet fam-sheet" role="dialog" aria-modal="true" aria-label="Confirmar plan">
    <h2 class="sheet-title">Confirmar «${esc(p.title)}»</h2>
    <p class="muted small">Elige la fecha definitiva. Pasará a la lista de planes y se avisará a la cuadrilla.</p>
    <div class="list">${opts.map((o) => `<button class="row" type="button" data-opt="${esc(o.id)}"><span class="row-ic">${icon('calendar', 20)}</span><span class="row-main"><b>${esc(fmtLong(o.date))}${o.time ? ` · ${esc(o.time)}` : ''}</b><small>${voteCount(p, o.id)} votos</small></span><span class="row-chev">${icon('chevron', 16)}</span></button>`).join('')}
      <button class="row" type="button" data-opt=""><span class="row-ic">${icon('edit', 20)}</span><span class="row-main"><b>Sin fecha por ahora</b></span><span class="row-chev">${icon('chevron', 16)}</span></button></div>
    <div class="sheet-actions"><button class="ghost-btn" type="button" data-x>Cancelar</button></div>
  </section>`;
  back.querySelector('[data-x]').addEventListener('click', closeSheet);
  back.querySelectorAll('[data-opt]').forEach((b) => b.addEventListener('click', () => {
    const o = (p.dateOptions || []).find((x) => x.id === b.dataset.opt);
    p.date = o?.date || null;
    p.time = o?.time || null;
    p.status = 'plan';
    p.updatedAt = Date.now();
    S.notes.push({ kind: 'confirmed', ref: p.id });
    persist();
    closeSheet();
    go('planes');
    toast('¡Plan confirmado!');
  }));
}

// ---------- Asistente para crear o editar un plan / propuesta (paso a paso) ----------
function planWizard(existing = null, kind = null) {
  if (!S.meId) return chooseMember();
  trackLabel(existing ? 'editar-plan' : 'nuevo-plan');
  const d = existing
    ? JSON.parse(JSON.stringify({ status: existing.status, category: existing.category, title: existing.title, date: existing.date, time: existing.time, endDate: existing.endDate, place: existing.place, link: existing.link || '', notes: existing.notes || '', dateOptions: existing.dateOptions || [] }))
    : { status: kind === 'proposal' ? 'propuesta' : 'plan', category: null, title: '', date: null, time: null, endDate: null, place: null, link: '', notes: '', dateOptions: [] };
  const steps = ['category', 'title', 'when', 'place', 'details', 'summary'];
  if (!existing && !kind) steps.unshift('kind');
  let i = existing ? steps.indexOf('summary') : 0;
  let toSummary = !!existing;
  let dir = 1;
  const isProp = () => d.status === 'propuesta';
  const back = newSheet(false, 'wizard-back');

  const stepHTML = (s) => {
    if (s === 'kind') {
      return `<h2 class="wz-q">¿Qué quieres montar?</h2>
        <div class="big-choices">
          <button type="button" class="big-choice${d.status === 'plan' ? ' on' : ''}" data-kind="plan"><span>🗓️</span><b>Un plan</b><small>Ya tiene fecha (o casi)</small></button>
          <button type="button" class="big-choice${d.status === 'propuesta' ? ' on' : ''}" data-kind="propuesta"><span>💡</span><b>Una propuesta</b><small>Proponed fechas y votad</small></button>
        </div>`;
    }
    if (s === 'category') {
      return `<h2 class="wz-q">¿Qué tipo de ${isProp() ? 'propuesta' : 'plan'}?</h2>
        <div class="cat-grid">${CATEGORIES.map((c) => `<button type="button" class="cat-choice cat-${c}${d.category === c ? ' on' : ''}" data-cat="${c}"><span>${EMOJIS[c]}</span><b>${CAT_NAMES[c]}</b></button>`).join('')}</div>`;
    }
    if (s === 'title') {
      return `<h2 class="wz-q">¿Cómo lo llamamos?</h2>
        <input class="wz-input" name="title" maxlength="120" value="${esc(d.title)}" placeholder="Ej.: Cena en el Txoko" enterkeyhint="next" />
        <div class="chips">${(TITLE_IDEAS[d.category] || TITLE_IDEAS.otro).map((t) => `<button type="button" class="chip" data-idea="${esc(t)}">${esc(t)}</button>`).join('')}</div>`;
    }
    if (s === 'when' && isProp()) {
      return `<h2 class="wz-q">¿Qué fechas proponéis?</h2>
        <p class="muted small center">Añade dos o más opciones y la cuadrilla votará.</p>
        <div class="opt-add"><input type="date" name="optdate" /><input type="time" name="opttime" /><button type="button" class="done-btn" id="opt-add">${icon('plus', 18)}</button></div>
        <div class="opt-list">${d.dateOptions.map((o) => `<span class="chip on">${esc(fmtDate(o.date))}${o.time ? ` · ${esc(o.time)}` : ''}<button type="button" data-rm="${esc(o.id)}" aria-label="Quitar">${icon('close', 14)}</button></span>`).join('') || '<p class="muted small center">Aún no hay fechas.</p>'}</div>`;
    }
    if (s === 'when') {
      const multi = !!d.endDate;
      return `<h2 class="wz-q">¿Cuándo?</h2>
        <div class="chips center">${[['0', 'Hoy'], ['1', 'Mañana'], ['weekend', 'Este finde'], ['none', 'Sin fecha']].map(([v, l]) => `<button type="button" class="chip" data-quick="${v}">${l}</button>`).join('')}</div>
        <label class="field"><span>Día</span><input type="date" name="date" value="${esc(d.date || '')}" /></label>
        <label class="field"><span>Hora (opcional)</span><input type="time" name="time" value="${esc(d.time || '')}" /></label>
        <label class="switch-row"><span>Dura varios días</span><input type="checkbox" name="multi" ${multi ? 'checked' : ''} /><i></i></label>
        <label class="field" ${multi ? '' : 'hidden'} id="end-wrap"><span>Hasta</span><input type="date" name="endDate" value="${esc(d.endDate || '')}" /></label>`;
    }
    if (s === 'place') {
      return `<h2 class="wz-q">¿Dónde?</h2>
        <input class="wz-input" name="place" maxlength="200" value="${esc(d.place?.name || '')}" placeholder="Nombre del sitio o enlace de Maps" />
        <button type="button" class="ghost-btn wide-btn" id="paste-maps">${icon('pin', 18)} Pegar de Google Maps o Apple Maps</button>
        ${d.place?.url ? `<p class="muted small center">${icon('link', 14)} Enlace de mapa guardado</p>` : ''}
        <button type="button" class="text-btn" id="no-place">Aún no se sabe</button>`;
    }
    if (s === 'details') {
      return `<h2 class="wz-q">¿Algo más?</h2>
        <p class="muted small center">Opcional: notas para la cuadrilla y un enlace (reserva, entradas, web…).</p>
        <label class="field"><span>Notas</span><textarea name="notes" rows="4" maxlength="2000" placeholder="Llevad abrigo, reservado a nombre de…">${esc(d.notes)}</textarea></label>
        <label class="field"><span>Enlace</span><input name="link" value="${esc(d.link)}" placeholder="https://" inputmode="url" /></label>`;
    }
    // Resumen
    const when = isProp()
      ? (d.dateOptions.length ? d.dateOptions.map((o) => `${fmtDate(o.date)}${o.time ? ` · ${o.time}` : ''}`).join(' · ') : 'Sin fechas')
      : (d.date ? `${fmtLong(d.date)}${d.endDate ? ` – ${fmtLong(d.endDate)}` : ''}${d.time ? ` · ${d.time}` : ''}` : 'Sin fecha');
    const rows = [
      ['category', d.category ? `${EMOJIS[d.category]} ${CAT_NAMES[d.category]}` : '—', 'Tipo'],
      ['title', d.title || '—', 'Nombre'],
      ['when', when, isProp() ? 'Fechas' : 'Cuándo'],
      ['place', d.place?.name || 'Por decidir', 'Dónde'],
      ['details', [d.notes, d.link].filter(Boolean).join(' · ') || 'Nada', 'Notas y enlace'],
    ];
    return `<div class="sum-head cat-${esc(d.category || 'otro')}"><span>${esc(EMOJIS[d.category] || '✨')}</span><div><small>${isProp() ? 'Propuesta' : 'Plan'}</small><b>${esc(d.title || 'Sin nombre')}</b></div></div>
      <div class="list">${rows.map(([s2, v, l]) => `<button type="button" class="row sum-row" data-goto="${s2}"><span class="row-main"><small>${l}</small><b>${esc(v)}</b></span><span class="sum-edit">Cambiar</span></button>`).join('')}</div>`;
  };

  // Guarda lo escrito en el paso visible antes de moverse.
  const collect = () => {
    const f = back.querySelector('.wz-step');
    if (!f) return;
    const v = (n) => f.querySelector(`[name="${n}"]`);
    const s = steps[i];
    if (s === 'title') d.title = String(v('title').value || '').trim().slice(0, 120);
    if (s === 'when' && !isProp()) {
      d.date = v('date').value || null;
      d.time = v('time').value || null;
      d.endDate = v('multi').checked ? (v('endDate').value || null) : null;
      if (d.endDate && d.date && d.endDate < d.date) d.endDate = null;
    }
    if (s === 'place') {
      const text = String(v('place').value || '').trim();
      const fromMaps = parseMapsText(text);
      if (fromMaps) d.place = fromMaps;
      else if (!text) d.place = null;
      else if (!d.place || d.place.name !== text) d.place = { name: text, url: d.place?.name === text ? d.place.url : '', lat: null, lng: null };
    }
    if (s === 'details') {
      d.notes = String(v('notes').value || '').trim();
      d.link = String(v('link').value || '').trim();
    }
  };
  const valid = () => {
    const s = steps[i];
    if (s === 'category' && !d.category) { toast('Elige un tipo'); return false; }
    if (s === 'title' && !d.title) { toast('Ponle un nombre'); return false; }
    return true;
  };
  const move = (to) => {
    dir = to > i ? 1 : -1;
    i = Math.max(0, Math.min(steps.length - 1, to));
    draw();
  };
  const next = () => {
    collect();
    if (!valid()) return;
    if (steps[i] === 'summary') return save();
    move(toSummary ? steps.indexOf('summary') : i + 1);
  };
  const prev = () => { collect(); if (i === 0) return closeSheet(); toSummary = false; move(i - 1); };

  function draw() {
    const s = steps[i];
    const last = s === 'summary';
    const pct = Math.round((i / (steps.length - 1)) * 100);
    back.innerHTML = `<section class="sheet wizard" role="dialog" aria-modal="true" aria-label="${existing ? 'Editar' : 'Nuevo'} ${isProp() ? 'propuesta' : 'plan'}">
      <div class="wz-top"><button class="round-btn" type="button" data-x aria-label="Cerrar">${icon('close', 18)}</button>
        <span class="wz-title">${existing ? 'Editar' : isProp() ? 'Nueva propuesta' : 'Nuevo plan'}</span><span class="wz-count">${i + 1}/${steps.length}</span></div>
      <div class="wz-progress"><i style="width:${pct}%"></i></div>
      <div class="wz-step ${dir > 0 ? 'in-r' : 'in-l'}">${stepHTML(s)}</div>
      <div class="wz-foot"><button class="ghost-btn" type="button" data-prev>${i === 0 ? 'Cancelar' : 'Atrás'}</button>
        <button class="done-btn" type="button" data-next>${last ? (existing ? 'Guardar cambios' : isProp() ? 'Publicar propuesta' : 'Crear plan') : toSummary ? 'Ver resumen' : 'Siguiente'}</button></div>
    </section>`;
    back.querySelector('[data-x]').addEventListener('click', closeSheet);
    back.querySelector('[data-prev]').addEventListener('click', prev);
    back.querySelector('[data-next]').addEventListener('click', next);
    const step = back.querySelector('.wz-step');
    step.querySelectorAll('[data-kind]').forEach((b) => b.addEventListener('click', () => { d.status = b.dataset.kind; move(i + 1); }));
    step.querySelectorAll('[data-cat]').forEach((b) => b.addEventListener('click', () => { d.category = b.dataset.cat; move(toSummary ? steps.indexOf('summary') : i + 1); }));
    step.querySelectorAll('[data-idea]').forEach((b) => b.addEventListener('click', () => { step.querySelector('[name="title"]').value = b.dataset.idea; step.querySelector('[name="title"]').focus(); }));
    step.querySelectorAll('[data-goto]').forEach((b) => b.addEventListener('click', () => { toSummary = true; move(steps.indexOf(b.dataset.goto)); }));
    step.querySelectorAll('.wz-input').forEach((inp) => inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); next(); } }));
    step.querySelectorAll('[data-quick]').forEach((b) => b.addEventListener('click', () => {
      const q = b.dataset.quick;
      const input = step.querySelector('[name="date"]');
      if (q === 'none') { input.value = ''; step.querySelector('[name="time"]').value = ''; return; }
      const dt = new Date();
      if (q === 'weekend') dt.setDate(dt.getDate() + ((6 - dt.getDay() + 7) % 7));
      else dt.setDate(dt.getDate() + Number(q));
      input.value = localISO(dt);
    }));
    step.querySelector('[name="multi"]')?.addEventListener('change', (e) => { step.querySelector('#end-wrap').hidden = !e.target.checked; });
    step.querySelector('#opt-add')?.addEventListener('click', () => {
      const date = step.querySelector('[name="optdate"]').value;
      if (!date) return toast('Elige un día');
      d.dateOptions.push({ id: uid(), date, time: step.querySelector('[name="opttime"]').value || null });
      d.dateOptions.sort((a, b) => a.date.localeCompare(b.date));
      dir = 0;
      draw();
    });
    step.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', () => { d.dateOptions = d.dateOptions.filter((o) => o.id !== b.dataset.rm); dir = 0; draw(); }));
    step.querySelector('#paste-maps')?.addEventListener('click', async () => {
      try {
        const loc = parseMapsText(await navigator.clipboard.readText());
        if (!loc) return toast('No hay un enlace de Mapas copiado');
        d.place = loc;
        step.querySelector('[name="place"]').value = loc.name || loc.url;
        toast('Ubicación pegada');
      } catch (_) {
        toast('Pega el enlace en la casilla de arriba');
      }
    });
    step.querySelector('#no-place')?.addEventListener('click', () => { d.place = null; step.querySelector('[name="place"]').value = ''; next(); });
    const focus = step.querySelector('.wz-input');
    if (focus && !isTouch) setTimeout(() => focus.focus(), 250);
  }

  function save() {
    const now = Date.now();
    const fields = { title: d.title, category: d.category || 'otro', status: d.status, date: isProp() ? null : d.date, time: isProp() ? null : d.time, endDate: isProp() ? null : d.endDate, place: d.place, link: /^https?:\/\//i.test(d.link) ? d.link : '', notes: d.notes, dateOptions: isProp() ? d.dateOptions : (existing?.dateOptions || []), updatedAt: now };
    if (existing) {
      const target = S.data.plans.find((p) => p.id === existing.id);
      if (!target) return toast('Este plan ya no está disponible');
      Object.assign(target, fields);
    } else {
      const plan = { ...fields, id: uid(), createdAt: now, createdBy: S.meId, rsvp: isProp() ? {} : { [S.meId]: { v: 'si', at: now } }, votes: {}, attachments: [], checklist: [], expenses: [], deleted: false };
      S.data.plans.push(plan);
      S.notes.push({ kind: isProp() ? 'proposal' : 'plan', ref: plan.id });
    }
    persist();
    closeSheet();
    if (!existing) go(isProp() ? 'propuestas' : 'planes');
    else render();
    toast(existing ? 'Cambios guardados' : isProp() ? 'Propuesta publicada' : 'Plan creado');
  }
  draw();
}

function parseMapsText(text) {
  const raw = String(text || '').trim();
  const m = raw.match(/https?:\/\/(?:maps\.apple(?:\.com)?|maps\.app\.goo\.gl|goo\.gl\/maps|(?:www\.)?google\.[a-z.]+\/maps|maps\.google\.[a-z.]+)[^\s]*/i);
  if (!m) return null;
  const url = m[0].replace(/[),.;]+$/, '').replace(/^http:/, 'https:');
  let name = '';
  let lat = null;
  let lng = null;
  try {
    const u = new URL(url);
    const q = u.searchParams;
    const pair = (v) => String(v || '').match(/^\s*(-?\d{1,3}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/);
    const c = u.pathname.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) || pair(q.get('ll')) || pair(q.get('coordinate')) || pair(q.get('q')) || pair(q.get('query'));
    if (c) { lat = Number(c[1]); lng = Number(c[2]); }
    const place = u.pathname.match(/\/maps\/place\/([^/@]+)/);
    const label = q.get('name') || q.get('q') || q.get('query') || '';
    name = place ? decodeURIComponent(place[1].replace(/\+/g, ' ')) : label;
    if (name && pair(name)) name = '';
  } catch (_) { /* enlace raro: se guarda tal cual */ }
  if (!name) name = raw.replace(m[0], '').split('\n').map((x) => x.trim()).find(Boolean) || '';
  return { name: name.slice(0, 200), url, lat, lng };
}

// ---------- Detalle de un plan ----------
let refreshOpenPlan = () => {};
function openPlan(plan) {
  if (!plan) return;
  const id = plan.id;
  const cur = () => S.data.plans.find((p) => p.id === id);
  const p = cur();
  if (!p) return;
  trackLabel('plan');
  const back = newSheet(false);
  back.innerHTML = `<section class="sheet tall plan-sheet" role="dialog" aria-modal="true" aria-label="${esc(p.title)}" data-plan-id="${esc(id)}">
    <div class="sheet-head"><span class="cat-tile cat-${esc(p.category || 'otro')}">${esc(EMOJIS[p.category] || '✨')}</span><h2>${esc(p.title)}</h2><button class="round-btn" type="button" data-close aria-label="Cerrar">${icon('close', 18)}</button></div>
    <div class="sheet-body" id="plan-body"></div></section>`;
  back.querySelector('[data-close]').addEventListener('click', () => back.remove());
  const body = back.querySelector('#plan-body');

  const draw = () => {
    const c = cur();
    if (!c || !back.isConnected) return;
    const alive = (f) => (c[f] || []).filter((x) => !x.deleted);
    const missing = S.data.members.filter((m) => !c.rsvp?.[m.id]);
    const link = /^https?:\/\//i.test(c.link || '') ? c.link : '';
    body.innerHTML = `
      <div class="list">
        <div class="row static"><span class="row-ic">${icon('calendar', 20)}</span><span class="row-main"><b>${c.status === 'propuesta' ? 'Propuesta: votad la fecha' : esc(c.date ? fmtLong(c.date) : 'Sin fecha')}${c.endDate && c.endDate !== c.date ? ` – ${esc(fmtLong(c.endDate))}` : ''}</b>${c.time ? `<small>A las ${esc(c.time)}</small>` : ''}</span></div>
        ${c.place?.name ? `<a class="row" href="${esc(mapsHref(c.place))}" target="_blank" rel="noopener noreferrer"><span class="row-ic">${icon('pin', 20)}</span><span class="row-main"><b>${esc(c.place.name)}</b><small>Abrir en Mapas</small></span><span class="row-chev">${icon('open', 16)}</span></a>` : ''}
        ${link ? `<a class="row" href="${esc(link)}" target="_blank" rel="noopener noreferrer"><span class="row-ic">${icon('link', 20)}</span><span class="row-main"><b class="ellipsis">${esc(link.replace(/^https?:\/\//, ''))}</b></span><span class="row-chev">${icon('open', 16)}</span></a>` : ''}
        ${c.notes ? `<div class="row static"><span class="row-ic">${icon('note', 20)}</span><span class="row-main"><span class="notes">${esc(c.notes)}</span></span></div>` : ''}
      </div>
      <div class="action-row">
        <button class="chip-btn" type="button" data-a="edit">${icon('edit', 18)}Editar</button>
        <button class="chip-btn" type="button" data-a="share">${icon('share', 18)}Compartir</button>
        <button class="chip-btn" type="button" data-a="ics">${icon('calendar', 18)}Calendario</button>
      </div>
      ${c.status === 'plan' ? `<p class="list-label">¿Vas?</p>${rsvpSeg(c)}
      <div class="list">${S.data.members.map((m) => {
        const v = c.rsvp?.[m.id]?.v;
        return `<div class="row static">${avatar(m, 32)}<span class="row-main"><b>${esc(m.name)}${m.id === S.meId ? ' <em class="tag">Tú</em>' : ''}</b></span><span class="rsvp-tag r-${v || 'none'}">${v === 'si' ? 'Va' : v === 'quiza' ? 'Quizá' : v === 'no' ? 'No va' : 'Sin responder'}</span></div>`;
      }).join('')}</div>
      ${missing.length ? `<p class="muted small pad">Faltan por responder: ${missing.map((m) => esc(m.name)).join(', ')}</p>` : ''}` : ''}

      <p class="list-label">Entradas, fotos y documentos</p>
      <div class="att-grid" id="att-grid">${alive('attachments').map((a) => `<button type="button" class="att" data-att="${esc(a.id)}">${attKind(a) === 'image' ? `<span class="att-img" data-thumb="${esc(a.id)}">${icon('image', 26)}</span>` : `<span class="att-pdf">${icon('file', 28)}<small>${attKind(a) ? 'PDF' : 'No compatible'}</small></span>`}<span class="att-name">${esc(a.name)}</span></button>`).join('')}
        <label class="att add"><span class="att-plus">${icon('plus', 26)}</span><span class="att-name">Añadir foto o PDF</span><input id="att-input" type="file" accept="image/*,application/pdf,.pdf,.heic,.heif" hidden></label></div>

      <p class="list-label">Quién lleva qué</p>
      <div class="list">${alive('checklist').map((x) => `<div class="row static check-row"><label class="check"><input type="checkbox" data-check="${esc(x.id)}" ${x.done ? 'checked' : ''}><i>${icon('check', 14)}</i></label><span class="row-main"><b class="${x.done ? 'done' : ''}">${esc(x.text)}</b><small>${esc(member(x.by)?.name || '')}</small></span><button type="button" class="round-btn ghost" data-del-check="${esc(x.id)}" aria-label="Borrar">${icon('close', 16)}</button></div>`).join('')}
        <form class="row static inline-add" id="check-form"><input name="text" placeholder="Añadir algo que llevar…" aria-label="Algo que llevar"><button type="submit" class="round-btn accent" aria-label="Añadir">${icon('plus', 18)}</button></form></div>

      ${expensesHTML(c)}

      <p class="list-label">Chat del plan</p>
      <div class="plan-chat" id="plan-chat">${S.chat.filter((m) => m.planId === id).map(messageHTML).join('') || '<p class="muted small pad">Aún no hay mensajes.</p>'}</div>
      <form class="composer inline" id="plan-chat-form"><input name="text" placeholder="Escribe al hilo del plan…" aria-label="Mensaje" autocomplete="off"><button type="submit" class="round-btn accent" aria-label="Enviar">${icon('send', 18)}</button></form>

      <button class="danger-btn" type="button" data-a="delete">${icon('trash', 18)} Borrar ${c.status === 'propuesta' ? 'propuesta' : 'plan'}</button>`;
    wire(c);
    loadThumbs(c);
  };

  const wire = (c) => {
    body.querySelectorAll('[data-rsvp]').forEach((b) => b.addEventListener('click', () => { setRsvp(cur(), b.dataset.rsvp); draw(); render(); }));
    body.querySelector('#att-input').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        toast('Subiendo…');
        await putAttachment(cur(), file);
        toast('Guardado y cifrado');
        draw();
      } catch (error) {
        toast(error.userMessage || 'No se pudo subir. Comprueba la conexión e inténtalo de nuevo.');
        console.warn('BingAPP adjunto', error);
      }
    });
    body.querySelectorAll('[data-att]').forEach((b) => b.addEventListener('click', () => openAttachment(cur(), b.dataset.att, draw)));
    body.querySelector('#check-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const text = e.target.elements.text.value.trim();
      const x = cur();
      if (!x || !text) return;
      (x.checklist ||= []).push({ id: uid(), text, by: S.meId, done: false, at: Date.now() });
      x.updatedAt = Date.now();
      persist();
      draw();
    });
    body.querySelectorAll('[data-check]').forEach((inp) => inp.addEventListener('change', () => {
      const x = cur();
      const item = x?.checklist.find((t) => t.id === inp.dataset.check);
      if (!item) return;
      item.done = inp.checked;
      item.at = Date.now();
      x.updatedAt = item.at;
      persist();
      draw();
    }));
    body.querySelectorAll('[data-del-check]').forEach((b) => b.addEventListener('click', () => {
      const x = cur();
      const item = x?.checklist.find((t) => t.id === b.dataset.delCheck);
      if (!item || !confirm('¿Quitar de la lista?')) return;
      item.deleted = true;
      item.at = Date.now();
      x.updatedAt = item.at;
      persist();
      draw();
    }));
    body.querySelectorAll('[data-exp]').forEach((b) => b.addEventListener('click', () => expenseSheet(cur(), b.dataset.exp, draw)));
    body.querySelector('[data-exp-add]')?.addEventListener('click', () => expenseSheet(cur(), null, draw));
    body.querySelector('[data-settle-all]')?.addEventListener('click', () => {
      if (!confirm('¿Marcar todas las cuentas de este plan como saldadas? Dejarán de contar en el bote.')) return;
      setSettled(cur(), true);
      draw();
      toast('Cuentas saldadas');
    });
    body.querySelector('[data-settle-reopen]')?.addEventListener('click', () => { setSettled(cur(), false); draw(); });
    body.querySelector('#plan-chat-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const input = e.target.elements.text;
      const text = input.value.trim();
      if (!text) return;
      input.value = '';
      sendChat(text, id);
    });
    body.querySelector('[data-a="edit"]').addEventListener('click', () => planWizard(cur()));
    body.querySelector('[data-a="share"]').addEventListener('click', () => {
      const x = cur();
      const text = `${EMOJIS[x.category] || '✨'} ${x.title} · ${whenText(x)}${x.place?.name ? ` · 📍 ${x.place.name}` : ''}`;
      if (navigator.share) navigator.share({ title: x.title, text }).catch(() => {});
      else navigator.clipboard?.writeText(text).then(() => toast('Plan copiado'));
    });
    body.querySelector('[data-a="ics"]').addEventListener('click', () => downloadICS(cur()));
    body.querySelector('[data-a="delete"]').addEventListener('click', () => {
      const x = cur();
      if (!x || !confirm(`¿Borrar «${x.title}» para toda la cuadrilla?`)) return;
      x.deleted = true;
      x.updatedAt = Date.now();
      persist();
      closeSheet();
      render();
    });
  };
  refreshOpenPlan = () => {
    if (!back.isConnected) return;
    if (back.querySelector('input:focus, textarea:focus, select:focus') || document.querySelector('.exp-sheet')) return;
    const top = back.querySelector('.sheet-body').scrollTop;
    draw();
    back.querySelector('.sheet-body').scrollTop = top;
  };
  draw();
}
// ---------- Gastos del plan ----------
function expensesHTML(c) {
  const list = (c.expenses || []).filter((x) => !x.deleted).sort((a, b) => (a.createdAt || a.at || 0) - (b.createdAt || b.at || 0));
  const total = list.reduce((t, x) => t + (Number(x.amount) || 0), 0);
  const pending = list.filter((x) => !x.settled);
  const bal = settle(pending);
  const how = (x) => (x.unit === 'each' ? `${money(Number(x.price) || 0)} por persona × ${(x.between || []).length}` : x.split === 'exact' ? 'importes por persona' : `a partes iguales entre ${(x.between || []).length || S.data.members.length}`);
  const rows = list.map((x) => `<button type="button" class="row exp-row${x.settled ? ' settled' : ''}" data-exp="${esc(x.id)}">${avatar(member(x.paidBy) || { name: '?' }, 34)}<span class="row-main"><b>${esc(x.concept)}</b><small>Pagó ${esc(member(x.paidBy)?.name || '¿?')} · ${how(x)}</small></span><span class="exp-amt"><b>${money(Number(x.amount) || 0)}</b>${x.settled ? '<em class="tag ok">Saldado</em>' : ''}</span></button>`).join('');
  let accounts = '';
  if (pending.length) {
    accounts = `<p class="list-label">Cuentas del plan</p>
      <div class="list">${bal.people.filter((x) => x.paid > 0.004 || x.owes > 0.004).map((x) => `<div class="row static">${avatar(member(x.id) || { name: x.name }, 32)}<span class="row-main"><b>${esc(x.name)}</b><small>Ha pagado ${money(x.paid)} · le toca ${money(Math.round(x.owes * 100) / 100)}</small></span><b class="${x.value >= 0 ? 'pos' : 'neg'}">${Math.abs(x.value) < 0.005 ? 'En paz' : `${x.value > 0 ? '+' : '−'}${money(Math.abs(x.value))}`}</b></div>`).join('')}</div>
      ${bal.transfers.length ? `<p class="list-label">Para quedar en paz</p><div class="list">${bal.transfers.map((t) => `<div class="row static"><span class="row-ic">${icon('swap', 20)}</span><span class="row-main"><b>${esc(t.from)} → ${esc(t.to)}</b></span><b>${money(t.amount)}</b></div>`).join('')}</div>` : ''}
      <button class="done-btn wide" type="button" data-settle-all>${icon('check', 18)} Marcar cuentas como saldadas</button>`;
  } else if (list.length) {
    accounts = `<div class="settled-box"><span class="ok-line">${icon('check', 18)} Cuentas saldadas</span><button class="ghost-btn small" type="button" data-settle-reopen>Reabrir</button></div>`;
  }
  return `<p class="list-label">Gastos del plan${list.length ? ` <span class="muted">· total ${money(total)}</span>` : ''}</p>
      <div class="list">${rows}<button type="button" class="row add-row" data-exp-add><span class="row-ic">${icon('plus', 20)}</span><span class="row-main"><b>Añadir gasto</b>${list.length ? '' : '<small>Quién paga qué y cómo se reparte</small>'}</span></button></div>
      ${accounts}`;
}
function setSettled(plan, value) {
  if (!plan) return;
  const now = Date.now();
  for (const x of plan.expenses || []) if (!x.deleted && !!x.settled !== value) { x.settled = value; x.settledAt = value ? now : 0; x.at = now; }
  plan.updatedAt = now;
  persist();
  render();
}
// Hoja encima del plan (sin cerrarlo) para crear o editar un gasto.
function expenseSheet(plan, expId, onDone) {
  if (!plan) return;
  const old = expId ? (plan.expenses || []).find((x) => x.id === expId) : null;
  const people = S.data.members;
  const st = {
    concept: old?.concept || '',
    mode: old?.unit === 'each' ? 'each' : 'total',
    amount: old ? String(old.unit === 'each' ? old.price : old.amount) : '',
    paidBy: old?.paidBy || S.meId,
    split: old?.split === 'exact' ? 'exact' : 'equal',
    between: new Set(old?.between?.length ? old.between : people.map((m) => m.id)),
    shares: { ...(old?.shares || {}) },
    settled: !!old?.settled,
  };
  if (old && st.split === 'equal' && !Object.keys(st.shares).length) {
    for (const [id, v] of expShares(old)) st.shares[id] = String(Math.round(v * 100) / 100);
  }
  const back = document.createElement('div');
  back.className = 'sheet-backdrop stack';
  document.body.append(back);
  const close = () => { back.remove(); onDone?.(); };
  back.addEventListener('click', (e) => { if (e.target === back) close(); });
  const num = (v) => Number(String(v ?? '').replace(',', '.')) || 0;
  const r2 = (n) => Math.round(n * 100) / 100;

  const footer = () => {
    const amount = num(st.amount);
    if (st.mode === 'each') {
      const n = st.between.size;
      return n && amount ? `<span class="pos">${money(amount)} × ${n} ${n === 1 ? 'persona' : 'personas'} = ${money(r2(amount * n))} en total</span>` : 'Marca quién paga este precio';
    }
    if (st.split === 'equal') {
      const n = st.between.size;
      return n && amount ? `${money(r2(amount / n))} cada uno · ${n} ${n === 1 ? 'persona' : 'personas'}` : 'Elige entre quién se reparte';
    }
    const sum = r2(people.reduce((t, m) => t + num(st.shares[m.id]), 0));
    if (!amount) return `Repartido ${money(sum)} · el importe será la suma`;
    const diff = r2(amount - sum);
    return Math.abs(diff) < 0.01 ? `<span class="pos">Cuadra: ${money(sum)} de ${money(amount)}</span>` : `<span class="${diff > 0 ? 'warn' : 'neg'}">Repartido ${money(sum)} de ${money(amount)} · ${diff > 0 ? `faltan ${money(diff)}` : `sobran ${money(-diff)}`}</span>`;
  };
  const splitHTML = () => (st.mode === 'each' || st.split === 'equal'
    ? `<div class="chips">${people.map((m) => `<label class="chip toggle"><input type="checkbox" data-between="${esc(m.id)}" ${st.between.has(m.id) ? 'checked' : ''}><span>${esc(m.name)}</span></label>`).join('')}</div>`
    : `<div class="list share-list">${people.map((m) => `<label class="row static share-row">${avatar(m, 30)}<span class="row-main"><b>${esc(m.name)}</b></span><input type="text" inputmode="decimal" placeholder="0" data-share="${esc(m.id)}" value="${esc(st.shares[m.id] || '')}" aria-label="Le toca a ${esc(m.name)}"><span class="eur">€</span></label>`).join('')}</div>
       <button type="button" class="ghost-btn small" data-fill>Repartir lo que falta a partes iguales</button>`);

  const draw = () => {
    back.innerHTML = `<section class="sheet exp-sheet" role="dialog" aria-modal="true" aria-label="${old ? 'Editar gasto' : 'Nuevo gasto'}">
      <div class="sheet-head"><h2>${old ? 'Editar gasto' : 'Nuevo gasto'}</h2><button class="round-btn" type="button" data-close aria-label="Cerrar">${icon('close', 18)}</button></div>
      <div class="sheet-body exp-form">
        <label class="field"><span>Concepto</span><input name="concept" placeholder="Cena, entradas, gasolina…" value="${esc(st.concept)}" autocomplete="off"></label>
        <div class="seg" role="group" aria-label="Tipo de importe"><button type="button" data-mode="total" class="${st.mode === 'total' ? 'on' : ''}">Total a repartir</button><button type="button" data-mode="each" class="${st.mode === 'each' ? 'on' : ''}">Precio por persona</button></div>
        <label class="field"><span>${st.mode === 'each' ? 'Precio por persona (€) · p. ej. lo que cuesta cada entrada' : 'Importe total (€)'}</span><input name="amount" type="text" inputmode="decimal" placeholder="0,00" value="${esc(st.amount)}"></label>
        <p class="opt-label">¿Quién ha pagado?</p>
        <div class="payer-row">${people.map((m) => `<button type="button" class="payer${st.paidBy === m.id ? ' on' : ''}" data-payer="${esc(m.id)}">${avatar(m, 44)}<span>${esc(m.id === S.meId ? 'Yo' : m.name)}</span></button>`).join('')}</div>
        <p class="opt-label">${st.mode === 'each' ? '¿Para quién?' : '¿Cómo se reparte?'}</p>
        ${st.mode === 'each' ? '' : `<div class="seg" role="group" aria-label="Reparto"><button type="button" data-split="equal" class="${st.split === 'equal' ? 'on' : ''}">A partes iguales</button><button type="button" data-split="exact" class="${st.split === 'exact' ? 'on' : ''}">Por importes</button></div>`}
        <div id="split-box">${splitHTML()}</div>
        <p class="exp-foot" id="exp-foot">${footer()}</p>
        ${old ? `<div class="list switches"><label class="switch-row"><span><b>Saldado</b><small>Ya está pagado entre vosotros: no cuenta en el bote</small></span><input type="checkbox" data-settled ${st.settled ? 'checked' : ''}><i></i></label></div>` : ''}
        <div class="sheet-actions ${old ? 'spread' : ''}">${old ? `<button class="ghost-btn danger" type="button" data-del>${icon('trash', 18)} Borrar</button>` : ''}<button class="done-btn" type="button" data-save>${old ? 'Guardar' : 'Añadir gasto'}</button></div>
      </div></section>`;
    wire();
  };
  const refreshFoot = () => { back.querySelector('#exp-foot').innerHTML = footer(); };
  const wire = () => {
    back.querySelector('[data-close]').addEventListener('click', close);
    back.querySelector('[name=concept]').addEventListener('input', (e) => { st.concept = e.target.value; });
    back.querySelector('[name=amount]').addEventListener('input', (e) => { st.amount = e.target.value; refreshFoot(); });
    back.querySelectorAll('[data-payer]').forEach((b) => b.addEventListener('click', () => {
      st.paidBy = b.dataset.payer;
      back.querySelectorAll('[data-payer]').forEach((x) => x.classList.toggle('on', x === b));
    }));
    back.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => {
      st.mode = b.dataset.mode;
      const top = back.querySelector('.sheet-body').scrollTop;
      draw();
      back.querySelector('.sheet-body').scrollTop = top;
    }));
    back.querySelectorAll('[data-split]').forEach((b) => b.addEventListener('click', () => {
      st.split = b.dataset.split;
      if (st.split === 'exact' && !people.some((m) => num(st.shares[m.id]))) {
        const amount = num(st.amount);
        const ids = [...st.between];
        if (amount && ids.length) for (const id of ids) st.shares[id] = String(r2(amount / ids.length));
      }
      const top = back.querySelector('.sheet-body').scrollTop;
      draw();
      back.querySelector('.sheet-body').scrollTop = top;
    }));
    back.querySelectorAll('[data-between]').forEach((i) => i.addEventListener('change', () => {
      if (i.checked) st.between.add(i.dataset.between); else st.between.delete(i.dataset.between);
      refreshFoot();
    }));
    back.querySelectorAll('[data-share]').forEach((i) => i.addEventListener('input', () => { st.shares[i.dataset.share] = i.value; refreshFoot(); }));
    back.querySelector('[data-fill]')?.addEventListener('click', () => {
      const amount = num(st.amount);
      const sum = people.reduce((t, m) => t + num(st.shares[m.id]), 0);
      const empty = people.filter((m) => !num(st.shares[m.id]));
      if (!amount) return toast('Pon primero el importe');
      if (!empty.length || amount - sum < 0.01) return toast('No queda nada por repartir');
      const each = r2((amount - sum) / empty.length);
      for (const m of empty) st.shares[m.id] = String(each);
      back.querySelectorAll('[data-share]').forEach((i) => { i.value = st.shares[i.dataset.share] || ''; });
      refreshFoot();
    });
    back.querySelector('[data-settled]')?.addEventListener('change', (e) => { st.settled = e.target.checked; });
    back.querySelector('[data-del]')?.addEventListener('click', () => {
      const x = S.data.plans.find((q) => q.id === plan.id);
      const item = x?.expenses?.find((t) => t.id === expId);
      if (!item || !confirm(`¿Borrar el gasto «${item.concept}»?`)) return;
      item.deleted = true;
      item.at = Date.now();
      x.updatedAt = item.at;
      persist();
      render();
      close();
    });
    back.querySelector('[data-save]').addEventListener('click', () => {
      const concept = st.concept.trim();
      let amount = r2(num(st.amount));
      let between = [];
      let shares = null;
      let price = 0;
      if (st.mode === 'each') {
        between = people.map((m) => m.id).filter((id) => st.between.has(id));
        if (!between.length) return toast('Marca para quién es este precio');
        price = amount;
        amount = r2(price * between.length);
      } else if (st.split === 'equal') {
        between = people.map((m) => m.id).filter((id) => st.between.has(id));
        if (!between.length) return toast('Elige al menos una persona para repartir');
      } else {
        shares = {};
        for (const m of people) { const v = r2(num(st.shares[m.id])); if (v > 0) shares[m.id] = v; }
        const sum = r2(Object.values(shares).reduce((t, v) => t + v, 0));
        if (!sum) return toast('Indica cuánto le toca a cada uno');
        if (!amount) amount = sum;
        if (Math.abs(sum - amount) >= 0.01) return toast(`El reparto (${money(sum)}) no cuadra con el importe (${money(amount)})`);
        between = Object.keys(shares);
      }
      if (!concept) return toast('Pon un concepto');
      if (!(amount > 0)) return toast('Pon el importe');
      const x = S.data.plans.find((q) => q.id === plan.id);
      if (!x) return close();
      const now = Date.now();
      const item = { id: old?.id || uid(), concept, amount, paidBy: st.paidBy, unit: st.mode, price: st.mode === 'each' ? price : 0, split: st.mode === 'each' ? 'equal' : st.split, between, shares: st.mode === 'each' ? null : shares, settled: !!(old && st.settled), settledAt: old && st.settled ? (old.settledAt || now) : 0, createdAt: old?.createdAt || old?.at || now, createdBy: old?.createdBy || S.meId, at: now };
      x.expenses = (x.expenses || []).filter((t) => t.id !== item.id).concat(item);
      x.updatedAt = now;
      persist();
      render();
      toast(old ? 'Gasto guardado' : 'Gasto añadido');
      close();
    });
  };
  draw();
  if (!old) setTimeout(() => back.querySelector('[name=concept]')?.focus(), 250);
}
function updatePlanThread(planId) {
  const thread = document.querySelector(`.sheet[data-plan-id="${planId}"] #plan-chat`);
  if (!thread) return;
  thread.innerHTML = S.chat.filter((m) => m.planId === planId).map(messageHTML).join('') || '<p class="muted small pad">Aún no hay mensajes.</p>';
}

function escapeICS(value) {
  return String(value || '').replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
}
// Fecha y hora reales: los datos vienen de otros móviles y en el .ics se escriben tal cual.
const isDay = (v) => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
};
const isTime = (v) => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
function downloadICS(plan) {
  if (!plan) return;
  if (plan.date && !isDay(plan.date)) return toast('La fecha de este plan no es válida. Edítalo y vuelve a ponerla.');
  const day = plan.date || today();
  const date = day.replace(/-/g, '');
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  let start;
  let end;
  if (isTime(plan.time)) {
    start = `DTSTART:${date}T${plan.time.replace(':', '')}00`;
    const e = new Date(`${day}T${plan.time}:00`);
    e.setHours(e.getHours() + 2);
    end = `DTEND:${localISO(e).replace(/-/g, '')}T${String(e.getHours()).padStart(2, '0')}${String(e.getMinutes()).padStart(2, '0')}00`;
  } else {
    start = `DTSTART;VALUE=DATE:${date}`;
    const e = new Date(`${isDay(plan.endDate) && plan.endDate >= day ? plan.endDate : day}T12:00:00`);
    e.setDate(e.getDate() + 1);
    end = `DTEND;VALUE=DATE:${localISO(e).replace(/-/g, '')}`;
  }
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//BingAPP//ES', 'BEGIN:VEVENT', `UID:${escapeICS(plan.id)}@bingapp`, `DTSTAMP:${stamp}`, start, end,
    `SUMMARY:${escapeICS(plan.title)}`, `LOCATION:${escapeICS(plan.place?.name || '')}`, `DESCRIPTION:${escapeICS(plan.notes || '')}`, 'END:VEVENT', 'END:VCALENDAR'];
  const url = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'plan.ics';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// ---------- Adjuntos: entradas, fotos y PDF (cifrados, troceados en el servidor) ----------
function attachmentDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('bingapp-att', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('files');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function cacheAttachment(id, blob) {
  try {
    const db = await attachmentDB();
    await new Promise((resolve, reject) => { const tx = db.transaction('files', 'readwrite'); tx.objectStore('files').put(blob, id); tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
    db.close();
  } catch (_) { /* sin caché: se descargará otra vez */ }
}
async function readAttachmentCache(id) {
  try {
    const db = await attachmentDB();
    const v = await new Promise((resolve, reject) => { const r = db.transaction('files').objectStore('files').get(id); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    db.close();
    return v;
  } catch (_) { return null; }
}
async function deleteAttachmentCache(...ids) {
  if (!ids.length) return;
  try {
    const db = await attachmentDB();
    const files = db.transaction('files', 'readwrite').objectStore('files');
    ids.forEach((id) => files.delete(id));
    db.close();
  } catch (_) { /* */ }
}
// Solo se abren fotos JPEG y PDF, que es lo que sube la app. El tipo viene de los datos de la cuadrilla:
// con otro (p. ej. HTML), «Abrir en otra pestaña» ejecutaría el archivo como si fuera de la app.
const attKind = (a) => (a?.type === 'image/jpeg' ? 'image' : a?.type === 'application/pdf' ? 'pdf' : '');
const isImageFile = (f) => (f.type || '').startsWith('image/') || /\.(jpe?g|png|gif|webp|heic|heif|avif)$/i.test(f.name || '');
const isPdfFile = (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name || '');
const userError = (msg) => Object.assign(new Error(msg), { userMessage: msg });
// Las fotos se reducen (lado mayor 2000 px, JPEG): las del móvil pesan mucho y así caben de sobra.
async function compressImage(file) {
  let img;
  try { img = await loadImage(file); } catch (_) {
    throw userError(/heic|heif/i.test(file.type + file.name) ? 'Este navegador no abre fotos HEIC. Prueba a hacer una captura o a exportarla como JPEG.' : 'No se pudo leer esa imagen.');
  }
  const w = img.width || img.naturalWidth;
  const h = img.height || img.naturalHeight;
  const scale = Math.min(1, 2000 / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  img.close?.();
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.84));
}
async function aesKey(usage, acct = active) {
  return crypto.subtle.importKey('raw', unb64(acct.key), 'AES-GCM', false, [usage]);
}
async function putAttachment(plan, file) {
  if (!plan) throw userError('Este plan ya no está disponible.');
  const image = isImageFile(file);
  if (!image && !isPdfFile(file)) throw userError('Solo se pueden añadir fotos (imágenes) y PDF.');
  let blob = file;
  if (image) blob = await compressImage(file);
  if (!blob) throw userError('No se pudo preparar la imagen.');
  if (blob.size > 3.9 * 1024 * 1024) throw userError('El archivo pasa de 3,9 MB. Elige uno más pequeño.');
  const id = uid().replace(/[^a-z0-9]/gi, '').toLowerCase();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey('encrypt'), await blob.arrayBuffer());
  const payload = new Uint8Array(12 + ct.byteLength);
  payload.set(iv);
  payload.set(new Uint8Array(ct), 12);
  const parts = b64(payload).match(/.{1,680000}/g) || [];
  if (parts.length > 8) throw userError('El archivo es demasiado grande.');
  try {
    for (let i = 0; i < parts.length; i++) await api('att-put', { id, i, n: parts.length, data: parts[i] });
  } catch (e) {
    api('att-del', { id }).catch(() => {}); // que no se queden ocupando sitio las partes ya subidas
    if (e.message === 'quota') throw userError('La cuadrilla ha llenado su espacio para fotos y documentos. Borra alguno que ya no haga falta y vuelve a intentarlo.');
    throw e;
  }
  await cacheAttachment(id, blob);
  const target = S.data.plans.find((p) => p.id === plan.id);
  if (!target) return;
  const at = Date.now();
  (target.attachments ||= []).push({ id, name: (file.name || (image ? 'foto.jpg' : 'documento.pdf')).replace(/\.(heic|heif|png|webp|gif|avif)$/i, '.jpg').slice(0, 120), type: image ? 'image/jpeg' : 'application/pdf', size: blob.size, n: parts.length, by: S.meId, at });
  target.updatedAt = at;
  persist();
}
async function getAttachment(meta) {
  if (!attKind(meta)) throw userError('Este tipo de archivo no es compatible.');
  let cached = await readAttachmentCache(meta.id);
  if (cached) return cached.type === meta.type ? cached : new Blob([cached], { type: meta.type });
  let encoded = '';
  for (let i = 0; i < meta.n; i++) encoded += (await api('att-get', { id: meta.id, i })).data;
  const bytes = unb64(encoded);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, await aesKey('decrypt'), bytes.slice(12));
  cached = new Blob([plain], { type: meta.type });
  await cacheAttachment(meta.id, cached);
  return cached;
}
const thumbUrls = new Map();
async function loadThumbs(plan) {
  for (const a of (plan.attachments || []).filter((x) => !x.deleted && attKind(x) === 'image')) {
    try {
      if (!thumbUrls.has(a.id)) thumbUrls.set(a.id, URL.createObjectURL(await getAttachment(a)));
      document.querySelectorAll(`[data-thumb="${a.id}"]`).forEach((el) => { el.innerHTML = `<img src="${thumbUrls.get(a.id)}" alt="">`; });
    } catch (_) { /* se queda el icono */ }
  }
}
// Visor emergente: la foto o el PDF dentro de la app, con botón de pantalla completa.
async function openAttachment(plan, attId, redraw) {
  const meta = plan?.attachments.find((a) => a.id === attId);
  if (!meta) return;
  const view = document.createElement('div');
  view.className = 'viewer';
  view.innerHTML = `<div class="viewer-card" role="dialog" aria-modal="true" aria-label="${esc(meta.name)}">
    <div class="viewer-top"><span class="viewer-name">${esc(meta.name)}</span>
      <span class="vz-ctl" role="group" aria-label="Zoom" hidden><button class="round-btn" type="button" data-z="out" aria-label="Reducir">−</button><span class="vz-val">100 %</span><button class="round-btn" type="button" data-z="in" aria-label="Ampliar">+</button></span>
      <button class="round-btn" type="button" data-v="full" aria-label="Pantalla completa">${icon('expand', 18)}</button>
      <button class="round-btn" type="button" data-v="more" aria-label="Más">${icon('more', 18)}</button>
      <button class="round-btn" type="button" data-v="close" aria-label="Cerrar">${icon('close', 18)}</button></div>
    <div class="viewer-body"><div class="spinner"></div></div>
  </div>`;
  document.body.append(view);
  let url = '';
  const close = () => {
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    view.remove();
    if (url && !thumbUrls.has(meta.id)) setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  view.addEventListener('click', (e) => { if (e.target === view) close(); });
  view.querySelector('[data-v="close"]').addEventListener('click', close);
  view.querySelector('[data-v="full"]').addEventListener('click', () => {
    const full = !view.classList.contains('full');
    view.classList.toggle('full', full);
    view.querySelector('[data-v="full"]').innerHTML = icon(full ? 'shrink' : 'expand', 18);
    if (full) view.requestFullscreen?.().catch(() => {});
    else if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  });
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && view.classList.contains('full') && view.isConnected) {
      view.classList.remove('full');
      view.querySelector('[data-v="full"]').innerHTML = icon('expand', 18);
    }
  });
  view.querySelector('[data-v="more"]').addEventListener('click', () => {
    const menu = view.querySelector('.viewer-menu');
    if (menu) return menu.remove();
    const m = document.createElement('div');
    m.className = 'viewer-menu';
    m.innerHTML = `<button type="button" data-m="open">${icon('open', 18)} Abrir en otra pestaña</button>
      <button type="button" data-m="share">${icon('share', 18)} Compartir o guardar</button>
      <button type="button" data-m="del" class="danger">${icon('trash', 18)} Borrar</button>`;
    view.querySelector('.viewer-card').append(m);
    m.querySelector('[data-m="open"]').addEventListener('click', () => { if (url) window.open(url, '_blank', 'noopener'); m.remove(); });
    m.querySelector('[data-m="share"]').addEventListener('click', async () => {
      m.remove();
      try {
        const blob = await getAttachment(meta);
        const file = new File([blob], meta.name, { type: meta.type });
        if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: meta.name });
        else { const a = document.createElement('a'); a.href = url; a.download = meta.name; a.click(); }
      } catch (_) { /* cancelado */ }
    });
    m.querySelector('[data-m="del"]').addEventListener('click', async () => {
      m.remove();
      if (!confirm(`¿Borrar «${meta.name}» para toda la cuadrilla?`)) return;
      try { await api('att-del', { id: meta.id }); } catch (_) { return toast('No se pudo borrar del servidor'); }
      const x = S.data.plans.find((p) => p.id === plan.id);
      const item = x?.attachments.find((a) => a.id === meta.id);
      if (item) { item.deleted = true; item.at = Date.now(); x.updatedAt = item.at; }
      await deleteAttachmentCache(meta.id);
      persist();
      close();
      redraw?.();
    });
  });
  try {
    const blob = await getAttachment(meta);
    url = thumbUrls.get(meta.id) || URL.createObjectURL(blob);
    const bodyEl = view.querySelector('.viewer-body');
    const isImg = attKind(meta) === 'image';
    bodyEl.innerHTML = `<div class="vz-box"><div class="vz-inner">${isImg ? `<img src="${url}" alt="${esc(meta.name)}" class="viewer-img">` : '<p class="vz-loading">Cargando…</p>'}</div></div>`;
    bodyEl.classList.add('zoomable');
    const box = bodyEl.querySelector('.vz-box');
    const inner = bodyEl.querySelector('.vz-inner');
    view.querySelector('.vz-ctl').hidden = false;
    const pdfView = isImg ? null : renderPdfPages(blob, box, inner);
    setupZoom(view, box, inner, (z) => pdfView?.then((pv) => pv?.render(z)));
    view.querySelector('[data-v="full"]').addEventListener('click', () => setTimeout(() => pdfView?.then((pv) => pv?.render(pv.z || 1)), 350));
  } catch (e) {
    view.querySelector('.viewer-body').innerHTML = `<p class="muted small pad">${esc(e.userMessage || 'No se pudo abrir el archivo. Comprueba la conexión.')}</p>`;
  }
}

// Zoom del visor (como PayCTRL): pellizco con dos dedos centrado donde se pellizca, doble toque
// (100 % ↔ 250 %) y botones − / +. Al soltar, el PDF se vuelve a dibujar con más resolución.
function setupZoom(view, box, inner, onSettle) {
  const MIN = 1, MAX = 5;
  let z = 1, settle = 0;
  const label = view.querySelector('.vz-val');
  const apply = (nz, cx = box.clientWidth / 2, cy = box.clientHeight / 2) => {
    nz = Math.min(MAX, Math.max(MIN, nz));
    if (Math.abs(nz - z) < 0.001) return;
    const ox = box.scrollLeft + cx, oy = box.scrollTop + cy;
    const k = nz / z;
    z = nz;
    inner.style.width = `${z * 100}%`;
    box.classList.toggle('zoomed', z > 1.001);
    box.scrollLeft = ox * k - cx;
    box.scrollTop = oy * k - cy;
    label.textContent = `${Math.round(z * 100)} %`;
    clearTimeout(settle);
    settle = setTimeout(() => onSettle(z), 250);
  };
  const local = (x, y) => { const r = box.getBoundingClientRect(); return [x - r.left, y - r.top]; };
  view.querySelector('[data-z="in"]').addEventListener('click', () => apply(z + 0.5));
  view.querySelector('[data-z="out"]').addEventListener('click', () => apply(z - 0.5));
  box.addEventListener('dblclick', (e) => apply(z > 1 ? 1 : 2.5, ...local(e.clientX, e.clientY)));
  let pinch = null, lastTap = 0, moved = false;
  const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  const mid = (t) => local((t[0].clientX + t[1].clientX) / 2, (t[0].clientY + t[1].clientY) / 2);
  box.addEventListener('touchstart', (e) => {
    moved = false;
    if (e.touches.length === 2) pinch = { d: dist(e.touches), z };
  }, { passive: true });
  box.addEventListener('touchmove', (e) => {
    moved = true;
    if (e.touches.length !== 2 || !pinch) return;
    e.preventDefault();
    apply(pinch.z * dist(e.touches) / pinch.d, ...mid(e.touches));
  }, { passive: false });
  box.addEventListener('touchend', (e) => {
    if (e.touches.length < 2) pinch = null;
    if (e.touches.length || e.changedTouches.length !== 1 || moved) return;
    const now = Date.now();
    if (now - lastTap < 300) {
      e.preventDefault();
      const t = e.changedTouches[0];
      apply(z > 1 ? 1 : 2.5, ...local(t.clientX, t.clientY));
      lastTap = 0;
    } else lastTap = now;
  });
}
// El PDF se dibuja con pdf.js (vendor/, solo se carga al abrir uno) en lienzos, página a página: así se
// ve igual en el iPhone, que no muestra bien los PDF dentro de la página.
function loadScript(src) {
  return new Promise((resolve, reject) => {
    const el = document.createElement('script');
    el.src = src;
    el.onload = resolve;
    el.onerror = () => reject(new Error('script'));
    document.head.append(el);
  });
}
async function loadPdfJs() {
  if (!window.pdfjsLib) await loadScript('vendor/pdf.min.js');
  window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';
  return window.pdfjsLib;
}
async function renderPdfPages(blob, box, inner) {
  try {
    const lib = await loadPdfJs();
    const pdf = await lib.getDocument({ data: await blob.arrayBuffer(), isEvalSupported: false }).promise;
    inner.replaceChildren();
    const ratio = Math.min(window.devicePixelRatio || 1, 3);
    const pages = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const canvas = document.createElement('canvas');
      canvas.className = 'vz-page';
      canvas.setAttribute('aria-label', `Página ${n} de ${pdf.numPages}`);
      inner.append(canvas);
      pages.push({ page, canvas });
    }
    let gen = 0;
    const view = { z: 1, render: null };
    view.render = async (z = 1) => {
      view.z = z;
      const my = ++gen;
      const width = (box.clientWidth || 320) * z;
      for (const { page, canvas } of pages) {
        if (my !== gen || !box.isConnected) return;
        const base = page.getViewport({ scale: 1 });
        const scale = Math.min((width / base.width) * ratio, 4096 / base.width);
        const vp = page.getViewport({ scale });
        const off = document.createElement('canvas');
        off.width = Math.floor(vp.width);
        off.height = Math.floor(vp.height);
        await page.render({ canvasContext: off.getContext('2d'), viewport: vp }).promise;
        if (my !== gen) return;
        canvas.width = off.width;
        canvas.height = off.height;
        canvas.getContext('2d').drawImage(off, 0, 0);
      }
    };
    await view.render(1);
    return view;
  } catch (e) {
    console.warn('BingAPP pdf', e);
    inner.innerHTML = '<p class="vz-loading">No se ha podido mostrar el PDF. Usa ⋯ › Abrir o Compartir.</p>';
    return null;
  }
}

// ---------- Chat ----------
function messageHTML(m) {
  const author = member(m.by);
  const own = m.by === S.meId;
  return `<div class="msg${own ? ' mine' : ''}">${own ? '' : avatar(author || { name: '?' }, 30)}<div class="bubble">${own ? '' : `<small class="who" style="color:${esc(safeColor(author?.color))}">${esc(author?.name || 'Alguien')}</small>`}<p>${esc(m.text)}</p><small class="time">${new Date(m.at).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}${m.seq ? '' : ' · enviando'}</small>${m.planId && tab === 'chat' ? `<a href="#" data-open-plan="${esc(m.planId)}">Ver plan</a>` : ''}</div></div>`;
}
function renderChat(host) {
  host.innerHTML = `<div class="chat-log" id="chat-log"></div>
    <form id="chat-form" class="composer"><textarea name="text" rows="1" placeholder="Mensaje para ${esc(active.name)}…" aria-label="Mensaje"></textarea><button type="submit" class="round-btn accent" aria-label="Enviar">${icon('send', 20)}</button></form>`;
  $('chat-log').dataset.sig = '';
  updateChatLog(true);
  const form = $('chat-form');
  const ta = form.elements.text;
  ta.addEventListener('input', () => { ta.style.height = 'auto'; ta.style.height = `${Math.min(120, ta.scrollHeight)}px`; });
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !isTouch) { e.preventDefault(); form.requestSubmit(); } });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = ta.value.trim();
    if (!text) return;
    ta.value = '';
    ta.style.height = 'auto';
    sendChat(text, null);
  });
}
function updateChatLog(force = false) {
  if (tab !== 'chat' || screenMode) return;
  const log = $('chat-log');
  if (!log) return;
  const msgs = S.chat.filter((m) => !m.planId);
  const sig = msgs.map((m) => `${m.seq || 'l'}:${m.id}`).join('|') + S.data.members.map((m) => m.updatedAt).join();
  if (!force && log.dataset.sig === sig) return;
  const atBottom = force || window.innerHeight + window.scrollY >= document.body.scrollHeight - 80;
  const days = new Map();
  msgs.forEach((m) => {
    const day = cap(new Date(m.at).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }));
    if (!days.has(day)) days.set(day, []);
    days.get(day).push(m);
  });
  log.innerHTML = [...days.entries()].map(([day, list]) => `<div class="day-divider"><span>${esc(day)}</span></div>${list.map(messageHTML).join('')}`).join('')
    || '<div class="chat-empty"><span>👋</span><p>Rompe el hielo. ¿Qué plan proponemos?</p></div>';
  log.dataset.sig = sig;
  wirePlanRows(log);
  if (atBottom) requestAnimationFrame(() => window.scrollTo(0, document.body.scrollHeight));
  markChatRead();
}
function markChatRead(g = active) {
  const st = store(g);
  st.chatRead = st.chat.reduce((h, m) => Math.max(h, Number(m.seq) || 0), 0);
  localStorage.setItem(gk(g, 'chatRead'), String(st.chatRead));
  updateBadges();
}
async function sendChat(text, planId) {
  if (!active || !S.meId) return;
  const g = active;
  const st = S;
  const message = { id: uid(), by: st.meId, text: String(text).slice(0, 4000), planId: planId || null, at: Date.now() };
  const queue = read(gk(g, 'queue'), []);
  queue.push(message);
  write(gk(g, 'queue'), queue);
  st.chat.push(message);
  saveChat(g, st);
  updateChatLog(true);
  if (planId) updatePlanThread(planId);
  await flushChat(g);
}
async function flushChat(g) {
  const queue = read(gk(g, 'queue'), []);
  if (!queue.length) return;
  const st = store(g);
  while (queue.length) {
    const message = queue[0];
    try {
      const res = await api('chat-send', { msg: await encrypt(message, g) }, g);
      const cached = st.chat.find((m) => m.id === message.id);
      if (cached) cached.seq = res.seq;
      queue.shift();
      write(gk(g, 'queue'), queue);
      saveChat(g, st);
      notify(g, 'chat', String(res.seq));
    } catch (_) {
      break;
    }
  }
  if (g === active) { updateChatLog(); if (message0PlanOpen()) updatePlanThread(message0PlanOpen()); }
}
const message0PlanOpen = () => document.querySelector('.sheet[data-plan-id]')?.dataset.planId;
async function pullChat(g) {
  if (!g) return;
  await flushChat(g);
  const st = store(g);
  let from = st.chatSeq;
  let changed = false;
  try {
    let full = true;
    while (full) {
      const res = await api('chat-pull', { from }, g);
      const msgs = res.msgs || [];
      for (const item of msgs) {
        const seq = Number(item.seq) || 0;
        from = Math.max(from, seq);
        try {
          const message = await decrypt(item.ct, g);
          message.seq = seq;
          const dup = st.chat.find((m) => m.id === message.id || m.seq === seq);
          if (dup) { if (dup.seq !== seq) changed = true; Object.assign(dup, message); } else { st.chat.push(message); changed = true; }
        } catch (_) { /* mensaje ilegible: se salta */ }
      }
      st.chatSeq = from;
      localStorage.setItem(gk(g, 'chatSeq'), String(from));
      full = msgs.length === 200;
    }
    if (changed) saveChat(g, st);
    if (g === active) {
      updateChatLog();
      const open = message0PlanOpen();
      if (open) updatePlanThread(open);
    }
    updateBadges();
  } catch (_) { /* se reintentará */ }
}

// ---------- Cuadrilla ----------
function renderGroup(host) {
  const expenses = alivePlans().flatMap((p) => (p.expenses || []).filter((x) => !x.deleted));
  const pending = expenses.filter((x) => !x.settled);
  const bal = settle(pending);
  const people = S.data.members;
  host.innerHTML = `<section class="group-card">
      <button type="button" class="gc-avatar" data-edit-icon aria-label="Cambiar el icono">${groupAvatar(active, 88)}<span class="gc-cam">${icon('camera', 16)}</span></button>
      <h1>${esc(active.name)}</h1>
      <p class="muted">${people.length} ${people.length === 1 ? 'persona' : 'personas'}${groups.length > 1 ? ` · cuadrilla ${groups.indexOf(active) + 1} de ${groups.length}` : ''}</p>
      <div class="gc-actions"><button class="chip-btn" type="button" data-invite>${icon('share', 18)}Invitar</button><button class="chip-btn" type="button" data-edit-icon>${icon('camera', 18)}Icono</button><button class="chip-btn" type="button" data-switch>${icon('swap', 18)}Cuadrillas</button></div>
    </section>
    <p class="list-label">Miembros</p>
    <div class="list">${people.map((m) => `<button type="button" class="row" ${m.id === S.meId ? 'data-me' : ''}>${avatar(m, 40)}<span class="row-main"><b>${esc(m.name)}${m.id === S.meId ? ' <em class="tag">Tú</em>' : ''}</b>${m.id === S.meId ? '<small>Toca para cambiar tu foto o tu nombre</small>' : ''}</span>${m.id === S.meId ? `<span class="row-chev">${icon('chevron', 16)}</span>` : ''}</button>`).join('') || '<p class="muted small pad">Aún no hay miembros.</p>'}</div>
    <p class="list-label">Bote de la cuadrilla <span class="muted">· ${pending.length} ${pending.length === 1 ? 'gasto pendiente' : 'gastos pendientes'}${expenses.length > pending.length ? ` · ${expenses.length - pending.length} saldados` : ''}</span></p>
    <div class="list">${bal.people.filter((x) => Math.abs(x.value) > 0.004).map((x) => `<div class="row static">${avatar(member(x.id) || { name: x.name }, 32)}<span class="row-main"><b>${esc(x.name)}</b></span><b class="${x.value >= 0 ? 'pos' : 'neg'}">${x.value >= 0 ? '+' : '−'}${money(Math.abs(x.value))}</b></div>`).join('') || (expenses.length ? '<p class="ok-line pad">Todas las cuentas están saldadas 🎉</p>' : '<p class="muted small pad">Los gastos que apuntéis en cada plan aparecerán aquí.</p>')}</div>
    ${bal.transfers.length ? `<p class="list-label">Para quedar en paz</p><div class="list">${bal.transfers.map((t) => `<div class="row static"><span class="row-ic">${icon('wallet', 20)}</span><span class="row-main"><b>${esc(t.from)} → ${esc(t.to)}</b></span><b>${money(t.amount)}</b></div>`).join('')}</div>` : ''}
    <div class="bottom-space"></div>`;
  host.querySelectorAll('[data-edit-icon]').forEach((b) => b.addEventListener('click', groupIconSheet));
  host.querySelector('[data-invite]').addEventListener('click', inviteShare);
  host.querySelector('[data-switch]').addEventListener('click', groupSwitcher);
  host.querySelector('[data-me]')?.addEventListener('click', profileSheet);
}
function inviteShare() {
  const text = `Únete a mi cuadrilla «${active.name}» en BingAPP: ${location.origin}${location.pathname}\nEntra con el nombre «${active.name}» y la contraseña, que te la paso por privado.`;
  if (navigator.share) navigator.share({ title: 'Invitación a BingAPP', text }).catch(() => {});
  else navigator.clipboard?.writeText(text).then(() => toast('Invitación copiada'));
}
const money = (n) => new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(n);
// Lo que le toca a cada uno de un gasto: a partes iguales entre «between» o importes por persona («shares»).
function expShares(x, st = S) {
  const amount = Number(x.amount) || 0;
  if (x.split === 'exact' && x.shares && typeof x.shares === 'object') return Object.entries(x.shares).map(([id, v]) => [id, Number(v) || 0]).filter(([, v]) => v > 0);
  const ppl = x.between?.length ? x.between : st.data.members.map((m) => m.id);
  return ppl.map((id) => [id, amount / ppl.length]);
}
function settle(expenses) {
  const balances = new Map(S.data.members.map((m) => [m.id, 0]));
  const paid = new Map();
  const owes = new Map();
  for (const x of expenses) {
    if (x.settled) continue;
    const amount = Number(x.amount) || 0;
    const shares = expShares(x);
    if (!shares.length) continue;
    balances.set(x.paidBy, (balances.get(x.paidBy) || 0) + amount);
    paid.set(x.paidBy, (paid.get(x.paidBy) || 0) + amount);
    for (const [id, v] of shares) {
      balances.set(id, (balances.get(id) || 0) - v);
      owes.set(id, (owes.get(id) || 0) + v);
    }
  }
  const people = [...balances.entries()].map(([id, value]) => ({ id, name: member(id)?.name || 'Miembro', value: Math.round(value * 100) / 100, paid: paid.get(id) || 0, owes: owes.get(id) || 0 })).sort((a, b) => b.value - a.value);
  const debtors = people.filter((p) => p.value < -0.005).map((p) => ({ ...p, amount: -p.value }));
  const creditors = people.filter((p) => p.value > 0.005).map((p) => ({ ...p, amount: p.value }));
  const transfers = [];
  let a = 0;
  let b = 0;
  while (a < debtors.length && b < creditors.length) {
    const amount = Math.min(debtors[a].amount, creditors[b].amount);
    if (amount >= 0.01) transfers.push({ from: debtors[a].name, to: creditors[b].name, amount: Math.round(amount * 100) / 100 });
    debtors[a].amount -= amount;
    creditors[b].amount -= amount;
    if (debtors[a].amount < 0.01) a++;
    if (creditors[b].amount < 0.01) b++;
  }
  return { people, transfers };
}

// ---------- Menú ⋯ ----------
function openMenu() {
  const menu = $('menu');
  if (!menu.hidden) { closeMenu(); return; }
  // Con cuadrilla, por bloques (`items`) que despliegan sus opciones debajo; solo uno abierto a la vez.
  const items = active ? [
    { label: 'Invitar a la cuadrilla', icon: 'share', run: inviteShare },
    { label: 'Cuadrilla', icon: 'group', items: [
      { label: 'Icono de la cuadrilla', run: groupIconSheet },
      { label: 'Añadir otra cuadrilla', run: addGroupSheet },
    ] },
    { label: 'Ajustes', icon: 'gear', items: [
      { label: 'Mi perfil', run: profileSheet },
      { label: 'Avisos', run: pushSheet },
      { label: 'Opciones de visualización', run: displaySheet },
    ] },
    { label: 'Copias', icon: 'save', items: [
      { label: 'Exportar copia', run: exportBackup },
      { label: 'Importar copia', run: () => $('import-input').click() },
    ] },
    { label: 'Ayuda', icon: 'help', items: [
      { label: 'Instrucciones de uso', run: () => { screenMode = 'help'; render(); window.scrollTo(0, 0); } },
      { label: 'Información', run: openInfoSheet },
    ] },
    { label: 'Salir de esta cuadrilla', icon: 'logout', run: leaveGroup, danger: true },
  ] : [
    { label: 'Opciones de visualización', icon: 'palette', run: displaySheet },
    { label: 'Instrucciones de uso', icon: 'help', run: () => { screenMode = 'help'; render(); window.scrollTo(0, 0); } },
    { label: 'Información', icon: 'info', run: openInfoSheet },
  ];
  menu.innerHTML = items.map((m, i) => (m.items ? `
    <button class="menu-item menu-group" role="menuitem" type="button" aria-expanded="false" data-g="${i}">${icon(m.icon, 20)}<span>${m.label}</span><i class="menu-chev">${icon('chevron', 16)}</i></button>
    <div class="menu-sub" role="group" aria-label="${m.label}" inert><div>
      ${m.items.map((x, j) => `<button class="menu-item" role="menuitem" type="button" data-i="${i}" data-j="${j}"><span>${x.label}</span></button>`).join('')}
    </div></div>`
    : `<button class="menu-item${m.danger ? ' danger' : ''}" role="menuitem" type="button" data-i="${i}">${icon(m.icon, 20)}<span>${m.label}</span></button>`)).join('');
  const blocks = [...menu.querySelectorAll('.menu-group')];
  blocks.forEach((g) => g.addEventListener('click', () => {
    const open = g.getAttribute('aria-expanded') !== 'true';
    blocks.forEach((x) => {
      const on = x === g && open;
      x.setAttribute('aria-expanded', String(on));
      x.nextElementSibling.inert = !on;
    });
  }));
  menu.querySelectorAll('.menu-item[data-i]').forEach((b) => b.addEventListener('click', () => {
    const m = items[b.dataset.i];
    const it = b.dataset.j === undefined ? m : m.items[b.dataset.j];
    closeMenu();
    trackLabel(it.label);
    it.run();
  }));
  const r = $('menu-btn').getBoundingClientRect();
  menu.style.top = `${r.bottom + 6}px`;
  menu.style.right = `${Math.max(8, window.innerWidth - r.right)}px`;
  menu.style.maxHeight = `${Math.max(160, window.innerHeight - r.bottom - 18)}px`;
  menu.hidden = false;
  menu.scrollTop = 0;
  $('menu-btn').setAttribute('aria-expanded', 'true');
}
function closeMenu() {
  $('menu').hidden = true;
  $('menu-btn').setAttribute('aria-expanded', 'false');
}
$('menu-btn').addEventListener('click', (e) => { e.stopPropagation(); openMenu(); });
document.addEventListener('click', (e) => { if (!$('menu').hidden && !e.target.closest('#menu')) closeMenu(); });
window.addEventListener('resize', closeMenu);

function leaveGroup() {
  if (!confirm(`¿Salir de «${active.name}» en este dispositivo? Se borran los datos guardados aquí; la cuadrilla sigue existiendo y podrás volver a entrar con su contraseña.`)) return;
  const g = active;
  const attIds = new Set(S.data.plans.flatMap((p) => (p.attachments || []).map((a) => a.id)).filter(Boolean));
  leavePush(g);
  for (const f of ['data', 'chat', 'chatSeq', 'chatRead', 'queue', 'me']) localStorage.removeItem(gk(g, f));
  stores.delete(g.group);
  groups = groups.filter((x) => x !== g);
  saveGroups();
  active = groups[0] || null;
  S = active ? store(active) : null;
  if (active) localStorage.setItem(ACTIVE_KEY, active.group); else localStorage.removeItem(ACTIVE_KEY);
  screenMode = null;
  tab = 'planes';
  closeSheet();
  render();
  updateSwState();
  // Fotos y PDF guardados aquí: se borran los de esta cuadrilla, salvo los que también use otra.
  for (const other of groups) for (const p of store(other).data.plans) for (const a of p.attachments || []) attIds.delete(a.id);
  for (const id of attIds) if (thumbUrls.has(id)) { URL.revokeObjectURL(thumbUrls.get(id)); thumbUrls.delete(id); }
  if (groups.length) deleteAttachmentCache(...attIds);
  else indexedDB.deleteDatabase('bingapp-att');
}
function exportBackup() {
  const blob = new Blob([JSON.stringify({ app: 'bingapp', group: active.name, members: S.data.members, plans: S.data.plans, info: S.data.info }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `bingapp-${active.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
$('import-input').addEventListener('change', async (e) => {
  try {
    const obj = JSON.parse(await e.target.files[0].text());
    if (!Array.isArray(obj.members) || !Array.isArray(obj.plans)) throw new Error('bad');
    if (!confirm(`¿Importar esta copia en «${active.name}»? Se mezclará con lo que ya hay.`)) return;
    S.data = cleanData(merge(S.data, cleanData({ members: obj.members, plans: obj.plans, info: obj.info })));
    persist();
    render();
    toast('Copia importada');
  } catch (_) {
    toast('El archivo no parece una copia de BingAPP');
  }
  e.target.value = '';
});

// ---------- Opciones de visualización: solo el modo ----------
let displayPrefs = { theme: 'auto' };
const systemScheme = matchMedia('(prefers-color-scheme: light)');
function applyDisplay(p) {
  displayPrefs = { theme: ['auto', 'light', 'dark'].includes(p?.theme) ? p.theme : 'auto' };
  document.documentElement.dataset.ui = 'apple';
  const theme = displayPrefs.theme === 'auto' ? (systemScheme.matches ? 'light' : 'dark') : displayPrefs.theme;
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#f2f2f7' : '#000000');
}
systemScheme.addEventListener('change', () => { if (displayPrefs.theme === 'auto') applyDisplay(displayPrefs); });
function displaySheet() {
  const back = newSheet();
  const draw = () => {
    back.innerHTML = `<div class="sheet fam-sheet" role="dialog" aria-modal="true" aria-label="Opciones de visualización">
      <h2 class="sheet-title">Opciones de visualización</h2>
      <p class="opt-label">Modo</p>
      <div class="seg" role="group" aria-label="Modo">${[['dark', 'Oscuro'], ['light', 'Claro'], ['auto', 'Automático']].map(([v, l]) => `<button type="button" data-theme-opt="${v}" class="${displayPrefs.theme === v ? 'on' : ''}" aria-pressed="${displayPrefs.theme === v}">${l}</button>`).join('')}</div>
      <p class="muted small">${displayPrefs.theme === 'auto' ? 'Sigue el modo claro u oscuro del sistema.' : '&nbsp;'}</p>
      <div class="sheet-actions"><button class="done-btn" type="button">Listo</button></div>
    </div>`;
    back.querySelectorAll('[data-theme-opt]').forEach((b) => b.addEventListener('click', () => { applyDisplay({ theme: b.dataset.themeOpt }); write(DISPLAY_KEY, displayPrefs); draw(); }));
    back.querySelector('.done-btn').addEventListener('click', closeSheet);
  };
  draw();
}

// ---------- Información ----------
function openInfoSheet() {
  const back = newSheet(true);
  back.innerHTML = `<div class="sheet fam-sheet" role="dialog" aria-modal="true" aria-label="Información">
    <span class="install-logo">${window.BingLogo?.svg?.(56) || ''}</span>
    <h2 class="sheet-title">BingAPP</h2>
    <p class="small muted">Versión ${APP_VERSION} · by OmT Finance</p>
    <p class="small">Los planes de tus cuadrillas en un solo sitio: fechas, lugares, entradas y fotos, propuestas para votar, chat, avisos y el bote de gastos con quién debe a quién.</p>
    <p class="small muted">Todo se cifra en este dispositivo con la contraseña de cada cuadrilla antes de sincronizarse: el servidor solo guarda datos cifrados que no puede leer. Los avisos llegan vacíos y se componen en tu móvil.</p>
    <div class="sheet-actions"><button type="button" class="done-btn">Cerrar</button></div>
  </div>`;
  back.querySelector('.done-btn').addEventListener('click', closeSheet);
}

// ---------- Instrucciones de uso (pantalla propia, como en PayCTRL) ----------
const HELP = [
  { icon: 'sparkle', title: 'Primeros pasos', items: [
    '<b>Instálala en el móvil</b> para abrirla como una app más (y para recibir avisos): en el iPhone o iPad, desde Safari, botón Compartir › <b>Añadir a pantalla de inicio</b>; en Android, desde Chrome, menú ⋮ › <b>Instalar aplicación</b>.',
    'Entra en tu cuadrilla con su <b>nombre</b> y la <b>contraseña compartida</b>. Para crear una nueva solo eliges nombre y contraseña (al menos 10 caracteres), y se los pasas a tus amigos.',
    'Después elige <b>quién eres</b> o crea tu perfil. Si no pones foto ni emoji, se ve la <b>inicial</b> de tu nombre.',
  ] },
  { icon: 'swap', title: 'Varias cuadrillas', items: [
    'Puedes estar en todas las cuadrillas que quieras: <b>⋯ › Cuadrilla › Añadir otra cuadrilla</b>.',
    '<b>Desliza la pantalla a los lados</b> para pasar de una a otra; los puntos de arriba indican en cuál estás.',
    'Tocando el <b>nombre de la cuadrilla</b>, arriba, ves la lista de todas, con los mensajes sin leer, y puedes cambiar su icono.',
    'Cada cuadrilla tiene sus planes, su chat, su bote y tu perfil, por separado.',
  ] },
  { icon: 'calendar', title: 'Planes', items: [
    'Pulsa <b>Nuevo plan</b> y responde paso a paso: tipo, nombre, cuándo, dónde y notas. Al final ves un <b>resumen</b> donde puedes cambiar cualquier cosa antes de crearlo.',
    'La tarjeta de colores es el <b>próximo plan</b>: tócala para ver un resumen y decir si vas.',
    'Dentro de cada plan: lugar (con el enlace de Google Maps o Apple Maps), <b>Voy / Quizá / No voy</b>, entradas y fotos, quién lleva qué, gastos y un chat propio.',
  ] },
  { icon: 'ticket', title: 'Entradas y fotos', items: [
    'En el plan, <b>Añadir foto o PDF</b>: entradas, reservas, capturas o fotos del plan. Se cifran antes de subirse.',
    'Toca una para verla en grande; el botón de las cuatro esquinas la pone en <b>pantalla completa</b>. Con doble toque se amplía la foto.',
    'Desde el botón ⋯ del visor se puede abrir aparte, compartir, guardar o borrar.',
  ] },
  { icon: 'vote', title: 'Propuestas', items: [
    'Si no tenéis fecha, crea una <b>Nueva propuesta</b> con varias opciones de día y hora.',
    'Cada uno toca las fechas que le vienen bien; la barra muestra cuántos votos lleva cada una.',
    'Cuando esté claro, <b>Confirmar plan</b>: eliges la fecha definitiva, pasa a Planes y se avisa a la cuadrilla.',
  ] },
  { icon: 'chat', title: 'Chat', items: [
    'Un chat general por cuadrilla y un hilo dentro de cada plan. El número en la pestaña son los mensajes sin leer.',
  ] },
  { icon: 'bell', title: 'Avisos', items: [
    'En <b>⋯ › Ajustes › Avisos</b> actívalos en este dispositivo. En el iPhone hace falta tener la app <b>instalada en la pantalla de inicio</b>.',
    'Elige qué te avisa: planes y propuestas nuevas, mensajes del chat y <b>recordatorios</b> de tus planes la víspera a las 20:00 y el mismo día (2 horas antes, o a las 10:00 si no tiene hora).',
    'No hace falta apuntar nada en el calendario: los recordatorios los manda BingAPP. Los de los planes a los que has dicho «No voy» no llegan.',
  ] },
  { icon: 'wallet', title: 'Bote y gastos', items: [
    'Apunta los gastos dentro de cada plan: concepto, importe, quién pagó y entre quiénes se reparte.',
    'En <b>Cuadrilla</b> ves el bote: el saldo de cada uno y las transferencias para quedar en paz.',
  ] },
  { icon: 'lock', title: 'Privacidad y copias', items: [
    'Todo se cifra en tu dispositivo con la contraseña de la cuadrilla: el servidor no puede leer ni planes, ni mensajes, ni fotos.',
    '<b>⋯ › Copias › Exportar copia</b> guarda los planes de la cuadrilla en un archivo; <b>Importar copia</b> los recupera.',
    '<b>⋯ › Salir de esta cuadrilla</b> borra sus datos de este dispositivo; podrás volver a entrar con la contraseña.',
  ] },
];
const helpOpen = new Set();
function renderHelp(host) {
  host.innerHTML = `<section class="page-head"><p class="muted">Toca cada apartado para ver cómo funciona.</p></section>
    <section class="help-list">${HELP.map((h, i) => `
      <details class="help-sec" data-h="${i}" ${helpOpen.has(i) ? 'open' : ''}>
        <summary><span class="cat-icon">${icon(h.icon, 20)}</span><b>${h.title}</b><span class="help-chev">${icon('plus', 18)}</span></summary>
        <ul>${h.items.map((t) => `<li>${t}</li>`).join('')}</ul>
      </details>`).join('')}</section>
    <div class="bottom-space"></div>`;
  host.querySelectorAll('.help-sec').forEach((d) => d.addEventListener('toggle', () => {
    const i = Number(d.dataset.h);
    if (d.open) helpOpen.add(i); else helpOpen.delete(i);
  }));
}

// ---------- Avisos push ----------
let pushPrefs = { device: '', on: false, plans: true, chat: true, eve: true, day: true, ...read(PUSH_KEY, {}) };
if (!/^[a-f0-9]{32}$/.test(pushPrefs.device)) {
  pushPrefs.device = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
  write(PUSH_KEY, pushPrefs);
}
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const isAndroid = /Android/.test(navigator.userAgent);
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
async function pushApi(action, extra = {}) {
  const res = await fetch(PUSH_API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, device: pushPrefs.device, ...extra }) });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(out.error || `http-${res.status}`); e.status = res.status; throw e; }
  return out;
}
// El resto de la cuadrilla recibe el aviso (si lo tienen activado). Funciona aunque este móvil no tenga avisos.
function notify(g, kind, ref) {
  pushApi('notify', { group: g.group, auth: g.auth, kind, ref }).catch(() => {});
}
function joinPush(g) {
  if (!pushPrefs.on) return;
  pushApi('join', { group: g.group, auth: g.auth, prefs: { plans: pushPrefs.plans, chat: pushPrefs.chat } }).catch(() => {});
}
function leavePush(g) {
  if (!pushPrefs.on) return;
  pushApi('leave', { group: g.group, auth: g.auth }).catch(() => {});
}
const b64uToBytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
async function enablePush() {
  if (!pushSupported()) throw userError(isIOS && !isStandalone() ? 'En el iPhone, primero añade BingAPP a la pantalla de inicio y ábrela desde su icono.' : 'Este navegador no admite avisos.');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw userError('No has dado permiso para los avisos. Actívalo en los ajustes del navegador.');
  const reg = await navigator.serviceWorker.ready;
  const { publicKey } = await pushApi('key');
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uToBytes(publicKey) });
  await pushApi('subscribe', { sub: sub.toJSON() });
  pushPrefs.on = true;
  write(PUSH_KEY, pushPrefs);
  for (const g of groups) await pushApi('join', { group: g.group, auth: g.auth, prefs: { plans: pushPrefs.plans, chat: pushPrefs.chat } }).catch(() => {});
  await updateSwState(true);
}
async function disablePush() {
  try { await pushApi('unsubscribe'); } catch (_) { /* */ }
  try { const reg = await navigator.serviceWorker.ready; await (await reg.pushManager.getSubscription())?.unsubscribe(); } catch (_) { /* */ }
  pushPrefs.on = false;
  write(PUSH_KEY, pushPrefs);
}
function pushSheet() {
  const back = newSheet();
  const draw = (busy = false) => {
    const denied = 'Notification' in window && Notification.permission === 'denied';
    let status;
    if (pushPrefs.on) status = '<p class="ok-line">✓ Avisos activados en este dispositivo</p>';
    else if (isIOS && !isStandalone()) status = '<p class="warn-line">En el iPhone, los avisos solo funcionan con BingAPP añadida a la pantalla de inicio (Compartir › Añadir a pantalla de inicio) y abierta desde su icono.</p>';
    else if (!pushSupported()) status = '<p class="warn-line">Este navegador no admite avisos.</p>';
    else if (denied) status = '<p class="warn-line">Los avisos están bloqueados para BingAPP en los ajustes del navegador o del sistema.</p>';
    else status = '<p class="muted small">Recibe en este dispositivo los planes nuevos, los mensajes y los recordatorios, sin apuntar nada en el calendario.</p>';
    const sw = (k, label, sub) => `<label class="switch-row"><span><b>${label}</b><small>${sub}</small></span><input type="checkbox" data-pref="${k}" ${pushPrefs[k] ? 'checked' : ''} ${pushPrefs.on ? '' : 'disabled'} /><i></i></label>`;
    back.innerHTML = `<div class="sheet fam-sheet" role="dialog" aria-modal="true" aria-label="Avisos">
      <h2 class="sheet-title">Avisos</h2>
      ${status}
      ${pushPrefs.on ? '' : `<button class="primary-btn" type="button" data-en ${busy ? 'disabled' : ''}>${busy ? 'Activando…' : `${icon('bell', 18)} Activar avisos`}</button>`}
      <div class="list switches">
        ${sw('plans', 'Planes y propuestas nuevas', 'Cuando alguien crea o confirma un plan')}
        ${sw('chat', 'Mensajes del chat', 'De todas tus cuadrillas')}
        ${sw('eve', 'Recordatorio la víspera', 'El día anterior a las 20:00')}
        ${sw('day', 'Recordatorio el mismo día', '2 horas antes (o a las 10:00 si no hay hora)')}
      </div>
      ${pushPrefs.on ? `<div class="sheet-actions spread"><button class="text-btn danger" type="button" data-off>Desactivar</button><button class="ghost-btn" type="button" data-test>Probar aviso</button><button class="done-btn" type="button" data-x>Listo</button></div>` : '<div class="sheet-actions"><button class="done-btn" type="button" data-x>Cerrar</button></div>'}
    </div>`;
    back.querySelector('[data-x]').addEventListener('click', closeSheet);
    back.querySelector('[data-en]')?.addEventListener('click', async () => {
      draw(true);
      try { await enablePush(); toast('Avisos activados'); } catch (e) { toast(e.userMessage || 'No se pudieron activar los avisos'); console.warn(e); }
      draw();
      render();
    });
    back.querySelector('[data-off]')?.addEventListener('click', async () => { await disablePush(); draw(); render(); toast('Avisos desactivados'); });
    back.querySelector('[data-test]')?.addEventListener('click', async () => {
      try { await pushApi('test'); toast('Aviso de prueba enviado'); } catch (_) { toast('No se pudo enviar. Prueba a desactivar y activar.'); }
    });
    back.querySelectorAll('[data-pref]').forEach((inp) => inp.addEventListener('change', () => {
      pushPrefs[inp.dataset.pref] = inp.checked;
      write(PUSH_KEY, pushPrefs);
      if (inp.dataset.pref === 'plans' || inp.dataset.pref === 'chat') groups.forEach(joinPush);
      else updateSwState(true);
    }));
  };
  draw();
}

// Lo que necesita el service worker para componer los avisos (en IndexedDB) y las horas de los
// recordatorios (al servidor, solo las horas).
function swDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('bingapp-sw', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
let swTimer = 0;
let lastTimes = '';
function updateSwState(force = false) {
  clearTimeout(swTimer);
  swTimer = setTimeout(async () => {
    const state = {
      device: pushPrefs.device,
      remind: { eve: pushPrefs.eve, day: pushPrefs.day },
      groups: groups.map((g) => {
        const st = store(g);
        return {
          group: g.group, auth: g.auth, key: g.key, name: g.name,
          members: Object.fromEntries(st.data.members.map((m) => [m.id, m.name])),
          plans: st.data.plans.filter((p) => !p.deleted && p.status === 'plan' && p.date && p.date >= localISO(new Date(Date.now() - 864e5)))
            .map((p) => ({ id: p.id, title: p.title, emoji: EMOJIS[p.category] || '✨', date: p.date, time: p.time, place: p.place?.name || '', status: p.status, deleted: false, mine: p.rsvp?.[st.meId]?.v || '' })),
        };
      }),
    };
    try {
      const db = await swDB();
      await new Promise((resolve) => { const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put(state, 'state'); tx.oncomplete = resolve; tx.onerror = resolve; });
      db.close();
    } catch (_) { /* */ }
    if (!pushPrefs.on) return;
    const times = [...new Set(BingRemind.reminderSlots(state).map((s) => s.at))].filter((t) => t > Date.now()).slice(0, 300);
    const sig = times.join(',');
    if (!force && sig === lastTimes) return;
    try { await pushApi('schedule', { times }); lastTimes = sig; } catch (_) { /* se reintentará */ }
  }, force ? 50 : 2000);
}

// ---------- Aviso: añadir a la pantalla de inicio (solo móvil) ----------
function maybeShowInstallHint() {
  if (!(isIOS || isAndroid) || isStandalone()) return;
  if (read(INSTALL_HINT_KEY, null) === 'off' || document.querySelector('.sheet-backdrop')) return;
  const steps = isIOS
    ? [['share', 'Pulsa el botón <b>Compartir</b> de Safari (abajo en el iPhone, arriba en el iPad).'], ['add', 'Desliza hacia abajo y elige <b>Añadir a pantalla de inicio</b>.'], ['check', 'Pulsa <b>Añadir</b>. Así además podrás recibir avisos.']]
    : [['more', 'Pulsa el menú <b>⋮</b> de Chrome, arriba a la derecha.'], ['add', 'Elige <b>Añadir a pantalla de inicio</b> o <b>Instalar aplicación</b>.'], ['check', 'Confirma con <b>Instalar</b>. El icono aparecerá junto a tus apps.']];
  const back = newSheet(true);
  back.innerHTML = `<div class="sheet fam-sheet install-sheet" role="dialog" aria-modal="true" aria-labelledby="install-title">
    <span class="install-logo">${window.BingLogo?.svg?.(56) || ''}</span>
    <h2 class="sheet-title" id="install-title">Añade BingAPP a tu pantalla de inicio</h2>
    <p class="muted small">Así la abrirás como una app más, a pantalla completa y con un solo toque.</p>
    <ol class="install-steps">${steps.map(([ic, text]) => `<li><span class="step-icon">${icon(ic, 20)}</span><span>${text}</span></li>`).join('')}</ol>
    <div class="install-footer"><label class="no-more"><input type="checkbox" id="install-no-more" /> No mostrar más</label><button class="done-btn" type="button" id="install-ok">Aceptar</button></div>
  </div>`;
  back.querySelector('#install-ok').addEventListener('click', () => {
    if (back.querySelector('#install-no-more').checked) write(INSTALL_HINT_KEY, 'off');
    closeSheet();
  });
}

// ---------- Cifrado (AES-GCM) y servidor ----------
const enc = new TextEncoder();
const dec = new TextDecoder();
const hex = (b) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');
const b64 = (b) => { let s = ''; new Uint8Array(b).forEach((x) => { s += String.fromCharCode(x); }); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function sha256hex(s) { return hex(await crypto.subtle.digest('SHA-256', enc.encode(s))); }
async function derive(pass, salt) {
  const base = await crypto.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveBits']);
  return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: ITERATIONS }, base, 256);
}
async function encrypt(obj, acct = active) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey('encrypt', acct), enc.encode(JSON.stringify(obj)));
  const payload = new Uint8Array(12 + ct.byteLength);
  payload.set(iv);
  payload.set(new Uint8Array(ct), 12);
  return b64(payload);
}
async function decrypt(blob, acct = active) {
  const payload = unb64(blob);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: payload.slice(0, 12) }, await aesKey('decrypt', acct), payload.slice(12));
  return JSON.parse(dec.decode(plain));
}
async function api(action, extra = {}, acct = active) {
  const res = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, group: acct.group, auth: acct.auth, ...extra }) });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(out.error || `http-${res.status}`); e.status = res.status; throw e; }
  return out;
}
function errorMessage(e) {
  return ({ exists: 'Esa cuadrilla ya existe. Prueba a entrar.', auth: 'Nombre de cuadrilla o contraseña incorrectos.', 'too-many': 'Demasiados intentos. Espera un rato.', 'not-configured': 'La nube todavía no está configurada.', storage: 'No se pudo guardar en el servidor.' })[e.message]
    || 'No se pudo conectar. Comprueba tu conexión e inténtalo de nuevo.';
}

function merge(a, b) {
  const membersById = new Map();
  for (const p of [...(a.members || []), ...(b.members || [])]) {
    const old = membersById.get(p.id);
    if (!old || (p.updatedAt || 0) > (old.updatedAt || 0)) membersById.set(p.id, cleanMember(p));
  }
  const all = [...(a.plans || []), ...(b.plans || [])];
  const plansById = new Map();
  for (const p of all) {
    const old = plansById.get(p.id);
    if (!old || (p.updatedAt || 0) > (old.updatedAt || 0)) plansById.set(p.id, { ...p });
  }
  for (const [id, plan] of plansById) {
    const versions = all.filter((x) => x.id === id);
    plan.rsvp = {};
    plan.votes = {};
    for (const v of versions) {
      for (const [mid, r] of Object.entries(v.rsvp || {})) if (!plan.rsvp[mid] || (r.at || 0) > (plan.rsvp[mid].at || 0)) plan.rsvp[mid] = r;
      for (const [mid, r] of Object.entries(v.votes || {})) if (!plan.votes[mid] || (r.at || 0) > (plan.votes[mid].at || 0)) plan.votes[mid] = r;
    }
    for (const field of ['checklist', 'expenses', 'attachments']) {
      const byId = new Map();
      for (const e of versions.flatMap((v) => v[field] || [])) {
        const prev = byId.get(e.id);
        if (!prev || (e.at || 0) > (prev.at || 0)) byId.set(e.id, e);
      }
      plan[field] = [...byId.values()];
    }
    if (versions.some((v) => v.deleted && (v.updatedAt || 0) >= (plan.updatedAt || 0))) plan.deleted = true;
  }
  const ia = a.info || {};
  const ib = b.info || {};
  return { members: [...membersById.values()], plans: [...plansById.values()], info: (ib.updatedAt || 0) > (ia.updatedAt || 0) ? ib : ia };
}

async function syncGroup(g, interactive = false) {
  if (!g || !groups.includes(g)) return;
  const st = store(g);
  if (st.syncing) { st.again = true; return; }
  st.syncing = true;
  try {
    for (let attempt = 0; attempt < 4; attempt++) {
      const remote = await api('pull', {}, g);
      st.rev = remote.rev || 0;
      const cloud = remote.blob ? cleanData(await decrypt(remote.blob, g)) : cleanData(null);
      const merged = cleanData(merge(st.data, cloud));
      if (JSON.stringify(merged) !== JSON.stringify(st.data)) {
        st.data = merged;
        write(gk(g, 'data'), st.data);
        if (g === active) {
          if (!st.meId && st.data.members.length && !document.querySelector('.sheet-backdrop')) chooseMember();
          else if (tab === 'chat' && !screenMode) { updateChrome(); updateChatLog(); }
          else if (!document.querySelector('.wizard')) render();
          refreshOpenPlan();
        } else updateChrome();
        updateSwState();
      }
      if (JSON.stringify(merged) === JSON.stringify(cloud)) break;
      try {
        const res = await api('push', { blob: await encrypt(merged, g), baseRev: st.rev }, g);
        st.rev = res.rev;
        break;
      } catch (e) {
        if (e.status !== 409) throw e;
      }
    }
    // Avisos pendientes (plan nuevo, propuesta…): ya está en el servidor, el resto lo puede leer.
    while (st.notes.length) { const n = st.notes.shift(); notify(g, n.kind, n.ref); }
    await pullChat(g);
  } catch (e) {
    console.warn('BingAPP sync', e);
    if (interactive) toast(errorMessage(e));
  } finally {
    st.syncing = false;
    if (st.again) { st.again = false; queuePush(g); }
  }
}
function queuePush(g = active) {
  if (!g) return;
  const st = store(g);
  clearTimeout(st.timer);
  st.timer = setTimeout(() => syncGroup(g), 1200);
}

// ---------- Pantalla de inicio ----------
const SHINE_DELAY_MS = 900, SHINE_CYCLE_MS = 2400;
const SPLASH_HOLD_MS = SHINE_DELAY_MS + SHINE_CYCLE_MS * 0.41 + 100;
const SPLASH_OUT_MS = 700;
function enterApp() {
  const body = document.body;
  if (!$('splash') || body.classList.contains('entering')) return;
  body.classList.add('entering');
  setTimeout(() => {
    $('splash').remove();
    body.classList.remove('booting', 'entering');
    if (active && (!S.meId || !member(S.meId))) chooseMember();
    else maybeShowInstallHint();
  }, SPLASH_OUT_MS);
}

// Al tocar un aviso: abrir su cuadrilla y su plan o pestaña.
function openFromNotice(d) {
  if (!d) return;
  const g = groups.find((x) => d.g && x.group.startsWith(d.g.slice(0, 16)));
  if (g && g !== active) switchGroup(g, 1);
  if (d.tab) go(d.tab);
  if (d.plan) { const p = S?.data.plans.find((x) => x.id === d.plan); if (p) openPlan(p); }
}
navigator.serviceWorker?.addEventListener('message', (e) => { if (e.data?.type === 'open') openFromNotice(e.data); });

// ---------- Arranque ----------
document.querySelectorAll('[data-logo]').forEach((el) => { el.innerHTML = window.BingLogo?.svg?.(Number(el.dataset.logo)) || ''; });
$('app-version').textContent = `Versión ${APP_VERSION}`;
applyDisplay(read(DISPLAY_KEY, { theme: 'auto' }));
if (location.hash.startsWith('#g=')) {
  const q = new URLSearchParams(location.hash.slice(1));
  const g = groups.find((x) => x.group.startsWith(q.get('g')));
  if (g) { active = g; S = store(g); }
  history.replaceState(null, '', location.pathname);
  setTimeout(() => openFromNotice({ g: q.get('g'), plan: q.get('plan'), tab: q.get('tab') }), SPLASH_HOLD_MS + SPLASH_OUT_MS + 50);
}
render();
groups.forEach((g) => syncGroup(g));
updateSwState();
setTimeout(enterApp, SPLASH_HOLD_MS);
document.addEventListener('gesturestart', (e) => e.preventDefault());
// Siempre en vertical. Android (app instalada) bloquea el giro con el manifiesto y con esto; iOS no deja
// bloquearlo desde una web, así que allí, en horizontal, la app se tapa con el aviso de boot.js.
const lockPortrait = () => { try { screen.orientation?.lock?.('portrait')?.catch?.(() => {}); } catch (_) { /* no se puede */ } };
lockPortrait();
document.addEventListener('pointerdown', lockPortrait, { once: true });
if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
window.addEventListener('online', () => groups.forEach((g) => syncGroup(g)));
document.addEventListener('visibilitychange', () => { if (!document.hidden && active) { syncGroup(active); updateSwState(); } });
setInterval(() => { if (!document.hidden && active) syncGroup(active); }, 20000);
setInterval(() => { if (!document.hidden) groups.filter((g) => g !== active).forEach((g) => syncGroup(g)); }, 90000);
setInterval(() => { if (!document.hidden && active && tab === 'chat' && !screenMode) pullChat(active); }, 4000);
