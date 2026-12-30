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
