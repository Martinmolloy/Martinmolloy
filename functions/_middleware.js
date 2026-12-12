// quiz.auraenergy.ie: the adverts' landing page lives at the root of this subdomain.
//
// The whole site is one Cloudflare Pages project, so every domain attached to it serves the same
// files. This sends the quiz subdomain's front door to the quiz page (public/quiz.html) and leaves
// every other address alone. public/_routes.json keeps it off everything but those few paths.
//
// To switch it on: Pages project, Custom domains, add quiz.auraenergy.ie.

const QUIZ_HOST = /^quiz\./i;
const FRONT_DOORS = new Set(['/', '/quiz', '/quiz/', '/quiz.html', '/contact', '/contact/']);

export async function onRequest({ request, env, next }) {
  try {
    const url = new URL(request.url);
    if (!QUIZ_HOST.test(url.hostname) || !FRONT_DOORS.has(url.pathname)) return next();
    if (request.method !== 'GET' && request.method !== 'HEAD') return next();
    // one address for the page, so its links to pictures and the form all resolve: the root, with the advert's tags kept
    if (url.pathname !== '/') return Response.redirect(url.origin + '/' + url.search, 302);
    const page = new URL('/quiz', url);
    page.search = '';
    const res = await env.ASSETS.fetch(new Request(page, { method: request.method, headers: request.headers }));
    return res.ok ? res : next();
  } catch {
    return next();   // never let this get between a visitor and the site
  }
}
