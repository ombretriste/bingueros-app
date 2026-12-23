// Función serverless de Vercel: guarda y devuelve los planes, el chat y los adjuntos CIFRADOS de la cuadrilla.
// El cifrado y el descifrado ocurren en el dispositivo; aquí solo llegan bloques ilegibles.
//
//   GET  /api/sync -> { configured }  (comprobación)
//   POST /api/sync { action, group, auth, ... }
//     register                      -> { rev: 0 } | 409 exists | 429 too-many (sin clave de registro)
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

const { configured, redis, sha256hex, clientIp, checkGroup, AUTH_ERRORS, isHex64 } = require('./_guard.js');

const MAX_BLOB = 2 * 1024 * 1024;
const MAX_MSG = 20000;         // caracteres por mensaje de chat cifrado
const MAX_CHAT = 3000;         // mensajes que se conservan
const CHAT_PAGE = 200;         // mensajes por petición
const MAX_PARTS = 8;           // partes por adjunto…
const MAX_PART = 700000;       // …de este tamaño como mucho
const MAX_ATTS = 200;          // adjuntos por cuadrilla
const MAX_ATT_TOTAL = 150 * 1024 * 1024; // y lo que ocupan en total (ya cifrados y en base64)
const ATT_ID = /^[a-z0-9]{8,32}$/;
const MAX_SIGNUPS = 10; // cuadrillas nuevas por IP y hora
const MAX_EXISTS = 40;  // intentos por IP y hora de crear una que ya existe

// Alta de una cuadrilla. -1: demasiadas desde esa conexión; 0: ya existe; 1: creada.
const REGISTER_SCRIPT = `
if tonumber(redis.call('GET', KEYS[2]) or '0') >= tonumber(ARGV[2]) then return -1 end
if tonumber(redis.call('GET', KEYS[3]) or '0') >= tonumber(ARGV[3]) then return -1 end
if redis.call('HSETNX', KEYS[1], 'verifier', ARGV[1]) == 0 then
  if redis.call('INCR', KEYS[3]) == 1 then redis.call('EXPIRE', KEYS[3], 3600) end
  return 0
end
if redis.call('INCR', KEYS[2]) == 1 then redis.call('EXPIRE', KEYS[2], 3600) end
redis.call('HSET', KEYS[1], 'rev', 0, 'created', ARGV[4])
return 1`;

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
// (dejaría partes huérfanas); 0: cupo lleno (de adjuntos o de tamaño total); 1: guardado.
// KEYS[3] apunta lo que ocupa cada parte («id:i») y la suma («total»): volver a subir una parte
// cuenta solo la diferencia. Los adjuntos anteriores a la 0.6.1 no están apuntados y no suman.
const ATT_PUT_SCRIPT = `
local n = redis.call('HGET', KEYS[1], ARGV[1])
if n and tonumber(n) ~= tonumber(ARGV[2]) then return -1 end
if not n and redis.call('HLEN', KEYS[1]) >= tonumber(ARGV[4]) then return 0 end
local size = string.len(ARGV[3])
local diff = size - tonumber(redis.call('HGET', KEYS[3], ARGV[5]) or '0')
local total = tonumber(redis.call('HGET', KEYS[3], 'total') or '0') + diff
if diff > 0 and total > tonumber(ARGV[6]) then return 0 end
redis.call('SET', KEYS[2], ARGV[3])
redis.call('HSET', KEYS[1], ARGV[1], ARGV[2])
redis.call('HSET', KEYS[3], ARGV[5], size, 'total', total)
return 1`;

// Borra las partes, descuenta lo apuntado y quita el registro. KEYS[3…]: las partes posibles.
const ATT_DEL_SCRIPT = `
local freed = 0
for k = 3, #KEYS do
  local field = ARGV[1] .. ':' .. (k - 3)
  redis.call('DEL', KEYS[k])
  freed = freed + tonumber(redis.call('HGET', KEYS[2], field) or '0')
  redis.call('HDEL', KEYS[2], field)
end
if freed > 0 then
  local total = tonumber(redis.call('HGET', KEYS[2], 'total') or '0') - freed
  if total < 0 then total = 0 end
  redis.call('HSET', KEYS[2], 'total', total)
end
redis.call('HDEL', KEYS[1], ARGV[1])
return 1`;

const isText = (v, max) => typeof v === 'string' && v.length > 0 && v.length <= max;
const isInt = (v, min, max = Number.MAX_SAFE_INTEGER) => Number.isInteger(v) && v >= min && v <= max;

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  // Comprobación (abrir /api/sync en el navegador): solo dice si hay base de datos.
  if (req.method === 'GET') return res.status(200).json({ configured });
  if (req.method !== 'POST') return res.status(405).json({ error: 'method' });
  if (!configured) return res.status(503).json({ error: 'not-configured' });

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
  const seqKey = `bing:chatseq:${group}`;
  const chatKey = `bing:chat:${group}`;
  const metaKey = `bing:attmeta:${group}`;
  const sizeKey = `bing:attsize:${group}`;
  const attKey = (id, i) => `bing:att:${group}:${id}:${i}`;

  try {
    if (action === 'register') {
      // Crear una cuadrilla solo pide su nombre y su contraseña (sin clave de registro). Para que no se
      // puedan crear cuadrillas en masa, hay un límite por IP.
      const ip = await sha256hex(clientIp(req));
      const created = Number(await redis('EVAL', REGISTER_SCRIPT, 3, key, `bing:signup:${ip}`, `bing:signup-exists:${ip}`,
        await sha256hex(auth), MAX_SIGNUPS, MAX_EXISTS, Date.now()));
      if (created < 0) return res.status(429).json({ error: 'too-many' });
      if (!created) return res.status(409).json({ error: 'exists' });
      return res.status(200).json({ rev: 0 });
    }

    // Contraseña, con límite de intentos para frenar ataques de fuerza bruta (ver _guard.js).
    const denied = await checkGroup(req, group, auth);
    if (denied) return res.status(denied).json({ error: AUTH_ERRORS[denied] });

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
      const result = await redis('EVAL', ATT_PUT_SCRIPT, 3, metaKey, attKey(id, i), sizeKey, id, n, data, MAX_ATTS, `${id}:${i}`, MAX_ATT_TOTAL);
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
      await redis('EVAL', ATT_DEL_SCRIPT, 2 + MAX_PARTS, metaKey, sizeKey, ...Array.from({ length: MAX_PARTS }, (_, i) => attKey(id, i)), id);
      return res.status(200).json({ ok: true });
    }

    return res.status(400).json({ error: 'bad-action' });
  } catch (err) {
    console.error(err);
    return res.status(502).json({ error: 'storage' });
  }
};
