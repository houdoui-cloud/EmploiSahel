"use server";

import { assertCsrf } from "@/lib/csrf";
import { InputError } from "@/lib/errors";
import { textField } from "@/lib/form";
import { getAccount } from "@/lib/session";
import { analyzeUnjobsPaste, saveManualUnjobsOffer, type UnjobsDraft, type UnjobsSaveResult } from "@/lib/unjobs";

async function adminGuard(formData: FormData) {
  await assertCsrf(formData);
  const account = await getAccount();
  if (!account) throw new InputError("session");
  if (account.role !== "admin") throw new InputError("role");
}

function failed(error: unknown) {
  return { ok: false as const, error: error instanceof InputError ? error.code : "serveur" };
}

export async function analyzeUnjobsPasteAction(
  formData: FormData,
): Promise<{ ok: true; draft: UnjobsDraft } | { ok: false; error: string }> {
  try {
    await adminGuard(formData);
    return { ok: true, draft: analyzeUnjobsPaste(textField(formData, "lien"), textField(formData, "contenu")) };
  } catch (error) {
    return failed(error);
  }
}

export async function saveUnjobsOfferAction(
  formData: FormData,
): Promise<{ ok: true; result: UnjobsSaveResult } | { ok: false; error: string }> {
  try {
    await adminGuard(formData);
    const result = await saveManualUnjobsOffer({
      url: textField(formData, "lien"),
      title: textField(formData, "titre"),
      company: textField(formData, "organisation"),
      country: textField(formData, "pays"),
      city: textField(formData, "ville"),
      sector: textField(formData, "secteur"),
      contractType: textField(formData, "contrat"),
      closing: textField(formData, "cloture"),
      description: textField(formData, "description"),
      publish: textField(formData, "publication") === "publier",
    });
    return { ok: true, result };
  } catch (error) {
    return failed(error);
  }
}
