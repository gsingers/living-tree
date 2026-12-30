// What a person types in the maker is never lost, cut or left out without a word. Everyone here is invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {exportGedcom} from '../src/export/gedcom.js';
import {parseGedcom} from '../src/import/gedcom.js';
import {readTree} from '../src/import/open.js';
import {createWork, splitPages, leftOut, PAGE} from '../src/maker/work.js';

const P = (id, name, o = {}) => ({id, name, sex: 'U', birth: '', birthPlace: '', death: '', deathPlace: '', burial: '', parents: [], spouses: [], bio: '', confidence: 'high', sources: [], conflicts: [], x: {}, ...o}), typed = (...people) => ({kind: 'typed', people, first: people[0].id, title: '', families: 0, problems: [], config: {}});
const make = (base, set) => { const w = createWork(); w.begin(base); if (set) w.set(set, 'x'); return w; }, form = (...names) => ({planted: false, d: Object.fromEntries(['you', 'a', 'b'].map((k, i) => [k, {sex: null, name: names[i]}]))}), read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const ged = async (...rows) => ({kind: 'gedcom', ...await parseGedcom('0 HEAD\n1 GEDC\n2 VERS 5.5.1\n' + rows.map((r, i) => '0 @I' + i + '@ INDI\n1 NAME ' + r).join('\n') + '\n0 TRLR\n')});

