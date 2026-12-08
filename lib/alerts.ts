import { prisma } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { countryName } from "@/lib/catalog";
import { filtersWhere, publicJobWhere, type ListingQuery } from "@/lib/jobs";
import { siteUrl } from "@/lib/site";
import { cleanLine } from "@/lib/text";

export async function saveAlert(candidateId: string, query: ListingQuery) {
  const label = cleanLine(
    [query.q, query.pays ? countryName(query.pays) : "", query.ville, query.secteur, query.contrat].filter(Boolean).join(" · ") ||
      "Toutes les offres",
    160,
  );
  const existing = await prisma.jobAlert.findFirst({
    where: { candidateId, q: query.q, pays: query.pays, ville: query.ville, secteur: query.secteur, contrat: query.contrat },
  });
  if (existing) return existing;
  return prisma.jobAlert.create({
    data: {
      candidateId,
      label,
      q: query.q,
      pays: query.pays,
      ville: query.ville,
      secteur: query.secteur,
      contrat: query.contrat,
    },
  });
}

export async function runAlerts() {
  const alerts = await prisma.jobAlert.findMany({ include: { candidate: { include: { account: true } } } });
  let sent = 0;
  for (const alert of alerts) {
    const query: ListingQuery = {
      q: alert.q,
      pays: alert.pays,
      ville: alert.ville,
      secteur: alert.secteur,
      contrat: alert.contrat,
      depuis: "",
      page: 1,
    };
    const jobs = await prisma.job.findMany({
      where: { AND: [publicJobWhere(), filtersWhere(query), { postedAt: { gt: alert.lastNotifiedAt } }] },
      orderBy: { postedAt: "desc" },
      take: 20,
    });
    if (jobs.length === 0) continue;
    const lines = jobs.map((job) => `- ${job.title} (${job.city}) ${siteUrl()}/offres/${job.slug}`).join("\n");
    await sendEmail({
      to: alert.candidate.account.email,
      subject: `${jobs.length} nouvelle${jobs.length > 1 ? "s" : ""} offre${jobs.length > 1 ? "s" : ""} — ${alert.label}`,
      text: `Bonjour ${alert.candidate.fullName},\n\nDes offres correspondent à votre alerte « ${alert.label} » :\n\n${lines}\n\nGérer vos alertes : ${siteUrl()}/candidat/alertes\n`,
    });
    await prisma.jobAlert.update({ where: { id: alert.id }, data: { lastNotifiedAt: new Date() } });
    sent += 1;
  }
  return { scanned: alerts.length, sent };
}
