import { supabase } from "./supabase";

export type SignatureImages = { signature: string; stamp: string };

let images: Promise<SignatureImages> | null = null;

/**
 * The trust's signature and rubber stamp as data URLs, for ID cards and receipts. They are kept in the
 * database, where only signed-in admins can read them, because this repository and the site's files are public.
 */
export function loadSignature(): Promise<SignatureImages> {
  images ??= (async () => {
    const { data } = await supabase.from("admin_files").select("name, data_url").in("name", ["signature", "stamp"]);
    const find = (name: string) => data?.find((f) => f.name === name)?.data_url as string | undefined;
    const signature = find("signature");
    const stamp = find("stamp");
    if (!signature || !stamp) {
      throw new Error("Could not load the signature. Please check your connection and sign in again.");
    }
    return { signature, stamp };
  })().catch((e) => {
    images = null;
    throw e;
  });
  return images;
}
