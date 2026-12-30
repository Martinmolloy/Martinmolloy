# Deploying the Aura Energy site

The site is plain HTML in `public/`. Two Cloudflare Pages Functions run alongside it: the
Aura AI chat (`functions/api/chat.js`, which calls the Claude API) and the enquiry forms
(`functions/api/enquiry.js`, which emails each enquiry to the team). Everything deploys
together as one Cloudflare Pages project.

## Before launch: uploading the files directly

Until the Git setup below is done (planned for launch in January), the site can be published
by uploading the contents of `public/` in the Cloudflare dashboard (Workers & Pages, Create,
Pages, Upload assets). In that mode:

- Every page works. The Aura AI chat box on the main page stays hidden, because the chat function
  isn't uploaded: the page asks `/api/chat` whether the chat is on, and the small stand-in file
  `public/api/chat` answers no. Once the Pages setup below is done and the API key is set, the
  function answers yes and the box appears by itself.
- The forms still email martin@swarmsolar.co.uk: with no `/api/enquiry` behind them, they send
  straight to FormSubmit from the browser (`ENQUIRY_DIRECT` in `public/index.html`,
  `public/investors.html`, `public/book-a-visit.html` and `public/contact.html`; `QUIZ_DIRECT` in
  `public/quiz.html`). This means the address is visible in the page source until launch.
- The first enquiry triggers FormSubmit's one-time "Activate Form" email; click it, and every
  enquiry after that arrives.

At launch, after the Git setup below: delete the `ENQUIRY_DIRECT` line in all four files (and
`HOME_DIRECT` in `public/residential.html` and `QUIZ_DIRECT` in `public/quiz.html`, which send the home
estimate and the ad quiz the same way), so the
address leaves the page source and enquiries go through the private function only.

## 1. Get a Claude API key

1. Sign in at https://console.anthropic.com and add billing.
2. Create an API key (Settings, API keys). Name it something like `aura-website`.
3. Set a monthly spend limit (Settings, Limits) so a busy month can't surprise you.

## 2. Create the Cloudflare Pages project

Pick one:

- **From GitHub (recommended, deploys on every push):** Cloudflare dashboard, Workers & Pages,
  Create, Pages, Connect to Git, choose this repository and branch. Framework preset: None.
  Build command: leave empty. Build output directory: `public`. Cloudflare installs the
  dependencies from `package-lock.json` and builds the function automatically.
- **From your computer:** install Node.js 20 or later, then in this folder run
  `npm install` and `npx wrangler pages deploy public --project-name aura-energy`.

Drag-and-drop uploads in the dashboard publish the website but not the functions (the chat
and the forms), so use one of the two options above.

## 3. Add the API key and the enquiry address

In the Pages project: Settings, Variables and Secrets, add two **Secrets**, for Production
(and Preview if you want the chat and forms on preview links), then redeploy:

| Name | Value |
|---|---|
| `ANTHROPIC_API_KEY` | the key from step 1 |
| `ENQUIRY_TO` | the inbox that receives quote, estimate and investor enquiries. For now that is Martin's own address; at launch, change it to the shared inbox. |

The enquiry address is deliberately not in the code: this repository is public, and the
website never shows it. Visitors only ever see info@auraenergy.ie.

Optional variables:

| Name | What it does |
|---|---|
| `AURA_AI_MODEL` | Model for the chat. Default `claude-opus-5-5`. `claude-haiku-5-5` is far cheaper per message (roughly a fortieth of the price) and fine for short FAQ answers. |
| `ALLOWED_ORIGINS` | Domains allowed to use the chat and forms, comma-separated. Default `https://auraenergy.ie,https://www.auraenergy.ie`. The project's own `*.pages.dev` address always works. |
| `SITE_URL` | The live address FormSubmit shows as the form's page. Default `https://auraenergy.ie/`. |

## 4. Connect the domain

Pages project, Custom domains, add `auraenergy.ie` and `www.auraenergy.ie`.

## 5. Limit abuse of the chat and the forms

