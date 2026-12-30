// Exports a Living Tree as privacy-safe UTF-8 GEDCOM 5.5.1. Zero external dependencies.
import {cutWords, doubtMark, guard, isSuffix, keepWords, looksCut, protect, storyKeeper, titleMark, wordMark, wordsIn} from '../import/privacy.js';
import {yearSpan} from '../import/dates.js';
import {writer} from '../family/note.js';
import {VERSION} from '../version.js';

const MAX_LINE_BYTES = 200;
const GED_MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const MONTH_INDEX = new Map([
  ['jan', 0], ['january', 0], ['feb', 1], ['february', 1], ['mar', 2], ['march', 2],
  ['apr', 3], ['april', 3], ['may', 4], ['jun', 5], ['june', 5], ['jul', 6], ['july', 6],
  ['aug', 7], ['august', 7], ['sep', 8], ['sept', 8], ['september', 8],
  ['oct', 9], ['october', 9], ['nov', 10], ['november', 10], ['dec', 11], ['december', 11]
]);
const PARTICLES = new Set([
  'van', 'von', 'der', 'den', 'de', 'het', "'t", 'ter', 'ten', 'te', 'op', 'in',
  'del', 'della', 'di', 'da', 'das', 'dos', 'do', 'du', 'la', 'le', 'les',
  'zu', 'zum', 'zur', 'af', 'av', 'al', 'el', 'bin', 'ibn', 'ben'
]);
const VIA_LABEL = {step: 'Step', foster: 'Foster', guardian: 'Guardian'};

const list = v => Array.isArray(v) ? v : [];
const word = v => typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '';