test('names typed in the first form are kept until they are in a saved tree', () => {
  const w = createWork(), live = typed(P('new-1', 'June Moss', {living: true})); assert.equal(w.unsaved, false); w.form = form(' ', ''); assert.equal(w.unsaved, false); w.form = form('June Moss', 'Henry Moss'); assert.ok(w.typing && w.unsaved && !w.dirty);
  w.form.planted = true; w.begin(live); assert.equal(w.typing, false); w.undo(); assert.equal(w.s.people.length, 0); assert.ok(w.typing); assert.equal(w.form.d.a.name, 'Henry Moss'); // one Undo gives the form back
  w.begin(live); w.saved(); assert.equal(w.form, null); assert.equal(w.unsaved, false);
  w.form = form('Ada Fenn'); w.saved(); assert.ok(w.unsaved); // names for another tree, not planted yet, are not in the one that was saved
  w.begin({...live, kind: 'tree'}); assert.equal(w.form, null); assert.match(read('src/maker.js'), /if \(!work\.unsaved\) return leave/);
});
test('a long letter is kept whole, and spread over pages without losing a word', () => {
  const s = 'Dear Rose, the river froze and Mr. Fenn walked over it. ', flat = t => t.replace(/\s+/g, ' ').trim(), letter = (s.repeat(9).trim() + '\n\n').repeat(9), pages = splitPages(letter); assert.ok(pages.length > 1); assert.equal(flat(pages.join(' ')), flat(letter)); for (const p of pages) { assert.ok(p.length <= PAGE); assert.match(p, /it\.$/); }
  for (const t of [s.repeat(100), '川が凍った。'.repeat(600), 'a'.repeat(4000), '🌳'.repeat(2001), 'word '.repeat(900)]) { const parts = splitPages(t); assert.equal(parts.join('').replace(/\s/g, ''), t.replace(/\s/g, '')); for (const p of parts) assert.ok(p.length <= PAGE && p.length && p.isWellFormed()); } assert.deepEqual(splitPages('short'), ['short']);
  const w = make(typed(P('new-1', 'June Moss', {living: true})), {book: [{key: 'k', title: 'A letter', text: letter, photo: 'x', source: 'From the tin box'}, {key: 'z', kind: 'end', title: 'End'}]}); w.spread('k'); const b = w.s.book; assert.equal(b.length, pages.length + 1); assert.equal(b[0].title, 'A letter'); assert.equal(b[0].source, undefined); assert.equal(b.at(-2).source, 'From the tin box'); assert.equal(b.at(-1).kind, 'end'); w.undo(); assert.equal(w.s.book[0].text, letter);
  assert.equal(w.compose().raw.book[0].text.trim(), letter.trim()); // it is saved whole, spread or not
});
test('the words that will be left out of a story can be shown', () => {
  const bio = 'He showed Orla how to mend nets. He whistled all day. He built a red boat.', bram = o => [P('new-1', 'Orla Vell', {sex: 'F', living: true, parents: ['new-2']}), P('new-2', 'Bram Vell', {bio, x: {dead: true}, ...o})], w = make(typed(...bram())); assert.deepEqual(w.compose().words, ['new-2']); assert.equal(w.lost('new-2').typed.length, 3);
  const he = make(typed(...bram({sex: 'M'}))); assert.deepEqual(he.lost('new-2').typed, ['He showed Orla how to mend nets.']); assert.equal(he.compose().raw.people[1].bio, 'He whistled all day. He built a red boat.'); assert.deepEqual(he.lost('new-1'), {typed: [], note: []});
  const n = make({...typed(...bram({bio: '', x: {dead: true, note: bio}}))}); assert.deepEqual(n.lost('new-2').note, []); n.set({notes: true}, 'x'); assert.equal(n.lost('new-2').note.length, 3); assert.equal(n.lost('new-2').typed.length, 0);
  assert.deepEqual(leftOut('Ann sang. Bo ran. Ann sang.', 'Ann sang. Bo ran.'), ['Ann sang.']); assert.equal(leftOut('One.\n\nTwo.', 'One.\n\nTwo.').length, 0);
});
test('a living person can be named in a photo, and then the photo stays out until the family says yes', () => {
  const src = 'data:image/png;base64,AAAA', w = make(typed(P('new-1', 'Orla Vell', {living: true, parents: ['new-2']}), P('new-2', 'Bram Vell', {x: {dead: true}})), {gallery: [{id: 'g', src, w: 1, h: 1, caption: 'The farm', people: ['new-1', 'new-2']}]}); let o = w.compose(); assert.equal(o.left, 1); assert.ok(!JSON.stringify(o.raw).includes(src));
  w.set({keepPhotos: true}, 'x'); o = w.compose(); assert.equal(o.left, 0); assert.deepEqual(o.raw.photos.gallery[0].people, ['new-2']); assert.match(read('src/maker/steps.js'), /label: 'Who is in it\?', people: all,/); assert.match(read('src/maker/steps.js'), /Add a portrait\. Whose is it\?', people: dead,/);
});
test('a grave or a bare mark without a date is asked about', async () => {
  const w = make(await ged('Maren /Hill/\n1 BIRT\n2 DATE 1988\n1 BURI\n2 PLAC Hill Cemetery', 'Ivo /Hill/\n1 BIRT\n2 DATE 1940\n1 DEAT Y', 'Una /Hill/\n1 BIRT\n2 DATE 1940\n1 DEAT\n2 DATE 1999', 'Old /Hill/\n1 BIRT\n2 DATE 1840\n1 DEAT Y', 'Wee /Hill/\n1 BIRT\n2 DATE 1960\n2 TYPE stillborn'), {scope: 'all'}), names = () => w.unproven.map(p => p.name), maren = w.s.people[0].id;
  assert.deepEqual(names(), ['Maren Hill', 'Ivo Hill']); w.set({over: {[maren]: 'living'}}, 'x'); assert.deepEqual(names(), ['Ivo Hill']); assert.equal(w.compose().raw.people.find(p => p.name === 'Maren Hill').birth, ''); w.set({over: {[maren]: 'passed', [w.s.people[1].id]: 'passed'}}, 'x'); assert.deepEqual(names(), []);
  const again = make({...readTree(JSON.parse(JSON.stringify(w.compose().raw))), kind: 'own'}); assert.deepEqual(again.unproven, []); // answered once, not asked again
});
test('the maker promises only what is true', () => {
  const s = read('src/maker/steps.js'); assert.doesNotMatch(s, /never put in for anyone/); assert.match(s, /We cannot find them all, so please read the finished tree/); assert.match(s, /Your first photo needs a few words with it/);
  assert.doesNotMatch(read('src/maker/parts.js'), /o\.area \? 5000/); assert.doesNotMatch(read('src/maker/people.js'), /area: true, max:/); assert.doesNotMatch(s, /area: true, max:/); // no box for long words cuts them
});

const who = (id, name, more) => ({id, name, sex: 'F', parents: [], spouses: [], sources: [], conflicts: [], ...more}), DEAD = {birth: '1880', death: '1950', living: false};
const treeOf = (people, config) => ({kind: 'tree', people, first: 'a', title: 'Kin', families: 1, problems: [], config: {id: 'tree-1', heart: ['a'], ...config}, trust: true});
const KIN = () => [who('a', 'Ada Moss', {...DEAD, bio: 'She kept bees. Zed Quill is ill.'}), who('p1', 'Zed Quill', {living: true, parents: ['a']})];

test('stories stay in the GEDCOM file when a tree that hides names is opened again, changed, or joined with such a copy', () => {
  const w = createWork(); w.begin(treeOf(KIN(), {shows: 'first'})); const again = createWork(); again.begin(readTree(structuredClone(w.compose().raw)));
  again.set({title: 'Harvest book', people: again.s.people.map(p => p.id === 'a' ? {...p, bio: p.bio + ' She baked.'} : p)});
  again.join(treeOf([who('a', 'Ada Moss', DEAD), who('added-cora0000000000', 'Cora Moss', {...DEAD, birth: '1905', death: '1980', parents: ['a'], bio: 'She drew maps.'}), who('p7', 'Living', {living: true, parents: ['a']})], {shows: 'living'}));
  const out = exportGedcom(again.compose().raw); for (const kept of ['She kept bees. She baked.', 'She drew maps.', '_TREE Harvest book']) assert.ok(out.ged.includes(kept), kept);
  assert.doesNotMatch(out.ged, /Quill/); // taken out when the tree was saved, as his whole name was known then
});

test('joining a copy leaves the stories about its dead alone, also when it does not say who has died', () => {
  const w = createWork(); w.begin(treeOf([who('a', 'Ada Moss', {...DEAD, bio: 'She kept bees. Zeb Quill taught her in 1890.'})]));
  w.join(treeOf([who('a', 'Ada Moss', DEAD), who('added-cora0000000000', 'Cora Moss', {birth: '1905', death: '1980', parents: ['a']}), who('z', 'Zeb Quill', {birth: '1840', death: '1900'})]));
  assert.ok(w.s.people.some(p => p.name === 'Cora Moss')); assert.equal(w.compose().raw.people.find(p => p.name === 'Ada Moss').bio, 'She kept bees. Zeb Quill taught her in 1890.');
});

test('no living name gets into a tree that hides it by way of a joined copy', () => {
  // Zed is no close family of the people whose stories name him, so only his whole name gives him away
  const mid = who('m', 'Ida Moss', {...DEAD, birth: '1905', death: '1980', parents: ['a']}), low = who('l', 'Una Moss', {...DEAD, birth: '1930', death: '1999', parents: ['m']}), zed = name => who('p1', name, {living: true, parents: ['l']}), ada = who('a', 'Ada Moss', DEAD);
  const w = createWork(); w.begin(treeOf([ada, mid, low, zed('Zed')], {shows: 'first', made: 1}));
  w.join(treeOf([{...ada, parents: ['new-1234567890123']}, mid, low, zed('Zed Vane'), who('new-1234567890123', 'Cora Moss', {...DEAD, birth: '1850', death: '1910', bio: 'A friend of Zed Vane. She sang.'})]));
  assert.ok(w.s.people.some(p => p.name === 'Cora Moss')); assert.doesNotMatch(exportGedcom(w.compose().raw).ged, /Vane/);
});


test('somebody who is living here is also known by the name a copy gives, though the copy says otherwise', () => {
  const line = [who('a', 'Ada Moss', DEAD), who('m', 'Ida Moss', {...DEAD, birth: '1905', death: '1980', parents: ['a']}), who('l', 'Una Moss', {...DEAD, birth: '1930', death: '1999', parents: ['m']})], ann = (name, more) => who('p1234567890123', name, {birth: '1960', parents: ['l'], ...more});
  const w = createWork(); w.begin(treeOf([...line, ann('Ann Moss', {living: true})]));
  w.join({...treeOf([...line.map(p => p.id === 'a' ? {...p, parents: ['new-1234567890123']} : p), ann('Ann Hill', {death: '2001'}), who('new-1234567890123', 'Cora Moss', {...DEAD, birth: '1850', death: '1910', bio: 'She sang. Ann Hill has the clock.'})]), trust: false});
  const cora = w.compose().raw.people.find(p => p.name === 'Cora Moss'); assert.equal(cora.bio, 'She sang.');
});

test('an older copy does not make somebody living again who has died here', () => {
  const ada = who('a', 'Ada Moss', {...DEAD, bio: 'She kept bees. Ida Hill baked the bread.'}), ida = (name, more) => who('p1234567890123', name, {birth: '1930', parents: ['a'], ...more});
  const w = createWork(); w.begin(treeOf([ada, ida('Ida Moss', {death: '2024', living: false})]));
  w.join(treeOf([{...ada, bio: ''}, ida('Ida Hill', {living: true}), who('added-cora0000000000', 'Cora Moss', {...DEAD, birth: '1905', death: '1980', parents: ['a']})]));
  assert.ok(w.s.people.some(p => p.name === 'Cora Moss')); assert.equal(w.compose().raw.people.find(p => p.name === 'Ada Moss').bio, 'She kept bees. Ida Hill baked the bread.');
});
