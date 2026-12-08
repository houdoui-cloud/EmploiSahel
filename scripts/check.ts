import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import { loginAccount, registerCandidate, registerEmployer, verifyEmail } from "../lib/accounts";
import { runAlerts, saveAlert } from "../lib/alerts";
import { applyToJob, setApplicationStatus } from "../lib/applications";
import { createJobForEmployer, emptyListing, getPublicJob, listJobs } from "../lib/jobs";
import { moderateJob } from "../lib/moderation";
import { tokensMatch } from "../lib/password";
import { rateLimit, resetRateLimits } from "../lib/rate-limit";
import { detectScam } from "../lib/scam";
import { readStored, storeBuffer } from "../lib/storage";

const prisma = new PrismaClient();
const stamp = Date.now();
const employerEmail = `check-employeur-${stamp}@exemple.example`;
const candidateEmail = `check-candidat-${stamp}@exemple.example`;

function listing(partial: Parameters<typeof emptyListing>[0] = {}) {
  return listJobs(emptyListing(partial));
}

function mails() {
  const raw = readFileSync("data/mail.log", "utf8").trim();
  if (!raw) return [] as { to: string; subject: string; text: string }[];
  return raw.split("\n").map((line) => JSON.parse(line) as { to: string; subject: string; text: string });
}

function tokenFrom(email: string, path: string) {
  const mail = [...mails()].reverse().find((item) => item.to === email && item.text.includes(path));
  assert.ok(mail, `courriel manquant pour ${email}`);
  const match = mail.text.match(new RegExp(`${path}\\?token=([A-Za-z0-9_-]+)`));
  assert.ok(match, mail.text);
  return match[1];
}

