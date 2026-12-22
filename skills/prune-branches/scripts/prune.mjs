#!/usr/bin/env node
// prune.mjs: carries out the items of a scan.mjs plan that the user chose, checking each one again first.
//
//   node prune.mjs <plan.json> <ids>... [--check] [--force <ids>] [--auto-delete <remote>]...
//
// <ids> are plan IDs such as A3, ranges such as C2-C4, or a whole tier: A, B or C, separated by spaces or commas.
// --check prints what a run would do and changes nothing. --force <ids> lets those worktrees go with the uncommitted
// changes and ignored files a --check run listed; a worktree whose files changed since that check is skipped.
// --auto-delete <remote> turns on GitHub's deletion of merged branches for that remote's repository.
//
// Long-lived branches are refused whatever the plan says. Anything that changed since the scan is skipped: a branch or
// worktree that moved, a PR closed, reopened or active again, a branch that became the head or base of an open PR, and a
// branch judged merged when the branch it was judged against, such as main, was rewritten since. Before deleting
// anything it copies the commits it deletes into a bundle beside the plan, and as it goes it writes undo.sh there,
// which restores the branches, worktrees, PRs, stashes and the setting. Files never committed in a removed worktree
// cannot come back.
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fetchConfig, firstLine, gateOf, git, gitOut, graphql, listFiles, plural, pool, quote, real, recordHasModules, run,
  sameRepoUrl, scratchRepo, size, worktreeState, worktrees } from './lib.mjs';

const usage = 'usage: node prune.mjs <plan.json> <ids>... [--check] [--force <ids>] [--auto-delete <remote>]...';
const opt = { check: false, ids: [], force: [], autoDelete: [] };
let planPath = null;
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg === '--check') {
    opt.check = true;
  } else if (arg === '--force' || arg === '--auto-delete') {
    const value = args[++i];
    if (value === undefined) fail(usage, 2);
    (arg === '--force' ? opt.force : opt.autoDelete).push(...value.split(/[\s,]+/).filter(Boolean));
  } else if (arg.startsWith('--')) {
    fail(usage, 2);
  } else if (planPath === null) {
    planPath = resolve(arg);
  } else {
    opt.ids.push(...arg.split(/[\s,]+/).filter(Boolean));
  }
}
if (!planPath || (!opt.ids.length && !opt.autoDelete.length)) fail(usage, 2);

function fail(message, code = 1) {
  console.error(message);
  process.exit(code);
}

let plan;
try {
  plan = JSON.parse(readFileSync(planPath, 'utf8'));
} catch (error) {
  fail(`Cannot read the plan: ${firstLine(error.message)}`);
}
if (plan.version !== 2) fail('This plan comes from another version of scan.mjs; scan again.');
const hours = (Date.now() - Date.parse(plan.created)) / 3_600_000;
if (!(hours < 24)) fail(`This plan is ${Math.floor(hours)} hours old; scan again.`);
try {
  process.chdir(plan.top);
} catch {
  fail(`${plan.top} is gone; scan again.`);
}
const common = await gitOut(['rev-parse', '--path-format=absolute', '--git-common-dir']).catch(() => '');
if (!common || real(common) !== real(plan.common)) fail(`${plan.top} is not the repository this plan was made for; scan again.`);

// --- What to do ---------------------------------------------------------------------------------------------------

const byId = new Map(plan.items.filter((item) => item.id).map((item) => [item.id, item]));

// IDs as short runs: A1–A4 B2 C1–C3.
function compact(ids) {
  const runs = [];
  for (const tier of ['A', 'B', 'C']) {
    const nums = [...ids].filter((id) => id[0] === tier).map((id) => Number(id.slice(1))).sort((x, y) => x - y);
    for (let i = 0; i < nums.length; i++) {
      let j = i;
      while (nums[j + 1] === nums[j] + 1) j++;
      runs.push(j > i ? `${tier}${nums[i]}–${tier}${nums[j]}` : `${tier}${nums[i]}`);
      i = j;
    }
  }
  return runs.join(' ');
}

function expand(tokens) {
  const ids = new Set();
  for (const raw of tokens) {
    const token = raw.toUpperCase().replace(/[–—]/g, '-');
    if (/^[ABC]$/.test(token)) {
      for (const id of byId.keys()) if (id[0] === token) ids.add(id);
      continue;
    }
    const match = token.match(/^([ABC])(\d+)(?:-\1?(\d+))?$/);
    if (!match) fail(`${raw} is not an ID; use IDs such as A3, ranges such as C2-C4, or a whole tier: A, B or C.`);
    const [from, to] = [Number(match[2]), Number(match[3] ?? match[2])].sort((x, y) => x - y);
    for (let n = from; n <= to; n++) {
      if (!byId.has(`${match[1]}${n}`)) fail(`This plan has no ${match[1]}${n}; its IDs are ${compact(byId.keys()) || 'none'}.`);
      ids.add(`${match[1]}${n}`);
    }
  }
  return ids;
}
const chosen = expand(opt.ids);
const forced = expand(opt.force);
const stray = [...forced].filter((id) => !chosen.has(id));
if (stray.length) fail(`--force names ${stray.join(', ')}, which ${stray.length === 1 ? 'is' : 'are'} not among the IDs to do.`);
const items = plan.items.filter((item) => chosen.has(item.id));
const offers = opt.autoDelete.map((name) => plan.autoDeleteOffers.find((offer) => offer.remote === name)
  ?? fail(`Auto-delete is not on offer for ${name}: it is on already, ${name} is not on GitHub, or you are not an admin there.`));

