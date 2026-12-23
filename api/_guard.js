// Código común de /api/sync y /api/push: acceso a Redis y comprobación de la contraseña de una cuadrilla.
// Está en un solo archivo para que las dos funciones usen las mismas claves y los mismos límites.
// El guion bajo del nombre hace que Vercel no lo publique como función.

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
const configured = !!(REDIS_URL && REDIS_TOKEN);
const webcrypto = globalThis.crypto || require('crypto').webcrypto;

const HEX64 = /^[a-f0-9]{64}$/;
const isHex64 = (v) => typeof v === 'string' && HEX64.test(v);

const MAX_FAILS = 10;               // contraseñas incorrectas por cuadrilla y conexión…
const FAIL_WINDOW_S = 15 * 60;      // …cada 15 minutos
const MAX_FAILS_ALL = 200;          // contraseñas incorrectas por cuadrilla, sumando todas las conexiones…
const FAIL_ALL_WINDOW_S = 3600;     // …cada hora (al llegar, solo se frena a las conexiones desconocidas)
const KNOWN_TTL_S = 30 * 86400;     // una conexión que ya entró bien se recuerda 30 días…
const KNOWN_REFRESH_S = 86400;      // …y se renueva como mucho una vez al día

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
  const buf = await webcrypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Dirección de quien llama (la pone Vercel, no se puede falsear). En IPv6 cada conexión tiene un
// bloque /64 entero, así que se usa solo ese prefijo: cambiar de dirección dentro de él no cuenta como otra.
function clientIp(req) {
  let ip = String(req.headers?.['x-forwarded-for'] || req.headers?.['x-real-ip'] || 'desconocida').split(',')[0].trim().toLowerCase();
  ip = ip.replace(/^::ffff:(?=\d+\.)/, '');
  if (!ip.includes(':')) return ip;
  const [head, tail] = ip.split('::');
  const a = head ? head.split(':') : [];
  const b = tail ? tail.split(':') : [];
  const full = tail === undefined ? a : [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b];
  return `${full.slice(0, 4).map((x) => x.replace(/^0+(?=.)/, '')).join(':')}::/64`;
}

// Todo en un paso, para que muchas peticiones a la vez no se salten el límite. 1: correcta;
// 0: incorrecta; -1: demasiados intentos. El fallo de una conexión no se borra cuando entra otra.
const AUTH_SCRIPT = `
if tonumber(redis.call('GET', KEYS[2]) or '0') >= tonumber(ARGV[2]) then return -1 end
local ttl = redis.call('TTL', KEYS[3])
if ttl == -2 and tonumber(redis.call('GET', KEYS[4]) or '0') >= tonumber(ARGV[4]) then return -1 end
if redis.call('HGET', KEYS[1], 'verifier') == ARGV[1] then
  if ttl < tonumber(ARGV[7]) then redis.call('SET', KEYS[3], '1', 'EX', ARGV[6]) end
  return 1
end
if redis.call('INCR', KEYS[2]) == 1 then redis.call('EXPIRE', KEYS[2], ARGV[3]) end
if redis.call('INCR', KEYS[4]) == 1 then redis.call('EXPIRE', KEYS[4], ARGV[5]) end
return 0`;

// Devuelve 0 si la contraseña (derivada) es la de la cuadrilla, o el código HTTP del error.
// Mismo 401 si la cuadrilla no existe: no revela cuáles hay.
async function checkGroup(req, group, auth) {
  if (!isHex64(group) || !isHex64(auth)) return 400;
  const ip = (await sha256hex(`${group}:${clientIp(req)}`)).slice(0, 32);
  const result = Number(await redis('EVAL', AUTH_SCRIPT, 4,
    `bing:acct:${group}`, `bing:fail:${group}:${ip}`, `bing:known:${group}:${ip}`, `bing:failall:${group}`,
    await sha256hex(auth), MAX_FAILS, FAIL_WINDOW_S, MAX_FAILS_ALL, FAIL_ALL_WINDOW_S, KNOWN_TTL_S, KNOWN_TTL_S - KNOWN_REFRESH_S));
  return result === 1 ? 0 : result === 0 ? 401 : 429;
}
const AUTH_ERRORS = { 400: 'bad-request', 401: 'auth', 429: 'too-many' };

module.exports = { configured, redis, sha256hex, clientIp, checkGroup, AUTH_ERRORS, isHex64, webcrypto };
