import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import { loginAccount, registerCandidate, registerEmployer, requestPasswordReset, verifyEmail } from "../lib/accounts";
import { runAlerts, saveAlert } from "../lib/alerts";
import { applyToJob, setApplicationStatus } from "../lib/applications";
import { createJobForEmployer, emptyListing, getPublicJob, listJobs } from "../lib/jobs";
import { InputError } from "../lib/errors";
import { moderateJob } from "../lib/moderation";
import { tokensMatch } from "../lib/password";
import { rateLimit, resetRateLimits } from "../lib/rate-limit";
import {
  importReliefWebJobs,
  mapReliefWebJob,
  plainFromMarkup,
  RELIEFWEB_EMPLOYER_EMAIL,
  ReliefWebError,
  sectorFor,
} from "../lib/reliefweb";
import {
  importUnjobsJobs,
  isUnjobsChallenge,
  mapUnjobsOffer,
  parseUnjobsListing,
  parseUnjobsNextUrl,
  parseUnjobsVacancy,
  UNJOBS_EMPLOYER_EMAIL,
  UNJOBS_USER_AGENT,
} from "../lib/unjobs";
import { detectScam } from "../lib/scam";
import { readStored, storeBuffer } from "../lib/storage";
import { safeHttpUrl } from "../lib/text";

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

function reliefJob(partial: Record<string, unknown>, fields: Record<string, unknown>) {
  return { ...partial, fields };
}

// Identifiants réservés au contrôle. Hors de la plage réelle ReliefWeb, et seuls ceux-ci sont effacés.
const reliefFixtureIds = ["990000000001", "990000000002", "990000000003"] as const;
const reliefCheckSentinel = "reliefweb:keep-check";

async function deleteReliefWebFixtures() {
  await prisma.job.deleteMany({ where: { sourceKey: { in: reliefFixtureIds.map((id) => `reliefweb:${id}`) } } });
}

async function deleteReliefWebCheckSentinel() {
  await prisma.job.deleteMany({ where: { sourceKey: reliefCheckSentinel } });
}

const unjobsFixtureKeys = [
  "unjobs:fixture-niger-1",
  "unjobs:fixture-niger-2",
  "unjobs:fixture-niger-3",
  "unjobs:fixture-niger-4",
  "unjobs:fixture-mali-1",
  "unjobs:fixture-mali-2",
  "unjobs:fixture-burkina-1",
  "unjobs:fixture-expiree",
  ...["niger", "mali", "burkina"].flatMap((code) => [1, 2, 3, 4, 5, 6].map((page) => `unjobs:cap-${code}-${page}`)),
];
const unjobsCheckSentinel = "unjobs:keep-check";

function unjobsHtml(name: string) {
  return readFileSync(`fixtures/unjobs/${name}`, "utf8");
}

async function deleteUnjobsFixtures() {
  await prisma.job.deleteMany({ where: { sourceKey: { in: unjobsFixtureKeys } } });
}

async function deleteUnjobsCheckSentinel() {
  await prisma.job.deleteMany({ where: { sourceKey: unjobsCheckSentinel } });
}

