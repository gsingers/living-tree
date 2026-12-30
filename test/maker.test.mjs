import {guard, doubtMark, wordMark} from '../src/import/privacy.js';
import {exportGedcom} from '../src/export/gedcom.js';
// What a person types in the maker is never lost, cut or left out without a word. Everyone here is invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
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
const said = w => { const out = exportGedcom(w.compose().raw); return [...['bees', 'maps', 'Quill'].filter(x => out.ged.includes(x)), ...out.unchecked]; };
const KIN = () => [who('a', 'Ada Moss', {...DEAD, bio: 'She kept bees. Zed Quill is ill.'}), who('p1', 'Zed Quill', {living: true, parents: ['a']})];

test('a tree opened again keeps the words that were checked, and doubts only what was typed since', () => {
  const w = createWork(); w.begin(treeOf(KIN(), {shows: 'first'})); assert.deepEqual(said(w), ['bees']); // written by hand, with the full names
  const saved = w.compose().raw, again = createWork(), file = () => readTree(structuredClone(saved)); again.begin(file()); assert.deepEqual(said(again), ['bees']);
  again.set({people: again.s.people.map(p => p.id === 'a' ? {...p, bio: p.bio + ' The clock went to old Quill.'} : p)}); assert.deepEqual(said(again), ['Ada Moss']);
  again.set({mode: 'names'}); assert.deepEqual(said(again), ['Ada Moss']); // the names do not come back
  const old = file(); delete old.config.words; const w2 = createWork(); w2.begin(old); assert.deepEqual(said(w2), ['Ada Moss']);
});

test('a relative’s copy without the full names is doubted only for the words it brings', () => {
  const cora = who('added-cora0000000000', 'Cora Moss', {...DEAD, birth: '1905', death: '1980', parents: ['a'], bio: 'She drew maps. Zed Quill lives in Leeds now.'}), kid = who('p7', 'Living', {living: true, parents: ['a']}), ada = who('a', 'Ada Moss', {...DEAD, bio: 'She kept bees.'});
  for (const mode of ['names', 'first']) {
    const w = createWork(); w.begin(treeOf(KIN())); w.set({mode}); w.join(treeOf([ada, kid], {shows: 'living', words: []})); assert.deepEqual(said(w).at(-1) === 'Ada Moss', false, mode);
    w.join(treeOf([ada, cora], {shows: 'living', words: []})); assert.ok(w.s.people.some(p => p.name === 'Cora Moss')); const out = said(w); assert.ok(out.includes('bees')); assert.ok(!out.includes('maps')); assert.deepEqual(out.at(-1), 'Cora Moss');
  }
});

test('a joined copy does not make the owner’s own words doubted later, and its words stay doubted', () => {
  const cora = who('added-cora0000000000', 'Cora Moss', {...DEAD, birth: '1905', death: '1980', parents: ['a'], bio: 'She drew maps.'}), kid = who('p7', 'Living', {living: true, parents: ['a']});
  const w = createWork(); w.begin(treeOf(KIN())); w.join(treeOf([KIN()[0], cora, kid], {shows: 'living', words: []})); assert.deepEqual(said(w), ['bees', 'Quill', 'Cora Moss']); // Quill: his own name, which this tree shows
  const again = createWork(); again.begin(readTree(structuredClone(w.compose().raw))); assert.deepEqual(said(again), ['bees', 'Quill', 'Cora Moss']);
  again.set({people: again.s.people.map(p => ({...p, ...(p.bio && {bio: p.bio + ' She baked.'})}))}); const out = exportGedcom(again.compose().raw); assert.match(out.ged, /bees\. She baked/); assert.doesNotMatch(out.ged, /maps/); assert.deepEqual(out.unchecked, ['Cora Moss']);
});