// --- Checks -------------------------------------------------------------------------------------------------------

const refSha = async (ref) => (await git(['rev-parse', '--verify', '--quiet', ref], { ok: [0, 1] })).stdout.trim();
const branchOf = (a) => (a.type === 'remote' ? a.name : a.branch);
const errorText = (error) => firstLine(error.stderr || error.message);

let scratch = null;
let scratchReady = null;
let scratchEnv = {};
process.on('exit', () => scratch && rmSync(scratch, { recursive: true, force: true }));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(130));

// Git in a scratch repository, made on first use, that reads this one's objects and fetches without changing it.
async function sgit(more, options = {}) {
  scratchReady ??= (async () => {
    scratchEnv = await fetchConfig();
    scratch = await scratchRepo(plan.common);
  })();
  await scratchReady;
  return git([`--git-dir=${scratch}`, '-c', 'gc.auto=0', ...more], { ...options, env: { ...scratchEnv, ...options.env } });
}

// What a remote holds now: its branches and default branch and, on GitHub, the open PRs that have each branch to delete
// as their head, from any repository, or as their base. `reason` stops every action on the remote; `noDelete` stops
// deletions and PR closes only, as tracking refs need neither push access nor PRs.
async function remoteNow(name, branches) {
  const r = plan.remotes.find((remote) => remote.name === name);
  const now = { heads: new Map(), prs: new Map(), bases: new Map(), reason: null, noDelete: null };
  const url = await gitOut(['remote', 'get-url', name]).catch(() => null);
  if (!r || url !== r.url) return { ...now, reason: `\`${name}\` points elsewhere now; scan again` };
  const listed = await git(['ls-remote', '--symref', name, 'HEAD', 'refs/heads/*'], { ok: [0, 128] });
  if (listed.code !== 0) return { ...now, reason: `could not reach \`${name}\`: ${firstLine(listed.stderr)}`, unreachable: true };
  for (const line of listed.stdout.split('\n')) {
    const symref = line.match(/^ref: refs\/heads\/(.+)\tHEAD$/);
    const head = line.match(/^([0-9a-f]+)\trefs\/heads\/(.+)$/);
    if (symref) now.default = symref[1];
    else if (head) now.heads.set(head[2], head[1]);
  }
  // A second url, or a pushurl, would take the deletions to repositories the scan never read.
  const elsewhere = [];
  for (const push of (await gitOut(['remote', 'get-url', '--push', '--all', name])).split('\n').filter(Boolean)) {
    if (!(await sameRepoUrl(url, push))) elsewhere.push(push);
  }
  if (elsewhere.length) now.noDelete = `\`${name}\` pushes to ${elsewhere.join(', ')}, which is not where it fetches from`;
  else if (r.unread || (r.host && !r.repo)) now.noDelete = `the scan could not read \`${name}\` on GitHub, so its PRs are unknown`;
  else if (r.push === false) now.noDelete = `you cannot push to \`${r.repo}\``;
  if (now.noDelete || !r.repo || !branches.length) return now;
  const [owner, repo] = r.repo.split('/');
  try {
    for (let i = 0; i < branches.length; i += 40) {
      const chunk = branches.slice(i, i + 40);
      const fields = chunk.map((branch, j) => `h${j}:ref(qualifiedName:${JSON.stringify(`refs/heads/${branch}`)}){`
        + 'associatedPullRequests(states:OPEN,first:20){nodes{number headRefOid updatedAt baseRepository{nameWithOwner}}}} '
        + `b${j}:pullRequests(states:OPEN,baseRefName:${JSON.stringify(branch)},first:1){nodes{number}}`).join(' ');
      const data = (await graphql(r.host, `query($owner:String!,$name:String!){repository(owner:$owner,name:$name){`
        + `${fields}}}`, { owner, name: repo })).repository;
      chunk.forEach((branch, j) => {
        now.prs.set(branch, data[`h${j}`]?.associatedPullRequests.nodes ?? []);
        now.bases.set(branch, data[`b${j}`].nodes[0] ?? null);
      });
    }
  } catch (error) {
    return { ...now, noDelete: `could not read the open PRs of ${r.repo}: ${firstLine(error.message)}` };
  }
  return now;
}

const trees = await worktrees();
const treeAt = new Map(trees.map((w) => [w.path, w]));
const mainPath = trees.find((w) => w.main)?.path ?? plan.top;
const heldBy = new Map(trees.filter((w) => w.branch).map((w) => [w.branch, w.path]));
const actions = items.flatMap((item) => item.actions);
const leaving = new Set(actions.flatMap((a) => (a.type === 'worktree' ? [a.path] : a.type === 'worktree-prune' ? a.paths : []))
  .map(real));
// The remotes the chosen items act on or were judged merged against, as they are now.
const remotesNow = new Map();
for (const name of new Set([...actions.map((a) => a.remote), ...items.map((item) => item.judgedOn)].filter(Boolean))) {
  const branches = actions.filter((a) => a.remote === name && (a.type === 'remote' || a.type === 'close-pr')).map(branchOf);
  remotesNow.set(name, await remoteNow(name, [...new Set(branches)]));
}

