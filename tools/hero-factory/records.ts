// Reading and writing YAML records. Every write is validated first; nothing invalid reaches disk.
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { dirname } from 'node:path';
import YAML from 'yaml';
import { validate } from './schemas.ts';
import { UserError } from './util.ts';

export type Rec = Record<string, any>;

export function parseYaml(text: string): unknown {
  return YAML.parse(text);
}

export function toYaml(value: unknown): string {
  return YAML.stringify(value, { lineWidth: 0 });
}

export function readRecord<T extends Rec = Rec>(path: string, schema?: string): T {
  if (!existsSync(path)) throw new UserError(`missing record: ${path}`);
  let rec: T;
  try {
    rec = YAML.parse(readFileSync(path, 'utf8')) as T;
  } catch (e) {
    throw new UserError(`${path} is not valid YAML: ${(e as Error).message}`);
  }
  if (schema && rec?.schema !== schema) throw new UserError(`${path} should be schema ${schema}, found ${rec?.schema}`);
  return rec;
}

export function tryRead<T extends Rec = Rec>(path: string, schema?: string): T | null {
  return existsSync(path) ? readRecord<T>(path, schema) : null;
}

export function writeRecord(path: string, rec: Rec): void {
  const ordered: Rec = { schema: rec.schema };
  for (const [k, v] of Object.entries(rec)) if (k !== 'schema') ordered[k] = v;
  const errs = validate(ordered);
  if (errs.length) throw new UserError(`refusing to write ${path} (${ordered.schema}):\n  - ${errs.join('\n  - ')}`);
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp-${process.pid}`;
  writeFileSync(tmp, toYaml(ordered));
  renameSync(tmp, path);
}
