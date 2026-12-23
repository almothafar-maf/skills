// lib.mjs: helpers shared by scan.mjs and prune.mjs.
import { spawn } from 'node:child_process';
import { closeSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync, realpathSync,
  rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve, sep } from 'node:path';

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// Runs a command and resolves with its exit code and output; rejects when the code is not in `ok`.
export function run(cmd, args, { cwd, env, input, ok = [0] } = {}) {
  return new Promise((done, reject) => {
    const child = spawn(cmd, args, { cwd, env: { ...process.env, ...env } });
    const out = [];
    const err = [];
    child.stdout.on('data', (chunk) => out.push(chunk));
    child.stderr.on('data', (chunk) => err.push(chunk));
    child.on('error', reject);
    child.on('close', (code) => {
      const result = { code, stdout: Buffer.concat(out).toString(), stderr: Buffer.concat(err).toString() };
      if (ok.includes(code)) done(result);
      else reject(Object.assign(new Error(`${cmd} ${args.join(' ')}: exit ${code}: ${result.stderr.trim().slice(0, 600)}`), result));
    });
    child.stdin.on('error', () => {});
    child.stdin.end(input ?? '');
  });
}

// Git never prompts for credentials here, and read commands such as status leave the index untouched.
const GIT_ENV = { GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C' };
export const git = (args, options = {}) => run('git', args, { ...options, env: { ...GIT_ENV, ...options.env } });
export const gitOut = async (args, options) => (await git(args, options)).stdout.trim();
export const firstLine = (text) => String(text).trim().split('\n')[0].slice(0, 200);

export function real(path) {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}

// Config entries as git prints them with -z: the key, a newline and the value; a key alone is a boolean set to true.
const configEntries = (out) => out.split('\0').filter(Boolean).map((entry) => {
  const newline = entry.indexOf('\n');
  return newline < 0 ? [entry, 'true'] : [entry.slice(0, newline), entry.slice(newline + 1)];
});

// This repository's URL rewrites, credential helpers, HTTP settings and SSH command, for git commands in a scratch
// repository, which fetch. They go in the environment after any entries already there: other users can read a command
// line, and an http.extraHeader can hold a token.
export async function fetchConfig() {
  const out = (await git(['config', '--local', '--includes', '-z', '--get-regexp',
    '^(url|credential|http)\\.|^core\\.sshcommand$'], { ok: [0, 1] })).stdout;
  const first = Number(process.env.GIT_CONFIG_COUNT) || 0;
  const entries = configEntries(out);
  const env = entries.length ? { GIT_CONFIG_COUNT: String(first + entries.length) } : {};
  entries.forEach(([key, value], i) => {
    env[`GIT_CONFIG_KEY_${first + i}`] = key;
    env[`GIT_CONFIG_VALUE_${first + i}`] = value;
  });
  return env;
}

// A bare repository that reads this one's objects through alternates and writes only to itself, so comparisons and
// fetches leave this one as it was. It sits in the git folder, so includeIf "gitdir:" settings, such as an SSH key for
// work repositories, apply to it as they do here, and it holds this one's remote URLs, for includeIf
// "hasconfig:remote.*.url:". A partial clone's settings come too, so it can fetch the file contents such a clone lacks.
// Scratch repositories that killed runs left behind go once a day old.
export async function scratchRepo(common) {
  const parent = join(common, 'prune-branches');
  let path;
  try {
    mkdirSync(parent, { recursive: true });
    for (const name of readdirSync(parent).filter((entry) => entry.startsWith('.scratch-'))) {
      const made = statSync(join(parent, name), { throwIfNoEntry: false })?.mtimeMs ?? Date.now();
      if (Date.now() - made > DAY) rmSync(join(parent, name), { recursive: true, force: true });
    }
    path = mkdtempSync(join(parent, '.scratch-'));
  } catch {
    path = mkdtempSync(join(tmpdir(), 'prune-branches-'));
  }
  // Always named: init.defaultObjectFormat or GIT_DEFAULT_HASH would otherwise pick it, and alternates need this one's.
  const format = await gitOut(['rev-parse', '--show-object-format']).catch(() => 'sha1');
  await git(['init', '-q', '--bare', `--object-format=${format}`, path]);
  writeFileSync(join(path, 'objects', 'info', 'alternates'), `${join(common, 'objects')}\n`);
  const copied = configEntries((await git(['config', '--local', '-z', '--get-regexp',
    '^remote\\..+\\.(url|promisor|partialclonefilter)$|^extensions\\.partialclone$'], { ok: [0, 1] })).stdout);
  for (const [key, value] of copied) await git([`--git-dir=${path}`, 'config', '--add', key, value]);
  // Git reads extensions such as partialClone only in a repository of format version 1.
  if (copied.some(([key]) => key === 'extensions.partialclone')) {
    await git([`--git-dir=${path}`, 'config', 'core.repositoryformatversion', '1']);
  }
  return path;
}

// The worktrees of the repository in the current folder; the first is the main one.
export async function worktrees() {
  const raw = (await git(['worktree', 'list', '--porcelain', '-z'])).stdout;
  const records = [];
  let current = null;
  for (const field of raw.split('\0')) {
    if (field === '') {
      if (current) records.push(current);
      current = null;
      continue;
    }
    const space = field.indexOf(' ');
    const key = space < 0 ? field : field.slice(0, space);
    const value = space < 0 ? true : field.slice(space + 1);
    if (key === 'worktree') current = { path: value };
    else if (current) current[key] = value;
  }
  if (current) records.push(current);
  return records.map((w, i) => ({ path: real(w.path), rawPath: w.path, main: i === 0, bare: Boolean(w.bare),
    sha: w.HEAD, branch: w.branch ? w.branch.replace(/^refs\/heads\//, '') : null, detached: Boolean(w.detached),
    locked: w.locked === undefined ? null : (w.locked === true ? 'locked' : w.locked),
    prunable: w.prunable !== undefined }));
}

// Ignored files that tools make again by themselves. Every other ignored file may hold work or secrets, such as a .env,
// a local database or a key, and a worktree removal deletes it without asking.
const REGENERABLE = /^(\.DS_Store|Thumbs\.db|desktop\.ini|\.eslintcache|.*\.(pyc|pyo|class|o|obj|tsbuildinfo))$/;
// Folders of packages, build output and caches: slow to walk, and tools make them again.
const HEAVY = new Set(['node_modules', 'bower_components', 'vendor', 'Pods', '.venv', 'venv', 'target', 'dist', 'build', 'out',
  '.gradle', '__pycache__', '.next', '.nuxt', '.cache', 'coverage', '.terraform', '.pytest_cache', '.mypy_cache', '.tox', 'bin',
  'obj', '.dart_tool', 'DerivedData', '.parcel-cache', '.turbo', '.svelte-kit', '.angular']);
const WALK_LIMIT = 10_000;

// Whether two files hold the same bytes, read a chunk at a time, so a large one never sits in memory whole. The reads
// are synchronous, so the two buffers serve every call.
const CHUNK = 1 << 20;
const buffers = [Buffer.alloc(CHUNK), Buffer.alloc(CHUNK)];
function sameFile(a, b) {
  const fds = [];
  try {
    const [x, y] = [statSync(a), statSync(b, { throwIfNoEntry: false })];
    if (!y?.isFile() || !x.isFile() || x.size !== y.size) return false;
    if (x.ino === y.ino && x.dev === y.dev) return true;
    fds.push(openSync(a, 'r'), openSync(b, 'r'));
    for (let at = 0; at < x.size;) {
      const n = readSync(fds[0], buffers[0], 0, CHUNK, at);
      if (!n || readSync(fds[1], buffers[1], 0, n, at) !== n || !buffers[0].subarray(0, n).equals(buffers[1].subarray(0, n))) {
        return false;
      }
      at += n;
    }
    return true;
  } catch {
    return false;
  } finally {
    for (const fd of fds) closeSync(fd);
  }
}

// The files under an ignored folder that a removal could lose, without following symlinks or entering HEAVY folders. A
// repository inside counts as its .git, as its commits go with the folder. Past WALK_LIMIT entries in one worktree it
// stops and sets budget.capped.
function ignoredUnder(root, dir, budget) {
  const found = [];
  const queue = [dir];
  while (queue.length) {
    const current = queue.shift();
    let entries;
    try {
      entries = readdirSync(join(root, current), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (--budget.left < 0) {
        budget.capped = true;
        return found;
      }
      const path = join(current, entry.name);
      if (entry.name === '.git') found.push(path);
      else if (entry.isDirectory()) {
        if (!HEAVY.has(entry.name)) queue.push(path);
      } else if (entry.isFile() && !REGENERABLE.test(entry.name)) {
        found.push(path);
      }
    }
  }
  return found;
}

// Whether a worktree has submodules checked out, as `git worktree remove` judges it: its folder in the git folder holds
// their repositories, or a submodule in its index has a .git. Removing it deletes their commits and files, which the
// clean-up cannot check.
async function hasSubmodules(path) {
  const gitDir = await gitOut(['-C', path, 'rev-parse', '--absolute-git-dir']).catch(() => null);
  if (gitDir && statSync(join(gitDir, 'modules'), { throwIfNoEntry: false })?.isDirectory()) return true;
  const staged = (await git(['-C', path, 'ls-files', '--stage', '-z'], { ok: [0, 128] })).stdout;
  return staged.split('\0').some((entry) => entry.startsWith('160000 ')
    && existsSync(join(path, entry.slice(entry.indexOf('\t') + 1), '.git')));
}

// What removing a worktree folder would lose: changed and untracked files, and ignored files with no identical copy in
// the main folder, including those inside ignored folders such as .claude/. `capped` means some ignored folders were too
// big to check in full; `submodules` that it has submodules checked out.
export async function worktreeState(path, mainPath) {
  // Set here, as status.showUntrackedFiles=no makes git refuse --ignored.
  const status = await git(['-C', path, 'status', '--porcelain=v1', '-z', '--ignored=matching', '--untracked-files=normal'],
    { ok: [0, 128] });
  const state = { modified: [], untracked: [], localFiles: [], capped: false, submodules: false,
    error: status.code === 0 ? null : firstLine(status.stderr) };
  const budget = { left: WALK_LIMIT, capped: false };
  const root = `${real(path)}${sep}`;
  const fields = status.stdout.split('\0');
  for (let i = 0; i < fields.length; i++) {
    const entry = fields[i];
    if (!entry) continue;
    const file = entry.slice(3);
    if (entry.startsWith('!!')) {
      let candidates = [];
      if (file.endsWith('/')) {
        if (!HEAVY.has(basename(file))) candidates = ignoredUnder(path, file, budget);
      } else if (!REGENERABLE.test(basename(file)) && lstatSync(join(path, file), { throwIfNoEntry: false })?.isFile()) {
        candidates = [file];
      }
      // A main-folder file that a symlink resolves into the worktree is no copy: it goes with the worktree.
      for (const local of candidates) {
        const copy = join(mainPath, local);
        if (real(copy).startsWith(root) || !sameFile(join(path, local), copy)) state.localFiles.push(local);
      }
    } else if (entry.startsWith('??')) state.untracked.push(file);
    else state.modified.push(file);
    if (/^(?:[RC].|.[RC])/.test(entry)) i++;
  }
  state.capped = budget.capped;
  if (!state.error) state.submodules = await hasSubmodules(path);
  return state;
}

// The real path of a path whose end may be missing: the deepest folder that exists, resolved, then the rest.
function forgiving(path) {
  let head = resolve(path);
  const rest = [];
  while (!existsSync(head) && dirname(head) !== head) {
    rest.unshift(basename(head));
    head = dirname(head);
  }
  return join(real(head), ...rest);
}

// Whether the git folder of a worktree whose folder is missing holds the repositories of its submodules. Removing the
// record deletes that git folder, and with it their commits, which the clean-up cannot check.
export function recordHasModules(common, rawPath) {
  const root = join(common, 'worktrees');
  const want = forgiving(rawPath);
  for (const id of existsSync(root) ? readdirSync(root) : []) {
    let target;
    try {
      target = readFileSync(join(root, id, 'gitdir'), 'utf8').trim().replace(/\/\.git$/, '');
    } catch {
      continue;
    }
    if (forgiving(resolve(root, id, target)) === want) return existsSync(join(root, id, 'modules'));
  }
  return false;
}

// Up to `max` paths as code, then how many more.
export const listFiles = (files, max) => `${files.slice(0, max).map((file) => `\`${file}\``).join(', ')}${files.length > max
  ? `, +${files.length - max} more` : ''}`;

// gh, retried: through the hourly rate limit by sleeping until it resets, and through other errors three times.
export async function gh(args, { input } = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      return (await run('gh', args, { input })).stdout;
    } catch (error) {
      const message = String(error.stderr || error.message);
      if (/secondary rate limit/i.test(message)) {
        await sleep(60_000);
      } else if (/API rate limit exceeded/i.test(message)) {
        const reset = Number((await run('gh', ['api', 'rate_limit', '--jq', '.resources.core.reset'])).stdout);
        console.error(`GitHub rate limit reached; waiting until ${new Date(reset * 1000).toISOString()}.`);
        await sleep(Math.max(0, reset * 1000 - Date.now()) + 5_000);
      } else if (attempt >= 3 || /HTTP 4(01|03|04|22)|Could not resolve|not found/i.test(message)) {
        throw new Error(message.trim().slice(0, 600));
      } else {
        await sleep(attempt * 3_000);
      }
    }
  }
}

export async function graphql(host, query, variables = {}) {
  const args = ['api', 'graphql', '--hostname', host, '-f', `query=${query}`];
  for (const [key, value] of Object.entries(variables)) {
    if (value !== undefined && value !== null) args.push(typeof value === 'number' ? '-F' : '-f', `${key}=${value}`);
  }
  const body = JSON.parse(await gh(args));
  if (body.errors?.length) throw new Error(body.errors.map((e) => e.message).join('; '));
  return body.data;
}

// Branches the skill never deletes, whatever the scan finds: long-lived names, release and maintenance lines, and bot
// branches such as release-please's. A user may add patterns with --keep; nothing removes these.
export const GATE_NAMES = ['main', 'master', 'develop', 'development', 'dev', 'trunk', 'staging', 'stage', 'production',
  'prod', 'qa', 'uat', 'stable', 'release', 'hotfix', 'next', 'next-major', 'beta', 'alpha', 'gh-pages'];
export const GATE_PATTERNS = ['release/*', 'releases/*', 'release-*', 'release_*', 'releases-*', 'hotfix/*', 'hotfixes/*',
  'hotfix-*', 'hotfixes-*', 'support/*', 'gh-readonly-queue/*'];
// Maintenance lines as semantic-release names them, such as 1.x, 1.2.x and v2.x.
const VERSION_LINE = /^v?\d+(\.\d+)*\.x$/i;

const globToRegExp = (glob) => new RegExp(`^${glob.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);

// The gate entry that holds a branch, or null. `extra` holds default branch names and --keep patterns.
export function gateOf(name, extra = []) {
  if (GATE_NAMES.includes(name) || VERSION_LINE.test(name)) return name;
  return [...extra, ...GATE_PATTERNS].find((pattern) => globToRegExp(pattern).test(name)) ?? null;
}

export async function pool(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  let failed = false;
  const worker = async () => {
    while (next < items.length && !failed) {
      const i = next++;
      try {
        results[i] = await fn(items[i], i);
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  };
  // After a failure the other workers finish their current item and stop, so no command outlives the script.
  const settled = await Promise.allSettled(Array.from({ length: Math.min(limit, items.length) }, worker));
  const failure = settled.find((s) => s.status === 'rejected');
  if (failure) throw failure.reason;
  return results;
}

const sshHosts = new Map();
const ghHosts = new Map();

// The host an SSH alias in ~/.ssh/config stands for, such as github-work or github.com-work, from `ssh -G`.
function sshHost(alias) {
  if (!sshHosts.has(alias)) {
    sshHosts.set(alias, run('ssh', ['-G', alias]).then(({ stdout }) => stdout.match(/^hostname (\S+)$/m)?.[1] ?? alias,
      () => alias));
  }
  return sshHosts.get(alias);
}

// Whether gh has an account on a host, such as a GitHub Enterprise one, even one whose token failed. A gh without
// `auth status --json` answers by its exit code.
function ghKnows(host) {
  if (!ghHosts.has(host)) {
    ghHosts.set(host, run('gh', ['auth', 'status', '--hostname', host, '--json', 'hosts'], { ok: [0, 1] })
      .then(({ stdout }) => JSON.parse(stdout).hosts[host]?.length > 0)
      .catch(() => run('gh', ['auth', 'status', '--hostname', host]).then(() => true, () => false)));
  }
  return ghHosts.get(host);
}

// The GitHub host a remote's host is: github.com, GH_HOST or a host gh has an account on; else null.
async function gitHubHost(host) {
  const name = host === 'ssh.github.com' ? 'github.com' : host;
  return name === 'github.com' || name === process.env.GH_HOST || await ghKnows(name) ? name : null;
}

// The GitHub host, owner and name a remote URL points at, or null. An SSH URL's host may be an alias in ~/.ssh/config,
// such as github-work or github.com-work.
export async function githubRepo(url) {
  const match = url.match(/^(?:([\w+.-]+):\/\/)?(?:[^@/]+@)?([^:/]+)(?::\d+)?([:/])(.+?)\/([^/]+?)(?:\.git)?\/?$/);
  if (!match) return null;
  const [, scheme, given, separator, owner, name] = match;
  const ssh = scheme ? /^(?:ssh|git\+ssh|ssh\+git)$/.test(scheme) : separator === ':';
  const host = await gitHubHost(given) ?? (ssh && /^\w[\w.-]*$/.test(given) ? await gitHubHost(await sshHost(given)) : null);
  return host ? { host, owner: owner.replace(/^\/+/, ''), name } : null;
}

// Whether two remote URLs point at the same repository: equal, or the same GitHub repository by SSH or HTTPS.
export async function sameRepoUrl(a, b) {
  if (a === b) return true;
  const [x, y] = await Promise.all([githubRepo(a), githubRepo(b)]);
  return Boolean(x && y) && x.host === y.host && `${x.owner}/${x.name}`.toLowerCase() === `${y.owner}/${y.name}`.toLowerCase();
}

export const DAY = 86_400_000;
export const daysSince = (ms) => (ms == null ? null : Math.floor((Date.now() - ms) / DAY));

export function age(ms) {
  const hours = (Date.now() - ms) / 3_600_000;
  if (hours < 1) return 'just now';
  if (hours < 24) return `${Math.floor(hours)} h`;
  return `${Math.floor(hours / 24)} d`;
}

export const ago = (ms) => (age(ms) === 'just now' ? 'just now' : `${age(ms)} ago`);

export function size(kb) {
  if (!kb) return '';
  if (kb < 1024) return `${kb} KB`;
  if (kb < 1024 * 1024) return `${Math.round(kb / 1024)} MB`;
  return `${(kb / 1024 / 1024).toFixed(1)} GB`;
}

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const quote = (text) => (/^[\w@%+=:,./-]+$/.test(text) ? text : `'${String(text).replace(/'/g, `'\\''`)}'`);