// Why the items judged merged against a remote's branches must stay: a branch the scan judged them against, such as main,
// develop or a fork's parent, was rewritten or deleted since, so their code may be gone from it. A branch that only moved
// on still holds it.
async function baseProblem(name) {
  const r = plan.remotes.find((remote) => remote.name === name);
  const now = remotesNow.get(name);
  for (const [i, base] of (r?.bases ?? []).entries()) {
    let live;
    if (base.url === r.url) {
      // A scan that could not reach the remote judged against this repository's copy of its branches.
      if (now.unreachable && r.offline) live = await refSha(`refs/remotes/${name}/${base.branch}`) || null;
      else if (now.reason) return now.reason;
      else live = now.heads.get(base.branch) ?? null;
    } else {
      const listed = await git(['ls-remote', base.url, `refs/heads/${base.branch}`], { ok: [0, 128] });
      if (listed.code !== 0) return `could not reach ${base.label}: ${firstLine(listed.stderr)}`;
      live = listed.stdout.split('\n').map((line) => line.split('\t')).find(([, ref]) => ref === `refs/heads/${base.branch}`)?.[0]
        ?? null;
    }
    if (live === base.sha) continue;
    if (!live) return `${base.label} is gone since the scan; scan again`;
    let ancestor = await sgit(['merge-base', '--is-ancestor', base.sha, live], { ok: [0, 1, 128] });
    if (ancestor.code === 128) {
      const ref = `refs/live/${name}/${i}`;
      const fetched = await sgit(['fetch', '-q', '--no-tags', base.url, `+refs/heads/${base.branch}:${ref}`], { ok: [0, 1, 128] });
      if (fetched.code !== 0) return `could not reach ${base.label}: ${firstLine(fetched.stderr)}`;
      ancestor = await sgit(['merge-base', '--is-ancestor', base.sha, ref], { ok: [0, 1, 128] });
    }
    if (ancestor.code !== 0) return `${base.label} was rewritten since the scan; scan again`;
  }
  return null;
}
const baseProblems = new Map();
for (const name of new Set(items.map((item) => item.judgedOn).filter(Boolean))) {
  const problem = await baseProblem(name).catch((error) => `could not check the branches of \`${name}\`: ${errorText(error)}`);
  baseProblems.set(name, problem);
}
const outDir = dirname(planPath);
const recordsDir = join(real(plan.common), 'prune-branches');
const longLived = (name) => `\`${name}\` is a long-lived branch, which prune-branches never deletes`;
const prList = (prs) => prs.map((pr) => `#${pr.number}`).join(', ');

// Why a worktree record whose folder is missing must stay, or null when it can go.
function recordProblem(a, w, path) {
  if (!w.prunable) return `the folder ${path} is back; scan again`;
  if (a.heads[path] !== w.sha) return `the worktree record of ${path} moved to another commit since the scan; scan again`;
  if (recordHasModules(plan.common, path)) {
    return 'its git folder holds the repositories of its submodules, which no undo brings back; remove it yourself';
  }
  return null;
}

// {state, dirty, force, needsForce} for a worktree that can go, or {skip} with the reason it must stay.
async function checkWorktree(a, w) {
  if (w.main) return { skip: 'it is the main folder of the repository' };
  if (w.path === real(plan.top)) return { skip: 'the clean-up runs from this folder' };
  if (w.prunable) return { skip: 'its folder is missing; the next scan offers to forget it' };
  if (w.locked) return { skip: `it is locked: ${w.locked}` };
  if (w.sha !== a.sha || w.branch !== a.branch) return { skip: 'it moved to another commit or branch since the scan; scan again' };
  const state = await worktreeState(w.path, mainPath);
  if (state.error) return { skip: `could not read it: ${state.error}` };
  if (state.submodules) {
    return { skip: 'it has submodules checked out, whose own commits and files no undo brings back; remove it yourself' };
  }
  if (state.capped) return { skip: 'it holds ignored folders too big to check file by file; remove it yourself' };
  const dirty = [...state.modified, ...state.untracked];
  // Git refuses a worktree with changes unless forced; the checks here stand in for its own.
  return { state, dirty, force: dirty.length > 0, needsForce: dirty.length + state.localFiles.length > 0 };
}

