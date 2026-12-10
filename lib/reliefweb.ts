import { Prisma } from "@prisma/client";
import { cityInCountry, countryByCode } from "@/lib/catalog";
import { prisma } from "@/lib/db";
import { buildSearchBlob } from "@/lib/jobs";
import { detectScam } from "@/lib/scam";
import { addDays } from "@/lib/site";
import { cleanLine, cleanText, fold, safeHttpUrl } from "@/lib/text";

/** Valeur utilisée si RELIEFWEB_APPNAME est absent. Elle n'est pas pré-approuvée. */
export const DEFAULT_RELIEFWEB_APPNAME = "emploisahel-import";

export const RELIEFWEB_APPNAME_FORM =
  "https://docs.google.com/forms/d/e/1FAIpQLScR5EE_SBhweLLg_2xMCnXNbT6md4zxqIB00OL0yZWyrqX_Nw/viewform";

export const RELIEFWEB_EMPLOYER_EMAIL = "offres-reliefweb@emploisahel.invalid";
export const RELIEFWEB_EMPLOYER_NAME = "Offres ReliefWeb";
const RELIEFWEB_EMPLOYER_SLUG = "offres-reliefweb";

const API_URL = "https://api.reliefweb.int/v2/jobs";
const PAGE_SIZE = 100;
const MAX_PAGES = 20;

const COUNTRY_BY_ISO: Record<string, string> = { MLI: "mali", BFA: "burkina", NER: "niger" };
const COUNTRY_BY_NAME: Record<string, string> = { mali: "mali", "burkina faso": "burkina", niger: "niger" };

const SECTOR_RULES: { needle: string; code: string }[] = [
  { needle: "wash", code: "eau" },
  { needle: "water sanitation", code: "eau" },
  { needle: "assainissement", code: "eau" },
  { needle: "food and nutrition", code: "agriculture" },
  { needle: "agricultur", code: "agriculture" },
  { needle: "elevage", code: "agriculture" },
  { needle: "health", code: "sante" },
  { needle: "hiv", code: "sante" },
  { needle: "nutrition", code: "sante" },
  { needle: "medical", code: "sante" },
  { needle: "education", code: "education" },
  { needle: "formation", code: "education" },
  { needle: "logistic", code: "transport" },
  { needle: "procurement", code: "transport" },
  { needle: "information and communications technology", code: "numerique" },
  { needle: "information management", code: "numerique" },
  { needle: "informatique", code: "numerique" },
  { needle: "telecommunication", code: "communication" },
  { needle: "media", code: "communication" },
  { needle: "communication", code: "communication" },
  { needle: "financ", code: "finance" },
  { needle: "grant", code: "finance" },
  { needle: "comptab", code: "finance" },
  { needle: "shelter", code: "btp" },
  { needle: "reconstruction", code: "btp" },
  { needle: "construction", code: "btp" },
  { needle: "energy", code: "energie" },
  { needle: "energie", code: "energie" },
  { needle: "solar", code: "energie" },
  { needle: "human resource", code: "administration" },
  { needle: "administration", code: "administration" },
];

const CITY_ALIASES: Record<string, string> = {
  timbuktu: "Tombouctou",
  "fada ngourma": "Fada N'Gourma",
};

export type ImportCounts = {
  fetched: number;
  created: number;
  skipped: number;
};

export class ReliefWebError extends Error {
  readonly status: number;
  readonly appname: string;
  readonly needsApproval: boolean;

  constructor(status: number, appname: string, apiMessage: string) {
    const detail = apiMessage ? ` Réponse ReliefWeb : ${apiMessage}` : "";
    const needsApproval = status === 403 || /approved appname/i.test(apiMessage);
    const message = needsApproval
      ? `ReliefWeb refuse l'appname « ${appname} » (HTTP ${status}). Depuis novembre 2025, l'API v2 n'accepte qu'un appname pré-approuvé. Demandez-en un (nom de l'organisation, usage, caractères aléatoires) : ${RELIEFWEB_APPNAME_FORM} puis définissez RELIEFWEB_APPNAME. La valeur par défaut « ${DEFAULT_RELIEFWEB_APPNAME} » n'est pas approuvée.${detail}`
      : `L'API ReliefWeb a répondu HTTP ${status} pour l'appname « ${appname} ».${detail}`;
    super(message);
    this.name = "ReliefWebError";
    this.status = status;
    this.appname = appname;
    this.needsApproval = needsApproval;
  }
}

export function reliefWebAppname() {
  const configured = process.env.RELIEFWEB_APPNAME?.trim();
  return configured || DEFAULT_RELIEFWEB_APPNAME;
}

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

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

