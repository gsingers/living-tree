// Tests for privacy-safe GEDCOM 5.5.1 export. Every person in synthetic fixtures is invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {exportGedcom, leftOut, toGedcom} from '../src/export/gedcom.js';
import {VERSION} from '../src/version.js';
import {parseGedcom} from '../src/import/gedcom.js';
import {prepare} from '../src/tree.js';
import {findLiving, guard, protect, wordMark} from '../src/import/privacy.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'living-tree-export-'));
test.after(() => fs.rmSync(dir, {recursive: true, force: true}));

const byName = (r, name) => r.people.find(p => p.name === name);
const linesOf = ged => ged.split(/\r\n|\n|\r/).filter(Boolean);
const recordBlock = (ged, xref) => {
  const lines = linesOf(ged), start = lines.findIndex(l => l.startsWith(`0 ${xref} `));
  if (start < 0) return [];
  const out = [lines[start]];
  for (let i = start + 1; i < lines.length && !lines[i].startsWith('0 '); i++) out.push(lines[i]);
  return out;
};
const allRecords = (ged, tag) => {
  const lines = linesOf(ged), out = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(new RegExp(`^0 (@[^@]+@) ${tag}(?: |$)`));
    if (!m) continue;
    const block = [lines[i]];
    for (let j = i + 1; j < lines.length && !lines[j].startsWith('0 '); j++) block.push(lines[j]);
    out.push({xref: m[1], lines: block});
  }
  return out;
};

test('round-trip fidelity: header, trailer, people, links, living set, dates, places, bios, conflicts, deduplicated SOUR', async () => {
  const raw = {
    v: 1,
    config: {title: 'Thornquist Export Test', heart: ['hendrik-1848', 'marta-1850']},
    people: [
      {
        id: 'hendrik-1848',
        name: 'Hendrik Thornquist',
        sex: 'M',
        birth: '13 Sep 1848',
        birthPlace: 'Kaldvik, Farmark',
        death: 'about 1912',
        deathPlace: 'Brindleford, Farmark',
        burial: 'Hill Cemetery, Brindleford, 20 May 1912',
        parents: [],
        spouses: [{id: 'marta-1850', married: '12 September 1872', place: 'Kaldvik', wed: true}],
        living: false,
        bio: 'Kept bees and wrote letters.\n\nLoved the sea.',
        sources: [
          {title: 'Kaldvik parish book', url: 'https://example.org/parish/1'},
          {title: 'Kaldvik parish book', url: 'https://example.org/parish/1'},
          {title: 'Bad JS link', url: 'javascript:alert(1)'},
          {title: 'Malformed URL', url: 'not-a-url'}
        ],
        conflicts: ['Parish book gives 1847.', 'Conflict: Census gives 1849.']
      },
      {
        id: 'marta-1850',
        name: 'Marta Solheim',
        sex: 'F',
        birth: 'before 1852',
        birthPlace: 'Bergen, Norway',
        death: 'after Mar 1920',
        deathPlace: 'Brindleford, Farmark',
        burial: 'Hill Cemetery, Brindleford',
        parents: [],
        spouses: [{id: 'hendrik-1848', married: '12 September 1872', place: 'Kaldvik'}],
        living: false,
        bio: 'Baked sourdough.',
        sources: [{title: 'Kaldvik parish book', url: 'https://example.org/parish/1'}],
        conflicts: []
      },
      {
        id: 'no-dates-dead',
        name: 'Old Bram',
        sex: 'M',
        birth: '',
        death: '',
        parents: [],
        spouses: [],
        living: false
      },
      {
        id: 'child-1875',
        name: 'Nils Thornquist',
        sex: 'M',
        birth: 'between 1874 and 1876',
        death: 'from 1940 to 1945',
        parents: ['hendrik-1848', 'marta-1850'],
        spouses: [],
        living: false
      },
      {
        id: 'living-kid',
        name: 'Freya Thornquist',
        sex: 'F',
        parents: ['child-1875'],
        spouses: [],
        living: true
      }
    ]
  };

  const ged = toGedcom(raw, {title: 'Thornquist Export Test'});

  // Header & trailer invariants
  assert.match(ged, /^0 HEAD\r?\n/);
  assert.match(ged, /1 SOUR LIVING_TREE\r?\n/);
  assert.match(ged, /1 GEDC\r?\n2 VERS 5\.5\.1\r?\n2 FORM LINEAGE-LINKED\r?\n/);
  assert.match(ged, /1 CHAR UTF-8\r?\n/);
  assert.match(ged, /1 DATE \d{1,2} [A-Z]{3} \d{4}\r?\n/);
  assert.match(ged, /1 FILE Thornquist Export Test\.ged\r?\n/);
  assert.match(ged, /2 _TREE Thornquist Export Test\r?\n/);
  assert.match(ged, /0 TRLR\r?\n?$/);

  // Date formatting in raw GEDCOM
  assert.match(ged, /2 DATE 13 SEP 1848\r?\n/);
  assert.match(ged, /2 DATE ABT 1912\r?\n/);
  assert.match(ged, /2 DATE BEF 1852\r?\n/);
  assert.match(ged, /2 DATE AFT MAR 1920\r?\n/);
  assert.match(ged, /2 DATE BET 1874 AND 1876\r?\n/);
  assert.match(ged, /2 DATE FROM 1940 TO 1945\r?\n/);
  assert.match(ged, /2 DATE 20 MAY 1912\r?\n/);
  assert.match(ged, /2 DATE 12 SEP 1872\r?\n/);

  // Deceased without death date/place emits 1 DEAT Y
  const bramBlock = recordBlock(ged, '@I3@');
  assert.ok(bramBlock.includes('1 DEAT Y'), 'deceased without death date/place must emit 1 DEAT Y');

  // Deduplicated SOUR records (shared between Hendrik and Marta, plus bad URLs scrubbed)
  const sours = allRecords(ged, 'SOUR');
  assert.equal(sours.length, 3);
  assert.ok(sours[0].lines.includes('1 TITL Kaldvik parish book'));
  assert.ok(sours[0].lines.includes('1 PUBL https://example.org/parish/1'));
  assert.doesNotMatch(ged, /javascript:|not-a-url/i);

  // Re-parse with parseGedcom
  const parsed = await parseGedcom(ged);
  assert.deepEqual(parsed.problems, []);
  assert.equal(parsed.people.length, 5);
  assert.equal(parsed.version, '5.5.1');
  assert.equal(parsed.title, 'Thornquist Export Test');

  const h = byName(parsed, 'Hendrik Thornquist');
  const m = byName(parsed, 'Marta Solheim');
  const b = byName(parsed, 'Old Bram');
  const n = byName(parsed, 'Nils Thornquist');
  const f = byName(parsed, 'Freya Thornquist');
  assert.ok(h && m && b && n && f);

  assert.equal(parsed.first, h.id);
  assert.equal(h.birth, '13 Sep 1848');
  assert.equal(h.birthPlace, 'Kaldvik, Farmark');
  assert.equal(h.death, 'about 1912');
  assert.equal(h.deathPlace, 'Brindleford, Farmark');
  assert.equal(h.burial, 'Hill Cemetery, Brindleford, 20 May 1912');
  assert.match(h.x.note, /Kept bees and wrote letters\.\n\nLoved the sea\./);
  assert.match(h.x.note, /Conflict: Parish book gives 1847\./);
  assert.match(h.x.note, /Conflict: Census gives 1849\./);
  assert.doesNotMatch(h.x.note, /Conflict: Conflict:/);
  assert.equal(h.sources.length, 3);
  assert.deepEqual(h.sources[0], {title: 'Kaldvik parish book', url: 'https://example.org/parish/1'});
  assert.equal(h.sources[1].url, '');
  assert.equal(h.sources[2].url, '');

  assert.equal(m.birth, 'before 1852');
  assert.equal(m.death, 'after Mar 1920');
  assert.equal(m.burial, 'Hill Cemetery, Brindleford');
  assert.deepEqual(h.spouses, [{id: m.id, married: '12 Sep 1872', place: 'Kaldvik', wed: true}]);
  assert.deepEqual(m.spouses, [{id: h.id, married: '12 Sep 1872', place: 'Kaldvik', wed: true}]);

  assert.deepEqual(n.parents.sort(), [h.id, m.id].sort());
  assert.deepEqual(f.parents, [n.id]);
  assert.equal(b.x.dead, true);

  // Living set matches exactly
  const livingSet = findLiving(parsed.people, {now: 2026});
  assert.deepEqual([...livingSet], [f.id]);
});

