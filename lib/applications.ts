import { Prisma } from "@prisma/client";
import path from "path";
import { prisma } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { InputError } from "@/lib/errors";
import { fileField, textField } from "@/lib/form";
import { isPublicJob } from "@/lib/jobs";
import { rateLimit } from "@/lib/rate-limit";
import { siteUrl } from "@/lib/site";
import { readStored, storeBuffer, storeCv } from "@/lib/storage";
import { cleanText } from "@/lib/text";

const statuses = new Set(["received", "shortlisted", "rejected", "hired"]);

export async function applyToJob(
  candidate: { id: string; fullName: string; cvKey: string | null; cvFileName: string | null; account: { email: string; emailVerifiedAt: Date | null } },
  job: { id: string; title: string; applyMode: string; status: string; expiresAt: Date; closedAt: Date | null; employer: { name: string; account: { email: string } } | null },
  formData: FormData,
  ip = "local",
) {
  rateLimit(`apply:${candidate.id}`, 20, 60 * 60_000);
  rateLimit(`apply-ip:${ip}`, 30, 60 * 60_000);
  if (!candidate.account.emailVerifiedAt) throw new InputError("verifie");
  if (job.applyMode !== "internal" || !isPublicJob(job)) throw new InputError("introuvable");
  const message = cleanText(textField(formData, "message"), 2000);
  const upload = fileField(formData, "cv");
  let cvKey = "";
  let cvFileName = "";
  if (upload) {
    const stored = await storeCv(upload);
    cvKey = stored.key;
    cvFileName = stored.filename;
  } else if (candidate.cvKey && candidate.cvFileName) {
    const bytes = await readStored(candidate.cvKey);
    cvKey = await storeBuffer("cv", bytes, path.extname(candidate.cvKey).toLowerCase());
    cvFileName = candidate.cvFileName;
  } else {
    throw new InputError("cv");
  }
  try {
    const application = await prisma.application.create({
      data: { jobId: job.id, candidateId: candidate.id, message, cvKey, cvFileName },
    });
    if (job.employer) {
      await sendEmail({
        to: job.employer.account.email,
        subject: `Nouvelle candidature — ${job.title}`,
        text: `${candidate.fullName} a postulé à « ${job.title} ».\n\nConsultez les candidatures : ${siteUrl()}/recruteur/offres/${job.id}\n`,
      });
    }
    return application;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new InputError("deja");
    throw error;
  }
}

export async function setApplicationStatus(
  applicationId: string,
  employerId: string,
  status: string,
) {
  if (!statuses.has(status)) throw new InputError("decision");
  const application = await prisma.application.findUnique({
    where: { id: applicationId },
    include: { job: true, candidate: { include: { account: true } } },
  });
  if (!application || application.job.employerId !== employerId) throw new InputError("introuvable");
  const updated = await prisma.application.update({ where: { id: applicationId }, data: { status } });
  const labels: Record<string, string> = {
    received: "reçue",
    shortlisted: "présélectionnée",
    rejected: "non retenue",
    hired: "retenue",
  };
  await sendEmail({
    to: application.candidate.account.email,
    subject: `Candidature ${labels[status]} — ${application.job.title}`,
    text: `Bonjour ${application.candidate.fullName},\n\nVotre candidature pour « ${application.job.title} » est maintenant : ${labels[status]}.\n\n${siteUrl()}/candidat/candidatures\n`,
  });
  return updated;
}
