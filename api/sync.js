// Función serverless de Vercel: guarda y devuelve los planes, el chat y los adjuntos CIFRADOS de la cuadrilla.
// El cifrado y el descifrado ocurren en el dispositivo; aquí solo llegan bloques ilegibles.
//
//   GET  /api/sync -> { configured, vars }  (comprobación)
//   POST /api/sync { action, group, auth, ... }
//     register  { invite }          -> { rev: 0 } | 403 invite | 409 exists
//     pull                          -> { rev, blob, at }
//     push      { blob, baseRev }   -> { rev } | 409 { error: 'conflict', rev }
//     chat-send { msg }             -> { seq }
//     chat-pull { from }            -> { msgs: [{ seq, at, ct }], last }  (solo seq > from, máx. 200)
//     att-put   { id, i, n, data }  -> { ok: true } | 413 quota
//     att-get   { id, i }           -> { data, n } | 404 not-found
//     att-del   { id }              -> { ok: true }
//
// `group` identifica la cuenta compartida y `auth` es la clave derivada de su contraseña, ambos
// calculados en el dispositivo. El servidor solo guarda el SHA-256 de `auth`.
// Almacenamiento: Upstash Redis (integración de Vercel), vía su API REST. Las claves empiezan por
// «bing:», así que puede compartir base de datos con las otras apps sin mezclarse.
// La clave de registro es la misma que la de TaskCTRL.