test('privacy invariants: living people stripped, shows=first/living, mixed couples, plain sequential xrefs', async () => {
  const secretRaw = {
    v: 1,
    config: {title: 'Privacy Test', shows: 'names'},
    people: [
      {
        id: 'john-smith-1990-secret',
        name: 'John Secret Smith',
        sex: 'M',
        birth: '14 May 1990',
        birthPlace: 'Secret Hospital, London',
        death: '',
        deathPlace: 'Never',
        burial: 'Reserved Plot',
        parents: [],
        spouses: [{id: 'dead-spouse-1900', married: '1 Jun 2020', place: 'Secret Chapel', ended: true}],
        living: true,
        bio: 'Secret bio about John.',
        sources: [{title: 'Secret Passport', url: 'https://example.org/secret'}],
        conflicts: ['Secret conflict']
      },
      {
        id: 'dead-spouse-1900',
        name: 'Ada Elder',
        sex: 'F',
        birth: '1890',
        death: '1970',
        parents: [],
        spouses: [{id: 'john-smith-1990-secret', married: '1 Jun 2020', place: 'Secret Chapel', ended: true, wed: true}],
        living: false,
        bio: 'Kind elder.'
      },
      {
        id: 'living-added-alice@example.org',
        name: 'Alice Wonder',
        sex: 'F',
        parents: ['dead-spouse-1900'],
        spouses: [],
        living: true,
        added: true
      }
    ]
  };

  const gedNames = toGedcom(secretRaw);
  // Plain sequential xrefs with zero PII
  assert.deepEqual(allRecords(gedNames, 'INDI').map(r => r.xref), ['@I1@', '@I2@', '@I3@']);
  assert.deepEqual(allRecords(gedNames, 'FAM').map(r => r.xref), ['@F1@', '@F2@']);
  assert.deepEqual(allRecords(gedNames, 'SOUR').map(r => r.xref), []);
  assert.deepEqual(allRecords(gedNames, 'NOTE').map(r => r.xref), ['@N1@']);
  assert.doesNotMatch(gedNames, /john-smith-1990-secret|dead-spouse-1900|living-added|alice@example\.org/);

  // Zero private tags on living INDI records
  for (const xref of ['@I1@', '@I3@']) {
    const blk = recordBlock(gedNames, xref).join('\n');
    assert.doesNotMatch(blk, /^\d+ (BIRT|DEAT|BURI|NOTE|SOUR|NO)\b/m, `${xref} leaked private tag`);
  }
  assert.doesNotMatch(gedNames, /1990|Secret Hospital|Secret Chapel|Secret bio|Secret Passport|Secret conflict|2020/);

  // Mixed couple (living + deceased) emits no MARR, DIV or EVEN
  const fam1 = recordBlock(gedNames, '@F1@').join('\n');
  assert.doesNotMatch(fam1, /^\d+ (MARR|DIV|EVEN|NO)\b/m);

  // config.shows = 'first'
  const gedFirst = toGedcom({...secretRaw, config: {title: 'T', shows: 'first'}}, {
    memories: [{state: 'shown', person: 'dead-spouse-1900', by: 'Alice Wonder', at: Date.UTC(2026, 4, 10), note: {kind: 'memory', text: 'She laughed.'}}]
  });
  assert.ok(recordBlock(gedFirst, '@I1@').includes('1 NAME John'));
  assert.ok(recordBlock(gedFirst, '@I3@').includes('1 NAME Alice'));
  assert.doesNotMatch(gedFirst, /Secret Smith|Wonder/);

  // config.shows = 'living'
  const gedLiving = toGedcom({...secretRaw, config: {title: 'T', shows: 'living'}}, {
    memories: [{state: 'shown', person: 'dead-spouse-1900', by: 'Alice Wonder', at: Date.UTC(2026, 4, 10), note: {kind: 'memory', text: 'She laughed.'}}]
  });
  assert.ok(recordBlock(gedLiving, '@I1@').includes('1 NAME Living'));
  assert.ok(recordBlock(gedLiving, '@I3@').includes('1 NAME Living'));
  assert.doesNotMatch(gedLiving, /John|Smith|Alice|Wonder/);
  assert.match(gedLiving, /She laughed\./);
});

