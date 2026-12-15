/** pnpm invite: prints the OAuth URL to add the bot to a server with Administrator. */
import { Client, Events, GatewayIntentBits } from 'discord.js';
import 'dotenv/config';

const client = new Client({ intents: [GatewayIntentBits.Guilds] });
client.once(Events.ClientReady, async (c) => {
  console.log(`Bot: ${c.user.tag}`);
  console.log(`https://discord.com/oauth2/authorize?client_id=${c.user.id}&scope=bot+applications.commands&permissions=8`);
  console.log(`In servers: ${c.guilds.cache.map((g) => `${g.name} (${g.id})`).join(', ') || 'none'}`);
  await c.destroy();
});
if (!process.env.DISCORD_TOKEN) throw new Error('DISCORD_TOKEN missing in .env');
await client.login(process.env.DISCORD_TOKEN);
