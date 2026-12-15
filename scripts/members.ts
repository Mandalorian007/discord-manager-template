/**
 * Read-only member list, sorted by server join date.
 *   pnpm script scripts/members.ts          # table
 *   pnpm script scripts/members.ts --csv    # CSV to stdout
 */
import { GatewayIntentBits } from 'discord.js';
import { hasFlag } from '../src/client.js';
import { runScript } from '../src/script.js';

await runScript(
  async ({ guild, log }) => {
    const members = [...(await guild.members.fetch()).values()].sort(
      (a, b) => (a.joinedTimestamp ?? 0) - (b.joinedTimestamp ?? 0),
    );
    const rows = members.map((m, i) => ({
      '#': String(i + 1),
      username: m.user.username + (m.user.bot ? ' [bot]' : ''),
      displayName: m.displayName,
      joined: m.joinedAt?.toISOString().slice(0, 10) ?? '?',
      roles: m.roles.cache.filter((r) => r.id !== guild.id).map((r) => r.name).join(', ') || '-',
      id: m.id,
    }));

    if (hasFlag('--csv')) {
      const cols = Object.keys(rows[0]!) as (keyof (typeof rows)[0])[];
      log(cols.join(','));
      for (const r of rows) log(cols.map((c) => JSON.stringify(r[c])).join(','));
      return;
    }
    const cols = Object.keys(rows[0]!) as (keyof (typeof rows)[0])[];
    const w = cols.map((c) => Math.max(c.length, ...rows.map((r) => r[c].length)));
    const line = (r: Record<string, string>) => cols.map((c, i) => r[c]!.padEnd(w[i]!)).join('  ');
    log(line(Object.fromEntries(cols.map((c) => [c, c]))));
    log(w.map((n) => '-'.repeat(n)).join('  '));
    for (const r of rows) log(line(r));
  },
  { intents: [GatewayIntentBits.GuildMembers] },
);
