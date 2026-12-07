// Draws the banner: a small factory sends out one robot hero. He hops a rock, defeats a little
// dragon and walks off; then the factory sends out the next. Pixel art, with the title in a 5x5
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

// The factory: a chimney, a saw-tooth roof, lit windows, and a tall bay door the heroes come out of.
const FACTORY = sprite([
  '....ssss.........................', // 0
  '....shhs.........................',
  '....sggs.........................',
  '....shhs.........................',
  '....shhs.........ssssssssssssssss', // 4: the bay's roof
  '....shhs.........s..............s',
  '....shhs.........s..............s',
  '....shhs.........s..............s',
  's.....s.....s....s..............s', // 8: the saw-tooth roof
  'ss....ss....ss...s..............s',
  'shs...shs...shs..s..............s',
  'shhs..shhs..shhs.s..............s',
  'shhhs.shhhs.shhhss..............s',
  'shhhhsshhhhsshhhhs..............s',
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
// gold emblem, a cape, and a sword held up. Facing right.
const HERO = [
  '.......a......',
  '.......s......',
  '.....sssss..w.',
  '....sssssss.w.',
  '....shvvvvs.w.',
  '....sssssss.w.',
  '.....shhhs..w.',
  'aaggssssssgggg',
  'aagcccccccccs.',
  'aagcccggcccgs.',
  'aa.cccggcccg..',
  'aa..ccccccc...',
  'a...hhhhhhh...',
];
const LEGS = [
  ['....sss.sss...', '....ss...ss...', '...sss...sss..'],
  ['.....sssss....', '.....ss.ss....', '....sss.sss...'],
];
const HERO_W = 14;
const HERO_H = HERO.length + 3;
const HERO_Y = GROUND - HERO_H; // top row when standing

// The dragon: small, red, gold belly, facing left, wings in two frames, a flicker of flame.
const DRAGON_X = 78;
const DRAGON_BODY = [
  '..rrr.........',
  '.rrkrr........',
  'rrrrrr........',
  '..rrrrrrrrrr..',
  '...rbbbrrrrrr.',
  '...rbbbbrrr.rr',
  '....rrrrrr...r',
  '....r..r......',
  '...rr.rr......',
];
const WINGS = [
  ['.......r.r....', '......rrrr....', '......rrrr....'],
  ['..............', '......r.r.r...', '......rrrrr...'],
];
const FLAME = ['a.', '.a'];
const DRAGON_Y = GROUND - DRAGON_BODY.length;

// ---------- the story, as a timeline ----------

const SPEED = 2.5; // game pixels per second while walking
const STAND = DOOR_X; // where he stands inside the bay
const HOP_FROM = ROCK_X - HERO_W - 1; // right edge reaches the rock
const HOP_TO = ROCK_X + 9;
const FIGHT_AT = DRAGON_X - HERO_W + 1; // sword tip at the dragon's nose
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
for (let i = 0; i < 3; i++) { wait(0.25); at(FIGHT_AT + 2); wait(0.25); at(FIGHT_AT); } // three thrusts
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

// The still frame (reduced motion, and the text banner): mid-walk between the rock and the dragon.
const STILL: Key = { t: 0, x: HOP_TO + 1, y: 0, o: 1 };

function heroPixels(x: number, y: number, legs: 0 | 1): Pixel[] {
  const top = HERO_Y + y;
  return [...sprite(HERO, x, top), ...sprite(LEGS[legs], x, top + HERO.length)];
}

function dragonPixels(wing: 0 | 1): Pixel[] {
  return [...sprite(DRAGON_BODY, DRAGON_X, DRAGON_Y), ...sprite(WINGS[wing], DRAGON_X, DRAGON_Y)];
}

function still(): Pixel[] {
  const hero = heroPixels(STILL.x, STILL.y, 0).filter((p) => p.x >= DOOR_X && p.x < SW);
  return [...ground(), ...FACTORY, ...ROCK, ...dragonPixels(0), ...hero];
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
  'Hero Factory: a small pixel-art factory sends out one robot hero with a cape and a sword. He hops over a rock, defeats a little red dragon and walks off; then the factory sends out the next hero.';

export function bannerSvg(theme: keyof typeof THEMES): string {
  const t = THEMES[theme];
  const w = (SW + 2 * PAD) * P;
  const sceneY = PAD + 2; // room above the chimney for smoke
  const titleTop = (sceneY + SH + 3) * P;
  const h = titleTop + 5 * TPX + PAD * P + 8;
  const titleW = TW * TPX - 1;
  const tx = Math.round((w - titleW) / 2);
  const title = TITLE.flatMap((r, y) => [...r].map((c, x) => (c === '#' ? `<rect x="${x * TPX}" y="${y * TPX}" width="${TPX - 1}" height="${TPX - 1}"/>` : ''))).join('');

  const hero = `<g transform="translate(0 ${STILL.y * P})"><g class="hero">${rects(sprite(HERO, STILL.x, HERO_Y))}${LEGS.map((l, i) => `<g class="legs l${i}">${rects(sprite(l, STILL.x, HERO_Y + HERO.length))}</g>`).join('')}</g></g>`;
  const dragon = `<g class="dragon">${rects(sprite(DRAGON_BODY, DRAGON_X, DRAGON_Y))}${WINGS.map((wg, i) => `<g class="wing w${i}">${rects(sprite(wg, DRAGON_X, DRAGON_Y))}</g>`).join('')}<g class="flame">${rects(sprite(FLAME, DRAGON_X - 2, DRAGON_Y + 2))}</g></g>`;
  const poof = `<g class="poof">${rects(sprite(['.d.d.', 'd.d.d', '.d.d.', 'd.d.d'], DRAGON_X + 3, DRAGON_Y + 2))}</g>`;
  const spark = `<g class="spark">${rects(sprite(['.g.', 'g.g', '.g.'], DRAGON_X - 1, DRAGON_Y + 3))}</g>`;
  const smoke = [0, 1, 2].map((i) => `<g class="puff p${i}">${rects(sprite(['dd', 'dd'], 6 + (i % 2), -2))}</g>`).join('');

  const fs = pct(fightStart);
  const fe = pct(fightEnd);
  const css = [
    ...Object.entries(t).filter(([k]) => k !== 'bg').map(([k, v]) => `.${k}{fill:${v}}`),
    `.title rect{fill:${t.gold}}`,
    `.l1,.w1,.poof,.spark{opacity:0}.puff{opacity:.5}.p1,.p2{opacity:0}`,
    `@media (prefers-reduced-motion:no-preference){`,
    `@keyframes hero{${heroKeyframes(STILL)}}.hero{animation:hero ${LOOP.toFixed(2)}s linear infinite}`,
    `@keyframes l0{0%{opacity:1}50%{opacity:0}}@keyframes l1{0%{opacity:0}50%{opacity:1}}`,
    `.l0{animation:l0 .6s step-end infinite}.l1{animation:l1 .6s step-end infinite}`,
    `.w0{animation:l0 .8s step-end infinite}.w1{animation:l1 .8s step-end infinite}`,
    `@keyframes flame{0%{opacity:0}70%{opacity:1}}.flame{animation:flame 1.6s step-end infinite}`,
    // the dragon blinks while struck, then is gone until the next hero comes out
    `@keyframes dragon{0%{opacity:0}2%{opacity:1}${fs}%{opacity:1}${(fs + fe) / 2}%{opacity:.3}${fe}%{opacity:0}100%{opacity:0}}.dragon{animation:dragon ${LOOP.toFixed(2)}s linear infinite}`,
    `@keyframes spark{0%,${fs}%{opacity:0}${fs + 0.2}%{opacity:1}${fe}%{opacity:1}${fe + 0.2}%,100%{opacity:0}}.spark{animation:spark ${LOOP.toFixed(2)}s step-end infinite}`,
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
<g transform="translate(${PAD * P} ${sceneY * P})">${smoke}${rects([...ground(), ...FACTORY, ...ROCK])}${dragon}${spark}${poof}<g clip-path="url(#bay)">${hero}</g></g>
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
  process.stdout.write(`loop ${LOOP.toFixed(1)}s, fight ${fightStart.toFixed(1)}-${fightEnd.toFixed(1)}s\n`);
}
