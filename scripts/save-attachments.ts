/**
 * Read-only on Discord: download a channel's message attachments to a local folder.
 *   pnpm script scripts/save-attachments.ts <channelId> <outDir>
 * Files are named <n>-<original name> in message order (oldest first).
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { runScript } from '../src/script.js';

const [id, outDir] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
if (!id || !outDir) throw new Error('usage: pnpm script scripts/save-attachments.ts <channelId> <outDir>');

await runScript(async ({ guild, log }) => {
  const ch = guild.channels.cache.get(id);
  if (!ch?.isTextBased()) throw new Error(`not a text channel: ${id}`);
  const msgs = [...(await ch.messages.fetch({ limit: 100 })).values()].reverse();
  await mkdir(outDir, { recursive: true });
  let n = 0;
  for (const m of msgs)
    for (const a of m.attachments.values()) {
      const file = join(outDir, `${++n}-${a.name}`);
      const res = await fetch(a.url);
      if (!res.ok) throw new Error(`download failed ${res.status}: ${a.name}`);
      await writeFile(file, Buffer.from(await res.arrayBuffer()));
      log(`  saved ${file} (${a.width}x${a.height})`);
    }
});
