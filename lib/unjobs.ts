import { load, type CheerioAPI } from "cheerio";
import { Prisma } from "@prisma/client";
import { cityInCountry, contractByCode, countryByCode, sectorByCode } from "@/lib/catalog";
import { prisma } from "@/lib/db";
import { InputError } from "@/lib/errors";
import { buildSearchBlob } from "@/lib/jobs";
import { sectorFor } from "@/lib/reliefweb";
import { detectScam } from "@/lib/scam";
import { addDays } from "@/lib/site";
import { cleanLine, cleanText, fold, safeHttpUrl } from "@/lib/text";

export const UNJOBS_EMPLOYER_EMAIL = "offres-unjobs@emploisahel.invalid";
export const UNJOBS_EMPLOYER_NAME = "Offres UNjobs";
const UNJOBS_EMPLOYER_SLUG = "offres-unjobs";
const ORIGIN = "https://unjobs.org";
const EXCERPT = 480;

export const UNJOBS_COUNTRIES = [
  { code: "niger", slug: "niger", label: "Niger" },
  { code: "mali", slug: "mali", label: "Mali" },
  { code: "burkina", slug: "burkina-faso", label: "Burkina Faso" },
] as const;

export type UnjobsCountryCode = (typeof UNJOBS_COUNTRIES)[number]["code"];

const COUNTRY_BY_SLUG: Record<string, UnjobsCountryCode> = {
  niger: "niger",
  mali: "mali",
  "burkina-faso": "burkina",
  burkina_faso: "burkina",
  burkina: "burkina",
};

const COUNTRY_BY_NAME: Record<string, UnjobsCountryCode> = {
  niger: "niger",
  mali: "mali",
  "burkina faso": "burkina",
  burkina: "burkina",
};

const CITY_ALIASES: Record<string, string> = {
  timbuktu: "Tombouctou",
  "fada ngourma": "Fada N'Gourma",
  "fada n gourma": "Fada N'Gourma",
};

const MONTHS = [
  "janvier",
  "fevrier",
  "mars",
  "avril",
  "mai",
  "juin",
  "juillet",
  "aout",
  "septembre",
  "octobre",
  "novembre",
  "decembre",
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];

const BLOCKED_HOSTS = [
  "unjobs.org",
  "unjobs.media",
  "google.com",
  "gstatic.com",
  "doubleclick.net",
  "googleadservices.com",
  "googlesyndication.com",
  "googleapis.com",
  "facebook.com",
  "twitter.com",
  "x.com",
  "linkedin.com",
  "instagram.com",
  "youtube.com",
  "iubenda.com",
  "cloudflare.com",
  "bootstrapcdn.com",
];

export type UnjobsCard = {
  id: string;
  url: string;
  title: string;
  organization: string;
  updatedAt: Date | null;
};

export type UnjobsVacancy = {
  organization: string;
  countryCode: UnjobsCountryCode | null;
  countrySpecified: boolean;
  city: string;
  description: string;
  themes: string[];
  skills: string[];
  closingAt: Date | null;
  applyUrl: string | null;
};

type MappedJob = {
  id: string;
  sourceKey: string;
  sourceUrl: string;
  title: string;
  company: string;
  country: string;
  city: string;
  sector: string;
  contractType: string;
  description: string;
  requirements: string;
  applyInstructions: string;
  postedAt: Date;
  expiresAt: Date;
};

export function isUnjobsChallenge(html: string) {
  const title = html.slice(0, 5000).match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "";
  if (/just a moment|un instant/i.test(title)) return true;
  if (/class="jtitle"|id="cats"|class="fp-snippet"/.test(html.slice(0, 120_000))) return false;
  const head = html.slice(0, 8000).replace(/<!--[\s\S]*?-->/g, "");
  return /challenges\.cloudflare\.com|cf-browser-verification/i.test(head);
}

function contractForOffer(title: string, description: string) {
  const text = fold(`${title}\n${description.slice(0, 400)}`);
  if (/\binternship\b|\bintern\b|\bstagiaire\b|\bstage\b/.test(text)) return "stage";
  if (/\bvolunteer\b|\bbenevol/.test(text)) return "benevolat";
  if (/\bconsult/.test(text)) return "consultance";
  if (/\bcdi\b|\bpermanent\b|\bindefini\b/.test(text)) return "cdi";
  return "cdd";
}

