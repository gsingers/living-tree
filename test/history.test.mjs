// Tests for offline historical almanac (eventsForYear) and guard() history sanitization.
import test from 'node:test';
import assert from 'node:assert/strict';
import {eventsForYear, YEAR_MIN, YEAR_MAX} from '../src/story/history.js';
import {guard} from '../src/import/privacy.js';

test('eventsForYear returns 1-2 crisp events for every year in 1600-2025', () => {
  assert.equal(YEAR_MIN, 1500);
  assert.ok(YEAR_MAX >= 2026);
  for (let y = 1600; y <= 2025; y++) {
    const ev = eventsForYear(y);
    assert.ok(Array.isArray(ev) && ev.length >= 1 && ev.length <= 2, `year ${y} returned ${JSON.stringify(ev)}`);
    for (const s of ev) {
      assert.equal(typeof s, 'string');
      assert.ok(s.length >= 10 && s.length <= 120, `year ${y} event length ${s.length}: ${s}`);
    }
  }
  assert.ok(eventsForYear(2026).length >= 1);
  // Spot-check key historical milestones for accuracy.
  assert.match(eventsForYear(1776).join(' '), /Declaration of Independence/);
  assert.match(eventsForYear(1869).join(' '), /Transcontinental Railroad|Suez Canal/);
  assert.match(eventsForYear(1969).join(' '), /Apollo 11/);
  assert.match(eventsForYear(1989).join(' '), /Berlin Wall/);
  assert.ok(eventsForYear(1543).length >= 1);
});

test('eventsForYear honors custom overrides and respects max', () => {
  const custom = {
    1868: ['Custom event A', 'Custom event B', 'Custom event C'],
    1900: ['Custom 1900'],
  };
  assert.deepEqual(eventsForYear(1868, {custom}), ['Custom event A', 'Custom event B']);
  assert.deepEqual(eventsForYear(1868, {custom, max: 3}), ['Custom event A', 'Custom event B', 'Custom event C']);
  assert.deepEqual(eventsForYear(1868, {custom, max: 1}), ['Custom event A']);
  assert.deepEqual(eventsForYear(1900, {custom}), ['Custom 1900']);
  // Falls back to built-in almanac when year not overridden.
  assert.match(eventsForYear(1969, {custom}).join(' '), /Apollo 11/);
});

test('eventsForYear returns [] for unknown, out-of-range, or invalid years', () => {
  for (const bad of [null, undefined, '', '1969', 1969.5, NaN, Infinity, 999, 1499, 2500]) {
    assert.deepEqual(eventsForYear(bad), [], String(bad));
  }
  assert.deepEqual(eventsForYear(1969, {max: 0}), []);
  assert.deepEqual(eventsForYear(1969, {max: -2}), []);
  // Prototype keys are never read.
  assert.deepEqual(eventsForYear('constructor'), []);
});

test('guard() sanitizes TREE.history', () => {
  const raw = {
    people: [],
    history: {
      '1868': ['  Valid event\nline  ', 42, '', 'x'.repeat(260), 'Second', 'Third', 'Fourth', 'Fifth'],
      '999': ['Too early'],
      '2300': ['Too late'],
      'abcd': ['Not a year'],
      '1900': 'Not an array',
      '__proto__': ['Nope'],
    },
  };
  const g = guard(raw);
  assert.deepEqual(Object.keys(g.raw.history), ['1868']);
  assert.equal(g.raw.history['1868'].length, 4);
  assert.equal(g.raw.history['1868'][0], 'Valid event line');
  assert.equal(g.raw.history['1868'][1].length, 200);
  assert.equal(g.raw.history['1868'][2], 'Second');
  assert.equal(g.raw.history['1868'][3], 'Third');

  const empty = guard({people: [], history: {'abc': ['bad']}});
  assert.equal('history' in empty.raw, false);
});
