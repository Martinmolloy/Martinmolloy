// POST /api/enquiry: the quote, roof estimate, investor, home estimate, site visit, contact and ad quiz forms (Cloudflare Pages Function).
//
// The forms post here rather than straight to an email service, so the address enquiries go
// to never appears in the page or in this repository: it comes from the ENQUIRY_TO setting.
// Each enquiry is passed to FormSubmit (formsubmit.co), which emails it there with the
// visitor's address as the reply-to.
//
//   ENQUIRY_TO  where enquiries are emailed. Required: set it in Cloudflare Pages (Settings,
//               Variables and Secrets). Without it the forms show an error asking the
//               visitor to email or call instead, so nothing is lost silently.
//   SITE_URL    the live site address, which FormSubmit shows as the form's page
//               (default https://auraenergy.ie/).
//
// FormSubmit asks the ENQUIRY_TO address to activate the form once: send one test enquiry
// after deploying and click the link in the email it sends. Until then enquiries fail with an
// error the visitor can see.
//
// The page sends each form with fetch and gets JSON back:
//   { "ok": true, "form": "quote" }
//   { "error": "invalid", "fields": ["email"] }       a required field is missing or wrong
//   { "error": "busy" | "forbidden" | "unavailable" | "too_large" }
// Without JavaScript the browser posts the form normally and gets a short page back.

import { originAllowed, rateLimiter, readCapped, json } from '../../lib/request-guards.js';

const DEFAULT_SITE = 'https://auraenergy.ie/';
const FORMSUBMIT = 'https://formsubmit.co/ajax/';
const RATE_WINDOW_MS = 10 * 60_000;
const RATE_MAX = 6;                // enquiries per visitor IP per 10 minutes
const MAX_FIELD = 300;             // characters per field
const MAX_LONG = 3000;             // for the message and the estimate summary
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Every field each form may send, with its label in the email. Anything else is dropped.
const FORMS = {
  quote: {
    subject: 'New quote request | auraenergy.ie',
    back: '/#quote',
    required: ['name', 'email', 'company', 'county', 'sector', 'spend'],
    fields: {
      name: 'Name', email: 'Email', phone: 'Phone', company: 'Company', role: 'Role',
      county: 'County', sector: 'Sector', eircode: 'Eircode', ownership: 'Premises ownership',
      spend: 'Monthly spend', model: 'Preferred model', timeframe: 'Timeframe',
      message: 'Message', source: 'Came from',
    },
  },
  estimate: {
    subject: 'New roof estimate request | auraenergy.ie',
    back: '/#calculator',
    required: ['email'],
    fields: { email: 'Email', estimate: 'Estimate' },
  },
  // The homeowner estimate on /residential. Its grade (A, B or C) goes in the subject line.
  home: {
    subject: (v) => `New home solar estimate${/^[ABC]$/.test(v.grade) ? ` (Grade ${v.grade})` : ''} | auraenergy.ie`,
    back: '/residential#estimate',
    required: ['name', 'email', 'eircode'],
    fields: {
      name: 'Name', email: 'Email', phone: 'Phone', eircode: 'Eircode', home: 'Home type', owner: 'Ownership',
      roof: 'Roof faces', shade: 'Shade', bill: 'Bill every two months', daytime: 'Home during the day',
      extras: 'Interested in', built: 'Built and lived in before 2025', timeframe: 'Timeframe',
      estimate: 'Estimate', grade: 'Lead grade', source: 'Came from',
    },
  },
  // The "Book a site visit" page. Only a known site type goes in the subject line.
  visit: {
    subject: (v) => `New site visit request${VISIT_SITES.has(v.site) ? ` (${v.site})` : ''} | auraenergy.ie`,
    back: '/book-a-visit',
    required: ['name', 'email', 'phone', 'eircode', 'days'],
    fields: {
      site: 'Site type', name: 'Name', email: 'Email', phone: 'Phone', company: 'Business or farm',
      eircode: 'Eircode', days: 'Preferred days', time: 'Time of day', bill: 'Electricity bill or usage',
      mprn: 'MPRN', message: 'Notes', source: 'Came from',
    },
    files: true,   // up to three bills (PDF or photos), emailed on in a second message
  },
  // The adverts' landing page (/quiz, and quiz.auraenergy.ie): a short home quiz. The lead grade goes in the
  // subject, and "Advert" carries the campaign the visitor came from.
  quiz: {
    subject: (v) => `New home quote request (ad quiz)${/^[ABC]$/.test(v.grade) ? `, Grade ${v.grade}` : ''} | auraenergy.ie`,
    back: '/quiz',
    required: ['name', 'email', 'phone', 'eircode'],
    fields: {
      product: 'Interested in', name: 'Name', phone: 'Phone', email: 'Email', eircode: 'Eircode', home: 'Home type',
      owner: 'Ownership', bill: 'Bill every two months', estimate: 'Estimate', grade: 'Lead grade',
      county: 'Advert county', source: 'Advert',
    },
  },
  // The contact page: a short quote request for a business or a home, whichever the visitor chose.
  contact: {
    subject: (v) => `New ${v.audience === 'Home' ? 'home' : 'business'} quote request (contact page) | auraenergy.ie`,
    back: '/contact',
    required: ['name', 'email'],
    fields: {
      audience: 'For', name: 'Name', email: 'Email', phone: 'Phone', company: 'Company', eircode: 'Eircode',
      spend: 'Electricity spend', message: 'Message', source: 'Came from',
    },
  },
  investor: {
    subject: 'New investor enquiry | auraenergy.ie',
    back: '/investors',
    required: ['name', 'email', 'type'],
    fields: {
      name: 'Name', email: 'Email', type: 'Investor type', amount: 'Indicative amount',
      organisation: 'Organisation', message: 'Message',
    },
  },
};
const LONG_FIELDS = new Set(['message', 'estimate']);
// Bills uploaded with a site visit request
const MAX_FILES = 3;
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_TOTAL_BYTES = 10 * 1024 * 1024;
const MAX_BODY_BYTES = MAX_TOTAL_BYTES + 512 * 1024;   // the bills plus the form's text; a bigger post is not read
const FILE_TYPES = /^(application\/pdf|image\/(jpeg|png|webp|heic|heif))$/;
const FILE_EXT = /\.(pdf|jpe?g|png|webp|heic|heif)$/i;
const VISIT_SITES = new Set(['Farm', 'Factory or warehouse', 'Retail', 'Office', 'Hotel or hospitality', 'School or community', 'Other']);

