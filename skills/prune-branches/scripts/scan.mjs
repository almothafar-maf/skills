#!/usr/bin/env node
// scan.mjs: finds what a repository can lose, here and on its remotes, and writes the plan prune.mjs carries out:
// merged and stale branches, the pull requests that hold stale ones open, worktrees, old stashes and tracking refs of
// branches already deleted.
//
//   node scan.mjs [--sync] [--remote <name,...>] [--days <n>] [--behind <n>] [--grace <n>] [--everyone]
//                 [--only <local,remote,worktrees,stashes>] [--keep <glob>]... [--in-use <folder>]... [--out <dir>]
//
// Run it inside the repository. It changes nothing there unless --sync is given, which first fetches each remote and
// fast-forwards the local default branch and gate branches, such as release/*, that are behind their remote copy.
// Every comparison runs in a scratch repository that borrows this one's objects and holds each remote's branches as
// fetched now, so a stale local main cannot mislead it.
//
// A branch is merged when its code is in the default branch: its tip is an ancestor (merge or fast-forward), its whole
// change is one commit there (squash merge), each of its commits is there (rebase merge), or merging it would change
// nothing. Stale means a last commit --days ago (30) or --behind commits behind (200); a PR closed less than --grace days
// ago (7) is kept. By default the plan holds your branches and anyone's merged ones; --everyone adds teammates' unmerged
// branches and stale PRs.
//
// Writes plan.json, report.md (every item) and chat.md (the summary to show) to --out, by default
// <git common dir>/prune-branches/<time>/, and prints chat.md. Needs git 2.38 or later, a full clone rather than a shallow
// one, and gh signed in for GitHub remotes; other remotes get git-only checks.
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { age, ago, daysSince, fetchConfig, firstLine, gateOf, gh, git, gitOut, githubRepo, graphql, listFiles, plural, pool, quote,
  real, recordHasModules, run, sameRepoUrl, scratchRepo, size, worktreeState, worktrees } from './lib.mjs';

const usage = 'usage: node scan.mjs [--sync] [--remote <name,...>] [--days <n>] [--behind <n>] [--grace <n>] '
  + '[--everyone] [--only <local,remote,worktrees,stashes>] [--keep <glob>]... [--in-use <folder>]... [--out <dir>]';
const PARTS = ['local', 'remote', 'worktrees', 'stashes'];
const opt = { sync: false, everyone: false, keep: [], inUse: [], days: 30, behind: 200, grace: 7, only: new Set(PARTS) };
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i++) {
  const [flag, value] = [args[i], args[i + 1]];
  if (flag === '--sync' || flag === '--everyone') {
    opt[flag.slice(2)] = true;
    continue;
  }
  if (value === undefined) fail(usage, 2);
  i++;
  if (flag === '--keep') opt.keep.push(value);
  else if (flag === '--in-use') opt.inUse.push(real(value));
  else if (['--days', '--behind', '--grace'].includes(flag) && /^\d+$/.test(value)) opt[flag.slice(2)] = Number(value);
  else if (flag === '--only' && value.split(',').every((part) => PARTS.includes(part))) opt.only = new Set(value.split(','));
  else if (flag === '--remote') opt.remote = value.split(',');
  else if (flag === '--out') opt.out = resolve(value);
  else fail(usage, 2);
}

function fail(message, code = 1) {
  console.error(message);
  process.exit(code);
}

const IN_DEFAULT = new Set(['ancestor', 'squash', 'rebase', 'content']);
const RANK = { A: 0, B: 1, C: 2, K: 3 };
const started = new Date();
const progress = (message) => console.error(`[${Math.round((Date.now() - started) / 1000)}s] ${message}`);

const top = real(await gitOut(['rev-parse', '--show-toplevel']).catch(() => fail('Run scan.mjs inside a git working tree.')));
const common = await gitOut(['rev-parse', '--path-format=absolute', '--git-common-dir']);
const myEmail = await gitOut(['config', 'user.email']).catch(() => '');
if (await gitOut(['rev-parse', '--is-shallow-repository']) === 'true') {
  fail('This is a shallow clone, so the history the checks need is missing: run `git fetch --unshallow` first.');
}

const scratch = await scratchRepo(common);
const removeScratch = () => rmSync(scratch, { recursive: true, force: true });
process.on('exit', removeScratch);
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(130));
const passEnv = await fetchConfig();
const IDENTITY = { GIT_AUTHOR_NAME: 'prune-branches', GIT_AUTHOR_EMAIL: 'prune-branches@localhost',
  GIT_COMMITTER_NAME: 'prune-branches', GIT_COMMITTER_EMAIL: 'prune-branches@localhost' };
const sgit = (more, options = {}) => git([`--git-dir=${scratch}`, '-c', 'gc.auto=0', '-c', 'maintenance.auto=false',
  ...more], { ...options, env: { ...passEnv, ...IDENTITY, ...options.env } });
const sgitOut = async (more, options) => (await sgit(more, options)).stdout.trim();
const isAncestor = async (a, b) => (await sgit(['merge-base', '--is-ancestor', a, b], { ok: [0, 1, 128] })).code === 0;
const hasCommit = async (sha) => (await sgit(['cat-file', '-e', `${sha}^{commit}`], { ok: [0, 1, 128] })).code === 0;

function stat(text) {
  const files = text.match(/(\d+) files? changed/)?.[1];
  if (!files) return null;
  const plus = text.match(/(\d+) insertions?/)?.[1] ?? 0;
  const minus = text.match(/(\d+) deletions?/)?.[1] ?? 0;
  const count = `${files} file${files === '1' ? '' : 's'}`;
  // Binary files such as images change no lines.
  return Number(plus) || Number(minus) ? `${count} +${plus} −${minus}` : count;
}

// --- Local state -------------------------------------------------------------------------------------------------