// {} when an action can go ahead, {gone} when it is done already, {skip} with the reason when it must not.
async function check(a) {
  if (a.type === 'worktree-prune') {
    const paths = [];
    const saves = [];
    for (const path of a.paths) {
      const w = trees.find((tree) => tree.rawPath === path);
      if (!w) continue;
      const problem = recordProblem(a, w, path);
      if (problem) return { skip: problem };
      paths.push(path);
      // A detached record may hold the last reference to its commit.
      if (!w.branch) saves.push(w.sha);
    }
    return paths.length ? { paths, saves } : { gone: true };
  }
  if (a.type === 'worktree') {
    const w = treeAt.get(real(a.path));
    return w ? checkWorktree(a, w) : { gone: true };
  }
  if (a.type === 'local') {
    if (gateOf(a.name, plan.gateExtra)) return { skip: longLived(a.name) };
    const sha = await refSha(`refs/heads/${a.name}`);
    if (!sha) return { gone: true };
    if (sha !== a.sha) return { skip: `the local branch moved since the scan (now ${sha.slice(0, 7)}); scan again` };
    const holder = heldBy.get(a.name);
    if (holder && !leaving.has(holder)) return { skip: `it is checked out in ${holder}` };
    return {};
  }
  if (a.type === 'remote' || a.type === 'close-pr') {
    const name = branchOf(a);
    const now = remotesNow.get(a.remote);
    if (gateOf(name, plan.gateExtra) || name === now.default) return { skip: longLived(name) };
    if (now.reason || now.noDelete) return { skip: now.reason ?? now.noDelete };
    const sha = now.heads.get(name);
    if (!sha) return { gone: true };
    if (sha !== a.sha) return { skip: `\`${a.remote}/${name}\` moved since the scan (now ${sha.slice(0, 7)}); scan again` };
    const base = now.bases.get(name);
    if (base) return { skip: `open PR #${base.number} now merges into it` };
    const prs = now.prs.get(name) ?? [];
    if (a.type === 'remote') return prs.length ? { skip: `it is now the branch of open PR ${prList(prs)}` } : {};
    const own = (pr) => pr.number === a.number && pr.baseRepository.nameWithOwner.toLowerCase() === a.repo.toLowerCase();
    const pr = prs.find(own);
    if (!pr || pr.headRefOid !== a.sha) return { skip: `PR #${a.number} is closed or has new commits; scan again` };
    if (a.updatedAt && pr.updatedAt !== a.updatedAt) return { skip: `PR #${a.number} had activity since the scan; scan again` };
    const others = prs.filter((other) => !own(other));
    return others.length ? { skip: `it is also the branch of open PR ${prList(others)}` } : {};
  }
  if (a.type === 'stash') {
    return (await gitOut(['stash', 'list', '--format=%H'])).split('\n').includes(a.sha) ? {} : { gone: true };
  }
  if (a.type === 'tracking') {
    const now = remotesNow.get(a.remote);
    if (now.reason) return { skip: now.reason };
    const prefix = `refs/remotes/${a.remote}/`;
    const refs = [];
    for (const ref of a.refs) {
      // Only the remote's own tracking refs go, so a plan can never name a local branch or tag here.
      if (!ref.ref.startsWith(prefix)) continue;
      // A branch pushed again since the scan keeps its tracking ref.
      if (now.heads.has(ref.ref.slice(prefix.length))) continue;
      if (await refSha(ref.ref) === ref.sha) refs.push(ref);
    }
    return refs.length ? { refs } : { gone: true };
  }
  if (a.type === 'records') {
    const paths = a.paths.filter((path) => existsSync(path) && dirname(real(path)) === recordsDir && real(path) !== real(outDir));
    return paths.length ? { paths } : { gone: true };
  }
  return { skip: `unknown action ${a.type}` };
}

function loses({ dirty, state }) {
  return [dirty.length ? `${plural(dirty.length, 'uncommitted change')} (${listFiles(dirty, 5)})` : '',
    state.localFiles.length ? `ignored ${listFiles(state.localFiles, 5)}, with no identical copy in the main folder` : '']
    .filter(Boolean).join(' and ');
}

// The files a worktree would lose, as they are: the paths, modes, sizes and times of its changed, untracked and ignored
// local files, and of everything inside an untracked folder, such as a repository cloned into it, which status lists as
// the folder alone. A worktree is removed only while they are as its check saw them, and --force covers them only as a
// --check run saw them, so a file written or changed after a check is never deleted unseen.
const PRINT_LIMIT = 100_000;
async function fingerprint(path, state) {
  const status = (await git(['-C', path, 'status', '--porcelain=v1', '-z', '--untracked-files=all'])).stdout;
  const fields = status.split('\0');
  const queue = [...state.localFiles];
  for (let i = 0; i < fields.length; i++) {
    if (!fields[i]) continue;
    queue.push(fields[i].slice(3));
    if (/^(?:[RC].|.[RC])/.test(fields[i])) i++;
  }
  const hash = createHash('sha256').update(status);
  for (let i = 0; i < queue.length; i++) {
    if (i === PRINT_LIMIT) {
      return { problem: 'it holds a folder too big to check file by file, such as a repository cloned into it; remove it yourself' };
    }
    const file = queue[i].replace(/\/$/, '');
    const stat = lstatSync(join(path, file), { throwIfNoEntry: false });
    hash.update(`\0${file}\0${stat ? `${stat.mode} ${stat.size} ${stat.mtimeMs}` : 'gone'}`);
    if (stat?.isDirectory()) queue.push(...readdirSync(join(path, file)).sort().map((name) => join(file, name)));
  }
  return { hash: hash.digest('hex') };
}

const checkedPath = join(outDir, 'checked.json');
let checked = {};
try {
  checked = JSON.parse(readFileSync(checkedPath, 'utf8'));
} catch {
  // No check has run for this plan yet.
}

