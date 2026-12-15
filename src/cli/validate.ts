/**
 * pnpm validate [template]
 *
 * Checks a template offline (no Discord connection): schema, duplicate names, and that every
 * local embed image and emoji file exists (emojis also within Discord's 256 KiB limit).
 * Useful in CI and before a first sync.
 */
import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { positionalArgs } from '../client.js';
import { loadTemplate } from '../template/load.js';

const path = positionalArgs()[0] ?? 'templates/server.ts';
const t = await loadTemplate(path);
const problems: string[] = [];
const isUrl = (s: string) => /^https?:\/\//.test(s);

const channels = [...t.channels, ...t.categories.flatMap((c) => c.channels)];
for (const img of channels.flatMap((c) => c.messages ?? []).flatMap((m) => m.embeds ?? []).map((e) => e.image)) {
  if (img && !isUrl(img) && !existsSync(resolve(img))) problems.push(`embed image not found: ${img}`);
}
for (const e of t.emojis ?? []) {
  if (!e.file) continue;
  if (!existsSync(resolve(e.file))) problems.push(`emoji :${e.name}: file not found: ${e.file}`);
  else if (statSync(resolve(e.file)).size > 256 * 1024) problems.push(`emoji :${e.name}: ${e.file} is over Discord's 256 KiB limit`);
}
if (t.guild?.systemChannel && !channels.some((c) => c.name === t.guild!.systemChannel))
  problems.push(`guild.systemChannel "${t.guild.systemChannel}" is not a channel name in this template`);

if (problems.length) {
  for (const p of problems) console.error(`${path}: ${p}`);
  process.exit(1);
}
const messages = channels.reduce((n, c) => n + (c.messages?.length ?? 0), 0);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
console.log(
  `${path} OK: ${plural(t.roles.length, 'role', 'roles')}, ${plural(t.categories.length, 'category', 'categories')}, ` +
    `${plural(channels.length, 'channel', 'channels')}, ${plural(messages, 'managed message', 'managed messages')}, ` +
    `${t.emojis ? plural(t.emojis.length, 'emoji', 'emojis') : 'emojis unmanaged'}`,
);
