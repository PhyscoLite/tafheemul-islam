// Lets admins store media on Cloudinary without the API secret ever reaching the
// browser. Files go straight from the browser to Cloudinary; this function only
// signs the request, deletes files, and signs links to private ID card photos.
//
// Secret (Dashboard -> Edge Functions -> Secrets):
//   CLOUDINARY_URL   cloudinary://<api key>:<api secret>@<cloud name>
import { deliverySignature, parseCloudinaryUrl, requestSignature } from "./cloudinary.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const ROOT = "tafheemul-islam";
const KINDS: Record<string, { resource: "image" | "video"; folder: string; type: "upload" | "authenticated" }> = {
  // Cloudinary treats PDFs as images.
  image: { resource: "image", folder: `${ROOT}/gallery`, type: "upload" },
  pdf: { resource: "image", folder: `${ROOT}/gallery`, type: "upload" },
  video: { resource: "video", folder: `${ROOT}/gallery`, type: "upload" },
  partner: { resource: "image", folder: `${ROOT}/partners`, type: "upload" },
  // Faces of card holders: "authenticated" files open only through a signed link.
  "id-card": { resource: "image", folder: `${ROOT}/id-cards`, type: "authenticated" },
};

const UUID = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
const PUBLIC_FILE = new RegExp(
  `^https://res\\.cloudinary\\.com/([\\w-]+)/(image|video)/upload/(?:v\\d+/)?(${ROOT}/(?:gallery|partners)/${UUID})\\.\\w+$`,
);
const ID_PHOTO = new RegExp(`^${ROOT}/id-cards/${UUID}$`);

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

// The database decides: a signed-in user can read a row of public.admins only if it is their own.
async function isAdmin(req: Request): Promise<boolean> {
  const authorization = req.headers.get("authorization");
  const apikey = req.headers.get("apikey");
  if (!authorization || !apikey) return false;
  const res = await fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/admins?select=user_id&limit=1`, {
    headers: { authorization, apikey },
  });
  if (!res.ok) {
    await res.body?.cancel();
    return false;
  }
  const rows = await res.json();
  return Array.isArray(rows) && rows.length === 1;
}

const now = () => String(Math.floor(Date.now() / 1000));

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });
  if (!(await isAdmin(req))) return json(403, { error: "Please sign in as an admin." });

  const account = parseCloudinaryUrl(Deno.env.get("CLOUDINARY_URL"));
  if (!account) {
    return json(503, { error: "Cloudinary is not connected yet. Add CLOUDINARY_URL in Supabase, Edge Functions, Secrets." });
  }
  const { cloud, key, secret } = account;

  let body: { action?: unknown; kind?: unknown; ref?: unknown; refs?: unknown };
  try {
    body = (await req.json()) ?? {};
  } catch {
    return json(400, { error: "Invalid request" });
  }

  if (body.action === "upload") {
    const kind = typeof body.kind === "string" && Object.hasOwn(KINDS, body.kind) ? KINDS[body.kind] : null;
    if (!kind) return json(400, { error: "Invalid request" });
    const params = {
      asset_folder: kind.folder,
      overwrite: "false",
      public_id: `${kind.folder}/${crypto.randomUUID()}`,
      timestamp: now(),
      type: kind.type,
    };
    return json(200, {
      url: `https://api.cloudinary.com/v1_1/${cloud}/${kind.resource}/upload`,
      fields: { ...params, api_key: key, signature: await requestSignature(params, secret) },
    });
  }

  if (body.action === "delete") {
    const ref = typeof body.ref === "string" ? body.ref : "";
    const file = ref.match(PUBLIC_FILE);
    let target: { resource: string; type: string; publicId: string };
    if (file && file[1] === cloud) target = { resource: file[2], type: "upload", publicId: file[3] };
    else if (ID_PHOTO.test(ref)) target = { resource: "image", type: "authenticated", publicId: ref };
    else return json(400, { error: "Invalid request" });

    const params = { invalidate: "true", public_id: target.publicId, timestamp: now(), type: target.type };
    const res = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/${target.resource}/destroy`, {
      method: "POST",
      body: new URLSearchParams({ ...params, api_key: key, signature: await requestSignature(params, secret) }),
    });
    const reply = await res.json().catch(() => null);
    // "not found" means it is already gone, which is what was asked for.
    if (reply?.result === "ok" || reply?.result === "not found") return json(200, { success: true });
    console.error("Cloudinary delete failed", res.status, reply?.error?.message ?? reply?.result);
    return json(502, { error: "Cloudinary could not delete the file." });
  }

  if (body.action === "view") {
    const refs = Array.isArray(body.refs) ? body.refs.slice(0, 1000) : [];
    const links: Record<string, string> = {};
    for (const ref of refs) {
      if (typeof ref !== "string" || !ID_PHOTO.test(ref)) continue;
      const source = `${ref}.jpg`;
      links[ref] = `https://res.cloudinary.com/${cloud}/image/authenticated/${await deliverySignature(source, secret)}/v1/${source}`;
    }
    return json(200, { links });
  }

  return json(400, { error: "Invalid request" });
});