// Why a worktree must stay, or nothing when it can go. Notes the fingerprint of its files, to compare just before removal.
async function forceGate(item, a) {
  let print;
  try {
    print = await fingerprint(a.path, a.check.state);
  } catch (error) {
    return `could not read it: ${errorText(error)}`;
  }
  if (print.problem) return print.problem;
  a.check.print = print.hash;
  if (opt.check || !a.check.needsForce) return null;
  if (!forced.has(item.id)) return `it has ${loses(a.check)}; confirm to delete them`;
  const seen = checked[`${item.id} ${a.path}`];
  if (!seen) return 'no --check run showed its files, so --force cannot cover them';
  return seen === a.check.print ? null : 'its files changed since the check; run the check again';
}

await pool(items, 8, async (item) => {
  for (const a of item.actions) {
    a.check = await check(a);
    if (!a.check.skip && a.check.state) a.check.skip = await forceGate(item, a);
    if (a.check.skip) {
      item.skip = a.check.skip;
      break;
    }
  }
  const base = item.judgedOn && baseProblems.get(item.judgedOn);
  if (base && !item.skip && !item.actions.every((a) => a.check.gone)) item.skip = base;
  item.gone = !item.skip && item.actions.every((a) => a.check.gone);
});

const labelOf = (item) => (['tracking', 'prune', 'records'].includes(item.kind) ? item.label : `\`${item.label}\``);
const ready = (item) => !item.skip && !item.failed && !item.gone;
const skipLines = (list) => list.map((item) => `- ${item.id} ${labelOf(item)}: ${item.skip ?? item.failed}`);

// --- --check: the recap to confirm ----------------------------------------------------------------------------------

function describe(item) {
  const steps = item.actions.filter((a) => !a.check.gone).map((a) => {
    if (a.type === 'worktree-prune') {
      return a.check.paths.length === 1 ? `forget the missing folder ${a.check.paths[0]}`
        : `forget ${a.check.paths.length} missing worktree folders`;
    }
    if (a.type === 'worktree') {
      return `remove the folder ${a.path}${a.check.needsForce ? `, deleting ${loses(a.check)}` : ''}`;
    }
    if (a.type === 'local') return 'delete the local branch';
    if (a.type === 'remote') return `delete it on \`${a.remote}\``;
    if (a.type === 'close-pr') {
      return `close PR #${a.number}, delete it on \`${a.remote}\`, then comment on the PR how to restore it`;
    }
    if (a.type === 'stash') return 'drop it';
    if (a.type === 'tracking') return `drop ${plural(a.check.refs.length, 'ref')}`;
    if (a.type === 'records') return `delete ${plural(a.check.paths.length, 'folder')}`;
    return a.type;
  });
  return `- ${item.id} ${labelOf(item)}: ${steps.join(', then ')}${item.lost ? `; loses ${item.lost}` : ''}`;
}

if (opt.check) {
  const go = items.filter(ready);
  const prints = go.flatMap((item) => item.actions.filter((a) => a.check.needsForce && a.check.print)
    .map((a) => [`${item.id} ${a.path}`, a.check.print]));
  if (prints.length) writeFileSync(checkedPath, JSON.stringify({ ...checked, ...Object.fromEntries(prints) }));
  const lines = ['**About to do**, nothing changed yet:', ...go.map(describe),
    ...offers.map((offer) => `- turn on auto-delete of merged branches for \`${offer.repo}\``)];
  const skipped = items.filter((item) => item.skip);
  const gone = items.filter((item) => item.gone);
  if (skipped.length) lines.push('', `**Would skip ${skipped.length}**:`, ...skipLines(skipped));
  if (gone.length) lines.push('', `Gone already: ${compact(gone.map((item) => item.id))}.`);
  console.log(lines.join('\n'));
  const needForce = go.filter((item) => item.actions.some((a) => a.check.needsForce)).map((item) => item.id);
  console.error(`Run without --check to do it${needForce.length ? `, adding --force ${needForce.join(',')}` : ''}.`);
  process.exit(0);
}

// --- The run ------------------------------------------------------------------------------------------------------

const undoPath = join(outDir, 'undo.sh');
const hadUndo = existsSync(undoPath);
const undoBefore = hadUndo ? readFileSync(undoPath, 'utf8')
  : '#!/bin/sh\n# Undoes branch clean-ups: run it whole with `sh undo.sh`, or copy the lines you need. Files never committed\n'
  + '# in a removed worktree cannot come back.\n';
// Undo lines in the order they must run: the commits first, then the branches, then what needs them.
const undo = { commits: [], local: [], remote: [], prs: [], worktrees: [], stashes: [], tracking: [], settings: [] };
const runTitle = `# ${new Date().toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}: `
  + `${compact(chosen)}${offers.length ? ` and auto-delete for ${offers.map((offer) => offer.repo).join(', ')}` : ''}`;
let wroteUndo = false;
function writeUndo() {
  const lines = Object.values(undo).flat();
  if (lines.length > undo.commits.length) {
    writeFileSync(undoPath, `${undoBefore}\n${runTitle}\ncd ${quote(plan.top)} || exit 1\n${lines.join('\n')}\n`, { mode: 0o755 });
    wroteUndo = true;
  } else if (wroteUndo) {
    // The run's only change was taken back, such as a PR reopened because its branch stayed.
    if (hadUndo) writeFileSync(undoPath, undoBefore, { mode: 0o755 });
    else rmSync(undoPath, { force: true });
    wroteUndo = false;
  }
}

