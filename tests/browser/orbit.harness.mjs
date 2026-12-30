/*
 * Orbit in a real browser, against a stubbed world: every view, document read and model call the
 * page makes is answered here from fixtures shaped like the live responses (captured from a test
 * server replaying a fictional mailbox), so each feature is driven through its own controls and what
 * the user sees is asserted. Run against the app as a running appliance serves it (the runtime
 * scripts come from there); only the data calls are stubbed.
 *
 *   APP=http://127.0.0.1:8055/apps/email/orbit.html TOKEN=<bearer> node tests/browser/orbit.harness.mjs
 *
 * Needs Playwright (npm i -D playwright, or point PLAYWRIGHT at an install). Every name and address
 * below is invented.
 */
const { chromium } = await import(process.env.PLAYWRIGHT || 'playwright');

const APP = process.env.APP || 'http://127.0.0.1:8055/apps/email/orbit.html';
const DAY = 86400000;
const iso = (daysAgo) => new Date(Date.now() - daysAgo * DAY).toISOString();

const person = (id, name, org, o) => Object.assign({ id: 'person:' + id, name, email: id, org, sent: 1, received: 1, threads: 1,
  interactions: 2, reciprocity: 0.5, firstAt: iso(200), lastAt: iso(5), lastInboundAt: iso(6), lastOutboundAt: iso(5),
  replySeconds: 7200, awaitingYou: 0, awaitingThem: 0, keptThreads: 1 }, o);
const PEOPLE = [
  person('casey@acme.example', 'Casey Holt', 'Acme', { interactions: 14, sent: 6, received: 8, threads: 4, lastAt: iso(20), awaitingYou: 1 }),
  person('jordan@betalabs.example', 'Jordan Pike', 'Betalabs', { lastAt: iso(9), awaitingThem: 1 }),
  person('dana@larkspur.example', 'Dana Whitlock', 'Larkspur', { interactions: 6, lastAt: iso(13), awaitingYou: 1 }),
  person('priya@larkspur.example', 'Priya Nandakumar', 'Larkspur', { interactions: 3, lastAt: iso(12), awaitingYou: 1 }),
  person('tomas.varga@example.net', 'Tomas Varga', 'Example', { interactions: 2, lastAt: iso(31), awaitingThem: 1 }),
  person('lee@oldco.example', 'Lee Marsh', 'Oldco', { interactions: 22, sent: 10, received: 12, threads: 7, lastAt: iso(64) }),
];
const thread = (id, subject, daysAgo, people, o) => Object.assign({ threadId: id, subject, messages: 2, firstAt: iso(daysAgo + 1), lastAt: iso(daysAgo),
  awaitingYou: false, lastFromYou: false, automatedBy: 'none', attachments: false, url: 'https://mail.example/#' + id, lastFrom: null,
  participants: people.map((p) => p.name), people: people.map((p) => p.id), names: people.map((p) => p.name) }, o);
const P = Object.fromEntries(PEOPLE.map((p) => [p.name.split(' ')[0], p]));
const THREADS = [
  thread('t-acme-cap', 'Acme indemnity cap', 20, [P.Casey], { awaitingYou: true, messages: 3, attachments: true }),
  thread('t-board', 'Board meeting dates for Q1', 12, [P.Dana, P.Priya], { awaitingYou: true }),
  thread('t-beta', 'Beta Labs MSA renewal pricing', 9, [P.Jordan], { lastFromYou: true }),
  thread('t-tomas', 'Contractor agreement signed', 31, [P.Tomas], { lastFromYou: true }),
  /* Its address is no web page, so no link is drawn for it. */
  thread('t-lee', 'Catch up?', 64, [P.Lee], { url: 'mailapp:open/t-lee' }),
  /* The last message came in, but no one you correspond with is in it: not anyone's turn. */
  thread('t-receipt', 'Your November invoice', 5, [], { awaitingYou: true }),
  /* A machine's thread: left out of the sky and the lists. */
  thread('t-alert', 'Build failed on main', 1, [P.Jordan], { awaitingYou: true, automatedBy: 'ci' }),
];
const DOCS = THREADS.map((t) => ({ uri: 'email://gmail/morgan@larkspur.example/' + t.threadId, title: t.subject }));
const hit = (threadId, score, snippet) => ({ uri: 'email://gmail/morgan@larkspur.example/' + threadId, subject: THREADS.find((t) => t.threadId === threadId).subject, snippet, score, rank: 1 });