test('a newer family file brings the names back, and only what was kept from the cut tree is doubted', async () => {
  const file = note => ged('Ada /Moss/\n1 SEX F\n1 BIRT\n2 DATE 1880\n1 DEAT\n2 DATE 1950\n1 FAMS @F@\n1 NOTE ' + note, 'Theo /Moss/\n1 SEX M\n1 BIRT\n2 DATE 1990\n1 FAMC @F@\n0 @F@ FAM\n1 WIFE @I0@\n1 CHIL @I1@');
  const w = createWork(); w.begin(await file('She kept bees.')); w.set({mode: 'first', notes: true}); const saved = w.compose().raw;
  const again = createWork(); again.begin(readTree(structuredClone(saved))); again.begin(await file('She kept bees. She baked bread.'), 'a newer file', {}, {same: true}); again.set({notes: true}); assert.equal(again.s.cut, false);
  const out = exportGedcom(again.compose().raw); assert.match(out.ged, /She baked bread/); assert.deepEqual(out.unchecked, []);
});

test('in a tree where nobody is living, nothing is doubted', () => {
  const w = createWork(); w.begin(treeOf([who('a', 'Ada Moss', {...DEAD, bio: 'She kept bees.'})])); w.set({mode: 'first', title: 'Moss book'}); const raw = w.compose().raw, out = exportGedcom(raw);
  assert.match(out.ged, /She kept bees/); assert.equal(out.title, 'Moss book'); const again = createWork(); again.begin(readTree(structuredClone(raw))); assert.equal(again.s.cut, false); assert.equal(exportGedcom(guard(raw).raw).title, 'Moss book');
});

test('doubt goes along when a copy is joined to another tree, and never spreads to the owner’s own words', () => {
  const cora = who('added-cora0000000000', 'Cora Moss', {...DEAD, birth: '1905', death: '1980', parents: ['a'], bio: 'She drew maps.'}), b = createWork(); b.begin(treeOf(KIN())); b.join(treeOf([KIN()[0], cora], {shows: 'living', words: []}));
  const mid = readTree(structuredClone(b.compose().raw)); assert.equal(mid.config.doubt.length, 1);
  const a = createWork(); a.begin(treeOf(KIN())); a.join(mid); const out = exportGedcom(a.compose().raw); assert.doesNotMatch(out.ged, /maps/); assert.deepEqual(out.unchecked, ['Cora Moss']); assert.match(out.ged, /She kept bees/);
  const own = who('a', 'Ada Moss', {...DEAD, sources: [{title: 'Parish register', url: ''}], conflicts: ['The stone says 1881']});
  for (const mode of ['names', 'first']) { const w = createWork(); w.begin(treeOf([own, KIN()[1]])); w.set({mode}); w.join(treeOf([who('a', 'Ada Moss', {...DEAD, bio: 'She drew maps.'}), who('p1', 'Living', {living: true, parents: ['a']})], {shows: 'living', words: []})); assert.match(w.person('a').bio, /maps/); const r = exportGedcom(w.compose().raw); assert.match(r.ged, /Parish register/, mode); assert.match(r.ged, /The stone says 1881/); assert.doesNotMatch(r.ged, /maps/); assert.deepEqual(r.unchecked, ['Ada Moss']); }
});

test('one doubted text never spreads to other people, or to other words, however often the tree is saved', () => {
  const src = (...t) => t.map(title => ({title, url: ''})), ada = who('a', 'Ada Moss', {...DEAD, bio: 'She kept bees.', sources: src('1901 census of Leeds', 'Leeds parish book')}), ida = who('i', 'Ida Moss', {...DEAD, parents: ['a'], bio: 'She sang.', sources: src('Leeds parish book')}), zia = who('added-zia00000000000', 'Zia Moss', {...DEAD, parents: ['a'], sources: src('1901 census of Leeds')});
  let w = createWork(); w.begin(treeOf([ada, ida])); w.join(treeOf([ada, zia, who('p7', 'Living', {living: true, parents: ['a']})], {shows: 'first', words: []}));
  for (let i = 0; i < 3; i++) { const raw = w.compose().raw, out = exportGedcom(raw); assert.deepEqual(out.unchecked, ['Zia Moss'], 'save ' + i); assert.match(out.ged, /She kept bees/); assert.match(out.ged, /She sang/); assert.equal(out.ged.match(/1 TITL/g).length, 2); w = createWork(); w.begin(readTree(structuredClone(raw))); }
});