async function checkUnjobs(adminId: string, candidate: Parameters<typeof applyToJob>[0]) {
  const nigerLive = parseUnjobsListing(unjobsHtml("live-listing-niger.html"));
  assert.equal(nigerLive.length, 3);
  assert.equal(nigerLive[0]?.title, "SDSR, Gender and Inclusion Specialist, Niamey");
  assert.equal(nigerLive[0]?.organization, "Plan International");
  assert.equal(nigerLive[0]?.url, "https://unjobs.org/vacancies/1796878891966");
  assert.equal(nigerLive[0]?.updatedAt?.toISOString(), "2026-12-10T05:03:11.000Z");
  assert.match(nigerLive[2]?.title ?? "", /Niveaux 0, 1 & 2/);
  assert.doesNotMatch(nigerLive[2]?.title ?? "", /&amp;/);
  assert.equal(parseUnjobsNextUrl(unjobsHtml("live-listing-niger.html"), "https://unjobs.org/duty_stations/niger", "niger"), null);
  assert.equal(
    parseUnjobsNextUrl(unjobsHtml("live-pager-gva.html"), "https://unjobs.org/duty_stations/gva", "gva"),
    "https://unjobs.org/duty_stations/gva/2",
  );

  const maliLive = parseUnjobsListing(unjobsHtml("live-listing-mali.html"));
  assert.equal(maliLive[0]?.organization, "UNHCR - United Nations High Commissioner for Refugees");
  assert.equal(maliLive.length, 3);
  const burkinaLive = parseUnjobsListing(unjobsHtml("live-listing-burkina.html"));
  assert.equal(burkinaLive[0]?.organization, "Catholic Relief Services (CRS)");
  assert.match(burkinaLive[0]?.title ?? "", /Dori/);
  const dori = mapUnjobsOffer(burkinaLive[0], null, "burkina", new Date("2026-12-10T12:00:00Z"));
  assert.equal(dori?.country, "burkina");
  assert.equal(dori?.city, "Dori");
  const ouaga = mapUnjobsOffer(burkinaLive[1], null, "burkina", new Date("2026-12-10T12:00:00Z"));
  assert.equal(ouaga?.city, "Ouagadougou");

  const plan = parseUnjobsVacancy(unjobsHtml("live-vacancy-plan.html"));
  assert.equal(plan?.organization, "Plan International");
  assert.equal(plan?.countryCode, "niger");
  assert.equal(plan?.city, "Niamey");
  assert.equal(plan?.closingAt, null);
  assert.equal(plan?.applyUrl, null);
  const planJob = mapUnjobsOffer(nigerLive[0], plan, "niger", new Date("2026-12-10T12:00:00Z"));
  assert.ok(planJob);
  assert.match(planJob.description, /Plan International est une organisation/);
  assert.doesNotMatch(planJob.description, /politiques aux niveaux local/);
  assert.ok(planJob.description.length <= 500);
  assert.match(planJob.applyInstructions, /Source : UNjobs/);
  assert.equal(isUnjobsChallenge(unjobsHtml("challenge.html")), true);
  assert.equal(
    isUnjobsChallenge(
      '<!-- <script src="https://challenges.cloudflare.com/turnstile/v0/api.js"></script> --><title>Vacancy</title><ul id="cats"></ul>',
    ),
    false,
  );
  const info = mapUnjobsOffer(
    {
      id: "fixture-info",
      url: "https://unjobs.org/vacancies/fixture-info",
      title: "Assistant Public Information Bamako",
      organization: "UNHCR",
      updatedAt: null,
    },
    null,
    "mali",
    new Date("2026-12-10T12:00:00Z"),
  );
  assert.notEqual(info?.sector, "education");
  assert.equal(info?.city, "Bamako");
  assert.equal(sectorFor(["Information Management Officer Bamako"]), "numerique");
  assert.equal(sectorFor(["Information and Communications Technology Specialist Niamey"]), "numerique");
  assert.equal(sectorFor(["Session de formation des enseignants"]), "education");
  const managed = mapUnjobsOffer(
    {
      id: "fixture-info-mgmt",
      url: "https://unjobs.org/vacancies/fixture-info-mgmt",
      title: "Information Management Officer Bamako",
      organization: "OCHA",
      updatedAt: null,
    },
    null,
    "mali",
    new Date("2026-12-10T12:00:00Z"),
  );
  assert.equal(managed?.sector, "numerique");

  const previousDelay = process.env.UNJOBS_REQUEST_DELAY_MS;
  process.env.UNJOBS_REQUEST_DELAY_MS = "0";
  const previousFetch = globalThis.fetch;
  const now = new Date("2026-12-10T12:00:00Z");
  try {
    const files: Record<string, string> = {
      "https://unjobs.org/duty_stations/niger": "listing-niger.html",
      "https://unjobs.org/duty_stations/niger/2": "listing-niger-2.html",
      "https://unjobs.org/duty_stations/mali": "listing-mali.html",
      "https://unjobs.org/duty_stations/burkina-faso": "listing-burkina.html",
      "https://unjobs.org/vacancies/fixture-niger-1": "vacancy-niger-1.html",
      "https://unjobs.org/vacancies/fixture-niger-3": "vacancy-niger-3.html",
      "https://unjobs.org/vacancies/fixture-niger-4": "vacancy-niger-4.html",
      "https://unjobs.org/vacancies/fixture-mali-1": "vacancy-mali-1.html",
      "https://unjobs.org/vacancies/fixture-mali-2": "vacancy-mali-2.html",
      "https://unjobs.org/vacancies/fixture-burkina-1": "vacancy-burkina-1.html",
    };
    let rewrite = false;
    const calls: string[] = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      calls.push(url);
      const headers = new Headers(init?.headers);
      assert.equal(headers.get("user-agent"), UNJOBS_USER_AGENT);
      if (url === "https://unjobs.org/vacancies/fixture-niger-2") return new Response("nope", { status: 500 });
      const name = files[url];
      assert.ok(name, url);
      const html = unjobsHtml(name).replace(
        "Coordinateur santé unjobscheck Niamey",
        rewrite ? "Titre approuvé qui ne doit pas être écrasé" : "Coordinateur santé unjobscheck Niamey",
      );
      return new Response(html, { status: 200, headers: { "content-type": "text/html" } });
    };

    const { POST } = await import("../app/api/cron/import-unjobs/route");
    const secret = process.env.CRON_SECRET || "";
    assert.ok(secret);
    globalThis.fetch = async () => {
      throw new Error("ne pas appeler");
    };
    const denied = await POST(new Request("http://localhost/api/cron/import-unjobs", { method: "POST" }));
    assert.equal(denied.status, 401);

    globalThis.fetch = async () => new Response(unjobsHtml("challenge.html"), { status: 403 });
    const blocked = await POST(
      new Request("http://localhost/api/cron/import-unjobs", {
        method: "POST",
        headers: { authorization: `Bearer ${secret}` },
      }),
    );
    assert.equal(blocked.status, 502);
    const blockedBody = (await blocked.json()) as { created: number; fetched: number; message: string; errors: string[] };
    assert.equal(blockedBody.created, 0);
    assert.equal(blockedBody.fetched, 0);
    assert.equal(blockedBody.errors.length, 3);
    assert.match(blockedBody.message, /anti-robot/);
    assert.equal(await prisma.job.count({ where: { sourceKey: { in: unjobsFixtureKeys } } }), 0);

    const capCalls: string[] = [];
    globalThis.fetch = async (input, init) => {
      const url = String(input);
      capCalls.push(url);
      assert.equal(new Headers(init?.headers).get("user-agent"), UNJOBS_USER_AGENT);
      const listing = url.match(/^https:\/\/unjobs\.org\/duty_stations\/(niger|mali|burkina-faso)(?:\/(\d+))?$/);
      if (listing) {
        const slug = listing[1];
        const page = Number(listing[2] || 1);
        const code = slug === "burkina-faso" ? "burkina" : slug;
        const city = code === "niger" ? "Niamey" : code === "mali" ? "Bamako" : "Ouagadougou";
        const next = page < 9 ? `<a href="https://unjobs.org/duty_stations/${slug}/${page + 1}">Next &gt;</a>` : "";
        const html = `<div class="job"><a class="jtitle" href="https://unjobs.org/vacancies/cap-${code}-${page}">Responsable import cap ${code} ${page} ${city}</a><br>Org Cap<br>Updated: <time class="upd" datetime="2026-12-01T00:00:00Z"></time></div>${next}`;
        return new Response(html, { status: 200, headers: { "content-type": "text/html" } });
      }
      const vacancy = url.match(/\/vacancies\/cap-(niger|mali|burkina)-(\d+)$/);
      assert.ok(vacancy, url);
      const code = vacancy[1];
      const slug = code === "burkina" ? "burkina-faso" : code;
      const city = code === "niger" ? "Niamey" : code === "mali" ? "Bamako" : "Ouagadougou";
      const name = code === "burkina" ? "Burkina Faso" : code === "mali" ? "Mali" : "Niger";
      const html = `<ul id="cats"><li>Country: <a href="https://unjobs.org/duty_stations/${slug}">${name}</a></li><li>City: <a href="https://unjobs.org/duty_stations/x">${city}</a></li></ul><div class="fp-snippet"><p>Texte de la fiche cap ${code} pour le contrôle de pagination des offres UNjobs au Sahel.</p></div>`;
      return new Response(html, { status: 200, headers: { "content-type": "text/html" } });
    };
    const cap = await importUnjobsJobs({ delayMs: 0, now });
    assert.equal(cap.fetched, 15);
    assert.equal(cap.created, 15);
    assert.equal(cap.skipped, 0);
    assert.ok(!capCalls.some((url) => /\/duty_stations\/[^/]+\/6$/.test(url) || url.includes("cap-niger-6")));
    assert.equal(await prisma.job.findUnique({ where: { sourceKey: "unjobs:cap-niger-6" } }), null);
    assert.equal((await prisma.job.findUnique({ where: { sourceKey: "unjobs:cap-burkina-5" } }))?.country, "burkina");
    await deleteUnjobsFixtures();

    calls.length = 0;
    globalThis.fetch = fetchImpl;
    const imported = await POST(
      new Request("http://localhost/api/cron/import-unjobs", {
        method: "POST",
        headers: { authorization: `Bearer ${secret}` },
      }),
    );
    assert.equal(imported.status, 200);
    const first = (await imported.json()) as {
      fetched: number;
      created: number;
      skipped: number;
      errors: string[];
      countries: Record<string, { fetched: number; created: number; skipped: number }>;
    };
    assert.equal(first.fetched, 7);
    assert.equal(first.created, 5);
    assert.equal(first.skipped, 2);
    assert.deepEqual(first.countries.niger, { fetched: 4, created: 3, skipped: 1 });
    assert.deepEqual(first.countries.mali, { fetched: 2, created: 1, skipped: 1 });
    assert.deepEqual(first.countries.burkina, { fetched: 1, created: 1, skipped: 0 });
    assert.ok(first.errors.some((error) => error.includes("fixture-niger-2")));
    assert.ok(calls.includes("https://unjobs.org/duty_stations/niger/2"));
    assert.ok(!calls.some((url) => url.includes("/duty_stations/niger/3")));
    assert.equal(calls.filter((url) => url.endsWith("/vacancies/fixture-niger-1")).length, 1);

    const niger = await prisma.job.findUnique({ where: { sourceKey: "unjobs:fixture-niger-1" } });
    const stage = await prisma.job.findUnique({ where: { sourceKey: "unjobs:fixture-niger-2" } });
    const teacher = await prisma.job.findUnique({ where: { sourceKey: "unjobs:fixture-niger-4" } });
    const mali = await prisma.job.findUnique({ where: { sourceKey: "unjobs:fixture-mali-1" } });
    const burkina = await prisma.job.findUnique({ where: { sourceKey: "unjobs:fixture-burkina-1" } });
    assert.ok(niger && stage && teacher && mali && burkina);
    assert.equal(await prisma.job.findUnique({ where: { sourceKey: "unjobs:fixture-niger-3" } }), null);
    assert.equal(await prisma.job.findUnique({ where: { sourceKey: "unjobs:fixture-mali-2" } }), null);
    assert.equal(niger.status, "pending");
    assert.equal(niger.company, "OMS");
    assert.equal(niger.country, "niger");
    assert.equal(niger.city, "Niamey");
    assert.equal(niger.sector, "sante");
    assert.equal(niger.contractType, "cdd");
    assert.equal(niger.applyMode, "external");
    assert.equal(niger.contactEmail, null);
    assert.equal(niger.source, "unjobs");
    assert.equal(niger.sourceUrl, "https://unjobs.org/vacancies/fixture-niger-1");
    assert.equal(niger.postedAt.toISOString(), "2026-12-01T08:00:00.000Z");
    assert.match(niger.applyInstructions, /Source : UNjobs/);
    assert.match(niger.applyInstructions, /https:\/\/unjobs\.org\/vacancies\/fixture-niger-1/);
    assert.match(niger.applyInstructions, /https:\/\/careers\.example\.org\/apply\/niger-1/);
    assert.doesNotMatch(niger.applyInstructions, /example\.org\/about/);
    assert.match(niger.description, /Nous recrutons à Niamey/);
    assert.doesNotMatch(niger.description, /UNIQUE_MARKER_FIN|<|script/i);
    assert.ok(niger.description.length <= 500);
    assert.match(niger.requirements, /Thèmes : Health/);
    assert.equal(stage.city, "Zinder");
    assert.equal(stage.contractType, "stage");
    assert.equal(stage.sector, "eau");
    assert.equal(stage.company, "Solidarités");
    assert.match(stage.description, /Le détail de cette offre est publié sur UNjobs/);
    assert.equal(teacher.sector, "education");
    assert.equal(teacher.expiresAt.toISOString().slice(0, 10), "2099-03-15");
    assert.equal(mali.country, "mali");
    assert.equal(mali.city, "Bamako");
    assert.equal(mali.contractType, "consultance");
    assert.equal(mali.sector, "eau");
    assert.equal(burkina.country, "burkina");
    assert.equal(burkina.city, "Ouagadougou");
    assert.equal(burkina.sector, "communication");
    assert.equal((await listing({ q: "unjobscheck" })).total, 0);

    const employer = await prisma.employerProfile.findFirst({
      where: { account: { email: UNJOBS_EMPLOYER_EMAIL } },
      include: { account: true },
    });
    assert.equal(employer?.name, "Offres UNjobs");
    assert.equal(niger.employerId, employer?.id);
    assert.notEqual(niger.company, employer?.name);
    assert.equal(employer?.account.passwordHash, "disabled");
    assert.equal(employer?.account.emailVerifiedAt, null);
    await assert.rejects(() => loginAccount(UNJOBS_EMPLOYER_EMAIL, "motdepasse-demo", `uj-login-${stamp}`));
    await requestPasswordReset(UNJOBS_EMPLOYER_EMAIL, `uj-reset-${stamp}`);
    const system = await prisma.account.findUnique({ where: { email: UNJOBS_EMPLOYER_EMAIL } });
    assert.equal(system?.resetTokenHash, null);
    assert.equal(system?.passwordHash, "disabled");

    const againCalls: string[] = [];
    const againFetch: typeof fetch = async (input, init) => {
      againCalls.push(String(input));
      return fetchImpl(input, init);
    };
    globalThis.fetch = againFetch;
    const again = await importUnjobsJobs({ delayMs: 0, now });
    assert.equal(again.created, 0);
    assert.equal(again.skipped, 7);
    assert.deepEqual(
      againCalls.filter((url) => url.includes("/vacancies/")).sort(),
      ["https://unjobs.org/vacancies/fixture-mali-2", "https://unjobs.org/vacancies/fixture-niger-3"].sort(),
    );

    await moderateJob(adminId, mali.id, "approved", "Contrôle import UNjobs : publication.");
    await moderateJob(adminId, burkina.id, "rejected", "Contrôle import UNjobs : refus.");
    rewrite = true;
    calls.length = 0;
    globalThis.fetch = fetchImpl;
    const third = await importUnjobsJobs({ delayMs: 0, now });
    assert.equal(third.created, 0);
    assert.equal(third.skipped, 7);
    const after = await prisma.job.findMany({
      where: { sourceKey: { in: ["unjobs:fixture-niger-1", "unjobs:fixture-mali-1", "unjobs:fixture-burkina-1", "unjobs:fixture-niger-4"] } },
    });
    const byKey = new Map(after.map((job) => [job.sourceKey, job]));
    assert.equal(byKey.get("unjobs:fixture-niger-1")?.status, "pending");
    assert.equal(byKey.get("unjobs:fixture-niger-1")?.title, "Coordinateur santé unjobscheck Niamey");
    assert.equal(byKey.get("unjobs:fixture-mali-1")?.status, "approved");
    assert.equal(byKey.get("unjobs:fixture-mali-1")?.title, "Consultant WASH unjobscheck Bamako");
    assert.equal(byKey.get("unjobs:fixture-burkina-1")?.status, "rejected");
    assert.equal(byKey.get("unjobs:fixture-burkina-1")?.title, "Chargé de communication unjobscheck Ouagadougou");
    assert.equal(byKey.get("unjobs:fixture-niger-4")?.status, "pending");
    assert.equal((await listing({ q: "unjobscheck bamako" })).total, 1);
    assert.equal(await getPublicJob("unjobs-fixture-burkina-1"), null);
    const publicJob = await getPublicJob("unjobs-fixture-mali-1");
    assert.ok(publicJob);
    assert.match(publicJob.applyInstructions, /Source : UNjobs/);
    const teacherDeadline = teacher.expiresAt.getTime();
    await moderateJob(adminId, teacher.id, "approved", "Contrôle import UNjobs : la date source reste.");
    const teacherPublished = await prisma.job.findUnique({ where: { id: teacher.id } });
    assert.equal(teacherPublished?.status, "approved");
    assert.equal(teacherPublished?.expiresAt.getTime(), teacherDeadline);
    await prisma.job.create({
      data: {
        id: "unjobs-fixture-expiree",
        slug: "unjobs-fixture-expiree",
        source: "unjobs",
        sourceKey: "unjobs:fixture-expiree",
        sourceUrl: "https://unjobs.org/vacancies/fixture-expiree",
        title: "Offre unjobscheck déjà échue",
        company: "Org Close",
        country: "niger",
        city: "Niamey",
        sector: "ong",
        contractType: "cdd",
        description: "Cette offre importée a une date de clôture déjà passée au moment de la modération.",
        requirements: "Ne pas publier cette offre.",
        applyMode: "external",
        applyInstructions: "Source : UNjobs\nhttps://unjobs.org/vacancies/fixture-expiree",
        status: "pending",
        searchBlob: "offre unjobscheck echue",
        postedAt: now,
        expiresAt: new Date(now.getTime() - 86_400_000),
      },
    });
    await assert.rejects(
      () => moderateJob(adminId, "unjobs-fixture-expiree", "approved", "Contrôle import UNjobs : clôture passée."),
      (error: unknown) => error instanceof InputError && error.code === "expiree",
    );
    assert.equal((await prisma.job.findUnique({ where: { id: "unjobs-fixture-expiree" } }))?.status, "pending");
    const full = await prisma.job.findUnique({
      where: { id: mali.id },
      include: { employer: { include: { account: true } } },
    });
    assert.ok(full?.employer);
    await assert.rejects(() => applyToJob(candidate, full, new FormData(), `uj-apply-${stamp}`));

    console.log(`UNjobs : fetched ${first.fetched}, created ${first.created}, puis second passage created ${again.created}`);

    await prisma.job.create({
      data: {
        id: "unjobs-keep-check",
        slug: "unjobs-keep-check",
        source: "unjobs",
        sourceKey: unjobsCheckSentinel,
        sourceUrl: "https://unjobs.org/vacancies/keep-check",
        title: "Offre UNjobs conservée",
        company: "Organisation conservée",
        country: "niger",
        city: "Niamey",
        sector: "ong",
        contractType: "cdd",
        description: "Offre déjà importée, hors jeu de contrôle, qui doit survivre au nettoyage.",
        requirements: "Ne pas effacer cette offre.",
        applyMode: "external",
        applyInstructions: "Source : UNjobs\nhttps://unjobs.org/vacancies/keep-check",
        status: "approved",
        searchBlob: "offre unjobs conservee",
        postedAt: now,
        expiresAt: new Date("2027-01-10T12:00:00Z"),
      },
    });
    await deleteUnjobsFixtures();
    assert.ok(await prisma.job.findUnique({ where: { sourceKey: unjobsCheckSentinel } }));
    assert.equal(await prisma.job.findUnique({ where: { sourceKey: "unjobs:fixture-niger-1" } }), null);
    assert.equal(await prisma.job.findUnique({ where: { sourceKey: "unjobs:cap-niger-1" } }), null);
  } finally {
    if (previousDelay === undefined) delete process.env.UNJOBS_REQUEST_DELAY_MS;
    else process.env.UNJOBS_REQUEST_DELAY_MS = previousDelay;
    globalThis.fetch = previousFetch;
    await deleteUnjobsFixtures();
    await deleteUnjobsCheckSentinel();
  }
}

