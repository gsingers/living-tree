// People added by the family. Kept on this device, and inside any saved copy of the page.
// This runs while the page loads, before the tree is drawn, so added people grow with everyone else.
import {PEOPLE, BY_ID, CONFIG, addPerson, everyone} from '../data.js';
import {openFamily, SHOWS, family, items} from '../family/state.js';
import {exportGedcom} from '../export/gedcom.js';
import {livingName} from '../import/privacy.js';
import {hash, addedId, cleanAdded, cleanNote, readAdded, mergeAdded, openDrawer, place} from '../import/added.js';

// Each tree has its own drawer, so people added to one family never turn up in another.
// On a website the address of the page is part of its name. What was kept before that is still found: see openDrawer.
const PATH_SCOPE = typeof location !== 'undefined' && /^https?:$/i.test(location.protocol) && !globalThis.livingTreeHost ? location.pathname : '';
const DRAWER = openDrawer(() => localStorage, CONFIG.id ? 'id ' + CONFIG.id : 'people ' + PEOPLE.map(p => p.id).sort().join('\n'), PATH_SCOPE), TAG = 'ui-added-people', DATA = 'tree-data';
const shown = r => ({...r, name: livingName({name: r.name}, SHOWS)});
const json = v => JSON.stringify(v).replace(/</g, '\\' + 'u003c'), esc = s => String(s).replace(/[&<>"]/g, c => '&#' + c.charCodeAt(0) + ';'); // so no name can ever close a tag

export let remembers = true; // false when this browser will not keep things
let mine = {people: [], gone: [], notes: []}, records = [], capsule = [], lost = [], shut = []; // shut: notes the owner left out of this very page. An older page of the same tree still has them
const first = new Map(); // each record as it was written. An older copy of this tree may still need its links

function skeleton() { // the page as it was sent, with the big script left out until it is needed
  try {
    const c = document.documentElement.cloneNode(true); c.querySelector('#' + TAG)?.remove(); const b = c.querySelector('#boot'); if (b?.dataset.say) b.innerHTML = b.dataset.say; // a phone's file preview runs nothing, and shows only these words
    const live = [...document.scripts].filter(s => s.id !== TAG), copy = [...c.querySelectorAll('script')];
    if (live.length !== copy.length) return null;
    copy.forEach((s, i) => { s.textContent = '@@' + i + '@@'; });
    return {html: '<!doctype html>' + c.outerHTML, main: live};
  } catch { return null; }
}
const page = skeleton();

(function load() {
  try { mine = DRAWER.read(); } catch { remembers = false; }
  const inside = readAdded(document.getElementById(TAG)?.textContent), all = mergeAdded(inside, mine), {placed, waiting} = place(all.people, i => BY_ID.has(i), CONFIG.settled);
  for (const r of all.people) first.set(r.id, shown(r)); for (const r of placed) put(r); lost = waiting; capsule = all.notes; shut = inside.gone;
})();
openFamily(); // what the family added on a website is laid over all of this, and is never kept here or in a saved copy
function put(r) { const q = shown(r); records.push(q); if (!first.has(q.id)) first.set(q.id, q); return addPerson({...q, parents: [...q.parents], spouses: q.spouses.map(s => ({...s}))}); }
// The same tree may be open in another tab, or in an older copy, so what is in the drawer now is read again and never written over.
function keep() {
  try { const now = DRAWER.read(); mine = mergeAdded(now, {people: records.map(r => first.get(r.id) || r), gone: mine.gone, notes: capsule}); DRAWER.write(mine); remembers = true; } catch { remembers = false; }
  return remembers;
}

// The time capsule: notes to family not born yet.
export const notes = () => capsule.slice();
export function addNote(from, text) { const n = cleanNote({id: 'note-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), from, text, date: new Date().toLocaleDateString('en-US', {year: 'numeric', month: 'long', day: 'numeric'})}); if (n) capsule.push(n); return keep(); }
export function dropNote(id) { capsule = capsule.filter(n => n.id !== id); mine.gone.push(id); return keep(); }

export const added = () => records.slice(), waiting = () => lost.slice(), gone = () => [...mine.gone.map(i => /^added-/.test(i) ? i : hash(i)), ...shut]; // waiting: kept on this device, but there is nobody in this copy for them to stand beside
export function newId() { let id; do id = addedId(); while (BY_ID.has(id)); return id; }
export function create(list) { const out = list.map(cleanAdded).filter(Boolean).map(put); keep(); return out; }
export function alsoGoes(id) { // who would lose their only way back to the tree
  const left = records.filter(r => r.id !== id), mineIds = new Set(records.map(r => r.id)), ok = new Set(); let moved = true;
  const ends = r => [...r.parents, ...r.spouses.map(s => s.id)];
  while (moved) { moved = false; for (const r of left) if (!ok.has(r.id) && (ends(r).some(i => !mineIds.has(i) || ok.has(i)) || left.some(o => ok.has(o.id) && ends(o).includes(r.id)))) { ok.add(r.id); moved = true; } }
  return left.filter(r => !ok.has(r.id)).map(r => r.id);
}
export function remove(id) {
  const out = new Set([id, ...alsoGoes(id)]); mine.gone = [...new Set([...mine.gone, ...out])];
  for (const r of records) if (!out.has(r.id)) { const f = first.get(r.id); first.set(r.id, {...f, parents: f.parents.filter(i => !out.has(i)), spouses: f.spouses.filter(s => !out.has(s.id))}); }
  records = records.filter(r => !out.has(r.id)).map(r => ({...r, parents: r.parents.filter(i => !out.has(i)), spouses: r.spouses.filter(s => !out.has(s.id))}));
  return keep();
}
function assemble(tag, title, raw) {
  if (!page) return null; let first = true;
  return page.html.replace(/<title>[^<]*<\/title>/, () => '<title>' + esc(title) + '</title>').replace(/(<script\b[^>]*>)@@(\d+)@@(<\/script>)/g, (m, a, n, z) => { const t = (first ? tag : '') + a + (raw && page.main[n].id === DATA ? json(raw) : page.main[n].textContent) + z; first = false; return t; });
}
const tagOf = d => '<script type="application/json" id="' + TAG + '">' + json({v: 1, ...d}) + '<' + '/script>';
export const copyHTML = () => assemble(tagOf({people: records, notes: capsule, ...(shut.length && {gone: shut})}), CONFIG.title); // this same page, with the added people inside it
export function buildPage(raw, notes = raw?.notes) { // this same page, holding another family. Notes for the time capsule go where visitors' notes go
  const {notes: _, gone, ...tree} = raw || {}, tag = readAdded({notes, gone}); return assemble(tag.notes.length || tag.gone.length ? tagOf({people: [], notes: tag.notes, ...(tag.gone.length && {gone: tag.gone})}) : '', raw?.config?.title || 'The Living Tree', tree);
}
export const fileName = (title = CONFIG.title, more = '') => (String(title || '').replace(/[\\/:*?"<>|\p{C}]/gu, ' ').replace(/\s+/g, ' ').replace(/^[ .]+|[ .]+$/g, '').slice(0, 80).trim() || 'The Living Tree') + more + '.html';
export function saveCopy() {
  const html = copyHTML(); if (!html) return false;
  const u = URL.createObjectURL(new Blob([html], {type: 'text/html'})), a = document.createElement('a');
  a.href = u; a.download = fileName(CONFIG.title, ', family copy'); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); return true;
}
export function saveGedcom() {
  const memories = family.on ? items().filter(i => i.state === 'shown' && i.note.kind === 'memory') : [];
  const {ged, unchecked, memories: left} = exportGedcom({v: 1, config: {...CONFIG}, people: everyone()}, {title: CONFIG.title, memories});
  const u = URL.createObjectURL(new Blob([ged], {type: 'text/plain;charset=utf-8'})), a = document.createElement('a');
  a.href = u; a.download = fileName(CONFIG.title).replace(/\.html$/, '.ged'); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000);
  return unchecked.length || left ? 'Some stories, sources or memories are not in the file. They may speak of someone living whose name is not shown here.' : '';
}
