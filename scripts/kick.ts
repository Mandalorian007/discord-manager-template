/**
 * Kick members by username or id.
 *   pnpm script scripts/kick.ts <user> [<user>...] [--reason "text"] [--apply]
 */
import { GatewayIntentBits } from 'discord.js';
import { flagValue } from '../src/client.js';
import { runScript } from '../src/script.js';

const reason = flagValue('--reason') ?? 'discord-manager';
const refs = process.argv.slice(2).filter((a, i, arr) => !a.startsWith('--') && arr[i - 1] !== '--reason');
if (!refs.length) throw new Error('usage: pnpm script scripts/kick.ts <user> [...] [--apply]');

await runScript(
  async ({ guild, act, log }) => {
    const members = await guild.members.fetch();
    for (const ref of refs) {
      const m = members.get(ref) ?? members.find((x) => x.user.username.toLowerCase() === ref.toLowerCase());
      if (!m) {
        log(`  ! not found: ${ref}`);
        continue;
      }
      if (!m.kickable) {
        log(`  ! cannot kick ${m.user.username} (owner or above bot)`);
        continue;
      }
      await act(`kick ${m.user.username} (${m.displayName}, ${m.id}) reason="${reason}"`, () => m.kick(reason));
    }
  },
  { intents: [GatewayIntentBits.GuildMembers] },
);
