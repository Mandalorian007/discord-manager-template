/**
 * Read-only: list webhooks and integrations in the guild (never prints tokens/URLs).
 *   pnpm script scripts/webhooks.ts [--md]
 */
import { WebhookType } from 'discord.js';
import { hasFlag } from '../src/client.js';
import { runScript } from '../src/script.js';

await runScript(async ({ guild, log }) => {
  const hooks = await guild.fetchWebhooks();
  const integrations = await guild.fetchIntegrations().catch(() => null);
  const md = hasFlag('--md');
  const rows = [...hooks.values()].map((h) => {
    const ch = guild.channels.cache.get(h.channelId);
    return {
      name: h.name,
      id: h.id,
      type: WebhookType[h.type],
      channel: ch ? `#${ch.name} (${ch.id})` : h.channelId,
      category: ch?.parent?.name ?? '(none)',
      createdBy: h.owner && 'username' in h.owner ? h.owner.username : 'unknown',
      application: h.applicationId ?? '-',
      created: h.createdAt.toISOString().slice(0, 10),
    };
  });
  if (md) {
    log('| Name | Webhook id | Type | Channel | Category | Created by | App id | Created |');
    log('|---|---|---|---|---|---|---|---|');
    for (const r of rows) log(`| ${Object.values(r).join(' | ')} |`);
  } else console.table(rows);
  if (integrations) {
    log('\nIntegrations:');
    for (const i of integrations.values()) log(`  ${i.name} (${i.type}, id ${i.id}${i.application ? `, app ${i.application.id}` : ''})`);
  }
});
