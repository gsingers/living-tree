// Tests for notable persons: schema normalization, strict privacy firewall, URL validation, summary scrubbing, and GEDCOM export.
import test from 'node:test';
import assert from 'node:assert/strict';
import {guard, protect, sanitizeNotable, safeHttpUrl} from '../src/import/privacy.js';
import {toGedcom} from '../src/export/gedcom.js';
import {parseGedcom} from '../src/import/gedcom.js';

const now = 2026;
const P = (id, name, o = {}) => ({id, name, sex: 'U', birth: '', death: '', burial: '', parents: [], spouses: [], sources: [], conflicts: [], ...o});

test('safeHttpUrl allows only http and https URLs', () => {
  assert.equal(safeHttpUrl('https://en.wikipedia.org/wiki/Ada_Lovelace'), 'https://en.wikipedia.org/wiki/Ada_Lovelace');
  assert.equal(safeHttpUrl('http://example.com/bio'), 'http://example.com/bio');
  assert.equal(safeHttpUrl('  https://example.org/a?b=1#c  '), 'https://example.org/a?b=1#c');
  for (const bad of [
    'javascript:alert(1)',
    'JAVASCRIPT:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    'ftp://example.com/file',
    'file:///etc/passwd',
    'not-a-url',
    '',
    null,
    42,
  ]) {
    assert.equal(safeHttpUrl(bad), '', String(bad));
  }
});

test('sanitizeNotable normalizes boolean and object forms and rejects invalid types', () => {
  assert.deepEqual(sanitizeNotable(true), {});
  assert.equal(sanitizeNotable(false), undefined);
  assert.equal(sanitizeNotable(null), undefined);
  assert.equal(sanitizeNotable(undefined), undefined);
  assert.equal(sanitizeNotable('famous'), undefined);
  assert.equal(sanitizeNotable(123), undefined);
  assert.equal(sanitizeNotable([]), undefined);

  const normalized = sanitizeNotable({
    summary: '  Pioneering botanist and illustrator.  ',
    label: '  Wikipedia  ',
    url: 'https://en.wikipedia.org/wiki/Example',
    links: [
      {label: 'Archive', url: 'https://example.org/archive'},
      {label: 'Bad JS', url: 'javascript:alert(1)'},
      {label: 'Bad Data', url: 'data:text/html,hi'},
      {label: 'Bad VB', url: 'vbscript:run()'},
      {label: 'Duplicate', url: 'https://example.org/archive'},
      {label: 'No URL'},
      null,
    ],
  });
  assert.deepEqual(normalized, {
    summary: 'Pioneering botanist and illustrator.',
    label: 'Wikipedia',
    url: 'https://en.wikipedia.org/wiki/Example',
    links: [{label: 'Archive', url: 'https://example.org/archive'}],
  });
});

test('guard() strips notable from living people and records them in blanked', () => {
  const raw = {
    config: {now},
    people: [
      P('dec', 'Ada Quill', {
        birth: '1850', death: '1920', living: false,
        notable: {
          summary: 'Founded the town observatory.',
          label: 'Wikipedia',
          url: 'https://en.wikipedia.org/wiki/Ada_Quill',
          links: [{label: 'Bad', url: 'javascript:evil()'}, {label: 'Good', url: 'https://example.org/ada'}],
        },
      }),
      P('liv', 'Maren Quill', {
        living: true,
        parents: ['dec'],
        notable: {summary: 'Should never appear.', url: 'https://en.wikipedia.org/wiki/Maren'},
      }),
      P('inf', 'Bram Quill', {
        birth: '1985',
        parents: ['dec'],
        notable: true,
      }),
    ],
  };

  const g = guard(raw, {now});
  assert.deepEqual([...g.living].sort(), ['inf', 'liv']);
  assert.equal(g.blanked.length, 2);

  const dec = g.raw.people.find(p => p.id === 'dec');
  const liv = g.raw.people.find(p => p.id === 'liv');
  const inf = g.raw.people.find(p => p.id === 'inf');

  assert.deepEqual(dec.notable, {
    summary: 'Founded the town observatory.',
    label: 'Wikipedia',
    url: 'https://en.wikipedia.org/wiki/Ada_Quill',
    links: [{label: 'Good', url: 'https://example.org/ada'}],
  });
  assert.equal('notable' in liv, false);
  assert.equal('notable' in inf, false);
  assert.ok(!/Should never appear|wiki\/Maren/.test(JSON.stringify(g.raw)));
});

