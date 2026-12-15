/**
 * Harness for one-off scripts in scripts/. Dry run by default; pass --apply to execute.
 *
 *   import { runScript } from '../src/script.js';
 *   await runScript(async ({ guild, act }) => {
 *     for (const c of guild.channels.cache.values())
 *       await act(`rename ${c.name}`, () => c.setName(c.name.toLowerCase()));
 *   });
 *
 *   pnpm script scripts/foo.ts           # dry run
 *   pnpm script scripts/foo.ts --apply   # for real
 */
import type { Client, GatewayIntentBits, Guild } from 'discord.js';
import { flagValue, hasFlag, withGuild } from './client.js';

export interface ScriptContext {
  guild: Guild;
  client: Client<true>;
  apply: boolean;
  /** Log an action; run `fn` only with --apply. Failures are logged and counted, not thrown. */
  act: (description: string, fn: () => Promise<unknown>) => Promise<void>;
  log: (...args: unknown[]) => void;
}

export async function runScript(
  fn: (ctx: ScriptContext) => Promise<void>,
  opts: { intents?: GatewayIntentBits[] } = {},
) {
  const apply = hasFlag('--apply');
  const guildId = flagValue('--guild');
  let actions = 0;
  let failures = 0;
  await withGuild(
    async (guild, client) => {
      console.log(`${apply ? 'APPLYING' : 'DRY RUN'} on ${guild.name} (${guild.id})`);
      const act: ScriptContext['act'] = async (description, run) => {
        actions++;
        console.log(`  ${apply ? '→' : '·'} ${description}`);
        if (!apply) return;
        try {
          await run();
        } catch (e) {
          failures++;
          console.error(`    ✗ ${e instanceof Error ? e.message : String(e)}`);
        }
      };
      await fn({ guild, client, apply, act, log: console.log });
    },
    { ...opts, ...(guildId && { guildId }) },
  );
  console.log(`\n${actions} action(s)${apply ? `, ${failures} failure(s)` : '. Re-run with --apply to execute.'}`);
  if (failures) process.exitCode = 1;
}