// Copies the commits the run deletes into a bundle, so undo.sh can bring them back after git has collected them.
// Returns the bundle's path, or null when every one of them is in a default branch, and the commits it could not get.
async function saveCommits(list, path) {
  const wanted = new Map();
  for (const { a } of list) {
    if (a.type === 'tracking') for (const ref of a.check.refs) wanted.set(ref.sha, null);
    else if (a.type === 'worktree-prune') for (const sha of a.check.saves) wanted.set(sha, null);
    else if (a.type === 'local' || a.type === 'stash' || (a.type === 'worktree' && !a.branch)) wanted.set(a.sha, null);
    else if (a.type === 'remote' || a.type === 'close-pr') wanted.set(a.sha, a);
  }
  if (!wanted.size) return { path: null, missing: [] };
  const commitOf = async (rev) => (await sgit(['rev-parse', '--verify', '--quiet', `${rev}^{commit}`], { ok: [0, 1, 128] }))
    .stdout.trim();
  const present = async () => new Set((await sgit(['cat-file', '--batch-check'], { input: `${[...wanted.keys()].join('\n')}\n` }))
    .stdout.split('\n').filter((line) => line && !line.endsWith(' missing')).map((line) => line.split(' ')[0]));
  let have = await present();
  // Commits only on a remote come from there.
  const fetches = new Map();
  for (const [sha, a] of wanted) {
    if (have.has(sha) || !a) continue;
    if (!fetches.has(a.remote)) fetches.set(a.remote, []);
    fetches.get(a.remote).push(branchOf(a));
  }
  if (fetches.size) {
    let n = 0;
    for (const [remote, names] of fetches) {
      const url = plan.remotes.find((r) => r.name === remote).url;
      await sgit(['fetch', '-q', '--no-tags', url, ...names.map((name) => `+refs/heads/${name}:refs/fetched/${n++}`)],
        { ok: [0, 1, 128] });
    }
    have = await present();
  }
  const shas = [...wanted.keys()].filter((sha) => have.has(sha));
  const missing = [...wanted.keys()].filter((sha) => !have.has(sha));
  if (!shas.length) return { path: null, missing };
  await sgit(['update-ref', '--stdin'], { input: shas.map((sha, i) => `create refs/undo/${i} ${sha}\n`).join('') });
  // The default branches stay, so the bundle leaves out what they hold: up to where this repository's copy of each and
  // the remote's branch as it is now agree. A copy left on commits the remote has since rewound loses them at the next
  // fetch, and the bundle has to hold them. With the remote out of reach, the copy is all there is to go on.
  const bases = [];
  for (const [i, r] of plan.remotes.entries()) {
    const copy = r.default ? await refSha(`refs/remotes/${r.name}/${r.default}`) : '';
    if (!copy) continue;
    const target = remotesNow.get(r.name)?.heads.get(r.default) ?? r.defaultSha;
    let now = target ? await commitOf(target) : '';
    if (target && !now) {
      await sgit(['fetch', '-q', '--no-tags', r.url, `+refs/heads/${r.default}:refs/bases/${i}`], { ok: [0, 1, 128] });
      now = await commitOf(`refs/bases/${i}`);
    }
    const base = now ? (await sgit(['merge-base', copy, now], { ok: [0, 1] })).stdout.trim() : copy;
    if (base) bases.push(`^${base}`);
  }
  const made = await sgit(['bundle', 'create', '-q', path, '--stdin'],
    { input: `${[...shas.map((_, i) => `refs/undo/${i}`), ...bases].join('\n')}\n`, ok: [0, 128] });
  if (made.code === 0) return { path, missing };
  if (/empty bundle/i.test(made.stderr)) return { path: null, missing };
  throw new Error(firstLine(made.stderr));
}

const of = (type) => items.filter(ready).flatMap((item) => item.actions.filter((a) => a.type === type && !a.check.gone)
  .map((a) => ({ item, a })));
const fault = (item, reason) => {
  item.failed ??= reason;
};
const done = { worktrees: 0, local: 0, remote: new Map(), prs: 0, stashes: 0, tracking: 0, cleanups: 0, settings: [] };
const forgotten = new Set();
const problems = [];
let freed = 0;

const all = items.filter(ready).flatMap((item) => item.actions.filter((a) => !a.check.gone).map((a) => ({ item, a })));
const bundles = existsSync(outDir) ? readdirSync(outDir).filter((name) => /^undo-\d+\.bundle$/.test(name)).length : 0;
let saved;
try {
  saved = await saveCommits(all, join(outDir, `undo-${bundles + 1}.bundle`));
} catch (error) {
  fail(`Could not copy the commits for undo, so nothing was changed: ${error.message}`);
}
for (const { item, a } of all) {
  const shas = a.type === 'tracking' ? a.check.refs.map((ref) => ref.sha) : a.type === 'worktree-prune' ? a.check.saves : [a.sha];
  if (shas.some((sha) => saved.missing.includes(sha))) item.skip ??= 'could not copy its commits for undo, so it was left';
}
if (saved.path) undo.commits.push(`git bundle unbundle ${quote(saved.path)} >/dev/null`);