test('somebody added later does not make the words of a finished tree doubted', () => {
  const w = createWork(); w.begin(treeOf([who('a', 'Ada Moss', {...DEAD, bio: 'She kept bees.'})])); w.set({mode: 'first'}); const raw = w.compose().raw; raw.people.push({id: 'added-pip00000000000', name: 'Pip', sex: 'U', living: true, parents: ['a'], spouses: []});
  const out = exportGedcom(guard(raw).raw); assert.match(out.ged, /She kept bees/); assert.deepEqual(out.unchecked, []);
});

test('words that were never checked stay doubted when the last living person leaves the tree', () => {
  const people = [who('a', 'Ada Moss', {...DEAD, bio: 'She kept bees. Old Quill is ill.'}), who('p1', 'Living', {living: true, parents: ['a']})], file = () => treeOf(structuredClone(people), {shows: 'living', made: 1});
  for (const set of [{people: [people[0]]}, {over: {p1: 'passed'}}]) {
    const w = createWork(); w.begin(file()); w.set(set); const raw = w.compose().raw; assert.deepEqual(said(w), ['Ada Moss']);
    const again = createWork(); again.begin(readTree(structuredClone(raw))); assert.deepEqual(said(again), ['Ada Moss']);
  }
});

test('a joined story is judged by what the copy says of it, also beside lines from the records', () => {
  const rec = who('a', 'Ada Moss', {...DEAD, bio: 'Work in the records: baker.', x: {facts: ['Work in the records: baker.']}}), told = 'She drew maps. Old Quill is ill.', kid = who('p7', 'Living', {living: true, parents: ['a']});
  const copy = (words, more) => treeOf([who('a', 'Ada Moss', {...DEAD, bio: told}), kid], more ? {doubt: [doubtMark('a', told)]} : {shows: 'living', words});
  const joinIt = t => { const w = createWork(); w.begin(treeOf([structuredClone(rec), KIN()[1]])); w.join(t); assert.match(w.person('a').bio, /maps/); return exportGedcom(w.compose().raw); };
  for (const t of [copy([]), copy(null, true)]) { const out = joinIt(t); assert.doesNotMatch(out.ged, /maps/); assert.deepEqual(out.unchecked, ['Ada Moss']); }
  const out = joinIt(copy([wordMark(told)])); assert.match(out.ged, /maps/); assert.deepEqual(out.unchecked, []);
});

test('what a newer family file says is trusted, also about somebody whose story came from a copy', async () => {
  const file = (...src) => ged('Ada /Moss/\n1 SEX F\n1 BIRT\n2 DATE 1880\n1 DEAT\n2 DATE 1950\n1 FAMS @F@' + src.map(x => '\n1 SOUR ' + x).join(''), 'Theo /Moss/\n1 SEX M\n1 BIRT\n2 DATE 1990\n1 FAMC @F@\n0 @F@ FAM\n1 WIFE @I0@\n1 CHIL @I1@');
  const w = createWork(); w.begin(await file('Parish register')); const ada = w.s.people.find(p => p.name === 'Ada Moss'), theo = w.s.people.find(p => p.name === 'Theo Moss');
  w.join(treeOf([{...ada, sources: [], living: false, bio: 'She drew maps.'}, {...theo, name: 'Living', living: true, birth: ''}], {shows: 'living', words: []})); assert.match(w.person(ada.id).bio, /maps/);
  w.begin(await file('Parish register', 'Census of 1911'), 'a newer file', {}, {same: true}); const out = exportGedcom(w.compose().raw);
  assert.match(out.ged, /Parish register/); assert.match(out.ged, /Census of 1911/); assert.doesNotMatch(out.ged, /maps/);
});

