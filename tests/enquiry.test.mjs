// Tests for functions/api/enquiry.js with FormSubmit replaced by a local fake, so nothing is
// emailed. Run with: npm test
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { onRequestPost } from '../functions/api/enquiry.js';

const realFetch = globalThis.fetch;
let calls;
let nextIp = 1;

beforeEach(() => { calls = []; });
afterEach(() => { globalThis.fetch = realFetch; });

function fakeFormSubmit(reply = { success: 'true', message: 'The form was submitted successfully.' }, status = 200) {
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    if (reply instanceof Error) throw reply;
    return new Response(JSON.stringify(reply), { status, headers: { 'content-type': 'application/json' } });
  };
}

const ENV = { ENQUIRY_TO: 'leads@example.com' };
const QUOTE = {
  form: 'quote', name: 'Aoife Byrne', email: 'aoife@example.ie', phone: '01 555 0100', company: 'Byrne Foods',
  county: 'Dublin', sector: 'Manufacturing', spend: '€5,000 to €10,000', model: 'Solar PPA',
  message: 'Two buildings,\nboth with flat roofs.', source: 'CTA: hero',
};

function post(fields, { origin = 'https://aura-energy.pages.dev', ip, accept = 'application/json', as = 'form' } = {}) {
  const headers = { Accept: accept, 'CF-Connecting-IP': ip || `198.51.100.${nextIp++}` };
  if (origin) headers.Origin = origin;
  let body;
  if (as === 'json') {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(fields);
  } else {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
    body = new URLSearchParams(fields).toString();
  }
  return new Request('https://aura-energy.pages.dev/api/enquiry', { method: 'POST', headers, body });
}

const sent = () => JSON.parse(calls[0].init.body);

test('a quote request is emailed through FormSubmit with labelled fields', async () => {
  fakeFormSubmit();
  const res = await onRequestPost({ request: post({ ...QUOTE, _next: 'https://evil.example', extra: 'dropped' }), env: ENV });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, form: 'quote' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://formsubmit.co/ajax/leads@example.com');
  assert.equal(calls[0].init.headers.Referer, 'https://auraenergy.ie/');
  assert.deepEqual(sent(), {
    _subject: 'New quote request | auraenergy.ie', _template: 'table', _captcha: 'false', _replyto: 'aoife@example.ie',
    Name: 'Aoife Byrne', Email: 'aoife@example.ie', Phone: '01 555 0100', Company: 'Byrne Foods', County: 'Dublin',
    Sector: 'Manufacturing', 'Monthly spend': '€5,000 to €10,000', 'Preferred model': 'Solar PPA',
    Message: 'Two buildings,\nboth with flat roofs.', 'Came from': 'CTA: hero',
  });
});

test('the estimate and investor forms work too, and JSON bodies are accepted', async () => {
  fakeFormSubmit();
  let res = await onRequestPost({ request: post({ form: 'estimate', email: 'ops@example.ie', estimate: 'Manufacturing · 436 kWp' }), env: ENV });
  assert.deepEqual(await res.json(), { ok: true, form: 'estimate' });
  assert.equal(sent()._subject, 'New roof estimate request | auraenergy.ie');
  assert.equal(sent().Estimate, 'Manufacturing · 436 kWp');

  calls = [];
  res = await onRequestPost({ request: post({ form: 'investor', name: 'Sam', email: 'sam@example.com', type: 'A family office' }, { as: 'json' }), env: ENV });
  assert.deepEqual(await res.json(), { ok: true, form: 'investor' });
  assert.equal(sent()._subject, 'New investor enquiry | auraenergy.ie');
  assert.equal(sent()['Investor type'], 'A family office');
});

test('the home estimate form carries its lead grade in the subject', async () => {
  fakeFormSubmit();
  const lead = {
    form: 'home', name: 'Niamh Kelly', email: 'niamh@example.ie', eircode: 'D24 X2Y3', home: 'Semi-detached',
    roof: 'South', grade: 'A', estimate: '10 panels (4.4 kWp)', source: 'google / maps',
  };
  let res = await onRequestPost({ request: post(lead), env: ENV });
  assert.deepEqual(await res.json(), { ok: true, form: 'home' });
  assert.equal(sent()._subject, 'New home solar estimate (Grade A) | auraenergy.ie');
  assert.equal(sent()['Lead grade'], 'A');
  assert.equal(sent()['Came from'], 'google / maps');
  assert.equal(sent()._replyto, 'niamh@example.ie');

  calls = [];
  res = await onRequestPost({ request: post({ ...lead, grade: 'Z<script>' }), env: ENV });
  assert.equal(sent()._subject, 'New home solar estimate | auraenergy.ie');

  calls = [];
  res = await onRequestPost({ request: post({ form: 'home', name: 'Niamh', email: 'niamh@example.ie' }), env: ENV });
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), { error: 'invalid', fields: ['eircode'], form: 'home' });
  assert.equal(calls.length, 0);
});