The functions already cap message length and history, refuse a request that is too big before
reading it (128 KB for the chat, about 10.5 MB for a form with bills attached), and count
requests per visitor. For a hard limit, add a rate limiting rule: your domain in Cloudflare,
Security, WAF, Rate limiting rules, match URI paths starting with `/api/`, 20 requests per
minute per IP, action Block. Also set a monthly spend limit on the Claude API key (section 1),
so a burst of chat traffic can never cost more than you chose.

## 6. Activate the forms (one time)

The quote, estimate and investor forms post to `/api/enquiry`, which passes each enquiry to
FormSubmit (formsubmit.co) to email it to `ENQUIRY_TO`, with the visitor's address as the
reply-to. FormSubmit needs a one-time activation for each address:

1. After deploying, send a test enquiry through the quote form yourself. The form shows an
   error this first time; that is expected.
2. FormSubmit emails an "Activate Form" link to the `ENQUIRY_TO` inbox (check spam). Click it.
3. Send the test again. It should arrive within a minute, and every enquiry after it will too.

Do this again whenever `ENQUIRY_TO` changes. If FormSubmit ever refuses an enquiry, the
visitor sees a message asking them to email info@auraenergy.ie instead, and the reason is in
the function's logs (Pages project, Functions, Real-time logs).

The investor form lives on its own page, `public/investors.html` (`/investors`), linked only
from the footer and kept out of search results and the sitemap.

## 7. Leadfeeder (company-level visitor identification)

Every page carries a cookie banner. Leadfeeder's tracker (account id in the
snippet near the end of each HTML file) loads only after a visitor clicks
Accept, and the "Cookie settings" footer link lets them change their mind;
withdrawing deletes Leadfeeder's cookies. The privacy policy's "Cookies and
tracking" section describes this. If the Leadfeeder account changes, replace
the id in all seven HTML files; if Leadfeeder is dropped, remove the block
before `</body>` in each file and restore the old "no cookies" wording in
privacy.html.

## Launch checklist

Before pointing auraenergy.ie at the site:

1. Done: the company particulars are on every page's footer and in the privacy and terms
   pages: Aura Energy Limited, registered in Ireland, company number 832793, registered
   office 136 Capel Street, Dublin, Ireland. Irish company law requires the name, legal form,
   place of registration, number and registered office on the website. If any of them change,
   search the site for "Company number" and update every page.
2. Delete the `noindex` robots line near the top of the four legal pages (each has a TODO
   comment marking it) so they can be indexed.
3. Set the `ENQUIRY_TO` secret, then activate FormSubmit (section 6).
4. Have a solicitor review `public/investors.html` before it goes live. It is visible from the
   UK, where a page inviting investment can be a regulated financial promotion.
5. Check the LinkedIn and X links in the footer land on the right profiles
   (linkedin.com/company/aurenergy and x.com/auraenergyie).
6. The site says Aura's partner installers are SEAI registered ("SEAI Registered Partner
   Installers" in the hero, trust bar, footers and About page). Check each partner is on
   SEAI's registered list for the scheme and keep the evidence. It does not say Aura itself
   is a registered installer; only say that once it is.
7. A trademark search for "Aura Energy" is sensible before spending more on the brand; Aura
   Power, an established solar developer, is active in Ireland and the UK.

## Security: what is in place, and what to do on Cloudflare

Checked on 28 December 2026 (code, forms, headers and the live Cloudflare settings).

In the site files:

- `public/_headers` sends the security headers with every page: no content-type guessing, no
  framing by other sites, forms may only post to this site, no plug-in content, no `<base>` tricks.
  `tests/headers.test.mjs` keeps the pages and those rules in step.
- The form and chat functions check where a request comes from, limit requests per visitor, keep
  only the fields each form is allowed to send, and refuse oversized posts before reading them.
- There are no keys or passwords in the repository or its history. The API key and the enquiry
  address live only in the Cloudflare project's settings.

