import 'dotenv/config';
import { z } from 'zod';

const Env = z.object({
  DISCORD_TOKEN: z.string().min(1, 'DISCORD_TOKEN is missing (see .env.example)'),
  GUILD_ID: z.string().regex(/^\d+$/, 'GUILD_ID must be a numeric snowflake'),
});

export type Env = z.infer<typeof Env>;

export function loadEnv(): Env {
  const result = Env.safeParse(process.env);
  if (!result.success) {
    for (const issue of result.error.issues) console.error(`env: ${issue.message}`);
    process.exit(1);
  }
  return result.data;
}
