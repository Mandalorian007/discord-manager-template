/**
 * Delete channels by id. Refuses channels that have webhooks or are categories with children.
 *   pnpm script scripts/delete-channel.ts <channelId> [...] [--apply]
 */
import { ChannelType } from 'discord.js';
import { runScript } from '../src/script.js';

const ids = process.argv.slice(2).filter((a) => !a.startsWith('--'));
if (!ids.length) throw new Error('usage: pnpm script scripts/delete-channel.ts <channelId> [...] [--apply]');

await runScript(async ({ guild, act, log }) => {
  const hooked = new Set((await guild.fetchWebhooks()).map((h) => h.channelId));
  for (const id of ids) {
    const c = guild.channels.cache.get(id);
    if (!c) { log(`  ! not found: ${id}`); continue; }
    if (hooked.has(c.id)) { log(`  ! refusing: #${c.name} has webhooks`); continue; }
    if (c.type === ChannelType.GuildCategory && guild.channels.cache.some((x) => x.parentId === c.id)) {
      log(`  ! refusing: category "${c.name}" is not empty`); continue;
    }
    await act(`delete #${c.name} (${c.id}) in "${c.parent?.name ?? '(none)'}"`, () => c.delete('discord-manager'));
  }
});
