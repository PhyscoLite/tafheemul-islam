export type Account = { key: string; secret: string; cloud: string };

/** Accepts the value as copied from Cloudinary, with or without the leading "CLOUDINARY_URL=". */
export function parseCloudinaryUrl(value: string | undefined): Account | null {
  const m = value?.trim().match(/^(?:CLOUDINARY_URL=)?["']?cloudinary:\/\/(\d+):([\w-]+)@([\w-]+)["']?$/);
  return m ? { key: m[1], secret: m[2], cloud: m[3] } : null;
}

const sha1 = async (text: string) => new Uint8Array(await crypto.subtle.digest("SHA-1", new TextEncoder().encode(text)));

/** https://cloudinary.com/documentation/authentication_signatures */
export async function requestSignature(params: Record<string, string>, secret: string): Promise<string> {
  const toSign = Object.keys(params).sort().map((k) => `${k}=${params[k]}`).join("&");
  return Array.from(await sha1(toSign + secret), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** https://cloudinary.com/documentation/delivery_url_signatures */
export async function deliverySignature(source: string, secret: string): Promise<string> {
  const hash = btoa(String.fromCharCode(...(await sha1(source + secret))));
  return `s--${hash.replace(/\+/g, "-").replace(/\//g, "_").slice(0, 8)}--`;
}
