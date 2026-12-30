// What a browser keeps for a hosted tree, before and after its drawer got the address of the page in its name. Everyone here is invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import {hash, openDrawer} from '../src/import/added.js';

const V3 = 'living-tree.added.v3.', V2 = 'living-tree.added.v2.', ID = 'store-test';
const scoped = path => V3 + hash('id ' + ID + '\npath ' + path), plain = V3 + hash('id ' + ID), oldest = V2 + hash('id ' + ID);
const person = (id, name) => ({id, name, sex: 'F', parents: ['a'], spouses: []});
const note = {id: 'note-1', from: 'Wren', text: 'Cardamom.', date: '24 December 2025'};
const wren = person('added-wren00000000', 'Wren Moss'), kit = person('added-kit000000000', 'Kit Moss');

const kept = new Map();
const storage = {getItem: k => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v))};
const open = path => openDrawer(() => storage, 'id ' + ID, path);
const put = (key, data) => kept.set(key, JSON.stringify({v: 1, people: [], notes: [], gone: [], ...data}));
const names = d => d.people.map(p => p.name).sort();

test('what was kept before the address was part of the name is still found', () => {
  kept.clear(); put(plain, {people: [wren], notes: [note]}); put(oldest, {people: [kit]});
  const d = open('/tree/').read();
  assert.deepEqual(names(d), ['Kit Moss', 'Wren Moss']); assert.equal(d.notes[0].text, 'Cardamom.');
});

test('it is also found by somebody who has already added people since', () => {
  kept.clear(); put(plain, {people: [wren]}); put(scoped('/tree/'), {people: [kit]});
  assert.deepEqual(names(open('/tree/').read()), ['Kit Moss', 'Wren Moss']);
});

test('the old drawer is brought over once, and never written', () => {
  kept.clear(); put(plain, {people: [wren]}); const before = kept.get(plain), one = open('/tree/');
  one.write(one.read()); assert.equal(kept.get(plain), before);
  put(plain, {people: [wren, kit]}); // another page writes there later
  assert.deepEqual(names(open('/tree/').read()), ['Wren Moss']);
});

test('somebody taken out does not come back from the old drawer', () => {
  kept.clear(); put(plain, {people: [wren]}); put(scoped('/tree/'), {gone: [wren.id]});
  assert.deepEqual(open('/tree/').read().people, []);
});

test('new additions at one address do not turn up at another', () => {
  kept.clear(); const one = open('/one/'); one.write({people: [wren], notes: [], gone: []});
  assert.deepEqual(open('/two/').read().people, []); assert.ok(kept.has(scoped('/one/'))); assert.ok(!kept.has(plain));
});

test('a page that is a file keeps the drawer it always had', () => {
  kept.clear(); put(plain, {people: [wren]}); const d = open('');
  assert.deepEqual(names(d.read()), ['Wren Moss']); d.write({people: [wren, kit], notes: [], gone: []});
  assert.deepEqual([...kept.keys()], [plain]); assert.deepEqual(names(open('').read()), ['Kit Moss', 'Wren Moss']);
});

test('who was taken out at one address does not come back from the old drawer at another', () => {
  kept.clear(); put(plain, {people: [wren, kit], notes: [note]}); const before = kept.get(plain), one = open('/tree/'), d = one.read();
  one.write({people: d.people.filter(p => p.id !== wren.id), notes: [], gone: [wren.id, note.id, 'added-other0000000']});
  const two = open('/tree/index.html').read(); assert.deepEqual(names(two), ['Kit Moss']); assert.deepEqual(two.notes, []);
  assert.equal(kept.get(plain), before); assert.ok(![...kept].some(([k, v]) => k !== scoped('/tree/') && v.includes('added-other'))); // nothing else is told to other addresses
});

test('who is taken out later is also gone where the old drawer was already brought over', () => {
  kept.clear(); put(plain, {people: [wren, kit]}); const one = open('/tree/'), two = open('/tree/index.html'); two.write(two.read()); const d = one.read();
  one.write({people: d.people.filter(p => p.id !== wren.id), notes: [], gone: [wren.id]}); assert.deepEqual(names(two.read()), ['Kit Moss']);
});

test('what an earlier version took out is told to the other addresses when its page is opened', () => {
  kept.clear(); put(plain, {people: [wren, kit]}); put(scoped('/tree/'), {people: [kit], gone: [wren.id]}); open('/tree/').read(); assert.deepEqual(names(open('/tree/index.html').read()), ['Kit Moss']);
});

