import Anthropic from '@anthropic-ai/sdk';
import { Calls, type Messenger } from './calls';
import { Db } from './db';
import { createApi } from './http';
import { claude, keywords } from './understand';

const log = (m: string) => console.log(`${new Date().toISOString()} ${m}`);
function secret(name: string): string {
  const v = process.env[name] ?? '';
  if (v.length < 32) {
    console.error(`${name} is missing or shorter than 32 characters. See .env.example.`);
    process.exit(1);
  }
  return v;
}

const tokens = { gateway: secret('GATEWAY_TOKEN'), admin: secret('ADMIN_TOKEN') };
const db = new Db(process.env.DATABASE || 'data/bawab.db', secret('HASH_SECRET'));

// With no provider, sending fails on purpose: the owner is rung instead of a false "sent".
const messenger: Messenger =
  process.env.MESSENGER === 'simulate'
    ? { sendPin: async () => log('simulated location message, nothing was sent') }
    : { sendPin: async () => { throw new Error('No message provider'); } };

const mind = process.env.ANTHROPIC_API_KEY
  ? claude(new Anthropic(), process.env.BAWAB_MODEL || 'claude-opus-5-6', log)
  : keywords;
const calls = new Calls(db, mind, messenger);
const server = createApi(db, calls, tokens, log, process.env.PHONE_LINE || null);
const port = Number(process.env.PORT || 8080);

const sweep = () => calls.sweep().catch((e: Error) => log(`sweep failed: ${e.message}`));
void sweep();
const timer = setInterval(sweep, 60_000);
server.listen(port, () => log(`Bawab call server on port ${port}, understanding by ${mind === keywords ? 'keywords' : 'model'}`));

for (const sig of ['SIGTERM', 'SIGINT'] as const) {
  process.once(sig, () => {
    clearInterval(timer);
    server.close(() => { db.close(); process.exit(0); });
    setTimeout(() => process.exit(1), 10_000).unref();
  });
}