async function localBranches() {
  const format = ['%(refname)', '%(objectname)', '%(upstream)', '%(upstream:remotename)', '%(upstream:remoteref)',
    '%(committerdate:unix)', '%(worktreepath)', '%(authoremail)'].join('%09');
  const out = await gitOut(['for-each-ref', `--format=${format}`, 'refs/heads/']);
  return out.split('\n').filter(Boolean).map((line) => {
    const [ref, sha, upstream, upstreamRemote, upstreamRef, date, worktree, email] = line.split('\t');
    // A branch that tracks another local branch has the remote ".": it has no remote copy.
    const tracks = upstreamRemote && upstreamRemote !== '.';
    return { name: ref.replace(/^refs\/heads\//, ''), sha, upstream: tracks ? upstream : '',
      upstreamRemote: tracks ? upstreamRemote : '', upstreamName: tracks ? upstreamRef.replace(/^refs\/heads\//, '') : '',
      date: Number(date) * 1000, worktree: worktree ? real(worktree) : '', email: email.replace(/[<>]/g, '') };
  });
}

// When a worktree was last used: the later of its index's last write and its last HEAD move.
async function lastUse(path) {
  const gitdir = await gitOut(['-C', path, 'rev-parse', '--absolute-git-dir']).catch(() => null);
  const times = [];
  try {
    times.push(statSync(join(gitdir, 'index')).mtimeMs);
  } catch {
    // No index yet.
  }
  const reflog = await git(['-C', path, 'reflog', '-1', '--date=unix', '--format=%gd', 'HEAD'], { ok: [0, 128] });
  const when = reflog.stdout.match(/\{(\d+)\}/);
  if (when) times.push(Number(when[1]) * 1000);
  return times.length ? Math.max(...times) : null;
}

const usedAt = new Map();
async function inspectWorktree(w, mainPath) {
  Object.assign(w, await worktreeState(w.path, mainPath));
  w.lastUsed = usedAt.has(w.path) ? usedAt.get(w.path) : await lastUse(w.path);
}

// Such as "2 changed files, 1 untracked folder"; status lists a new folder as one entry.
function uncommitted({ modified, untracked }) {
  const folders = untracked.filter((path) => path.endsWith('/')).length;
  return [[modified.length, 'changed file'], [untracked.length - folders, 'untracked file'], [folders, 'untracked folder']]
    .filter(([n]) => n).map(([n, noun]) => `${n} ${noun}${n === 1 ? '' : 's'}`).join(', ');
}

const diskSize = async (paths) => (await run('du', ['-sk', ...[paths].flat()], { ok: [0, 1] })).stdout.split('\n')
  .reduce((total, line) => total + (Number(line.split(/\s/)[0]) || 0), 0);

// --- Remotes -----------------------------------------------------------------------------------------------------

const PR_FIELDS = 'number title state isDraft url baseRefName headRefName headRefOid isCrossRepository updatedAt '
  + 'mergedAt closedAt mergeCommit{oid} author{login __typename} baseRepository{nameWithOwner}';
// `last` takes the newest PRs of a branch name used many times; they are sorted newest first when read.
const refsQuery = (rules) => `query($owner:String!,$name:String!,$cursor:String,$n:Int!){repository(owner:$owner,`
  + `name:$name){refs(refPrefix:"refs/heads/",first:$n,after:$cursor){pageInfo{hasNextPage endCursor} nodes{name `
  + `${rules ? 'rules(first:20){nodes{type}} ' : ''}target{... on Commit{oid author{user{login}}}} `
  + `associatedPullRequests(last:10){nodes{${PR_FIELDS}}}}}}}`;
const OPEN_QUERY = `query($owner:String!,$name:String!,$cursor:String){repository(owner:$owner,name:$name){
  pullRequests(states:OPEN,first:100,after:$cursor){pageInfo{hasNextPage endCursor} nodes{${PR_FIELDS}}}}}`;

const logins = new Map();
async function login(host) {
  if (!logins.has(host)) logins.set(host, (await gh(['api', '--hostname', host, 'user', '--jq', '.login'])).trim());
  return logins.get(host);
}

async function loadGitHub(r) {
  const { host, owner, name } = r.github;
  const info = JSON.parse(await gh(['api', '--hostname', host, `repos/${owner}/${name}`]));
  r.full = info.full_name;
  r.default = info.default_branch;
  r.autoDelete = info.delete_branch_on_merge;
  r.admin = Boolean(info.permissions?.admin);
  r.push = info.permissions ? Boolean(info.permissions.push) : null;
  r.org = info.owner?.type === 'Organization' ? info.owner.login : null;
  if (info.parent) r.parent = { full: info.parent.full_name, default: info.parent.default_branch,
    url: info.parent.clone_url };
  r.me = await login(host);
}

async function loadGitHubBranches(r) {
  const { host, owner, name } = r.github;
  const byName = new Map();
  let cursor = null;
  let n = 100;
  let rules = true;
  for (;;) {
    let data;
    try {
      data = await graphql(host, refsQuery(rules), { owner, name, cursor, n });
    } catch (error) {
      if (rules && /rules/i.test(error.message)) rules = false;
      else if (n > 10) n = Math.floor(n / 2);
      else throw error;
      continue;
    }
    for (const node of data.repository.refs.nodes) byName.set(node.name, node);
    if (!data.repository.refs.pageInfo.hasNextPage) break;
    cursor = data.repository.refs.pageInfo.endCursor;
  }
  const open = [];
  cursor = null;
  for (;;) {
    const data = await graphql(host, OPEN_QUERY, { owner, name, cursor });
    open.push(...data.repository.pullRequests.nodes);
    if (!data.repository.pullRequests.pageInfo.hasNextPage) break;
    cursor = data.repository.pullRequests.pageInfo.endCursor;
  }
  const isProtected = new Set((await gh(['api', '--hostname', host, '--paginate',
    `repos/${owner}/${name}/branches?protected=true&per_page=100`, '--jq', '.[].name'])).split('\n').filter(Boolean));
  for (const [branch, b] of r.branches) {
    const node = byName.get(branch);
    b.prs = [...(node?.associatedPullRequests.nodes ?? [])].sort((x, y) => y.number - x.number);
    b.login = node?.target?.author?.user?.login ?? null;
    b.protected = isProtected.has(branch) || Boolean(node?.rules?.nodes.some((rule) => rule.type === 'DELETION'));
  }
  r.openBases = new Map();
  for (const pr of open) if (!r.openBases.has(pr.baseRefName)) r.openBases.set(pr.baseRefName, pr);
}

// PRs whose head was a branch of this name in this repository, for local branches whose remote copy is gone.
async function prsByName(r, names) {
  const found = new Map();
  if (!r.github || !r.full) return found;
  const unique = [...new Set(names.filter(Boolean))];
  for (let i = 0; i < unique.length; i += 40) {
    const chunk = unique.slice(i, i + 40);
    const fields = chunk.map((n, j) => `b${j}:pullRequests(headRefName:${JSON.stringify(n)},first:5,`
      + `orderBy:{field:CREATED_AT,direction:DESC}){nodes{${PR_FIELDS}}}`).join(' ');
    const data = await graphql(r.github.host, `query($owner:String!,$name:String!){repository(owner:$owner,`
      + `name:$name){${fields}}}`, { owner: r.github.owner, name: r.github.name });
    chunk.forEach((n, j) => found.set(n, data.repository[`b${j}`].nodes.filter((pr) => !pr.isCrossRepository)));
  }
  return found;
}

async function defaultOf(r) {
  const symref = await git(['ls-remote', '--symref', r.name, 'HEAD'], { ok: [0, 1, 2, 128] });
  const fromRemote = symref.stdout.match(/^ref: refs\/heads\/(\S+)\s+HEAD/m)?.[1];
  if (fromRemote) return fromRemote;
  const local = await git(['symbolic-ref', '--short', `refs/remotes/${r.name}/HEAD`], { ok: [0, 1, 128] });
  if (local.code === 0) return local.stdout.trim().replace(`${r.name}/`, '');
  return ['main', 'master', 'develop', 'trunk'].find((name) => r.branches.has(name)) ?? null;
}

async function fetchRemote(r) {
  const into = `+refs/heads/*:refs/remotes/${r.name}/*`;
  const fetched = await sgit(['fetch', '-q', '--no-tags', r.url, into], { ok: [0, 1, 128] });
  if (fetched.code !== 0) {
    r.note = `could not reach \`${r.name}\` (${firstLine(fetched.stderr)}); compared with its last fetch instead`;
    r.offline = true;
    const tracking = await gitOut(['for-each-ref', '--format=%(objectname) %(refname)', `refs/remotes/${r.name}/`]);
    const input = tracking.split('\n').filter((line) => line && !line.endsWith(`refs/remotes/${r.name}/HEAD`))
      .map((line) => `create ${line.slice(line.indexOf(' ') + 1)} ${line.slice(0, line.indexOf(' '))}`).join('\n');
    if (input) await sgit(['update-ref', '--stdin'], { input: `${input}\n` });
  }
  const format = '%(refname)%09%(objectname)%09%(committerdate:unix)%09%(authoremail)%09%(authorname)';
  const out = await sgitOut(['for-each-ref', `--format=${format}`, `refs/remotes/${r.name}/`]);
  r.branches = new Map();
  for (const line of out.split('\n').filter(Boolean)) {
    const [ref, sha, date, email, author] = line.split('\t');
    const name = ref.slice(`refs/remotes/${r.name}/`.length);
    if (name !== 'HEAD') r.branches.set(name, { name, sha, date: Number(date) * 1000, email: email.replace(/[<>]/g, ''),
      author, prs: [], login: null, protected: false });
  }
}

// --- Merge checks ------------------------------------------------------------------------------------------------

const contents = new Map();
async function contentAgainst(tip, base) {
  const key = `${tip} ${base}`;
  if (!contents.has(key)) contents.set(key, (async () => {
    try {
      if (await isAncestor(tip, base)) return { state: 'ancestor', behind: 0 };
      const mergeBase = await sgit(['merge-base', base, tip], { ok: [0, 1] });
      if (mergeBase.code === 1) {
        const empty = await sgitOut(['hash-object', '-t', 'tree', '--stdin'], { input: '' });
        return { state: 'unrelated', lost: stat(await sgitOut(['diff', '--shortstat', empty, tip])) };
      }
      const from = mergeBase.stdout.trim();
      const [behind, ahead] = (await sgitOut(['rev-list', '--left-right', '--count', `${base}...${tip}`])).split(/\s+/)
        .map(Number);
      // Merging it would change nothing: the usual squash or rebase merge. A later change to the same lines hides
      // that, so the branch's whole change is then looked for as one commit on the base, and each of its commits too.
      const merged = await sgit(['merge-tree', '--write-tree', '--no-messages', base, tip], { ok: [0, 1] });
      const tree = merged.stdout.split('\n')[0].trim();
      const baseTree = await sgitOut(['rev-parse', `${base}^{tree}`]);
      if (merged.code === 0 && tree === baseTree) return { state: 'content', behind };
      const squashed = await sgitOut(['commit-tree', `${tip}^{tree}`, '-p', from, '-m', 'squash']);
      if ((await sgitOut(['cherry', base, squashed, from])).startsWith('-')) return { state: 'squash', behind };
      if (ahead > 1) {
        // Cherry leaves out merge commits, so a branch with any is not taken for a rebase merge.
        const commits = (await sgitOut(['cherry', base, tip, from])).split('\n').filter(Boolean);
        if (commits.length === ahead && commits.every((line) => line.startsWith('-'))) return { state: 'rebase', behind };
      }
      if (merged.code === 0) return { state: 'unmerged', behind, lost: stat(await sgitOut(['diff', '--shortstat', baseTree, tree])) };
      return { state: 'unmerged', behind, conflict: true, lost: `${stat(await sgitOut(['diff', '--shortstat', from, tip]))
        ?? 'changes'}, conflicting with the default branch` };
    } catch (error) {
      return { state: 'unknown', error: firstLine(error.stderr || error.message) };
    }
  })());
  return contents.get(key);
}

// Checked against the remote's default branch and, for a fork, its parent's: code in either is kept.
async function content(r, tip) {
  if (!r.defaultSha) return { state: 'unknown', error: 'no default branch found' };
  const own = await contentAgainst(tip, r.defaultSha);
  if (IN_DEFAULT.has(own.state) || !r.parentSha) return own;
  const parent = await contentAgainst(tip, r.parentSha);
  return IN_DEFAULT.has(parent.state) ? parent : own;
}

const sameRepo = (r, pr) => !pr.baseRepository || pr.baseRepository.nameWithOwner.toLowerCase() === r.full?.toLowerCase();
const intoDefault = (r, pr) => {
  if (sameRepo(r, pr)) return pr.baseRefName === r.default;
  return Boolean(r.parent) && pr.baseRepository.nameWithOwner.toLowerCase() === r.parent.full.toLowerCase()
    && pr.baseRefName === r.parent.default;
};
// Whether the default branch, as fetched, still holds a PR's merge: a force-push can take it out again.
const stillMerged = async (r, pr) => {
  const tip = sameRepo(r, pr) ? r.defaultSha : r.parentSha;
  return Boolean(pr.mergeCommit?.oid && tip) && isAncestor(pr.mergeCommit.oid, tip);
};

// GitHub keeps a PR's head as refs/pull/<n>/head after its branch is deleted. Fetching the merged heads missing here
// tells a branch that is behind its merged PR from one that moved on after the merge.
async function fetchPrHeads(r, prs) {
  if (r.offline || !r.github || r.unread) return;
  const heads = new Map();
  for (const pr of prs) if (pr.state === 'MERGED' && sameRepo(r, pr) && pr.headRefOid) heads.set(pr.headRefOid, pr.number);
  if (!heads.size) return;
  const listed = (await sgit(['cat-file', '--batch-check'], { input: `${[...heads.keys()].join('\n')}\n` })).stdout;
  const missing = listed.split('\n').filter((line) => line.endsWith(' missing')).map((line) => heads.get(line.split(' ')[0]));
  if (!missing.length) return;
  progress(`Fetching the heads of ${missing.length} merged PR${missing.length === 1 ? '' : 's'} from ${r.name}`);
  for (let i = 0; i < missing.length; i += 100) {
    const specs = missing.slice(i, i + 100).map((n) => `+refs/pull/${n}/head:refs/pulls/${r.name}/${n}`);
    const fetch = (list) => sgit(['fetch', '-q', '--no-tags', r.url, ...list], { ok: [0, 1, 128] });
    if ((await fetch(specs)).code !== 0) await pool(specs, 4, (spec) => fetch([spec]));
  }
}

const verdict = (tier, code, why, more = {}) => ({ tier, code, why, ...more });

// One branch tip, judged by its PRs and by whether its code is in the default branch. A check that fails keeps it.
async function judge(r, b) {
  try {
    return await judgeTip(r, b);
  } catch (error) {
    return verdict('K', 'unknown', `could not judge it: ${firstLine(error.stderr || error.message)}`);
  }
}

// Whether a closed or merged PR holds this branch's work. A name used again after its PR ended holds other work, which
// that PR says nothing about: the PR's head is not in its history, and it has commits written after the PR ended.
async function holdsWorkOf(b, pr, authored) {
  if (pr.headRefOid === b.sha) return true;
  if (pr.headRefOid && await hasCommit(pr.headRefOid)
    && (await isAncestor(pr.headRefOid, b.sha) || await isAncestor(b.sha, pr.headRefOid))) return true;
  const ended = Date.parse(pr.mergedAt ?? pr.closedAt);
  const times = await authored();
  return times.length > 0 && times.every((time) => time <= ended);
}

async function judgeTip(r, b) {
  const def = `\`${r.default}\``;
  const gate = gateOf(b.name, gateExtra);
  if (gate) return verdict('K', 'gate', gate === b.name ? 'long-lived branch' : `matches the gate pattern \`${gate}\``);
  if (b.protected) return verdict('K', 'gate', 'protected on GitHub');
  // A remote branch is offered only when its PRs are known and deleting it changes the repository it was read from.
  if (!b.local) {
    if (r.unread) return verdict('K', 'unread', `the PRs of \`${r.name}\` could not be read`);
    if (r.elsewhere?.length) {
      return verdict('K', 'push-elsewhere', `\`${r.name}\` pushes to ${r.elsewhere.join(', ')}, which is not where it `
        + 'fetches from');
    }
    if (r.push === false) return verdict('K', 'no-push', `you cannot push to \`${r.full}\``);
  }
  const base = r.openBases?.get(b.name);
  if (base) return verdict('K', 'base', `base of open #${base.number}`, { pr: base });
  const prs = b.prs ?? [];
  const open = prs.find((pr) => pr.state === 'OPEN');
  if (open) {
    const idle = daysSince(Date.parse(open.updatedAt));
    if (idle < opt.days) return verdict('K', 'open', `open #${open.number}`, { pr: open });
    const c = await content(r, b.sha);
    if (c.state === 'unknown') return verdict('K', 'unknown', `could not compare with ${def}: ${c.error}`, { pr: open });
    return verdict('C', 'stale-pr', `${open.isDraft ? 'draft' : 'open'} PR idle ${idle} d: close it and delete the branch`,
      { pr: open, lost: IN_DEFAULT.has(c.state) ? null : c.lost, closePr: true, idle });
  }
  let exact = null;
  for (const pr of prs.filter((p) => p.state === 'MERGED')) {
    if (pr.headRefOid === b.sha || (await hasCommit(pr.headRefOid) && await isAncestor(b.sha, pr.headRefOid))) {
      exact = pr;
      break;
    }
  }
  if (exact && intoDefault(r, exact) && await stillMerged(r, exact)) {
    return verdict('A', 'pr-merged', `#${exact.number} merged`, { pr: exact });
  }
  const c = await content(r, b.sha);
  if (c.state === 'unknown') return verdict('K', 'unknown', `could not compare with ${def}: ${c.error}`);
  const inDefault = IN_DEFAULT.has(c.state);
  // Without its PRs, a branch might hold an open one, so only a branch whose code is in the default branch is offered.
  if (r.unread) {
    return inDefault ? verdict('A', 'in-default', `code already in ${def}`)
      : verdict('K', 'unread', `the PRs of \`${r.name}\` could not be read`);
  }
  if (exact) {
    if (inDefault) return verdict('A', 'pr-merged', `#${exact.number} merged`, { pr: exact });
    if (intoDefault(r, exact)) {
      return verdict('B', 'merged-gone', `#${exact.number} merged, but its code is not in ${def}`, { pr: exact, lost: c.lost });
    }
    // Merged into a long-lived branch such as develop: the skill keeps that branch, so the code stays.
    const into = `\`${exact.baseRefName}\``;
    const baseSha = sameRepo(r, exact) && gateOf(exact.baseRefName, gateExtra) ? r.branches.get(exact.baseRefName)?.sha : null;
    if (baseSha && IN_DEFAULT.has((await contentAgainst(b.sha, baseSha)).state)) {
      // prune.mjs checks this branch too before deleting, as it does the default branch.
      (r.gateBases ??= new Map()).set(exact.baseRefName, baseSha);
      return verdict('A', 'pr-merged', `#${exact.number} merged into ${into}`, { pr: exact });
    }
    return verdict('B', 'merged-elsewhere', `#${exact.number} merged into ${into}, not ${def}`, { pr: exact, lost: c.lost });
  }
  // The newest PR that holds the branch's work speaks for it; older uses of the name say nothing about it.
  let authoredTimes = null;
  const authored = async () => (authoredTimes ??= (await sgitOut(['log', '--format=%at', b.sha, '--not', r.defaultSha,
    ...(r.parentSha ? [r.parentSha] : [])])).split('\n').filter(Boolean).map((seconds) => Number(seconds) * 1000));
  let latest = null;
  for (const pr of prs.filter((p) => p.state !== 'OPEN')) {
    if (await holdsWorkOf(b, pr, authored)) {
      latest = pr;
      break;
    }
  }
  if (latest?.state === 'MERGED') {
    let more = 'then changed again';
    let { lost } = c;
    if (await hasCommit(latest.headRefOid)) {
      const count = Number(await sgitOut(['rev-list', '--count', `${latest.headRefOid}..${b.sha}`]));
      const after = await isAncestor(latest.headRefOid, b.sha);
      more = after ? `then ${count} more commit${count === 1 ? '' : 's'}` : 'then rebased or amended';
      // A conflict hides the exact loss, so count only the change made after the merge.
      if (c.conflict && after) {
        lost = `${stat(await sgitOut(['diff', '--shortstat', latest.headRefOid, b.sha])) ?? 'changes'} made after the merge, `
          + 'conflicting with the default branch';
      }
    }
    return inDefault ? verdict('A', 'merged-more', `#${latest.number} merged, ${more}, also in ${def}`, { pr: latest })
      : verdict('B', 'merged-more', `#${latest.number} merged, ${more}`, { pr: latest, lost });
  }
  if (latest?.state === 'CLOSED') {
    if (inDefault) return verdict('A', 'in-default', `#${latest.number} closed, but its code is in ${def}`, { pr: latest });
    const closed = Date.parse(latest.closedAt);
    if (daysSince(closed) < opt.grace) return verdict('K', 'closed-recent', `#${latest.number} closed ${ago(closed)}`, { pr: latest });
    if (b.date > closed && daysSince(b.date) < opt.days) {
      return verdict('K', 'recent', `#${latest.number} closed ${daysSince(closed)} d ago, committed to since`, { pr: latest });
    }
    return verdict('C', 'closed', `#${latest.number} closed without merge ${daysSince(closed)} d ago`, { pr: latest, lost: c.lost });
  }
  if (inDefault) return verdict('A', 'in-default', `no PR; code already in ${def}`);
  const idle = daysSince(b.date);
  if (c.state === 'unrelated') {
    if (idle < opt.days) return verdict('K', 'recent', `no history shared with ${def}; newer than ${opt.days} days`);
    return verdict('C', 'unrelated', `no history shared with ${def}, like an assets or docs branch; last commit `
      + `${idle} d ago`, { lost: c.lost });
  }
  if (idle >= opt.days || c.behind >= opt.behind) {
    const why = [idle >= opt.days ? `last commit ${idle} d ago` : null, c.behind >= opt.behind ? `${c.behind} commits behind`
      : null].filter(Boolean).join(', ');
    return verdict('C', 'stale', `no PR; ${why}`, { lost: c.lost });
  }
  return verdict('K', 'recent', `no PR; newer than ${opt.days} days`);
}

// --- Scan --------------------------------------------------------------------------------------------------------

const remoteNames = (await gitOut(['remote'])).split('\n').filter(Boolean);
if (opt.remote) {
  const unknown = opt.remote.filter((name) => !remoteNames.includes(name));
  if (unknown.length) fail(`No remote named ${unknown.join(', ')}; this repository has ${remoteNames.join(', ') || 'none'}.`);
}
const remotes = [];
for (const name of opt.remote ?? remoteNames) {
  const url = await gitOut(['remote', 'get-url', name]);
  // A second url, or a pushurl, sends pushes, and so deletions, to more repositories than the scan read.
  const pushUrls = (await gitOut(['remote', 'get-url', '--push', '--all', name])).split('\n').filter(Boolean);
  const elsewhere = [];
  for (const push of pushUrls) if (!(await sameRepoUrl(url, push))) elsewhere.push(push);
  remotes.push({ name, url, elsewhere, github: await githubRepo(url), branches: new Map() });
}
const notes = [];
const gateExtra = [...opt.keep];
const defaults = [];

// Without its PRs, a branch with an open PR looks abandoned, and deleting it closes that PR.
const markUnread = (r, error) => {
  r.unread = true;
  notes.push(`could not read \`${r.github.owner}/${r.github.name}\` on GitHub (${firstLine(error.message)}), so its PRs `
    + 'are unknown: its branches stay, and only local branches whose code is in the default branch are offered');
};
for (const r of remotes) {
  if (!r.github) continue;
  try {
    await loadGitHub(r);
  } catch (error) {
    markUnread(r, error);
  }
}

const syncNotes = [];
if (opt.sync) {
  progress('Syncing');
  for (const r of remotes) {
    // Without --no-prune, fetch.prune would drop the tracking refs of deleted branches now, before anyone chose to.
    const fetched = await git(['fetch', '--quiet', '--no-prune', r.name], { ok: [0, 1, 128] });
    if (fetched.code !== 0) syncNotes.push(`could not fetch \`${r.name}\`: ${firstLine(fetched.stderr)}`);
  }
}

for (const r of remotes) {
  progress(`Fetching ${r.name} into the scratch repository`);
  await fetchRemote(r);
  r.default ??= await defaultOf(r);
  r.defaultSha = r.default ? r.branches.get(r.default)?.sha : null;
  if (r.parent) {
    const parentRef = `refs/parents/${r.name}`;
    const fetched = await sgit(['fetch', '-q', '--no-tags', r.parent.url,
      `+refs/heads/${r.parent.default}:${parentRef}`], { ok: [0, 1, 128] });
    if (fetched.code === 0) r.parentSha = await sgitOut(['rev-parse', parentRef]);
  }
  if (r.default) {
    gateExtra.push(r.default);
    defaults.push(r.default);
  }
  if (r.github && !r.unread) {
    progress(`Reading ${r.full} branches and PRs from GitHub`);
    try {
      await loadGitHubBranches(r);
    } catch (error) {
      markUnread(r, error);
    }
    await fetchPrHeads(r, [...r.branches.values()].flatMap((b) => b.prs));
  }
}

// Sync fast-forwards long-lived branches that track a long-lived branch, such as main tracking origin/main. A feature
// branch started from origin/main tracks it too, so both names must pass the gate. A fast-forward in a worktree would
// count as using it, so the worktrees' last use is read first.
if (opt.sync) {
  const linked = (await worktrees()).filter((w) => !w.main && !w.bare && !w.prunable);
  await pool(linked, 8, async (w) => usedAt.set(w.path, await lastUse(w.path)));
  for (const b of await localBranches()) {
    const r = remotes.find((remote) => remote.name === b.upstreamRemote);
    if (!r || !gateOf(b.name, defaults) || !gateOf(b.upstreamName, defaults)) continue;
    const target = (await git(['rev-parse', '--verify', '--quiet', b.upstream], { ok: [0, 1] })).stdout.trim();
    if (!target || target === b.sha) continue;
    if ((await git(['merge-base', '--is-ancestor', b.sha, target], { ok: [0, 1] })).code !== 0) {
      syncNotes.push(`\`${b.name}\` not synced: it has commits \`${r.name}\` does not`);
      continue;
    }
    const count = await gitOut(['rev-list', '--count', `${b.sha}..${target}`]);
    try {
      if (b.worktree) {
        if (await gitOut(['-C', b.worktree, 'status', '--porcelain', '--untracked-files=no'])) {
          syncNotes.push(`\`${b.name}\` not synced: uncommitted changes in ${b.worktree}`);
          continue;
        }
        // A merge overwrites ignored files, such as a .env, that the new commits track, unless told not to.
        await git(['-C', b.worktree, 'merge', '--ff-only', '--no-overwrite-ignore', '--quiet', target]);
      } else {
        await git(['update-ref', '-m', 'prune-branches: fast-forward', `refs/heads/${b.name}`, target, b.sha]);
      }
      syncNotes.push(`\`${b.name}\` +${count}`);
    } catch (error) {
      syncNotes.push(`\`${b.name}\` not synced: ${firstLine(error.stderr || error.message)}`);
    }
  }
}

const primary = remotes.find((r) => r.name === 'origin') ?? remotes[0] ?? null;
const remoteByName = new Map(remotes.map((r) => [r.name, r]));
// With no remote, branches are compared with the local default branch.
if (!primary) {
  const local = (await localBranches()).find((b) => ['main', 'master', 'develop', 'trunk'].includes(b.name));
  remotes.push({ name: null, branches: new Map(), default: local?.name, defaultSha: local?.sha, local: true });
}
const home = primary ?? remotes[0];

const items = [];
const add = (item) => items.push(item);
const allTrees = await worktrees();
const treeByPath = new Map(allTrees.map((w) => [w.path, w]));
const locals = await localBranches();

// Remote branches.
progress('Comparing branches');
const remoteJudged = new Map();
for (const r of remotes.filter((remote) => remote.name)) {
  const list = [...r.branches.values()];
  const results = await pool(list, 8, (b) => judge(r, b));
  list.forEach((b, i) => remoteJudged.set(`${r.name}/${b.name}`, { r, b, v: results[i] }));
}

// Each local branch's own copy on a remote: the upstream it tracks or, when it tracks a long-lived branch because it
// was started from origin/main, the remote branch of its own name.
const localInfo = locals.map((b) => {
  if (b.upstreamRemote && remoteNames.includes(b.upstreamRemote) && !remoteByName.has(b.upstreamRemote)) {
    return { b, r: home, unscanned: true };
  }
  const r = remoteByName.get(b.upstreamRemote) ?? home;
  const ownUpstream = Boolean(b.upstreamRemote) && r.name === b.upstreamRemote && !gateOf(b.upstreamName, gateExtra);
  const name = ownUpstream ? b.upstreamName : b.name;
  const remote = r.branches.get(name) ?? null;
  return { b, r, name, remote, state: remote ? 'present' : ownUpstream ? 'gone' : 'none' };
});

// PRs of local branches whose remote copy is gone or was never pushed.
const lookups = new Map();
for (const info of localInfo) {
  if (info.unscanned || info.remote || !info.r.github || info.r.unread) continue;
  if (!lookups.has(info.r)) lookups.set(info.r, []);
  lookups.get(info.r).push(info.name);
}
const byName = new Map();
for (const [r, names] of lookups) {
  byName.set(r, await prsByName(r, names));
  await fetchPrHeads(r, [...byName.get(r).values()].flat());
}

const localJudged = new Map();
await pool(localInfo, 8, async (info) => {
  const { b, r, name, remote, state } = info;
  let v;
  if (info.unscanned) v = verdict('K', 'unscanned', `tracks \`${b.upstreamRemote}\`, which was not scanned`);
  else if (gateOf(b.name, gateExtra)) v = verdict('K', 'gate', 'long-lived branch');
  else {
    const prs = remote ? remote.prs : byName.get(r)?.get(name) ?? [];
    v = await judge(r, { name, sha: b.sha, date: b.date, prs, protected: remote?.protected, local: true });
    const there = r.name ? `\`${r.name}\`` : 'a remote';
    if (state === 'none' && v.code === 'stale') {
      v = { ...v, code: 'local-only', why: v.why.replace('no PR', `no PR, not on ${there}`) };
    }
    if (state === 'gone' && (v.tier === 'B' || v.tier === 'C')) v = { ...v, why: `${v.why}; deleted on ${there}` };
    if (remote && remote.sha !== b.sha && (v.tier === 'B' || v.tier === 'C')) {
      const unpushed = Number(await sgitOut(['rev-list', '--count', `${remote.sha}..${b.sha}`]).catch(() => 0));
      if (unpushed) v = { ...v, why: `${v.why}; ${unpushed} commit${unpushed === 1 ? '' : 's'} not on ${there}` };
    }
  }
  localJudged.set(b.name, { ...info, v });
});

const owner = (v, b) => v.pr?.author?.login ?? b.login ?? null;
// The GitHub user to look up in the organisation: the PR's author unless a bot opened it, else the tip's author.
const userOf = (v, b) => (v.pr ? (v.pr.author?.__typename === 'User' ? v.pr.author.login : null) : b.login ?? null);
const mine = (r, v, b) => {
  const who = owner(v, b);
  if (who && r.me) return who.toLowerCase() === r.me.toLowerCase();
  return Boolean(myEmail) && b.email?.toLowerCase() === myEmail.toLowerCase();
};
const prOf = (v) => (v.pr ? { number: v.pr.number, title: v.pr.title, state: v.pr.isDraft && v.pr.state === 'OPEN'
  ? 'DRAFT' : v.pr.state, url: v.pr.url } : null);
// Without --everyone, teammates' unmerged branches stay out of the plan; anyone's merged ones are offered.
const outOfScope = (tier, isMine, unrelated) => !opt.everyone && (tier === 'B' || tier === 'C') && !isMine && !unrelated;
const remoteAction = ({ r, b }) => ({ type: 'remote', remote: r.name, name: b.name, sha: b.sha });
// The remote whose branches a merged verdict rests on, which prune.mjs checks were not rewritten since.
const judgedOn = (v, r) => (v.tier === 'A' ? r?.name ?? null : null);
// A fork's branch may hold a PR into the parent repository, so the PR's own repository is the one to close it in.
const closeAction = (r, v, b) => ({ type: 'close-pr', remote: r.name, host: r.github?.host,
  repo: v.pr.baseRepository?.nameWithOwner ?? r.full, number: v.pr.number, branch: b.name, sha: b.sha, idle: v.idle,
  updatedAt: v.pr.updatedAt });
const joined = new Set();

// A local branch's remote copy joins its item when it holds the same commit, gets the same verdict and is in scope. It
// joins one item only, though more local branches may track it.
function joinRemote(l, tier) {
  if (!l?.remote || l.remote.sha !== l.b.sha || tier === 'K' || !opt.only.has('remote')) return null;
  const key = `${l.r.name}/${l.remote.name}`;
  const judged = remoteJudged.get(key);
  if (!judged || joined.has(key) || judged.v.tier !== tier
    || outOfScope(tier, mine(judged.r, judged.v, judged.b), judged.v.code === 'unrelated')) return null;
  joined.add(key);
  return judged;
}
// An item that takes an unrelated remote branch along gets the PR description search such a branch gets.
const unrelatedCopy = (remote) => (remote?.v.code === 'unrelated'
  ? { unrelated: true, remote: remote.r.name, branch: remote.b.name } : {});

// Worktrees, each with the branch it holds.
if (opt.only.has('worktrees')) {
  const linked = allTrees.filter((w) => !w.main && !w.bare);
  // A record whose folder is missing can go unless it is the last reference to commits not in the default branch, or
  // its git folder holds the repositories of submodules.
  const forget = [];
  for (const w of linked.filter((tree) => tree.prunable)) {
    const label = w.branch ?? `(detached ${w.sha.slice(0, 7)})`;
    const missing = `its folder ${w.rawPath} is missing`;
    if (recordHasModules(common, w.rawPath)) {
      add({ tier: 'K', code: 'submodules', kind: 'prune', label, where: ['worktrees'], why: `${missing}, and its git folder `
        + 'holds the repositories of its submodules', hint: `The worktree record of ${w.rawPath} holds the repositories of `
        + `its submodules, so the clean-up leaves it; \`git worktree remove ${quote(w.rawPath)}\` deletes it with them.`,
      mine: true, actions: [] });
      continue;
    }
    if (w.branch) {
      forget.push(w);
      continue;
    }
    const c = await content(home, w.sha);
    if (c.state === 'unknown') {
      add({ tier: 'K', code: 'unknown', kind: 'prune', label, where: ['worktrees'], why: `${missing}; could not compare `
        + `with the default branch: ${c.error}`, mine: true, actions: [] });
    } else if (IN_DEFAULT.has(c.state)) {
      forget.push(w);
    } else {
      add({ tier: 'B', code: 'detached', kind: 'prune', label, where: ['worktrees'], why: `${missing}; detached at a commit `
        + 'not in the default branch', lost: c.lost, mine: true,
      date: Number(await sgitOut(['log', '-1', '--format=%ct', w.sha]).catch(() => 0)) * 1000 || null,
      actions: [{ type: 'worktree-prune', paths: [w.rawPath], heads: { [w.rawPath]: w.sha } }] });
    }
  }
  if (forget.length) {
    add({ tier: 'A', code: 'worktree-prune', kind: 'prune', label: plural(forget.length, 'worktree record'),
      where: ['worktrees'], why: `folders missing, deleted or on a drive not mounted now: ${forget.map((w) => w.rawPath)
        .join(', ')}`, mine: true, judgedOn: forget.some((w) => !w.branch) ? home.name ?? null : null,
      actions: [{ type: 'worktree-prune', paths: forget.map((w) => w.rawPath),
        heads: Object.fromEntries(forget.map((w) => [w.rawPath, w.sha])) }] });
  }
  const live = linked.filter((w) => !w.prunable);
  const mainPath = allTrees.find((w) => w.main)?.path ?? top;
  await pool(live, 8, (w) => inspectWorktree(w, mainPath));
  for (const w of live) {
    const l = w.branch ? localJudged.get(w.branch) : null;
    let v = l?.v;
    let date = l?.b.date ?? null;
    if (!v) {
      const c = await content(home, w.sha);
      if (c.state === 'unknown') v = verdict('K', 'unknown', `detached; could not compare with the default branch: ${c.error}`);
      else {
        v = IN_DEFAULT.has(c.state) ? verdict('A', 'in-default', 'detached; code already in the default branch')
          : verdict('B', 'detached', 'detached at a commit not in the default branch', { lost: c.lost });
      }
      date = Number(await sgitOut(['log', '-1', '--format=%ct', w.sha]).catch(() => 0)) * 1000 || null;
    }
    const dirty = [...w.modified, ...w.untracked];
    const idle = w.lastUsed ? daysSince(w.lastUsed) : null;
    let { tier, code } = v;
    const why = [v.why];
    let branchStays = false;
    const fileNotes = w.localFiles?.length ? [`ignored ${listFiles(w.localFiles, 3)}, with no identical copy in the main folder`]
      : [];
    if (w.path === top) {
      [tier, code] = ['K', 'here'];
      why.unshift('you are working here');
    } else if (w.locked) {
      [tier, code] = ['K', 'locked'];
      why.unshift(`locked: ${w.locked}`);
    } else if (w.error) {
      [tier, code] = ['K', 'unknown'];
      why.unshift(`could not read it: ${w.error}`);
    } else if (code === 'gate') {
      // An unused folder of a long-lived branch may go; the branch stays.
      if (!dirty.length && idle !== null && idle >= opt.days) {
        [tier, code, branchStays] = ['C', 'gate-worktree', true];
        why.splice(0, 1, `worktree of a long-lived branch, unused ${idle} d; the branch stays`);
        why.push(...fileNotes);
      }
    } else if (tier !== 'K') {
      if (dirty.length) why.push(`${uncommitted(w)} not committed`);
      why.push(...fileNotes);
      if (opt.inUse.includes(w.path)) why.push('an open session works here');
      else if (w.lastUsed && Date.now() - w.lastUsed < 86_400_000) why.push(`used ${ago(w.lastUsed)}`);
      if (why.length > 1 && tier === 'A') tier = 'B';
    }
    // Removing these would delete what no check here covers: submodules' own commits and files, or more ignored files
    // than were checked one by one.
    let hint = null;
    if (tier !== 'K' && (w.submodules || w.capped)) {
      [tier, code] = ['K', w.submodules ? 'submodules' : 'too-big'];
      const what = w.submodules ? 'has submodules checked out' : 'holds ignored folders too big to check file by file';
      why.unshift(what);
      hint = `The worktree ${w.rawPath} ${what}, so the clean-up leaves it; \`git worktree remove `
        + `${w.submodules || dirty.length ? '--force ' : ''}${quote(w.rawPath)}\` removes it.`;
    }
    const actions = [{ type: 'worktree', path: w.rawPath, branch: w.branch, sha: w.sha, dirty, localFiles: w.localFiles ?? [] }];
    const where = ['worktree'];
    let remote = null;
    if (w.branch && !branchStays) {
      where.push('local');
      if (tier !== 'K' && l) {
        actions.push({ type: 'local', name: w.branch, sha: l.b.sha });
        remote = joinRemote(l, tier);
        if (remote) {
          actions.push(remoteAction(remote));
          where.push(remote.r.name);
        }
      }
    }
    if (w.branch) joined.add(`local/${w.branch}`);
    add({ tier, code, kind: 'worktree', label: w.branch ?? `(detached ${w.sha.slice(0, 7)})`, where, path: w.rawPath,
      why: why.join('; '), lost: branchStays ? null : v.lost, pr: prOf(v), date, owner: 'you', mine: true, dirty, actions,
      sizeOf: tier === 'K' ? null : w.path, closePr: v.closePr && remote ? closeAction(remote.r, v, remote.b) : null, hint,
      judgedOn: judgedOn(v, l?.r ?? home), ...unrelatedCopy(remote) });
  }
}

// Local branches outside worktrees.
if (opt.only.has('local')) {
  for (const b of locals) {
    if (joined.has(`local/${b.name}`)) continue;
    const l = localJudged.get(b.name);
    const { v } = l;
    const tree = b.worktree ? treeByPath.get(b.worktree) : null;
    if (tree?.main) {
      const hint = v.tier === 'A' && home.default ? `\`${b.name}\` is merged but checked out in the main folder; \`git switch `
        + `${quote(home.default)} && git branch -D ${quote(b.name)}\` deletes it.` : null;
      add({ tier: 'K', code: 'current', kind: 'local', label: b.name, where: ['local'], why: `checked out in the main `
        + `folder; ${v.why}`, hint, pr: prOf(v), date: b.date, owner: 'you', mine: true, actions: [] });
      continue;
    }
    // Git deletes no branch a worktree holds, so the worktrees part covers it; a scan that leaves worktrees out keeps it
    // and says so. A missing worktree's record stays when its git folder holds submodules.
    if (tree && (!tree.prunable || recordHasModules(common, tree.rawPath))) {
      if (!opt.only.has('worktrees')) {
        add({ tier: 'K', code: 'worktree', kind: 'local', label: b.name, where: ['local'], why: `in the worktree `
          + `${tree.rawPath}; ${v.why}`, pr: prOf(v), date: b.date, owner: 'you', mine: true, actions: [] });
      }
      continue;
    }
    const where = ['local'];
    const actions = [];
    if (tree) actions.push({ type: 'worktree-prune', paths: [tree.rawPath], heads: { [tree.rawPath]: tree.sha } });
    actions.push({ type: 'local', name: b.name, sha: b.sha });
    const remote = joinRemote(l, v.tier);
    if (remote) {
      actions.push(remoteAction(remote));
      where.push(remote.r.name);
    }
    add({ tier: v.tier, code: v.code, kind: 'local', label: b.name, where, why: tree ? `${v.why}; its worktree folder is `
      + 'missing' : v.why, lost: v.lost, pr: prOf(v), date: b.date, owner: 'you', mine: true, actions,
      closePr: v.closePr && remote ? closeAction(remote.r, v, remote.b) : null, judgedOn: judgedOn(v, l.r),
      ...unrelatedCopy(remote) });
  }
}

// Remote branches not joined to a local branch.
if (opt.only.has('remote')) {
  for (const [key, judged] of remoteJudged) {
    if (joined.has(key)) continue;
    const { r, b, v } = judged;
    add({ tier: v.tier, code: v.code, kind: 'remote', label: b.name, where: [r.name], why: v.why, lost: v.lost,
      pr: prOf(v), date: b.date, owner: owner(v, b) ?? b.author, user: userOf(v, b), mine: mine(r, v, b),
      unrelated: v.code === 'unrelated', actions: [remoteAction(judged)], closePr: v.closePr ? closeAction(r, v, b) : null,
      remote: r.name, judgedOn: judgedOn(v, r) });
  }
}

// Folders of earlier clean-ups, with their undo data, once RECORD_DAYS old. Only a scan of every part offers them, and
// the scratch repositories beside them are not theirs.
const RECORD_DAYS = 90;
if (PARTS.every((part) => opt.only.has(part))) {
  const root = join(common, 'prune-branches');
  const old = (existsSync(root) ? readdirSync(root) : []).filter((name) => !name.startsWith('.')).map((name) => join(root, name))
    .filter((path) => statSync(path).isDirectory() && daysSince(statSync(path).mtimeMs) >= RECORD_DAYS);
  if (old.length) {
    add({ tier: 'A', code: 'records', kind: 'records', label: plural(old.length, 'old clean-up record'), where: ['.git'],
      why: `undo data of clean-ups over ${RECORD_DAYS} days old`, mine: true, sizeOf: old,
      actions: [{ type: 'records', paths: old }] });
  }
}

// Stashes.
if (opt.only.has('stashes')) {
  const out = await gitOut(['stash', 'list', '--format=%gd%x09%H%x09%ct%x09%gs']);
  for (const line of out.split('\n').filter(Boolean)) {
    const [ref, sha, time, subject] = line.split('\t');
    const date = Number(time) * 1000;
    const stale = daysSince(date) >= opt.days;
    const shown = await git(['stash', 'show', '--include-untracked', '--shortstat', sha], { ok: [0, 1, 128] });
    add({ tier: stale ? 'C' : 'K', code: stale ? 'stash' : 'recent-stash', kind: 'stash', label: ref, where: ['stash'],
      why: subject, lost: stat(shown.stdout), date, owner: 'you', mine: true, actions: [{ type: 'stash', sha, message: subject }] });
  }
}

// Tracking refs of branches the remote no longer has, as `git remote prune --dry-run` lists them.
if (opt.only.has('local')) {
  for (const r of remotes.filter((remote) => remote.name && !remote.offline)) {
    const listed = await git(['remote', 'prune', '--dry-run', r.name], { ok: [0, 1, 128] });
    const names = [...listed.stdout.matchAll(/^ \* \[would prune\] (\S+)$/gm)].map((match) => match[1]);
    // Prune names refs by the remote's fetch refspec, which may map its branches into refs/heads; only refs under
    // refs/remotes/<remote>/ are tracking refs.
    const prefix = `refs/remotes/${r.name}/`;
    const wanted = names.map((name) => (name.startsWith('refs/') ? name : `refs/remotes/${name}`))
      .filter((ref) => ref.startsWith(prefix));
    const refs = (await pool(wanted, 8, async (ref) => ({ ref,
      sha: (await git(['rev-parse', '--verify', '--quiet', ref], { ok: [0, 1] })).stdout.trim() }))).filter((ref) => ref.sha);
    const shown = refs.slice(0, 10).map(({ ref }) => `\`${ref.slice(prefix.length)}\``).join(', ');
    if (refs.length) add({ tier: 'A', code: 'tracking', kind: 'tracking', label: `${refs.length} tracking ref${refs.length === 1 ? '' : 's'}`,
      where: [r.name], why: `branches already deleted on \`${r.name}\`: ${shown}${refs.length > 10 ? ', …' : ''}`, mine: true,
      actions: [{ type: 'tracking', remote: r.name, refs }] });
  }
}

for (const item of items) item.hidden = outOfScope(item.tier, item.mine, item.unrelated);

// Teammates who have left the organisation, for the owner column.
if (opt.everyone) {
  for (const r of remotes.filter((remote) => remote.org && remote.github)) {
    const state = await gh(['api', '--hostname', r.github.host, `user/memberships/orgs/${r.org}`, '--jq', '.state'])
      .catch(() => '');
    if (state.trim() !== 'active') continue;
    const users = [...new Set(items.filter((i) => i.remote === r.name && i.user && !i.mine && i.tier !== 'K')
      .map((i) => i.user))];
    const left = new Set();
    await pool(users, 4, async (user) => {
      const failure = await gh(['api', '--hostname', r.github.host, `orgs/${r.org}/members/${user}`])
        .then(() => '', (error) => error.message);
      if (/HTTP 404/.test(failure)) left.add(user);
    });
    for (const item of items) if (item.remote === r.name && left.has(item.user)) item.left = true;
  }
}

// Disk space of the worktrees on offer.
await pool(items.filter((i) => i.sizeOf && !i.hidden), 4, async (item) => {
  item.sizeKB = await diskSize(item.sizeOf);
});

// PR descriptions that show files from an unrelated branch, such as one holding PR screenshots. Only PRs open while the
// branch was written can link to it, so the search covers those, up to 500.
const SEARCH_QUERY = `query($q:String!,$cursor:String){search(query:$q,type:ISSUE,first:100,after:$cursor){
  pageInfo{hasNextPage endCursor} nodes{... on PullRequest{number body}}}}`;
for (const item of items.filter((i) => i.unrelated && !i.hidden && i.tier === 'C')) {
  const r = remoteByName.get(item.remote);
  if (!r?.github || r.unread) continue;
  const branch = item.branch ?? item.label;
  const times = (await sgitOut(['log', '--format=%ct', `refs/remotes/${r.name}/${branch}`])).split('\n').map(Number);
  const day = (seconds) => new Date(seconds * 1000).toISOString().slice(0, 10);
  const q = `repo:${r.full} is:pr created:<=${day(Math.max(...times) + 86_400)} updated:>=${day(Math.min(...times) - 86_400)}`;
  const linked = [];
  let cursor = null;
  let capped = false;
  for (let page = 0; ; page++) {
    const data = await graphql(r.github.host, SEARCH_QUERY, { q, cursor }).catch(() => null);
    if (!data) break;
    for (const pr of data.search.nodes) if (pr.body?.includes(`/${branch}/`)) linked.push(pr.number);
    if (!data.search.pageInfo.hasNextPage) break;
    if (page === 4) {
      capped = true;
      break;
    }
    cursor = data.search.pageInfo.endCursor;
  }
  if (linked.length) {
    const list = linked.slice(0, 5).map((n) => `#${n}`).join(', ');
    item.why += `; ${capped ? 'at least ' : ''}${linked.length} PR description${linked.length === 1 ? ' links' : 's link'} to `
      + `its files (${list}${linked.length > 5 ? ', …' : ''}); those links break`;
  }
}

// --- IDs and output ----------------------------------------------------------------------------------------------

const KIND_ORDER = { worktree: 0, local: 1, remote: 2, stash: 3, tracking: 4, prune: 5, records: 6 };
// A items show as one line per group and C items by kind of decision, so each group's IDs run in sequence.
const groupOf = (item) => `${KIND_ORDER[item.kind]} ${item.code} ${item.where.join(',')}`;
const C_TEXT = { 'stale-pr': 'stale PRs to close', closed: 'closed without merge', 'local-only': 'never pushed',
  stale: 'stale without a PR', unrelated: 'with unrelated history', 'gate-worktree': 'unused worktrees of long-lived branches',
  stash: 'old stashes' };
const C_ORDER = Object.keys(C_TEXT);
const cRank = (item) => (C_ORDER.includes(item.code) ? C_ORDER.indexOf(item.code) : C_ORDER.length);
const visible = items.filter((i) => !i.hidden && i.tier !== 'K');
for (const tier of ['A', 'B', 'C']) {
  const list = visible.filter((i) => i.tier === tier).sort((x, y) => (tier === 'C' ? cRank(x) - cRank(y) : 0)
    || KIND_ORDER[x.kind] - KIND_ORDER[y.kind]
    || (tier === 'A' ? groupOf(x).localeCompare(groupOf(y)) : 0) || (y.sizeKB ?? 0) - (x.sizeKB ?? 0)
    || (x.date ?? 0) - (y.date ?? 0) || x.label.localeCompare(y.label));
  list.forEach((item, i) => {
    item.id = `${tier}${i + 1}`;
  });
}
const byTier = (tier) => visible.filter((i) => i.tier === tier).sort((x, y) => Number(x.id.slice(1)) - Number(y.id.slice(1)));
const kept = items.filter((i) => i.tier === 'K');
const hidden = items.filter((i) => i.hidden);

const cell = (text) => String(text ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
const short = (text, max = 48) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
const prCell = (pr) => (pr ? `#${pr.number} ${cell(short(pr.title))} (${pr.state.toLowerCase()})` : '');
const whoCell = (item) => [item.date ? age(item.date) : '', item.owner ? (item.mine ? 'you' : `${item.owner}${item.left
  ? ' (left the org)' : ''}`) : ''].filter(Boolean).join(' · ');
const whereCell = (item) => `${item.where.join(', ')}${item.sizeKB ? ` · ${size(item.sizeKB)}` : ''}`;
// Branches and stashes are names; counts of refs or worktree records are plain text.
const labelCell = (item) => (['tracking', 'prune', 'records'].includes(item.kind) ? cell(item.label) : `\`${cell(item.label)}\``);
const whyCell = (item) => cell(`${item.why}${item.lost ? `; loses ${item.lost}` : ''}`);
const range = (list) => (list.length === 1 ? list[0].id : `${list[0].id}–${list.at(-1).id}`);
const sum = (list) => list.reduce((total, i) => total + (i.sizeKB ?? 0), 0);

const A_TEXT = {
  'pr-merged': 'PR merged', 'merged-more': 'PR merged, later commits also in the default branch',
  'in-default': 'code already in the default branch', tracking: 'branches already deleted on the remote',
  'worktree-prune': 'their folders are missing', records: 'undo data of old clean-ups',
};
function aLines(list) {
  const groups = new Map();
  for (const item of list) {
    const key = groupOf(item);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return [...groups.values()].map((group) => {
    const [first] = group;
    const n = group.length;
    const remote = first.where.find((where) => !['worktree', 'local'].includes(where));
    const copies = remote ? ` and ${n === 1 ? 'its' : 'their'} \`${remote}\` ${n === 1 ? 'copy' : 'copies'}` : '';
    let noun;
    if (first.kind === 'worktree' && !first.where.includes('local')) noun = plural(n, 'detached worktree');
    else if (first.kind === 'worktree') noun = `${plural(n, 'worktree')} with ${n === 1 ? 'its branch' : 'their branches'}${copies}`;
    else if (first.kind === 'local') noun = `${plural(n, 'local branch', 'local branches')}${copies}`;
    else if (first.kind === 'remote') noun = plural(n, `\`${first.where[0]}\` branch`, `\`${first.where[0]}\` branches`);
    else if (first.kind === 'tracking') noun = group.map((i) => `${i.label} of \`${i.where[0]}\``).join(', ');
    else noun = group.map((i) => i.label).join(', ');
    const space = sum(group) ? `, ${size(sum(group))}` : '';
    return `- ${range(group)} · ${noun}${space}: ${A_TEXT[first.code] ?? first.why}`;
  });
}

// For a long C list, which ranges hold which kind of decision, such as "39 stale PRs to close (C1–C39)".
function cGroups(list) {
  const groups = new Map();
  for (const item of list) {
    const text = C_TEXT[item.code] ?? item.code;
    if (!groups.has(text)) groups.set(text, []);
    groups.get(text).push(item);
  }
  const left = list.filter((i) => i.left).length;
  return `${[...groups].map(([text, group]) => `${group.length} ${text} (${range(group)})`).join(', ')}${left
    ? `; ${left} by people who left the organisation` : ''}`;
}

function table(list, limit) {
  const shown = limit ? list.slice(0, limit) : list;
  const rows = ['| ID | Branch | PR | Why · what would be lost | Last commit |', '|---|---|---|---|---|',
    ...shown.map((i) => `| ${i.id} | ${labelCell(i)} · ${whereCell(i)} | ${prCell(i.pr)} | ${whyCell(i)} | ${whoCell(i)} |`)];
  if (shown.length < list.length) rows.push('', `…and ${list.length - shown.length} more, ${list[shown.length].id}–${list.at(-1).id}, in the full report.`);
  return rows;
}

// Each kept reason, for one item and for more.
const KEPT_TEXT = { gate: ['long-lived or protected'], open: ['with an open PR', 'with open PRs'],
  base: ['base of an open PR', 'bases of open PRs'], recent: [`newer than ${opt.days} days`],
  'closed-recent': [`PR closed in the last ${opt.grace} days`, `PRs closed in the last ${opt.grace} days`],
  current: ['checked out in the main folder'], here: ['where you are working'], worktree: ['in a worktree', 'in worktrees'],
  locked: ['locked worktree', 'locked worktrees'],
  submodules: ['worktree with submodules', 'worktrees with submodules'],
  'too-big': ['worktree too big to check', 'worktrees too big to check'],
  'recent-stash': [`stash newer than ${opt.days} days`, `stashes newer than ${opt.days} days`],
  unknown: ['could not be compared'], unread: ['on a remote whose PRs could not be read'],
  'push-elsewhere': ['on a remote that pushes elsewhere'], 'no-push': ['on a remote you cannot push to'],
  unscanned: ['tracking a remote not scanned'] };
function keptLine() {
  const counts = new Map();
  for (const item of kept) counts.set(item.code, (counts.get(item.code) ?? 0) + 1);
  const gateNames = [...new Set(kept.filter((i) => i.code === 'gate').map((i) => `\`${i.label}\``))];
  const text = (code, n) => {
    const [one, many = one] = KEPT_TEXT[code] ?? [code];
    return n === 1 ? one : many;
  };
  const order = Object.keys(KEPT_TEXT);
  const parts = [...counts].sort(([x], [y]) => order.indexOf(x) - order.indexOf(y))
    .map(([code, n]) => `${n} ${text(code, n)}${code === 'gate'
      ? ` (${gateNames.slice(0, 4).join(', ')}${gateNames.length > 4 ? ', …' : ''})` : ''}`);
  return `🔒 **Kept ${kept.length}**: ${parts.join(', ')}.`;
}

const A = byTier('A');
const B = byTier('B');
const C = byTier('C');
const offers = remotes.filter((r) => r.github && r.autoDelete === false && r.admin);
// Each question with the answer its example shows.
const questions = [];
if (A.length) questions.push([`Delete ${A.length === 1 ? 'the' : `all ${A.length}`} ✅ A item${A.length === 1 ? '' : 's'}? \`yes\` or \`no\``, 'yes']);
if (B.length) questions.push([`Which ⚠️ B items too? IDs${B.length > 2 ? ' or ranges such as `B1-B3`' : ''}, \`all\` or \`none\``,
  'none']);
if (C.length) questions.push([`Which ❓ C items too? IDs${C.length > 2 ? ' or ranges such as `C1-C3`' : ''}, \`all\` or \`none\``,
  C.length > 1 ? `${C[0].id} ${C[1].id}` : C[0].id]);
for (const r of offers) questions.push([`Turn on auto-delete of merged branches for \`${r.full}\`? \`yes\` or \`no\``, 'yes']);
const example = questions.map(([, answer], i) => `${i + 1} ${answer}`).join(', ');
const waiting = `⏸️ **Waiting for your answer: ${questions.length} question${questions.length === 1 ? '' : 's'}`;

const stampText = started.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const syncText = !opt.sync ? 'not synced' : syncNotes.length ? `synced: ${syncNotes.join('; ')}` : 'synced, nothing was behind';
const remoteText = remotes.filter((r) => r.name).map((r) => `\`${r.name}\`${r.full ? ` \`${r.full}\`` : ''} · default `
  + `\`${r.default ?? '?'}\`${r.github ? ` · auto-delete ${r.autoDelete === true ? 'on' : r.autoDelete === false ? 'off'
    : 'unknown'}` : ' · git only'}`);
const reportPath = join(opt.out ?? join(common, 'prune-branches', started.toISOString().replace(/[-:]/g, '')
  .replace(/\..*/, '').replace('T', '-')), 'report.md');
const outDir = resolve(reportPath, '..');

const chat = [];
if (questions.length) chat.push(`${waiting}, at the end.**`, '');
chat.push(`**Branch clean-up** · ${remoteText.join(' · ') || 'no remote'} · checked ${stampText} · ${syncText}`, '');
for (const note of notes) chat.push(`> ${note}.`, '');
for (const r of remotes.filter((remote) => remote.note)) chat.push(`> ${r.note}.`, '');
// The space column shows only when worktrees are on offer.
const frees = sum(visible) > 0;
const tierRow = (title, list) => `| ${title} | ${list.length} |${frees ? ` ${sum(list) ? size(sum(list)) : ''} |` : ''}`;
chat.push(frees ? '| | Items | Frees |' : '| | Items |', frees ? '|---|---|---|' : '|---|---|',
  tierRow('✅ A · safe to delete', A), tierRow('⚠️ B · check first', B), tierRow('❓ C · your call', C),
  `| 🔒 Kept | ${kept.length} |${frees ? ' |' : ''}`, '');
if (A.length) chat.push(`**✅ A · safe to delete**: their code is in the default branch, or nothing is left ([full report](${reportPath}))`, ...aLines(A), '');
if (B.length) chat.push('**⚠️ B · check first**', '', ...table(B, 20), '');
if (C.length) chat.push(`**❓ C · your call**${C.length > 10 ? `: ${cGroups(C)}` : ''}`, '', ...table(C, 20), '');
chat.push(keptLine(), '');
if (kept.some((i) => i.code === 'worktree')) {
  chat.push('`/prune-branches worktrees` checks the branches in worktrees with their worktrees.', '');
}
for (const item of kept.filter((i) => i.hint)) chat.push(item.hint, '');
for (const r of remotes.filter((remote) => remote.github && remote.autoDelete === false && !remote.admin)) {
  chat.push(`Auto-delete of merged branches is off for \`${r.full}\`; a repository admin can turn it on in Settings → General.`, '');
}
if (hidden.length) {
  const prs = hidden.filter((i) => i.closePr).length;
  chat.push(`**Hidden**: ${plural(hidden.length, 'unmerged branch', 'unmerged branches')} of teammates${prs ? `, ${prs} with `
    + 'stale PRs' : ''}; \`/prune-branches everyone\` lists them.`, '');
}
if (questions.length) {
  chat.push(`${waiting}.** Answer by number, such as \`${example}\`.`, ...questions.map(([q], i) => `${i + 1}. ${q}`));
} else {
  chat.push('Nothing to clean up.');
}

const report = [`# Branch clean-up · ${stampText}`, '',
  `${remoteText.join('  \n')}  \nStale: last commit ${opt.days} days ago or ${opt.behind} commits behind; closed PRs kept `
  + `${opt.grace} days; ${opt.everyone ? 'everyone\'s branches' : 'your branches and anyone\'s merged ones'}. `
  + `${syncText[0].toUpperCase()}${syncText.slice(1)}.`, ''];
for (const [title, list] of [['✅ A · safe to delete', A], ['⚠️ B · check first', B], ['❓ C · your call', C]]) {
  if (list.length) report.push(`## ${title} (${list.length})`, '', ...table(list), '');
}
const plainTable = (list) => ['| Branch | PR | Why | Last commit |', '|---|---|---|---|',
  ...list.map((i) => `| ${labelCell(i)} · ${whereCell(i)} | ${prCell(i.pr)} | ${whyCell(i)} | ${whoCell(i)} |`)];
if (kept.length) report.push(`## 🔒 Kept (${kept.length})`, '', ...plainTable(kept), '');
if (hidden.length) report.push(`## Hidden: teammates' unmerged branches (${hidden.length})`, '', '`everyone` lists them with IDs.', '',
  ...plainTable(hidden), '');

// The branches each remote's merged verdicts rest on, as the scan saw them: its default branch, the long-lived branches
// PRs merged into, and a fork's parent's default branch. prune.mjs skips those items when one was rewritten since.
const basesOf = (r) => [
  ...(r.default && r.defaultSha ? [{ url: r.url, branch: r.default, sha: r.defaultSha, label: `\`${r.name}/${r.default}\`` }]
    : []),
  ...[...(r.gateBases ?? [])].map(([branch, sha]) => ({ url: r.url, branch, sha, label: `\`${r.name}/${branch}\`` })),
  ...(r.parentSha ? [{ url: r.parent.url, branch: r.parent.default, sha: r.parentSha,
    label: `\`${r.parent.default}\` of \`${r.parent.full}\`` }] : []),
];

const plan = {
  version: 2, created: started.toISOString(), top, common, options: { ...opt, only: [...opt.only] }, gateExtra,
  remotes: remotes.filter((r) => r.name).map((r) => ({ name: r.name, url: r.url, host: r.github?.host ?? null,
    repo: r.full ?? null, default: r.default, defaultSha: r.offline ? null : r.defaultSha ?? null,
    autoDelete: r.autoDelete ?? null, admin: r.admin ?? false, push: r.push ?? null, unread: Boolean(r.unread),
    offline: Boolean(r.offline), bases: basesOf(r) })),
  autoDeleteOffers: offers.map((r) => ({ remote: r.name, host: r.github.host, repo: r.full })),
  items: visible.sort((x, y) => RANK[x.tier] - RANK[y.tier] || Number(x.id.slice(1)) - Number(y.id.slice(1)))
    .map(({ sizeOf: _sizeOf, mine: _mine, hidden: _hidden, ...item }) => ({ ...item, actions: item.closePr
      ? [...item.actions.filter((a) => a.type !== 'remote'), item.closePr] : item.actions })),
};

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'plan.json'), `${JSON.stringify(plan, null, 1)}\n`);
writeFileSync(reportPath, `${report.join('\n')}\n`);
writeFileSync(join(outDir, 'chat.md'), `${chat.join('\n')}\n`);
progress(`Wrote ${outDir}/plan.json, report.md and chat.md`);
console.log(chat.join('\n'));
