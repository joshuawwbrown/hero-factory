// Draws the banner: a small factory, and identical heroes walking out of its door, one by one,
// each hopping a rock on the way. Pixel art in the same 5x5 style as the title. Writes
// docs/art/banner.txt (plain text, also used in llms.txt) and SVGs for light and dark themes.
// The SVGs animate with CSS (one step per game pixel, slow), and hold still for reduced motion.
// Run: node scripts/art.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const P = 8; // screen pixels per game pixel
const SW = 96; // scene width, in game pixels
const SH = 20; // scene height; row 19 is the ground
const PAD = 3;

type Ink = 'steel' | 'shade' | 'gold' | 'amber' | 'green' | 'skin' | 'eye' | 'blade' | 'dim';
const KEY: Record<string, Ink> = {
  s: 'steel', h: 'shade', g: 'gold', a: 'amber', t: 'green', f: 'skin', k: 'eye', w: 'blade', d: 'dim',
};

const THEMES: Record<'dark' | 'light', Record<Ink | 'bg', string>> = {
  dark: { bg: '#0f1115', steel: '#9aa5b5', shade: '#3b4351', gold: '#f2c94c', amber: '#f0954a', green: '#6fdc7c', skin: '#f2c6a0', eye: '#0f1115', blade: '#e8ecf2', dim: '#4a515d' },
  light: { bg: '#fbfaf5', steel: '#4f5a69', shade: '#c4cad3', gold: '#8a6500', amber: '#c2571a', green: '#2e8b3e', skin: '#e3a97c', eye: '#1b1d22', blade: '#7a8596', dim: '#aab0b9' },
};

type Pixel = { x: number; y: number; ink: Ink };

/** Rows of characters to pixels: each letter is a colour from KEY, '.' and ' ' are empty. */
function sprite(rows: string[], x0 = 0, y0 = 0): Pixel[] {
  const out: Pixel[] = [];
  rows.forEach((row, y) => [...row].forEach((c, x) => {
    if (KEY[c]) out.push({ x: x0 + x, y: y0 + y, ink: KEY[c] });
  }));
  return out;
}

// The factory: a saw-tooth roof, a chimney, lit windows and a tall open door on the right.
const FACTORY = sprite([
  '....................ssss....', // 0
  '....................shhs....',
  '....................sggs....',
  's.....s.....s.......shhs....',
  'ss....ss....ss......shhs....',
  'shs...shs...shs.....shhs....',
  'shhs..shhs..shhs....shhs....',
  'shhhs.shhhs.shhhssssssssssss', // 7
  'shhhhsshhhhsshhhhs.........s',
  'shhhhhhhhhhhhhhhhs.........s',
  'shhgghhgghhgghhhhs.........s',
  'shhgghhgghhgghhhhs.........s',
  'shhhhhhhhhhhhhhhhs.........s',
  'shhhhhhhhhhhhhhhhs.........s',
  'shhhhhhhhhhhhhhhhs.........s',
  'shhhhhhhhhhhhhhhhs.........s',
  'shhhhhhhhhhhhhhhhs.........s',
  'shhhhhhhhhhhhhhhhs.........s',
  'shhhhhhhhhhhhhhhhs.........s',
], 2, 0);
const DOOR = { x0: 20, x1: 28 }; // the opening, in scene columns; heroes are drawn only from x0 on

const ROCK = sprite(['.hhhh.', 'hsshhh', 'hhhhhh'], 58, 16);

function ground(): Pixel[] {
  const out: Pixel[] = [];
  for (let x = 0; x < SW; x++) out.push({ x, y: 19, ink: x % 7 === 3 ? 'dim' : 'shade' });
  return out;
}

// One hero, facing right: plumed helmet, big head, green tunic, a sword held up.
const HERO = [
  '...aa......',
  '..ssss.....',
  '.ssssss..w.',
  '.sffffff.w.',
  '.sffkfkf.w.',
  '.sffffff.w.',
  '..ffff..ggg',
  'a.tttt...f.',
  'aatttttttf.',
  '..tttt.....',
];
const LEGS = [['..s..s.....'], ['...ss......']];
const HERO_H = HERO.length + 1;

const SPACING = 24; // game pixels between heroes; the loop moves each hero this far
const STEP_S = 0.25; // seconds per step
const LOOP_S = SPACING * STEP_S;
const STARTS = [-1, 0, 1, 2, 3].map((k) => DOOR.x0 - 1 + k * SPACING);

/** How high a hero at column x is, mid-hop over the rock. */
function hop(x: number): number {
  const d = x - 46;
  return d > 0 && d < 18 ? Math.round(6 * Math.sin((Math.PI * d) / 18)) : 0;
}

function heroPixels(x: number, legs: 0 | 1): Pixel[] {
  const y = 19 - HERO_H - hop(x);
  return [...sprite(HERO, x, y), ...sprite(LEGS[legs], x, y + HERO.length)];
}

/** The still frame: everything at time 0. Also what reduced motion shows. */
function still(): Pixel[] {
  const heroes = STARTS.flatMap((x) => heroPixels(x, 0)).filter((p) => p.x >= DOOR.x0 && p.x < SW);
  return [...ground(), ...FACTORY, ...ROCK, ...heroes, ...[]];
}

// The title, in a 5x5 pixel font.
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

function titleRows(word: string): string[] {
  const rows = Array(5).fill('');
  for (const c of word) for (let i = 0; i < 5; i++) rows[i] += FONT[c][i] + '.';
  return rows.map((r) => r.slice(0, -1));
}

