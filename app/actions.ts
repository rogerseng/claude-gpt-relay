"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { makeActor } from "@/lib/auth";
import { archiveEntry, completeHandoff, reopenHandoff, restoreEntry, saveEntry, saveInput } from "@/lib/entries";
import { RelayError } from "@/lib/errors";
import { requireSignedIn } from "@/lib/session";

const roger = makeActor("roger", "dashboard");

function str(f: FormData, k: string): string | undefined {
  const v = f.get(k);
  return typeof v === "string" && v.trim() ? v.trim() : undefined;
}

function back(f: FormData, extra: Record<string, string> = {}): never {
  const ret = str(f, "return") ?? "/";
  const url = new URL(ret.startsWith("/") && !ret.startsWith("//") ? ret : "/", "http://relay.local");
  for (const k of ["saved", "error"]) url.searchParams.delete(k);
  for (const [k, v] of Object.entries(extra)) url.searchParams.set(k, v);
  redirect(url.pathname + url.search);
}

export async function addEntryAction(form: FormData) {
  await requireSignedIn();
  let message: Record<string, string>;
  try {
    const kind = str(form, "kind") ?? "note";
    const input = saveInput.parse({
      kind,
      area: str(form, "area"),
      title: str(form, "title") ?? "",
      body: str(form, "body"),
      assignee: kind === "handoff" ? (str(form, "assignee") ?? "any") : undefined,
    });
    const r = await saveEntry(roger, input);
    message = { saved: r.duplicate ? "duplicate" : r.entry.id.slice(0, 8) };
  } catch (err) {
    message = { error: err instanceof RelayError ? err.message : "Add a title (and pick a kind) before saving." };
  }
  revalidatePath("/");
  back(form, message);
}

export async function completeAction(form: FormData) {
  await requireSignedIn();
  await completeHandoff(roger, str(form, "id") ?? "", str(form, "note"));
  revalidatePath("/");
  back(form);
}

export async function reopenAction(form: FormData) {
  await requireSignedIn();
  await reopenHandoff(roger, str(form, "id") ?? "");
  revalidatePath("/");
  back(form);
}

export async function archiveAction(form: FormData) {
  await requireSignedIn();
  await archiveEntry(roger, str(form, "id") ?? "", str(form, "reason") ?? "Archived from the dashboard");
  revalidatePath("/");
  back(form);
}

export async function restoreAction(form: FormData) {
  await requireSignedIn();
  await restoreEntry(roger, str(form, "id") ?? "");
  revalidatePath("/");
  back(form);
}
