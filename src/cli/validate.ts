/**
 * pnpm validate [template]
 *
 * Checks a template offline (no Discord connection): schema, duplicate names, and that every
 * local embed image exists. Useful in CI and before a first sync.
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { positionalArgs } from '../client.js';
import { loadTemplate } from '../template/load.js';

const path = positionalArgs()[0] ?? 'templates/server.ts';
const t = await loadTemplate(path);

const channels = [...t.channels, ...t.categories.flatMap((c) => c.channels)];
const missing = channels
  .flatMap((c) => c.messages ?? [])
  .flatMap((m) => m.embeds ?? [])
  .map((e) => e.image)
  .filter((img): img is string => !!img && !/^https?:\/\//.test(img) && !existsSync(resolve(img)));

if (missing.length) {
  console.error(`${path}: missing image file(s): ${missing.join(', ')}`);
  process.exit(1);
}
const messages = channels.reduce((n, c) => n + (c.messages?.length ?? 0), 0);
console.log(
  `${path} OK: ${t.roles.length} role(s), ${t.categories.length} categor${t.categories.length === 1 ? 'y' : 'ies'}, ` +
    `${channels.length} channel(s), ${messages} managed message(s)`,
);
