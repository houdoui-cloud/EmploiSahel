import { randomUUID } from "crypto";
import type { Job, Prisma } from "@prisma/client";
import {
  cityInCountry,
  contractByCode,
  contractLabel,
  countryByCode,
  countryName,
  sectorByCode,
  sectorLabel,
} from "@/lib/catalog";
import { prisma } from "@/lib/db";
import { InputError } from "@/lib/errors";
import { isEmail, textField } from "@/lib/form";
import { detectScam } from "@/lib/scam";
import { addDays } from "@/lib/site";
import { cleanLine, cleanText, fold } from "@/lib/text";

export const pageSize = 10;

export type ListingQuery = {
  q: string;
  pays: string;
  ville: string;
  secteur: string;
  contrat: string;
  depuis: string;
  page: number;
};

export type JobState = "pending" | "approved" | "rejected" | "expired" | "closed";

export function emptyListing(partial: Partial<ListingQuery> = {}): ListingQuery {
  return { q: "", pays: "", ville: "", secteur: "", contrat: "", depuis: "", page: 1, ...partial };
}

type BlobInput = {
  title: string;
  company: string;
  city: string;
  country: string;
  sector: string;
  contractType: string;
  description: string;
  requirements: string;
  salary?: string | null;
};

export function buildSearchBlob(job: BlobInput) {
  return fold(
    [
      job.title,
      job.company,
      job.city,
      countryName(job.country),
      sectorLabel(job.sector),
      contractLabel(job.contractType),
      job.description,
      job.requirements,
      job.salary ?? "",
    ].join(" "),
  );
}

export function publicJobWhere(now = new Date()): Prisma.JobWhereInput {
  return { status: "approved", closedAt: null, expiresAt: { gt: now } };
}

export function jobState(job: { status: string; expiresAt: Date; closedAt: Date | null }): JobState {
  if (job.status === "approved" && job.closedAt) return "closed";
  if (job.status === "approved" && job.expiresAt.getTime() <= Date.now()) return "expired";
  if (job.status === "pending" || job.status === "approved" || job.status === "rejected") return job.status;
  return "pending";
}

export function isPublicJob(job: { status: string; expiresAt: Date; closedAt: Date | null }) {
  return jobState(job) === "approved";
}

export function citySlug(city: string) {
  return fold(city).replace(/ /g, "-");
}

export function filtersWhere(query: ListingQuery): Prisma.JobWhereInput {
  const where: Prisma.JobWhereInput = {};
  if (query.pays && countryByCode(query.pays)) where.country = query.pays;
  if (query.ville) where.city = query.ville;
  if (query.secteur && sectorByCode(query.secteur)) where.sector = query.secteur;
  if (query.contrat && contractByCode(query.contrat)) where.contractType = query.contrat;
  if (query.depuis === "1" || query.depuis === "7" || query.depuis === "30") {
    where.postedAt = { gte: new Date(Date.now() - Number(query.depuis) * 86_400_000) };
  }
  const q = fold(query.q).slice(0, 80);
  if (q) where.searchBlob = { contains: q };
  return where;
}

export function jobInputFromForm(formData: FormData) {
  const title = cleanLine(textField(formData, "titre"), 120);
  const country = textField(formData, "pays");
  const city = textField(formData, "ville");
  const sector = textField(formData, "secteur");
  const contractType = textField(formData, "contrat");
  const salary = cleanLine(textField(formData, "remuneration"), 120);
  const description = cleanText(textField(formData, "description"), 5000);
  const requirements = cleanText(textField(formData, "profil"), 3000);
  const applyInstructions = cleanText(textField(formData, "candidature"), 2000);
  const contactEmail = cleanLine(textField(formData, "email"), 160).toLowerCase();
  const contactPhone = cleanLine(textField(formData, "telephone"), 40);
  const applyMode = textField(formData, "mode") === "internal" ? "internal" : "external";
  const days = Math.min(90, Math.max(7, Number(textField(formData, "duree")) || 30));

  if (title.length < 8 || description.length < 40 || requirements.length < 20 || applyInstructions.length < 10) {
    throw new InputError("champs");
  }
  if (!countryByCode(country) || !sectorByCode(sector) || !contractByCode(contractType)) throw new InputError("catalogue");
  if (!cityInCountry(city, country)) throw new InputError("ville");
  if (contactEmail && !isEmail(contactEmail)) throw new InputError("champs");
  if (applyMode === "external" && !contactEmail && contactPhone.length < 6) throw new InputError("contact");
  if (contactPhone && contactPhone.length < 6) throw new InputError("champs");

  return {
    title,
    country,
    city,
    sector,
    contractType,
    description,
    requirements,
    salary: salary || null,
    applyInstructions,
    contactEmail: contactEmail || null,
    contactPhone: contactPhone || null,
    applyMode,
    days,
    scamFlags: detectScam(title, description, requirements, applyInstructions, salary).join(", "),
  };
}

