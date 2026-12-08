"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  createStaffAccount,
  loginAccount,
  registerCandidate,
  registerEmployer,
  requestPasswordReset,
  resendVerification,
  resetPassword,
  updateCandidate,
  updateEmployer,
  verifyEmail,
} from "@/lib/accounts";
import { saveAlert } from "@/lib/alerts";
import { applyToJob, setApplicationStatus } from "@/lib/applications";
import { assertCsrf } from "@/lib/csrf";
import { prisma } from "@/lib/db";
import { InputError } from "@/lib/errors";
import { textField } from "@/lib/form";
import { closeJob, createJobForEmployer, emptyListing, getJobByRef, renewJob, updateOwnedJob } from "@/lib/jobs";
import { moderateJob, reportJob, reviewReport } from "@/lib/moderation";
import { clearSession, getAccount, setSession } from "@/lib/session";
import { isLocale } from "@/lib/i18n";
import { cookies } from "next/headers";

function fail(path: string, error: unknown): never {
  const code = error instanceof InputError ? error.code : "serveur";
  const glue = path.includes("?") ? "&" : "?";
  redirect(`${path}${glue}erreur=${encodeURIComponent(code)}`);
}

async function ip() {
  const h = await headers();
  return (h.get("x-forwarded-for") || h.get("x-real-ip") || "local").split(",")[0].trim();
}

async function guard(formData: FormData) {
  await assertCsrf(formData);
  return ip();
}

export async function signupCandidate(formData: FormData) {
  const addr = await guard(formData);
  try {
    const account = await registerCandidate(formData, addr);
    await setSession(account.id);
  } catch (error) {
    fail("/candidat", error);
  }
  redirect("/candidat?ok=inscrit");
}

export async function loginCandidate(formData: FormData) {
  const addr = await guard(formData);
  try {
    const account = await loginAccount(textField(formData, "email"), textField(formData, "motdepasse"), addr);
    if (account.role !== "candidate") throw new InputError("role");
    await setSession(account.id);
  } catch (error) {
    fail("/candidat", error);
  }
  redirect("/candidat?ok=connecte");
}

export async function signupEmployer(formData: FormData) {
  const addr = await guard(formData);
  try {
    const account = await registerEmployer(formData, addr);
    await setSession(account.id);
  } catch (error) {
    fail("/recruteur", error);
  }
  redirect("/recruteur/tableau?ok=inscrit");
}

export async function loginEmployer(formData: FormData) {
  const addr = await guard(formData);
  try {
    const account = await loginAccount(textField(formData, "email"), textField(formData, "motdepasse"), addr);
    if (account.role !== "employer") throw new InputError("role");
    await setSession(account.id);
  } catch (error) {
    fail("/recruteur", error);
  }
  redirect("/recruteur/tableau?ok=tableau");
}

export async function loginStaff(formData: FormData) {
  const addr = await guard(formData);
  try {
    const account = await loginAccount(textField(formData, "email"), textField(formData, "motdepasse"), addr);
    if (account.role !== "moderator" && account.role !== "admin") throw new InputError("role");
    await setSession(account.id);
  } catch (error) {
    fail("/admin", error);
  }
  redirect("/admin?ok=adminok");
}

export async function logoutTo(formData: FormData) {
  await assertCsrf(formData);
  const next = textField(formData, "next") || "/";
  await clearSession();
  redirect(next.startsWith("/") ? `${next}${next.includes("?") ? "&" : "?"}ok=deconnecte` : "/?ok=deconnecte");
}

export async function saveCandidateProfile(formData: FormData) {
  await guard(formData);
  const account = await getAccount();
  if (!account?.candidate) redirect("/candidat?erreur=session");
  try {
    await updateCandidate(account.id, formData);
    if (textField(formData, "email").toLowerCase() !== account.email) await resendVerification(account.id);
  } catch (error) {
    fail("/candidat", error);
  }
  redirect("/candidat?ok=profil");
}