test('a saved tree that is opened as the same family does not turn doubted words into trusted ones', () => {
  const cora = who('added-cora0000000000', 'Cora Moss', {...DEAD, birth: '1905', death: '1980', parents: ['a'], bio: 'She drew maps.'}), w = createWork(); w.begin(treeOf(KIN())); w.join(treeOf([KIN()[0], cora, who('p7', 'Living', {living: true, parents: ['a']})], {shows: 'living', words: []}));
  const saved = readTree(structuredClone(w.compose().raw)), again = createWork(); again.begin(treeOf(KIN())); again.begin(saved, 'the same family', {}, {same: true}); const out = exportGedcom(again.compose().raw); assert.doesNotMatch(out.ged, /maps/); assert.deepEqual(out.unchecked, ['Cora Moss']);
});

test('a copy with the full names brings trusted words, also into a tree without them', () => {
  const w = createWork(); w.begin(treeOf([who('a', 'Ada Moss', DEAD), who('p1', 'Zed', {living: true, parents: ['a']})], {shows: 'first', made: 1, words: []}));
  w.join(treeOf([who('a', 'Ada Moss', DEAD), who('p1', 'Zed Quill', {living: true, parents: ['a']}), who('added-cora0000000000', 'Cora Moss', {...DEAD, birth: '1905', death: '1980', parents: ['a'], bio: 'She drew maps.'})]));
  const out = exportGedcom(w.compose().raw); assert.match(out.ged, /She drew maps/); assert.deepEqual(out.unchecked, []);
});

test('no living name gets into a tree that hides it by way of a joined copy or a newer file', async () => {
  // Zed is no close family of the people whose stories name him, so only his whole name gives him away
  const mid = who('m', 'Ida Moss', {...DEAD, birth: '1905', death: '1980', parents: ['a']}), low = who('l', 'Una Moss', {...DEAD, birth: '1930', death: '1999', parents: ['m']}), zed = name => who('p1', name, {living: true, parents: ['l']}), ada = who('a', 'Ada Moss', DEAD);
  const w = createWork(); w.begin(treeOf([ada, mid, low, zed('Zed')], {shows: 'first', made: 1, words: []}));
  w.join(treeOf([{...ada, parents: ['new-1234567890123']}, mid, low, zed('Zed Vane'), who('new-1234567890123', 'Cora Moss', {...DEAD, birth: '1850', death: '1910', bio: 'A friend of Zed Vane. She sang.'})]));
  assert.ok(w.s.people.some(p => p.name === 'Cora Moss')); assert.doesNotMatch(exportGedcom(w.compose().raw).ged, /Vane/);
});

test('a newer file does not bring back the name of somebody living who is not in it', async () => {
  const file = note => ged('Ada /Moss/\n1 SEX F\n1 BIRT\n2 DATE 1880\n1 DEAT\n2 DATE 1950\n1 FAMS @F@' + (note && '\n1 NOTE ' + note), 'Ida /Moss/\n1 SEX F\n1 BIRT\n2 DATE 1905\n1 DEAT\n2 DATE 1980\n1 FAMC @F@\n1 FAMS @G@', 'Una /Moss/\n1 SEX F\n1 BIRT\n2 DATE 1930\n1 DEAT\n2 DATE 1999\n1 FAMC @G@\n0 @F@ FAM\n1 WIFE @I0@\n1 CHIL @I1@\n0 @G@ FAM\n1 WIFE @I1@\n1 CHIL @I2@');
  const x = createWork(); x.begin(await file('')); const una = x.s.people.find(p => p.name === 'Una Moss').id; x.set({mode: 'first', notes: true, people: [...x.s.people, who('new-1234567890123', 'Zed Vane', {living: true, parents: [una]})]});
  const y = createWork(); y.begin(readTree(structuredClone(x.compose().raw))); y.begin(await file('She once taught Zed Vane to sing.'), 'a newer file', {}, {same: true}); y.set({notes: true}); assert.ok(y.s.people.some(p => p.name === 'Zed')); assert.equal(y.s.cut, true); assert.ok(y.s.people.some(p => /Vane/.test(p.bio + JSON.stringify(p.x)))); assert.doesNotMatch(exportGedcom(y.compose().raw).ged, /Vane/);
});
