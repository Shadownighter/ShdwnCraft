// Публичный каталог ShdwnCraft. Секрет существует только в Production.
const limits = new Map();
function allowed(ip) {
  const now = Date.now();
  let entry = limits.get(ip);
  if (!entry || entry.until <= now) {
    if (limits.size >= 4096) limits.delete(limits.keys().next().value);
    entry = {count: 0, until: now + 60000};
    limits.set(ip, entry);
  }
  return ++entry.count <= 600;
}

const common = {
  gameVersion: /^[\w .+-]{1,64}$/,
  modLoaderType: /^[01456]$/,
  pageSize: /^(18|25|40)$/
};
const search = {
  ...common,
  gameId: /^432$/,
  classId: /^(6|12|4471|6552)$/,
  searchFilter: /^[^\x00-\x1f\x7f]{0,100}$/u,
  index: /^\d{1,4}$/,
  sortField: /^(1|3|6|11)$/,
  sortOrder: /^desc$/
};

function valid(url) {
  const p = url.pathname;
  const q = url.searchParams;
  const searching = p === "/v1/mods/search";
  if (searching) {
    if (q.get("gameId") !== "432" || !q.has("classId")) return false;
  } else if (!/^\/v1\/mods\/[1-9]\d{0,9}(?:\/description|\/files(?:\/[1-9]\d{0,9}(?:\/changelog)?)?)?$/.test(p)) return false;
  const rules = searching ? search : p.endsWith("/files") ? common : {};
  for (const [k,v] of q) {
    if (!Object.hasOwn(rules,k) || !rules[k].test(v) || q.getAll(k).length !== 1) return false;
  }
  return true;
}

const fail = status => Response.json({error: "catalog_unavailable"}, {status});
export default {
  async fetch(request, env, ctx) {
    if (request.method !== "GET") return fail(405);
    const url = new URL(request.url);
    if (url.protocol !== "https:" || request.url.length > 2048 || !valid(url)) return fail(400);
    if (!env.CURSEFORGE_API_KEY) return fail(503);
    url.searchParams.sort();
    const cache = caches.default;
    const hit = await cache.match(url.href);
    if (hit) return hit;
    if (!allowed(request.headers.get("CF-Connecting-IP"))) return fail(429);
    try {
      const query = new URL(request.url).search;
      const token = env.CURSEFORGE_API_KEY.trim().replace(/^CURSEFORGE_API_KEY\s*=\s*/, '').replace(/^["']|["']$/g, '').trim();
      if (!token || /\s/.test(token)) return fail(503);
      const res = await fetch("https://api.curseforge.com" + url.pathname + query, {
        headers: {"x-api-key": token, Accept: "application/json",
          "User-Agent": "Shadownighter/ShdwnCraft/1.0.0"},
        redirect: "manual",
        signal: AbortSignal.timeout(20000)
      });
      if (res.status === 403) {
        const msg = await res.text();
        const error = /missing or invalid|invalid api key/i.test(msg) ? 'invalid_key'
          : /API[ _-]?Key/i.test(msg) ? 'key_denied'
          : /cloudflare|<html|captcha/i.test(msg) ? 'edge_denied'
          : /access|permission|authorized/i.test(msg) ? 'access_denied'
          : /forbidden/i.test(msg) ? 'forbidden' : 'denied';
        return Response.json({error}, {status:403});
      }
      if (!res.ok) return fail(res.status >= 400 ? res.status : 502);
      const data = (await res.json()).data;
      if (data == null || (data.gameId != null && data.gameId !== 432)) return fail(404);
      if (Array.isArray(data) && data.some(x => x.gameId != null && x.gameId !== 432)) return fail(404);
      const result = Response.json({data}, {headers: {
        "Cache-Control": "public, max-age=120",
        "X-Content-Type-Options": "nosniff"
      }});
      ctx.waitUntil(cache.put(url.href, result.clone()).catch(() => {}));
      return result;
    } catch {
      return fail(502);
    }
  }
};