test('guard() and protect() scrub living-person names and PII from notable.summary', () => {
  const raw = {
    config: {now},
    people: [
      P('d', 'Olaf Thornquist', {
        sex: 'M', birth: '1920', death: '1999', living: false,
        notable: {
          summary: 'Known for maritime cartography. Survived by his daughter Maren Thornquist, born 17 Sep 1988. Write to olaf@example.org or call 555-013-7788.',
          url: 'https://en.wikipedia.org/wiki/Olaf',
        },
      }),
      P('l', 'Maren Thornquist', {
        sex: 'F', birth: '17 Sep 1988', parents: ['d'], living: true,
      }),
    ],
  };

  const g = guard(raw, {now});
  const decG = g.raw.people.find(p => p.id === 'd');
  assert.match(decG.notable.summary, /maritime cartography/);
  assert.doesNotMatch(decG.notable.summary, /Maren|1988|example\.org|555-013-7788/);

  const pr = protect(raw, {living: new Set(['l']), mode: 'names', now});
  const decP = pr.raw.people.find(p => p.id === 'd');
  const livP = pr.raw.people.find(p => p.living);
  assert.ok(livP, 'expected living person in protected output');
  assert.equal('notable' in livP, false);
  assert.match(decP.notable.summary, /maritime cartography/);
  assert.doesNotMatch(decP.notable.summary, /Maren|1988|example\.org|555-013-7788/);
});

test('guard() drops unsafe notable URLs on deceased people while keeping the notable marker', () => {
  const g = guard({
    config: {now},
    people: [
      P('a', 'Clara Marsh', {birth: '1840', death: '1910', living: false, notable: {url: 'javascript:alert(1)'}}),
      P('b', 'Eli Marsh', {birth: '1845', death: '1915', living: false, notable: true}),
    ],
  }, {now});
  assert.deepEqual(g.raw.people[0].notable, {});
  assert.deepEqual(g.raw.people[1].notable, {});
});

test('toGedcom() emits notable summary and URL for deceased people and omits them for living', async () => {
  const raw = {
    config: {now, title: 'Notable Test Tree'},
    people: [
      P('d', 'Ada Quill', {
        sex: 'F', birth: '1850', death: '1920', living: false,
        notable: {
          summary: 'First lighthouse keeper on the coast.',
          label: 'Wikipedia',
          url: 'https://en.wikipedia.org/wiki/Ada_Quill',
          links: [{label: 'Unsafe', url: 'javascript:alert(1)'}],
        },
      }),
      P('l', 'Tess Quill', {
        sex: 'F', birth: '1992', living: true, parents: ['d'],
        notable: {
          summary: 'Secret living notable summary.',
          url: 'https://en.wikipedia.org/wiki/Tess_Quill',
        },
      }),
    ],
  };

  const ged = toGedcom(raw);
  assert.match(ged, /Notable person: First lighthouse keeper on the coast\./);
  assert.match(ged, /https:\/\/en\.wikipedia\.org\/wiki\/Ada_Quill/);
  assert.doesNotMatch(ged, /Secret living notable summary/);
  assert.doesNotMatch(ged, /Tess_Quill/);
  assert.doesNotMatch(ged, /javascript:/);

  // Ensure exported GEDCOM parses back cleanly.
  const parsed = await parseGedcom(ged);
  assert.equal(parsed.people.length, 2);
});
