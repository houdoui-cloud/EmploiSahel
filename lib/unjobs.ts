import { load, type CheerioAPI } from "cheerio";
import { Prisma } from "@prisma/client";
import { cityInCountry, countryByCode } from "@/lib/catalog";
import { prisma } from "@/lib/db";
import { buildSearchBlob } from "@/lib/jobs";
import { sectorFor } from "@/lib/reliefweb";
import { detectScam } from "@/lib/scam";
import { addDays } from "@/lib/site";
import { cleanLine, cleanText, fold, safeHttpUrl } from "@/lib/text";

export const UNJOBS_USER_AGENT = "EmploiSahelBot/1.0 (+https://emploisahel-web-production.up.railway.app)";
export const UNJOBS_EMPLOYER_EMAIL = "offres-unjobs@emploisahel.invalid";
export const UNJOBS_EMPLOYER_NAME = "Offres UNjobs";
const UNJOBS_EMPLOYER_SLUG = "offres-unjobs";
const ORIGIN = "https://unjobs.org";
const MAX_PAGES = 5;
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

export type ImportCounts = {
  fetched: number;
  created: number;
  skipped: number;
};

export type UnjobsImportResult = ImportCounts & {
  countries: Record<UnjobsCountryCode, ImportCounts>;
  errors: string[];
};

export class UnjobsFetchError extends Error {
  readonly url: string;
  readonly status: number;
  readonly challenge: boolean;

  constructor(url: string, status: number, challenge: boolean) {
    const message = challenge
      ? `UNjobs a renvoyé un contrôle anti-robot (HTTP ${status}) pour ${url}.`
      : `UNjobs est indisponible pour ${url}${status ? ` (HTTP ${status})` : ""}.`;
    super(message);
    this.name = "UnjobsFetchError";
    this.url = url;
    this.status = status;
    this.challenge = challenge;
  }
}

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

function emptyCounts(): ImportCounts {
  return { fetched: 0, created: 0, skipped: 0 };
}

function delayMs() {
  const raw = process.env.UNJOBS_REQUEST_DELAY_MS;
  if (raw == null || raw.trim() === "") return 1000;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0 || value > 10_000) return 1000;
  return value;
}

