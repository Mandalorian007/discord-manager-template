/**
 * Read-only: print a channel's messages (oldest first).
 *   pnpm script scripts/read-channel.ts <channelId> [--limit N]
 * Pass --content to read other users' message text (needs the Message Content intent enabled in the dev portal).
 */
import { GatewayIntentBits } from 'discord.js';
import { flagValue, hasFlag } from '../src/client.js';
import { runScript } from '../src/script.js';

const id = process.argv.slice(2).find((a) => /^\d+$/.test(a));
if (!id) throw new Error('usage: pnpm script scripts/read-channel.ts <channelId> [--limit N]');
const limit = Number(flagValue('--limit') ?? 100);

await runScript(
  async ({ guild, log }) => {
    const ch = guild.channels.cache.get(id);
    if (!ch?.isTextBased()) throw new Error(`not a text channel: ${id}`);
    const msgs = [...(await ch.messages.fetch({ limit: Math.min(limit, 100) })).values()].reverse();
    log(`#${ch.name}: ${msgs.length} message(s)\n`);
    for (const m of msgs) {
      log(`--- ${m.createdAt.toISOString().slice(0, 16)} ${m.author.username}${m.pinned ? ' 📌' : ''}`);
      if (m.content) log(m.content);
      for (const e of m.embeds) log(`[embed] ${e.title ?? ''}\n${e.description ?? ''}`);
      for (const a of m.attachments.values()) log(`[attachment] ${a.name} (${a.contentType ?? '?'})`);
      if (!m.content && !m.embeds.length && !m.attachments.size) log('(no visible content)');
    }
  },
  // --content requests the Message Content intent (enable it in the dev portal first)
  { intents: hasFlag('--content') ? [GatewayIntentBits.MessageContent] : [] },
);