async function checkReliefWeb(adminId: string, candidate: Parameters<typeof applyToJob>[0]) {
  const plain = plainFromMarkup(
    "<p>Bonjour <b>Bamako</b></p><script>alert(1)</script><a href=\"javascript:alert(1)\">x</a> <a href=\"https://reliefweb.int/x\">lien</a>\n\n## Titre\n\n**important**",
  );
  assert.match(plain, /Bonjour Bamako/);
  assert.match(plain, /lien \(https:\/\/reliefweb\.int\/x\)/);
  assert.match(plain, /Titre/);
  assert.match(plain, /important/);
  assert.doesNotMatch(plain, /alert|script|javascript:|<|#/);
  assert.equal(safeHttpUrl("javascript:alert(1)"), null);
  assert.equal(safeHttpUrl("https://reliefweb.int/job/1"), "https://reliefweb.int/job/1");

  const now = new Date();
  const closing = new Date(now.getTime() + 20 * 86_400_000);
  closing.setMilliseconds(0);
  const past = new Date(now.getTime() - 2 * 86_400_000);
  past.setMilliseconds(0);
  const created = new Date(now.getTime() - 5 * 86_400_000);
  created.setMilliseconds(0);

  const tombouctou = mapReliefWebJob(
    reliefJob(
      { id: 1 },
      {
        title: "Infirmier à Tombouctou",
        status: "published",
        country: [{ name: "Mali", iso3: "MLI", primary: true }],
        city: [{ name: "Timbuktu" }],
        source: [{ name: "Croix-Rouge" }],
        type: [{ name: "Job" }],
        theme: [{ name: "Health" }],
        body: "Poste d'infirmier à Tombouctou pour un centre de santé pendant six mois.",
        date: { created: created.toISOString(), closing: closing.toISOString() },
      },
    ),
    now,
  );
  assert.equal(tombouctou?.city, "Tombouctou");
  assert.equal(tombouctou?.country, "mali");
  assert.equal(tombouctou?.contractType, "cdd");
  assert.equal(tombouctou?.sector, "sante");

  const previousAppname = process.env.RELIEFWEB_APPNAME;
  process.env.RELIEFWEB_APPNAME = "check-emploisahel";
  const previousFetch = globalThis.fetch;
  try {
    const reliefBefore = await prisma.job.count({ where: { source: "reliefweb" } });
    await assert.rejects(
      () => importReliefWebJobs({ fetchImpl: async () => Response.json({ error: { message: "You are not using an approved appname" } }, { status: 403 }) }),
      (error: unknown) => {
        assert.ok(error instanceof ReliefWebError);
        assert.equal(error.needsApproval, true);
        assert.equal(error.status, 403);
        assert.match(error.message, /RELIEFWEB_APPNAME/);
        assert.match(error.message, /pré-approuvé/);
        return true;
      },
    );
    assert.equal(await prisma.job.count({ where: { source: "reliefweb" } }), reliefBefore);

    const titleMali = "Coordinateur reliefwebcheck Bamako";
    const titleBurkina = "Stage reliefwebcheck Bobo";
    const titleNiger = "Enseignant reliefwebcheck Niamey";
    const jobs = [
      reliefJob(
        { id: 990000000001 },
        {
          title: titleMali,
          status: "published",
          url: "https://reliefweb.int/job/990000000001",
          date: { created: created.toISOString(), closing: closing.toISOString() },
          country: [
            { name: "Mali", iso3: "MLI", primary: true },
            { name: "Niger", iso3: "NER", primary: false },
          ],
          city: [{ name: "Niamey" }, { name: "Bamako" }],
          source: [{ name: "World Health Organization", shortname: "OMS" }],
          type: [{ name: "Consultancy" }],
          theme: [{ name: "Health" }],
          career_categories: [{ name: "Program/Project Management" }],
          experience: [{ name: "3-4 years" }],
          body: "<p>Nous recrutons à Bamako pour un poste de coordination santé.</p><script>alert('xss')</script><p>Voir <a href=\"javascript:alert(1)\">ici</a> et <a href=\"https://reliefweb.int/job/990000000001\">l'annonce</a>.</p>",
        },
      ),
      reliefJob(
        { id: 990000000002 },
        {
          title: titleBurkina,
          status: "published",
          date: { created: created.toISOString(), closing: closing.toISOString() },
          country: [{ name: "Burkina Faso", iso3: "BFA", primary: true }],
          city: [{ name: "Bobo Dioulasso" }],
          source: [{ name: "Solidarités International" }],
          type: [{ name: "Internship" }],
          theme: [{ name: "Logistics and Telecommunications" }],
          body: "Stage de logistique à Bobo-Dioulasso pour appuyer l'entrepôt humanitaire pendant trois mois.",
        },
      ),
      reliefJob(
        { id: 990000000003 },
        {
          title: titleNiger,
          status: "published",
          url: "https://evil.example/phish",
          date: { created: created.toISOString() },
          country: [{ name: "Niger", iso3: "NER", primary: true }],
          city: [{ name: "Niamey" }],
          source: [{ name: "ONG Education Test" }],
          type: [{ name: "Job" }],
          theme: [{ name: "Education" }],
          body: "Enseignement du français et des mathématiques dans une école de Niamey, pour une année scolaire.",
        },
      ),
      reliefJob(
        { id: 990000000009 },
        {
          title: "Offre reliefwebcheck déjà close",
          status: "published",
          date: { created: created.toISOString(), closing: past.toISOString() },
          country: [{ name: "Mali", iso3: "MLI", primary: true }],
          city: [{ name: "Bamako" }],
          source: [{ name: "Close" }],
          type: [{ name: "Job" }],
          body: "Cette offre est déjà fermée et ne doit pas être importée dans EmploiSahel.",
        },
      ),
    ];

    const calls = { n: 0 };
    const fetchImpl: typeof fetch = async (input, init) => {
      calls.n += 1;
      const url = String(input);
      assert.match(url, /https:\/\/api\.reliefweb\.int\/v2\/jobs\?appname=check-emploisahel/);
      const body = JSON.parse(String(init?.body));
      assert.deepEqual(body.filter.conditions[0].value, ["MLI", "BFA", "NER"]);
      assert.equal(body.filter.conditions[1].value, "published");
      const offset = Number(body.offset || 0);
      const limit = Number(body.limit || 100);
      const slice = jobs.slice(offset, offset + limit);
      return Response.json({ totalCount: jobs.length, count: slice.length, data: slice });
    };
    globalThis.fetch = fetchImpl;

    const { POST } = await import("../app/api/cron/import-reliefweb/route");
    const secret = process.env.CRON_SECRET || "";
    assert.ok(secret);
    const denied = await POST(new Request("http://localhost/api/cron/import-reliefweb", { method: "POST" }));
    assert.equal(denied.status, 401);
    assert.equal(calls.n, 0);
    const wrong = await POST(
      new Request("http://localhost/api/cron/import-reliefweb", {
        method: "POST",
        headers: { authorization: "Bearer pas-le-secret" },
      }),
    );
    assert.equal(wrong.status, 401);

    globalThis.fetch = async () => Response.json({ error: { message: "You are not using an approved appname" } }, { status: 403 });
    const blocked = await POST(
      new Request("http://localhost/api/cron/import-reliefweb", {
        method: "POST",
        headers: { authorization: `Bearer ${secret}` },
      }),
    );
    assert.equal(blocked.status, 502);
    const blockedBody = (await blocked.json()) as { needsApproval: boolean; created: number; message: string };
    assert.equal(blockedBody.needsApproval, true);
    assert.equal(blockedBody.created, 0);
    assert.match(blockedBody.message, /appname/);

    globalThis.fetch = fetchImpl;
    const imported = await POST(
      new Request("http://localhost/api/cron/import-reliefweb", {
        method: "POST",
        headers: { authorization: `Bearer ${secret}` },
      }),
    );
    assert.equal(imported.status, 200);
    const first = (await imported.json()) as { fetched: number; created: number; skipped: number };
    assert.deepEqual(first, { fetched: 4, created: 3, skipped: 1 });

    const mali = await prisma.job.findUnique({ where: { sourceKey: "reliefweb:990000000001" } });
    const burkina = await prisma.job.findUnique({ where: { sourceKey: "reliefweb:990000000002" } });
    const niger = await prisma.job.findUnique({ where: { sourceKey: "reliefweb:990000000003" } });
    assert.ok(mali && burkina && niger);
    assert.equal(mali.status, "pending");
    assert.equal(mali.company, "OMS");
    assert.equal(mali.country, "mali");
    assert.equal(mali.city, "Bamako");
    assert.equal(mali.contractType, "consultance");
    assert.equal(mali.sector, "sante");
    assert.equal(mali.applyMode, "external");
    assert.equal(mali.contactEmail, null);
    assert.equal(mali.sourceUrl, "https://reliefweb.int/job/990000000001");
    assert.match(mali.applyInstructions, /Source : ReliefWeb/);
    assert.match(mali.applyInstructions, /https:\/\/reliefweb\.int\/job\/990000000001/);
    assert.match(mali.description, /Bamako/);
    assert.doesNotMatch(mali.description, /<|script|javascript:|alert/i);
    assert.equal(burkina.city, "Bobo-Dioulasso");
    assert.equal(burkina.country, "burkina");
    assert.equal(burkina.contractType, "stage");
    assert.equal(burkina.sector, "transport");
    assert.equal(burkina.sourceUrl, "https://reliefweb.int/node/990000000002");
    assert.equal(niger.country, "niger");
    assert.equal(niger.city, "Niamey");
    assert.equal(niger.contractType, "cdd");
    assert.equal(niger.sector, "education");
    assert.equal(niger.sourceUrl, "https://reliefweb.int/node/990000000003");
    assert.equal(await prisma.job.findUnique({ where: { sourceKey: "reliefweb:990000000009" } }), null);
    assert.equal((await listing({ q: "reliefwebcheck" })).total, 0);

    const employer = await prisma.employerProfile.findFirst({
      where: { account: { email: RELIEFWEB_EMPLOYER_EMAIL } },
      include: { account: true },
    });
    assert.equal(employer?.name, "Offres ReliefWeb");
    assert.equal(mali.employerId, employer?.id);
    assert.notEqual(mali.company, employer?.name);
    assert.equal(employer?.account.passwordHash, "disabled");
    assert.equal(employer?.account.emailVerifiedAt, null);
    await assert.rejects(() => loginAccount(RELIEFWEB_EMPLOYER_EMAIL, "motdepasse-demo", `rw-login-${stamp}`));
    await requestPasswordReset(RELIEFWEB_EMPLOYER_EMAIL, `rw-reset-${stamp}`);
    const system = await prisma.account.findUnique({ where: { email: RELIEFWEB_EMPLOYER_EMAIL } });
    assert.equal(system?.resetTokenHash, null);
    assert.equal(system?.passwordHash, "disabled");

    const again = await importReliefWebJobs({ fetchImpl, now });
    assert.deepEqual(again, { fetched: 4, created: 0, skipped: 4 });

    const reliefDeadline = mali.expiresAt.getTime();
    await moderateJob(adminId, mali.id, "approved", "Contrôle import ReliefWeb : publication.");
    const reliefPublished = await prisma.job.findUnique({ where: { id: mali.id } });
    assert.equal(reliefPublished?.expiresAt.getTime(), reliefDeadline);
    await moderateJob(adminId, burkina.id, "rejected", "Contrôle import ReliefWeb : refus.");
    jobs[0] = reliefJob({ id: 990000000001 }, { ...(jobs[0] as { fields: Record<string, unknown> }).fields, title: "Titre approuvé qui ne doit pas être écrasé" });
    jobs[1] = reliefJob({ id: 990000000002 }, { ...(jobs[1] as { fields: Record<string, unknown> }).fields, title: "Titre refusé qui ne doit pas revenir en attente" });
    jobs[2] = reliefJob({ id: 990000000003 }, { ...(jobs[2] as { fields: Record<string, unknown> }).fields, title: "Titre en attente qui ne doit pas changer" });

    const third = await importReliefWebJobs({ fetchImpl, now });
    assert.equal(third.created, 0);
    assert.equal(third.skipped, 4);
    const after = await prisma.job.findMany({
      where: { sourceKey: { in: ["reliefweb:990000000001", "reliefweb:990000000002", "reliefweb:990000000003"] } },
    });
    const byKey = new Map(after.map((job) => [job.sourceKey, job]));
    assert.equal(byKey.get("reliefweb:990000000001")?.status, "approved");
    assert.equal(byKey.get("reliefweb:990000000001")?.title, titleMali);
    assert.equal(byKey.get("reliefweb:990000000002")?.status, "rejected");
    assert.equal(byKey.get("reliefweb:990000000002")?.title, titleBurkina);
    assert.equal(byKey.get("reliefweb:990000000003")?.status, "pending");
    assert.equal(byKey.get("reliefweb:990000000003")?.title, titleNiger);
    assert.equal((await listing({ q: "reliefwebcheck bamako" })).total, 1);
    assert.equal(await getPublicJob("reliefweb-990000000002"), null);
    const publicJob = await getPublicJob("reliefweb-990000000001");
    assert.ok(publicJob);
    assert.match(publicJob.applyInstructions, /Source : ReliefWeb/);
    const full = await prisma.job.findUnique({
      where: { id: mali.id },
      include: { employer: { include: { account: true } } },
    });
    assert.ok(full?.employer);
    await assert.rejects(() => applyToJob(candidate, full, new FormData(), `rw-apply-${stamp}`));

    console.log(`ReliefWeb : fetched ${first.fetched}, created ${first.created}, puis second passage created ${again.created}`);

    await prisma.job.create({
      data: {
        id: "reliefweb-keep-check",
        slug: "reliefweb-keep-check",
        source: "reliefweb",
        sourceKey: reliefCheckSentinel,
        sourceUrl: "https://reliefweb.int/node/keep-check",
        title: "Offre ReliefWeb conservée",
        company: "Organisation conservée",
        country: "niger",
        city: "Niamey",
        sector: "ong",
        contractType: "cdd",
        description: "Offre déjà importée, hors jeu de contrôle, qui doit survivre au nettoyage.",
        requirements: "Ne pas effacer cette offre.",
        applyMode: "external",
        applyInstructions: "Source : ReliefWeb\nhttps://reliefweb.int/node/keep-check",
        status: "approved",
        searchBlob: "offre reliefweb conservee",
        postedAt: now,
        expiresAt: closing,
      },
    });
    await deleteReliefWebFixtures();
    assert.ok(await prisma.job.findUnique({ where: { sourceKey: reliefCheckSentinel } }));
    assert.equal(await prisma.job.findUnique({ where: { sourceKey: "reliefweb:990000000001" } }), null);
  } finally {
    if (previousAppname === undefined) delete process.env.RELIEFWEB_APPNAME;
    else process.env.RELIEFWEB_APPNAME = previousAppname;
    globalThis.fetch = previousFetch;
    await deleteReliefWebFixtures();
    await deleteReliefWebCheckSentinel();
  }
}

async function main() {
  resetRateLimits();
  writeFileSync("data/mail.log", "");
  await deleteReliefWebFixtures();
  await deleteReliefWebCheckSentinel();
  await deleteUnjobsFixtures();
  await deleteUnjobsCheckSentinel();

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

  assert.ok(candidate.candidate);
  await checkReliefWeb(admin.id, { ...candidate.candidate, account: candidate });
  await checkUnjobs(admin.id, { ...candidate.candidate, account: candidate });

  console.log("Contrôles v1 : recherche, vérification, modération, candidature, alerte, import ReliefWeb, import UNjobs : ok");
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
    await deleteReliefWebFixtures();
    await deleteReliefWebCheckSentinel();
    await deleteUnjobsFixtures();
    await deleteUnjobsCheckSentinel();
    await prisma.account.deleteMany({ where: { email: { in: [employerEmail, candidateEmail] } } });
    await prisma.$disconnect();
  })
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