function codePoint(code: number) {
  if (!Number.isInteger(code) || code < 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return "";
  return String.fromCodePoint(code);
}

function decodeEntities(value: string) {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, body: string) => {
    const key = body.toLowerCase();
    if (key.startsWith("#x")) return codePoint(Number.parseInt(key.slice(2), 16));
    if (key.startsWith("#")) return codePoint(Number.parseInt(key.slice(1), 10));
    return NAMED_ENTITIES[key] ?? entity;
  });
}

function stripTags(value: string) {
  return value
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<script\b[^>]*>[\s\S]*/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href: string, label: string) => {
      const name = label.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      const safe = safeHttpUrl(href);
      if (!name) return safe ?? "";
      return safe ? `${name} (${safe})` : name;
    })
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h[1-6]|li|tr|blockquote|ul|ol|table)>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<[^>]+>/g, " ");
}

/** ReliefWeb envoie du Markdown et du HTML. On n'en garde que du texte. */
export function plainFromMarkup(input: string, max = 6000) {
  let text = input.replace(/\u0000/g, "").slice(0, 50_000);
  for (let pass = 0; pass < 2; pass += 1) text = stripTags(decodeEntities(text));
  text = text
    .replace(/!\[[^\]]*]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label: string, href: string) => {
      const name = label.trim();
      const safe = safeHttpUrl(href);
      if (!name) return safe ?? "";
      return safe ? `${name} (${safe})` : name;
    })
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\n{3,}/g, "\n\n");
  text = text
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .trim();
  return text.slice(0, max);
}

function asList(value: unknown): unknown[] {
  if (value == null) return [];
  return Array.isArray(value) ? value : [value];
}

function readName(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (value && typeof value === "object" && "name" in value && typeof value.name === "string") return value.name.trim();
  return "";
}

function namesOf(value: unknown): string[] {
  return asList(value).map(readName).filter(Boolean);
}

function readDate(fields: Record<string, unknown>, key: "created" | "closing") {
  const bag = fields.date;
  let raw: unknown;
  if (bag && typeof bag === "object" && !Array.isArray(bag)) raw = (bag as Record<string, unknown>)[key];
  if (raw == null) raw = fields[`date.${key}`];
  if (typeof raw !== "string" && typeof raw !== "number") return null;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
}

function countryCodeOf(value: unknown) {
  if (typeof value === "string") return COUNTRY_BY_NAME[fold(value)] ?? null;
  if (!value || typeof value !== "object") return null;
  const iso = "iso3" in value && typeof value.iso3 === "string" ? value.iso3.toUpperCase() : "";
  if (COUNTRY_BY_ISO[iso]) return COUNTRY_BY_ISO[iso];
  const name = readName(value);
  return name ? (COUNTRY_BY_NAME[fold(name)] ?? null) : null;
}

function isPrimary(value: unknown) {
  return Boolean(value && typeof value === "object" && "primary" in value && value.primary === true);
}

function pickCountry(value: unknown) {
  const rows = asList(value);
  const tagged = rows
    .map((row) => ({ code: countryCodeOf(row), primary: isPrimary(row) }))
    .filter((row): row is { code: string; primary: boolean } => Boolean(row.code));
  return tagged.find((row) => row.primary)?.code ?? tagged[0]?.code ?? null;
}

function canonicalCity(name: string, countryCode: string) {
  const cleaned = cleanLine(plainFromMarkup(name, 80), 80);
  if (!cleaned) return "";
  const country = countryByCode(countryCode);
  const alias = CITY_ALIASES[fold(cleaned)];
  if (alias && country?.cities.includes(alias)) return alias;
  return country?.cities.find((city) => fold(city) === fold(cleaned)) ?? cleaned;
}

function chooseCity(value: unknown, countryCode: string) {
  const cleaned = namesOf(value).map((name) => canonicalCity(name, countryCode)).filter(Boolean);
  return cleaned.find((city) => cityInCountry(city, countryCode)) || cleaned[0] || "Non précisée";
}

function organisation(value: unknown) {
  for (const entry of asList(value)) {
    if (entry && typeof entry === "object" && "shortname" in entry && typeof entry.shortname === "string") {
      const shortname = cleanLine(plainFromMarkup(entry.shortname, 160), 120);
      if (shortname) return shortname;
    }
  }
  const name = namesOf(value)[0];
  return name ? cleanLine(plainFromMarkup(name, 160), 120) : "Organisation non précisée";
}

export function sectorFor(labels: string[]) {
  const text = fold(labels.join(" \n "));
  for (const rule of SECTOR_RULES) {
    const needle = fold(rule.needle);
    if (needle === "formation") {
      if (/\bformations?\b/.test(text)) return rule.code;
      continue;
    }
    if (text.includes(needle)) return rule.code;
  }
  return "ong";
}

