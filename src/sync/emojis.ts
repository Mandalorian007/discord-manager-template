import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Guild, GuildEmoji } from 'discord.js';
import type { EmojiT, Template } from '../template/schema.js';
import type { Op } from './plan.js';
import { matchOne, REASON } from './resolve.js';

const MAX_BYTES = 256 * 1024;

type LiveEmoji = { id: string; name: string; emoji: GuildEmoji };

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

/** Template emojis matched to live ones: pinned ids first, then name/aliases. */
export function matchEmojis(guild: Guild, defs: EmojiT[]): Map<EmojiT, GuildEmoji | undefined> {
  const live: LiveEmoji[] = [...guild.emojis.cache.values()].map((emoji) => ({ id: emoji.id, name: emoji.name ?? '', emoji }));
  const used = new Set<string>();
  const out = new Map<EmojiT, GuildEmoji | undefined>();
  for (const d of defs.filter((d) => d.id)) {
    const hit = live.find((l) => l.id === d.id);
    if (hit) used.add(hit.id), out.set(d, hit.emoji);
  }
  for (const d of defs) {
    if (out.has(d)) continue;
    const hit = matchOne({ ...d, id: undefined }, [live], used);
    if (hit) used.add(hit.id);
    out.set(d, hit?.emoji);
  }
  return new Map(defs.map((d) => [d, out.get(d)]));
}

/** Local file problems, or undefined when it's uploadable. */
function fileProblem(file: string): string | undefined {
  const path = resolve(process.cwd(), file);
  if (!existsSync(path)) return `file not found: ${file}`;
  const size = statSync(path).size;
  if (size > MAX_BYTES) return `file is ${Math.round(size / 1024)} KiB; Discord's limit is 256 KiB`;
  return undefined;
}

/** Compares the live image with the local file. Fetch failures are reported, never fatal. */
async function imageDiffers(emoji: GuildEmoji, file: string): Promise<string | undefined> {
  try {
    const res = await fetch(emoji.imageURL({ extension: emoji.animated ? 'gif' : 'png' }));
    if (!res.ok) return `could not fetch live image (HTTP ${res.status})`;
    const live = new Uint8Array(await res.arrayBuffer());
    const local = readFileSync(resolve(process.cwd(), file));
    return sha(live) === sha(local) ? undefined : `image differs from ${file}`;
  } catch (error) {
    return `could not fetch live image (${error instanceof Error ? error.message : String(error)})`;
  }
}

export async function planEmojis(guild: Guild, t: Template): Promise<Op[]> {
  if (!t.emojis) return [];
  const ops: Op[] = [];
  for (const [def, live] of matchEmojis(guild, t.emojis)) {
    if (!live) {
      if (!def.file) {
        ops.push({ kind: 'warn', target: `emoji :${def.name}:`, changes: ['not on the server and no `file` to upload'] });
        continue;
      }
      const problem = fileProblem(def.file);
      if (problem) {
        ops.push({ kind: 'warn', target: `emoji :${def.name}:`, changes: [problem] });
        continue;
      }
      ops.push({
        kind: 'create',
        target: `emoji :${def.name}:`,
        changes: [`from ${def.file}`],
        run: () => guild.emojis.create({ attachment: resolve(process.cwd(), def.file!), name: def.name, reason: REASON }),
      });
      continue;
    }
    if (live.name !== def.name) {
      ops.push({
        kind: 'update',
        target: `emoji :${live.name}:`,
        changes: [`name: "${live.name}" -> "${def.name}"`],
        run: () => live.edit({ name: def.name, reason: REASON }),
      });
    }
    if (def.file) {
      const problem = fileProblem(def.file) ?? (await imageDiffers(live, def.file));
      if (problem)
        ops.push({
          kind: 'warn',
          target: `emoji :${def.name}:`,
          changes: [problem, 'Discord cannot replace an emoji image; delete it by hand to re-upload (new id, existing reactions are lost)'],
        });
    }
  }
  return ops;
}

/** Unmanaged emojis, for the prune phase (only when the template manages emojis). */
export function pruneEmojis(guild: Guild, t: Template, prune: boolean): Op[] {
  if (!t.emojis) return [];
  const keep = new Set([...matchEmojis(guild, t.emojis).values()].filter(Boolean).map((e) => e!.id));
  return [...guild.emojis.cache.values()]
    .filter((e) => !keep.has(e.id))
    .map((e) => ({
      kind: prune ? ('delete' as const) : ('info' as const),
      target: `emoji :${e.name}:${prune ? '' : ' (unmanaged; --prune deletes)'}`,
      changes: [],
      ...(prune && { run: () => e.delete(REASON) }),
    }));
}
