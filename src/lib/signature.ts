import { supabase } from "./supabase";

let signature: Promise<string> | null = null;

/**
 * The trust's signature as a data URL, for ID cards and receipts. It is kept in the database,
 * where only signed-in admins can read it, because this repository and the site's files are public.
 */
export function loadSignature(): Promise<string> {
  signature ??= (async () => {
    const { data, error } = await supabase.from("admin_files").select("data_url").eq("name", "signature").single();
    if (error) throw new Error("Could not load the signature. Please check your connection and sign in again.");
    return data.data_url as string;
  })().catch((e) => {
    signature = null;
    throw e;
  });
  return signature;
}
