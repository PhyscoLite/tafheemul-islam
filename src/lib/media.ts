import { FunctionsHttpError } from "@supabase/supabase-js";
import { supabase } from "./supabase";

export type MediaKind = "image" | "video" | "pdf" | "partner" | "id-card";

// Per-file maximums on Cloudinary's free plan.
const MB = 1024 * 1024;
const MAX_MB: Record<MediaKind, number> = { image: 10, pdf: 10, partner: 10, "id-card": 10, video: 100 };

export function sizeProblem(file: Blob, kind: MediaKind) {
  return file.size > MAX_MB[kind] * MB ? `This file is larger than ${MAX_MB[kind]} MB. Please choose a smaller one.` : null;
}

async function callMedia<T>(body: object): Promise<T> {
  const { data, error } = await supabase.functions.invoke("media", { body });
  if (!error) return data as T;
  const reply = error instanceof FunctionsHttpError ? await error.context.json().catch(() => null) : null;
  throw new Error(reply?.error || "Could not reach the media service. Please check your connection and try again.");
}

/**
 * Sends a file from the browser straight to Cloudinary and returns what to store in the
 * database: the file's URL, or for ID card photos a private id (see `privatePhotoLinks`).
 */
export async function uploadMedia(file: Blob, kind: MediaKind): Promise<string> {
  const problem = sizeProblem(file, kind);
  if (problem) throw new Error(problem);

  const { url, fields } = await callMedia<{ url: string; fields: Record<string, string> }>({ action: "upload", kind });
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  form.append("file", file);

  const res = await fetch(url, { method: "POST", body: form }).catch(() => null);
  const reply = await res?.json().catch(() => null);
  if (!res?.ok || !reply?.secure_url) {
    throw new Error(reply?.error?.message ? `Cloudinary: ${reply.error.message}` : "The upload did not finish. Please try again.");
  }
  return kind === "id-card" ? reply.public_id : reply.secure_url;
}

/** Deletes an uploaded file. `oldBucket` is for files from before Cloudinary, stored in Supabase by bare file name. */
export async function deleteMedia(ref: string, oldBucket?: string) {
  if (oldBucket && !ref.startsWith("https://")) {
    const { error } = await supabase.storage.from(oldBucket).remove([ref]);
    if (error) throw error;
    return;
  }
  await callMedia({ action: "delete", ref });
}

// Private Supabase bucket that holds ID card photos from before Cloudinary, by bare file name.
const OLD_ID_PHOTOS = "id-card-photos";

/** Signed links to private ID card photos, keyed by what is stored in `photo_path`. */
export async function privatePhotoLinks(refs: string[]): Promise<Record<string, string>> {
  const old = refs.filter((r) => !r.includes("/"));
  const current = refs.filter((r) => r.includes("/"));
  const [fromSupabase, fromCloudinary] = await Promise.all([
    old.length ? supabase.storage.from(OLD_ID_PHOTOS).createSignedUrls(old, 3600) : null,
    current.length ? callMedia<{ links: Record<string, string> }>({ action: "view", refs: current }) : null,
  ]);
  const links = { ...fromCloudinary?.links };
  for (const l of fromSupabase?.data ?? []) if (l.path && l.signedUrl) links[l.path] = l.signedUrl;
  return links;
}
