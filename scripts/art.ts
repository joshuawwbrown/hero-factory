// Draws the banner: a small factory sends out one robot hero. He hops a rock, chops a little
// bug with his sword and walks off; then the factory sends out the next. Pixel art, with the title in a 5x5
// block font. Writes docs/art/banner.txt (plain text, also used in llms.txt) and SVGs for light and
// dark themes. The SVGs animate with CSS and hold still for reduced motion. Run: node scripts/art.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const P = 8; // screen pixels per game pixel
const SW = 96; // scene width, in game pixels
const SH = 24; // scene height; row 23 is the ground
const GROUND = SH - 1;
const PAD = 3;

type Ink = 'steel' | 'shade' | 'plate' | 'gold' | 'amber' | 'visor' | 'blade' | 'red' | 'belly' | 'eye' | 'dim';
const KEY: Record<string, Ink> = {
  s: 'steel', h: 'shade', c: 'plate', g: 'gold', a: 'amber', v: 'visor', w: 'blade', r: 'red', b: 'belly', k: 'eye', d: 'dim',
};

const THEMES: Record<'dark' | 'light', Record<Ink | 'bg', string>> = {
  dark: { bg: '#0f1115', steel: '#9aa5b5', shade: '#3b4351', plate: '#d7dde6', gold: '#f2c94c', amber: '#f0954a', visor: '#5ee0f0', blade: '#eef1f5', red: '#e5534b', belly: '#f2c94c', eye: '#0f1115', dim: '#4a515d' },
  light: { bg: '#fbfaf5', steel: '#4f5a69', shade: '#c4cad3', plate: '#8a95a5', gold: '#8a6500', amber: '#c2571a', visor: '#0b8a9c', blade: '#7a8596', red: '#c0392b', belly: '#b8860b', eye: '#1b1d22', dim: '#aab0b9' },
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

// The factory: a chimney rising out of it, a saw-tooth roof, lit windows, and a tall bay door the heroes come out of.
const FACTORY = sprite([
  '.ssss............................', // 0: the chimney, rising out of the building
  '.shhs............................',
  '.sggs............................',
  '.shhs............................',
  '.shhs............ssssssssssssssss', // 4: the bay's roof
  '.shhs............s..............s',
  '.shhs............s..............s',
  '.shhs............s..............s',
  '.shhss.....s.....s..............s', // 8: the saw-tooth roof
  '.shhsss....ss....s..............s',
  '.shhsshs...shs...s..............s',
  '.shhsshhs..shhs..s..............s',
  '.shhsshhhs.shhhs.s..............s',
  '.shhsshhhhsshhhhss..............s',
  'shhhhhhhhhhhhhhhhs..............s',
  'shhgghhgghhgghhhhs..............s',
  'shhgghhgghhgghhhhs..............s',
  'shhhhhhhhhhhhhhhhs..............s',
  'shhhhhhhhhhhhhhhhs..............s',
  'shhhhhhhhhhhhhhhhs..............s',
  'shhhhhhhhhhhhhhhhs..............s',
  'shhhhhhhhhhhhhhhhs..............s',
  'shhhhhhhhhhhhhhhhs..............s',
], 2, 0);
const DOOR_X = 20; // the bay opens from here; the hero is drawn only right of it

const ROCK_X = 50;
const ROCK = sprite(['..hhhh..', '.hsshhh.', 'hhhhhhhh'], ROCK_X, GROUND - 3);

function ground(): Pixel[] {
  const out: Pixel[] = [];
  for (let x = 0; x < SW; x++) out.push({ x, y: GROUND, ink: x % 7 === 3 ? 'dim' : 'shade' });
  return out;
}

// The hero: a robot with an antenna, a glowing visor, gold shoulders, a broad chest plate with a
// gold emblem, a cape, and a sword in two frames: raised, and chopped down. Facing right.
const HERO = [
  '.......a......',
  '.......s......',
  '.....sssss....',
  '....sssssss...',
  '....shvvvvs...',
  '....sssssss...',
  '.....shhhs....',
  'aaggssssssgggg',
  'aagcccccccccs.',
  'aagcccggcccgs.',
  'aa.cccggcccg..',
  'aa..ccccccc...',
  'a...hhhhhhh...',
];
const SWORD = [
  ['............w.', '............w.', '............w.', '............w.', '............w.'], // raised (rows 2-6)
  // chopped down: the blade angles from the hand at the shoulder down and forward (rows 7-12)
  ['', '', '', '', '', '', '', '.............g', '..............ww', '...............ww', '................ww', '.................w'],
];
const LEGS = [
  ['....sss.sss...', '....ss...ss...', '...sss...sss..'],
  ['.....sssss....', '.....ss.ss....', '....sss.sss...'],
];
const HERO_W = 14;
const HERO_H = HERO.length + 3;
const HERO_Y = GROUND - HERO_H; // top row when standing

// The bug: a small red beetle with a gold seam down its shell, feelers, and legs in two frames.
// Facing left, toward the hero.
const BUG_X = 80;
const BUG_BODY = [
  'k...k.......',
  '.k.k........',
  '..rrrrrrr...',
  '.rkrrrbrrrr.',
  'rrrrrrbrrrrr',
  '.rrrrrbrrrr.',
];
const BUG_LEGS = [
  ['.d..d..d..d.'],
  ['d..d..d..d..'],
];
const BUG_Y = GROUND - BUG_BODY.length - 1;

// ---------- the story, as a timeline ----------

const SPEED = 2.5; // game pixels per second while walking
const STAND = DOOR_X; // where he stands inside the bay
const HOP_FROM = ROCK_X - HERO_W - 1; // right edge reaches the rock
const HOP_TO = ROCK_X + 9;
const FIGHT_AT = BUG_X - 14; // the chopped-down blade lands on the bug's back
const OFF = SW + 2;

type Key = { t: number; x: number; y: number; o: number };
const keys: Key[] = [];
let clock = 0;
const at = (x: number, y = 0, o = 1) => keys.push({ t: clock, x, y, o });
const wait = (s: number) => (clock += s);
const walk = (from: number, to: number) => { clock += Math.abs(to - from) / SPEED; at(to); };

at(STAND, 0, 0);
wait(1.2); at(STAND, 0, 1); // he powers up in the bay
wait(0.6); at(STAND);
walk(STAND, HOP_FROM);
const hopStart = clock;
for (let i = 1; i <= 8; i++) { // the hop: a smooth arc over the rock
  clock = hopStart + (i / 8) * 1.6;
  at(HOP_FROM + ((HOP_TO - HOP_FROM) * i) / 8, -Math.round(9 * Math.sin((Math.PI * i) / 8)));
}
walk(HOP_TO, FIGHT_AT);
const fightStart = clock;
const CHOPS = 4;
const CHOP = 0.5; // seconds per chop: up, then down
for (let i = 0; i < CHOPS; i++) { wait(CHOP / 2); at(FIGHT_AT + 1); wait(CHOP / 2); at(FIGHT_AT); } // chop chop
const fightEnd = clock;
wait(0.6); at(FIGHT_AT);
walk(FIGHT_AT, OFF);
wait(1.5); at(OFF, 0, 0); // a beat with the stage empty
const LOOP = clock;

const pct = (t: number) => +((t / LOOP) * 100).toFixed(3);

/** Keyframes for one group, relative to where its still frame puts it. */
function heroKeyframes(still: Key): string {
  return keys.map((k) => `${pct(k.t)}%{transform:translate(${(k.x - still.x) * P}px,${(k.y - still.y) * P}px);opacity:${k.o}}`).join('');
}

// The still frame (reduced motion, and the text banner): mid-walk between the rock and the bug.
const STILL: Key = { t: 0, x: HOP_TO + 1, y: 0, o: 1 };

function heroPixels(x: number, y: number, legs: 0 | 1): Pixel[] {
  const top = HERO_Y + y;
  return [...sprite(HERO, x, top), ...sprite(SWORD[0], x, top + 2), ...sprite(LEGS[legs], x, top + HERO.length)];
}

function bugPixels(legs: 0 | 1): Pixel[] {
  return [...sprite(BUG_BODY, BUG_X, BUG_Y), ...sprite(BUG_LEGS[legs], BUG_X, BUG_Y + BUG_BODY.length)];
}

function still(): Pixel[] {
  const hero = heroPixels(STILL.x, STILL.y, 0).filter((p) => p.x >= DOOR_X && p.x < SW);
  return [...ground(), ...FACTORY, ...ROCK, ...bugPixels(0), ...hero];
}

// ---------- the title: a 5x5 block font ----------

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
const TPX = 9; // the title's block size, in screen pixels; each block has a 1px gap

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
  for (const p of still()) if (!['eye', 'visor'].includes(p.ink) && p.y >= 0 && p.y < SH) scene[p.y][p.x] = true;
  const title = TITLE.map((r) => [...r].map((c) => c === '#'));
  const indent = ' '.repeat(Math.floor((SW - TW) / 2));
  return [...halfBlocks(scene), '', ...halfBlocks(title).map((l) => indent + l)].join('\n') + '\n';
}

