// Función serverless de Vercel: avisos push de BingAPP (como TaskCTRL).
//
// El servidor NO conoce los planes ni los mensajes (llegan cifrados a /api/sync). Los avisos van
// vacíos: el service worker del móvil pregunta qué ha pasado (`inbox`), lee y descifra en el propio
// dispositivo lo que toque y compone la notificación. Aquí solo se guardan identificadores al azar.
//
//   GET  /api/push            -> { configured, lastRun } (comprobación)
//   GET  /api/push?run        -> envía los recordatorios cuya hora ha llegado (cron cada 5 min; no hace nada
//                                si la última pasada empezó hace menos de un minuto)
//   POST /api/push { action, device, ... }
//     key                                   -> { publicKey }
//     subscribe   { sub }                   -> { ok }   suscripción push del dispositivo
//     join        { group, auth, prefs }    -> { ok }   recibir avisos de esa cuadrilla
//     leave       { group, auth }           -> { ok }
//     notify      { group, auth, kind, ref } -> { sent }  avisa al resto de dispositivos de la cuadrilla
//     schedule    { times }                 -> { ok, count }  horas de los recordatorios (sustituye)
//     inbox                                 -> { events }  qué avisar (y se vacía)
//     test                                  -> { ok }
//     unsubscribe                           -> { ok }
//
// `device`: 32 caracteres hex creados al azar en el dispositivo. Claves en Redis con prefijo «bing:».
// Las claves VAPID se crean solas la primera vez («bing:vapid»).

const { configured, redis, clientIp, checkGroup, AUTH_ERRORS, sha256hex, webcrypto: crypto } = require('./_guard.js');

const DEVICE = /^[a-f0-9]{32}$/;
const REF = /^[a-z0-9]{1,40}$/i;
const KINDS = new Set(['chat', 'plan', 'proposal', 'confirmed']);
const MAX_TIMES = 300;
const MAX_AHEAD_MS = 40 * 864e5;
const PUSH_TTL_S = 6 * 3600;
const INBOX_MAX = 20;
const PUSH_TIMEOUT_MS = 5000;
const RUN_GAP_S = 55;          // separación mínima entre dos pasadas de recordatorios
const MAX_NEW_DEVICES = 20;    // dispositivos nuevos por IP y hora
const MAX_NOTIFY = 60;         // avisos por cuadrilla y minuto

// Servicios de avisos de los navegadores (Chrome y Android, Safari, Firefox, Edge). Solo se envía a
// ellos: si no, cualquiera podría usar este servidor para llamar a otras direcciones.
const PUSH_HOSTS = ['fcm.googleapis.com'];
const PUSH_DOMAINS = ['.push.apple.com', '.push.services.mozilla.com', '.notify.windows.com'];
function validEndpoint(endpoint) {
  if (typeof endpoint !== 'string' || endpoint.length > 2000) return false;
  let u;
  try { u = new URL(endpoint); } catch { return false; }
  if (u.protocol !== 'https:' || u.port || u.username || u.password) return false;
  return PUSH_HOSTS.includes(u.hostname) || PUSH_DOMAINS.some((d) => u.hostname.endsWith(d));
}

// Guarda la suscripción. Renovar la de un dispositivo ya conocido no cuenta para el límite.
const SUBSCRIBE_SCRIPT = `
if redis.call('EXISTS', KEYS[1]) == 0 then
  if tonumber(redis.call('GET', KEYS[3]) or '0') >= tonumber(ARGV[3]) then return 0 end
  if redis.call('INCR', KEYS[3]) == 1 then redis.call('EXPIRE', KEYS[3], 3600) end
end
redis.call('SET', KEYS[1], ARGV[2])
redis.call('SADD', KEYS[2], ARGV[1])
return 1`;

const NOTIFY_RATE_SCRIPT = `
local n = redis.call('INCR', KEYS[1])
if n == 1 then redis.call('EXPIRE', KEYS[1], 60) end
return n`;

