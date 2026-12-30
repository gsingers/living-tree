// What visitors add to a finished tree: people and notes. How they are kept, brought together, and hung on a tree that has changed since. Pure.
const list = v => Array.isArray(v) ? v : [], own = (o, k) => o && Object.hasOwn(o, k) ? o[k] : undefined;
export const hash = s => { let a = 0x811c9dc5, b = 5381; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 16777619); b = Math.imul(b, 33) + c | 0; } return (a >>> 0).toString(36) + (b >>> 0).toString(36); };
const some = (n, base) => { let s = ''; for (let i = 0; i < n; i++) s += (Math.random() * base | 0).toString(36); return s; };
// Ids are never made from a name, and never used twice, so an old copy can never point at the wrong person.
export const addedId = () => 'added-' + some(14, 36), personId = (start = 'p') => start + (1 + Math.random() * 8 | 0) + some(11, 10);
const HIDDEN = /[\p{Bidi_Control}\p{Noncharacter_Code_Point}]/gu;
const stripLine = (s, n) => String(s || '').replace(/\r\n?/g, '\n').replace(/\p{Cc}/gu, ' ').replace(HIDDEN, '').replace(/\s+/g, ' ').trim().slice(0, n);
const stripText = (s, n) => String(s || '').replace(/\r\n?/g, '\n').replace(/[^\P{Cc}\n]/gu, ' ').replace(HIDDEN, '').slice(0, n);
export const cleanAdded = r => {
  if (!r || typeof r !== 'object' || typeof r.id !== 'string' || !/^added-[a-z0-9-]{1,90}$/.test(r.id) || typeof r.name !== 'string') return null;
  const name = stripLine(r.name, 80); if (!name) return null;
  return {id: r.id, name, sex: ['M', 'F', 'U'].includes(r.sex) ? r.sex : 'U', parents: list(r.parents).filter(x => typeof x === 'string').slice(0, 2), spouses: list(r.spouses).map(s => ({id: s?.id})).filter(s => typeof s.id === 'string').slice(0, 6)};
};
export const cleanNote = n => {
  if (!n || typeof n.id !== 'string' || typeof n.text !== 'string' || typeof n.from !== 'string') return null;
  const id = stripLine(n.id, 40); if (!id) return null;
  return {id, from: stripLine(n.from, 60), text: stripText(n.text, 2000), date: stripLine(n.date || '', 40)};
};
export const readAdded = s => { let d = s; if (typeof s === 'string') try { d = JSON.parse(s || 'null'); } catch { d = null; } return {notes: list(d?.notes).map(cleanNote).filter(Boolean), people: list(d?.people).map(cleanAdded).filter(Boolean), gone: list(d?.gone).filter(x => typeof x === 'string')}; };

// Was this one taken out? A page writes only hashes of the notes that were left out of it, so an id never says anything about anybody
export const takenOut = gone => { const g = new Set(gone); return id => g.has(id) || g.has(hash(id)); };
// Two lists become one. What was taken out in either of them stays out.
export function mergeAdded(a, b) {
  const gone = [...new Set([...a.gone, ...b.gone])], out = takenOut(gone), byId = (...l) => [...new Map(l.flat().filter(x => !out(x.id)).map(x => [x.id, x])).values()];
  return {gone, notes: byId(a.notes, b.notes), people: byId(a.people, b.people).map(r => ({...r, parents: r.parents.filter(i => !out(i)), spouses: r.spouses.filter(s => !out(s.id))}))};
}
// What a browser keeps for one tree. Pages of version 1.0.0 write their whole drawer over, and drop whoever they cannot place. So their drawer is only read, and never trusted to hold everyone
export const drawers = (old, now) => mergeAdded(readAdded(old), readAdded(now));

