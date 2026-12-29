// Handles both public forms (donor details and contact messages):
// validate -> throttle -> save -> email. The row is saved before any email is
// attempted, and an email failure is only logged, so a submission is never lost
// and the visitor never sees a mail-server error.
//
// Secrets (Dashboard -> Edge Functions -> Secrets):
//   GMAIL_USER, GMAIL_APP_PASSWORD   required for email
//   NOTIFY_EMAIL                     optional; defaults to GMAIL_USER
import { createClient } from "npm:@supabase/supabase-js@2";
import nodemailer from "npm:nodemailer@7";
import { contactEmail, donorEmail, ownerEmail } from "./templates.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const FIELDS = {
  donation: { name: 120, phone: 30, email: 200 },
  contact: { name: 120, email: 200, subject: 200, message: 5000 },
} as const;

const MAX_PER_WINDOW = 5;
const WINDOW_MS = 10 * 60 * 1000;

const db = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

async function hashIp(req: Request): Promise<string> {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
  const salted = new TextEncoder().encode(`${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}:${ip}`);
  const digest = await crypto.subtle.digest("SHA-256", salted);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function overLimit(ipHash: string): Promise<boolean> {
  const since = new Date(Date.now() - WINDOW_MS).toISOString();
  await db.from("form_rate_limits").delete().lt("created_at", since);
  const { count, error } = await db
    .from("form_rate_limits")
    .select("id", { count: "exact", head: true })
    .eq("ip_hash", ipHash)
    .gte("created_at", since);
  if (error) {
    console.error("rate limit lookup failed", error.message);
    return false; // never block a genuine donor because of our own bookkeeping
  }
  if ((count ?? 0) >= MAX_PER_WINDOW) return true;
  await db.from("form_rate_limits").insert({ ip_hash: ipHash });
  return false;
}

async function sendEmails(type: "donation" | "contact", d: Record<string, string>) {
  const user = Deno.env.get("GMAIL_USER");
  const pass = Deno.env.get("GMAIL_APP_PASSWORD")?.replace(/\s/g, "");
  if (!user || !pass) {
    console.error("GMAIL_USER / GMAIL_APP_PASSWORD not set: submission saved, no email sent");
    return;
  }
  const owner = Deno.env.get("NOTIFY_EMAIL") || user;
  const from = { name: "Tafheem-ul-Islam Trust", address: user };
  // Port 465: Supabase blocks outgoing 25 and 587.
  const mailer = nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user, pass } });

  const mails = type === "donation"
    ? [
      { from, to: d.email, subject: "Thank you for supporting Tafheem-ul-Islam Trust", html: donorEmail(d as never) },
      { from, to: owner, replyTo: d.email, subject: "New donor submission received", html: ownerEmail(d as never) },
    ]
    : [
      { from, to: owner, replyTo: d.email, subject: `New Website Contact Submission: ${d.subject}`, html: contactEmail(d as never) },
    ];

  const results = await Promise.allSettled(mails.map((m) => mailer.sendMail(m)));
  for (const r of results) if (r.status === "rejected") console.error("email failed", r.reason?.message ?? r.reason);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "Invalid request" });
  }

  const type = body?.type;
  if (type !== "donation" && type !== "contact") return json(400, { error: "Invalid request" });

  // Hidden field that people never fill in. Pretend success so bots move on.
  if (typeof body.website === "string" && body.website !== "") return json(200, { success: true });

  const data: Record<string, string> = {};
  for (const [field, max] of Object.entries(FIELDS[type])) {
    const value = typeof body[field] === "string" ? (body[field] as string).trim() : "";
    if (!value) return json(400, { error: `Please fill in your ${field}.` });
    if (value.length > max) return json(400, { error: `Your ${field} is too long.` });
    data[field] = value;
  }
  if (!/^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(data.email)) {
    return json(400, { error: "Please enter a valid email address." });
  }
  if (data.phone && !/^\+?[\d\s().-]{7,}$/.test(data.phone)) {
    return json(400, { error: "Please enter a valid phone number." });
  }

  if (await overLimit(await hashIp(req))) {
    return json(429, { error: "Too many submissions. Please try again in a few minutes." });
  }

  const { error } = await db.from(type === "donation" ? "donations" : "contact_messages").insert(data);
  if (error) {
    console.error("insert failed", error.message);
    return json(500, { error: "Could not save your details. Please try again." });
  }

  // Reply now; finish the emails in the background.
  const emails = sendEmails(type, data).catch((e) => console.error("email failed", e));
  // deno-lint-ignore no-explicit-any
  const runtime = (globalThis as any).EdgeRuntime;
  if (runtime?.waitUntil) runtime.waitUntil(emails);
  else await emails;

  return json(200, { success: true });
});