function squish(value: string) {
  return value.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
}

function absoluteUrl(href: string | undefined) {
  if (!href) return null;
  try {
    const url = new URL(href, `${ORIGIN}/`);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    url.hash = "";
    return url.toString();
  } catch {
    return null;
  }
}

export function unjobsVacancyUrl(value: string) {
  const safe = safeHttpUrl(value);
  if (!safe) return null;
  try {
    const parsed = new URL(safe);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    if (parsed.protocol !== "https:" || host !== "unjobs.org") return null;
    const parts = parsed.pathname.split("/").filter(Boolean);
    if (parts[0] !== "vacancies" || parts.length !== 2) return null;
    const id = parts[1];
    if (!/^[a-z0-9-]{4,80}$/i.test(id)) return null;
    return { id, url: `${ORIGIN}/vacancies/${id}` };
  } catch {
    return null;
  }
}

function blockedHost(hostname: string) {
  const host = hostname.toLowerCase().replace(/^www\./, "");
  return BLOCKED_HOSTS.some((item) => host === item || host.endsWith(`.${item}`));
}

function monthIndex(name: string) {
  const key = fold(name);
  const index = MONTHS.indexOf(key);
  if (index < 0) return -1;
  return index % 12;
}

function endOfUtcDay(year: number, month: number, day: number) {
  if (year < 2000 || year > 2100) return null;
  const date = new Date(Date.UTC(year, month, day, 23, 59, 59));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month || date.getUTCDate() !== day) return null;
  return date;
}

function parseDate(value: string) {
  const iso = value.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return endOfUtcDay(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
  const dmy = value.match(/\b(\d{1,2})[./](\d{1,2})[./](\d{4})\b/);
  if (dmy) return endOfUtcDay(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]));
  const dayMonth = value.match(/\b(\d{1,2})\s+([A-Za-zÀ-ÿ]+)\s+(\d{4})\b/);
  if (dayMonth) {
    const month = monthIndex(dayMonth[2]);
    if (month >= 0) return endOfUtcDay(Number(dayMonth[3]), month, Number(dayMonth[1]));
  }
  const monthDay = value.match(/\b([A-Za-zÀ-ÿ]+)\s+(\d{1,2}),?\s+(\d{4})\b/);
  if (monthDay) {
    const month = monthIndex(monthDay[1]);
    if (month >= 0) return endOfUtcDay(Number(monthDay[3]), month, Number(monthDay[2]));
  }
  return null;
}

function closingFromText(text: string) {
  const labels = /closing date|application deadline|deadline for applications|date limite de candidature|date limite|date de cl[oô]ture/gi;
  let found: RegExpExecArray | null;
  while ((found = labels.exec(text))) {
    const window = text.slice(found.index, found.index + 160);
    if (/not specified|non pr[eé]cis|inconnu|n\/a|unknown/i.test(window)) continue;
    const date = parseDate(window);
    if (date) return date;
  }
  return null;
}

function canonicalCity(name: string, countryCode: string) {
  const cleaned = cleanLine(name, 80);
  if (!cleaned) return "";
  const country = countryByCode(countryCode);
  const alias = CITY_ALIASES[fold(cleaned)];
  if (alias && country?.cities.includes(alias)) return alias;
  return country?.cities.find((city) => fold(city) === fold(cleaned)) ?? cleaned;
}

function cityFromTitle(title: string, countryCode: string) {
  const country = countryByCode(countryCode);
  const known = country?.cities.find((city) => fold(title).includes(fold(city)));
  if (known) return known;
  const parts = title.split(",").map((part) => part.trim()).filter(Boolean);
  while (parts.length > 1 && COUNTRY_BY_NAME[fold(parts[parts.length - 1] ?? "")]) parts.pop();
  const last = parts.length > 1 ? parts[parts.length - 1] ?? "" : "";
  if (!last || last.length > 40 || /r[eé]gion|plusieurs|home based|remote/i.test(last)) return "Non précisée";
  return canonicalCity(last, countryCode) || "Non précisée";
}