// Variables de la base de datos. Al conectar Upstash a un segundo proyecto, Vercel puede ponerles
// un prefijo propio (p. ej. NOMINAS_KV_REST_API_URL o STORAGE_REST_API_URL), así que se busca
// cualquier par …REST_API_URL / …REST_API_TOKEN (o …REDIS_REST_URL / …REDIS_REST_TOKEN).
function findRedisEnv(env = process.env) {
  const known = [['KV_REST_API_URL', 'KV_REST_API_TOKEN'], ['UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN']];
  for (const [u, t] of known) if (env[u] && env[t]) return { url: env[u], token: env[t] };
  for (const k of Object.keys(env)) {
    const m = k.match(/^(.*)(REST_API_URL|REDIS_REST_URL)$/);
    if (!m || !/^https:\/\//.test(env[k] || '')) continue;
    const tk = m[1] + m[2].replace('URL', 'TOKEN');
    if (env[tk]) return { url: env[k], token: env[tk] };
  }
  return { url: null, token: null };
}
const { url: REDIS_URL, token: REDIS_TOKEN } = findRedisEnv();

const MAX_BLOB = 2 * 1024 * 1024;
const MAX_MSG = 20000;         // caracteres por mensaje de chat cifrado
const MAX_CHAT = 3000;         // mensajes que se conservan
const CHAT_PAGE = 200;         // mensajes por petición
const MAX_PARTS = 8;           // partes por adjunto…
const MAX_PART = 700000;       // …de este tamaño como mucho
const MAX_ATTS = 200;          // adjuntos por cuadrilla
const MAX_FAILS = 10;          // intentos fallidos de contraseña…
const FAIL_WINDOW_S = 15 * 60; // …por cada 15 minutos
const HEX64 = /^[a-f0-9]{64}$/;
const ATT_ID = /^[a-z0-9]{8,32}$/;
// Clave de registro para crear cuentas nuevas. Se guarda solo su SHA-256; se puede cambiar
// sin tocar el código con la variable de entorno SIGNUP_CODE (texto) en Vercel.
const SIGNUP_CODE_SHA256 = 'ac1d2e03863dfb13990eb55aff6af1041c1b837f64c9f9fd5926bc7347c5c3db';
const MAX_SIGNUP_FAILS = 10; // intentos de clave de registro incorrecta por IP cada 15 min

// Escritura condicionada a la revisión: evita pisar cambios de otro dispositivo.
const PUSH_SCRIPT = `
local rev = tonumber(redis.call('HGET', KEYS[1], 'rev') or '0')
if rev ~= tonumber(ARGV[1]) then return {0, rev} end
redis.call('HSET', KEYS[1], 'blob', ARGV[2], 'rev', rev + 1, 'at', ARGV[3])
return {1, rev + 1}`;

// Numerar y guardar el mensaje en un solo paso: si fueran dos órdenes, otro móvil podría leer el
// mensaje 6 antes de que existiera el 5 y no verlo nunca. ARGV[2] ya llega como texto JSON.
const CHAT_SEND_SCRIPT = `
local seq = redis.call('INCR', KEYS[1])
redis.call('ZADD', KEYS[2], seq, '{"seq":' .. seq .. ',"at":' .. ARGV[1] .. ',"ct":' .. ARGV[2] .. '}')
redis.call('ZREMRANGEBYRANK', KEYS[2], 0, -(tonumber(ARGV[3]) + 1))
return seq`;

// Lee `last` y los mensajes a la vez, para que sean coherentes entre sí.
const CHAT_PULL_SCRIPT = `
local last = redis.call('GET', KEYS[1])
return {last, redis.call('ZRANGEBYSCORE', KEYS[2], '(' .. ARGV[1], '+inf', 'LIMIT', 0, ARGV[2])}`;

// Cupo y guardado en un solo paso. -1: el número de partes no coincide con el ya registrado
// (dejaría partes huérfanas); 0: cupo lleno; 1: guardado.
const ATT_PUT_SCRIPT = `
local n = redis.call('HGET', KEYS[1], ARGV[1])
if n and tonumber(n) ~= tonumber(ARGV[2]) then return -1 end
if not n and redis.call('HLEN', KEYS[1]) >= tonumber(ARGV[4]) then return 0 end
redis.call('SET', KEYS[2], ARGV[3])
redis.call('HSET', KEYS[1], ARGV[1], ARGV[2])
return 1`;

async function redis(...command) {
  const res = await fetch(REDIS_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${REDIS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(command),
  });
  const json = await res.json();
  if (json.error) throw new Error(json.error);
  return json.result;
}

async function sha256hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Comparación en tiempo constante.
function sameHex(a, b) {
  if (typeof a !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const isHex64 = (v) => typeof v === 'string' && HEX64.test(v);
const isText = (v, max) => typeof v === 'string' && v.length > 0 && v.length <= max;
const isInt = (v, min, max = Number.MAX_SAFE_INTEGER) => Number.isInteger(v) && v >= min && v <= max;

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  // Comprobación (abrir /api/sync en el navegador): dice si hay base de datos y qué variables
  // de base de datos ve el servidor (solo los nombres, nunca sus valores).
  if (req.method === 'GET') {
    return res.status(200).json({
      configured: !!(REDIS_URL && REDIS_TOKEN),
      vars: Object.keys(process.env).filter((k) => /KV|REDIS|UPSTASH|REST_API/.test(k)).sort(),
    });
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'method' });
  if (!REDIS_URL || !REDIS_TOKEN) return res.status(503).json({ error: 'not-configured' });

  const bad = () => res.status(400).json({ error: 'bad-request' });

  let body;
  try {
    // req.body puede llegar como texto; además, leerlo en Vercel lanza si el JSON está mal formado.
    body = req.body;
    if (typeof body === 'string') body = JSON.parse(body);
  } catch {
    return bad();
  }
  if (!body || typeof body !== 'object') return bad();
  const { action, group, auth } = body;
  if (!isHex64(group) || !isHex64(auth)) return bad();

  const key = `bing:acct:${group}`;
  const failKey = `bing:fail:${group}`;
  const seqKey = `bing:chatseq:${group}`;
  const chatKey = `bing:chat:${group}`;
  const metaKey = `bing:attmeta:${group}`;
  const attKey = (id, i) => `bing:att:${group}:${id}:${i}`;

  try {
    const verifier = await sha256hex(auth);

    if (action === 'register') {
      // Límite por IP para que la clave de registro no se pueda adivinar probando.
      const ip = String(req.headers?.['x-forwarded-for'] || req.headers?.['x-real-ip'] || 'desconocida').split(',')[0].trim();
      const ipKey = `bing:signupfail:${await sha256hex(ip)}`;
      if ((Number(await redis('GET', ipKey)) || 0) >= MAX_SIGNUP_FAILS) return res.status(429).json({ error: 'too-many' });
      const expected = process.env.SIGNUP_CODE ? await sha256hex(process.env.SIGNUP_CODE) : SIGNUP_CODE_SHA256;
      const given = await sha256hex(String(body.invite ?? '').trim());
      if (!sameHex(given, expected)) {
        await redis('INCR', ipKey);
        await redis('EXPIRE', ipKey, FAIL_WINDOW_S);
        return res.status(403).json({ error: 'invite' });
      }
      const created = await redis('HSETNX', key, 'verifier', verifier);
      if (!created) return res.status(409).json({ error: 'exists' });
      await redis('HSET', key, 'rev', 0, 'created', Date.now());
      return res.status(200).json({ rev: 0 });
    }

    // Límite de intentos para frenar ataques de fuerza bruta a la contraseña.
    const fails = Number(await redis('GET', failKey)) || 0;
    if (fails >= MAX_FAILS) return res.status(429).json({ error: 'too-many' });

    const stored = await redis('HGET', key, 'verifier');
    if (!stored || !sameHex(stored, verifier)) {
      await redis('INCR', failKey);
      await redis('EXPIRE', failKey, FAIL_WINDOW_S);
      return res.status(401).json({ error: 'auth' }); // mismo error si no existe: no revela cuentas
    }
    if (fails) await redis('DEL', failKey);

    if (action === 'pull') {
      const [rev, blob, at] = await redis('HMGET', key, 'rev', 'blob', 'at');
      return res.status(200).json({ rev: Number(rev) || 0, blob: blob || null, at: Number(at) || null });
    }

    if (action === 'push') {
      const { blob, baseRev } = body;
      if (!isText(blob, MAX_BLOB) || !isInt(baseRev, 0)) return bad();
      const [ok, rev] = await redis('EVAL', PUSH_SCRIPT, 1, key, baseRev, blob, Date.now());
      if (!ok) return res.status(409).json({ error: 'conflict', rev });
      return res.status(200).json({ rev });
    }

    // ----- Chat -----
    if (action === 'chat-send') {
      const { msg } = body;
      if (!isText(msg, MAX_MSG)) return bad();
      const seq = await redis('EVAL', CHAT_SEND_SCRIPT, 2, seqKey, chatKey, Date.now(), JSON.stringify(msg), MAX_CHAT);
      return res.status(200).json({ seq: Number(seq) });
    }

    if (action === 'chat-pull') {
      const { from } = body;
      if (!isInt(from, 0)) return bad();
      const [last, rows] = await redis('EVAL', CHAT_PULL_SCRIPT, 2, seqKey, chatKey, from, CHAT_PAGE);
      return res.status(200).json({ msgs: (rows || []).map((r) => JSON.parse(r)), last: Number(last) || 0 });
    }

    // ----- Adjuntos (troceados) -----
    if (action === 'att-put') {
      const { id, i, n, data } = body;
      if (typeof id !== 'string' || !ATT_ID.test(id) || !isInt(n, 1, MAX_PARTS) || !isInt(i, 0, n - 1) || !isText(data, MAX_PART)) {
        return bad();
      }
      const result = await redis('EVAL', ATT_PUT_SCRIPT, 2, metaKey, attKey(id, i), id, n, data, MAX_ATTS);
      if (result === 0) return res.status(413).json({ error: 'quota' });
      if (result !== 1) return bad();
      return res.status(200).json({ ok: true });
    }

    if (action === 'att-get') {
      const { id, i } = body;
      if (typeof id !== 'string' || !ATT_ID.test(id) || !isInt(i, 0, MAX_PARTS - 1)) return bad();
      const n = Number(await redis('HGET', metaKey, id)) || 0;
      const data = i < n ? await redis('GET', attKey(id, i)) : null;
      if (!data) return res.status(404).json({ error: 'not-found' });
      return res.status(200).json({ data, n });
    }

    if (action === 'att-del') {
      const { id } = body;
      if (typeof id !== 'string' || !ATT_ID.test(id)) return bad();
      const n = Number(await redis('HGET', metaKey, id)) || 0;
      if (n) {
        await redis('DEL', ...Array.from({ length: n }, (_, i) => attKey(id, i)));
        await redis('HDEL', metaKey, id);
      }
      return res.status(200).json({ ok: true });
    }

    return res.status(400).json({ error: 'bad-action' });
  } catch (err) {
    console.error(err);
    return res.status(502).json({ error: 'storage' });
  }
};
