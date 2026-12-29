import { FunctionsHttpError } from "@supabase/supabase-js";
import { supabase } from "./supabase";

type Submission =
  | { type: "donation"; name: string; phone: string; email: string }
  | { type: "contact"; name: string; email: string; subject: string; message: string };

/** Saves a public form through the `submit-form` Edge Function, which also sends the emails. */
export async function submitForm(submission: Submission & { website?: string }) {
  const { error } = await supabase.functions.invoke("submit-form", { body: submission });
  if (!error) return;

  if (error instanceof FunctionsHttpError) {
    const body = await error.context.json().catch(() => null);
    if (body?.error) throw new Error(body.error);
  }
  throw new Error("Could not send your details. Please check your connection and try again.");
}