export function contractFor(typeName: string) {
  const text = fold(typeName);
  if (text.includes("intern") || text.includes("trainee") || text.includes("stage")) return "stage";
  if (text.includes("volunt") || text.includes("benevol")) return "benevolat";
  if (text.includes("consult")) return "consultance";
  if (text.includes("cdi") || text.includes("permanent") || text.includes("indefini")) return "cdi";
  return "cdd";
}

function reliefWebPostingUrl(value: unknown, numericId: string) {
  const fallback = `https://reliefweb.int/node/${numericId}`;
  if (typeof value !== "string") return fallback;
  const safe = safeHttpUrl(value);
  if (!safe) return fallback;
  try {
    const host = new URL(safe).hostname.toLowerCase();
    if (host === "reliefweb.int" || host.endsWith(".reliefweb.int")) return safe;
  } catch {
    return fallback;
  }
  return fallback;
}

function labeled(label: string, values: string[]) {
  const unique = [...new Set(values.map((value) => cleanLine(plainFromMarkup(value, 160), 160)).filter(Boolean))];
  return unique.length ? `${label} : ${unique.join(", ")}` : "";
}

export function mapReliefWebJob(item: unknown, now = new Date()): MappedJob | null {
  if (!item || typeof item !== "object") return null;
  const fieldsValue = "fields" in item ? item.fields : null;
  if (!fieldsValue || typeof fieldsValue !== "object" || Array.isArray(fieldsValue)) return null;
  const fields = fieldsValue as Record<string, unknown>;
  const rawId = "id" in item ? item.id : fields.id;
  const numericId =
    typeof rawId === "number" && Number.isFinite(rawId)
      ? String(Math.trunc(rawId))
      : typeof rawId === "string"
        ? rawId.trim()
        : "";
  if (!/^[0-9]{1,12}$/.test(numericId)) return null;

  const status = (typeof fields.status === "string" ? fields.status : readName(fields.status)).trim();
  if (status && fold(status) !== "published") return null;

  const country = pickCountry(fields.country);
  if (!country) return null;

  const closing = readDate(fields, "closing");
  if (closing && closing.getTime() <= now.getTime()) return null;

  const title = cleanLine(plainFromMarkup(typeof fields.title === "string" ? fields.title : readName(fields.title), 200), 120);
  if (title.length < 8) return null;

  const sourceUrl = reliefWebPostingUrl(fields.url, numericId);
  let description = plainFromMarkup(typeof fields.body === "string" ? fields.body : "", 5000);
  if (description.length < 40) {
    description = `${description}\n\nLe détail de cette offre est publié sur ReliefWeb.`.trim().slice(0, 5000);
  }
  const requirements = [
    labeled("Expérience", namesOf(fields.experience)),
    labeled("Catégories", namesOf(fields.career_categories)),
    labeled("Thèmes", namesOf(fields.theme)),
    "Le profil complet est sur l'annonce originale ReliefWeb.",
  ]
    .filter(Boolean)
    .join("\n")
    .slice(0, 3000);
  const created = readDate(fields, "created");
  const postedAt = created && created.getTime() <= now.getTime() ? created : now;
  const themes = namesOf(fields.theme);
  const careers = namesOf(fields.career_categories);

  return {
    id: `reliefweb-${numericId}`,
    sourceKey: `reliefweb:${numericId}`,
    sourceUrl,
    title,
    company: organisation(fields.source),
    country,
    city: chooseCity(fields.city, country),
    sector: sectorFor([...themes, ...careers]),
    contractType: contractFor(namesOf(fields.type)[0] ?? ""),
    description,
    requirements,
    applyInstructions: cleanText(
      `Les candidatures ne passent pas par EmploiSahel. Postulez sur l'annonce originale.\n\nSource : ReliefWeb\n${sourceUrl}`,
      2000,
    ),
    postedAt,
    expiresAt: closing ?? addDays(now, 30),
  };
}

function requestBody(offset: number) {
  return {
    preset: "latest",
    profile: "list",
    slim: 1,
    limit: PAGE_SIZE,
    offset,
    fields: {
      include: [
        "title",
        "body",
        "url",
        "status",
        "country.name",
        "country.iso3",
        "country.primary",
        "city.name",
        "source.name",
        "source.shortname",
        "date.created",
        "date.closing",
        "type.name",
        "theme.name",
        "career_categories.name",
        "experience.name",
      ],
    },
    filter: {
      operator: "AND",
      conditions: [
        { field: "country.iso3", value: ["MLI", "BFA", "NER"], operator: "OR" },
        { field: "status", value: "published" },
      ],
    },
  };
}