function excerpt(value: string) {
  const text = squish(value);
  if (text.length <= EXCERPT) return text;
  const cut = text.slice(0, EXCERPT);
  const space = cut.lastIndexOf(" ");
  const base = space > 240 ? cut.slice(0, space) : cut;
  return `${base.trim()}…`;
}

function labeled(label: string, values: string[]) {
  const unique = [...new Set(values.map((value) => cleanLine(value, 80)).filter(Boolean))].slice(0, 8);
  return unique.length ? `${label} : ${unique.join(", ")}` : "";
}

function readable($: CheerioAPI, selector: string) {
  const root = $(selector).first();
  if (!root.length) return "";
  const copy = root.clone();
  copy
    .find(
      "script, style, noscript, ins, iframe, svg, .md-chips, .adsbygoogle, .ap_container, [class*='google-anno'], [data-google-vignette], [data-google-interstitial]",
    )
    .remove();
  return copy.text().replace(/\u00a0/g, " ").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

function chipTexts($: CheerioAPI, path: string) {
  const values: string[] = [];
  $(`a[href*="${path}"]`).each((_, element) => {
    const text = squish($(element).text());
    if (text && text.length <= 80) values.push(text);
  });
  return values;
}

function countryFromHref(href: string | undefined) {
  const url = absoluteUrl(href);
  if (!url) return null;
  try {
    const parts = new URL(url).pathname.split("/").filter(Boolean);
    if (parts[0] !== "duty_stations" || !parts[1]) return null;
    return COUNTRY_BY_SLUG[parts[1].toLowerCase()] ?? null;
  } catch {
    return null;
  }
}

function applyLink($: CheerioAPI) {
  let found: string | null = null;
  $(".fp-snippet a[href], .bmore a[href], [id^='job'] a[href]").each((_, element) => {
    if (found) return;
    const href = absoluteUrl($(element).attr("href"));
    if (!href) return;
    let host = "";
    try {
      host = new URL(href).hostname;
    } catch {
      return;
    }
    if (blockedHost(host)) return;
    const safe = safeHttpUrl(href);
    if (!safe) return;
    const blob = `${squish($(element).text())} ${safe}`.toLowerCase();
    if (!/apply|application|postul|career|recrut/.test(blob)) return;
    found = safe;
  });
  return found;
}

export function parseUnjobsVacancy(html: string): UnjobsVacancy | null {
  if (isUnjobsChallenge(html)) return null;
  const $ = load(html);
  if (!$("#cats").length && !$(".fp-snippet").length && !$("[id^='job']").length) return null;
  let organization = "";
  let city = "";
  let countryCode: UnjobsCountryCode | null = null;
  let countrySpecified = false;
  $("#cats li").each((_, element) => {
    const item = $(element);
    const label = fold(squish(item.text()).split(":")[0] ?? "");
    if (label.startsWith("organization") || label.startsWith("organisation")) {
      organization = cleanLine(squish(item.find("a").last().text()), 160);
    } else if (label === "country" || label === "pays") {
      countrySpecified = true;
      const named = COUNTRY_BY_NAME[fold(item.find("a").last().text())];
      countryCode = named ?? countryFromHref(item.find("a[href*='duty_stations']").attr("href"));
    } else if (label === "city" || label === "ville") {
      city = cleanLine(squish(item.find("a").last().text()), 80);
    }
  });
  const description = readable($, ".fp-snippet") || readable($, "[id^='job']");
  const closingAt = closingFromText(`${squish($(".bmore").text())}\n${squish($("#cats").text())}\n${description}`);
  return {
    organization,
    countryCode,
    countrySpecified,
    city,
    description,
    themes: chipTexts($, "/themes/"),
    skills: chipTexts($, "/skills/"),
    closingAt,
    applyUrl: applyLink($),
  };
}

export function mapUnjobsOffer(
  card: UnjobsCard,
  vacancy: UnjobsVacancy | null,
  listingCountry: UnjobsCountryCode,
  now = new Date(),
): MappedJob | null {
  let country: string = listingCountry;
  if (vacancy?.countrySpecified) {
    if (!vacancy.countryCode) return null;
    country = vacancy.countryCode;
  }
  if (!COUNTRY_BY_NAME[country] && country !== "niger" && country !== "mali" && country !== "burkina") return null;

  const closing = vacancy?.closingAt ?? null;
  if (closing && closing.getTime() <= now.getTime()) return null;

  const title = cleanLine(card.title, 120);
  if (title.length < 8) return null;
  const company = cleanLine(vacancy?.organization || card.organization, 120) || "Organisation non précisée";
  const cityRaw = vacancy?.city || cityFromTitle(card.title, country);
  const city = (cityRaw && cityInCountry(cityRaw, country) ? cityRaw : canonicalCity(cityRaw, country)) || "Non précisée";
  let description = excerpt(vacancy?.description ?? "");
  if (description.length < 40) {
    description = `${description}\n\nLe détail de cette offre est publié sur UNjobs.`.trim();
  }
  description = cleanText(description, 600);
  const themes = vacancy?.themes ?? [];
  const skills = vacancy?.skills ?? [];
  const requirements = cleanText(
    [labeled("Thèmes", themes), labeled("Compétences", skills), "Le profil complet est sur l'annonce originale UNjobs."]
      .filter(Boolean)
      .join("\n"),
    1000,
  );
  const postedAt = card.updatedAt && card.updatedAt.getTime() <= now.getTime() ? card.updatedAt : now;
  const lines = [
    "Les candidatures ne passent pas par EmploiSahel. Postulez sur l'annonce originale.",
    "",
    "Source : UNjobs",
    card.url,
  ];
  if (vacancy?.applyUrl && vacancy.applyUrl !== card.url) lines.push(vacancy.applyUrl);
  return {
    id: `unjobs-${card.id}`,
    sourceKey: `unjobs:${card.id}`,
    sourceUrl: card.url,
    title,
    company,
    country,
    city: city || "Non précisée",
    sector: sectorFor([title, company, ...themes, ...skills]),
    contractType: contractForOffer(title, description),
    description,
    requirements,
    applyInstructions: cleanText(lines.join("\n"), 2000),
    postedAt,
    expiresAt: closing ?? addDays(now, 30),
  };
}

async function ensureUnjobsEmployer() {
  const account = await prisma.account.findUnique({
    where: { email: UNJOBS_EMPLOYER_EMAIL },
    include: { employer: true },
  });
  if (account && (account.passwordHash !== "disabled" || account.emailVerifiedAt || account.resetTokenHash || account.role !== "employer")) {
    await prisma.account.update({
      where: { id: account.id },
      data: {
        role: "employer",
        passwordHash: "disabled",
        emailVerifiedAt: null,
        verifyTokenHash: null,
        verifyExpiresAt: null,
        resetTokenHash: null,
        resetExpiresAt: null,
      },
    });
  }
  if (account?.employer) return account.employer;

  const profile = {
    name: UNJOBS_EMPLOYER_NAME,
    slug: UNJOBS_EMPLOYER_SLUG,
    sector: "ong",
    country: "niger",
    city: "Niamey",
    description:
      "Compte système d'EmploiSahel. Il porte les offres importées depuis UNjobs (Niger, Mali, Burkina Faso) en attendant la modération. Les candidatures se font sur l'annonce d'origine. Ce compte ne permet pas de se connecter.",
    contactEmail: UNJOBS_EMPLOYER_EMAIL,
  };
  if (account) return prisma.employerProfile.create({ data: { accountId: account.id, ...profile } });
  try {
    const created = await prisma.account.create({
      data: {
        email: UNJOBS_EMPLOYER_EMAIL,
        role: "employer",
        passwordHash: "disabled",
        employer: { create: profile },
      },
      include: { employer: true },
    });
    if (!created.employer) throw new Error("Compte UNjobs sans profil");
    return created.employer;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const again = await prisma.account.findUnique({
        where: { email: UNJOBS_EMPLOYER_EMAIL },
        include: { employer: true },
      });
      if (again?.employer) return again.employer;
    }
    throw error;
  }
}

