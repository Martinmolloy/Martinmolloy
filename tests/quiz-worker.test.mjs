// Tests for workers/quiz-subdomain/worker.js with KV, the edge cache and GitHub replaced by local fakes.
// Run with: npm test
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import worker from '../workers/quiz-subdomain/worker.js';

const realFetch = globalThis.fetch;
let fetched, kv, cache, waits;
const REV = 'abc123';
const env = () => ({ REV, FILES: {
  get: async (k) => (kv.has(k) ? kv.get(k) : null),
  put: async (k, v) => { kv.set(k, typeof v === 'string' ? v : v.slice(0)); },
} });
const ctx = () => ({ waitUntil: (p) => waits.push(p) });
const get = async (url, init) => { const res = await worker.fetch(new Request(url, init), env(), ctx()); await Promise.all(waits); return res; };

beforeEach(() => {
  fetched = []; kv = new Map(); cache = new Map(); waits = [];
  globalThis.caches = { default: { match: async (r) => { const hit = cache.get(r.url); return hit ? hit.clone() : undefined; }, put: async (r, res) => { cache.set(r.url, res); } } };
  globalThis.fetch = async (url) => {        // the repository: serve the real files from public/
    url = String(url); fetched.push(url);
    const m = url.match(/^https:\/\/raw\.githubusercontent\.com\/Martinmolloy\/Martinmolloy\/abc123\/public\/(.+)$/);
    if (!m) return new Response('no', { status: 404 });
    try { return new Response(await readFile(new URL('../public/' + m[1], import.meta.url))); } catch { return new Response('no', { status: 404 }); }
  };
});
afterEach(() => { globalThis.fetch = realFetch; delete globalThis.caches; });

test('the front door is the quiz page, kept out of search results', async () => {
  const res = await get('https://quiz.auraenergy.ie/?utm_source=Meta&product=solar-battery');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.equal(res.headers.get('x-robots-tag'), 'noindex');
  const html = await res.text();
  assert.match(html, /id="quizForm"/);
  assert.equal(html.length > 50000, true);
  assert.deepEqual(fetched, ['https://raw.githubusercontent.com/Martinmolloy/Martinmolloy/abc123/public/quiz.html']);
});

test('each file comes from the repository once, then from Cloudflare', async () => {
  await get('https://quiz.auraenergy.ie/');
  cache.clear();                                             // a different data centre: no edge cache, but KV has it
  const again = await get('https://quiz.auraenergy.ie/?utm_campaign=other');
  assert.equal(again.status, 200);
  assert.equal(fetched.length, 1);
  assert.equal(kv.has('abc123/quiz.html'), true);
  const third = await get('https://quiz.auraenergy.ie/');    // same data centre: the edge cache answers
  assert.match(await third.text(), /id="quizForm"/);
  assert.equal(fetched.length, 1);
});

test('the picture, the icons and the legal pages are served with the right type', async () => {
  for (const [path, type] of [['/assets/home/homes-owners-900.webp', 'image/webp'], ['/assets/home/homes-owners-1800.jpg', 'image/jpeg'], ['/favicon.svg', 'image/svg+xml'],
    ['/favicon.ico', 'image/x-icon'], ['/apple-touch-icon.png', 'image/png'], ['/privacy.html', 'text/html; charset=utf-8'], ['/terms', 'text/html; charset=utf-8']]) {
    const res = await get('https://quiz.auraenergy.ie' + path);
    assert.equal(res.status, 200, path);
    assert.equal(res.headers.get('content-type'), type, path);
    assert.equal((await res.arrayBuffer()).byteLength > 200, true, path);
  }
});

test('other ways in go to the front door with the advert tags kept', async () => {
  for (const path of ['/contact/', '/quiz', '/quiz.html', '/index.html']) {
    const res = await get('https://quiz.auraenergy.ie' + path + '?ps_product=Solar+%26+Battery&utm_campaign=County+Dublin');
    assert.equal(res.status, 302, path);
    assert.equal(res.headers.get('location'), 'https://quiz.auraenergy.ie/?ps_product=Solar+%26+Battery&utm_campaign=County+Dublin');
  }
});

test('nothing else in the repository can be reached, and the form address answers 404 so the quiz sends direct', async () => {
  for (const [path, init] of [['/about', {}], ['/index', {}], ['/assets/aura-energy-brochure.pdf', {}], ['/../functions/api/enquiry.js', {}], ['/__proto__', {}], ['/toString', {}],
    ['/api/enquiry', { method: 'POST', body: 'form=quiz' }], ['/', { method: 'POST', body: 'x' }]]) {
    const res = await get('https://quiz.auraenergy.ie' + path, init);
    assert.equal(res.status, 404, path);
  }
  assert.equal(fetched.length, 0);
});

test('if the repository cannot be reached, the visitor is asked to try again and nothing is stored', async () => {
  globalThis.fetch = async () => new Response('rate limited', { status: 429 });
  const res = await get('https://quiz.auraenergy.ie/');
  assert.equal(res.status, 503);
  assert.equal(kv.size, 0);
  assert.equal(cache.size, 0);
});

test('the scheduled run fetches every file and leaves a note of what it stored', async () => {
  await worker.scheduled({}, env(), ctx()); await Promise.all(waits);
  const note = JSON.parse(kv.get('status/abc123'));
  assert.equal(note.rev, 'abc123');
  assert.equal(Object.keys(note.files).length, 11);
  for (const [file, size] of Object.entries(note.files)) assert.equal(typeof size === 'number' && size > 200, true, file + ' ' + size);
  assert.equal(note.files['quiz.html'], (await readFile(new URL('../public/quiz.html', import.meta.url))).byteLength);
});
