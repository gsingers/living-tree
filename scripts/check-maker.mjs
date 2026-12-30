// Opens a built page in Chrome and makes trees with it, the way a family would: from a file, and from nothing. What it saves is opened again and read.
// It also looks at the opening, the journeys, and a page that stands on a website. Everyone in it is invented.
// Usage: node scripts/check-maker.mjs [page.html]   CHROME_PATH and SOFT as in check-page.mjs. PART=1/4 does a quarter of it, so the parts can run side by side.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import puppeteer from 'puppeteer-core';
import {myPart, watch} from './cover.mjs';
import {hash} from '../src/import/added.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), page = path.resolve(process.argv[2] || path.join(root, 'dist/living-tree.html'));
if (!fs.existsSync(page)) { console.error('There is no page at ' + page + '. Run "npm run build" first.'); process.exit(1); }
const soft = process.env.CI || process.env.SOFT, WIDE = {width: 1280, height: 800}, PHONE = {width: 390, height: 844, isMobile: true, hasTouch: true};
const FAMILY = path.join(root, 'test/fixtures/family-551.ged'), SECRET = /zebra|locker|1988|555.013|maren\.private|Quillon|000-12/i; // all of it about Maren, who may be living
const nap = ms => new Promise(r => setTimeout(r, ms)), wrong = [], dir = fs.mkdtempSync(path.join(os.tmpdir(), 'living-tree-maker-'));
const chrome = await puppeteer.launch({...(process.env.CHROME_PATH ? {executablePath: process.env.CHROME_PATH} : {channel: 'chrome'}), protocolTimeout: 300000, args: ['--mute-audio', ...(soft ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : [])]}).catch(e => { console.error('Chrome did not start: ' + e.message); process.exit(1); });

// Runs before the page: what would go to the downloads folder is kept here instead
function keepDownloads() {
  const blobs = new Map(), make = URL.createObjectURL, press = HTMLAnchorElement.prototype.click;
  window.__saved = [];
  URL.createObjectURL = b => { const u = make.call(URL, b); blobs.set(u, b); return u; };
  HTMLAnchorElement.prototype.click = function () { if (!this.download) return press.call(this); const name = this.download; blobs.get(this.href).text().then(text => window.__saved.push({name, text})); };
}

// Works on one tab the way a person does: by the words on the screen
function hands(tab, note) {
  const see = s => tab.waitForFunction(s => document.body.innerText.toLowerCase().includes(s.toLowerCase()), {timeout: soft ? 90000 : 20000, polling: 100}, s).catch(() => { throw new Error('never showed: ' + s); });
  // the last one that fits lies on top: a box over the page comes after it
  const find = async (label, inside, nth) => {
    const el = (await tab.evaluateHandle((s, inside, nth) => {
      const said = b => (b.getAttribute('aria-label') || b.innerText).replace(/\s+/g, ' ').trim(), room = [...document.querySelectorAll(inside)].at(-1);
      const all = [...room?.querySelectorAll('button,label,summary,[role=option],[role=button]') || []].filter(b => b.checkVisibility() && !b.disabled && !b.closest('[inert]')), same = all.filter(b => said(b) === s || b.innerText.trim() === s);
      return (same.length ? same : all.filter(b => said(b).startsWith(s) || b.innerText.trim().startsWith(s))).at(nth) || null;
    }, label, inside, nth)).asElement();
    return el;
  };
  const press = async (label, {inside = 'body', nth = 0} = {}) => {
    let el; for (let i = 0; i < (soft ? 300 : 50) && !(el = await find(label, inside, nth)); i++) await nap(100);
    if (!el) throw new Error('no button says: ' + label);
    await el.evaluate(b => { b.scrollIntoView({block: 'center', behavior: 'instant'}); b.click(); }); await nap(250);
  };
  const type = async (label, text, {nth = 0, inside = 'body'} = {}) => {
    const el = (await tab.evaluateHandle((s, inside, nth) => { const l = [...[...document.querySelectorAll(inside)].at(-1).querySelectorAll('label')].filter(l => l.checkVisibility() && l.innerText.trim().startsWith(s)).at(nth); return l && document.getElementById(l.htmlFor); }, label, inside, nth)).asElement();
    if (!el) throw new Error('no field is called: ' + label);
    await el.evaluate(e => { e.scrollIntoView({block: 'center'}); e.focus(); e.select(); }); await tab.keyboard.type(text); await nap(150); return el;
  };
  const bring = async (label, file, o) => { const [asked] = await Promise.all([tab.waitForFileChooser({timeout: 15000}), press(label, o)]); await asked.accept([file]); };
  const saved = async (ending, was = 0) => { await tab.waitForFunction((e, n) => __saved.filter(s => s.name.endsWith(e)).length > n, {timeout: soft ? 90000 : 20000}, ending, was); return tab.evaluate(e => __saved.filter(s => s.name.endsWith(e)).at(-1), ending); };
  return {tab, note, see, press, type, bring, saved, has: s => tab.evaluate(s => document.body.innerText.includes(s), s), is: (v, m) => { if (!v) note(m); }};
}