async function uniqueSlug(title: string, city: string) {
  const base = fold(`${title} ${city}`).replace(/ /g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 72) || "offre";
  let slug = base;
  let n = 2;
  while (await prisma.job.findUnique({ where: { slug } })) slug = `${base}-${n++}`;
  return slug;
}

export async function createJobForEmployer(
  employer: { id: string; name: string },
  formData: FormData,
) {
  const input = jobInputFromForm(formData);
  const now = new Date();
  const { days, ...rest } = input;
  return prisma.job.create({
    data: {
      id: randomUUID(),
      slug: await uniqueSlug(input.title, input.city),
      employerId: employer.id,
      company: employer.name,
      ...rest,
      status: "pending",
      searchBlob: buildSearchBlob({ ...rest, company: employer.name }),
      postedAt: now,
      expiresAt: addDays(now, days),
    },
  });
}

export async function updateOwnedJob(
  job: Job,
  employerName: string,
  formData: FormData,
) {
  const input = jobInputFromForm(formData);
  const { days, ...rest } = input;
  return prisma.job.update({
    where: { id: job.id },
    data: {
      ...rest,
      company: employerName,
      scamFlags: input.scamFlags,
      searchBlob: buildSearchBlob({ ...rest, company: employerName }),
      status: "pending",
      closedAt: null,
      expiresAt: addDays(new Date(), days),
    },
  });
}

export async function closeJob(job: Job) {
  if (job.status !== "approved") throw new InputError("ferme");
  return prisma.job.update({ where: { id: job.id }, data: { closedAt: new Date() } });
}

export async function renewJob(job: Job) {
  if (job.status === "rejected" || job.status === "pending") throw new InputError("ferme");
  return prisma.job.update({
    where: { id: job.id },
    data: { closedAt: null, status: "approved", expiresAt: addDays(new Date(), 30), postedAt: new Date() },
  });
}

export async function listJobs(query: ListingQuery) {
  const requested = Number.isFinite(query.page) && query.page > 0 ? Math.floor(query.page) : 1;
  const mismatch = Boolean(query.pays && query.ville && !cityInCountry(query.ville, query.pays));
  if (mismatch) return { jobs: [] as Job[], total: 0, pages: 1, page: 1, mismatch: true };

  const where: Prisma.JobWhereInput = { AND: [publicJobWhere(), filtersWhere(query)] };
  const total = await prisma.job.count({ where });
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requested, pages);
  const jobs = await prisma.job.findMany({
    where,
    orderBy: { postedAt: "desc" },
    skip: (page - 1) * pageSize,
    take: pageSize,
  });
  return { jobs, total, pages, page, mismatch: false };
}

export async function getPublicJob(slugOrId: string) {
  return prisma.job.findFirst({
    where: { AND: [publicJobWhere(), { OR: [{ slug: slugOrId }, { id: slugOrId }] }] },
    include: { employer: true },
  });
}

export async function getJobByRef(slugOrId: string) {
  return prisma.job.findFirst({
    where: { OR: [{ slug: slugOrId }, { id: slugOrId }] },
    include: { employer: { include: { account: true } } },
  });
}

export function listingHref(query: ListingQuery, page = query.page) {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.pays) params.set("pays", query.pays);
  if (query.ville) params.set("ville", query.ville);
  if (query.secteur) params.set("secteur", query.secteur);
  if (query.contrat) params.set("contrat", query.contrat);
  if (query.depuis) params.set("depuis", query.depuis);
  if (page > 1) params.set("page", String(page));
  const value = params.toString();
  return value ? `/offres?${value}` : "/offres";
}

export function employmentType(contractType: string) {
  if (contractType === "cdi") return "FULL_TIME";
  if (contractType === "cdd") return "TEMPORARY";
  if (contractType === "stage") return "INTERN";
  if (contractType === "consultance") return "CONTRACTOR";
  if (contractType === "benevolat") return "VOLUNTEER";
  return "OTHER";
}