async function readErrorMessage(response: Response) {
  try {
    const body = (await response.json()) as { error?: { message?: unknown }; message?: unknown };
    const message = body?.error?.message ?? body?.message;
    return typeof message === "string" ? message.slice(0, 300) : "";
  } catch {
    return "";
  }
}

export async function fetchReliefWebJobs(fetchImpl: typeof fetch = fetch) {
  const appname = reliefWebAppname();
  const endpoint = new URL(API_URL);
  endpoint.searchParams.set("appname", appname);
  const items: unknown[] = [];
  const seen = new Set<string>();
  let offset = 0;

  for (let page = 0; page < MAX_PAGES; page += 1) {
    const response = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        "user-agent": `EmploiSahel/0.1 (import offres; ${appname})`,
      },
      body: JSON.stringify(requestBody(offset)),
      cache: "no-store",
      signal: AbortSignal.timeout(25_000),
    });
    if (!response.ok) throw new ReliefWebError(response.status, appname, await readErrorMessage(response));
    const body = (await response.json()) as { data?: unknown; totalCount?: unknown };
    if (!Array.isArray(body.data)) throw new ReliefWebError(response.status, appname, "Réponse ReliefWeb illisible");

    let fresh = 0;
    for (const item of body.data) {
      const id = item && typeof item === "object" && "id" in item ? String(item.id) : "";
      if (id && seen.has(id)) continue;
      if (id) seen.add(id);
      items.push(item);
      fresh += 1;
    }
    if (body.data.length === 0 || fresh === 0 || body.data.length < PAGE_SIZE) break;
    offset += body.data.length;
    const total = Number(body.totalCount);
    if (Number.isFinite(total) && offset >= total) break;
  }

  return items;
}

async function ensureReliefWebEmployer() {
  const account = await prisma.account.findUnique({
    where: { email: RELIEFWEB_EMPLOYER_EMAIL },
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
    name: RELIEFWEB_EMPLOYER_NAME,
    slug: RELIEFWEB_EMPLOYER_SLUG,
    sector: "ong",
    country: "niger",
    city: "Niamey",
    description:
      "Compte système d'EmploiSahel. Il porte les offres importées depuis ReliefWeb (Mali, Burkina Faso, Niger) en attendant la modération. Les candidatures se font sur l'annonce d'origine. Ce compte ne permet pas de se connecter.",
    contactEmail: RELIEFWEB_EMPLOYER_EMAIL,
  };
  if (account) return prisma.employerProfile.create({ data: { accountId: account.id, ...profile } });
  try {
    const created = await prisma.account.create({
      data: {
        email: RELIEFWEB_EMPLOYER_EMAIL,
        role: "employer",
        passwordHash: "disabled",
        employer: { create: profile },
      },
      include: { employer: true },
    });
    if (!created.employer) throw new Error("Compte ReliefWeb sans profil");
    return created.employer;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const again = await prisma.account.findUnique({
        where: { email: RELIEFWEB_EMPLOYER_EMAIL },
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

/**
 * Importe les offres ReliefWeb ouvertes au Mali, au Burkina Faso et au Niger.
 * Chaque offre est créée en `pending`. Une offre déjà stockée (même approuvée ou refusée) n'est pas réécrite.
 */
export async function importReliefWebJobs(options: { fetchImpl?: typeof fetch; now?: Date } = {}): Promise<ImportCounts> {
  const now = options.now ?? new Date();
  const items = await fetchReliefWebJobs(options.fetchImpl ?? fetch);
  let employer: { id: string } | null = null;
  let created = 0;
  let skipped = 0;

  for (const item of items) {
    const mapped = mapReliefWebJob(item, now);
    if (!mapped) {
      skipped += 1;
      continue;
    }
    const existing = await prisma.job.findUnique({ where: { sourceKey: mapped.sourceKey }, select: { id: true } });
    if (existing) {
      skipped += 1;
      continue;
    }
    employer ??= await ensureReliefWebEmployer();
    const { id, sourceKey, sourceUrl, ...rest } = mapped;
    try {
      await prisma.job.create({
        data: {
          id,
          sourceKey,
          sourceUrl,
          source: "reliefweb",
          slug: await uniqueSlug(id),
          employerId: employer.id,
          ...rest,
          salary: null,
          applyMode: "external",
          contactEmail: null,
          contactPhone: null,
          status: "pending",
          scamFlags: detectScam(rest.title, rest.description, rest.requirements, rest.applyInstructions).join(", "),
          searchBlob: `${buildSearchBlob({ ...rest, salary: null })} reliefweb`,
        },
      });
      created += 1;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        skipped += 1;
        continue;
      }
      throw error;
    }
  }

  return { fetched: items.length, created, skipped };
}