// Uses a Cloudflare rate limiting binding called ENQUIRY_LIMITER when one is configured.
const withinRateLimit = rateLimiter({ windowMs: RATE_WINDOW_MS, max: RATE_MAX });

export async function onRequestPost({ request, env }) {
  const wantsJson = (request.headers.get('Accept') || '').includes('application/json');
  const reply = (body, status) => (wantsJson ? json(body, status) : page(body, status));

  if (!originAllowed(request.headers.get('Origin'), request.url, env.ALLOWED_ORIGINS)) {
    return reply({ error: 'forbidden' }, 403);
  }
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  if (!(await withinRateLimit(ip, env.ENQUIRY_LIMITER))) {
    return reply({ error: 'busy' }, 429);
  }

  const { data, files, tooBig } = await readBody(request);
  if (tooBig) return reply({ error: 'too_large' }, 413);
  const name = data && Object.hasOwn(FORMS, data.form) ? data.form : null;
  if (!name) return reply({ error: 'invalid', fields: [] }, 400);
  const form = FORMS[name];
  // People never see the _honey field; bots fill it in. Say thanks and send nothing.
  if (data._honey) return reply({ ok: true, form: name }, 200);

  const values = {};
  for (const key of Object.keys(form.fields)) {
    values[key] = clean(data[key], LONG_FIELDS.has(key) ? MAX_LONG : MAX_FIELD);
  }
  const bad = form.required.filter((key) => !values[key]);
  if (values.email && !EMAIL.test(values.email)) bad.push('email');
  const uploads = form.files ? files : [];
  if (uploads.length > MAX_FILES
    || uploads.some((f) => f.size > MAX_FILE_BYTES || !(FILE_TYPES.test(f.type) || FILE_EXT.test(f.name || '')))
    || uploads.reduce((n, f) => n + f.size, 0) > MAX_TOTAL_BYTES) bad.push('bills');
  if (bad.length) return reply({ error: 'invalid', fields: [...new Set(bad)], form: name }, 400);

  const to = (env.ENQUIRY_TO || '').trim();
  if (!EMAIL.test(to)) {
    console.error('enquiry: ENQUIRY_TO is not set, so enquiries cannot be sent');
    return reply({ error: 'unavailable', form: name }, 503);
  }

  const subject = typeof form.subject === 'function' ? form.subject(values) : form.subject;
  const message = { _subject: subject, _template: 'table', _captcha: 'false', _replyto: values.email };
  for (const [key, label] of Object.entries(form.fields)) {
    if (values[key]) message[label] = values[key];
  }
  const site = env.SITE_URL || DEFAULT_SITE;
  if (uploads.length) {
    const sent = await sendFiles(to, site, subject, values, uploads);
    const n = `${uploads.length} file${uploads.length > 1 ? 's' : ''}`;
    message['Bills uploaded'] = sent ? `${n}, sent in a separate email` : `${n}, but they did not come through. Ask for the bills at the visit.`;
  }
  try {
    const res = await fetch(FORMSUBMIT + encodeURIComponent(to).replace('%40', '@'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Referer: site,
        Origin: new URL(site).origin,
      },
      body: JSON.stringify(message),
      signal: AbortSignal.timeout(15_000),
    });
    const result = await res.json().catch(() => null);
    if (!res.ok || !result || String(result.success) !== 'true') {
      // Until the form is activated, FormSubmit answers with a message asking for that.
      console.error('enquiry: FormSubmit did not send it', res.status, result && result.message);
      return reply({ error: 'unavailable', form: name }, 502);
    }
  } catch (err) {
    console.error('enquiry: could not reach FormSubmit', err && err.message);
    return reply({ error: 'unavailable', form: name }, 502);
  }
  return reply({ ok: true, form: name }, 200);
}