const encoder = new TextEncoder();
const byteLen = s => encoder.encode(s).length;
const squash = s => String(s ?? '').replace(/\s+/g, ' ').trim();
const safeFile = title => (squash(title).replace(/[\\/:*?"<>|\p{C}]/gu, ' ').replace(/\s+/g, ' ').replace(/^[ .]+|[ .]+$/g, '').slice(0, 80).trim() || 'The Living Tree') + '.ged';

function safeUrl(raw) {
  const s = squash(raw);
  if (!/^https?:\/\//i.test(s)) return '';
  try {
    const u = new URL(s);
    return (u.protocol === 'http:' || u.protocol === 'https:') ? s : '';
  } catch {
    return '';
  }
}

function emitLine(out, level, tag, value) {
  const clean = String(value ?? '').replace(/[^\P{Cc}\t]/gu, ' ').replace(/\t/g, ' ');
  if (!clean) { out.push(`${level} ${tag}`); return; }
  const cps = [...clean];
  let idx = 0, first = true;
  while (idx < cps.length) {
    const pfx = first ? `${level} ${tag} ` : `${level + 1} CONC `;
    const budget = MAX_LINE_BYTES - byteLen(pfx);
    let end = idx, used = 0;
    while (end < cps.length) {
      const piece = cps[end] === '@' ? '@@' : cps[end];
      const len = byteLen(piece);
      if (used + len > budget) break;
      used += len;
      end++;
    }
    if (end === idx) end = idx + 1;
    // Prefer folding between two non-whitespace characters so boundary spaces are never stripped.
    if (end < cps.length) {
      let safe = -1;
      for (let k = end; k > idx; k--) {
        if (!/\s/.test(cps[k - 1]) && !/\s/.test(cps[k])) { safe = k; break; }
      }
      if (safe > idx) end = safe;
    }
    const chunk = cps.slice(idx, end).map(c => c === '@' ? '@@' : c).join('');
    out.push(pfx + chunk);
    idx = end;
    first = false;
  }
}

function emitMultiline(out, level, tag, value) {
  const parts = String(value ?? '').split(/\r\n|\r|\n/);
  emitLine(out, level, tag, parts[0] || '');
  for (let i = 1; i < parts.length; i++) emitLine(out, level + 1, 'CONT', parts[i]);
}

function formatSimpleDate(raw) {
  const s = squash(raw).replace(/,/g, ' ').replace(/\s+/g, ' ');
  if (!s) return '';
  let m;
  if ((m = s.match(/^(\d{3,4}(?:\/\d{2,4})?)(\s+BC)?$/i))) return m[1] + (m[2] ? 'B.C.' : '');
  if (/\bBC$/i.test(s)) return ''; // 5.5.1 has B.C. only after a year alone, so the rest is written as a phrase
  if ((m = s.match(/^(\d{4})-(\d{2})(?:-(\d{2}))?$/))) {
    const mon = GED_MONTHS[+m[2] - 1];
    if (mon) return m[3] ? `${+m[3]} ${mon} ${m[1]}` : `${mon} ${m[1]}`;
  }
  if ((m = s.match(/^(\d{1,2})\s+([A-Za-z]+)\.?\s+(\d{3,4}(?:\/\d{2,4})?)$/i))) {
    const mi = MONTH_INDEX.get(m[2].toLowerCase());
    if (mi !== undefined) return `${+m[1]} ${GED_MONTHS[mi]} ${m[3]}`;
  }
  if ((m = s.match(/^([A-Za-z]+)\.?\s+(\d{1,2})\s+(\d{3,4}(?:\/\d{2,4})?)$/i))) {
    const mi = MONTH_INDEX.get(m[1].toLowerCase());
    if (mi !== undefined) return `${+m[2]} ${GED_MONTHS[mi]} ${m[3]}`;
  }
  if ((m = s.match(/^([A-Za-z]+)\.?\s+(\d{3,4}(?:\/\d{2,4})?)$/i))) {
    const mi = MONTH_INDEX.get(m[1].toLowerCase());
    if (mi !== undefined) return `${GED_MONTHS[mi]} ${m[2]}`;
  }
  return '';
}

function strictGedcomDate(raw) {
  const s = squash(raw);
  if (!s) return '';
  let m, a, b;
  if ((m = s.match(/^(?:between|bet\.?)\s+(.+?)\s+and\s+(.+)$/i)) && (a = formatSimpleDate(m[1])) && (b = formatSimpleDate(m[2]))) return `BET ${a} AND ${b}`;
  if ((m = s.match(/^from\s+(.+?)\s+to\s+(.+)$/i)) && (a = formatSimpleDate(m[1])) && (b = formatSimpleDate(m[2]))) return `FROM ${a} TO ${b}`;
  if ((m = s.match(/^from\s+(.+)$/i)) && (a = formatSimpleDate(m[1]))) return `FROM ${a}`;
  if ((m = s.match(/^(?:until|to)\s+(.+)$/i)) && (a = formatSimpleDate(m[1]))) return `TO ${a}`;
  if ((m = s.match(/^(?:about|abt\.?|around|circa|ca\.?|c\.?|est\.?|cal\.?)\s+(.+)$/i)) && (a = formatSimpleDate(m[1]))) return `ABT ${a}`;
  if ((m = s.match(/^(?:before|bef\.?)\s+(.+)$/i)) && (a = formatSimpleDate(m[1]))) return `BEF ${a}`;
  if ((m = s.match(/^(?:after|aft\.?)\s+(.+)$/i)) && (a = formatSimpleDate(m[1]))) return `AFT ${a}`;
  return formatSimpleDate(s);
}

function toGedcomDate(raw) {
  const s = squash(raw);
  if (!s) return '';
  return strictGedcomDate(s) || (s.startsWith('(') && s.endsWith(')') ? s : `(${s})`);
}

function splitBurial(burial) {
  const s = squash(burial);
  if (!s) return {place: '', date: ''};
  const whole = strictGedcomDate(s);
  if (whole) return {place: '', date: whole};
  const parts = s.split(/\s*,\s*/);
  if (parts.length >= 3) {
    const d2 = strictGedcomDate(parts.slice(-2).join(', '));
    if (d2) return {place: parts.slice(0, -2).join(', '), date: d2};
  }
  if (parts.length >= 2) {
    const d1 = strictGedcomDate(parts.at(-1));
    if (d1) return {place: parts.slice(0, -1).join(', '), date: d1};
  }
  return {place: s, date: ''};
}

function splitName(rawName, familyFirst) {
  const clean = squash(rawName).replaceAll('/', ' ').trim();
  if (!clean || /^(unknown|living)$/i.test(clean)) return {value: clean || 'Unknown', given: '', surname: '', suffix: ''};
  const parts = clean.split(/\s+/);
  if (parts.length === 1) return {value: parts[0], given: /^(living|unknown)$/i.test(parts[0]) ? '' : parts[0], surname: '', suffix: ''};
  if (familyFirst) {
    const surname = parts[0], given = parts.slice(1).join(' ');
    return {value: `/${surname}/ ${given}`, given, surname, suffix: ''};
  }
  let end = parts.length;
  while (end > 2 && isSuffix(parts[end - 1].replace(/^[,.]+/, ''))) end--;
  const suffix = parts.slice(end).join(' ').replace(/^,+/, '');
  const core = parts.slice(0, end);
  if (core.length > 1) core[core.length - 1] = core[core.length - 1].replace(/,+$/, '');
  let start = core.length - 1;
  while (start > 1 && PARTICLES.has(core[start - 1].toLowerCase())) start--;
  const given = core.slice(0, start).join(' ');
  const surname = core.slice(start).join(' ');
  return {value: `${given} /${surname}/${suffix ? ' ' + suffix : ''}`, given, surname, suffix};
}

function todayGedcom(nowDate = new Date()) {
  return `${nowDate.getUTCDate()} ${GED_MONTHS[nowDate.getUTCMonth()]} ${nowDate.getUTCFullYear()}`;
}

function formatMemoryDate(at) {
  if (!Number.isFinite(at) || at <= 0) return '';
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getUTCDate()} ${GED_MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

const sortYear = s => {
  const sp = yearSpan(s);
  return sp && Number.isFinite(sp.min) ? sp.min : sp && Number.isFinite(sp.max) ? sp.max : Infinity;
};

// A tree may be written by hand, so every field is given the shape that protect() expects. Names stay whole here: they are needed to find them in the stories.
const shaped = p => ({
  ...p,
  ...Object.fromEntries(['id', 'name', 'birth', 'birthPlace', 'death', 'deathPlace', 'burial', 'bio'].map(k => [k, word(p[k])])),
  parents: list(p.parents).map(word).filter(Boolean),
  spouses: list(p.spouses).filter(s => s && typeof s === 'object').map(s => ({...s, id: word(s.id), married: word(s.married), place: word(s.place)})),
  sources: list(p.sources).filter(s => s && typeof s === 'object').map(s => ({title: word(s.title), url: word(s.url)})),
  conflicts: list(p.conflicts).map(word).filter(Boolean),
  x: undefined
});

const wordsOf = p => wordsIn({...p, sources: p.sources.map(s => ({...s, url: safeUrl(s.url)}))}).join(' ');

// The number of a film or a record is how a source is found again, so it is no phone number
const RECORD = /\b(?:film|fiche|microfilm|microfiche|memorial|roll|reel|dgs|image group|isbn)\W*(?:(?:no|nr|number|id)\b\W*)?\d{9,}(?![\d-])|\b\d{4,5}::\d+/gi;
const MAILBOX = /mailto:|[\p{L}\d._%+-]@[\p{L}\d-]+\.\p{L}/iu; // but not medium.com/@name
const plainly = h => h.replace(/%[0-7][\da-f]/gi, x => String.fromCharCode(parseInt(x.slice(1), 16)));
const decoded = u => u.replace(/(?:%[\da-f]{2})+/gi, h => { try { return decodeURIComponent(h); } catch { return plainly(h); } }); // a stray % does not hide the rest

function cleanTitle(title, clean) {
  const kept = [], covered = title.replace(RECORD, m => String.fromCharCode(0xe000 + kept.push(m) - 1));
  return clean(covered).replace(/[\ue000-\uf8ff]/g, c => kept[c.charCodeAt(0) - 0xe000] ?? c);
}

const cleanSources = (p, keeper) => p.sources
  .filter(s => !keeper.names(p.id, s.title) && !keeper.names(p.id, decoded(s.url)))
  .map(s => ({title: cleanTitle(s.title, keeper.scrub), url: MAILBOX.test(decoded(s.url)) ? '' : s.url}));

const nameOf = p => p.name || 'Unknown';
// Every field in the shape that protect() expects, however the tree was written
function readTree(raw, title) {
  const given = raw?.config && typeof raw.config === 'object' ? raw.config : {};
  return {
    config: {...given, title: squash(title ?? given.title ?? '')},
    shows: ['first', 'living'].includes(given.shows) ? given.shows : 'names',
    people: list(raw?.people).filter(p => p && typeof p === 'object' && !Array.isArray(p)).map(shaped)
  };
}

const factsOf = (p, living) => squash([p.birth, p.death, p.birthPlace, p.deathPlace, p.burial, p.notable?.summary, p.notable?.label, ...p.spouses.filter(s => !living.has(s.id)).flatMap(s => [s.married, s.place])].filter(Boolean).join(' '));

// The same two steps as for a page: guard() says who may be living, and protect() takes them out of the words about everyone else.
function cleaned(raw, {title, typed}) {
  const {living, raw: seen} = guard(raw), {config, shows, people: all} = readTree(raw, title), marks = cutWords(seen.config, seen.people) && (cutWords(config, seen.people) || (looksCut(all.filter(p => living.has(p.id)).map(p => p.name), shows) ? [] : null)), had = new Set(marks), doubt = new Set(list(config.doubt));
  const isSure = (p, text) => marks ? had.has(wordMark(text)) : !doubt.has(doubtMark(p.id, text)); // no marks: the names are whole, and the words are checked right here
  const people = all.map(p => living.has(p.id) ? p : keepWords(p, text => isSure(p, text)));
  const {raw: safe, renamed, titles, named} = protect({config, people}, {living, mode: shows, longest: Infinity});
  const keeper = storyKeeper(people, living);
  safe.people.forEach((p, i) => { if (!p.living) p.sources = cleanSources(people[i], keeper); });
  const namesWho = test => all.map((p, i) => [p, i]).filter(([p, i]) => !living.has(p.id) && test(p, i)).map(([p]) => nameOf(p));
  const retitled = !!config.title && ((shows !== 'names' && titles.includes('title')) || (!typed && !!marks && !had.has(titleMark(config.title))));
  return {
    safe, shows, keeper, retitled, named: named && shows !== 'names',
    nameless: !!marks,
    tidied: namesWho((_, i) => wordsOf(people[i]) !== wordsOf(safe.people[i]) || factsOf(people[i], living) !== factsOf(safe.people[i], living)),
    unchecked: namesWho((p, i) => wordsIn(p).length > wordsIn(people[i]).length),
    title: retitled ? '' : config.title,
    before: people,
    living: new Set([...living].map(i => renamed[i] || i))
  };
}

/**
 * Exports a Living Tree object as privacy-safe UTF-8 GEDCOM 5.5.1. Honors config.shows.
 * @param {any} raw @param {{title?: string, memories?: any[], cut?: boolean, typed?: boolean}} [options]
 */
export const toGedcom = (raw, options) => exportGedcom(raw, options).ged;

/**
 * The same, and it tells more: {ged, living: how many may be living, tidied: names of those whose words had something private taken out,
 * unchecked: names of those whose words were left out, because this tree no longer knows the names of the living, memories: how many of them were left out for that, title: safe to use as the name of the file}.
 * named: the words may still hold a first name of somebody living.
 * retitled: the title may name somebody living, so another one is in the file.
 * cut: the memories were written where only a part of the names of the living is shown, so they cannot be checked. typed: the title was given for this file just now.
 * @param {any} raw @param {{title?: string, memories?: any[], cut?: boolean, typed?: boolean}} [options]
 */
export function exportGedcom(raw, {title, memories = [], cut = false, typed = false} = {}) {
  const {safe, shows, keeper, nameless, tidied, unchecked, retitled, named, title: safeTitle, living, before} = cleaned(raw, {title, typed});
  const treeTitle = safeTitle || 'The Living Tree';
  const people = safe.people;
  const byId = new Map(people.map(p => [p.id, p]));
  const isLiving = id => living.has(id);

  // Plain sequential xrefs with zero PII.
  const indiXref = new Map();
  people.forEach((p, i) => indiXref.set(p.id, `@I${i + 1}@`));

  // Reconstruct deduplicated FAM records from spouses and parents.
  const famMap = new Map();
  const ensureFam = (key, pair) => {
    let f = famMap.get(key);
    if (!f) {
      f = {key, pair, husb: null, wife: null, kids: [], kidIds: new Set(), married: '', place: '', wed: undefined, ended: false};
      famMap.set(key, f);
    }
    return f;
  };

  for (const p of people) {
    for (const s of p.spouses || []) {
      if (!s || !byId.has(s.id) || s.id === p.id) continue;
      const pair = [p.id, s.id].sort();
      const fam = ensureFam(pair.join('|'), pair);
      if (!isLiving(pair[0]) && !isLiving(pair[1])) {
        if (!fam.married && s.married) fam.married = squash(s.married);
        if (!fam.place && s.place) fam.place = squash(s.place);
        if (s.ended === true) fam.ended = true;
        if (s.wed === true) fam.wed = true;
        else if (s.wed === false && fam.wed !== true) fam.wed = false;
      }
    }
  }

  const orderOf = new Map(people.map((p, i) => [p, before[i].order])); // protect() lets go of it for the living. It says only who comes first
  for (const p of people) {
    const ps = [...new Set((p.parents || []).filter(i => byId.has(i) && i !== p.id))].slice(0, 2);
    if (!ps.length) continue;
    const pair = ps.length === 2 ? [...ps].sort() : [ps[0]];
    const key = ps.length === 2 ? pair.join('|') : `${ps[0]}|`;
    const fam = ensureFam(key, pair);
    if (!fam.kidIds.has(p.id)) {
      fam.kidIds.add(p.id);
      fam.kids.push({id: p.id, order: orderOf.get(p), birth: p.birth, living: isLiving(p.id), via: p.via});
    }
  }

  const fams = [...famMap.values()];
  const famsOf = new Map(people.map(p => [p.id, []]));
  const famcOf = new Map(people.map(p => [p.id, []]));
  fams.forEach((fam, i) => {
    fam.xref = `@F${i + 1}@`;
    if (fam.pair.length === 2) {
      const [a, b] = fam.pair;
      const sexA = byId.get(a)?.sex, sexB = byId.get(b)?.sex;
      if (sexA === 'M' && sexB !== 'M') { fam.husb = a; fam.wife = b; }
      else if (sexB === 'M' && sexA !== 'M') { fam.husb = b; fam.wife = a; }
      else if (sexA === 'F' && sexB !== 'F') { fam.husb = b; fam.wife = a; }
      else if (sexB === 'F' && sexA !== 'F') { fam.husb = a; fam.wife = b; }
      else { fam.husb = a; fam.wife = b; }
    } else if (fam.pair.length === 1) {
      const [a] = fam.pair;
      if (byId.get(a)?.sex === 'F') fam.wife = a;
      else fam.husb = a;
    }
    if (fam.husb) famsOf.get(fam.husb).push(fam.xref);
    if (fam.wife) famsOf.get(fam.wife).push(fam.xref);
    fam.kids.sort((a, b) => (a.order ?? 99) - (b.order ?? 99) || sortYear(a.birth) - sortYear(b.birth));
    for (const k of fam.kids) famcOf.get(k.id).push(fam.xref);
  });

  // Deduplicated SOUR and NOTE records.
  const sourMap = new Map(), sours = [];
  const noteMap = new Map(), notes = [];
  const addSour = (sTitle, sUrl) => {
    const t = squash(sTitle), u = safeUrl(sUrl);
    if (!t && !u) return '';
    const key = `${t}\0${u}`;
    let xref = sourMap.get(key);
    if (!xref) {
      xref = `@S${sours.length + 1}@`;
      sourMap.set(key, xref);
      sours.push({xref, title: t, url: u});
    }
    return xref;
  };
  const addNote = text => {
    const t = String(text ?? '').replace(/\r\n|\r/g, '\n').trim();
    if (!t) return '';
    let xref = noteMap.get(t);
    if (!xref) {
      xref = `@N${notes.length + 1}@`;
      noteMap.set(t, xref);
      notes.push({xref, text: t});
    }
    return xref;
  };

  // Group hosted family memories by deceased target person only.
  const memByPerson = new Map();
  let left = 0; const touched = new Set(tidied);
  for (const m of Array.isArray(memories) ? memories : []) {
    if (!m || typeof m !== 'object') continue;
    if (m.state !== undefined && m.state !== 'shown') continue;
    const kind = m.note?.kind ?? m.kind ?? 'memory';
    if (kind !== 'memory') continue;
    const target = m.person || m.note?.person;
    if (!target || !byId.has(target) || isLiving(target)) continue;
    if (nameless || cut) { left++; continue; }
    const whole = String(m.note?.text ?? m.text ?? '').replace(/\r\n|\r/g, '\n').trim(), body = keeper.tell(target, whole).trim();
    if (!body) { if (whole) left++; continue; }
    if (squash(body) !== squash(whole)) touched.add(nameOf(byId.get(target)));
    const by = writer(squash(m.by ?? m.note?.by ?? ''), shows);
    const when = formatMemoryDate(m.at);
    const head = `Memory${by ? ' from ' + by : ''}${when ? ' (' + when + ')' : ''}: `;
    const told = memByPerson.get(target);
    if (told) told.push(head + body);
    else memByPerson.set(target, [head + body]);
  }

  // Emit GEDCOM 5.5.1 lines.
  const out = [];
  out.push('0 HEAD');
  out.push('1 SOUR LIVING_TREE');
  emitLine(out, 2, 'NAME', 'The Living Tree');
  emitLine(out, 2, 'VERS', VERSION);
  emitLine(out, 2, '_TREE', treeTitle);
  out.push('1 SUBM @U1@');
  out.push('1 GEDC');
  out.push('2 VERS 5.5.1');
  out.push('2 FORM LINEAGE-LINKED');
  out.push('1 CHAR UTF-8');
  out.push(`1 DATE ${todayGedcom()}`);
  emitLine(out, 1, 'FILE', safeFile(treeTitle));
  const heartFirst = Array.isArray(safe.config?.heart) ? safe.config.heart[0] : '';
  if (heartFirst && indiXref.has(heartFirst)) out.push(`1 _ROOT ${indiXref.get(heartFirst)}`);

  // 5.5.1 asks for a submitter. Nobody's name is known here, so it is the app itself.
  out.push('0 @U1@ SUBM');
  emitLine(out, 1, 'NAME', 'The Living Tree');

  for (const p of people) {
    const xref = indiXref.get(p.id);
    const alive = isLiving(p.id);
    out.push(`0 ${xref} INDI`);
    const nm = splitName(p.name, p.familyFirst === true);
    emitLine(out, 1, 'NAME', nm.value);
    if (nm.given) emitLine(out, 2, 'GIVN', nm.given);
    if (nm.surname) emitLine(out, 2, 'SURN', nm.surname);
    if (nm.suffix) emitLine(out, 2, 'NSFX', nm.suffix);
    out.push(`1 SEX ${p.sex === 'M' || p.sex === 'F' ? p.sex : 'U'}`);

    if (!alive) {
      const bDate = toGedcomDate(p.birth), bPlace = squash(p.birthPlace);
      if (bDate || bPlace) {
        out.push('1 BIRT');
        if (bDate) emitLine(out, 2, 'DATE', bDate);
        if (bPlace) emitLine(out, 2, 'PLAC', bPlace);
      }

      const dDate = toGedcomDate(p.death), dPlace = squash(p.deathPlace);
      if (dDate || dPlace) {
        out.push('1 DEAT');
        if (dDate) emitLine(out, 2, 'DATE', dDate);
        if (dPlace) emitLine(out, 2, 'PLAC', dPlace);
      } else {
        out.push('1 DEAT Y');
      }

      const bur = splitBurial(p.burial);
      if (bur.date || bur.place) {
        out.push('1 BURI');
        if (bur.date) emitLine(out, 2, 'DATE', bur.date);
        if (bur.place) emitLine(out, 2, 'PLAC', bur.place);
      }

      const bioXref = addNote(p.bio);
      if (bioXref) out.push(`1 NOTE ${bioXref}`);

      if (p.notable && typeof p.notable === 'object' && !Array.isArray(p.notable)) {
        const nUrls = [];
        const addNUrl = (rawUrl, rawLabel) => {
          const u = safeUrl(rawUrl);
          if (!u || MAILBOX.test(decoded(u)) || nUrls.some(x => x.url === u)) return;
          nUrls.push({url: u, label: squash(rawLabel)});
        };
        addNUrl(p.notable.url, p.notable.label);
        for (const lk of Array.isArray(p.notable.links) ? p.notable.links : []) {
          if (lk && typeof lk === 'object') addNUrl(lk.url, lk.label);
        }
        const nSummary = String(p.notable.summary ?? '').replace(/\r\n|\r/g, '\n').trim();
        const noteLines = [nSummary ? `Notable person: ${nSummary}` : 'Notable person'];
        for (const lk of nUrls) noteLines.push(lk.label ? `${lk.label}: ${lk.url}` : lk.url);
        const nXref = addNote(noteLines.join('\n'));
        if (nXref) out.push(`1 NOTE ${nXref}`);
        for (const lk of nUrls) {
          const sXref = addSour(lk.label || 'Notable person reference', lk.url);
          if (sXref) out.push(`1 SOUR ${sXref}`);
        }
      }

      for (const c of Array.isArray(p.conflicts) ? p.conflicts : []) {
        const text = squash(c);
        if (!text) continue;
        const cXref = addNote(/^Conflict:\s/i.test(text) ? text : `Conflict: ${text}`);
        if (cXref) out.push(`1 NOTE ${cXref}`);
      }

      for (const mem of memByPerson.get(p.id) || []) {
        const mXref = addNote(mem);
        if (mXref) out.push(`1 NOTE ${mXref}`);
      }

      for (const s of Array.isArray(p.sources) ? p.sources : []) {
        const sXref = addSour(s?.title, s?.url);
        if (sXref) out.push(`1 SOUR ${sXref}`);
      }
    }

    for (const fx of famsOf.get(p.id)) out.push(`1 FAMS ${fx}`);
    for (const fx of famcOf.get(p.id)) out.push(`1 FAMC ${fx}`);
  }

  for (const fam of fams) {
    out.push(`0 ${fam.xref} FAM`);
    if (fam.husb) out.push(`1 HUSB ${indiXref.get(fam.husb)}`);
    if (fam.wife) out.push(`1 WIFE ${indiXref.get(fam.wife)}`);
    for (const k of fam.kids) {
      out.push(`1 CHIL ${indiXref.get(k.id)}`);
      if (!k.living && k.via) {
        if (fam.husb && !isLiving(fam.husb) && VIA_LABEL[k.via[fam.husb]]) {
          out.push(`2 _FREL ${VIA_LABEL[k.via[fam.husb]]}`);
        }
        if (fam.wife && !isLiving(fam.wife) && VIA_LABEL[k.via[fam.wife]]) {
          out.push(`2 _MREL ${VIA_LABEL[k.via[fam.wife]]}`);
        }
      }
    }
    if (fam.husb && fam.wife && !isLiving(fam.husb) && !isLiving(fam.wife)) {
      if (fam.married || fam.place) {
        out.push('1 MARR');
        if (fam.married) emitLine(out, 2, 'DATE', toGedcomDate(fam.married));
        if (fam.place) emitLine(out, 2, 'PLAC', fam.place);
      } else if (fam.wed === true) {
        out.push('1 MARR Y');
      } else if (fam.wed === false) {
        out.push('1 EVEN', '2 TYPE Not married'); // 5.5.1 has no tag for this. NO MARR came with version 7
      }
      if (fam.ended) out.push('1 DIV Y');
    }
  }

  for (const s of sours) {
    out.push(`0 ${s.xref} SOUR`);
    if (s.title) emitLine(out, 1, 'TITL', s.title);
    if (s.url) emitLine(out, 1, 'PUBL', s.url); // a source has no WWW in 5.5.1
  }

  for (const n of notes) {
    emitMultiline(out, 0, `${n.xref} NOTE`, n.text);
  }

  out.push('0 TRLR');
  return {ged: out.join('\r\n') + '\r\n', living: living.size, tidied: [...touched], unchecked, memories: left, title: treeTitle, retitled, named};
}

/** What to tell whoever saves the file, or ''. @param {{tidied: string[], unchecked: string[], memories: number, retitled: boolean, named?: boolean}} result */
export const leftOut = ({tidied, unchecked, memories, retitled, named}) => [
  named && 'Some words may still name someone living. Please read the file before you share it.',
  (unchecked.length || memories) && 'Some stories, sources or memories are not in the file. They may speak of someone living.',
  retitled && 'The title of the tree is not in the file, as it may name someone living.',
  tidied.length && 'Something private was taken out of the words about ' + tidied.slice(0, 5).join(', ') + (tidied.length > 5 ? ' and ' + (tidied.length - 5) + ' more' : '') + '.'
].filter(Boolean).join(' ');