test('a tree without an id of its own does not take from the old drawer, as another family may have the same ids', () => {
  kept.clear(); const name = 'people p1\np2'; put(V3 + hash(name), {people: [wren], notes: [note]}); const d = openDrawer(() => storage, name, '/jones/').read(); assert.deepEqual([d.people, d.notes], [[], []]);
  assert.deepEqual(names(openDrawer(() => storage, name, '').read()), ['Wren Moss']); // a file is as before
});

test('who was taken out at one address stays where somebody was added beside them', () => {
  kept.clear(); put(plain, {people: [wren]}); const ada = {...kit, parents: [wren.id]}, b = open('/b/'); b.write({...b.read(), people: [wren, ada]});
  const a = open('/a/'); a.write({people: [], notes: [], gone: [wren.id]}); const d = open('/b/').read();
  assert.deepEqual(names(d), ['Kit Moss', 'Wren Moss']); assert.deepEqual(d.people.find(p => p.id === kit.id).parents, [wren.id]); assert.deepEqual(open('/c/').read().people, []);
});

test('saving does not take out somebody who was taken out in another tab, as others may just have been added beside them', () => {
  kept.clear(); put(plain, {people: [wren]}); const b = open('/b/'); assert.deepEqual(names(b.read()), ['Wren Moss']);
  open('/a/').write({people: [], notes: [], gone: [wren.id]}); assert.deepEqual(names(b.read({saving: true})), ['Wren Moss']); assert.deepEqual(names(b.read()), []);
});

test('a couple that was taken out at one address is gone at another, though each of them points at the other', () => {
  const zed = {...person('added-zed000000000', 'Zed Vane'), parents: [], spouses: [{id: wren.id}]}, pair = [{...wren, spouses: [{id: zed.id}]}, zed];
  kept.clear(); put(plain, {people: pair}); const a = open('/a/'); a.write(a.read()); open('/b/').write({people: [], notes: [], gone: [wren.id, zed.id]}); assert.deepEqual(names(a.read()), []);
});

test('who was taken out at one address stays in a copy that holds somebody beside them', () => {
  kept.clear(); put(plain, {people: [wren]}); open('/tree/').write({people: [], notes: [], gone: [wren.id]});
  const inside = [wren, {...kit, parents: [wren.id]}]; assert.deepEqual(open('/copy/').read({inside}).gone, []); assert.deepEqual(open('/copy/').read({inside: [wren]}).gone, [wren.id]);
});

test('a whole line of people stays where somebody was added at the end of it', () => {
  const zed = {...person('added-zed000000000', 'Zed Vane'), parents: [wren.id]}; kept.clear(); put(plain, {people: [wren, zed]});
  const b = open('/b/'); b.write({...b.read(), people: [wren, zed, {...kit, parents: [zed.id]}]}); open('/a/').write({people: [], notes: [], gone: [wren.id, zed.id]});
  const d = b.read(); assert.deepEqual(names(d), ['Kit Moss', 'Wren Moss', 'Zed Vane']); assert.deepEqual(d.people.find(p => p.id === zed.id).parents, [wren.id]);
});

test('somebody whom an older page added later keeps their place', () => {
  const pip = {...person('added-pip000000000', 'Pip Moss'), parents: [wren.id]}; kept.clear(); put(plain, {people: [wren]}); const a = open('/a/'); a.write(a.read());
  put(plain, {people: [wren, pip]}); a.write({people: [], notes: [], gone: [wren.id]}); assert.deepEqual(open('/b/').read().people.find(p => p.id === pip.id).parents, [wren.id]);
});

test('whom an older page takes out is gone at every address', () => {
  kept.clear(); put(plain, {people: [wren, kit]}); const b = open('/b/'); b.write(b.read()); put(plain, {people: [kit], gone: [wren.id]}); assert.deepEqual(names(b.read()), ['Kit Moss']);
});

test('whom an older page took out stays where somebody was added beside them, also before the old drawer was brought over', () => {
  put(plain, {gone: [wren.id]}); for (const saving of [false, true]) { kept.delete(scoped('/x/')); put(scoped('/x/'), {people: [wren, {...kit, parents: [wren.id]}]}); const d = open('/x/').read({saving}); assert.deepEqual(names(d), ['Kit Moss', 'Wren Moss']); assert.deepEqual(d.people.find(p => p.id === kit.id).parents, [wren.id]); }
});
