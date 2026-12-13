// GitHub through its REST API only (`gh api`), because some environments refuse `gh pr`.
import { run } from './util.ts';
import { git, offline, originSlug } from './git.ts';

function gh(args: string[], input?: string) {
  const bin = process.env.HERO_FACTORY_GH || 'gh';
  return run(bin, args, { input, timeout: 30_000 });
}

export function prState(root: string, n: number): { state?: string; error?: string } {
  if (process.env.HERO_FACTORY_OFFLINE === '1') return { error: 'offline' };
  const slug = originSlug(root);
  if (!slug) return { error: 'no origin remote' };
  const r = gh(['api', `repos/${slug}/pulls/${n}`, '--jq', '[.state, (.merged|tostring)] | join(" ")']);
  if (r.status !== 0) return { error: (r.stderr || 'gh api failed').trim().split('\n')[0] };
  const [state, merged] = r.stdout.trim().split(' ');
  return { state: merged === 'true' ? 'merged' : state };
}

export interface OpenedPr {
  number: number;
  url: string;
  body: string;
  readBack: boolean; // false: GitHub's copy could not be read, so body is what the creation response said
}

export function createPr(root: string, o: { title: string; head: string; base: string; body: string }): OpenedPr {
  const slug = originSlug(root);
  if (!slug) throw new Error('no origin remote: cannot open a PR');
  const payload = JSON.stringify({ title: o.title, head: o.head, base: o.base, body: o.body });
  const r = gh(['api', '-X', 'POST', `repos/${slug}/pulls`, '--input', '-'], payload);
  if (r.status !== 0) throw new Error(`GitHub refused the PR: ${(r.stderr || r.stdout).trim()}`);
  const pr = JSON.parse(r.stdout);
  // read it back: the PR as GitHub has it, not as we sent it
  const back = gh(['api', `repos/${slug}/pulls/${pr.number}`]);
  const readBack = back.status === 0;
  const got = readBack ? JSON.parse(back.stdout) : pr;
  return { number: got.number, url: got.html_url, body: got.body ?? '', readBack };
}

/** True when the origin is plainly GitHub's (or HERO_FACTORY_REPO names the repo, as in the cloud proxy). */
function isGitHub(root: string): boolean {
  return !!process.env.HERO_FACTORY_REPO || /github\.com/.test(git(root, ['remote', 'get-url', 'origin']).stdout);
}

/** 'public' or 'private' as GitHub says, or null when it cannot be told (any error). */
export function repoVisibility(root: string): 'public' | 'private' | null {
  if (!isGitHub(root)) return null;
  const slug = originSlug(root);
  if (!slug) return null;
  const r = gh(['api', `repos/${slug}`, '--jq', '.private']);
  if (r.status !== 0) return null;
  const t = r.stdout.trim();
  return t === 'false' ? 'public' : t === 'true' ? 'private' : null;
}

/** The warning for a public repo, else null. Never asks offline; never blocks. */
export function publicWarning(root: string): string | null {
  if (offline() || !originSlug(root) || repoVisibility(root) !== 'public') return null;
  return '! This repo is public, so the heroes branch is public too: the hero\'s records (including the human\'s words, quoted as written) can be read by anyone. Secrets and contact details are scrubbed before each push. Use a private repo if that matters.';
}
