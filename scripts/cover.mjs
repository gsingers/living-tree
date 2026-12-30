// How much of the code runs in a real browser? npm test never loads what draws and what needs a page, so its own number leaves those files out.
// Builds the example page with readable code, runs the three browser checks on it, and counts the lines that ran, file by file. It fails under the goal, or when a check fails.
// Usage: node scripts/cover.mjs   GOAL=80 is the lowest share of lines, in percent. JOBS is how many browsers run side by side.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const HERE = fileURLToPath(import.meta.url), root = path.join(path.dirname(HERE), '..');
const FILE = /^\/\/ ((?:src|node_modules|sample)\/\S+|\S+:\S+)$/; // the bundler writes this line above each file

// PART=2/6: of everything a check would do, this one does the second of every six
let turn = 0;
const [part, parts] = (process.env.PART || '1/1').split('/').map(Number);
export const myPart = () => turn++ % parts === part - 1;

/** Called by the browser checks for every page they open. Gives what to call before it is closed. Does nothing unless COVER names a folder. */
export async function watch(tab) {
  const folder = process.env.COVER;
  if (!folder) return async () => {};
  await tab.coverage.startJSCoverage({resetOnNavigation: false});
  return async () => {
    const app = (await tab.coverage.stopJSCoverage()).filter(e => e.text.includes('\n// src/main.js\n'));
    for (const {text, ranges} of app) fs.writeFileSync(path.join(folder, crypto.randomUUID() + '.json'), JSON.stringify({text, ranges}));
  };
}

/** The lines of each of our own files in the bundle: Map of file to [{from, ran}]. from: where its first letter stands. */
export function linesByFile(text) {
  const files = new Map();
  let file = '', at = 0;
  for (const line of text.split('\n')) {
    const name = FILE.exec(line)?.[1];
    if (name) file = name;
    else if (file.startsWith('src/') && /[^\s{}()[\];,]/.test(line)) {
      if (!files.has(file)) files.set(file, []);
      files.get(file).push({from: at + line.search(/\S/), ran: false});
    }
    at += line.length + 1;
  }
  return files;
}

export function mark(files, ranges) {
  const sorted = [...ranges].sort((a, b) => a.start - b.start);
  for (const lines of files.values()) {
    let i = 0;
    for (const l of lines) {
      while (i < sorted.length && sorted[i].end <= l.from) i++;
      if (i < sorted.length && sorted[i].start <= l.from) l.ran = true;
    }
  }
}

const HUSH = {stdio: ['ignore', 'pipe', 'pipe']};
function run(args, env, loud = true) {
  return new Promise(done => {
    const child = spawn(process.execPath, args, {cwd: root, env: {...process.env, ...env}, ...HUSH});
    let said = '';
    for (const s of [child.stdout, child.stderr]) s.on('data', d => { said += d; });
    child.on('close', code => { if (loud || code) process.stdout.write(said); done(code === 0); });
  });
}

/** The files that npm test loads. They have a goal of their own, in "npm run test:cover", and that is also where a failing test counts: here a test with a time limit may be too slow. */
async function testedFiles(dir) {
  const out = path.join(dir, 'tests.lcov');
  const fine = await run(['--test', '--experimental-test-coverage', '--test-reporter=lcov', '--test-reporter-destination=' + out, '--test-reporter=spec', '--test-reporter-destination=stdout'], {}, false);
  if (!fine) console.error('A test failed here. See above. "npm test" decides about that, so the browser checks go on.');
  const text = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : '';
  return new Set([...text.matchAll(/^SF:(.+)$/gm)].map(m => path.relative(root, path.resolve(root, m[1])).split(path.sep).join('/')));
}

// The longest checks first, each cut into parts that do not need each other
const CHECKS = [['check-maker.mjs', 10], ['check-family.mjs', 19], ['check-page.mjs', 7]];
const share = rows => { const all = rows.reduce((n, r) => n + r.all, 0); return all ? 100 * rows.reduce((n, r) => n + r.ran, 0) / all : 0; };

async function main() {
  const goal = Number(process.env.GOAL || 80), cores = os.availableParallelism(), jobs = Number(process.env.JOBS) || Math.min(12, Math.max(1, Math.floor(cores * 2 / 3)));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'living-tree-cover-')), page = path.join(dir, 'page.html'), COVER = path.join(dir, 'ran');
  try {
    fs.mkdirSync(COVER);
    if (!await run(['scripts/build.mjs', 'sample/tree.json', page], {READABLE: '1'})) return 1;
    const tested = await testedFiles(dir);
    if (!tested.size) { console.error('npm test did not tell which files it loads, so nothing was counted.'); return 1; }

    const todo = CHECKS.flatMap(([script, n]) => Array.from({length: n}, (_, i) => () => run(['scripts/' + script, page], {PART: (i + 1) + '/' + n, COVER})));
    let fine = true;
    await Promise.all(Array.from({length: jobs}, async () => { while (todo.length) if (!await todo.shift()()) fine = false; }));

    let text = '', files = new Map();
    for (const f of fs.readdirSync(COVER)) {
      const seen = JSON.parse(fs.readFileSync(path.join(COVER, f), 'utf8'));
      if (!text) { text = seen.text; files = linesByFile(text); }
      if (seen.text === text) mark(files, seen.ranges);
    }
    const rows = [...files].filter(([name]) => name.endsWith('.js')).map(([name, l]) => ({name, all: l.length, ran: l.filter(x => x.ran).length})).sort((a, b) => a.ran / a.all - b.ran / b.all);
    const only = rows.filter(r => !tested.has(r.name)), reached = share(only);
    console.log('\nWhat npm test never loads, and how much of it ran in the browser:');
    for (const r of only) console.log((100 * r.ran / r.all).toFixed(1).padStart(6) + '%  ' + r.name);
    console.log('\n' + reached.toFixed(1) + '% of the lines in these ' + only.length + ' files. The goal is ' + goal + '%. (All ' + rows.length + ' files, in the browser alone: ' + share(rows).toFixed(1) + '%.)');
    if (!fine) console.error('A browser check failed. See above.');
    return fine && reached >= goal ? 0 : 1;
  } finally { fs.rmSync(dir, {recursive: true, force: true}); }
}
if (process.argv[1] && path.resolve(process.argv[1]) === HERE) process.exit(await main());
