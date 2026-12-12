// Tests for functions/_middleware.js: the quiz subdomain shows the quiz page, and nothing else changes.
// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onRequest } from '../functions/_middleware.js';

function ctx(url, { method = 'GET', assetStatus = 200, throws = false } = {}) {
  const calls = { assets: [], next: 0 };
  return {
    calls,
    request: new Request(url, { method }),
    env: { ASSETS: { fetch: async (req) => {
      if (throws) throw new Error('assets down');
      calls.assets.push(req.url);
      return new Response('<h1>quiz</h1>', { status: assetStatus, headers: { 'content-type': 'text/html' } });
    } } },
    next: async () => { calls.next++; return new Response('site', { status: 200 }); },
  };
}

test('the quiz subdomain serves the quiz page at its root, and keeps the advert tags in the address', async () => {
  const c = ctx('https://quiz.auraenergy.ie/?utm_source=Meta&product=solar-battery');
  const res = await onRequest(c);
  assert.equal(res.status, 200);
  assert.equal(await res.text(), '<h1>quiz</h1>');
  assert.deepEqual(c.calls.assets, ['https://quiz.auraenergy.ie/quiz']);
  assert.equal(c.calls.next, 0);
});

test('other ways in on the quiz subdomain go to its root with the tags kept', async () => {
  for (const path of ['/contact/', '/contact', '/quiz', '/quiz.html']) {
    const c = ctx('https://quiz.auraenergy.ie' + path + '?utm_campaign=County+Dublin&ps_product=Solar+%26+Battery');
    const res = await onRequest(c);
    assert.equal(res.status, 302, path);
    assert.equal(res.headers.get('location'), 'https://quiz.auraenergy.ie/?utm_campaign=County+Dublin&ps_product=Solar+%26+Battery', path);
    assert.equal(c.calls.assets.length, 0);
  }
});

test('the main site is left alone', async () => {
  for (const url of ['https://auraenergy.ie/', 'https://www.auraenergy.ie/', 'https://auraenergy.ie/quiz', 'https://auraenergy.ie/contact', 'https://aura-energy.pages.dev/']) {
    const c = ctx(url);
    const res = await onRequest(c);
    assert.equal(await res.text(), 'site', url);
    assert.equal(c.calls.next, 1, url);
    assert.equal(c.calls.assets.length, 0, url);
  }
});

test('everything else on the quiz subdomain passes through: pictures, the form, other pages', async () => {
  for (const [path, method] of [['/assets/home/homes-owners-900.webp', 'GET'], ['/api/enquiry', 'POST'], ['/privacy', 'GET'], ['/', 'POST']]) {
    const c = ctx('https://quiz.auraenergy.ie' + path, { method });
    await onRequest(c);
    assert.equal(c.calls.next, 1, path);
    assert.equal(c.calls.assets.length, 0, path);
  }
});

test('if the quiz page cannot be served, the visitor still gets the site', async () => {
  let c = ctx('https://quiz.auraenergy.ie/', { assetStatus: 404 });
  assert.equal(await (await onRequest(c)).text(), 'site');
  c = ctx('https://quiz.auraenergy.ie/', { throws: true });
  assert.equal(await (await onRequest(c)).text(), 'site');
});