test('edge cases: surname particles, familyFirst, @ escaping, multibyte CONC/CONT folding <=200 bytes', async () => {
  const particleNames = [
    ['Pieter Van Giffen', 'Van Giffen'],
    ['Hendrik van der Groot', 'van der Groot'],
    ['Jan de Kan', 'de Kan'],
    ['Willem den Bak', 'den Bak'],
    ['Anna ter Beek', 'ter Beek'],
    ['Klaas ten Cate', 'ten Cate'],
    ['Otto von Bismarck', 'von Bismarck']
  ];
  const atEmailLike = 'Write me @ home or visit @ noon — 100% @@@ verified';
  const multiByte = 'é'.repeat(80) + ' ' + '漢'.repeat(50) + ' ' + '🌳'.repeat(30) + ' @@@ ' + 'word '.repeat(60) + '\nSecond line with spaces   kept\n\nFourth line after blank';

  const raw = {
    v: 1,
    config: {title: 'Edge @ Cases'},
    people: [
      ...particleNames.map(([name], i) => ({id: 'np' + i, name, sex: 'M', living: false})),
      {id: 'ff1', name: 'Nguyễn Văn Hùng', sex: 'M', familyFirst: true, living: false},
      {id: 'ff2', name: 'Kovács', sex: 'U', familyFirst: true, living: false},
      {id: 'at1', name: 'Note Holder', sex: 'F', living: false, bio: atEmailLike},
      {id: 'mb1', name: 'Folding Tester', sex: 'F', living: false, bio: multiByte}
    ]
  };

  const ged = toGedcom(raw);
  const lines = linesOf(ged);

  // Every single line is <= 200 UTF-8 bytes
  for (const line of lines) {
    const b = Buffer.byteLength(line, 'utf8');
    assert.ok(b <= 200, `line exceeds 200 UTF-8 bytes (${b}): ${line}`);
  }

  // Raw GEDCOM contains particle surnames inside slashes
  for (const [full, surn] of particleNames) {
    const given = full.slice(0, full.length - surn.length).trim();
    assert.ok(ged.includes(`1 NAME ${given} /${surn}/`), `missing particle slash split for ${full}`);
    assert.ok(ged.includes(`2 SURN ${surn}`), `missing SURN for ${full}`);
  }

  // familyFirst format
  assert.ok(ged.includes('1 NAME /Nguyễn/ Văn Hùng'));
  assert.ok(ged.includes('1 NAME Kovács'));
  assert.ok(!ged.includes('1 NAME /Kovács/'));

  // Literal @ escaped as @@
  assert.ok(ged.includes('Edge @@ Cases'));
  assert.ok(ged.includes('@@@@@@'));

  // Re-parse verifies zero broken UTF-8, exact @ restoration, exact CONC/CONT text & boundary spaces
  const parsed = await parseGedcom(new Uint8Array(Buffer.from(ged, 'utf8')));
  assert.deepEqual(parsed.problems, []);
  assert.equal(parsed.encoding, 'utf-8');
  assert.equal(parsed.title, 'Edge @ Cases');

  for (const [full, surn] of particleNames) {
    const p = byName(parsed, full);
    assert.ok(p, `missing parsed person ${full}`);
    assert.equal(p.x.surname, surn);
  }
  const ff1 = byName(parsed, 'Nguyễn Văn Hùng');
  assert.equal(ff1.familyFirst, true);
  assert.equal(ff1.x.surname, 'Nguyễn');
  assert.equal(ff1.x.given, 'Văn Hùng');
  assert.equal(byName(parsed, 'Kovács').name, 'Kovács');
  // Raw GEDCOM CONC/CONT reconstruction preserves exact characters and boundary spaces
  const noteLines = allRecords(ged, 'NOTE')[1].lines;
  let rebuilt = noteLines[0].replace(/^0 @N\d+@ NOTE ?/, '').replaceAll('@@', '@');
  for (let i = 1; i < noteLines.length; i++) {
    const m = noteLines[i].match(/^\d+ (CONC|CONT)(?: (.*))?$/);
    assert.ok(m, `unexpected continuation line: ${noteLines[i]}`);
    rebuilt += (m[1] === 'CONT' ? '\n' : '') + (m[2] || '').replaceAll('@@', '@');
  }
  assert.equal(rebuilt, multiByte);

  assert.equal(byName(parsed, 'Note Holder').x.note, atEmailLike);
  assert.equal(byName(parsed, 'Folding Tester').x.note, multiByte.replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n'));
});

test('edge cases: single-parent, multiple spouses, DIV Y, never married, via, same-sex couple, child order, hosted memories', async () => {
  const raw = {
    v: 1,
    config: {title: 'Relationships'},
    people: [
      {id: 'a', name: 'Ada Reed', sex: 'F', birth: '1880', death: '1960', living: false,
        spouses: [
          {id: 'b', married: '1900', ended: true, wed: true},
          {id: 'c', wed: false}
        ]},
      {id: 'b', name: 'Bob Stone', sex: 'M', birth: '1878', death: '1950', living: false},
      {id: 'c', name: 'Cora Vale', sex: 'F', birth: '1882', death: '1965', living: false},
      {id: 'd', name: 'Dan Foster', sex: 'M', birth: '1905', death: '1980', parents: ['a', 'b'], via: {a: 'step', b: 'foster'}, order: 2, living: false},
      {id: 'e', name: 'Eve First', sex: 'F', birth: '1908', death: '1990', parents: ['a', 'b'], order: 1, living: false},
      {id: 's', name: 'Solo Child', sex: 'U', birth: '1910', death: '1992', parents: ['c'], living: false},
      {id: 'g', name: 'Guard Child', sex: 'F', birth: '1912', death: '1995', parents: ['a', 'c'], via: {a: 'guardian'}, living: false},
      {id: 'l', name: 'Live Target', sex: 'M', parents: ['b'], living: true}
    ]
  };

  const memories = [
    {state: 'shown', person: 'a', by: 'Grandkid', at: Date.UTC(2025, 0, 15), note: {kind: 'memory', text: 'Ada planted roses.'}},
    {state: 'shown', person: 'l', by: 'Grandkid', at: Date.UTC(2025, 0, 15), note: {kind: 'memory', text: 'MUST NOT EXPORT FOR LIVING'}},
    {state: 'off', person: 'a', by: 'Grandkid', at: Date.UTC(2025, 0, 15), note: {kind: 'memory', text: 'MUST NOT EXPORT HIDDEN'}},
    {state: 'shown', person: 'a', by: 'Grandkid', at: Date.UTC(2025, 0, 15), note: {kind: 'photo', text: 'MUST NOT EXPORT PHOTO'}}
  ];

  const ged = toGedcom(raw, {memories});
  assert.doesNotMatch(ged, /MUST NOT EXPORT/);
  assert.match(ged, /1 EVEN\r?\n2 TYPE Not married\r?\n/); // NO is a tag of GEDCOM 7
  assert.doesNotMatch(ged, /^1 NO /m);
  assert.match(ged, /1 DIV Y\r?\n/);
  assert.match(ged, /2 _MREL Step\r?\n/);
  assert.match(ged, /2 _FREL Foster\r?\n/);
  assert.match(ged, /2 _FREL Guardian|2 _MREL Guardian/);

  // Child order: Eve (order 1) before Dan (order 2)
  const f1 = recordBlock(ged, '@F1@');
  const chilLines = f1.filter(l => l.startsWith('1 CHIL '));
  assert.deepEqual(chilLines, ['1 CHIL @I5@', '1 CHIL @I4@']);

  const parsed = await parseGedcom(ged);
  assert.deepEqual(parsed.problems, []);
  const ada = byName(parsed, 'Ada Reed');
  const bob = byName(parsed, 'Bob Stone');
  const cora = byName(parsed, 'Cora Vale');
  const dan = byName(parsed, 'Dan Foster');
  const solo = byName(parsed, 'Solo Child');
  const guard = byName(parsed, 'Guard Child');
  const live = byName(parsed, 'Live Target');

  assert.equal(ada.spouses.length, 2);
  assert.deepEqual(ada.spouses.find(s => s.id === bob.id), {id: bob.id, married: '1900', wed: true, ended: true});
  assert.deepEqual(ada.spouses.find(s => s.id === cora.id), {id: cora.id, wed: false});
  assert.deepEqual(dan.via, {[ada.id]: 'step', [bob.id]: 'foster'});
  // parseGedcom keeps non-loose parent in parents[] and places a lone guardian in x.other / x.otherKind
  assert.deepEqual(guard.parents, [cora.id]);
  assert.deepEqual(guard.x.other, [ada.id]);
  assert.deepEqual(guard.x.otherKind, {[ada.id]: 'guardian'});
  assert.deepEqual(solo.parents, [cora.id]);
  assert.deepEqual(live.parents, [bob.id]);
  assert.match(ada.x.note, /Ada planted roses\./);
  assert.match(ada.x.note, /Grandkid/);
});

test('real-tree smoke test: sample/tree.json exports and re-parses cleanly', async () => {
  const sample = JSON.parse(fs.readFileSync(path.join(root, 'sample/tree.json'), 'utf8'));
  const ged = toGedcom(sample, {title: sample.config.title});
  const parsed = await parseGedcom(new Uint8Array(Buffer.from(ged, 'utf8')));

  assert.deepEqual(parsed.problems, []);
  assert.equal(parsed.people.length, sample.people.length);
  assert.equal(parsed.version, '5.5.1');
  assert.equal(parsed.encoding, 'utf-8');

  const lines = linesOf(ged);
  for (const line of lines) {
    assert.ok(Buffer.byteLength(line, 'utf8') <= 200, `sample line too long: ${line}`);
  }
  const origLiving = sample.people.filter(p => p.living === true).length;
  const parsedLiving = findLiving(parsed.people, {now: 2026});
  assert.equal(parsedLiving.size, origLiving);
});

test('CLI scripts/export.mjs exports tree.json, refuses overwrite without --again, and refuses same path', async () => {
  const from = path.join(dir, 'cli-tree.json');
  const to = path.join(dir, 'cli-out.ged');
  fs.writeFileSync(from, JSON.stringify({
    v: 1,
    config: {title: 'CLI Family'},
    people: [{id: 'p1', name: 'Clara Moss', sex: 'F', birth: '1880', death: '1950', living: false}]
  }));

  const same = spawnSync(process.execPath, [path.join(root, 'scripts/export.mjs'), from, from], {encoding: 'utf8'});
  assert.equal(same.status, 1);

  const first = spawnSync(process.execPath, [path.join(root, 'scripts/export.mjs'), from, to], {encoding: 'utf8'});
  assert.equal(first.status, 0, first.stderr);
  assert.ok(fs.existsSync(to));
  const parsed = await parseGedcom(fs.readFileSync(to, 'utf8'));
  assert.deepEqual(parsed.problems, []);
  assert.equal(parsed.people.length, 1);
  assert.equal(parsed.people[0].name, 'Clara Moss');

  const blocked = spawnSync(process.execPath, [path.join(root, 'scripts/export.mjs'), from, to], {encoding: 'utf8'});
  assert.equal(blocked.status, 1);

  const over = spawnSync(process.execPath, [path.join(root, 'scripts/export.mjs'), from, to, '--again'], {encoding: 'utf8'});
  assert.equal(over.status, 0, over.stderr);
});

// A tree written by hand, whose words about the dead tell of somebody living
const telling = (shows = 'names') => ({
  config: {title: 'By hand', heart: ['a'], shows},
  people: [
    {id: 'a', name: 'Ada Moss', sex: 'F', birth: '1880', death: '1950', living: false, spouses: [{id: 'b'}],
      bio: 'She kept bees. Her grandson Theo Moss, born 4 May 1985, lives at 14 Elm Street, Leeds. Phone 555-123-4567.',
      sources: [{title: 'Interview with Theo Moss'}, {title: 'Parish register', url: 'https://example.org/r'}],
      conflicts: ['Theo Moss says 1879', 'The stone says 1881']},
    {id: 'b', name: 'Bo Hill', sex: 'M', birth: '1878', death: '1940', living: false, bio: 'Write to him at bo@example.org for more.'},
    {id: 'c', name: 'Theo Moss', sex: 'M', birth: '4 May 1985', living: true, parents: ['a', 'b']}
  ]
});

test('words about the dead do not tell of the living', () => {
  for (const shows of ['names', 'first', 'living']) {
    const ged = toGedcom(telling(shows), {memories: [
      {state: 'shown', person: 'a', by: 'Wren', note: {kind: 'memory', text: 'She sang. Theo Moss has her piano at 9 Oak Road.'}}
    ]});
    assert.doesNotMatch(ged, /1985|Elm Street|555|Interview|1879|bo@@?example|piano|Oak Road/, shows);
    for (const kept of ['She kept bees.', 'Parish register', 'The stone says 1881', 'She sang.']) assert.ok(ged.includes(kept), shows + ': ' + kept);
  }
});

test('the export says whose words were changed', () => {
  assert.deepEqual(exportGedcom(telling()).tidied, ['Ada Moss', 'Bo Hill']);
  const clean = telling(); for (const p of clean.people) { delete p.bio; delete p.sources; delete p.conflicts; }
  assert.deepEqual(exportGedcom(clean).tidied, []);

  const from = path.join(dir, 'telling.json'), to = path.join(dir, 'telling.ged');
  fs.writeFileSync(from, JSON.stringify(telling()));
  const run = spawnSync(process.execPath, [path.join(root, 'scripts/export.mjs'), from, to], {encoding: 'utf8'});
  assert.equal(run.status, 0, run.stderr); assert.match(run.stdout, /Ada Moss, Bo Hill/);
  assert.doesNotMatch(fs.readFileSync(to, 'utf8'), /1985|Elm Street/);
});

test('only what GEDCOM 5.5.1 knows is written', async () => {
  const raw = telling(); raw.people[0].birth = '440 BC'; raw.people[0].death = '390 BC';
  const ged = toGedcom(raw), head = linesOf(ged).slice(0, linesOf(ged).findIndex(l => /^0 @/.test(l)));
  const by = head.find(l => l.startsWith('1 SUBM ')); assert.ok(by, 'the header names who sent it');
  assert.match(recordBlock(ged, by.slice(7)).join('\n'), /^0 @U1@ SUBM\n1 NAME .+/);
  assert.match(ged, /^2 DATE 440B\.C\.\r$/m);
  for (const s of allRecords(ged, 'SOUR')) assert.ok(s.lines.slice(1).every(l => /^(1 (TITL|PUBL)|2 CON[CT]) /.test(l)), s.lines.join('\n'));
  const back = await parseGedcom(ged); assert.deepEqual(back.problems, []);
  assert.equal(byName(back, 'Ada Moss').birth, '440 BC'); assert.equal(byName(back, 'Ada Moss').sources[0].url, 'https://example.org/r');
});

test('the version in the header is the version of the project', () => {
  const {version} = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.ok(toGedcom(telling()).includes('2 VERS ' + version + '\r\n')); assert.equal(VERSION, version);
});

test('a day or a month before Christ is kept in words, as 5.5.1 only knows the year', async () => {
  const raw = telling(); raw.people[0].birth = '15 Mar 440 BC'; const ged = toGedcom(raw);
  assert.match(ged, /^2 DATE \(15 Mar 440 BC\)\r$/m); assert.match(byName(await parseGedcom(ged), 'Ada Moss').birth, /440 BC/);
});

test('living children keep their order, and a bad address of a source is not called private', () => {
  const kid = (id, name, order) => ({id, name, sex: 'U', living: true, order, parents: ['a']});
  const out = exportGedcom({people: [{id: 'a', name: 'Ada Moss', birth: '1880', death: '1950', living: false, sources: [{title: 'A page', url: 'javascript:1'}]}, kid('x', 'Una Moss', 2), kid('y', 'Ivo Moss', 1)]});
  assert.deepEqual(linesOf(out.ged).filter(l => l.startsWith('1 CHIL')), ['1 CHIL @I3@', '1 CHIL @I2@']);
  assert.deepEqual(out.tidied, []);
});

// Ada has died. Theo and Zed may be living, and Zed is no close family of hers
const kin = (shows, more = {}) => ({config: {title: 'Kin', shows, ...more}, people: [
  {id: 'a', name: 'Ada Moss', birth: '1880', death: '1950', living: false, bio: 'She kept bees. Theo Moss has the piano now. Zed Quill is ill.', sources: [{title: 'Talk with Zed Quill'}], conflicts: ['Zed Quill says 1879']},
  {id: 't', name: 'Theo Moss', living: true, parents: ['a']}, {id: 'z', name: 'Zed Quill', living: true}
]});
const memory = {state: 'shown', person: 'a', note: {kind: 'memory', text: 'Zed Quill has her clock.'}};

test('a long story is exported whole', () => {
  const bio = 'She walked to the mill and back. '.repeat(900) + 'THE END.', out = exportGedcom({people: [{id: 'a', name: 'Ada Moss', birth: '1800', death: '1850', living: false, bio}]});
  assert.match(out.ged.replace(/\r\n\d CONC /g, ''), /THE END\./); assert.deepEqual(out.tidied, []);
});

test('sources still lead to the record, and never to a mailbox', () => {
  const titles = ['FamilySearch film 004532345', 'Find a Grave memorial 123456789', 'Ancestry record 7602::1234567890'], sources = [...titles.map(title => ({title})), {title: 'Essay', url: 'https://medium.com/@hist/x'}, {url: 'https://medium.com/@hist/y'}];
  const bad = [{title: 'Letter, phone 555-123-4567'}, {title: 'Passport record 987654321'}, {title: 'Mail', url: 'https://example.org/?to=bo@example.org'}, {title: 'Mail', url: 'https://example.org/?to=bo%40example.org'}], person = list => ({people: [{id: 'a', name: 'Ada Moss', birth: '1800', death: '1850', living: false, sources: list}]});
  const good = exportGedcom(person(sources)); for (const t of titles) assert.ok(good.ged.includes('1 TITL ' + t + '\r\n'), t);
  assert.match(good.ged, /@@hist\/x/); assert.match(good.ged, /@@hist\/y/); assert.deepEqual(good.tidied, []);
  const out = exportGedcom(person(bad)); assert.doesNotMatch(out.ged, /555|987654321|bo@@|bo%40/); assert.deepEqual(out.tidied, ['Ada Moss']);
});

test('the title does not name somebody whose name is not shown', () => {
  for (const shows of ['first', 'living']) {
    const raw = {...kin(shows), config: {title: 'Tree of Zed Quill', shows}}, page = guard(raw).raw;
    for (const r of [raw, page]) { const ged = toGedcom(r, {title: 'Tree of Zed Quill'}); assert.doesNotMatch(ged, /Quill/); assert.match(ged, /2 _TREE The Living Tree/); }
  }
  assert.match(toGedcom({...kin('names'), config: {title: 'Tree of Zed Quill'}}), /2 _TREE Tree of Zed Quill/);
});

const throughMaker = (raw, more) => protect({...raw, people: raw.people.map(p => ({parents: [], spouses: [], sources: [], conflicts: [], ...p}))}, {living: guard(raw).living, mode: raw.config.shows || 'names', ...more}).raw;
test('a tree with whole names is known from one without them', () => {
  const van = kin('first'); van.people[2] = {id: 'z', name: 'Nguyen Van An', familyFirst: true, living: true}; van.people[0].bio = 'Mr Nguyen Tuan is ill.';
  assert.deepEqual(exportGedcom(guard(van).raw).unchecked, ['Ada Moss']);
  for (const name of ['']) { const raw = kin('first'); raw.people.push({id: 'u', name, living: true}); const out = exportGedcom(raw); assert.deepEqual(out.unchecked, []); assert.match(out.ged, /She kept bees\./); }
});

test('only the number of a film or a record is kept in a source, and a mailbox is found in any address', () => {
  const of = sources => exportGedcom({people: [{id: 'a', name: 'Ada Moss', birth: '1800', death: '1850', living: false, sources}]}).ged;
  assert.match(of([{title: 'Mobile, Alabama, deaths, FamilySearch film 004532345'}]), /film 004532345/);
  assert.doesNotMatch(of([{title: 'SSDI record 123456789'}, {title: 'Contact entry 5551234567'}, {title: 'Mail', url: 'https://x.org/?q=100%&to=bo%40example.org'}]), /123456789|5551234567|example/);
});

test('a title given for the file is kept unless it names somebody, and a title is never replaced without a word', () => {
  const raw = kin('first', {made: 1}); assert.match(toGedcom(raw, {title: 'Harvest book', typed: true}), /_TREE Harvest book/); assert.equal(exportGedcom(raw, {title: 'Harvest book', typed: true}).retitled, false);
  for (const out of [exportGedcom(raw), exportGedcom(kin('first'), {title: 'Tree of Zed Quill', typed: true})]) { assert.equal(out.title, 'The Living Tree'); assert.equal(out.retitled, true); assert.match(leftOut(out), /title/); }
});

const checkedIn = raw => { const out = exportGedcom(raw); return [/She kept bees/.test(out.ged), /Quill|Theo Moss|piano/.test(out.ged), out.unchecked.length]; };
test('when a tree no longer knows the names of the living, only words that were checked before are in the file', () => {
  for (const shows of ['first', 'living']) {
    const page = guard(kin(shows)).raw, out = exportGedcom(page, {memories: [memory]}); assert.deepEqual(checkedIn(page), [false, false, 1]); assert.doesNotMatch(out.ged, /clock/); assert.equal(out.memories, 1);
    const made = throughMaker(kin(shows)); assert.deepEqual(checkedIn(made), [true, false, 0], shows); assert.match(toGedcom(made), /_TREE Kin/);
    assert.deepEqual(checkedIn(guard(made).raw), [true, false, 0]); assert.deepEqual(checkedIn(throughMaker(made)), [true, false, 0]); // opened again, and cleaned again
    const typed = structuredClone(made); typed.people[0].bio += ' Zed Quill lives in Leeds now.'; typed.people[0].conflicts = ['Aged 70']; typed.config.title = 'Tree of Zed Quill';
    for (const t of [typed, throughMaker(typed), {...throughMaker(typed), config: {...throughMaker(typed).config, shows: 'names'}}]) { const r = exportGedcom(t); assert.doesNotMatch(r.ged, /Quill|Aged 70/); assert.deepEqual(r.unchecked, ['Ada Moss']); assert.equal(r.title, 'The Living Tree'); assert.equal(r.retitled, true); }
  }
  assert.deepEqual(checkedIn({...kin('first'), config: {...kin('first').config, made: 1}}), [false, false, 1]); // saved before the marks were written
  assert.deepEqual(checkedIn(kin('living')), [true, false, 0]);
});

test('where no name was cut, nothing is left out for that', () => {
  const raw = {config: {title: 'Mosses', shows: 'first'}, people: [{id: 'a', name: 'Ada Moss', birth: '1800', death: '1850', living: false, bio: 'She kept bees.'}]}, out = exportGedcom(guard(raw).raw);
  assert.match(out.ged, /She kept bees/); assert.equal(out.title, 'Mosses'); assert.deepEqual(out.unchecked, []);
});

test('the words about a notable person follow the same rule', () => {
  const raw = kin('living'); raw.people[0].bio = ''; raw.people[0].sources = []; raw.people[0].conflicts = []; raw.people[0].notable = {summary: 'She drew maps. Zed Quill runs the mill now.', url: 'https://example.org/ada'};
  const page = exportGedcom(guard(raw).raw); assert.doesNotMatch(page.ged, /Quill|maps/); assert.deepEqual(page.unchecked, ['Ada Moss']);
  const made = exportGedcom(throughMaker(raw)); assert.match(made.ged, /She drew maps/); assert.doesNotMatch(made.ged, /Quill/); assert.deepEqual(made.unchecked, []);
});

test('a number written beside a wedding day stays out', () => {
  const dead = {birth: '1880', death: '1950', living: false}, out = exportGedcom({people: [{id: 'a', name: 'Ada Moss', ...dead, spouses: [{id: 'b', married: 'June 1905, ring 555-123-4567 bo@example.org'}]}, {id: 'b', name: 'Bo Moss', ...dead}]});
  assert.match(out.ged, /1905/); assert.doesNotMatch(out.ged, /555|example/);
});

test('names that were cut before there were marks are noticed, and marks of words that are gone are not kept', () => {
  const old = guard(kin('first')).raw; delete old.config.words; for (const raw of [old, prepare(old), guard(old).raw]) { const out = exportGedcom(raw); assert.doesNotMatch(out.ged, /Quill|bees/); assert.deepEqual(out.unchecked, ['Ada Moss']); }
  const raw = kin('first'); raw.people.push({id: 'u', name: 'Una Moss', birth: '1890', death: '1960', living: false, conflicts: ['Another record gives the birth as 12 Mar 1885.']});
  const made = throughMaker(raw), mark = wordMark('Another record gives the birth as 12 Mar 1885.'); assert.ok(made.config.words.includes(mark));
  const later = structuredClone(made); Object.assign(later.people.find(p => p.id === 'u'), {living: true}); const safe = guard(later).raw; assert.ok(!safe.config.words.includes(mark)); assert.match(toGedcom(safe), /She kept bees/);
});

test('somebody who is only marked as notable keeps that, and a burial keeps its date', () => {
  const raw = kin('first'); raw.people[0].notable = true; raw.people[0].burial = '12 Mar 1950, Kaldvik churchyard'; raw.people[1].burial = '';
  const ged = toGedcom(throughMaker(raw)); assert.match(ged, /Notable person/); assert.match(ged, /12 Mar 1950, Kaldvik churchyard/);
  raw.people[0].burial = '12 Mill Lane, Kaldvik'; assert.doesNotMatch(toGedcom(raw), /12 Mill/);
});

test('whatever is taken out of a memory or a place is told', () => {
  const raw = kin('names'); raw.people[0].bio = ''; raw.people[0].sources = []; raw.people[0].conflicts = [];
  const gone = exportGedcom(raw, {memories: [{...memory, note: {kind: 'memory', text: 'Theo Moss has her clock.'}}]}); assert.doesNotMatch(gone.ged, /clock/); assert.equal(gone.memories, 1); assert.notEqual(leftOut(gone), '');
  const part = exportGedcom(raw, {memories: [{...memory, note: {kind: 'memory', text: 'She sang. Theo Moss has her clock.'}}]}); assert.match(part.ged, /She sang/); assert.deepEqual(part.tidied, ['Ada Moss']);
  raw.people[0].burial = 'Kaldvik, call 555-123-4567'; assert.deepEqual(exportGedcom(raw).tidied, ['Ada Moss']);
  raw.people[0].burial = 'Kaldvik'; assert.deepEqual(exportGedcom(raw).tidied, []);
});

test('a mailbox in the link of a notable person stays out', () => {
  const ged = toGedcom({people: [{id: 'a', name: 'Ada Moss', birth: '1800', death: '1850', living: false, notable: {summary: 'She drew maps.', url: 'https://x.org/?m=bo@example.org', links: [{label: 'More', url: 'https://x.org/?m=bo%40example.org'}, {url: 'https://medium.com/@hist/x'}]}}]});
  assert.match(ged, /She drew maps/); assert.match(ged, /@@hist/); assert.doesNotMatch(ged, /example/);
});

test('a changed day of death and a changed notable story are told', () => {
  const of = more => exportGedcom({people: [{id: 'a', name: 'Ada Moss', birth: '1880', death: '1950', living: false, ...more}]}).tidied;
  for (const more of [{death: '12 Mar 1950, private hospital'}, {death: '1950, call 555-123-4567'}, {notable: {summary: 'She drew maps. Phone 555-123-4567.'}}]) assert.deepEqual(of(more), ['Ada Moss'], JSON.stringify(more));
  assert.deepEqual(of({notable: {summary: 'She drew  maps.', label: 'Maps', url: 'https://example.org'}}), []);
});

test('the numbers of a memorial, an image group and a book stay in a source', () => {
  const titles = ['Find a Grave Memorial ID 123456789', 'FamilySearch, image group number 004512345, image 12', 'ISBN 9780141439518'];
  const out = exportGedcom({people: [{id: 'a', name: 'Ada Moss', birth: '1800', death: '1850', living: false, sources: titles.map(title => ({title}))}]}); for (const t of titles) assert.ok(out.ged.includes('1 TITL ' + t + '\r\n'), t); assert.deepEqual(out.tidied, []);
});

test('one living person with a single name is enough to doubt a tree without marks', () => {
  const raw = {config: {shows: 'first'}, people: [{id: 'a', name: 'Ada Moss', birth: '1880', death: '1950', living: false, bio: 'A friend of Zed Vane. She sang.'}, {id: 'z', name: 'Zed', living: true}, {id: 't', name: 'Theo Quill', living: true}]};
  const out = exportGedcom(raw); assert.doesNotMatch(out.ged, /Vane/); assert.deepEqual(out.unchecked, ['Ada Moss']);
});

test('a first name that is still in a story is told', () => {
  const raw = kin('living'); raw.people[0].bio = 'She taught Zed to sing. She sang.'; assert.match(leftOut(exportGedcom(raw)), /may still/); raw.people[0].bio = 'She sang.'; assert.doesNotMatch(leftOut(exportGedcom(raw)), /may still/);
});
