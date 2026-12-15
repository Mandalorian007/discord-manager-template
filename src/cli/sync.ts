/**
 * pnpm sync [template] [--apply] [--prune] [--only phase,phase]
 *
 * Diffs the live guild against a template and (with --apply) makes it match.
 * Default template: templates/server.ts. Default mode: dry run.
 */
import { GatewayIntentBits } from 'discord.js';
import { flagValue, hasFlag, positionalArgs, withGuild } from '../client.js';
import { PHASES, type Phase } from '../sync/plan.js';
import { sync } from '../sync/run.js';
import { loadTemplate } from '../template/load.js';

const templatePath = positionalArgs()[0] ?? 'templates/server.ts';
const apply = hasFlag('--apply');
const prune = hasFlag('--prune');
const guildId = flagValue('--guild');
/** Limit the run to some phases, e.g. `--only emojis` or `--only roles,roleOrder`. */
const onlyFlag = flagValue('--only');
const only = onlyFlag?.split(',').map((p) => p.trim()) as Phase[] | undefined;
const badPhase = only?.find((p) => !PHASES.includes(p));
if (badPhase) throw new Error(`unknown phase "${badPhase}"; phases: ${PHASES.join(', ')}`);

const template = await loadTemplate(templatePath);

await withGuild(
  async (guild) => {
    console.log(`${apply ? 'APPLYING' : 'DRY RUN'}: ${templatePath} -> ${guild.name} (${guild.id})${prune ? ' [prune]' : ''}${only ? ` [only: ${only.join(', ')}]` : ''}`);
    const res = await sync(guild, template, { apply, prune, ...(only && { only }) });
    console.log(
      `\n${res.changes} change(s), ${res.warnings} warning(s)` +
        (apply ? `, ${res.failures.length} failure(s)` : '') +
        (!apply && res.changes ? '. Re-run with --apply to execute.' : ''),
    );
    if (res.failures.length) process.exitCode = 1;
  },
  { intents: [GatewayIntentBits.GuildMembers], ...(guildId && { guildId }) },
);