// FormSubmit's JSON endpoint carries text only, so bills go to its standard endpoint as a
// multipart post, which attaches them to an email of their own. True when FormSubmit took them.
async function sendFiles(to, site, subject, values, uploads) {
  const body = new FormData();
  body.append('_subject', `Bills for: ${subject}`);
  body.append('_captcha', 'false');
  body.append('_template', 'table');
  if (values.email) body.append('_replyto', values.email);
  for (const [key, label] of [['name', 'Name'], ['email', 'Email'], ['company', 'Business or farm'], ['eircode', 'Eircode']]) {
    if (values[key]) body.append(label, values[key]);
  }
  uploads.forEach((file, i) => body.append(i ? `attachment${i + 1}` : 'attachment', file, safeName(file.name, i)));
  try {
    const res = await fetch('https://formsubmit.co/' + encodeURIComponent(to).replace('%40', '@'), {
      method: 'POST',
      headers: { Referer: site, Origin: new URL(site).origin },
      body,
      redirect: 'manual',   // success is a redirect to FormSubmit's thank-you page
      signal: AbortSignal.timeout(30_000),
    });
    if (res.status >= 400) console.error('enquiry: FormSubmit did not take the bills', res.status);
    return res.status < 400;
  } catch (err) {
    console.error('enquiry: could not send the bills', err && err.message);
    return false;
  }
}

function safeName(name, i) {
  const clean = String(name || '').replace(/[^\w.\- ]+/g, '').trim().slice(-80);
  return clean || `bill-${i + 1}`;
}

// Form posts (with or without JavaScript) and JSON both work. Text values are kept, and files
// sent as "bills" are passed back separately; anything else is dropped.
async function readBody(request) {
  const bytes = await readCapped(request, MAX_BODY_BYTES);
  if (!bytes) return { data: null, files: [], tooBig: true };
  try {
    const type = request.headers.get('Content-Type') || '';
    if (type.includes('application/json')) {
      const body = JSON.parse(new TextDecoder().decode(bytes));
      return { data: body && typeof body === 'object' && !Array.isArray(body) ? body : null, files: [] };
    }
    const out = {};
    const files = [];
    for (const [key, value] of await new Response(bytes, { headers: { 'Content-Type': type } }).formData()) {
      if (typeof value === 'string') {
        if (!(key in out)) out[key] = value;
      } else if (key === 'bills' && value && value.size > 0) {
        files.push(value);
      }
    }
    return { data: out, files };
  } catch {
    return { data: null, files: [] };
  }
}

// Plain text: control characters removed (newlines kept), trimmed, capped.
function clean(value, max) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u0009\u000B\u000C\u000E-\u001F\u007F]/g, ' ').trim().slice(0, max);
}

// The page a visitor sees after sending a form without JavaScript. Nothing they typed is echoed.
function page(body, status) {
  const ok = Boolean(body && body.ok);
  const back = (body && Object.hasOwn(FORMS, body.form || '') && FORMS[body.form].back) || '/';
  const title = ok ? 'Thanks, we have your details' : 'Sorry, that did not send';
  const text = ok
    ? 'The team will be in touch within one business day.'
    : body && body.error === 'invalid'
      ? 'Some details were missing or not quite right. Please go back and check the form.'
      : body && body.error === 'too_large'
        ? 'That was too big to send. Please go back and attach smaller files, or email them to info@auraenergy.ie.'
        : 'Please try again in a few minutes, or email info@auraenergy.ie.';
  const html = `<!doctype html>
<html lang="en-IE">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${title} | Aura Energy</title>
<style>
body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px; box-sizing: border-box;
  background: #F7F5F0; color: #0E0E0F; font: 17px/1.6 system-ui, -apple-system, "Segoe UI", sans-serif; }
main { max-width: 460px; }
h1 { font-size: 1.6rem; line-height: 1.25; margin: 0 0 12px; }
a { color: #B83A0A; font-weight: 600; }
</style>
</head>
<body>
<main>
<h1>${title}</h1>
<p>${text}</p>
<p><a href="${back}">Back to Aura Energy</a></p>
</main>
</body>
</html>`;
  return new Response(html, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      // This page has its own styles and one link, nothing else: no scripts, frames or forms.
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
    },
  });
}