async function main() {
  resetRateLimits();
  writeFileSync("data/mail.log", "");

  assert.equal(await prisma.job.count({ where: { status: "approved" } }), 20);
  assert.equal(await prisma.job.count({ where: { status: "pending" } }), 3);
  assert.equal((await listing({ q: "solaire", pays: "burkina", ville: "Ouagadougou", secteur: "energie", contrat: "cdi" })).total, 1);
  assert.ok((await listing({ q: "sage femme" })).jobs.some((job) => job.id === "demo-sagefemme-sikasso"));
  const bamako = await listing({ pays: "mali", ville: "Bamako" });
  assert.equal(bamako.total, 3);
  assert.equal((await listing({ pays: "niger" })).total, 7);
  assert.equal((await listing({ pays: "niger", ville: "Bamako" })).mismatch, true);
  assert.equal((await listing({ q: "chauffeur de liaison" })).total, 0);
  assert.equal((await listing({ q: "revenu sans experience" })).total, 0);
  assert.equal((await listing({ contrat: "benevolat" })).total, 2);
  assert.equal((await listing({ depuis: "1" })).total, 2);
  assert.equal((await listing({ depuis: "7" })).total, 12);
  assert.equal(await getPublicJob("demo-caisse-ouaga"), null);
  assert.ok(detectScam("frais d'inscription avant entretien").length > 0);
  assert.equal(tokensMatch("abc", "abc"), true);
  assert.equal(tokensMatch("abc", "abd"), false);
  resetRateLimits();
  rateLimit("demo", 1, 10_000);
  assert.throws(() => rateLimit("demo", 1, 10_000), (error: unknown) => error instanceof Error && error.message === "limite");
  resetRateLimits();

  const stored = await storeBuffer("cv", Buffer.from("%PDF-1.4\n%%EOF\n"), ".pdf");
  assert.equal((await readStored(stored)).subarray(0, 4).toString(), "%PDF");

  const employerForm = new FormData();
  employerForm.set("nom", "Atelier Contrôle");
  employerForm.set("email", employerEmail);
  employerForm.set("motdepasse", "motdepasse-demo");
  employerForm.set("secteur", "numerique");
  employerForm.set("pays", "niger");
  employerForm.set("ville", "Niamey");
  employerForm.set("description", "Structure fictive créée par le contrôle automatique des parcours.");
  const employer = await registerEmployer(employerForm, `check-${stamp}`);
  assert.equal(employer.emailVerifiedAt, null);
  await verifyEmail(tokenFrom(employerEmail, "/verifier"));
  const verifiedEmployer = await prisma.account.findUnique({ where: { email: employerEmail }, include: { employer: true } });
  assert.ok(verifiedEmployer?.emailVerifiedAt && verifiedEmployer.employer);

  const offer = new FormData();
  offer.set("titre", "Testeur qualité logicielle");
  offer.set("pays", "niger");
  offer.set("ville", "Niamey");
  offer.set("secteur", "numerique");
  offer.set("contrat", "stage");
  offer.set("mode", "internal");
  offer.set("duree", "30");
  offer.set("description", "Stage fictif du contrôle. Des frais d'inscription sont demandés, ce qui doit être signalé.");
  offer.set("profil", "- Lecture attentive\n- Comptes rendus courts");
  offer.set("candidature", "Postulez avec votre profil EmploiSahel.");
  offer.set("email", employerEmail);
  const job = await createJobForEmployer(verifiedEmployer.employer, offer);
  assert.equal(job.status, "pending");
  assert.match(job.scamFlags, /frais/);
  assert.equal((await listing({ q: "testeur qualite logicielle" })).total, 0);

  const admin = await loginAccount("admin@emploisahel.example", "sahel-admin", `check-admin-${stamp}`);
  await moderateJob(admin.id, job.id, "approved", "Contrôle automatique : publication après relecture.");
  const decision = await prisma.moderationDecision.findFirst({ where: { jobId: job.id, moderatorId: admin.id } });
  assert.ok(decision);
  assert.equal((await listing({ q: "testeur qualite logicielle" })).total, 1);
  assert.ok(mails().some((mail) => mail.to === employerEmail && mail.subject.includes("Offre publiée")));

  const candidateForm = new FormData();
  candidateForm.set("nom", "Contrôle Candidat");
  candidateForm.set("email", candidateEmail);
  candidateForm.set("motdepasse", "motdepasse-demo");
  candidateForm.set("telephone", "+22700999001");
  candidateForm.set("pays", "niger");
  candidateForm.set("ville", "Niamey");
  candidateForm.set("metier", "Testeur");
  candidateForm.set("presentation", "Profil du contrôle.");
  candidateForm.set("cv", new File([Buffer.from("%PDF-1.4\n%%EOF\n")], "cv-check.pdf", { type: "application/pdf" }));
  await registerCandidate(candidateForm, `check-cand-${stamp}`);
  await verifyEmail(tokenFrom(candidateEmail, "/verifier"));
  const candidate = await prisma.account.findUnique({ where: { email: candidateEmail }, include: { candidate: true } });
  assert.ok(candidate?.candidate?.cvKey);
  const fullJob = await prisma.job.findUnique({
    where: { id: job.id },
    include: { employer: { include: { account: true } } },
  });
  assert.ok(fullJob?.employer);
  const applicationForm = new FormData();
  applicationForm.set("message", "Je souhaite ce stage de contrôle.");
  const application = await applyToJob({ ...candidate.candidate, account: candidate }, fullJob, applicationForm, `apply-${stamp}`);
  await setApplicationStatus(application.id, verifiedEmployer.employer.id, "shortlisted");
  const seen = await prisma.application.findUnique({ where: { id: application.id } });
  assert.equal(seen?.status, "shortlisted");
  assert.ok(mails().some((mail) => mail.to === candidateEmail && mail.subject.includes("présélectionnée")));

  const alert = await saveAlert(candidate.candidate.id, emptyListing({ q: "testeur qualite", pays: "niger", ville: "Niamey" }));
  await prisma.jobAlert.update({ where: { id: alert.id }, data: { lastNotifiedAt: new Date(Date.now() - 3_600_000) } });
  const alerts = await runAlerts();
  assert.ok(alerts.sent >= 1);
  assert.ok(mails().some((mail) => mail.to === candidateEmail && mail.subject.toLowerCase().includes("offre")));

  console.log("Contrôles v1 : recherche, vérification, modération, candidature, alerte : ok");
}

main()
  .finally(async () => {
    const accounts = await prisma.account.findMany({
      where: { email: { in: [employerEmail, candidateEmail] } },
      include: { employer: true, candidate: true },
    });
    for (const account of accounts) {
      if (account.employer) await prisma.job.deleteMany({ where: { employerId: account.employer.id } });
    }
    await prisma.account.deleteMany({ where: { email: { in: [employerEmail, candidateEmail] } } });
    await prisma.$disconnect();
  })
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