// The drawer of one tree in this browser. storage: a function that gives localStorage, which may throw. path: the address of a page on a website, or '' for a file.
// The address became part of the name later. What was kept without it is brought over once, for everyone who opened the tree before. It is only read, so other pages still find it.
// Whoever is taken out of it is written down beside it, so they do not come back at another address of the same tree.
export function openDrawer(storage, name, path) {
  const keys = id => ['living-tree.added.v2.' + id, 'living-tree.added.v3.' + id], [old, now] = keys(hash(path ? name + '\npath ' + path : name)), [oldPlain, plain] = keys(hash(name)), out = 'living-tree.removed.v1.' + hash(name);
  const hasId = /^id /.test(name); // without an id, another family's tree may have the same name, and must not see these
  const moved = s => { try { return JSON.parse(s)?.moved === 1; } catch { return false; } };
  const before = s => !hasId ? readAdded('') : drawers(s.getItem(oldPlain), s.getItem(plain));
  const tell = (s, gone) => { // only about who is in the old drawer. Nothing else is told to other addresses
    if (!gone.length) return; const was = before(s), ids = new Set([...[...was.people, ...was.notes].map(x => x.id), ...was.gone]), had = readAdded(s.getItem(out)).gone, all = [...new Set([...had, ...gone.filter(i => ids.has(i))])];
    if (all.length > had.length) s.setItem(out, JSON.stringify({v: 1, gone: all}));
  };
  return {
    // inside: people whom the page itself holds.
    // saving: what the page shows is about to be written, so what was taken out at another address waits until the page is opened again
    read({saving = false, inside = []} = {}) {
      const s = storage(), here = s.getItem(now), mine = drawers(s.getItem(old), here); if (!path) return mine;
      try { tell(s, mine.gone); } catch { /* full, or read only */ }
      const first = before(s), was = first.people, taken = [...new Set([...readAdded(s.getItem(out)).gone, ...first.gone])], away = new Set(taken), shared = new Set(was.map(p => p.id)), all = [...was, ...mine.people, ...inside], ends = p => [...p.parents, ...p.spouses.map(x => x.id)], beside = new Set(all.filter(p => !away.has(p.id) && (!shared.has(p.id) || ends(p).every(i => away.has(i)))).flatMap(ends)); // of those who came from the old drawer, only who would have nobody left
      for (const i of beside) for (const p of all) if (p.id === i) for (const e of ends(p)) beside.add(e); // and whoever these stand beside, up to the tree
      const gone = saving ? [] : taken.filter(i => !beside.has(i)); // whoever was added here beside them would lose their place
      return mergeAdded(moved(here) ? mine : mergeAdded({...first, gone: []}, mine), {people: [], notes: [], gone});
    },
    write(d) { const s = storage(); s.setItem(now, JSON.stringify({v: 1, ...(path && {moved: 1}), ...d})); if (path) tell(s, list(d.gone)); }
  };
}

// Finds the place of each added person in this tree. has(id): is this person in the file. settled: what the owner did with people added before.
// Gives {placed: parents before children, waiting: who has nobody to stand beside here}. A link is never moved to somebody else.
export function place(people, has, settled = {}) {
  const now = i => own(settled, hash(i)), here = new Set(), is = i => has(i) || here.has(i), placed = []; let wait = people.filter(r => !has(r.id) && now(r.id) === undefined), moved = true;
  const to = i => is(i) ? i : now(i) ?? i; // an empty one was taken out by the owner
  while (wait.length && moved) {
    moved = false; const next = [];
    for (const r of wait) {
      if (here.has(r.id)) continue; const parents = [...new Set(r.parents.map(to))].filter(i => i && i !== r.id), spouses = r.spouses.map(s => ({id: to(s.id)})).filter(s => s.id && s.id !== r.id), need = [...parents, ...spouses.map(s => s.id)], alone = !r.parents.length && !r.spouses.length;
      if (need.every(is) && (need.length || (alone && people.some(o => o.parents.includes(r.id) || o.spouses.some(s => s.id === r.id))))) { here.add(r.id); placed.push({...r, parents, spouses}); moved = true; } else next.push(r);
    }
    wait = next;
  }
  // a few who only hold on to each other have no place on the tree either
  const ends = r => [...r.parents, ...r.spouses.map(s => s.id)], safe = new Set(); for (moved = true; moved;) { moved = false; for (const r of placed) { const e = ends(r); if (!safe.has(r.id) ? e.some(i => has(i) || safe.has(i)) : e.some(i => here.has(i) && !safe.has(i))) { for (const i of [r.id, ...e]) if (here.has(i)) safe.add(i); moved = true; } } }
  return {placed: placed.filter(r => safe.has(r.id)), waiting: [...wait, ...people.filter(r => here.has(r.id) && !safe.has(r.id))]};
}