async function uniqueSlug(base: string) {
  let slug = base;
  let n = 2;
  while (await prisma.job.findUnique({ where: { slug } })) slug = `${base}-${n++}`;
  return slug;
}

const SKIP_LINES = new Set([
  "latest",
  "duty stations",
  "organizations",
  "closing soon",
  "search jobs for",
  "tags",
  "skills",
  "privacy policy",
  "cookie policy",
  "unjobs",
  "more information and application details",
]);

const TEXT_LABELS: { key: "title" | "country" | "city" | "company"; labels: string[] }[] = [
  { key: "title", labels: ["description of assignment title"] },
  { key: "country", labels: ["host entity country", "country", "pays"] },
  { key: "city", labels: ["duty stations", "duty station", "city", "ville"] },
  { key: "company", labels: ["organization", "organisation", "host entity"] },
];

export type UnjobsDraft = {
  id: string;
  url: string;
  title: string;
  company: string;
  country: string;
  city: string;
  sector: string;
  contractType: string;
  closing: string;
  description: string;
  usable: boolean;
};

export type UnjobsSaveResult =
  | { created: true; id: string; slug: string; status: string }
  | { created: false; existing: { id: string; slug: string; title: string; status: string } };

function isoDay(date: Date) {
  return date.toISOString().slice(0, 10);
}

