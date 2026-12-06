// pr (housekeeping): the public page tells the truth. For README.md, llms.txt and docs/*.md:
// every command shown exists, images have alt text, relative links and anchors resolve, and no
// banned claim words, franchise names or unreleased product names appear.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { ctx, emit, finding, readText, readRecord, type Finding } from '../_lib/lib.ts';
import { COMMANDS } from '../../tools/hero-factory/cli.ts';

const ID = 'pr/page';
const BANNED = ['blazing', 'revolutionary', '10x', 'production-ready', 'guaranteed', 'game-changing', 'world-class', 'best-in-class'];
const FRANCHISE = ['lego', 'bionicle', 'dungeons & dragons', 'dungeons and dragons', 'warhammer', 'zelda', 'super mario', 'pokemon', 'pokémon', 'final fantasy', 'power rangers', 'zordon', 'marvel', 'avengers', 'minecraft', 'world of warcraft', 'dragon quest', 'hero forge', 'heroforge'];
const c = ctx();
const out: Finding[] = [];
const pages = c.paths.filter((p) => /^(README\.md|llms\.txt|AGENTS\.md|docs\/.+\.md)$/.test(p) && existsSync(join(c.root, p)));
const commands = new Set(COMMANDS.map((x) => x.name));
const kitYaml = join(c.root, 'kit.yaml');
const skillName = (existsSync(kitYaml) && readFileSync(kitYaml, 'utf8').match(/^skill:\s*([\w-]+)/m)?.[1]) || 'hero';
const skill = join(c.root, `.claude/skills/${skillName}/SKILL.md`);
const phrases: RegExp[] = [];
if (existsSync(skill)) {
  const t = readFileSync(skill, 'utf8');
  const sec = t.split(/^## Phrases\s*$/m)[1]?.split(/^## /m)[0] ?? '';
  for (const m of sec.matchAll(/`(hero[^`]*)`/g)) {
    const re = m[1].split(/(<[^>]+>)/).map((part) => (part.startsWith('<') ? '.+' : part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('');
    phrases.push(new RegExp(`^${re}$`));
  }
}
let noRunAnyApp = true;
if (existsSync(join(c.root, 'kit.yaml'))) noRunAnyApp = readRecord(join(c.root, 'kit.yaml'), 'kit/1').page_rules?.no_run_any_app !== false;
const slug = (s: string) => s.toLowerCase().replace(/<[^>]+>/g, '').replace(/[^\w\- ]/g, '').trim().replace(/ /g, '-');

for (const p of pages) {
  const text = readText(c.root, p) ?? '';
  const lines = text.split('\n');
  const anchors = new Set(lines.filter((l) => /^#{1,6} /.test(l)).map((l) => slug(l.replace(/^#+ /, ''))));
  let inCode = false;
  lines.forEach((l, i) => {
    const n = i + 1;
    if (/^\s*(```|~~~)/.test(l)) {
      inCode = !inCode;
      return;
    }
    const low = l.toLowerCase();
    if (!l.includes('hero-factory: allow')) {
      for (const w of BANNED) if (new RegExp(`(^|[^\\w-])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^\\w-]|$)`, 'i').test(l)) out.push(finding(ID, 'claim-word', `"${w}" is a claim, not a description`, 'fail', p, n));
      for (const w of FRANCHISE) if (new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(low)) out.push(finding(ID, 'franchise-name', `"${w}": the art and text stay generic`, 'fail', p, n));
      if (noRunAnyApp && /run any app/i.test(l)) out.push(finding(ID, 'unreleased-name', 'not mentioned until kit.yaml page_rules.no_run_any_app is false', 'fail', p, n));
    }
    if (inCode) {
      const chat = l.trim().replace(/^[>$]\s*/, '');
      // a line that starts with the skill's name is chat; npx and node lines are the CLI
      const isChat = new RegExp(`^${skillName}(\\s|$)`).test(chat);
      const cmd = isChat && skillName !== 'hero' ? null : l.match(/(?:^|[\s$])(?:npx\s+hero-factory|hero-factory|node\s+tools\/hero-factory\.ts)\s+([a-z][\w-]*)/);
      if (cmd && !commands.has(cmd[1])) out.push(finding(ID, 'unknown-command', `"${cmd[1]}" is not a hero-factory command (see hero-factory help)`, 'fail', p, n));
      if (phrases.length && isChat && (skillName !== 'hero' || !chat.startsWith('hero-factory')) && !phrases.some((re) => re.test(chat))) out.push(finding(ID, 'unknown-phrase', `"${chat}" is not one of the phrases the hero skill documents`, 'fail', p, n));
      return;
    }
    for (const m of l.matchAll(/!\[([^\]]*)\]\(([^)\s]+)[^)]*\)/g)) {
      if (!m[1].trim()) out.push(finding(ID, 'no-alt-text', `image ${m[2]} has no alt text`, 'fail', p, n));
      if (!/^(https?:|data:)/.test(m[2]) && !existsSync(join(c.root, dirname(p), decodeURI(m[2].split('#')[0])))) out.push(finding(ID, 'broken-link', `${m[2]} does not exist`, 'fail', p, n));
    }
    for (const m of l.matchAll(/<img\b[^>]*>/gi)) if (!/\balt="[^"]+"/i.test(m[0])) out.push(finding(ID, 'no-alt-text', 'an <img> with no alt text', 'fail', p, n));
    for (const m of l.matchAll(/(?<!!)\[[^\]]*\]\(([^)\s]+)[^)]*\)|\b(?:src|href|srcset)="([^"]+)"/g)) {
      const target = (m[1] ?? m[2]).trim();
      if (/^(https?:|mailto:|data:)/.test(target)) continue;
      const [file, anchor] = target.split('#');
      if (!file) {
        if (anchor && !anchors.has(anchor)) out.push(finding(ID, 'broken-anchor', `#${anchor} matches no heading`, 'fail', p, n));
        continue;
      }
      if (!existsSync(join(c.root, dirname(p), decodeURI(file)))) out.push(finding(ID, 'broken-link', `${file} does not exist`, 'fail', p, n));
    }
  });
}
emit(out);