async function tryOut(name, size, work) {
  if (!myPart()) return;
  const note = m => wrong.push(name + ': ' + String(m).slice(0, 300)), own = await chrome.createBrowserContext(), tab = await own.newPage(), seen = await watch(tab);
  tab.on('pageerror', e => note(e.message)); tab.on('console', m => m.type() === 'error' && note(m.text())); tab.on('dialog', d => d.accept());
  const open = async (url, way = '') => { await tab.goto((/^http/.test(url) ? url : pathToFileURL(url).href) + (way && '#' + way), {timeout: 120000}); await tab.waitForFunction('window.__ready', {timeout: 120000}); await nap(600); };
  let clock; const late = new Promise((_, no) => { clock = setTimeout(() => no(new Error('it took too long')), soft ? 600000 : 100000); });
  try { await tab.setViewport(size); await tab.evaluateOnNewDocument(keepDownloads); await Promise.race([work({...hands(tab, note), open}), late]); }
  catch (e) { note(e.message); if (process.env.SHOTS) await tab.screenshot({path: path.join(process.env.SHOTS, name.replace(/\W+/g, '-') + '.png')}).catch(() => {}); }
  clearTimeout(clock); await seen(); await own.close(); console.log((wrong.some(w => w.startsWith(name + ':')) ? 'WRONG  ' : 'fine   ') + name);
}

async function picture() {
  const tab = await chrome.newPage(), file = path.join(dir, 'photo.jpg'); await tab.setViewport({width: 900, height: 700});
  await tab.setContent('<body style="margin:0;background:linear-gradient(120deg,#5b4630,#e8c48a)">'); await tab.screenshot({path: file, type: 'jpeg'}); await tab.close(); return file;
}

// From the family file to the last step
async function toTheEnd(t, file = FAMILY) {
  await t.open(page, 'make'); await t.bring('Choose the file', file); await t.see('Your family is here');
  await t.press('Next: the heart'); await t.see('Who is at the heart?'); await t.press('Next: the living'); await t.see('Look after the living'); await t.press('Next: make it yours'); await t.see('First words');
}

