// Draws a Claude Code session as a terminal window (SVG), from a transcript file:
// docs/demo/<name>.json -> docs/demo/<name>.svg. The transcript is cut from a real run's
// stream-json log; "…" marks what was left out. Run: node scripts/demo.ts
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

type Entry =
  | { kind: 'user'; text: string }
  | { kind: 'text'; text: string }
  | { kind: 'tool'; call: string; out?: string[] }
  | { kind: 'note'; text: string };
type Transcript = { title: string; entries: Entry[] };

const COLS = 96;
const CW = 8.4; // advance of a 14px monospace glyph
const LH = 20;
const PADX = 20;
const TOP = 44;
const C = {
  // the person's messages are amber on a warm box; Claude's replies white; tool calls green, output grey
  bg: '#16181d', bar: '#22252c', border: '#3a3f4a', text: '#f2f4f7', dim: '#8b93a1', user: '#f5c983',
  prompt: '#2d2720', dot: '#f2f4f7', tool: '#6fdc7c', accent: '#f0954a', note: '#6b7280',
};

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Wrap text to n columns, keeping line breaks; list items hang under their first word. */
function wrapHang(text: string, n: number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    if (!para.trim()) { out.push(''); continue; }
    const lead = para.match(/^\s*(?:[-*•] |\d+\. |[a-z]\) )?/)![0];
    const hang = ' '.repeat(lead.length);
    const words = para.slice(lead.length).split(' ');
    let line = lead;
    let first = true;
    for (const w of words) {
      const pre = first ? lead : hang;
      if (line.length > pre.length && (line + ' ' + w).length > n) {
        out.push(line);
        line = hang + w;
        first = false;
      } else line = line.length > pre.length ? line + ' ' + w : pre + w;
    }
    out.push(line);
  }
  return out;
}

type Row = { x: number; text: string; fill: string; bold?: boolean; italic?: boolean; boxed?: boolean };

function rows(t: Transcript): Row[][] {
  const out: Row[][] = [];
  const push = (r: Row[]) => out.push(r);
  for (const e of t.entries) {
    if (e.kind === 'user') {
      const lines = wrapHang(e.text, COLS - 4);
      lines.forEach((l, i) => push([{ x: 0, text: i === 0 ? '>' : ' ', fill: C.accent, boxed: true }, { x: 2, text: l, fill: C.user, boxed: true }]));
      push([]);
    } else if (e.kind === 'text') {
      const lines = wrapHang(e.text, COLS - 2);
      lines.forEach((l, i) => push([...(i === 0 ? [{ x: 0, text: '⏺', fill: C.dot }] : []), { x: 2, text: l, fill: C.text }]));
      push([]);
    } else if (e.kind === 'tool') {
      const lines = wrapHang(e.call, COLS - 2);
      lines.forEach((l, i) => push([...(i === 0 ? [{ x: 0, text: '⏺', fill: C.tool }] : []), { x: 2, text: l, fill: C.text, bold: i === 0 }]));
      (e.out ?? []).forEach((o, i) => {
        for (const [j, l] of wrapHang(o, COLS - 7).entries()) push([...(i === 0 && j === 0 ? [{ x: 2, text: '⎿', fill: C.dim }] : []), { x: 5, text: l, fill: C.dim }]);
      });
      push([]);
    } else {
      for (const l of wrapHang(e.text, COLS)) push([{ x: 0, text: l, fill: C.note, italic: true }]);
      push([]);
    }
  }
  while (out.length && out[out.length - 1].length === 0) out.pop();
  return out;
}

export function windowSvg(t: Transcript): string {
  const rs = rows(t);
  const w = Math.ceil(COLS * CW + 2 * PADX);
  const h = TOP + rs.length * LH + 24;
  const body: string[] = [];
  // the prompt box behind each run of user lines
  let i = 0;
  while (i < rs.length) {
    if (rs[i].some((r) => r.boxed)) {
      let j = i;
      while (j < rs.length && rs[j].some((r) => r.boxed)) j++;
      body.push(`<rect x="${PADX - 8}" y="${TOP + i * LH - 4}" width="${w - 2 * PADX + 16}" height="${(j - i) * LH + 8}" rx="4" fill="${C.prompt}"/><rect x="${PADX - 8}" y="${TOP + i * LH - 4}" width="3" height="${(j - i) * LH + 8}" fill="${C.accent}"/>`);
      i = j;
    } else i++;
  }
  rs.forEach((r, n) => {
    if (!r.length) return;
    const spans = r.map((c) => `<tspan x="${PADX + c.x * CW}"${c.bold ? ' font-weight="700"' : ''}${c.italic ? ' font-style="italic"' : ''} fill="${c.fill}">${esc(c.text)}</tspan>`).join('');
    body.push(`<text y="${TOP + n * LH + 11}">${spans}</text>`);
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(t.title)}">
<style>text{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace;font-size:14px;white-space:pre;dominant-baseline:middle}</style>
<rect width="100%" height="100%" rx="10" fill="${C.bg}" stroke="${C.border}"/>
<path d="M10 0.5h${w - 20}a9.5 9.5 0 0 1 9.5 9.5v18h-${w - 1}v-18a9.5 9.5 0 0 1 9.5-9.5z" fill="${C.bar}"/>
<circle cx="20" cy="14" r="5" fill="#4a4f59"/><circle cx="38" cy="14" r="5" fill="#4a4f59"/><circle cx="56" cy="14" r="5" fill="#4a4f59"/>
<text x="${w / 2}" y="15" text-anchor="middle"><tspan fill="${C.dim}">${esc(t.title)}</tspan></text>
${body.join('\n')}
</svg>
`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs', process.argv[2] ?? 'demo');
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
    const t = JSON.parse(readFileSync(join(dir, f), 'utf8')) as Transcript;
    writeFileSync(join(dir, f.replace(/\.json$/, '.svg')), windowSvg(t));
    console.log(`wrote docs/demo/${f.replace(/\.json$/, '.svg')}`);
  }
}