On Cloudflare, already right: HTTPS is forced, old TLS versions are off, HSTS is on, DNSSEC is
active, and email has SPF, DKIM and DMARC.

To do on Cloudflare (none of it is done by uploading files):

1. `www.auraenergy.ie` has no DNS record, so that address does not open. Add it when connecting
   the domain (section 4) and let it redirect to `auraenergy.ie`.
2. Old copies of the site are still public: the `workers.dev` addresses of the live site's Worker
   and of the old test Worker, and three old Pages projects (`auraenergy`, `auraenergy1`,
   `auraenergy123`). After launch, switch the `workers.dev` addresses off and delete the old
   projects, so nobody lands on an out-of-date copy with the old phone number.
3. Turn on two-step login for the Cloudflare account (My Profile, Authentication). The account
   controls the website, the domain and the email records.
4. Security, Bots: "Manage robots.txt" is on and tells AI training crawlers to stay away. That is a
   choice, not a fault. To be read by as many AI tools as possible, switch it off and the site's own
   `robots.txt` (which allows everyone) applies.
5. The rate limiting rule in section 5, once the functions are live.

Still open, your call: the repository is public, and its history still holds the personal mobile
number that the pages used before the business line. Making the repository private hides it, but
the quiz subdomain reads its files from the public repository, so that would need changing first.

## The adverts' landing page (quiz)

`public/quiz.html` is the page home solar adverts (Facebook, Instagram) send people to: no site
menu, a short tap-through quiz, an instant estimate, and the lead emailed on as the "quiz" form.
It is kept out of search results on purpose.