export async function saveEmployerProfile(formData: FormData) {
  await guard(formData);
  const account = await getAccount();
  if (!account?.employer) redirect("/recruteur?erreur=session");
  try {
    await updateEmployer(account.id, formData);
  } catch (error) {
    fail("/recruteur/profil", error);
  }
  redirect("/recruteur/profil?ok=profil");
}

export async function resendVerify(formData: FormData) {
  await guard(formData);
  const account = await getAccount();
  if (!account) redirect("/candidat?erreur=session");
  try {
    await resendVerification(account.id);
  } catch (error) {
    fail("/verifier", error);
  }
  redirect("/verifier?ok=inscrit");
}

export async function confirmEmail(formData: FormData) {
  await guard(formData);
  try {
    await verifyEmail(textField(formData, "token"));
  } catch (error) {
    fail("/verifier", error);
  }
  redirect("/verifier?ok=verifie");
}

export async function askPasswordReset(formData: FormData) {
  const addr = await guard(formData);
  try {
    await requestPasswordReset(textField(formData, "email"), addr);
  } catch (error) {
    fail("/mot-de-passe", error);
  }
  redirect("/mot-de-passe?ok=reset");
}

export async function choosePassword(formData: FormData) {
  await guard(formData);
  try {
    await resetPassword(textField(formData, "token"), textField(formData, "motdepasse"));
  } catch (error) {
    fail(`/mot-de-passe?token=${encodeURIComponent(textField(formData, "token"))}`, error);
  }
  redirect("/mot-de-passe?ok=pass");
}

export async function publishJob(formData: FormData) {
  await guard(formData);
  const account = await getAccount();
  if (!account?.employer) redirect("/recruteur?erreur=session");
  if (!account.emailVerifiedAt) redirect("/publier?erreur=verifie");
  try {
    await createJobForEmployer(account.employer, formData);
  } catch (error) {
    fail("/publier", error);
  }
  redirect("/recruteur/tableau?ok=envoye");
}

export async function editJob(formData: FormData) {
  await guard(formData);
  const account = await getAccount();
  if (!account?.employer) redirect("/recruteur?erreur=session");
  const job = await getJobByRef(textField(formData, "id"));
  if (!job || job.employerId !== account.employer.id) redirect("/recruteur/tableau?erreur=introuvable");
  try {
    await updateOwnedJob(job, account.employer.name, formData);
  } catch (error) {
    fail(`/recruteur/offres/${job.id}`, error);
  }
  redirect("/recruteur/tableau?ok=modifiee");
}

export async function closeOffer(formData: FormData) {
  await guard(formData);
  const account = await getAccount();
  if (!account?.employer) redirect("/recruteur?erreur=session");
  const job = await getJobByRef(textField(formData, "id"));
  if (!job || job.employerId !== account.employer.id) redirect("/recruteur/tableau?erreur=introuvable");
  try {
    await closeJob(job);
  } catch (error) {
    fail("/recruteur/tableau", error);
  }
  redirect("/recruteur/tableau?ok=fermee");
}

export async function renewOffer(formData: FormData) {
  await guard(formData);
  const account = await getAccount();
  if (!account?.employer) redirect("/recruteur?erreur=session");
  if (!account.emailVerifiedAt) redirect("/recruteur/tableau?erreur=verifie");
  const job = await getJobByRef(textField(formData, "id"));
  if (!job || job.employerId !== account.employer.id) redirect("/recruteur/tableau?erreur=introuvable");
  try {
    await renewJob(job);
  } catch (error) {
    fail("/recruteur/tableau", error);
  }
  redirect("/recruteur/tableau?ok=renouvelee");
}

export async function sendApplication(formData: FormData) {
  const addr = await guard(formData);
  const account = await getAccount();
  if (!account?.candidate) redirect("/candidat?erreur=session");
  const job = await getJobByRef(textField(formData, "id"));
  if (!job) redirect("/offres?erreur=introuvable");
  try {
    await applyToJob({ ...account.candidate, account }, job, formData, addr);
  } catch (error) {
    fail(`/offres/${job.slug}`, error);
  }
  redirect("/candidat/candidatures?ok=candidature");
}