try {
  const PHOTO = await picture();
  for (const [look, size] of [['wide', WIDE], ['phone', PHONE]]) await tryOut('from a file to a tree, ' + look, size, async t => {
    await toTheEnd(t);
    await t.type('Title', 'The Thornquists'); await t.type('For', 'Nan'); await t.type('One line', 'With love'); await t.bring('Add their photo', PHOTO); await t.see('Put the face in the frame'); await t.press('Use this photo'); await nap(400);
    await t.press('Write the first page'); await nap(400); await t.type('Heading', 'The blue door'); await t.type('Words', 'It was never locked.'); await t.bring('Add a photo', PHOTO); await nap(800);
    await t.press('Add another page'); await nap(400); await t.press('Move up', {nth: -1}); await nap(300); await t.press('Take out page', {nth: 0}); await nap(300); await t.press('Undo'); await nap(300);
    await t.bring('Choose photos', PHOTO); await nap(1200); await t.type('What does it show?', 'The bakery');
    await t.press('Next: save it'); await t.see('It is ready.');
    await t.press('Download GEDCOM (.ged)'); const ged = (await t.saved('.ged')).text; t.is(ged.includes('1 NAME Maren'), 'Maren is not in the GEDCOM file'); t.is(!SECRET.test(ged), 'the GEDCOM file tells of somebody living: ' + SECRET.exec(ged));
    await t.press('Save my work'); const work = (await t.saved('tree.json')).text; t.is(!SECRET.test(work), 'tree.json tells of somebody living: ' + SECRET.exec(work));
    await t.press('Save my tree'); const html = (await t.saved('.html')).text; const data = html.slice(html.indexOf('id="tree-data"')); t.is(data.includes('The blue door'), 'the book is not in the saved tree');
    t.is(!SECRET.test(JSON.stringify(JSON.parse(data.slice(data.indexOf('>') + 1, data.indexOf('</script>'))))), 'the saved tree tells of somebody living');
    const again = path.join(dir, look + '.html'); fs.writeFileSync(again, html); await t.open(again, 'make'); await t.see('Change this tree'); await t.press('Change this tree', {inside: '.mk-page'}); await t.see('First words'); await t.press('Your family', {inside: '.mk-steps'}); await t.see('This tree is ready to change');
    await t.bring('Choose the file', FAMILY); await nap(1500); if (await t.has('Is this a newer file')) await t.press('Yes'); await t.see('newer file of the same family');
  });

  await tryOut('the living, and the heart', WIDE, async t => {
    await t.open(page, 'make'); await t.bring('Choose the file', path.join(root, 'test/fixtures/broken.ged')); await t.see('Your family is here'); await t.press('Next: the heart'); await t.see('Who is at the heart?');
    await t.tab.evaluate(() => { [...document.querySelectorAll('.mk-page input[type=radio]')].at(-1)?.click(); }); await nap(400);
    await t.type('Or choose someone else', 'a'); await t.tab.keyboard.press('ArrowDown'); await t.tab.keyboard.press('Enter'); await nap(500);
    await t.press('Next: the living'); await t.see('Look after the living'); for (const l of ['First names', 'No names']) if (await t.has(l)) await t.press(l, {inside: '.mk-page'}); await nap(300);
    if (await t.has('They have died')) await t.press('They have died', {inside: '.mk-page'}); await t.press('Back'); await t.see('Who is at the heart?'); await t.press('Close'); await nap(500);
  });

  await tryOut('what to read before the GEDCOM file is shared', WIDE, async t => {
    await t.open(page, 'make'); await t.bring('Choose the file', FAMILY); await t.see('Your family is here'); await t.press('Next: the heart'); await t.press('Next: the living'); await t.press('First names only', {inside: '.mk-page'});
    await t.press('Next: make it yours'); await t.press('Next: save it'); await t.see('It is ready.'); await t.press('Download GEDCOM (.ged)'); await t.saved('.ged'); await nap(6000); await t.see('Please read the file before you share it');
  });

  await tryOut('a family typed by hand', WIDE, async t => {
    const box = {inside: '.mk-box'}; await t.open(page, 'make'); await t.press('Start '); await t.see('Start with who you know');
    await t.press('Plant these people'); await t.see('Please type your own name first.'); await t.type('Full name', 'Wren Moss'); await t.type('Full name', 'Ada Moss', {nth: 3}); await t.press('Plant these people'); await t.see('You named a grandparent');
    await t.type('Full name', 'Nora Moss', {nth: 1}); await t.type('Full name', 'Bo Hill', {nth: 4}); for (const n of [2, 3]) await t.press('They have died', {nth: n}); await nap(200);
    await t.press('Married', {nth: 0}); await t.type('When did they marry', '1952'); await t.press('Plant these people'); await t.see('Who is at the heart?'); await t.press('Back'); await t.see('4 people');
    await t.press('Fix or add a person'); await t.type('Who would you like to change?', 'Nora', box); await t.tab.keyboard.press('Enter'); await nap(300);
    for (const [what, who] of [['Add a parent', ''], ['Add a partner', 'Per Lane'], ['Add a child', 'Una Moss'], ['Add a brother or sister', 'Ivo Moss']]) if (who) { await t.type(what, who, box); await t.tab.keyboard.press('ArrowUp'); await t.tab.keyboard.press('Enter'); await nap(400); }
    await t.see('Is Per Lane also a parent of'); await t.press('Yes', box); await nap(300); await t.press('Take out the link to Ivo Moss', box); await nap(300);
    await t.press('Someone else', box); await t.type('Who would you like to change?', 'Ada', box); await t.tab.keyboard.press('Enter'); await nap(300); await t.type('Born', '1930', box); await t.type('Where', 'Leeds', box); await t.type('A few words about them', 'She sang. Her granddaughter Wren Moss was born in 1990.', box); await t.see('These words will be left out');
    await t.press('Not married', box); await nap(200); await t.press('Married, then parted', box); await nap(200); await t.press('They have died', box); await t.see('Dates and places are only shown'); await t.press('They have died', box); await nap(200);
    await t.press('Someone else', box); await t.press('Add someone new', box); await t.type('Full name', 'Extra Person', box); await t.press('Take this person out', box); await t.see('was taken out'); await t.press('Done', box); await t.press('Undo'); await nap(300);
    await t.press('Next: the heart'); await t.see('This is you.'); await t.press('Next: the living'); await t.press('Next: make it yours'); await t.press('Next: save it'); await t.press('Download GEDCOM (.ged)');
    const ged = (await t.saved('.ged')).text; for (const n of ['Wren', 'Nora', 'Ada', 'Una', 'Per']) t.is(ged.includes('1 NAME ' + n), n + ' is not in the GEDCOM file'); t.is(!/granddaughter/.test(ged), 'the GEDCOM file tells of Wren');
  });

  for (const [look, size] of [['wide', WIDE], ['phone', PHONE]]) await tryOut('the opening, ' + look, size, async t => {
    await t.open(page); await t.press('For Nan'); await nap(2500); await t.press('Light the lantern'); await nap(look === 'wide' ? 27000 : 6000); if (await t.tab.evaluate(() => !!document.querySelector('.st-skip')?.checkVisibility())) await t.press('Skip');
    await t.see('Explore the tree'); await nap(700); await t.press(look === 'wide' ? 'Play the story' : 'Explore the tree'); await t.tab.waitForFunction(m => document.documentElement.dataset.mode === m, {timeout: soft ? 90000 : 20000}, look === 'wide' ? 'film' : 'explore').catch(() => t.note('the opening did not lead on')); await nap(1500);
    if (look === 'wide') { await nap(9000); await t.tab.keyboard.press('Escape'); await nap(1200); }
  });

  await tryOut('the tree under a hand', WIDE, async t => {
    await t.open(page, 'explore'); await nap(1500); const m = t.tab.mouse; await m.move(500, 400); await m.down(); await m.move(650, 420, {steps: 8}); await m.up(); await m.wheel({deltaY: -400}); await nap(500); await m.wheel({deltaY: 300});
    for (let x = 300; x < 1000; x += 50) { await m.move(x, 380); await nap(40); } await m.click(640, 400); await nap(900); await t.tab.focus('#stage canvas'); for (const k of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', '+', '-', 'Home', 'Escape']) { await t.tab.keyboard.press(k); await nap(150); }
    await t.tab.evaluate(() => __app.ui.openConnect()); await t.see('How are we related?'); await t.press('Surprise me'); await nap(2500); await t.tab.keyboard.press('Escape'); await nap(400);
    await t.tab.evaluate(() => __app.engine.setYear(1900)); await nap(800); await t.press('Watch us grow'); await nap(3000); const small = {width: 700, height: 500}; await t.tab.setViewport(small); await nap(800);
  });

  for (const [look, size] of [['wide', WIDE], ['phone', PHONE]]) await tryOut('the journeys under a hand, ' + look, size, async t => {
    await t.open(page, 'journeys'); await nap(2500); const {tab} = t, m = tab.mouse, x = size.width / 2; await m.move(x, 300); await m.down(); await m.move(x + 90, 330, {steps: 8}); await m.up(); await m.wheel({deltaY: -500}); await nap(600); await m.move(x + 20, 320, {steps: 4}); await m.click(x, 320); await nap(700);
    const id = await tab.evaluate(() => { const b = [...document.querySelectorAll('#journeys button')].filter(b => b.checkVisibility()); return b.map(b => b.innerText.trim()).filter(Boolean); }); t.is(id.length > 0, 'nothing can be chosen');
    await tab.evaluate(async () => { const j = JSON.parse(document.getElementById('tree-data').textContent).journeys?.journeys?.[0]; __app.journeys.play(j?.id); }); await nap(6000); await tab.evaluate(() => { __app.journeys.pause(); }); await nap(500); await tab.evaluate(() => { __app.journeys.resume(); }); await nap(5000);
    for (const k of ['ArrowRight', ' ', ' ', 'ArrowLeft', '+', '-', 'Escape', 'Escape']) { await tab.keyboard.press(k); await nap(700); }
  });

  // the same page, but it says no more than "Living" about the living
  const fewNames = () => fs.readFileSync(page, 'utf8').replace(/(<script[^>]*id="tree-data"[^>]*>)([\s\S]*?)(<\/script>)/, (_, a, t, b) => { const tree = JSON.parse(t); tree.config.shows = 'living'; return a + JSON.stringify(tree).replace(/</g, '\\u003c') + b; });
  const fromHelp = async t => { await t.tab.evaluate(() => { [...document.querySelectorAll('button')].filter(b => b.getAttribute('aria-label') === 'Help').find(b => b.checkVisibility()).click(); }); await t.see('How it works'); await t.press('Download GEDCOM'); return (await t.saved('.ged')).text; };

  await tryOut('on a website, after its drawer got a new name', WIDE, async t => {
    const site = http.createServer((q, r) => { r.setHeader('content-type', 'text/html; charset=utf-8'); r.end(q.url.startsWith('/tree/') ? fs.readFileSync(page) : q.url.startsWith('/few-names/') ? fewNames() : ''); }); await new Promise(r => site.listen(0, '127.0.0.1', r));
    try {
      const at = 'http://127.0.0.1:' + site.address().port, tree = JSON.parse(fs.readFileSync(path.join(root, 'sample/tree.json'), 'utf8')), beside = tree.config.heart[0], old = 'living-tree.added.v3.' + hash('id ' + tree.config.id);
      await t.tab.goto(at + '/'); await t.tab.evaluate((k, v) => localStorage.setItem(k, v), old, JSON.stringify({v: 1, people: [{id: 'added-kept0000000000', name: 'Pip Fernsby', sex: 'U', parents: [beside], spouses: []}], notes: [], gone: []}));
      await t.open(at + '/tree/', 'explore'); t.is(await t.tab.evaluate(() => __app.data.BY_ID.has('added-kept0000000000')), 'somebody who was added before is lost');
      await t.tab.evaluate(() => __app.ui.openAdd()); await t.tab.type('.ui-panel input', 'Wren Fernsby'); await t.press('She'); await t.press('Next'); await nap(500); await t.press('They are not here yet. Add them'); await nap(400); await t.press('Back').catch(() => {}); await nap(300);
      const ged = await fromHelp(t); t.is(ged.includes('1 NAME Pip'), 'somebody who was added is not in the GEDCOM file'); t.is(/^0 @N1@ NOTE/m.test(ged), 'the stories are not in the GEDCOM file');
      await t.open(at + '/few-names/', 'explore'); const few = await fromHelp(t); t.is(/^0 @N1@ NOTE/m.test(few), 'the stories are not in the GEDCOM file of a page that hides names'); await t.see('Please read the file before you share it');
    } finally { site.closeAllConnections(); site.close(); }
  });
} finally { await Promise.race([chrome.close(), nap(20000).then(() => chrome.process()?.kill('SIGKILL'))]).catch(() => {}); fs.rmSync(dir, {recursive: true, force: true}); }
if (wrong.length) { console.error('\n' + [...new Set(wrong)].join('\n')); process.exit(1); }
process.exit(0);