- **Address, today.** `https://quiz.auraenergy.ie/` is live now, served by its own small Worker,
  `aura-quiz` (source: `workers/quiz-subdomain/worker.js`). It takes `quiz.html` and the few files
  it needs from this public repository at one pinned commit (the Worker's `REV` setting) and keeps
  a copy in the `aura-quiz-files` KV namespace. **To publish a newer quiz page there, redeploy the
  Worker with `REV` set to the new commit.** Uploading a zip does not change the subdomain.
  Changing only the `REV` setting is enough (the code stays as it is). A temporary every-minute
  schedule makes the Worker copy the files in ahead of visitors and write `status/<REV>` to KV;
  take the schedule off again once that note is there.
  Leads go straight to FormSubmit from the browser, as on the uploaded site.
- **Address, after the move to Pages.** Once the whole site is a Pages project (below), remove
  the `aura-quiz` Worker's custom domain and add `quiz.auraenergy.ie` to the Pages project's Custom
  domains instead. `functions/_middleware.js` then shows the quiz page at that subdomain's front
  door, `public/_routes.json` keeps that function off every other address, and leads go through
  the private `/api/enquiry`. The page also answers at `https://auraenergy.ie/quiz`.
- **Links for adverts.** Add to the address:
  `?product=solar` or `?product=solar-battery` sets the heading and skips that question;
  `&county=Dublin` shows "Now serving County Dublin" (only a real county name is ever shown);
  and the usual `utm_source`, `utm_medium`, `utm_campaign`, `utm_content` and `utm_id` are emailed
  on with the lead as "Advert". An Activ8-style link (`ps_product=Solar+%26+Battery`, a campaign
  named "We're in County Dublin") works as it is.
- **Meta Pixel.** Off until an ID is set: paste the Pixel ID into `META_PIXEL_ID` near the top of
  the script in `public/quiz.html`. It loads only after the visitor accepts cookies, sends
  PageView, ViewContent when the quiz is started and Lead when a request is sent. When you
  switch it on, add the Meta Pixel to "Cookies and tracking" in `public/privacy.html`.
- **Numbers.** The estimate uses the same model as `public/residential.html`; change both together.
- **Phone and WhatsApp** are the business line, 085 244 5933 (`tel:+353852445933` and
  `wa.me/353852445933`). The live page at quiz.auraenergy.ie has them too: on 27 December 2026 its
  Worker's `REV` was moved to commit `04ae88f`, and the eleven files it serves were checked in KV
  against the files here, byte for byte.

## A front page for business and home (draft)

`public/welcome.html` is one front page for homes and businesses, laid out the way the large
installers lay theirs out (the model was PV Generation's home page; the design, words and
figures are Aura's own). In order:

1. **First screen.** The headline on a photo, the Google stars and three numbers on the left; a
   savings calculator card on the right. The card has two tabs, "My home" and "My business",
   and the photo and the three numbers change with the tab.
2. A dark strip: 100% Irish owned, SEAI registered partner installers, Tier 1 equipment, free quote.
3. Three cards: home solar, business solar, farm solar.
4. Why go solar (four reasons beside a photo).
5. Your path to solar (the four steps), then the grants for homes, businesses and farms.
6. The Google reviews, an About block with the four rules, seven common questions (also in the
   page as FAQ structured data) and one "get a free quote" band.

**The calculator.** It gives a rough yearly saving from a few answers, then a short contact
step, and sends the request to the team as the "contact" form (so it arrives like a contact page
enquiry, marked "Came from: Front page calculator", with the answers and the guide figures in
the message). It has no sums of its own to keep up to date by hand, but its assumptions are
copies of the ones in the estimators:

- Home: the Homes page estimator's model (`MODEL` in `public/residential.html`), with the roof
  taken as "direction not known, some shade", the same as the adverts' quiz page.
- Business: the roof estimator on the business page (`public/index.html`): flat roof, 32c day
  rate, 16c PPA rate, and the sector's own share of power used on site.

**If a rate, a grant or an assumption changes in either estimator, change it in the calculator
too** (search `public/welcome.html` for `the savings calculator in the hero`). The check that
compares all three in a browser is the scratch script `hp/check.mjs`.

Every figure and answer on it is taken from the business page, the Homes page or the farm page,
so **when a grant figure or an answer changes there, change it here too** (search
`public/welcome.html` for the old figure).

- **Not the front page yet.** `public/index.html` is still the business page and still what
  `auraenergy.ie/` shows. `welcome.html` is not linked from anywhere, is `noindex` and is not in
  the sitemap. It can be seen at `auraenergy.ie/welcome` once uploaded.
- **Making it the front page** means: the business page moves to its own address (for example
  `/business`), `welcome.html` becomes `index.html`, and every "Business" link, the header
  switch, the sitemap, the page titles for search and the assistant's briefing change with it.
  Do it in one go, and take the `noindex` off.
- **Google reviews.** The page says "5-star reviews on Google" and links to Aura's Google
  profile (`https://maps.app.goo.gl/bnjG6ArLfeoctdyo6`, the same link reviews.auraenergy.ie
  uses). It shows no score, no count and no quotes; add those only from the real profile.
- **Phone** is the business line, 085 244 5933, like the rest of the site (search for `tel:`).

## WhatsApp on the Homes page

`public/residential.html` has a "get a quote on WhatsApp" link in the hero, a WhatsApp card under
the estimate, a link in the FAQ intro and a round button on phones. All four use the same
`wa.me/353852445933` link, the business line (085 244 5933), which needs WhatsApp Business
set up on that number to work. The QR code in the WhatsApp card has the number built in: it is an
inline SVG that opens `https://wa.me/353852445933`, so **if the number ever changes, remake the
QR as well as the links** (any QR generator, error level M, pasted in as the path). The contact
page and the quiz use the same number. The privacy notice has a WhatsApp section.

## Working on it

- `npm test` runs the tests for both functions (no API key needed, nothing is charged or
  emailed).
- `npm run dev` serves the site and the functions locally (put `ANTHROPIC_API_KEY=...` and
  `ENQUIRY_TO=...` in a `.dev.vars` file, which git ignores).
- `npm run build:art` regenerates the building illustrations in `public/assets/sectors/`
  from `tools/sector-art/build.py`.
- Aura AI's knowledge lives in `lib/aura-knowledge.js`. When prices, grants or the process
  change on the site, update it in the same change.
