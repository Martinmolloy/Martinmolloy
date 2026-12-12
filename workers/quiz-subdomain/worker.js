// quiz.auraenergy.ie, until the whole site moves to Cloudflare Pages (see DEPLOY.md).
//
// Serves the adverts' quiz page (public/quiz.html) and the few files it needs, taken from this
// public repository at one pinned commit (REV). Each file is copied into Workers KV the first time
// it is asked for, so visitors are served from Cloudflare, not GitHub. To publish a newer version
// of the page, redeploy with a newer REV.
//
// Bindings: FILES (a KV namespace), REV (the commit to serve, as plain text).
// There is no /api/enquiry here, so the quiz sends its leads straight to FormSubmit (QUIZ_DIRECT).

const RAW = 'https://raw.githubusercontent.com/Martinmolloy/Martinmolloy/';
const FILES = {   // address on the subdomain -> file under public/
  '/': 'quiz.html',
  '/privacy': 'privacy.html',
  '/terms': 'terms.html',
  '/accessibility': 'accessibility.html',
  '/modern-slavery': 'modern-slavery.html',
  '/assets/home/homes-owners-900.webp': 'assets/home/homes-owners-900.webp',
  '/assets/home/homes-owners-1800.webp': 'assets/home/homes-owners-1800.webp',
  '/assets/home/homes-owners-1800.jpg': 'assets/home/homes-owners-1800.jpg',
  '/favicon.ico': 'favicon.ico',
  '/favicon.svg': 'favicon.svg',
  '/apple-touch-icon.png': 'apple-touch-icon.png',
};
const FRONT_DOORS = new Set(['/quiz', '/quiz/', '/quiz.html', '/index.html', '/contact', '/contact/']);
const TYPES = { html: 'text/html; charset=utf-8', webp: 'image/webp', jpg: 'image/jpeg', png: 'image/png', ico: 'image/x-icon', svg: 'image/svg+xml' };
const BASE = { 'X-Robots-Tag': 'noindex', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'X-Frame-Options': 'SAMEORIGIN' };
const text = (body, status, extra) => new Response(body, { status, headers: { ...BASE, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', ...extra } });

// a file's bytes: from KV, or from the repository once and then kept in KV
async function load(env, file) {
  const key = env.REV + '/' + file;
  let body = await env.FILES.get(key, 'arrayBuffer');
  if (body) return body;
  const res = await fetch(RAW + env.REV + '/public/' + file);
  if (!res.ok) return null;
  body = await res.arrayBuffer();
  if (!body.byteLength) return null;
  await env.FILES.put(key, body);
  return body;
}

// fetch every file ahead of visitors, and leave a note of what was stored (status/<REV> in KV)
async function warm(env) {
  const files = {};
  for (const file of new Set(Object.values(FILES))) {
    try { const b = await load(env, file); files[file] = b ? b.byteLength : 'missing'; } catch (e) { files[file] = 'error: ' + e.message; }
  }
  await env.FILES.put('status/' + env.REV, JSON.stringify({ at: new Date().toISOString(), rev: env.REV, files }));
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (FRONT_DOORS.has(url.pathname)) return Response.redirect(url.origin + '/' + url.search, 302);   // one address for the page; the advert's tags are kept
    const path = url.pathname.length > 1 && url.pathname.endsWith('.html') ? url.pathname.slice(0, -5) : url.pathname;
    const file = Object.hasOwn(FILES, path) ? FILES[path] : null;
    if (!file || (request.method !== 'GET' && request.method !== 'HEAD')) return text('Not found', 404);

    const cacheKey = new Request(url.origin + path + '?rev=' + env.REV);
    const cached = request.method === 'GET' ? await caches.default.match(cacheKey) : null;
    if (cached) return cached;

    let body = null;
    try { body = await load(env, file); } catch { /* KV or the repository is unreachable */ }
    if (!body) return text('This page is not available right now. Please try again in a moment.', 503, { 'Retry-After': '30' });
    const ext = file.split('.').pop();
    const res = new Response(request.method === 'HEAD' ? null : body, {
      headers: { ...BASE, 'Content-Type': TYPES[ext], 'Cache-Control': ext === 'html' ? 'public, max-age=300' : 'public, max-age=604800' },
    });
    if (request.method === 'GET') ctx.waitUntil(caches.default.put(cacheKey, res.clone()));
    return res;
  },
  async scheduled(event, env, ctx) { ctx.waitUntil(warm(env)); },
};
