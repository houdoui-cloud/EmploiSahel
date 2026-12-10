import { prisma } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { InputError } from "@/lib/errors";
import { addDays, siteUrl } from "@/lib/site";
import { cleanLine, cleanText } from "@/lib/text";
import { rateLimit } from "@/lib/rate-limit";

export async function moderateJob(moderatorId: string, jobId: string, action: string, reasonRaw: string) {
  if (action !== "approved" && action !== "rejected") throw new InputError("decision");
  const reason = cleanText(reasonRaw, 1000);
  if (reason.length < 8) throw new InputError("motif");
  const job = await prisma.job.findUnique({ where: { id: jobId }, include: { employer: { include: { account: true } } } });
  if (!job) throw new InputError("introuvable");
  const now = new Date();
  const imported = job.source === "reliefweb" || job.source === "unjobs";
  if (action === "approved" && imported && job.expiresAt.getTime() <= now.getTime()) throw new InputError("expiree");
  const days = Math.max(7, Math.round((job.expiresAt.getTime() - job.createdAt.getTime()) / 86_400_000) || 30);
  await prisma.$transaction([
    prisma.job.update({
      where: { id: job.id },
      data: {
        status: action,
        closedAt: null,
        ...(action === "approved" ? (imported ? { postedAt: now } : { postedAt: now, expiresAt: addDays(now, days) }) : {}),
      },
    }),
    prisma.moderationDecision.create({
      data: { jobId: job.id, moderatorId, action, reason },
    }),
  ]);
  const employerEmail = job.employer?.account.email ?? "";
  if (job.employer && !employerEmail.endsWith(".invalid")) {
    const approved = action === "approved";
    await sendEmail({
      to: employerEmail,
      subject: approved ? `Offre publiée — ${job.title}` : `Offre refusée — ${job.title}`,
      text: approved
        ? `Votre offre « ${job.title} » est en ligne.\n${siteUrl()}/offres/${job.slug}\n\nMotif : ${reason}\n`
        : `Votre offre « ${job.title} » n'a pas été publiée.\n\nMotif : ${reason}\n\nVous pouvez la modifier puis la renvoyer.\n${siteUrl()}/recruteur/tableau\n`,
    });
  }
}

export async function reportJob(accountId: string | null, jobId: string, reasonRaw: string, detailsRaw: string, ip = "local") {
  rateLimit(`report:${accountId || ip}`, 10, 60 * 60_000);
  const reason = cleanLine(reasonRaw, 80);
  const details = cleanText(detailsRaw, 1000);
  if (reason.length < 3) throw new InputError("champs");
  const job = await prisma.job.findUnique({ where: { id: jobId } });
  if (!job) throw new InputError("introuvable");
  return prisma.report.create({ data: { jobId, accountId, reason, details } });
}

export async function reviewReport(reportId: string) {
  return prisma.report.update({ where: { id: reportId }, data: { status: "reviewed" } });
}
