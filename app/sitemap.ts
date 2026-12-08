import type { MetadataRoute } from "next";
import { countries } from "@/lib/catalog";
import { prisma } from "@/lib/db";
import { citySlug, publicJobWhere } from "@/lib/jobs";
import { siteUrl } from "@/lib/site";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [jobs, employers] = await Promise.all([
    prisma.job.findMany({ where: publicJobWhere(), select: { slug: true, updatedAt: true } }),
    prisma.employerProfile.findMany({ select: { slug: true, updatedAt: true } }),
  ]);
  const base = siteUrl();
  const staticPages = ["", "/offres", "/mentions-legales", "/conditions", "/confidentialite"].map((path) => ({
    url: `${base}${path || "/"}`,
  }));
  const places = countries.flatMap((country) => [
    { url: `${base}/pays/${country.code}` },
    ...country.cities.map((city) => ({ url: `${base}/pays/${country.code}/${citySlug(city)}` })),
  ]);
  return [
    ...staticPages,
    ...places,
    ...employers.map((employer) => ({ url: `${base}/entreprises/${employer.slug}`, lastModified: employer.updatedAt })),
    ...jobs.map((job) => ({ url: `${base}/offres/${job.slug}`, lastModified: job.updatedAt })),
  ];
}