test('a site visit request names the site type in the subject and needs a day', async () => {
  fakeFormSubmit();
  const visit = {
    form: 'visit', site: 'Farm', name: 'Seán Walsh', email: 'sean@example.ie', phone: '087 555 0100',
    eircode: 'R95 X2Y3', days: 'Tue 8 Dec, Thu 10 Dec', time: 'Morning', message: 'Dairy, 120 cows',
  };
  let res = await onRequestPost({ request: post(visit), env: ENV });
  assert.deepEqual(await res.json(), { ok: true, form: 'visit' });
  assert.equal(sent()._subject, 'New site visit request (Farm) | auraenergy.ie');
  assert.equal(sent()['Preferred days'], 'Tue 8 Dec, Thu 10 Dec');
  assert.equal(sent()['Time of day'], 'Morning');
  assert.equal(sent()._replyto, 'sean@example.ie');

  calls = [];
  res = await onRequestPost({ request: post({ ...visit, site: 'Farm\nBcc: x@example.com' }), env: ENV });
  assert.equal(sent()._subject, 'New site visit request | auraenergy.ie');

  calls = [];
  res = await onRequestPost({ request: post({ ...visit, days: '', phone: '' }), env: ENV });
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), { error: 'invalid', fields: ['phone', 'days'], form: 'visit' });
  assert.equal(calls.length, 0);
});

test('bills uploaded with a site visit go in a separate email, and bad files are refused', async () => {
  fakeFormSubmit();
  const fd = new FormData();
  for (const [k, v] of Object.entries({ form: 'visit', site: 'Farm', name: 'Seán Walsh', email: 'sean@example.ie', phone: '087 555 0100', eircode: 'R95 X2Y3', days: 'Tue 8 Dec', mprn: '10012345678' })) fd.append(k, v);
  fd.append('bills', new File(['%PDF-1.4 test'], 'June bill.pdf', { type: 'application/pdf' }));
  fd.append('bills', new File(['jpeg'], 'july.jpg', { type: 'image/jpeg' }));
  const req = (body) => new Request('https://aura-energy.pages.dev/api/enquiry', {
    method: 'POST', body, headers: { Accept: 'application/json', Origin: 'https://aura-energy.pages.dev', 'CF-Connecting-IP': `198.51.100.${nextIp++}` },
  });
  let res = await onRequestPost({ request: req(fd), env: ENV });
  assert.deepEqual(await res.json(), { ok: true, form: 'visit' });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, 'https://formsubmit.co/leads@example.com');
  const files = calls[0].init.body;
  assert.equal(files.get('_subject'), 'Bills for: New site visit request (Farm) | auraenergy.ie');
  assert.equal(files.get('attachment').name, 'June bill.pdf');
  assert.equal(files.get('attachment2').name, 'july.jpg');
  const main = JSON.parse(calls[1].init.body);
  assert.equal(main['Bills uploaded'], '2 files, sent in a separate email');
  assert.equal(main.MPRN, '10012345678');

  calls = [];
  const bad = new FormData();
  for (const [k, v] of fd) if (k !== 'bills') bad.append(k, v);
  bad.append('bills', new File(['MZ'], 'virus.exe', { type: 'application/octet-stream' }));
  res = await onRequestPost({ request: req(bad), env: ENV });
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), { error: 'invalid', fields: ['bills'], form: 'visit' });
  assert.equal(calls.length, 0);
});

test('the ad quiz form carries its grade in the subject and the advert it came from', async () => {
  fakeFormSubmit();
  const lead = { form: 'quiz', product: 'Solar panels and a battery', name: 'Niamh Doyle', phone: '087 123 4567', email: 'niamh@example.ie', eircode: 'D15 X2Y3',
    home: 'Semi-detached', owner: 'Yes, I own it', bill: '€250 to €400', grade: 'A', county: 'Dublin',
    source: "Meta / Video / We're in County Dublin / Full Funnel", estimate: '10 panels (4.4 kWp) with a battery' };
  const res = await onRequestPost({ request: post(lead), env: ENV });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, form: 'quiz' });
  const sent = JSON.parse(calls[0].init.body);
  assert.equal(sent._subject, 'New home quote request (ad quiz), Grade A | auraenergy.ie');
  assert.equal(sent._replyto, 'niamh@example.ie');
  assert.equal(sent.Advert, "Meta / Video / We're in County Dublin / Full Funnel");
  assert.equal(sent['Advert county'], 'Dublin');
  assert.equal(sent['Interested in'], 'Solar panels and a battery');
  const noPhone = await onRequestPost({ request: post({ ...lead, phone: '' }), env: ENV });
  assert.equal(noPhone.status, 400);
  assert.deepEqual((await noPhone.json()).fields, ['phone']);
  assert.equal(calls.length, 1);
});