let empty = false, failPeople = false, slowTopics = false;
/* What the server answers about mailboxes, whether it knows of mail at all, and which searches it can run. */
const GOOGLE = { providerName: 'google-workspace', displayName: 'Google', configured: true, authorizeUrl: '/api/v1/auth/oauth2/authorize/google-workspace' };
const OUTLOOK = { providerName: 'microsoft-graph', displayName: 'Microsoft 365 Outlook', configured: true, authorizeUrl: '/api/v1/auth/oauth2/authorize/microsoft-graph' };
const CONNECTED = { providers: [GOOGLE, OUTLOOK], accounts: [{ provider: 'google-workspace', accountId: 'morgan@larkspur.example', displayName: 'Morgan' }] };
const NONE = { providers: [GOOGLE, OUTLOOK], accounts: [] };
let signIns = [{ name: 'google-workspace', status: 'ready' }];
let mailboxes = CONNECTED, noMail = false, searchDown = [], indexed = true;
const refuse = (code, message) => { throw Object.assign(new Error(message), { code }); };
const OPERATOR_TEXT = 'operator text no reader should meet';
const views = {
  InboxPeople: () => { if (noMail) refuse('VIEW_QUERY_INVALID', OPERATOR_TEXT); if (failPeople) throw new Error('the graph is unavailable'); return empty ? [] : PEOPLE; },
  InboxThreads: () => { if (noMail) refuse('VIEW_QUERY_INVALID', OPERATOR_TEXT); return empty ? [] : THREADS; },
  InboxSearch: ({ q }) => (/indemnity/.test(q) ? [hit('t-acme-cap', 1.0, '…Casey Holt <casey@acme.example> — 2026-11-14T10:00\nTo: morgan@larkspur.example  \n\nour counsel would like the indemnity capped at twice the annual fees'),
    hit('t-beta', 0.6, 'Ahead of the renewal: a flat annual fee')] : []),
  InboxSearchWords: ({ q }) => (/indemnity/.test(q) ? [hit('t-acme-cap', 1.0, 'the indemnity in clause 9.1 is limited to two times the fees')] : []),
};
const TOPICS = { topics: [
  { name: 'Acme contract', summary: 'The indemnity cap in the Acme master agreement.', threads: ['t-acme-cap'] },
  { name: 'Q1 board', summary: 'Dates and agenda for the Q1 board meetings.', threads: ['t-board'] },
  { name: 'Renewals', summary: 'Pricing and terms of contract renewals.', threads: ['t-beta', 't-tomas'] },
  { name: 'Not a thread', summary: 'A topic naming a thread that does not exist is dropped.', threads: ['t-nope'] },
] };

const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };

