// Opens whatever file a person brings: a GEDCOM file, the zip it came in, a tree.json, or a tree page saved from here. Pure.
import {isZip, unzip, decodeAll} from './bytes.js';
import {parseGedcom, ImportError} from './gedcom.js';
import {breakLoops} from './family.js';
import {plainDate} from './dates.js';
import {cutWords, looksCut, viaIn, settledIn, isRaster} from './privacy.js';
import {readAdded} from './added.js';

const str = (v, n = 400) => typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, n) : '', list = v => Array.isArray(v) ? v : [];
const picture = s => isRaster(s) ? s : '';
// Makes sure a tree file has only what a tree can hold, whoever wrote it.
// more: people whom visitors added. notes: what they wrote for the time capsule. A tree.json may hold notes too
export function readTree(raw, more = null, notes = []) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.people)) throw new ImportError('not-tree'); const people = [], seen = new Set();
  for (const p of [...raw.people, ...list(more).map(q => ({...q, living: true}))]) {
    if (!p || typeof p !== 'object') continue; const id = str(p.id, 160); if (!id || seen.has(id)) continue; seen.add(id);
    people.push({id, name: str(p.name, 200).replace(/\s+/g, ' ').trim() || 'Unknown', sex: ['M', 'F'].includes(p.sex) ? p.sex : 'U', birth: str(p.birth, 100), birthPlace: str(p.birthPlace, 200), death: str(p.death, 100), deathPlace: str(p.deathPlace, 200), burial: str(p.burial, 300), parents: [...new Set(list(p.parents).map(x => str(x, 160)).filter(x => x && x !== id))].slice(0, 2), spouses: list(p.spouses).map(s => ({id: str(s?.id, 160), ...(s?.married && {married: str(s.married, 100)}), ...(s?.place && {place: str(s.place, 200)}), ...(s?.ended === true && {ended: true}), ...(typeof s?.wed === 'boolean' && {wed: s.wed})})).filter(s => s.id && s.id !== id),
      living: typeof p.living === 'boolean' ? p.living : undefined, ...(p.loved === true && {loved: true}), ...(p.familyFirst === true && {familyFirst: true}), ...(p.via && {via: p.via}), ...(Number.isFinite(p.order) && {order: p.order}), bio: str(p.bio, 2e4), confidence: ['high', 'medium', 'low'].includes(p.confidence) ? p.confidence : 'high', sources: list(p.sources).map(s => ({title: str(s?.title, 400), url: str(s?.url, 1000)})).filter(s => s.title || s.url), conflicts: list(p.conflicts).map(c => str(c, 1000)).filter(Boolean), x: {}});
  }
  if (!people.length) throw new ImportError('empty'); for (const p of people) { p.parents = p.parents.filter(i => seen.has(i)); p.spouses = p.spouses.filter(s => seen.has(s.id)); } const loops = breakLoops(people); for (const p of people) { const v = viaIn(p, () => true); delete p.via; Object.assign(p, v); } const c = raw.config && typeof raw.config === 'object' ? raw.config : {};
  const gallery = list(raw.photos?.gallery).map(g => ({...g, id: str(g?.id, 160), src: picture(g?.src), w: +g?.w || 1200, h: +g?.h || 900, caption: str(g?.caption, 1000), people: list(g?.people).map(x => str(x, 160))})).filter(g => g.id && g.src);
  const portraits = Object.fromEntries(Object.entries(raw.photos?.portraits || {}).filter(([i, s]) => seen.has(i) && picture(s))), picIds = new Set(gallery.map(g => g.id));
  const config = {...c, ...(c.settled && {settled: settledIn(c.settled, i => seen.has(i))}), heart: (typeof c.heart === 'string' ? [c.heart] : list(c.heart)).filter(i => seen.has(i)).slice(0, 2)};
  if (config.dedication && typeof config.dedication === 'object' && config.dedication.photo != null) {
    const ref = typeof config.dedication.photo === 'string' ? config.dedication.photo : '';
    if (!ref || (!picIds.has(ref) && !Object.hasOwn(portraits, ref) && !picture(ref))) { const d = {...config.dedication}; delete d.photo; config.dedication = d; }
  }
  if (!cutWords(config, people) && looksCut(people.filter(p => p.living !== false).map(p => p.name), config.shows || 'names')) config.words = [];
  return {kind: 'tree', gone: list(raw.gone).map(i => str(i, 100)).filter(Boolean), people, first: null, title: '', families: 0, problems: loops ? [{text: 'Someone was written down as their own ancestor. That link was left out.', count: loops}] : [], trust: c.made === 1 || c.sample === true,
    config, photos: {portraits, gallery}, book: list(raw.book).filter(b => b && typeof b === 'object'), story: Array.isArray(raw.story?.chapters) ? raw.story : null, journeys: raw.journeys?.journeys ? raw.journeys : null, voice: raw.voice || null, notes: [...new Map([...readAdded({notes: raw.notes}).notes, ...notes].map(n => [n.id, n])).values()]};
}
// A page that shows less than the full names does not hold them either, and older ones do not say so
export const fromPage = raw => ['first', 'living'].includes(raw?.config?.shows) && !raw.config.words && list(raw.people).some(p => p?.living !== false) ? {...raw, config: {...raw.config, words: []}} : raw;
const inside = (html, id) => { const m = new RegExp('<script[^<>]*\\bid="?' + id + '"?[^<>]*>').exec(html); if (!m) return ''; const a = m.index + m[0].length, z = html.indexOf('</' + 'script>', a); return z < 0 ? '' : html.slice(a, z); };
/** @type {[RegExp, string][]} */
const WRONG = [[/\.(ftm|ftmb|ftmm)$/i, 'Family Tree Maker'], [/\.(rmgc|rmtree|rmgb)$/i, 'RootsMagic'], [/\.(fdb)$/i, 'Legacy Family Tree'], [/\.(gramps|gpkg)$/i, 'Gramps'], [/\.(paf|zdb|ftb|mftpkg|reunion\d*|familyfile\d*|aq)$/i, 'your family history program']];
export async function openFile(file, o = {}) {
  if (!file.size) throw new ImportError('blank'); if (file.size > 7e8) throw new ImportError('huge');
  const wrong = WRONG.find(w => w[0].test(file.name || '')); let b = new Uint8Array(await file.arrayBuffer()), name = file.name || '';
  if (isZip(b)) { const z = await unzip(b, undefined, undefined, o).catch(e => { if (o.signal?.aborted) throw new ImportError('stopped'); return null; }); if (!z) throw new ImportError(wrong ? 'program' : 'zip', wrong?.[1]); b = z.bytes; name = z.name; }
  const start = String.fromCharCode(...b.subarray(0, 400)), top = start.replace(/^\W*?(?=[{<\d])/, '').trimStart();
  if (/^%PDF|^\x89PNG|^GIF8|^\xFF\xD8|^RIFF|^....ftyp/s.test(start)) throw new ImportError('picture');
  if (/^{/.test(top) || /\.json$/i.test(name)) { let raw; try { raw = JSON.parse((await decodeAll(b, o)).replace(/^\s+/, '')); } catch (e) { if (o.signal?.aborted) throw new ImportError('stopped'); throw new ImportError('broken-tree'); } return {...readTree(raw), file: name}; }
  if (/^<(!doctype|html|\?xml|!--)/i.test(top)) { const html = await decodeAll(b, o).catch(e => { if (o.signal?.aborted) throw new ImportError('stopped'); throw e; }), data = inside(html, 'tree-data'); if (!data) throw new ImportError(wrong ? 'program' : 'page', wrong?.[1]); let raw; try { raw = JSON.parse(data); } catch { throw new ImportError('broken-tree'); } raw = fromPage(raw); const more = readAdded(inside(html, 'ui-added-people')); return {...readTree(raw, more.people, more.notes), gone: more.gone, file: name}; }
  try { return {kind: 'gedcom', ...await parseGedcom(b, o), file: name}; } catch (e) { if (e.code === 'not-gedcom' && wrong) throw new ImportError('program', wrong[1]); throw e; }
}

// A date typed by hand, in the same words as the rest
export const typedDate = s => plainDate(s);
