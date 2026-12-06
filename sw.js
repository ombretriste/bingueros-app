// Cambia la versión al modificar archivos para que los móviles descarguen la nueva versión
const CACHE = 'bingapp-v0.5.0';
const ASSETS = [
  './',
  'index.html',
  'styles.css',
  'logo.css',
  'logo.js',
  'remind.js',
  'app.js',
  'boot.js',
  'manifest.webmanifest',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
  'icons/icon-maskable-512.png',
];
importScripts('remind.js');

// Se guarda archivo a archivo: si uno falla, el resto queda disponible sin conexión.
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => Promise.allSettled(ASSETS.map((a) => cache.addAll([a]))))
  );
  self.skipWaiting();
});

// Solo se borran cachés antiguas de BingAPP.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('bingapp-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Red primero (para recibir actualizaciones); caché si no hay conexión. La API nunca se cachea.
self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.match(/\/api\/|^\/_vercel\//)) return;
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          event.waitUntil(caches.open(CACHE).then((cache) => cache.put(request, copy)));
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(request, { ignoreSearch: request.mode === 'navigate' });
        if (cached) return cached;
        if (request.mode === 'navigate') {
          const home = await caches.match('./') || await caches.match('index.html');
          if (home) return home;
        }
        return Response.error();
      })
  );
});

// ---------- Avisos ----------
// La app deja en IndexedDB («bingapp-sw»/kv/«state») lo necesario: el dispositivo, las cuadrillas con su
// clave (para descifrar aquí mismo) y un resumen de los planes. El push llega vacío: se pregunta al
// servidor qué ha pasado y se compone el texto en el móvil.

function idb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('bingapp-sw', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function kvGet(key) {
  const db = await idb();
  return new Promise((resolve) => {
    const r = db.transaction('kv').objectStore('kv').get(key);
    r.onsuccess = () => { resolve(r.result); db.close(); };
    r.onerror = () => { resolve(undefined); db.close(); };
  });
}
async function kvSet(key, value) {
  const db = await idb();
  return new Promise((resolve) => {
    const tx = db.transaction('kv', 'readwrite');
    tx.objectStore('kv').put(value, key);
    tx.oncomplete = () => { resolve(); db.close(); };
    tx.onerror = () => { resolve(); db.close(); };
  });
}

const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function decrypt(blob, keyB64) {
  const payload = unb64(blob);
  const key = await crypto.subtle.importKey('raw', unb64(keyB64), 'AES-GCM', false, ['decrypt']);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: payload.slice(0, 12) }, key, payload.slice(12));
  return JSON.parse(new TextDecoder().decode(plain));
}
async function post(path, body) {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`http-${res.status}`);
  return res.json();
}
const EMOJIS = { cena: '🍽️', fiesta: '🎉', concierto: '🎵', viaje: '✈️', deporte: '⚽', cultura: '🎭', escapada: '🌄', otro: '✨' };
const fmtDate = (d) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' }) : 'sin fecha');

async function describe(event, state) {
  const g = (state.groups || []).find((x) => x.group === event.g);
  if (!g) return null;
  const base = { tag: `${event.g.slice(0, 8)}-${event.k}`, data: { g: event.g } };
  try {
    if (event.k === 'chat') {
      const seq = Number(event.ref) || 0;
      const out = await post('api/sync', { action: 'chat-pull', group: g.group, auth: g.auth, from: Math.max(0, seq - 1) });
      const row = (out.msgs || []).find((m) => m.seq === seq) || (out.msgs || []).slice(-1)[0];
      if (!row) return { ...base, title: g.name, body: 'Nuevo mensaje en el chat' };
      const msg = await decrypt(row.ct, g.key);
      const who = g.members?.[msg.by] || 'Alguien';
      return { ...base, title: `${who} · ${g.name}`, body: String(msg.text || '').slice(0, 180), data: { g: event.g, tab: 'chat', plan: msg.planId || null } };
    }
    const remote = await post('api/sync', { action: 'pull', group: g.group, auth: g.auth });
    const blob = remote.blob ? await decrypt(remote.blob, g.key) : { plans: [] };
    const p = (blob.plans || []).find((x) => x.id === event.ref);
    if (!p) return { ...base, title: g.name, body: 'Hay novedades en la cuadrilla' };
    const who = (blob.members || []).find((m) => m.id === p.createdBy)?.name || 'Alguien';
    const emoji = EMOJIS[p.category] || '✨';
    const when = p.date ? `${fmtDate(p.date)}${p.time ? ` · ${p.time}` : ''}` : '';
    if (event.k === 'proposal') return { ...base, title: `Nueva propuesta en ${g.name}`, body: `${emoji} ${p.title} · ${who} propone fechas: ¡vota!`, data: { g: event.g, tab: 'propuestas' } };
    if (event.k === 'confirmed') return { ...base, title: `Plan confirmado en ${g.name}`, body: `${emoji} ${p.title}${when ? ` · ${when}` : ''}`, data: { g: event.g, plan: p.id } };
    return { ...base, title: `Nuevo plan en ${g.name}`, body: `${emoji} ${p.title}${when ? ` · ${when}` : ''} · de ${who}`, data: { g: event.g, plan: p.id } };
  } catch (_) {
    return { ...base, title: g.name, body: event.k === 'chat' ? 'Nuevo mensaje en el chat' : 'Hay un plan nuevo en la cuadrilla' };
  }
}

async function dueReminders(state) {
  const now = Date.now();
  const shown = (await kvGet('shown')) || {};
  const due = self.BingRemind.reminderSlots(state, now - 3 * 3600e3)
    .filter((s) => s.at <= now + 5 * 60e3 && s.at > now - 3 * 3600e3 && !shown[s.key]);
  for (const s of due) shown[s.key] = now;
  for (const k of Object.keys(shown)) if (shown[k] < now - 7 * 864e5) delete shown[k];
  await kvSet('shown', shown);
  return due.map((s) => ({ tag: s.key, title: s.title, body: s.body, data: { g: s.g, plan: s.plan } }));
}

async function handlePush() {
  const state = (await kvGet('state')) || {};
  let events = [];
  try {
    if (state.device) events = (await post('api/push', { action: 'inbox', device: state.device })).events || [];
  } catch (_) { /* sin red: se enseña un aviso genérico */ }
  const notes = [];
  for (const ev of events.slice().reverse()) {
    if (ev.k === 'remind') notes.push(...(await dueReminders(state)));
    else if (ev.k === 'test') notes.push({ tag: 'test', title: 'BingAPP', body: '¡Los avisos funcionan! 🎉', data: {} });
    else {
      const n = await describe(ev, state);
      if (n) notes.push(n);
    }
  }
  // Safari retira el permiso si un push no enseña nada: siempre se muestra algo.
  if (!notes.length) notes.push({ tag: 'bingapp', title: 'BingAPP', body: 'Hay novedades en tus cuadrillas', data: {} });
  const seen = new Set();
  for (const n of notes) {
    if (seen.has(n.tag + n.body)) continue;
    seen.add(n.tag + n.body);
    await self.registration.showNotification(n.title, {
      body: n.body, tag: n.tag, data: n.data, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png',
    });
  }
}
self.addEventListener('push', (event) => event.waitUntil(handlePush()));

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const d = event.notification.data || {};
  const hash = d.g ? `#g=${d.g.slice(0, 16)}${d.plan ? `&plan=${d.plan}` : ''}${d.tab ? `&tab=${d.tab}` : ''}` : '';
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if ('focus' in c) {
        c.postMessage({ type: 'open', ...d });
        return c.focus();
      }
    }
    return self.clients.openWindow(`./${hash}`);
  })());
});