const browser = await chromium.launch();
async function openPage() {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, extraHTTPHeaders: process.env.TOKEN ? { Authorization: 'Bearer ' + process.env.TOKEN } : {} });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
  const calls = [];
  await page.addInitScript(() => { try { localStorage.clear(); } catch (_) { /* no storage */ } });
  await page.route(/\/api\/v1\/views\/([^/]+)\/invoke/, async (r) => {
    const name = decodeURIComponent(/\/views\/([^/]+)\/invoke/.exec(r.request().url())[1]);
    calls.push('view:' + name);
    const envelope = (extra) => ({ executionId: 'exec_stub', operationId: name, contractVersion: '1', outputType: 'rows', warnings: [], error: null,
      columnSources: {}, metrics: { durationMs: 1, externalCalls: 0, semanticCalls: 0, cacheHit: false }, ...extra });
    const body = JSON.parse(r.request().postData() || '{}');
    try {
      if (searchDown.includes(name)) refuse('INDEX_UNAVAILABLE', OPERATOR_TEXT);
      const data = views[name](body.args || {});
      return r.fulfill({ json: envelope({ status: 'SUCCEEDED', outcome: data.length ? 'OK' : 'EMPTY', data }) });
    } catch (e) {
      return r.fulfill({ json: envelope({ status: 'FAILED', outcome: 'FAILED', data: [], error: { code: e.code || 'STUB', message: e.message } }) });
    }
  });
  await page.route(/\/api\/v1\/tools\/ai_complete$/, async (r) => {
    calls.push('tool:ai_complete');
    if (slowTopics) await new Promise((res) => setTimeout(res, 1500));
    return r.fulfill({ json: { result: { text: JSON.stringify(TOPICS) } } });
  });
  await page.route('**/api/v1/documents?tag=email', (r) => r.fulfill({ json: { documents: indexed ? DOCS : [] } }));
  await page.route('**/api/v1/email/connections', (r) => (mailboxes ? r.fulfill({ json: mailboxes }) : r.fulfill({ status: 404, json: {} })));
  await page.route('**/api/v1/auth/oauth2/providers', (r) => r.fulfill({ json: signIns }));
  await page.route(/\/api\/v1\/documents\/outline/, (r) => r.fulfill({ json: { sections: [{ ordinal: 0, title: 'Casey Holt — 2026-11-14T10:00', hasText: true }, { ordinal: 1, title: 'Attachment: Acme MSA redline.pdf', hasText: true }] } }));
  await page.route(/\/api\/v1\/documents\/sections/, (r) => {
    const ordinal = new URL(r.request().url()).searchParams.get('ordinal');
    return r.fulfill({ json: { text: ordinal === '0' ? 'Can we cap the indemnity at twice the annual fees?' : '9.2 Limitation. Liability is limited to two times the fees.' } });
  });
  await page.goto(APP);
  return { page, errors, calls };
}
const listText = (page) => page.locator('#list').innerText();

