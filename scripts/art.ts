// Draws the banner: a factory turning out heroes, each with a flag for its mission, the front one
// with its squad. Writes docs/art/banner.txt (plain text, also used in llms.txt) and animated SVGs
// for light and dark themes. Run: node scripts/art.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

type Ink = 'steel' | 'gold' | 'green' | 'amber' | 'violet' | 'text' | 'dim';
const H = 7;
const W = 74;

class Grid {
  ch: string[][] = Array.from({ length: H }, () => Array(W).fill(' '));
  ink: (Ink | null)[][] = Array.from({ length: H }, () => Array(W).fill(null));
  put(block: string[], col: number, bottom: number, ink: Ink) {
    const top = bottom - block.length + 1;
    block.forEach((line, i) => [...line].forEach((c, j) => {
      if (c === ' ') return;
      this.ch[top + i][col + j] = c;
      this.ink[top + i][col + j] = ink;
    }));
  }
  label(text: string, centre: number, row: number, ink: Ink) {
    this.put([text], centre - Math.floor(text.length / 2), row, ink);
  }
  text(): string {
    return this.ch.map((r) => r.join('').trimEnd()).join('\n');
  }
}

/** One frame. `t` runs 0..3: the belt rolls, the new hero rides it, flags wave, the squad steps. */
function scene(t: number): Grid {
  const g = new Grid();
  const flag = t % 2 ? '|~' : '|>';
  const legs = t % 2 ? ' |\\' : '/ \\';
  g.put([t % 2 ? '  ~   ~' : ' ~   ~ '], 0, 0, 'dim');
  g.put(['_||__||_______', '|  HERO      |', '|  FACTORY []|', '|__[==]______|'], 0, 4, 'steel');
  const belt = '=o===='.repeat(4).slice(4 - t, 4 - t + 18);
  g.put([belt], 14, 4, 'steel');
  g.put([`${flag}db-upgrade`, '| o', '|/|\\', '|/ \\'], 16 + 2 * t, 3, 'gold');
  const x = { ranger: 35, smith: 43, wizard: 51, hero: 61 };
  g.put(['  o', ' /|[#]', ` ${legs}`], x.ranger - 2, 4, 'green');
  g.put([t % 2 ? '  [=]' : '   [=]', t % 2 ? ' o|' : ' o /', '/|\\', legs], x.smith - 1, 4, 'amber');
  g.put([' /\\', ' o', '/|\\-O', legs], x.wizard - 1, 4, 'violet');
  g.put([`${flag}launch-docs`, '| o', '|/|\\', `|${legs}`], x.hero - 2, 4, 'gold');
  g.label('ranger', x.ranger, 5, 'green');
  g.label('smith', x.smith, 5, 'amber');
  g.label('wizard', x.wizard, 5, 'violet');
  g.label('hero', x.hero, 5, 'gold');
  for (const [k, r] of [['ranger', 'research'], ['smith', 'writes'], ['wizard', 'reviews'], ['hero', 'rallies']] as const) g.label(r, x[k], 6, 'dim');
  return g;
}

