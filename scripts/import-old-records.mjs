// One-time import of donor, contact and offline-donation records from the old
// Railway-hosted Supabase into the new project.
//
//   npm run import-old-records
//   npm run import-old-records -- old-admin@example.com   (skips the first question)
//
// Asks for the OLD admin login, then the NEW admin login. Passwords are typed by
// you, used only to sign in, and never stored. A copy of the records is kept in
// old-site-backup/ (git-ignored, contains personal data). Safe to run twice.
import { createClient } from "@supabase/supabase-js";
import fs from "node:fs";
import readline from "node:readline";

const OLD_URL = "https://kong-production-b1c2.up.railway.app";
// Public browser key that the old website shipped to every visitor.
const OLD_BUNDLE_PAGE = "https://tafheemul-islam.com/";
const TABLES = {
  donations: ["id", "name", "phone", "email", "is_archived", "created_at"],
  contact_messages: ["id", "name", "email", "subject", "message", "is_archived", "created_at"],
  offline_donations: ["id", "name", "phone", "amount", "purpose", "donation_date", "address", "is_archived", "created_at"],
};
const PAGE = 1000;

function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => rl.question(question, (answer) => (rl.close(), resolve(answer.trim()))));
}

// Shows a * per character so it is clear that typing works.
function askPassword(question) {
  const { stdin, stdout } = process;
  if (!stdin.isTTY) return ask(question);
  stdout.write(question);
  stdin.setRawMode(true);
  stdin.setEncoding("utf8");
  stdin.resume();
  return new Promise((resolve) => {
    let value = "";
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === "\u0003") process.exit(1); // Ctrl-C
        if (ch === "\r" || ch === "\n") {
          if (!value) continue; // an empty Enter is never a password: keep waiting
          stdin.off("data", onData);
          stdin.setRawMode(false);
          stdin.pause();
          stdout.write("\n");
          return resolve(value);
        }
        if (ch === "\b" || ch === "\u007f") {
          if (value) stdout.write("\b \b");
          value = value.slice(0, -1);
        } else if (ch >= " ") {
          value += ch;
          stdout.write("*");
        }
      }
    };
    stdin.on("data", onData);
  });
}

function readEnv() {
  const env = {};
  for (const line of fs.readFileSync(".env", "utf8").split(/\r?\n/)) {
    const m = line.match(/^(VITE_\w+)=(.*)$/);
    if (m) env[m[1]] = m[2].trim();
  }
  return env;
}

// Remembered in the backup folder, because the old page disappears once the domain moves.
const OLD_KEY_FILE = "old-site-backup/old-public-key.txt";

async function oldPublicKey() {
  if (process.env.OLD_ANON_KEY) return process.env.OLD_ANON_KEY;
  const readPage = async (url) => (await fetch(url)).text();
  const script = (await readPage(OLD_BUNDLE_PAGE).catch(() => "")).match(/src="(\/assets\/index-[^"]+\.js)"/)?.[1];
  const js = script && (await readPage(new URL(script, OLD_BUNDLE_PAGE)).catch(() => ""));
  const key = js?.includes(OLD_URL) && js.match(/eyJ[\w-]+\.eyJ[\w-]+\.[\w-]+/)?.[0];
  if (key) {
    fs.mkdirSync("old-site-backup", { recursive: true });
    fs.writeFileSync(OLD_KEY_FILE, key);
    return key;
  }
  if (fs.existsSync(OLD_KEY_FILE)) return fs.readFileSync(OLD_KEY_FILE, "utf8").trim();
  throw new Error("Could not read the old site's public key. Set OLD_ANON_KEY and run again.");
}

async function signIn(label, url, key, schema, knownEmail) {
  const client = createClient(url, key, { db: { schema }, auth: { persistSession: false } });
  for (let attempt = 1; attempt <= 5; attempt++) {
    const email = knownEmail || (await ask(`${label} admin email: `));
    const password = await askPassword(`\n>>> ${label}: type the password for ${email} and press Enter: `);
    const { error } = await client.auth.signInWithPassword({ email, password });
    if (!error) {
      console.log("Login OK\n");
      return client;
    }
    console.log(`Login failed: ${error.message}. Please try again.`);
  }
  console.log("Too many failed attempts. Nothing was changed.");
  process.exit(1);
}

const env = readEnv();
const oldDb = await signIn("OLD site", OLD_URL, await oldPublicKey(), "tafheemul", process.argv[2]);

const records = {};
for (const [table, columns] of Object.entries(TABLES)) {
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await oldDb.from(table).select("*").order("created_at").order("id").range(from, from + PAGE - 1);
    if (error) throw new Error(`Reading ${table}: ${error.message}`);
    rows.push(...data);
    if (data.length < PAGE) break;
  }
  records[table] = rows.map((row) => Object.fromEntries(columns.map((c) => [c, row[c] ?? (c === "address" ? "" : c === "is_archived" ? false : row[c])])));
  console.log(`  read ${rows.length} from ${table}`);
}

fs.mkdirSync("old-site-backup", { recursive: true });
fs.writeFileSync("old-site-backup/private-records.json", JSON.stringify(records, null, 2));
console.log("Backup saved to old-site-backup/private-records.json\n");

if (!env.VITE_SUPABASE_ANON_KEY) {
  console.log("The new Supabase key is not in .env yet, so nothing was imported.");
  console.log("Your records are safe in the backup. Run this again once the new project is ready.");
  process.exit(0);
}

const newDb = await signIn("NEW site", env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, "public");
for (const [table, rows] of Object.entries(records)) {
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await newDb.from(table).upsert(rows.slice(i, i + 500), { onConflict: "id", ignoreDuplicates: true });
    if (error) throw new Error(`Writing ${table}: ${error.message}`);
  }
  const { count, error } = await newDb.from(table).select("id", { count: "exact", head: true });
  if (error) throw new Error(`Checking ${table}: ${error.message}`);
  console.log(`  ${table}: ${rows.length} imported, ${count} now in the new database`);
}
console.log("\nDone.");
