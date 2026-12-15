import { Client, Events, GatewayIntentBits, type Guild } from 'discord.js';
import { loadEnv } from './env.js';

export interface WithGuildOptions {
  /** Extra gateway intents. `Guilds` is always included. GuildMembers is privileged (enable it in the dev portal). */
  intents?: GatewayIntentBits[];
  /** Override GUILD_ID from .env */
  guildId?: string;
}

/**
 * Log in, fetch the guild with roles + channels cached, run `fn`, and always log out.
 */
export async function withGuild<T>(
  fn: (guild: Guild, client: Client<true>) => Promise<T>,
  opts: WithGuildOptions = {},
): Promise<T> {
  const env = loadEnv();
  const client = new Client({ intents: [GatewayIntentBits.Guilds, ...(opts.intents ?? [])] });
  try {
    const ready = new Promise<Client<true>>((resolve) => client.once(Events.ClientReady, resolve));
    await client.login(env.DISCORD_TOKEN);
    const readyClient = await ready;
    const guildId = opts.guildId ?? env.GUILD_ID;
    const guild = await readyClient.guilds.fetch(guildId).catch((e: { code?: number }) => {
      if (e.code === 10004) throw new Error(`Bot is not in guild ${guildId}. Run \`pnpm invite\` to get the add-bot URL.`);
      throw e;
    });
    await Promise.all([guild.roles.fetch(), guild.channels.fetch()]);
    return await fn(guild, readyClient);
  } finally {
    await client.destroy();
  }
}

/** Minimal argv flag helper: hasFlag('--apply'), flagValue('--out') */
export const hasFlag = (name: string) => process.argv.includes(name);
export function flagValue(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
export const positionalArgs = () => {
  const out: string[] = [];
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a.startsWith('--')) {
      // flags that take a value
      if (['--out', '--guild', '--only'].includes(a)) i++;
      continue;
    }
    out.push(a);
  }
  return out;
};
