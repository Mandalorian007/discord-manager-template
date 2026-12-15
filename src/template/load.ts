import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseTemplate, type Template } from './schema.js';

/** Load a template from a .ts/.js module (default export) or .json file. */
export async function loadTemplate(path: string): Promise<Template> {
  const abs = resolve(path);
  const mod = path.endsWith('.json')
    ? await import(pathToFileURL(abs).href, { with: { type: 'json' } })
    : await import(pathToFileURL(abs).href);
  return parseTemplate(mod.default);
}