test('the contact page form says business or home in the subject', async () => {
  fakeFormSubmit();
  const home = await onRequestPost({ request: post({ form: 'contact', audience: 'Home', name: 'Ciara Walsh', email: 'ciara@example.ie', eircode: 'D07 X2Y3', spend: '€250 to €400', message: 'South-facing roof.' }), env: ENV });
  assert.equal(home.status, 200);
  assert.deepEqual(await home.json(), { ok: true, form: 'contact' });
  const sent = JSON.parse(calls[0].init.body);
  assert.equal(sent._subject, 'New home quote request (contact page) | auraenergy.ie');
  assert.equal(sent.For, 'Home');
  assert.equal(sent['Electricity spend'], '€250 to €400');
  const biz = await onRequestPost({ request: post({ form: 'contact', audience: 'Business', name: 'Tom Daly', email: 'tom@example.ie', company: 'Daly Logistics' }), env: ENV });
  assert.equal(biz.status, 200);
  assert.equal(JSON.parse(calls[1].init.body)._subject, 'New business quote request (contact page) | auraenergy.ie');
  const bad = await onRequestPost({ request: post({ form: 'contact', audience: 'Home', name: '', email: 'not-an-email' }), env: ENV });
  assert.equal(bad.status, 400);
  assert.equal(calls.length, 2);
});

test('the destination address only comes from the ENQUIRY_TO setting', async () => {
  fakeFormSubmit();
  for (const env of [{}, { ENQUIRY_TO: 'not an address' }]) {
    const res = await onRequestPost({ request: post(QUOTE), env });
    assert.equal(res.status, 503);
    assert.deepEqual(await res.json(), { error: 'unavailable', form: 'quote' });
  }
  assert.equal(calls.length, 0);
});

test('missing or wrong details are sent back before anything is emailed', async () => {
  fakeFormSubmit();
  let res = await onRequestPost({ request: post({ form: 'quote', name: 'Aoife', email: 'aoife@example.ie' }), env: ENV });
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), { error: 'invalid', fields: ['company', 'county', 'sector', 'spend'], form: 'quote' });

  res = await onRequestPost({ request: post({ ...QUOTE, email: 'aoife at example' }), env: ENV });
  assert.deepEqual(await res.json(), { error: 'invalid', fields: ['email'], form: 'quote' });

  for (const form of ['', 'newsletter', '__proto__', 'toString']) {
    res = await onRequestPost({ request: post({ ...QUOTE, form }), env: ENV });
    assert.equal(res.status, 400, form);
  }
  res = await onRequestPost({ request: post(['not', 'an', 'object'], { as: 'json' }), env: ENV });
  assert.equal(res.status, 400);
  assert.equal(calls.length, 0);
});

test('bots that fill the hidden field are thanked and nothing is sent', async () => {
  fakeFormSubmit();
  const res = await onRequestPost({ request: post({ ...QUOTE, _honey: 'http://spam.example' }), env: ENV });
  assert.deepEqual(await res.json(), { ok: true, form: 'quote' });
  assert.equal(calls.length, 0);
});

test('long or messy values are cleaned and capped', async () => {
  fakeFormSubmit();
  await onRequestPost({ request: post({ ...QUOTE, name: '  Aoife\u0000 Byrne\u0007  ', company: 'x'.repeat(500), message: 'm'.repeat(5000) }), env: ENV });
  assert.equal(sent().Name, 'Aoife  Byrne');
  assert.equal(sent().Company.length, 300);
  assert.equal(sent().Message.length, 3000);
});

test('if FormSubmit refuses or is unreachable, the visitor is told it did not send', async () => {
  fakeFormSubmit({ success: 'false', message: 'This form needs Activation.' });
  let res = await onRequestPost({ request: post(QUOTE), env: ENV });
  assert.equal(res.status, 502);
  assert.deepEqual(await res.json(), { error: 'unavailable', form: 'quote' });

  fakeFormSubmit({ message: 'Server error' }, 500);
  res = await onRequestPost({ request: post(QUOTE), env: ENV });
  assert.equal(res.status, 502);

  fakeFormSubmit(new TypeError('fetch failed'));
  res = await onRequestPost({ request: post(QUOTE), env: ENV });
  assert.equal(res.status, 502);
});