/* ---------- the sky and the lists ---------- */
{
  const { page, errors } = await openPage();
  await page.waitForSelector('g.bubble', { timeout: 20000 });
  check('one bubble per correspondent', (await page.locator('g.bubble').count()) === PEOPLE.length, String(await page.locator('g.bubble').count()));
  const areaOf = async (name) => Number(await page.locator(`g.bubble[aria-label^="${name}"] circle.core`).getAttribute('r'));
  check('area follows messages exchanged (Lee 22 > Casey 14 > Jordan 2)', (await areaOf('Lee Marsh')) > (await areaOf('Casey Holt')) && (await areaOf('Casey Holt')) > (await areaOf('Jordan Pike')));
  const dist = async (name) => {
    const t = await page.locator(`g.bubble[aria-label^="${name}"]`).getAttribute('transform');
    const [x, y] = /translate\(([-\d.]+),([-\d.]+)\)/.exec(t).slice(1).map(Number);
    /* An SVGRect does not survive the trip out of the page; its numbers do. */
    const [w, h] = await page.locator('#sky svg').evaluate((s) => [s.viewBox.baseVal.width, s.viewBox.baseVal.height]);
    return Math.hypot(x - w / 2, y - h / 2);
  };
  const dJordan = await dist('Jordan Pike'), dLee = await dist('Lee Marsh');
  check('nearer the centre is more recent (Jordan 9 d nearer than Lee 64 d)', dJordan < dLee, `Jordan ${Math.round(dJordan)} px, Lee ${Math.round(dLee)} px`);
  check('a person waiting on you pulses, with the count', (await page.locator('g.bubble[aria-label^="Casey Holt"] .pulse').count()) === 1
    && /waiting on you/.test(await page.locator('g.bubble[aria-label^="Casey Holt"]').getAttribute('aria-label')));
  check('a long silence with someone you used to write to is grey', /url\(#g-quiet\)/.test(await page.locator('g.bubble[aria-label^="Lee Marsh"] circle.core').getAttribute('fill')));
  check('people at one organisation are labelled together', /Larkspur/.test(await page.locator('#sky svg').innerHTML()));
  check('rings say what distance means', /a week[\s\S]*a month[\s\S]*3 months/.test(await page.locator('#sky svg').textContent()));
  check('the legend explains colour, area and distance', /waiting on you[\s\S]*area = messages exchanged[\s\S]*nearer the centre = more recent/.test(await page.locator('#legend').innerText()));

  check('Your turn counts only threads with a person in them (not the receipt, not the machine)', (await page.locator('#nYours').innerText()) === '2', await page.locator('#nYours').innerText());
  const yours = await listText(page);
  check('Your turn lists the longest wait first', yours.indexOf('Acme indemnity cap') >= 0 && yours.indexOf('Acme indemnity cap') < yours.indexOf('Board meeting'), yours.slice(0, 160));
  check('machine mail is nowhere in the lists', !/Build failed/.test(yours) && !/Your November invoice/.test(yours));
  await page.click('#tabs [data-tab="theirs"]');
  check('Their turn lists the threads where you wrote last', /Beta Labs MSA/.test(await listText(page)) && /Contractor agreement/.test(await listText(page)) && (await page.locator('#nTheirs').innerText()) === '2');
  await page.click('#tabs [data-tab="quiet"]');
  check('Gone quiet lists Lee, silent 64 days after 22 messages', /Lee Marsh/.test(await listText(page)) && (await page.locator('#nQuiet').innerText()) === '1');

  /* A person: their numbers in plain words, and only their threads */
  await page.locator('g.bubble[aria-label^="Casey Holt"]').click({ force: true });
  const casey = await listText(page);
  check('a person opens with their numbers and threads', /Casey Holt/.test(casey) && /14\s*messages, 6 from you/.test(casey) && /Acme indemnity cap/.test(casey) && !/Board meeting/.test(casey), casey.slice(0, 200));
  check('the person is lit and the rest dimmed', (await page.locator('g.bubble.dim').count()) === PEOPLE.length - 1);

  /* A thread: its text from the index, and a link out */
  await page.locator('#list [data-thread="t-acme-cap"]').click();
  await page.waitForFunction(() => /Liability is limited/.test(document.getElementById('list').textContent), null, { timeout: 8000 }).catch(() => {});
  const reader = await listText(page);
  check('a thread opens with its messages and attachment text from the index', /cap the indemnity/.test(reader) && /Liability is limited to two times/.test(reader), reader.slice(0, 200));
  check('a thread links out to the mail', (await page.locator('#list a.chip').getAttribute('href')) === 'https://mail.example/#t-acme-cap');
  await page.click('#list [data-back]');
  check('closing a thread returns to the list and clears the highlight', (await page.locator('g.bubble.dim').count()) === 0);
  await page.locator('g.bubble[aria-label^="Lee Marsh"]').click({ force: true });
  await page.locator('#list [data-thread="t-lee"]').click();
  check('a thread whose address is no web page opens with no link', /Catch up\?/.test(await listText(page)) && (await page.locator('#list a.chip').count()) === 0);
  await page.click('#list [data-back]');

  /* Search: both lanes merged, the passage cleaned, people lit, weak hits apart */
  await page.fill('#q', 'indemnity cap');
  await page.press('#q', 'Enter');
  await page.waitForFunction(() => /1 thread/.test(document.getElementById('list').textContent), null, { timeout: 8000 }).catch(() => {});
  const found = await listText(page);
  check('search shows the strong hit with its score', /Acme indemnity cap/.test(found) && /1\.00/.test(found), found.slice(0, 220));
  check('the passage leaves out the header lines', !/casey@acme\.example> —/.test(found) && !/To: morgan/.test(found));
  check('the words are marked in the passage', (await page.locator('#list mark').count()) > 0);
  check('a meaning-only hit under the threshold is listed apart', /Less related, by meaning only/.test(found) && found.indexOf('Less related') < found.indexOf('Beta Labs'));
  check('the people in the strong hits light up, the rest dim', (await page.locator('g.bubble.lit').count()) === 1 && (await page.locator('g.bubble[aria-label^="Casey Holt"].lit').count()) === 1);
  await page.fill('#q', 'tomatoes');
  await page.press('#q', 'Enter');
  await page.waitForFunction(() => /0 threads/.test(document.getElementById('list').textContent), null, { timeout: 8000 }).catch(() => {});
  check('a search with no match says so', /Nothing in your indexed mail closely matches/.test(await listText(page)));

  /* Topics: the model's grouping, drawn; a topic naming an unknown thread dropped. Switched away
     and back while the slow call is still out, the page neither breaks nor asks twice. */
  slowTopics = true;
  await page.click('#modeTopics');
  await page.waitForTimeout(300);
  await page.click('#modePeople');
  await page.click('#modeTopics');
  await page.waitForFunction(() => document.querySelectorAll('g.bubble').length === 3, null, { timeout: 8000 }).catch(() => {});
  slowTopics = false;
  check('topics are drawn, one bubble each, the empty one dropped', (await page.locator('g.bubble').count()) === 3, String(await page.locator('g.bubble').count()));
  check('a topic with a thread waiting on you is amber', /url\(#g-yours\)/.test(await page.locator('g.bubble[aria-label^="Acme contract"] circle.core').getAttribute('fill')));
  await page.locator('g.bubble[aria-label^="Renewals"]').click({ force: true });
  const renewals = await listText(page);
  check('a topic opens with its threads', /Renewals/.test(renewals) && /Beta Labs MSA/.test(renewals) && /Contractor agreement/.test(renewals));
  check('the legend says what a topic bubble is', /area = threads/.test(await page.locator('#legend').innerText()));

  const badge = await page.locator('#embabel-badge').boundingBox();
  check('the Embabel badge is visible', !!badge && badge.y < 900 && (await page.locator('#embabel-badge a').getAttribute('href')) === 'https://worlds.embabel.com');
  await page.click('#howLink');
  check('How it works opens', await page.locator('#how').isVisible());
  check('no console errors', errors.length === 0, errors.join(' | '));
  await page.close();
}

/* ---------- the topic grouping asked for once, then kept ---------- */
{
  const { page, calls } = await openPage();
  await page.waitForSelector('g.bubble', { timeout: 20000 });
  await page.click('#modeTopics');
  await page.waitForFunction(() => document.querySelectorAll('g.bubble').length === 3, null, { timeout: 8000 }).catch(() => {});
  await page.click('#modePeople'); await page.click('#modeTopics');
  await page.waitForTimeout(300);
  check('topics are grouped by one model call, not one per visit', calls.filter((c) => c === 'tool:ai_complete').length === 1, calls.filter((c) => c === 'tool:ai_complete').length + ' calls');
  await page.close();
}

/* ---------- empty and failed ---------- */
{
  empty = true;
  const { page, errors } = await openPage();
  await page.waitForFunction(() => /No mail has been read/.test(document.getElementById('sky').textContent), null, { timeout: 15000 }).catch(() => {});
  check('an empty world says no mail has been read yet', /No mail has been read into this world yet/.test(await page.locator('#sky').innerText()));
  check('the empty lists say nothing is waiting', /Nothing is waiting on you/.test(await listText(page)));
  check('no console errors when empty', errors.length === 0, errors.join(' | '));
  empty = false;
  await page.close();
}
{
  failPeople = true;
  const { page } = await openPage();
  await page.waitForFunction(() => /could not be read/.test(document.getElementById('sky').textContent), null, { timeout: 15000 }).catch(() => {});
  check('a failed view says the mail could not be read, and why', /could not be read: the graph is unavailable/.test(await page.locator('#sky').innerText()));
  failPeople = false;
  await page.close();
}

/* ---------- no mailbox: said plainly, and only when the server says so ---------- */
const skyText = (page) => page.locator('#sky').innerText();
const skySays = (page, text) => page.waitForFunction((t) => document.getElementById('sky').textContent.includes(t), text, { timeout: 15000 }).catch(() => {});
{
  noMail = true; mailboxes = NONE;
  const { page, errors } = await openPage();
  await skySays(page, 'No mailbox is connected');
  const sky = await skyText(page);
  check('with no mailbox the sky says so, not the engine\'s refusal', /No mailbox is connected to this world/.test(sky) && !sky.includes(OPERATOR_TEXT), sky.slice(0, 200));
  check('it offers the provider this world can sign in to, and only that one, and comes back here', (await page.locator('#skyStatus a').count()) === 1
    && (await page.locator('#skyStatus a').getAttribute('href')) === GOOGLE.authorizeUrl + '?returnTo=%2Fapps%2Femail%2Forbit.html' && /Connect Google/.test(sky));
  check('with no bubbles there is no legend', !(await page.locator('#legend').isVisible()));
  check('with no mailbox the lists claim nothing', (await listText(page)).trim() === '', await listText(page));
  await page.fill('#q', 'indemnity');
  await page.press('#q', 'Enter');
  await page.waitForTimeout(300);
  check('with no mailbox a search says there is no mail to search', /no mail to search/.test(await listText(page)) && !/Try other words/.test(await listText(page)));
  check('no console errors without a mailbox', errors.length === 0, errors.join(' | '));
  await page.close();
}
{
  signIns = [];
  const { page } = await openPage();
  await skySays(page, 'No mailbox is connected');
  check('with no provider in the world, it says how to get one', /Install a realm that brings a mail provider/.test(await skyText(page)) && (await page.locator('#skyStatus a').count()) === 0);
  signIns = [{ name: 'google-workspace', status: 'ready' }];
  await page.close();
}
{
  noMail = false; empty = true; mailboxes = NONE;
  const { page } = await openPage();
  await skySays(page, 'No mailbox is connected');
  check('email on, nothing read and no mailbox: it says to connect one', /No mailbox is connected to this world/.test(await skyText(page)));
  empty = false;
  await page.close();
}
for (const [why, answer] of [['a mailbox is connected', CONNECTED], ['the server does not say', null]]) {
  noMail = true; mailboxes = answer;
  const { page } = await openPage();
  await skySays(page, 'could not be read');
  check(`a refused view when ${why} is still an error, with its reason`, new RegExp('could not be read: ' + OPERATOR_TEXT).test(await skyText(page)));
  noMail = false; mailboxes = CONNECTED;
  await page.close();
}
{
  failPeople = true; mailboxes = NONE;
  const { page } = await openPage();
  await skySays(page, 'could not be read');
  check('another fault is not blamed on a missing mailbox', /could not be read: the graph is unavailable/.test(await skyText(page)));
  failPeople = false; mailboxes = CONNECTED;
  await page.close();
}

/* ---------- search that is not available ---------- */
async function searched(q) {
  const { page } = await openPage();
  await page.waitForSelector('g.bubble', { timeout: 20000 });
  await page.fill('#q', q);
  await page.press('#q', 'Enter');
  await page.waitForFunction(() => !/Searching your mail/.test(document.getElementById('list').textContent) && document.querySelector('#list .sub'), null, { timeout: 8000 }).catch(() => {});
  const text = await listText(page);
  await page.close();
  return text;
}
{
  searchDown = ['InboxSearch'];
  const found = await searched('indemnity');
  check('without search by meaning the words still find the thread, and the line says why', /1 thread/.test(found) && /Acme indemnity cap/.test(found)
    && /search by meaning is not available on this server/.test(found) && !found.includes(OPERATOR_TEXT), found.slice(0, 200));
  const none = await searched('tomatoes');
  check('with no match and one search missing, no advice to try other words', /0 threads/.test(none) && /not available on this server/.test(none) && !/Try other words/.test(none), none.slice(0, 200));
  searchDown = ['InboxSearch', 'InboxSearchWords'];
  const down = await searched('indemnity');
  check('with neither search, one line says search is not available', /Search is not available on this server/.test(down) && !down.includes(OPERATOR_TEXT) && !/Try other words|threads/.test(down), down.slice(0, 200));
  searchDown = []; indexed = false;
  const unindexed = await searched('tomatoes');
  check('with no mail indexed, one line says so', /none of your mail is indexed on this server/.test(unindexed) && !/Try other words/.test(unindexed), unindexed.slice(0, 200));
  indexed = true;
}
{
  const { page } = await openPage();
  await page.waitForSelector('g.bubble', { timeout: 20000 });
  check('the help names no server setting', !/assistant\.email/.test(await page.locator('#how').textContent()));
  await page.close();
}

await browser.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed} of ${results.length} passed`);
process.exit(failed ? 1 : 0);
