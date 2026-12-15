/**
 * Read-only server overview: guild settings, members, and their roles.
 *   pnpm script scripts/overview.ts
 */
import { GatewayIntentBits } from 'discord.js';
import { runScript } from '../src/script.js';

await runScript(
  async ({ guild, log }) => {
    const members = await guild.members.fetch();
    log({
      name: guild.name,
      created: guild.createdAt.toISOString(),
      owner: (await guild.fetchOwner()).user.tag,
      features: guild.features,
      verificationLevel: guild.verificationLevel,
      explicitContentFilter: guild.explicitContentFilter,
      defaultNotifications: guild.defaultMessageNotifications,
      systemChannel: guild.systemChannel?.name,
      rulesChannel: guild.rulesChannel?.name,
      boostTier: guild.premiumTier,
      emojis: guild.emojis.cache.size,
      stickers: guild.stickers.cache.size,
    });
    log(`\nMembers (${members.size}):`);
    for (const m of members.values()) {
      const roles = m.roles.cache.filter((r) => r.id !== guild.id).map((r) => r.name);
      log(`  ${m.user.bot ? '[bot] ' : ''}${m.user.tag}${m.nickname ? ` (${m.nickname})` : ''} — ${roles.join(', ') || 'no roles'}`);
    }
  },
  { intents: [GatewayIntentBits.GuildMembers] },
);
