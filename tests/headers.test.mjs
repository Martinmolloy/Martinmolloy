// Checks on public/_headers, the security headers Cloudflare adds to every page. Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const pub = new URL('../public/', import.meta.url);
const headers = readFileSync(new URL('_headers', pub), 'utf8');
const pages = readdirSync(pub).filter((f) => f.endsWith('.html'));

test('every page is sent with the security headers', () => {
  const all = headers.split(/\n\s*\n/)[0];
  assert.match(all, /^\/\*\n/);
  for (const line of [
    'X-Content-Type-Options: nosniff',
    'Referrer-Policy: strict-origin-when-cross-origin',
    'X-Frame-Options: SAMEORIGIN',
    "frame-ancestors 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ]) assert.equal(all.includes(line), true, line);
});

test('where there is no chat function, the stand-in file tells the page to keep the chat box hidden', () => {
  assert.deepEqual(JSON.parse(readFileSync(new URL('api/chat', pub), 'utf8')), { ready: false });
  const home = readFileSync(new URL('index.html', pub), 'utf8');
  assert.match(home, /<section class="section-sm agent-sec" id="assistant" hidden>/);
});

test("the pages fit those rules: forms post to this site, and nothing uses <base>, <object> or <embed>", () => {
  for (const name of pages) {
    const html = readFileSync(new URL(name, pub), 'utf8');
    for (const [, action] of html.matchAll(/<form\b[^>]*\baction="([^"]*)"/g)) {
      assert.match(action, /^\/(?!\/)/, `${name}: a form posts to ${action}`);
    }
    assert.equal(/<(base|object|embed)\b/i.test(html), false, `${name} uses <base>, <object> or <embed>`);
    assert.equal(/\b(src|href|action)="http:\/\//i.test(html), false, `${name} has an http:// address`);
  }
});