// Worktrees and records are checked again just before they go, as files may change while the commits are copied. A
// worktree record whose folder is missing goes on its own: `git worktree prune` would take every such record.
for (const { item, a } of of('worktree-prune')) {
  for (const path of a.check.paths) {
    if (forgotten.has(path)) continue;
    const w = (await worktrees()).find((tree) => tree.rawPath === path);
    if (!w) continue;
    const problem = recordProblem(a, w, path);
    if (problem) {
      fault(item, problem);
      break;
    }
    const removed = await git(['worktree', 'remove', path], { ok: [0, 128] });
    if (removed.code !== 0) {
      fault(item, firstLine(removed.stderr));
      break;
    }
    forgotten.add(path);
    if (!w.branch) {
      undo.worktrees.push(`git worktree add --detach ${quote(path)} ${w.sha}`);
      writeUndo();
    }
  }
}

for (const { item, a } of of('worktree')) {
  const w = (await worktrees()).find((tree) => tree.path === real(a.path));
  if (!w) continue;
  const live = await checkWorktree(a, w);
  let skip = live.skip;
  if (!skip) {
    const print = await fingerprint(w.path, live.state).catch((error) => ({ problem: `could not read it: ${errorText(error)}` }));
    skip = print.problem ?? (print.hash === a.check.print ? null : 'its files changed since they were checked; run the check again');
  }
  if (skip) {
    item.skip ??= skip;
    continue;
  }
  const removed = await git(['worktree', 'remove', ...(live.force ? ['--force'] : []), a.path], { ok: [0, 128] });
  if (removed.code !== 0) {
    fault(item, firstLine(removed.stderr));
    continue;
  }
  undo.worktrees.push(a.branch ? `git worktree add ${quote(a.path)} ${quote(a.branch)}`
    : `git worktree add --detach ${quote(a.path)} ${a.sha}`);
  done.worktrees++;
  freed += item.sizeKB ?? 0;
  writeUndo();
}

for (const { item, a } of of('local')) {
  if (await refSha(`refs/heads/${a.name}`) !== a.sha) {
    fault(item, 'the local branch moved; scan again');
    continue;
  }
  const [remote, merge] = await Promise.all(['remote', 'merge'].map((key) => gitOut(['config', `branch.${a.name}.${key}`])
    .catch(() => '')));
  const deleted = await git(['branch', '-D', a.name], { ok: [0, 1, 128] });
  if (deleted.code !== 0) {
    fault(item, firstLine(deleted.stderr));
    continue;
  }
  undo.local.push([`git branch ${quote(a.name)} ${a.sha}`, ...(remote && merge ? [`git config ${quote(`branch.${a.name}.remote`)} `
    + `${quote(remote)}`, `git config ${quote(`branch.${a.name}.merge`)} ${quote(merge)}`] : [])].join(' && '));
  done.local++;
  writeUndo();
}

// A PR is closed before its branch goes, so it closes as a clean-up rather than because its branch went. Its comment
// follows once the branch is gone, as it says so; a PR whose branch stays is reopened. GitHub writes run once: a retry
// could post the comment twice.
const closeComment = (a) => `Closed in a branch clean-up${a.idle != null ? ` after ${a.idle} days without activity` : ''}. `
  + `The branch \`${a.branch}\` is deleted too; its last commit was ${a.sha}. To carry on, restore the branch with the `
  + '**Restore branch** button on this pull request, then reopen it.';
const closed = [];
for (const { item, a } of of('close-pr')) {
  try {
    await run('gh', ['pr', 'close', String(a.number), '-R', `${a.host}/${a.repo}`]);
  } catch (error) {
    fault(item, `could not close PR #${a.number}: ${errorText(error)}`);
    continue;
  }
  a.reopen = `gh pr reopen ${a.number} -R ${quote(`${a.host}/${a.repo}`)}`;
  undo.prs.push(a.reopen);
  done.prs++;
  closed.push({ item, a });
  writeUndo();
}

// Remote branches go in batches, each deletion leased on the commit the scan saw. A branch two items share goes once:
// the same ref twice in one push fails the whole push.
const deletions = new Map();
for (const { item, a } of [...of('remote'), ...of('close-pr')]) {
  if (!deletions.has(a.remote)) deletions.set(a.remote, new Map());
  const names = deletions.get(a.remote);
  if (!names.has(branchOf(a))) names.set(branchOf(a), []);
  names.get(branchOf(a)).push({ item, a });
}
for (const [remote, names] of deletions) {
  const list = [...names];
  for (let i = 0; i < list.length; i += 50) {
    const batch = list.slice(i, i + 50);
    const pushed = await git(['push', '--porcelain', '--no-verify',
      ...batch.map(([name, users]) => `--force-with-lease=refs/heads/${name}:${users[0].a.sha}`), remote,
      ...batch.map(([name]) => `:refs/heads/${name}`)], { ok: [0, 1, 128] });
    // A done deletion reads `:refs/heads/b`; a refused one can read `(delete):refs/heads/b`.
    const results = new Map(pushed.stdout.split('\n').map((line) => line.split('\t'))
      .map(([flag, ref, summary]) => [ref?.split(':').pop(), { flag, summary }])
      .filter(([to]) => to?.startsWith('refs/heads/')).map(([to, result]) => [to.slice(11), result]));
    for (const [name, users] of batch) {
      const result = results.get(name);
      if (result?.flag === '-') {
        undo.remote.push(`git push --no-verify ${quote(remote)} ${users[0].a.sha}:${quote(`refs/heads/${name}`)}`);
        done.remote.set(remote, (done.remote.get(remote) ?? 0) + 1);
        for (const { a } of users) a.deleted = true;
        continue;
      }
      const reason = /stale info/.test(result?.summary ?? '') ? `\`${remote}/${name}\` moved since the scan; scan again`
        : result?.summary ?? (firstLine(pushed.stderr) || 'the push failed');
      for (const { item } of users) fault(item, reason);
    }
    writeUndo();
  }
}