// ---------- VAPID (RFC 8292) con WebCrypto ----------
const b64u = (bytes) => Buffer.from(new Uint8Array(bytes)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => new Uint8Array(Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64'));
const utf8 = (s) => new TextEncoder().encode(s);

let vapidCache;
async function vapidKeys() {
  if (vapidCache) return vapidCache;
  let raw = await redis('GET', 'bing:vapid');
  if (!raw) {
    const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
    await redis('SET', 'bing:vapid', JSON.stringify({ kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, d: jwk.d }), 'NX');
    raw = await redis('GET', 'bing:vapid');
  }
  const jwk = JSON.parse(raw);
  const key = await crypto.subtle.importKey('jwk', { ...jwk, ext: true }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const pub = new Uint8Array(65);
  pub[0] = 4;
  pub.set(unb64u(jwk.x), 1);
  pub.set(unb64u(jwk.y), 33);
  vapidCache = { key, publicKey: b64u(pub) };
  return vapidCache;
}
async function vapidHeader(endpoint, subject) {
  const { key, publicKey } = await vapidKeys();
  const head = b64u(utf8(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const body = b64u(utf8(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject })));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, utf8(`${head}.${body}`));
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${publicKey}`;
}
async function sendPush(sub, subject) {
  if (!validEndpoint(sub.endpoint)) return 410; // guardada antes de la lista de servicios: se olvida
  const res = await fetch(sub.endpoint, {
    method: 'POST',
    headers: { Authorization: await vapidHeader(sub.endpoint, subject), TTL: String(PUSH_TTL_S), Urgency: 'high', 'Content-Length': '0' },
    redirect: 'manual',
    signal: AbortSignal.timeout(PUSH_TIMEOUT_MS),
  });
  return res.status;
}

async function forget(device) {
  const groups = (await redis('SMEMBERS', `bing:dgroups:${device}`)) || [];
  for (const g of groups) {
    await redis('SREM', `bing:gdevs:${g}`, device);
    await redis('HDEL', `bing:gprefs:${g}`, device);
  }
  await redis('DEL', `bing:dev:${device}`, `bing:p:${device}`, `bing:inbox:${device}`, `bing:dgroups:${device}`);
  await redis('SREM', 'bing:devs', device);
}

// Deja el aviso en la bandeja del dispositivo y le manda un push vacío.
async function deliver(device, event, subject) {
  const raw = await redis('GET', `bing:dev:${device}`);
  if (!raw) { await forget(device); return 'gone'; }
  await redis('LPUSH', `bing:inbox:${device}`, JSON.stringify(event));
  await redis('LTRIM', `bing:inbox:${device}`, 0, INBOX_MAX - 1);
  await redis('EXPIRE', `bing:inbox:${device}`, 3 * 86400);
  try {
    const status = await sendPush(JSON.parse(raw), subject);
    if (status === 404 || status === 410) { await forget(device); return 'gone'; }
    return status < 300 ? 'sent' : 'fail';
  } catch (_) {
    return 'fail';
  }
}

async function runDue(subject) {
  if (!(await redis('SET', 'bing:runlock', '1', 'NX', 'EX', RUN_GAP_S))) return { skipped: true };
  const now = Date.now();
  const devices = (await redis('SMEMBERS', 'bing:devs')) || [];
  let sent = 0;
  for (const device of devices) {
    const due = await redis('ZRANGEBYSCORE', `bing:p:${device}`, '-inf', now, 'LIMIT', 0, 1);
    if (!due || !due.length) continue;
    await redis('ZREMRANGEBYSCORE', `bing:p:${device}`, '-inf', now);
    if ((await deliver(device, { k: 'remind', t: now }, subject)) === 'sent') sent++;
  }
  await redis('SET', 'bing:lastrun', now);
  return { sent };
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const subject = `https://${req.headers.host || 'bingueros-app.vercel.app'}`;
  if (!configured) {
    return res.status(req.method === 'GET' ? 200 : 503).json({ configured: false, error: 'not-configured' });
  }
  try {
    if (req.method === 'GET') {
      const q = req.query || Object.fromEntries(new URL(req.url, 'http://x').searchParams);
      if ('run' in q) return res.status(200).json({ ok: true, ...(await runDue(subject)) });
      const lastRun = Number(await redis('GET', 'bing:lastrun')) || null;
      return res.status(200).json({ configured: true, lastRun });
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'method' });

    let body = req.body || {};
    if (typeof body === 'string') {
      try { body = JSON.parse(body); } catch { body = {}; }
    }
    const { action, device } = body;
    if (action === 'key') return res.status(200).json({ publicKey: (await vapidKeys()).publicKey });
    if (!DEVICE.test(device || '')) return res.status(400).json({ error: 'bad-request' });

    if (action === 'subscribe') {
      const sub = body.sub || {};
      if (!validEndpoint(sub.endpoint) || JSON.stringify(sub).length > 4000) return res.status(400).json({ error: 'bad-sub' });
      const saved = Number(await redis('EVAL', SUBSCRIBE_SCRIPT, 3, `bing:dev:${device}`, 'bing:devs', `bing:newdev:${await sha256hex(clientIp(req))}`,
        device, JSON.stringify({ endpoint: sub.endpoint, keys: sub.keys || {} }), MAX_NEW_DEVICES));
      if (!saved) return res.status(429).json({ error: 'too-many' });
      return res.status(200).json({ ok: true });
    }
    if (action === 'inbox') {
      const rows = (await redis('LRANGE', `bing:inbox:${device}`, 0, INBOX_MAX - 1)) || [];
      await redis('DEL', `bing:inbox:${device}`);
      return res.status(200).json({ events: rows.map((r) => { try { return JSON.parse(r); } catch { return null; } }).filter(Boolean) });
    }
    if (action === 'schedule') {
      const now = Date.now();
      const times = Array.isArray(body.times) ? body.times : [];
      const ok = [...new Set(times.filter((t) => Number.isFinite(t) && t > now - 3600e3 && t < now + MAX_AHEAD_MS))].slice(0, MAX_TIMES);
      if (!(await redis('EXISTS', `bing:dev:${device}`))) return res.status(404).json({ error: 'no-device' });
      await redis('DEL', `bing:p:${device}`);
      if (ok.length) await redis('ZADD', `bing:p:${device}`, ...ok.flatMap((t) => [t, String(t)]));
      return res.status(200).json({ ok: true, count: ok.length });
    }
    if (action === 'test') {
      if (!(await redis('EXISTS', `bing:dev:${device}`))) return res.status(404).json({ error: 'no-device' });
      const r = await deliver(device, { k: 'test', t: Date.now() }, subject);
      return res.status(r === 'sent' ? 200 : r === 'gone' ? 410 : 502).json({ ok: r === 'sent' });
    }
    if (action === 'unsubscribe') {
      await forget(device);
      return res.status(200).json({ ok: true });
    }

    // ----- Acciones de una cuadrilla: hace falta su contraseña (derivada) -----
    const { group, auth } = body;
    const denied = await checkGroup(req, group, auth);
    if (denied) return res.status(denied).json({ error: AUTH_ERRORS[denied] });

    if (action === 'join') {
      if (!(await redis('EXISTS', `bing:dev:${device}`))) return res.status(404).json({ error: 'no-device' });
      const p = body.prefs || {};
      await redis('SADD', `bing:gdevs:${group}`, device);
      await redis('SADD', `bing:dgroups:${device}`, group);
      await redis('HSET', `bing:gprefs:${group}`, device, JSON.stringify({ plans: p.plans !== false, chat: p.chat !== false }));
      return res.status(200).json({ ok: true });
    }
    if (action === 'leave') {
      await redis('SREM', `bing:gdevs:${group}`, device);
      await redis('SREM', `bing:dgroups:${device}`, group);
      await redis('HDEL', `bing:gprefs:${group}`, device);
      return res.status(200).json({ ok: true });
    }
    if (action === 'notify') {
      const { kind } = body;
      const ref = body.ref == null ? null : String(body.ref);
      if (!KINDS.has(kind) || (ref !== null && !REF.test(ref))) return res.status(400).json({ error: 'bad-request' });
      if (Number(await redis('EVAL', NOTIFY_RATE_SCRIPT, 1, `bing:notify:${group}`)) > MAX_NOTIFY) return res.status(429).json({ error: 'too-many' });
      const devices = ((await redis('SMEMBERS', `bing:gdevs:${group}`)) || []).filter((d) => d !== device);
      const prefs = (await redis('HGETALL', `bing:gprefs:${group}`)) || [];
      const prefMap = {};
      for (let i = 0; i < prefs.length; i += 2) { try { prefMap[prefs[i]] = JSON.parse(prefs[i + 1]); } catch { /* */ } }
      let sent = 0;
      for (const d of devices) {
        const p = prefMap[d] || {};
        if (kind === 'chat' ? p.chat === false : p.plans === false) continue;
        if ((await deliver(d, { g: group, k: kind, ref, t: Date.now() }, subject)) === 'sent') sent++;
      }
      return res.status(200).json({ ok: true, sent });
    }
    return res.status(400).json({ error: 'bad-action' });
  } catch (err) {
    console.error(err);
    return res.status(502).json({ error: 'storage' });
  }
};