function sleep(ms: number) {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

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

/** « formation » est contenu dans « information » et fausserait le secteur Éducation. */
function sectorForOffer(labels: string[]) {
  const text = fold(labels.join(" \n "));
  if (text.includes("information management") || text.includes("information and communications") || text.includes("informatique")) {
    return sectorFor(labels);
  }
  return sectorFor(labels.map((label) => label.replace(/information/gi, "info")));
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

function vacancyId(url: string) {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    if (host !== "unjobs.org") return null;
    const parts = parsed.pathname.split("/").filter(Boolean);
    if (parts[0] !== "vacancies" || parts.length !== 2) return null;
    const id = parts[1];
    if (!/^[a-z0-9-]{4,80}$/i.test(id)) return null;
    return id;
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

export function parseUnjobsListing(html: string): UnjobsCard[] {
  const $ = load(html);
  const cards: UnjobsCard[] = [];
  const seen = new Set<string>();
  $("div.job").each((_, element) => {
    const card = $(element);
    const link = card.find("a.jtitle").first();
    const href = absoluteUrl(link.attr("href"));
    if (!href) return;
    const id = vacancyId(href);
    if (!id || seen.has(id)) return;
    const title = cleanLine(squish(link.text()), 400);
    if (!title) return;
    seen.add(id);
    const clone = card.clone();
    clone.find("a, time, span, script, style, ins, iframe, svg").remove();
    const organization = cleanLine(squish(clone.text()).replace(/updated\s*:?/i, ""), 160);
    const stamp = card.find("time.upd").attr("datetime") || card.find("time").attr("datetime") || "";
    const updated = stamp ? new Date(stamp) : null;
    cards.push({
      id,
      url: `${ORIGIN}/vacancies/${id}`,
      title,
      organization: organization || "Organisation non précisée",
      updatedAt: updated && !Number.isNaN(updated.getTime()) ? updated : null,
    });
  });
  return cards;
}

export function parseUnjobsNextUrl(html: string, currentUrl: string, slug: string) {
  const $ = load(html);
  let href: string | undefined;
  $("a").each((_, element) => {
    if (href) return;
    const label = squish($(element).text());
    if (!/^next\b/i.test(label)) return;
    href = $(element).attr("href");
  });
  const absolute = absoluteUrl(href);
  if (!absolute) return null;
  let url: URL;
  try {
    url = new URL(absolute);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  if (url.protocol !== "https:" || host !== "unjobs.org") return null;
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts.length !== 3 || parts[0] !== "duty_stations" || parts[1] !== slug) return null;
  if (!/^[1-9][0-9]{0,2}$/.test(parts[2] ?? "")) return null;
  const canonical = `${ORIGIN}/${parts.join("/")}`;
  if (canonical === currentUrl) return null;
  return canonical;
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
    sector: sectorForOffer([title, company, ...themes, ...skills]),
    contractType: contractForOffer(title, description),
    description,
    requirements,
    applyInstructions: cleanText(lines.join("\n"), 2000),
    postedAt,
    expiresAt: closing ?? addDays(now, 30),
  };
}

async function readPage(url: string, fetchImpl: typeof fetch) {
  try {
    const response = await fetchImpl(url, {
      headers: {
        accept: "text/html,application/xhtml+xml",
        "accept-language": "fr,en;q=0.8",
        "user-agent": UNJOBS_USER_AGENT,
      },
      redirect: "follow",
      cache: "no-store",
      signal: AbortSignal.timeout(25_000),
    });
    const html = (await response.text()).slice(0, 2_000_000);
    const challenge = isUnjobsChallenge(html);
    if (!response.ok || challenge) throw new UnjobsFetchError(url, response.status, challenge || response.status === 403);
    return html;
  } catch (error) {
    if (error instanceof UnjobsFetchError) throw error;
    throw new UnjobsFetchError(url, 0, false);
  }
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

function pushError(errors: string[], message: string) {
  if (errors.length < 12) errors.push(message);
}

/**
 * Importe les offres UNjobs dont le lieu d'affectation est au Niger, au Mali ou au Burkina Faso.
 * Chaque offre est créée en `pending`. Une offre déjà stockée n'est pas réécrite.
 */
export async function importUnjobsJobs(
  options: { fetchImpl?: typeof fetch; now?: Date; delayMs?: number } = {},
): Promise<UnjobsImportResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? new Date();
  const pause = options.delayMs ?? delayMs();
  const countries = {
    niger: emptyCounts(),
    mali: emptyCounts(),
    burkina: emptyCounts(),
  };
  const errors: string[] = [];
  const seen = new Set<string>();
  let employer: { id: string } | null = null;
  let requests = 0;

  async function pull(url: string) {
    if (requests > 0) await sleep(pause);
    requests += 1;
    return readPage(url, fetchImpl);
  }

  for (const country of UNJOBS_COUNTRIES) {
    let pageUrl: string | null = `${ORIGIN}/duty_stations/${country.slug}`;
    const visited = new Set<string>();
    for (let page = 0; page < MAX_PAGES && pageUrl; page += 1) {
      if (visited.has(pageUrl)) break;
      visited.add(pageUrl);
      let html = "";
      try {
        html = await pull(pageUrl);
      } catch (error) {
        const message = error instanceof Error ? error.message : "Liste UNjobs indisponible";
        pushError(errors, message);
        break;
      }
      const current = pageUrl;
      pageUrl = parseUnjobsNextUrl(html, current, country.slug);
      for (const card of parseUnjobsListing(html)) {
        if (seen.has(card.id)) continue;
        seen.add(card.id);
        countries[country.code].fetched += 1;
        const existing = await prisma.job.findUnique({ where: { sourceKey: `unjobs:${card.id}` }, select: { id: true } });
        if (existing) {
          countries[country.code].skipped += 1;
          continue;
        }
        let vacancy: UnjobsVacancy | null = null;
        try {
          vacancy = parseUnjobsVacancy(await pull(card.url));
        } catch (error) {
          const message = error instanceof Error ? error.message : "Fiche UNjobs indisponible";
          pushError(errors, message);
        }
        const mapped = mapUnjobsOffer(card, vacancy, country.code, now);
        if (!mapped) {
          countries[country.code].skipped += 1;
          continue;
        }
        employer ??= await ensureUnjobsEmployer();
        const { id, sourceKey, sourceUrl, ...rest } = mapped;
        try {
          await prisma.job.create({
            data: {
              id,
              sourceKey,
              sourceUrl,
              source: "unjobs",
              slug: await uniqueSlug(id),
              employerId: employer.id,
              ...rest,
              salary: null,
              applyMode: "external",
              contactEmail: null,
              contactPhone: null,
              status: "pending",
              scamFlags: detectScam(rest.title, rest.description, rest.requirements, rest.applyInstructions).join(", "),
              searchBlob: `${buildSearchBlob({ ...rest, salary: null })} unjobs`,
            },
          });
          countries[country.code].created += 1;
        } catch (error) {
          if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
            countries[country.code].skipped += 1;
            continue;
          }
          throw error;
        }
      }
    }
  }

  const totals = emptyCounts();
  for (const counts of Object.values(countries)) {
    totals.fetched += counts.fetched;
    totals.created += counts.created;
    totals.skipped += counts.skipped;
  }
  return { ...totals, countries, errors };
}