const TITLE = titleRows('HERO FACTORY');
const TW = TITLE[0].length;

/** Pixels to text, two pixel rows per line with half blocks. */
function halfBlocks(cells: boolean[][]): string[] {
  const out: string[] = [];
  for (let y = 0; y < cells.length; y += 2) {
    const a = cells[y];
    const b = cells[y + 1] ?? a.map(() => false);
    out.push(a.map((v, x) => (v && b[x] ? '█' : v ? '▀' : b[x] ? '▄' : ' ')).join('').trimEnd());
  }
  return out;
}

export function bannerText(): string {
  const scene = Array.from({ length: SH }, () => Array(SW).fill(false));
  for (const p of still()) if (p.ink !== 'eye' && p.y >= 0 && p.y < SH) scene[p.y][p.x] = true;
  const title = TITLE.map((r) => [...r].map((c) => c === '#'));
  const indent = ' '.repeat(Math.floor((SW - TW) / 2));
  return [...halfBlocks(scene), '', ...halfBlocks(title).map((l) => indent + l)].join('\n') + '\n';
}

function rects(px: Pixel[], dx = 0, dy = 0): string {
  return px.map((p) => `<rect class="${p.ink}" x="${(p.x + dx) * P}" y="${(p.y + dy) * P}" width="${P}" height="${P}"/>`).join('');
}

export const ALT =
  'Hero Factory: a small pixel-art factory with a smoking chimney. Identical little heroes, each with a plumed helmet and a short sword, walk out of its door one after another and hop over a rock.';

export function bannerSvg(theme: keyof typeof THEMES): string {
  const t = THEMES[theme];
  const w = (SW + 2 * PAD) * P;
  const sceneY = PAD + 3; // room above the chimney for smoke
  const titleY = sceneY + SH + 4;
  const h = (titleY + 5 + PAD) * P;
  const tx = PAD + Math.floor((SW - TW) / 2);
  const titlePx: Pixel[] = [];
  TITLE.forEach((r, y) => [...r].forEach((c, x) => c === '#' && titlePx.push({ x, y, ink: 'gold' })));

  // Static parts, then one group per hero: an outer group at its start, an inner one that walks.
  const heroes = STARTS.map((x0, k) => {
    const y = 19 - HERO_H;
    const legs = LEGS.map((l, i) => `<g class="legs l${i}">${rects(sprite(l, 0, HERO.length))}</g>`).join('');
    // the static frame shows each hero where it stands at time 0, hop included
    return `<g transform="translate(${x0 * P} ${(y - hop(x0)) * P})"><g class="walk w${k + 1}">${rects(sprite(HERO))}${legs}</g></g>`;
  }).join('');
  const smoke = [0, 1, 2].map((i) => `<g class="puff p${i}">${rects(sprite(['dd', 'dd'], 23 + (i % 2), -2))}</g>`).join('');

  const walkCss = STARTS.map((x0, k) => {
    // the inner group's keyframes are relative: undo the static hop, then apply the moving one
    const name = `walk${k + 1}`;
    const frames: string[] = [];
    for (let i = 0; i <= SPACING; i++) {
      const pct = +((i / SPACING) * 100).toFixed(4);
      frames.push(`${pct}%{transform:translate(${i * P}px,${(hop(x0) - hop(x0 + i)) * P}px)}`);
    }
    return `@keyframes ${name}{${frames.join('')}}.w${k + 1}{animation:${name} ${LOOP_S}s step-end infinite}`;
  }).join('');

  const css = [
    ...Object.entries(t).filter(([k]) => k !== 'bg').map(([k, v]) => `.${k}{fill:${v}}`),
    `.l1{opacity:0}.puff{opacity:.55}.p1,.p2{opacity:0}`,
    `@media (prefers-reduced-motion:no-preference){`,
    walkCss,
    `@keyframes legs0{0%{opacity:1}50%{opacity:0}}@keyframes legs1{0%{opacity:0}50%{opacity:1}}`,
    `.l0{animation:legs0 ${STEP_S * 2}s step-end infinite}.l1{animation:legs1 ${STEP_S * 2}s step-end infinite}`,
    `@keyframes puff{0%{opacity:.6;transform:translate(0,0)}33%{opacity:.4;transform:translate(0,-${P}px)}66%{opacity:.2;transform:translate(${P}px,-${2 * P}px)}100%{opacity:0;transform:translate(${P}px,-${3 * P}px)}}`,
    `.puff{opacity:0;animation:puff 3s step-end infinite}.p1{animation-delay:-1s}.p2{animation-delay:-2s}`,
    `}`,
  ].join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-labelledby="t" shape-rendering="crispEdges">
<title id="t">${ALT}</title>
<style>${css}</style>
<defs><clipPath id="door"><rect x="${(PAD + DOOR.x0) * P}" y="0" width="${(SW - DOOR.x0) * P}" height="${h}"/></clipPath></defs>
<rect width="100%" height="100%" rx="8" fill="${t.bg}"/>
<g transform="translate(${PAD * P} ${sceneY * P})">${smoke}${rects([...ground(), ...FACTORY, ...ROCK])}</g>
<g clip-path="url(#door)"><g transform="translate(${PAD * P} ${sceneY * P})">${heroes}</g></g>
<g transform="translate(${tx * P} ${titleY * P})">${rects(titlePx)}</g>
</svg>
`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'art');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'banner.txt'), bannerText());
  writeFileSync(join(dir, 'banner-dark.svg'), bannerSvg('dark'));
  writeFileSync(join(dir, 'banner-light.svg'), bannerSvg('light'));
  process.stdout.write(bannerText());
}
