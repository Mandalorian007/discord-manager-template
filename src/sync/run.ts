import type { Guild } from 'discord.js';
import type { Template } from '../template/schema.js';
import { PHASES, planPhase, type Op, type Phase, type PlanOptions } from './plan.js';

const ICON: Record<Op['kind'], string> = {
  create: '+',
  update: '~',
  reorder: '↕',
  delete: '-',
  warn: '!',
  info: '·',
};

export function printOps(phase: string, ops: Op[]) {
  if (!ops.length) return;
  console.log(`\n[${phase}]`);
  for (const op of ops) {
    console.log(`  ${ICON[op.kind]} ${op.kind.padEnd(7)} ${op.target}`);
    for (const c of op.changes) console.log(`      ${c}`);
  }
}

export interface SyncResult {
  changes: number;
  warnings: number;
  failures: { op: Op; error: unknown }[];
}

/** Full member fetch; the gateway allows ~1 per 30s per guild, so wait out a rate limit instead of crashing. */
export async function fetchMembers(guild: Guild, attempts = 3): Promise<void> {
  for (let i = 1; ; i++) {
    try {
      await guild.members.fetch();
      return;
    } catch (error) {
      const retry = (error as { data?: { retry_after?: number } }).data?.retry_after;
      if (retry === undefined || i >= attempts) throw error;
      console.log(`  (member list rate-limited; waiting ${Math.ceil(retry)}s)`);
      await new Promise((r) => setTimeout(r, Math.ceil(retry * 1000) + 500));
    }
  }
}

/**
 * Dry run: plan every phase against current state and print.
 * Apply: for each phase, re-fetch state, plan, print, execute. Re-planning between phases means
 * later phases see roles/categories created by earlier ones.
 */
export async function sync(guild: Guild, t: Template, opts: PlanOptions & { apply: boolean; only?: Phase[] }): Promise<SyncResult> {
  const result: SyncResult = { changes: 0, warnings: 0, failures: [] };
  const phases = opts.only ? PHASES.filter((p) => opts.only!.includes(p)) : PHASES;
  const needsMembers = t.roles.some((r) => r.members) && phases.includes('roleMembers');
  if (needsMembers) await fetchMembers(guild);
  for (const phase of phases) {
    if (opts.apply) {
      await Promise.all([guild.roles.fetch(), guild.channels.fetch(), guild.emojis.fetch()]);
      if (needsMembers && phase === 'roleMembers') await fetchMembers(guild);
    }
    const ops = await planPhase(phase, guild, t, opts);
    printOps(phase, ops);
    result.warnings += ops.filter((o) => o.kind === 'warn').length;
    const actionable = ops.filter((o) => o.run);
    result.changes += actionable.length;
    if (!opts.apply) continue;
    for (const op of actionable) {
      try {
        await op.run!();
      } catch (error) {
        result.failures.push({ op, error });
        console.error(`  ✗ failed: ${op.target}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    if (result.failures.length) {
      console.error(`\nAborting: phase "${phase}" had failures; later phases were not run.`);
      break;
    }
  }
  return result;
}
