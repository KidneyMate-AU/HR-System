import { existsSync } from "node:fs";
import readline from "node:readline";
import { Writable } from "node:stream";
import { config } from "dotenv";
import { createAdminAccount } from "../lib/admin/bootstrap";
import { createServiceRoleClient } from "../lib/supabase/admin-config";

if (existsSync(".env.local")) config({ path: ".env.local", quiet: true });

let muted = false;
const output = new Writable({
  write(chunk, _enc, cb) {
    if (!muted) process.stdout.write(chunk);
    cb();
  },
});
const rl = readline.createInterface({ input: process.stdin, output, terminal: Boolean(process.stdin.isTTY) });
const lines: string[] = [];
const waiters: ((line: string) => void)[] = [];
rl.on("line", (line) => {
  const w = waiters.shift();
  if (w) w(line);
  else lines.push(line);
});

function ask(question: string, hidden = false): Promise<string> {
  process.stdout.write(question);
  muted = hidden;
  const next = lines.shift();
  const got = next !== undefined ? Promise.resolve(next) : new Promise<string>((r) => waiters.push(r));
  return got.then((answer) => {
    muted = false;
    if (hidden) process.stdout.write("\n");
    return answer;
  });
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set.");
  }
  const email = (await ask("Email: ")).trim();
  const fullName = (await ask("Full name: ")).trim();
  const password = await ask("Password: ", true);
  const confirm = await ask("Repeat password: ", true);
  if (password !== confirm) throw new Error("Passwords do not match.");

  const { username } = await createAdminAccount(createServiceRoleClient(url, key), {
    email,
    fullName,
    password,
  });
  const origin = process.env.NEXT_PUBLIC_ADMIN_ORIGIN ?? "http://admin.localhost:3000";
  console.log(`Administrator created. Username: ${username}`);
  console.log(`Sign in at ${origin}/login and set up your authenticator app.`);
  rl.close();
}

main().catch((err: unknown) => {
  rl.close();
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