test('without JavaScript the visitor gets a short page back, never the address', async () => {
  fakeFormSubmit();
  let res = await onRequestPost({ request: post(QUOTE, { accept: 'text/html' }), env: ENV });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  let html = await res.text();
  assert.match(html, /Thanks, we have your details/);
  assert.match(html, /href="\/#quote"/);
  assert.equal(html.includes('leads@example.com'), false);

  res = await onRequestPost({ request: post({ ...QUOTE, email: '' }, { accept: 'text/html' }), env: ENV });
  assert.equal(res.status, 400);
  html = await res.text();
  assert.match(html, /did not send/);
  assert.match(html, /check the form/);
});

test('the page sent back without JavaScript is locked down: no scripts, frames or forms', async () => {
  fakeFormSubmit();
  const res = await onRequestPost({ request: post(QUOTE, { accept: 'text/html' }), env: ENV });
  const csp = res.headers.get('content-security-policy');
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /form-action 'none'/);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('x-frame-options'), 'DENY');
  const html = await res.text();
  assert.equal(/<script|<iframe|<form|<img/i.test(html), false);
});

test('a post too big to be a real enquiry is refused without being read or sent', async () => {
  fakeFormSubmit();
  // 1. it says how big it is: nothing is read
  let pulled = 0;
  const headers = { Accept: 'application/json', Origin: 'https://aura-energy.pages.dev', 'Content-Type': 'application/x-www-form-urlencoded' };
  let res = await onRequestPost({ env: ENV, request: new Request('https://aura-energy.pages.dev/api/enquiry', {
    method: 'POST', duplex: 'half',
    headers: { ...headers, 'CF-Connecting-IP': '198.51.100.201', 'Content-Length': String(40 * 1024 * 1024) },
    body: new ReadableStream({ pull(c) { pulled++; c.enqueue(new Uint8Array(1024)); c.close(); } }),
  }) });
  assert.equal(res.status, 413);
  assert.deepEqual(await res.json(), { error: 'too_large' });
  assert.equal(pulled <= 1, true);

  // 2. it does not say: reading stops just past the limit, long before the end
  let chunks = 0;
  const chunk = new Uint8Array(1024 * 1024);
  res = await onRequestPost({ env: ENV, request: new Request('https://aura-energy.pages.dev/api/enquiry', {
    method: 'POST', duplex: 'half',
    headers: { ...headers, 'CF-Connecting-IP': '198.51.100.202' },
    body: new ReadableStream({ pull(c) { if (++chunks > 60) c.close(); else c.enqueue(chunk); } }),
  }) });
  assert.equal(res.status, 413);
  assert.equal(chunks < 20, true, `read ${chunks} MB of a 60 MB post`);
  assert.equal(calls.length, 0);

  // without JavaScript the visitor gets a page that says so
  res = await onRequestPost({ env: ENV, request: new Request('https://aura-energy.pages.dev/api/enquiry', {
    method: 'POST', duplex: 'half',
    headers: { ...headers, Accept: 'text/html', 'CF-Connecting-IP': '198.51.100.203', 'Content-Length': String(40 * 1024 * 1024) },
    body: new ReadableStream({ pull(c) { c.close(); } }),
  }) });
  assert.equal(res.status, 413);
  assert.match(await res.text(), /too big to send/);
});

test('SITE_URL sets the page FormSubmit sees', async () => {
  fakeFormSubmit();
  await onRequestPost({ request: post(QUOTE), env: { ...ENV, SITE_URL: 'https://www.auraenergy.ie/' } });
  assert.equal(calls[0].init.headers.Referer, 'https://www.auraenergy.ie/');
  assert.equal(calls[0].init.headers.Origin, 'https://www.auraenergy.ie');
});

test('other websites are refused', async () => {
  fakeFormSubmit();
  for (const origin of ['https://evil.example', null]) {
    const res = await onRequestPost({ request: post(QUOTE, { origin }), env: ENV });
    assert.equal(res.status, 403);
  }
  const live = await onRequestPost({ request: post(QUOTE, { origin: 'https://auraenergy.ie' }), env: ENV });
  assert.equal(live.status, 200);
  assert.equal(calls.length, 1);
});

test('each visitor can send 6 enquiries in 10 minutes', async () => {
  fakeFormSubmit();
  const ip = '203.0.113.99';
  for (let i = 0; i < 6; i++) {
    const res = await onRequestPost({ request: post(QUOTE, { ip }), env: ENV });
    assert.equal(res.status, 200);
  }
  const blocked = await onRequestPost({ request: post(QUOTE, { ip }), env: ENV });
  assert.equal(blocked.status, 429);
  assert.deepEqual(await blocked.json(), { error: 'busy' });
  assert.equal(calls.length, 6);
});

test('a configured Cloudflare rate limiter is used instead', async () => {
  fakeFormSubmit();
  const env = { ...ENV, ENQUIRY_LIMITER: { limit: async () => ({ success: false }) } };
  const res = await onRequestPost({ request: post(QUOTE), env });
  assert.equal(res.status, 429);
  assert.equal(calls.length, 0);
});
