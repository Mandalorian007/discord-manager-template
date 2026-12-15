/**
 * Example one-off: prefix every voice channel name with 🔊 if it isn't already.
 * Copy this file as a starting point for migrations.
 *
 *   pnpm script scripts/example-prefix-voice-channels.ts [--apply]
 */
import { ChannelType } from 'discord.js';
import { runScript } from '../src/script.js';

await runScript(async ({ guild, act }) => {
  for (const c of guild.channels.cache.values()) {
    if (c.type !== ChannelType.GuildVoice || c.name.startsWith('🔊')) continue;
    await act(`rename "${c.name}" -> "🔊 ${c.name}"`, () => c.setName(`🔊 ${c.name}`));
  }
});
