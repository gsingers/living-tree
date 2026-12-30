// Turns a tree.json file into a privacy-safe UTF-8 GEDCOM 5.5.1 file.
// Usage: node scripts/export.mjs tree.json [out.ged] [--title "Name"] [--again]
import fs from 'node:fs';
import path from 'node:path';
import {parseArgs} from 'node:util';
import {readTree} from '../src/import/open.js';
import {exportGedcom} from '../src/export/gedcom.js';

const HELP = `Usage: node scripts/export.mjs tree.json [out.ged]

  tree.json             the Living Tree JSON file to export
  out.ged               where to write. The default is beside tree.json, with a .ged ending

  --title "Name"        override the tree title written in the GEDCOM header
  --again               write over an out.ged that is already there`;

const stop = m => { console.error(m); process.exit(1); };
let args;
try {
  args = parseArgs({
    allowPositionals: true,
    options: {title: {type: 'string'}, again: {type: 'boolean'}, help: {type: 'boolean', short: 'h'}}
  });
} catch (e) {
  stop(e.message + '\n\n' + HELP);
}

const {values: o, positionals: [from, toArg]} = args;
if (o.help) { console.log(HELP); process.exit(0); }
if (!from) stop(HELP);
if (!fs.existsSync(from)) stop('There is no file called ' + from);

const to = toArg || path.join(path.dirname(from), path.basename(from, path.extname(from)) + '.ged');
if (path.resolve(from) === path.resolve(to)) stop('Please write to a different file than the one you read.');
if (fs.existsSync(to) && !o.again) stop(to + ' is already there. Choose another name, or add --again to write over it.');

let parsed;
try {
  parsed = JSON.parse(fs.readFileSync(from, 'utf8'));
} catch (e) {
  stop('Could not read JSON from ' + from + ': ' + e.message);
}

let tree;
try {
  tree = readTree(parsed);
} catch (e) {
  stop(e.code === 'empty' ? 'The file opened, but there is nobody in it.' : 'This does not look like a Living Tree JSON file.');
}

const title = o.title || tree.config?.title || 'The Living Tree';
const {ged, living, tidied, unchecked, retitled, named} = exportGedcom(tree, {title, typed: !!o.title});
const famCount = (ged.match(/^0 @F\d+@ FAM\r?$/gm) || []).length;

fs.mkdirSync(path.dirname(path.resolve(to)), {recursive: true});
fs.writeFileSync(to, ged, 'utf8');
console.log(
  tree.people.length + (tree.people.length === 1 ? ' person' : ' people') +
  ' in ' + famCount + (famCount === 1 ? ' family' : ' families') +
  ' written to ' + to + '. ' +
  living + ' of them may be living, so only their names and family links are in it.'
);
if (unchecked.length) console.log('This tree does not have the full names of the living, so nobody can tell whether other words speak of them. The stories and sources of ' + unchecked.length + (unchecked.length === 1 ? ' person' : ' people') + ' were left out.');
if (named) console.log('Some words may still name somebody living.');
if (retitled) console.log('The title may name somebody living, so another one is in the file.');
if (tidied.length) console.log('Something private was taken out of the words about: ' + tidied.slice(0, 12).join(', ') + (tidied.length > 12 ? ' and ' + (tidied.length - 12) + ' more' : '') + '.');
if (living || tidied.length) console.log('A computer can miss things. Please read the file before you share it.');