export async function reviewApplication(formData: FormData) {
  await guard(formData);
  const account = await getAccount();
  if (!account?.employer) redirect("/recruteur?erreur=session");
  const jobId = textField(formData, "offre");
  try {
    await setApplicationStatus(textField(formData, "id"), account.employer.id, textField(formData, "statut"));
  } catch (error) {
    fail(`/recruteur/offres/${jobId}`, error);
  }
  redirect(`/recruteur/offres/${jobId}?ok=statut`);
}

export async function flagOffer(formData: FormData) {
  const addr = await guard(formData);
  const account = await getAccount();
  const job = await getJobByRef(textField(formData, "id"));
  if (!job) redirect("/offres?erreur=introuvable");
  try {
    await reportJob(account?.id ?? null, job.id, textField(formData, "raison"), textField(formData, "details"), addr);
  } catch (error) {
    fail(`/offres/${job.slug}`, error);
  }
  redirect(`/offres/${job.slug}?ok=signale`);
}

export async function saveSearchAlert(formData: FormData) {
  await guard(formData);
  const account = await getAccount();
  if (!account?.candidate) redirect("/candidat?erreur=session");
  if (!account.emailVerifiedAt) redirect("/offres?erreur=verifie");
  const query = emptyListing({
    q: textField(formData, "q"),
    pays: textField(formData, "pays"),
    ville: textField(formData, "ville"),
    secteur: textField(formData, "secteur"),
    contrat: textField(formData, "contrat"),
  });
  try {
    await saveAlert(account.candidate.id, query);
  } catch (error) {
    fail("/candidat/alertes", error);
  }
  redirect("/candidat/alertes?ok=alerte");
}

export async function deleteAlert(formData: FormData) {
  await guard(formData);
  const account = await getAccount();
  if (!account?.candidate) redirect("/candidat?erreur=session");
  await prisma.jobAlert.deleteMany({ where: { id: textField(formData, "id"), candidateId: account.candidate.id } });
  redirect("/candidat/alertes?ok=alerteoff");
}

export async function decideOffer(formData: FormData) {
  await guard(formData);
  const account = await getAccount();
  if (!account || (account.role !== "moderator" && account.role !== "admin")) redirect("/admin?erreur=session");
  if (!account.emailVerifiedAt) redirect("/admin?erreur=verifie");
  try {
    await moderateJob(account.id, textField(formData, "id"), textField(formData, "decision"), textField(formData, "motif"));
  } catch (error) {
    fail("/admin", error);
  }
  const decision = textField(formData, "decision");
  redirect(`/admin?ok=${decision === "approved" ? "approuvee" : "refusee"}`);
}

export async function markReport(formData: FormData) {
  await guard(formData);
  const account = await getAccount();
  if (!account || (account.role !== "moderator" && account.role !== "admin")) redirect("/admin?erreur=session");
  try {
    await reviewReport(textField(formData, "id"));
  } catch (error) {
    fail("/admin/signalements", error);
  }
  redirect("/admin/signalements?ok=reporte");
}

export async function addModerator(formData: FormData) {
  await guard(formData);
  const account = await getAccount();
  if (account?.role !== "admin") redirect("/admin?erreur=role");
  try {
    await createStaffAccount(textField(formData, "email"), textField(formData, "motdepasse"), "moderator");
  } catch (error) {
    fail("/admin", error);
  }
  redirect("/admin?ok=staff");
}

export async function setLocale(formData: FormData) {
  await assertCsrf(formData);
  const locale = textField(formData, "langue");
  if (!isLocale(locale)) redirect("/");
  const jar = await cookies();
  jar.set("es_langue", locale, { httpOnly: false, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365 });
  redirect("/");
}
