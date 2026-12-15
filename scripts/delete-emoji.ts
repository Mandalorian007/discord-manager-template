/**
 * Delete custom emojis by name or id. Use it to replace an emoji's image: Discord can't swap
 * the image in place, so delete it here and the next `pnpm sync --apply` uploads the new file.
 * The re-uploaded emoji gets a new id: existing reactions and <:name:id> references break.
 *   pnpm script scripts/delete-emoji.ts <name|id> [...] [--apply]
 */
import { runScript } from '../src/script.js';

const refs = process.argv.slice(2).filter((a) => !a.startsWith('--'));
if (!refs.length) throw new Error('usage: pnpm script scripts/delete-emoji.ts <name|id> [...] [--apply]');

await runScript(async ({ guild, act, log }) => {
  const emojis = await guild.emojis.fetch();
  for (const ref of refs) {
    const e = emojis.get(ref) ?? emojis.find((x) => x.name === ref.replace(/^:|:$/g, ''));
    if (!e) {
      log(`  ! not found: ${ref}`);
      continue;
    }
    await act(`delete emoji :${e.name}: (${e.id})${e.animated ? ' [animated]' : ''}`, () => e.delete('discord-manager'));
  }
});