// ---------- SVG ----------

function rects(px: Pixel[]): string {
  return px.map((p) => `<rect class="${p.ink}" x="${p.x * P}" y="${p.y * P}" width="${P}" height="${P}"/>`).join('');
}

export const ALT =
  'Hero Factory: a small pixel-art factory sends out one robot hero with a cape and a sword. He hops over a rock, chops a little red bug with his sword and walks off; then the factory sends out the next hero.';

export function bannerSvg(theme: keyof typeof THEMES): string {
  const t = THEMES[theme];
  const w = (SW + 2 * PAD) * P;
  const sceneY = PAD + 2; // room above the chimney for smoke
  const titleTop = (sceneY + SH + 3) * P;
  const h = titleTop + 5 * TPX + PAD * P + 8;
  const titleW = TW * TPX - 1;
  const tx = Math.round((w - titleW) / 2);
  const title = TITLE.flatMap((r, y) => [...r].map((c, x) => (c === '#' ? `<rect x="${x * TPX}" y="${y * TPX}" width="${TPX - 1}" height="${TPX - 1}"/>` : ''))).join('');

  const hero = `<g transform="translate(0 ${STILL.y * P})"><g class="hero">${rects(sprite(HERO, STILL.x, HERO_Y))}${SWORD.map((sw, i) => `<g class="sword s${i}">${rects(sprite(sw, STILL.x, HERO_Y + (i === 0 ? 2 : 0)))}</g>`).join('')}${LEGS.map((l, i) => `<g class="legs l${i}">${rects(sprite(l, STILL.x, HERO_Y + HERO.length))}</g>`).join('')}</g></g>`;
  const bug = `<g class="bug">${rects(sprite(BUG_BODY, BUG_X, BUG_Y))}${BUG_LEGS.map((l, i) => `<g class="bl b${i}">${rects(sprite(l, BUG_X, BUG_Y + BUG_BODY.length))}</g>`).join('')}</g>`;
  const poof = `<g class="poof">${rects(sprite(['.d.d.', 'd.d.d', '.d.d.', 'd.d.d'], BUG_X + 3, BUG_Y))}</g>`;
  const spark = `<g class="spark">${rects(sprite(['g.g', '.g.', 'g.g'], BUG_X + 3, BUG_Y - 1))}</g>`;
  const smoke = [0, 1, 2].map((i) => `<g class="puff p${i}">${rects(sprite(['dd', 'dd'], 4 + (i % 2), -2))}</g>`).join('');

  const fs = pct(fightStart);
  // keyframes for the sword frames: up (true) or down (false) during each chop's second half
  const chopFrames = (up: boolean) => {
    const f: string[] = [`0%{opacity:${up ? 1 : 0}}`];
    for (let i = 0; i < CHOPS; i++) {
      const down = fightStart + i * CHOP + CHOP / 2;
      f.push(`${pct(down)}%{opacity:${up ? 0 : 1}}`, `${pct(down + CHOP / 2)}%{opacity:${up ? 1 : 0}}`);
    }
    return f.join('');
  };
  const fe = pct(fightEnd);
  const css = [
    ...Object.entries(t).filter(([k]) => k !== 'bg').map(([k, v]) => `.${k}{fill:${v}}`),
    `.title rect{fill:${t.gold}}`,
    `.l1,.b1,.s1,.poof,.spark{opacity:0}.puff{opacity:.5}.p1,.p2{opacity:0}`,
    `@media (prefers-reduced-motion:no-preference){`,
    `@keyframes hero{${heroKeyframes(STILL)}}.hero{animation:hero ${LOOP.toFixed(2)}s linear infinite}`,
    `@keyframes l0{0%{opacity:1}50%{opacity:0}}@keyframes l1{0%{opacity:0}50%{opacity:1}}`,
    `.l0{animation:l0 .6s step-end infinite}.l1{animation:l1 .6s step-end infinite}`,
    `.b0{animation:l0 .3s step-end infinite}.b1{animation:l1 .3s step-end infinite}`,
    // the sword: raised, then chopped down, once per chop; the spark flashes as it lands
    `@keyframes s0{${chopFrames(true)}}@keyframes s1{${chopFrames(false)}}@keyframes spark{${chopFrames(false)}}`,
    `.s0{animation:s0 ${LOOP.toFixed(2)}s step-end infinite}.s1,.spark{animation:s1 ${LOOP.toFixed(2)}s step-end infinite}`,
    // the bug blinks while struck, then is gone until the next hero comes out
    `@keyframes bug{0%{opacity:0}2%{opacity:1}${fs}%{opacity:1}${(fs + fe) / 2}%{opacity:.3}${fe}%{opacity:0}100%{opacity:0}}.bug{animation:bug ${LOOP.toFixed(2)}s linear infinite}`,
    `@keyframes poof{0%,${fe}%{opacity:0;transform:translate(0,0)}${fe + 0.5}%{opacity:.8}${fe + 4}%{opacity:0;transform:translate(0,-${3 * P}px)}100%{opacity:0}}.poof{animation:poof ${LOOP.toFixed(2)}s linear infinite}`,
    `@keyframes puff{0%{opacity:.6;transform:translate(0,0)}100%{opacity:0;transform:translate(${P}px,-${4 * P}px)}}`,
    `.puff{opacity:0;animation:puff 4.5s linear infinite}.p1{animation-delay:-1.5s}.p2{animation-delay:-3s}`,
    `}`,
  ].join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-labelledby="t" shape-rendering="crispEdges">
<title id="t">${ALT}</title>
<style>${css}</style>
<defs><clipPath id="bay"><rect x="${DOOR_X * P}" y="-100" width="${(SW - DOOR_X) * P}" height="1000"/></clipPath></defs>
<rect width="100%" height="100%" rx="8" fill="${t.bg}"/>
<g transform="translate(${PAD * P} ${sceneY * P})">${smoke}${rects([...ground(), ...FACTORY, ...ROCK])}${bug}${spark}${poof}<g clip-path="url(#bay)">${hero}</g></g>
<g class="title" transform="translate(${tx} ${titleTop})">${title}</g>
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
  process.stdout.write(`loop ${LOOP.toFixed(1)}s, chops ${fightStart.toFixed(1)}-${fightEnd.toFixed(1)}s\n`);
}
