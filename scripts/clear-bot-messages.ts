/**
 * Delete this bot's own messages in a channel, so the next `pnpm sync --apply` reposts the
 * template's managed messages fresh. Other people's messages are never touched.
 *   pnpm script scripts/clear-bot-messages.ts <channelId> [--apply]
 */
import { runScript } from '../src/script.js';

const id = process.argv.slice(2).find((a) => /^\d+$/.test(a));
if (!id) throw new Error('usage: pnpm script scripts/clear-bot-messages.ts <channelId> [--apply]');

await runScript(async ({ guild, client, act, log }) => {
  const ch = guild.channels.cache.get(id);
  if (!ch?.isTextBased()) throw new Error(`not a text channel: ${id}`);
  const mine = [...(await ch.messages.fetch({ limit: 100 })).values()]
    .filter((m) => m.author.id === client.user.id)
    .reverse();
  if (!mine.length) log(`  no bot messages in #${ch.name}`);
  for (const m of mine) {
    const label = m.embeds[0]?.title ?? m.content.slice(0, 60);
    await act(`delete bot message in #${ch.name}: "${label}" (${m.embeds.length} embed(s))`, () => m.delete());
  }
});
