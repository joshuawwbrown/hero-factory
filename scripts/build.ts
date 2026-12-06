// Builds dist/ for the npm package. Node will not strip types from files under node_modules,
// so the published CLI ships as plain JavaScript made from tools/hero-factory/*.ts.
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { join } from 'node:path';

const src = join(import.meta.dirname, '..', 'tools', 'hero-factory');
const out = join(import.meta.dirname, '..', 'dist');
rmSync(out, { recursive: true, force: true });
mkdirSync(out);
for (const f of readdirSync(src).filter((f) => f.endsWith('.ts'))) {
  const js = stripTypeScriptTypes(readFileSync(join(src, f), 'utf8'), { mode: 'strip' })
    .replace(/(from\s+'\.\/[^']+)\.ts'/g, "$1.js'")
    .replace(/(import\(\s*'\.\/[^']+)\.ts'/g, "$1.js'");
  writeFileSync(join(out, f.replace(/\.ts$/, '.js')), js);
}
console.log(`built ${out}`);
