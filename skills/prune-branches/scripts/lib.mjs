// lib.mjs: helpers shared by scan.mjs and prune.mjs.
import { spawn } from 'node:child_process';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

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

// Fetches from a remote URL need this repository's own URL rewrites, credential helpers and SSH command.
export async function fetchConfig() {
  const out = (await git(['config', '--local', '--get-regexp', '^(url|credential|http)\\.|^core\\.sshcommand$'],
    { ok: [0, 1] })).stdout;
  return out.split('\n').filter(Boolean).flatMap((line) => {
    const space = line.indexOf(' ');
    return ['-c', space < 0 ? line : `${line.slice(0, space)}=${line.slice(space + 1)}`];
  });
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

// Ignored files a worktree removal deletes without asking that may hold local settings or secrets.
const LOCAL_FILE = /^(\.env(\..*)?|.*\.(local|pem|key|p12|pfx|jks|keystore|tfvars|tfstate)|local\.properties|\.npmrc|\.pypirc|credentials.*|secrets?\..*)$/i;
const sameFile = (a, b) => {
  try {
    return statSync(a).size === statSync(b).size && readFileSync(a).equals(readFileSync(b));
  } catch {
    return false;
  }
};

// What removing a worktree folder would lose: changed and untracked files, and ignored local files, such as .env,
// that differ from the main folder's copy.
export async function worktreeState(path, mainPath) {
  const status = await git(['-C', path, 'status', '--porcelain=v1', '-z', '--ignored=matching'], { ok: [0, 128] });
  const state = { modified: [], untracked: [], localFiles: [], error: status.code === 0 ? null : firstLine(status.stderr) };
  const fields = status.stdout.split('\0');
  for (let i = 0; i < fields.length; i++) {
    const entry = fields[i];
    if (!entry) continue;
    const file = entry.slice(3);
    if (entry.startsWith('!!')) {
      if (!file.endsWith('/') && LOCAL_FILE.test(basename(file)) && !sameFile(join(path, file), join(mainPath, file))) {
        state.localFiles.push(file);
      }
    } else if (entry.startsWith('??')) state.untracked.push(file);
    else state.modified.push(file);
    if (/^[RC]/.test(entry)) i++;
  }
  return state;
}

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

// Branches the skill never deletes, whatever the scan finds: long-lived names, release lines and bot branches. A user
// may add patterns with --keep; nothing removes these.
export const GATE_NAMES = ['main', 'master', 'develop', 'development', 'dev', 'trunk', 'staging', 'stage', 'production',
  'prod', 'qa', 'uat', 'stable', 'gh-pages'];
export const GATE_PATTERNS = ['release/*', 'releases/*', 'hotfix/*', 'hotfixes/*', 'support/*', 'gh-readonly-queue/*',
  'release-please--*'];

const globToRegExp = (glob) => new RegExp(`^${glob.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);

// The gate entry that holds a branch, or null. `extra` holds default branch names and --keep patterns.
export function gateOf(name, extra = []) {
  if (GATE_NAMES.includes(name)) return name;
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

// The GitHub host, owner and name a remote URL points at, or null. An SSH host alias, such as github-work in
// ~/.ssh/config, is resolved through `ssh -G`.
export async function githubRepo(url) {
  const match = url.match(/^(?:[\w+.-]+:\/\/)?(?:[^@/]+@)?([^:/]+)(?::\d+)?[:/](.+?)\/([^/]+?)(?:\.git)?\/?$/);
  if (!match) return null;
  let [, host, owner, name] = match;
  if (host !== 'github.com' && host !== process.env.GH_HOST && !host.includes('.')) {
    try {
      host = (await run('ssh', ['-G', host])).stdout.match(/^hostname (\S+)$/m)?.[1] ?? host;
    } catch {
      // Not an SSH alias.
    }
  }
  if (host === 'ssh.github.com') host = 'github.com';
  if (host !== 'github.com' && host !== process.env.GH_HOST) return null;
  return { host, owner: owner.replace(/^\/+/, ''), name };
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