for (const { item, a } of closed) {
  const repo = `${a.host}/${a.repo}`;
  if (a.deleted) {
    try {
      await run('gh', ['pr', 'comment', String(a.number), '-R', repo, '--body', closeComment(a)]);
    } catch (error) {
      problems.push(`- PR #${a.number} is closed, but its comment on how to restore the branch failed: ${errorText(error)}`);
    }
    continue;
  }
  try {
    await run('gh', ['pr', 'reopen', String(a.number), '-R', repo]);
    undo.prs.splice(undo.prs.indexOf(a.reopen), 1);
    done.prs--;
    item.failed = `${item.failed ?? 'its branch stayed'}; PR #${a.number} was reopened`;
  } catch (error) {
    item.failed = `${item.failed ?? 'its branch stayed'}; PR #${a.number} stays closed: ${errorText(error)}`;
  }
  writeUndo();
}

for (const { item, a } of of('stash')) {
  const entry = (await gitOut(['stash', 'list', '--format=%gd%x09%H'])).split('\n').find((line) => line.endsWith(`\t${a.sha}`));
  if (!entry) continue;
  const dropped = await git(['stash', 'drop', '--quiet', entry.split('\t')[0]], { ok: [0, 1, 128] });
  if (dropped.code !== 0) {
    fault(item, firstLine(dropped.stderr));
    continue;
  }
  undo.stashes.push(`git stash store -m ${quote(a.message)} ${a.sha}`);
  done.stashes++;
  writeUndo();
}

for (const { a } of of('tracking')) {
  for (const ref of a.check.refs) {
    if ((await git(['update-ref', '-d', ref.ref, ref.sha], { ok: [0, 1, 128] })).code !== 0) continue;
    undo.tracking.push(`git update-ref ${quote(ref.ref)} ${ref.sha}`);
    done.tracking++;
  }
  writeUndo();
}

for (const { item, a } of of('records')) {
  for (const path of a.check.paths) rmSync(path, { recursive: true, force: true });
  done.cleanups += a.check.paths.length;
  freed += item.sizeKB ?? 0;
}

for (const offer of offers) {
  try {
    await run('gh', ['repo', 'edit', `${offer.host}/${offer.repo}`, '--delete-branch-on-merge']);
  } catch (error) {
    problems.push(`- auto-delete for \`${offer.repo}\`: ${errorText(error)}`);
    continue;
  }
  undo.settings.push(`gh repo edit ${quote(`${offer.host}/${offer.repo}`)} --delete-branch-on-merge=false`);
  done.settings.push(offer.repo);
  writeUndo();
}

// --- Report -------------------------------------------------------------------------------------------------------

const finished = items.filter(ready);
const parts = [
  done.worktrees && `${plural(done.worktrees, 'worktree')} removed`,
  done.local && `${plural(done.local, 'local branch', 'local branches')} deleted`,
  ...[...done.remote].map(([remote, n]) => `${plural(n, `\`${remote}\` branch`, `\`${remote}\` branches`)} deleted`),
  done.prs && `${plural(done.prs, 'PR')} closed`,
  done.stashes && `${plural(done.stashes, 'stash', 'stashes')} dropped`,
  done.tracking && `${plural(done.tracking, 'tracking ref')} dropped`,
  forgotten.size && `${plural(forgotten.size, 'missing worktree folder')} forgotten`,
  done.cleanups && `${plural(done.cleanups, 'old clean-up record')} deleted`,
  ...done.settings.map((repo) => `auto-delete turned on for \`${repo}\``),
].filter(Boolean);
const lines = [`**Done**: ${finished.length} of ${plural(items.length, 'item')}${freed ? ` · freed ${size(freed)}` : ''}`
  + `${parts.length ? ` · ${parts.join(' · ')}` : ''}`];
const skipped = items.filter((item) => item.skip);
const failed = items.filter((item) => !item.skip && item.failed);
const gone = items.filter((item) => item.gone);
if (skipped.length) lines.push('', `**Skipped ${skipped.length}**, left as they were:`, ...skipLines(skipped));
if (failed.length || problems.length) lines.push('', `**Failed ${failed.length + problems.length}**:`, ...skipLines(failed), ...problems);
if (gone.length) lines.push('', `Gone already: ${compact(gone.map((item) => item.id))}.`);
if (Object.values(undo).flat().length > undo.commits.length) {
  lines.push('', `**Undo**: \`sh ${quote(undoPath)}\` restores them; files never committed in removed worktrees cannot come back.`);
} else if (saved.path) {
  rmSync(saved.path, { force: true });
}
console.log(lines.join('\n'));