function closingInput(value: string) {
  const match = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  return endOfUtcDay(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function countryCodeFromName(value: string) {
  return COUNTRY_BY_NAME[fold(value)] ?? "";
}

function pickCity(value: string, country: string) {
  const parts = value.split(/[,;/]|\bet\b/i).map((part) => part.trim()).filter(Boolean);
  if (country) {
    const known = countryByCode(country)?.cities.find((city) => fold(value).includes(fold(city)));
    if (known) return known;
    const first = parts[0] ? canonicalCity(parts[0], country) : "";
    return first || "Non précisée";
  }
  return cleanLine(parts[0] || value, 80);
}

function htmlToPlain(html: string) {
  const $ = load(html);
  $("script, style, noscript, ins, iframe, svg").remove();
  $("br").replaceWith("\n");
  $("p, li, h1, h2, h3, tr, div").each((_, element) => {
    $(element).prepend("\n");
  });
  return ($("body").length ? $("body").text() : $.root().text()).replace(/\u00a0/g, " ");
}

function parsePlainVacancy(text: string) {
  const lines = text.replace(/\r\n/g, "\n").split("\n").map((line) => line.trim()).filter(Boolean);
  const fields: Partial<Record<"title" | "country" | "city" | "company", string>> = {};
  const narrative: string[] = [];
  for (const line of lines) {
    const match = line.match(/^([^:]{2,60}):\s*(.+)$/);
    if (match) {
      const label = fold(match[1]);
      const rule = TEXT_LABELS.find((item) => item.labels.some((name) => label === fold(name)));
      if (rule && !fields[rule.key]) {
        fields[rule.key] = match[2].trim();
        continue;
      }
    }
    if (!SKIP_LINES.has(fold(line))) narrative.push(line);
  }
  return { fields, narrative: narrative.join("\n") };
}

function draftFromParts(
  vacancyUrl: { id: string; url: string },
  parts: { title: string; company: string; country: string; city: string; description: string; themes: string[]; skills: string[]; closingAt: Date | null },
): UnjobsDraft {
  const title = cleanLine(parts.title, 120);
  const company = cleanLine(parts.company, 120);
  const country = parts.country;
  const city = country ? pickCity(parts.city || title, country) : cleanLine(parts.city, 80);
  const description = excerpt(parts.description);
  const sector = sectorFor([title, company, ...parts.themes, ...parts.skills, description.slice(0, 400)]);
  const contractType = contractForOffer(title, `${description}\n${parts.skills.join(" ")}`);
  return {
    id: vacancyUrl.id,
    url: vacancyUrl.url,
    title,
    company,
    country,
    city: city === "Non précisée" ? "" : city,
    sector,
    contractType,
    closing: parts.closingAt ? isoDay(parts.closingAt) : "",
    description,
    usable: title.length >= 8,
  };
}

/** Lit un collage (texte ou HTML) sans aucun appel vers unjobs.org. */
export function analyzeUnjobsPaste(url: string, content: string): UnjobsDraft {
  const vacancyUrl = unjobsVacancyUrl(url);
  if (!vacancyUrl) throw new InputError("lien");
  const raw = content.replace(/\u0000/g, "").slice(0, 200_000);
  const looksHtml = /<(?:html|body|div|p|ul|h[1-6]|br|table|li)\b/i.test(raw);
  let title = "";
  let company = "";
  let country = "";
  let city = "";
  let description = "";
  let themes: string[] = [];
  let skills: string[] = [];
  let closingAt: Date | null = null;
  if (looksHtml) {
    const vacancy = parseUnjobsVacancy(raw);
    const $ = load(raw);
    title = cleanLine(squish($("h2").first().text()), 200);
    if (vacancy) {
      company = vacancy.organization;
      country = vacancy.countryCode ?? "";
      city = vacancy.city;
      description = vacancy.description;
      themes = vacancy.themes;
      skills = vacancy.skills;
      closingAt = vacancy.closingAt;
    }
  }
  const plain = parsePlainVacancy(looksHtml ? htmlToPlain(raw) : raw);
  title = title || plain.fields.title || plain.narrative.split("\n").find((line) => line.trim().length >= 8) || "";
  company = company || plain.fields.company || "";
  country = country || countryCodeFromName(plain.fields.country || "");
  city = city || plain.fields.city || "";
  description = description || plain.narrative;
  closingAt = closingAt ?? closingFromText(plain.narrative);
  return draftFromParts(vacancyUrl, { title, company, country, city, description, themes, skills, closingAt });
}

export async function saveManualUnjobsOffer(
  input: {
    url: string;
    title: string;
    company: string;
    country: string;
    city: string;
    sector: string;
    contractType: string;
    closing: string;
    description: string;
    publish: boolean;
  },
  now = new Date(),
): Promise<UnjobsSaveResult> {
  const vacancyUrl = unjobsVacancyUrl(input.url);
  if (!vacancyUrl) throw new InputError("lien");
  const title = cleanLine(input.title, 120);
  const company = cleanLine(input.company, 120);
  const city = cleanLine(input.city, 80);
  const description = cleanText(input.description, EXCERPT);
  const country = input.country.trim();
  const sector = input.sector.trim();
  const contractType = input.contractType.trim();
  if (title.length < 8 || company.length < 2 || city.length < 2 || description.length < 40) throw new InputError("champs");
  if (!countryByCode(country) || !sectorByCode(sector) || !contractByCode(contractType)) throw new InputError("catalogue");
  const closing = input.closing.trim() ? closingInput(input.closing) : null;
  if (input.closing.trim() && !closing) throw new InputError("champs");
  if (input.publish && closing && closing.getTime() <= now.getTime()) throw new InputError("expiree");

  const sourceKey = `unjobs:${vacancyUrl.id}`;
  const existing = await prisma.job.findUnique({ where: { sourceKey } });
  if (existing) {
    return { created: false, existing: { id: existing.id, slug: existing.slug, title: existing.title, status: existing.status } };
  }

  const employer = await ensureUnjobsEmployer();
  const requirements = "Le profil complet est sur l'annonce originale UNjobs.";
  const applyInstructions = cleanText(
    `Les candidatures ne passent pas par EmploiSahel. Postulez sur l'annonce originale.\n\nSource : UNjobs\n${vacancyUrl.url}`,
    2000,
  );
  const postedAt = now;
  const expiresAt = closing ?? addDays(now, 30);
  const id = `unjobs-${vacancyUrl.id}`;
  try {
    const job = await prisma.job.create({
      data: {
        id,
        sourceKey,
        sourceUrl: vacancyUrl.url,
        source: "unjobs",
        slug: await uniqueSlug(id),
        employerId: employer.id,
        title,
        company,
        country,
        city,
        sector,
        contractType,
        description,
        requirements,
        applyInstructions,
        salary: null,
        applyMode: "external",
        contactEmail: null,
        contactPhone: null,
        status: input.publish ? "approved" : "pending",
        scamFlags: detectScam(title, description, requirements, applyInstructions).join(", "),
        searchBlob: `${buildSearchBlob({ title, company, city, country, sector, contractType, description, requirements, salary: null })} unjobs`,
        postedAt,
        expiresAt,
      },
    });
    return { created: true, id: job.id, slug: job.slug, status: job.status };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const again = await prisma.job.findUnique({ where: { sourceKey } });
      if (again) return { created: false, existing: { id: again.id, slug: again.slug, title: again.title, status: again.status } };
    }
    throw error;
  }
}