const FONT: Record<string, string[]> = {
  H: ['#...#', '#...#', '#####', '#...#', '#...#'],
  E: ['#####', '#....', '####.', '#....', '#####'],
  R: ['####.', '#...#', '####.', '#..#.', '#...#'],
  O: ['.###.', '#...#', '#...#', '#...#', '.###.'],
  F: ['#####', '#....', '####.', '#....', '#....'],
  A: ['.###.', '#...#', '#####', '#...#', '#...#'],
  C: ['.####', '#....', '#....', '#....', '.####'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..'],
  Y: ['#...#', '.#.#.', '..#..', '..#..', '..#..'],
  ' ': ['..', '..', '..', '..', '..'],
};

/** A 5x5 pixel font, two pixel rows per text row with half blocks. */
function title(word: string): string[] {
  const rows = Array(6).fill('');
  for (const c of word) for (let i = 0; i < 5; i++) rows[i] += FONT[c][i] + '.';
  rows[5] = '.'.repeat(rows[0].length);
  const half: Record<string, string> = { '##': '█', '#.': '▀', '.#': '▄', '..': ' ' };
  const out: string[] = [];
  for (let i = 0; i < 6; i += 2) out.push([...rows[i]].map((a, j) => half[a + rows[i + 1][j]]).join('').trimEnd());
  return out;
}

export const TAGLINE = 'One hero per mission, a squad of specialist subagents behind it, memory kept in files, not context.';
const TITLE = title('HERO FACTORY');

export function bannerText(): string {
  return [scene(0).text(), '', ...TITLE.map((l) => '  ' + l)].join('\n') + '\n';
}

const THEMES = {
  dark: { bg: '#0f1115', steel: '#9aa5b5', gold: '#f2c94c', green: '#6fdc7c', amber: '#f0954a', violet: '#be9cff', text: '#f2f2f2', dim: '#a3a9b3' },
  light: { bg: '#fbfaf5', steel: '#4f5a69', gold: '#7d5c00', green: '#1d6b2c', amber: '#9c4510', violet: '#5c35b0', text: '#1b1d22', dim: '#555b66' },
};

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function frameSvg(g: Grid, x0: number, y0: number): string {
  const lines: string[] = [];
  for (let r = 0; r < H; r++) {
    let spans = '';
    let c = 0;
    while (c < W) {
      const ink = g.ink[r][c];
      let e = c;
      while (e < W && g.ink[r][e] === ink) e++;
      const s = g.ch[r].slice(c, e).join('');
      if (ink && s.trim()) spans += `<tspan x="${x0 + c * CW}" class="${ink}">${esc(s)}</tspan>`;
      c = e;
    }
    if (spans) lines.push(`<text y="${y0 + r * LH}">${spans}</text>`);
  }
  return lines.join('');
}

const CW = 9.6; // monospace advance at 16px
const LH = 20;

/** The title as pixels: each # of the 5x5 font is one square. */
function titlePixels(word: string, x0: number, y0: number, px: number): { svg: string; w: number } {
  let x = x0;
  const rects: string[] = [];
  for (const c of word) {
    FONT[c].forEach((row, i) => [...row].forEach((b, j) => {
      if (b === '#') rects.push(`<rect x="${x + j * px}" y="${y0 + i * px}" width="${px - 1}" height="${px - 1}"/>`);
    }));
    x += (FONT[c][0].length + 1) * px;
  }
  return { svg: `<g class="gold">${rects.join('')}</g>`, w: x - x0 - px };
}

/** Split text into lines of at most n characters, at spaces. */
function wrap(text: string, n: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const w of text.split(' ')) {
    if (line && (line + ' ' + w).length > n) {
      out.push(line);
      line = w;
    } else line = line ? line + ' ' + w : w;
  }
  return line ? [...out, line] : out;
}

export function bannerSvg(theme: keyof typeof THEMES): string {
  const t = THEMES[theme];
  const pad = 24;
  const w = Math.ceil(W * CW + 2 * pad);
  const px = 9;
  const titleY = pad + 16 + H * LH;
  const ttl = titlePixels('HERO FACTORY', 0, titleY, px);
  const tx = Math.round((w - ttl.w) / 2);
  const tag = wrap(TAGLINE, 68);
  const tagY = titleY + 5 * px + 2 * LH;
  const h = tagY + (tag.length - 1) * LH + pad;
  const frames = [0, 1, 2, 3].map((i) => `<g class="f f${i}">${frameSvg(scene(i), pad, pad + 16)}</g>`).join('\n');
  const css = [
    `text{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace;font-size:16px;white-space:pre}`,
    ...Object.entries(t).filter(([k]) => k !== 'bg').map(([k, v]) => `.${k}{fill:${v}}`),
    // frame 0 shows when animation is off; with it, each frame holds for a quarter of the loop
    `.f{opacity:0}.f0{opacity:1}`,
    `@media (prefers-reduced-motion:no-preference){.f{animation:show 2.4s steps(1,end) infinite}.f0{opacity:0}.f1{animation-delay:-1.8s}.f2{animation-delay:-1.2s}.f3{animation-delay:-.6s}}`,
    `@keyframes show{0%{opacity:1}25%{opacity:0}100%{opacity:0}}`,
  ].join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-labelledby="t">
<title id="t">Hero Factory: a small factory turns out heroes on a conveyor belt. Each hero carries a flag with a mission name. The front hero, flag launch-docs, leads a squad: a ranger with a map who researches, a smith with a hammer who writes, and a wizard with a lens who reviews.</title>
<style>${css}</style>
<rect width="100%" height="100%" rx="8" fill="${t.bg}"/>
${frames}
<g transform="translate(${tx} 0)">${ttl.svg}</g>
${tag.map((l, i) => `<text y="${tagY + i * LH}" text-anchor="middle"><tspan x="${w / 2}" class="text">${esc(l)}</tspan></text>`).join('')}
</svg>
`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'art');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'banner.txt'), bannerText());
  writeFileSync(join(dir, 'banner-dark.svg'), bannerSvg('dark'));
  writeFileSync(join(dir, 'banner-light.svg'), bannerSvg('light'));
  for (let i = 0; i < 4; i++) process.stdout.write(scene(i).text() + '\n' + '-'.repeat(20) + '\n');
}
