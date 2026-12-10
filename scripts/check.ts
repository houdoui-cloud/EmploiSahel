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
import { analyzeUnjobsPaste, mapUnjobsOffer, saveManualUnjobsOffer, UNJOBS_EMPLOYER_EMAIL } from "../lib/unjobs";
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

const unjobsFixtureKeys = ["unjobs:fixture-plan", "unjobs:fixture-unhcr", "unjobs:fixture-crs", "unjobs:fixture-expiree"];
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
  const calls = { n: 0 };
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    calls.n += 1;
    throw new Error("unjobs ne doit pas être contacté");
  };
  const now = new Date("2026-12-10T12:00:00Z");
  try {
    assert.throws(() => analyzeUnjobsPaste("http://unjobs.org/vacancies/fixture-plan", "texte"), (error: unknown) => error instanceof InputError && error.code === "lien");
    assert.equal(calls.n, 0);

    const plan = analyzeUnjobsPaste("https://unjobs.org/vacancies/fixture-plan", unjobsHtml("texte-plan-niamey.txt"));
    assert.equal(plan.usable, true);
    assert.equal(plan.title, "SDSR, Gender and Inclusion Specialist, Niamey");
    assert.equal(plan.company, "Plan International");
    assert.equal(plan.country, "niger");
    assert.equal(plan.city, "Niamey");
    assert.equal(plan.contractType, "cdd");
    assert.equal(plan.closing, "");
    assert.ok(plan.description.length <= 480);
    assert.match(plan.description, /Plan International est une organisation/);
    assert.doesNotMatch(plan.description, /PHRASE_FIN_PLAN/);

    const unhcr = analyzeUnjobsPaste("https://unjobs.org/vacancies/fixture-unhcr", unjobsHtml("texte-unhcr-bamako.txt"));
    assert.equal(unhcr.country, "mali");
    assert.equal(unhcr.city, "Bamako");
    assert.equal(unhcr.contractType, "benevolat");
    assert.match(unhcr.company, /UNHCR/);
    assert.doesNotMatch(unhcr.description, /PHRASE_FIN_UNHCR/);
    assert.ok(unhcr.description.length <= 480);

    const crs = analyzeUnjobsPaste("https://unjobs.org/vacancies/fixture-crs", unjobsHtml("texte-crs-dori.txt"));
    assert.equal(crs.country, "burkina");
    assert.equal(crs.city, "Dori");
    assert.match(crs.company, /Catholic Relief Services/);
    assert.equal(crs.contractType, "cdd");
    assert.doesNotMatch(crs.description, /PHRASE_FIN_CRS/);

    const html = analyzeUnjobsPaste("https://unjobs.org/vacancies/fixture-html", unjobsHtml("live-vacancy-plan.html"));
    assert.equal(html.company, "Plan International");
    assert.equal(html.country, "niger");
    assert.equal(html.city, "Niamey");
    assert.match(html.title, /Niamey/);

    const empty = analyzeUnjobsPaste("https://unjobs.org/vacancies/fixture-vide", "bonjour");
    assert.equal(empty.usable, false);
    assert.equal(empty.url, "https://unjobs.org/vacancies/fixture-vide");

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
      now,
    );
    assert.equal(managed?.sector, "numerique");
    assert.equal(calls.n, 0);

    const pending = await saveManualUnjobsOffer({ ...plan, closing: "2099-03-15", publish: false }, now);
    assert.equal(pending.created, true);
    const row = await prisma.job.findUnique({ where: { sourceKey: "unjobs:fixture-plan" } });
    assert.ok(row);
    assert.equal(row.status, "pending");
    assert.equal(row.applyMode, "external");
    assert.equal(row.company, "Plan International");
    assert.equal(row.country, "niger");
    assert.equal(row.city, "Niamey");
    assert.equal(row.sourceUrl, "https://unjobs.org/vacancies/fixture-plan");
    assert.match(row.applyInstructions, /Source : UNjobs/);
    assert.match(row.applyInstructions, /https:\/\/unjobs\.org\/vacancies\/fixture-plan/);
    assert.ok(row.description.length <= 480);
    assert.doesNotMatch(row.description, /PHRASE_FIN_PLAN/);
    assert.equal(row.expiresAt.toISOString().slice(0, 10), "2099-03-15");
    assert.equal((await listing({ q: "gender and inclusion specialist" })).total, 0);

    const duplicate = await saveManualUnjobsOffer({ ...plan, title: "Autre titre qui ne doit pas être créé", publish: true }, now);
    assert.equal(duplicate.created, false);
    if (!duplicate.created) {
      assert.equal(duplicate.existing.slug, row.slug);
      assert.equal(duplicate.existing.title, row.title);
    }
    assert.equal(await prisma.job.count({ where: { sourceKey: "unjobs:fixture-plan" } }), 1);

    const employer = await prisma.employerProfile.findFirst({
      where: { account: { email: UNJOBS_EMPLOYER_EMAIL } },
      include: { account: true },
    });
    assert.equal(employer?.name, "Offres UNjobs");
    assert.equal(row.employerId, employer?.id);
    assert.equal(employer?.account.passwordHash, "disabled");
    await assert.rejects(() => loginAccount(UNJOBS_EMPLOYER_EMAIL, "motdepasse-demo", `uj-login-${stamp}`));

    const deadline = row.expiresAt.getTime();
    await moderateJob(adminId, row.id, "approved", "Contrôle collage UNjobs : la date source reste.");
    const published = await prisma.job.findUnique({ where: { id: row.id } });
    assert.equal(published?.status, "approved");
    assert.equal(published?.expiresAt.getTime(), deadline);
    assert.equal(published?.title, plan.title);

    await assert.rejects(
      () => saveManualUnjobsOffer({ ...crs, closing: "2020-01-01", publish: true }, now),
      (error: unknown) => error instanceof InputError && error.code === "expiree",
    );
    assert.equal(await prisma.job.findUnique({ where: { sourceKey: "unjobs:fixture-crs" } }), null);

    const direct = await saveManualUnjobsOffer({ ...unhcr, closing: "", publish: true }, now);
    assert.equal(direct.created, true);
    if (direct.created) {
      const full = await prisma.job.findUnique({
        where: { id: direct.id },
        include: { employer: { include: { account: true } } },
      });
      assert.equal(full?.status, "approved");
      assert.ok(full?.employer);
      assert.equal((await listing({ q: "assistant public information" })).total, 1);
      await assert.rejects(() => applyToJob(candidate, full, new FormData(), `uj-apply-${stamp}`));
    }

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
    assert.equal(await prisma.job.findUnique({ where: { sourceKey: "unjobs:fixture-plan" } }), null);
    assert.equal(await prisma.job.findUnique({ where: { sourceKey: "unjobs:fixture-unhcr" } }), null);
    console.log("UNjobs : collage Plan, UNHCR et CRS, sans requête vers le site");
  } finally {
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

  console.log("Contrôles v1 : recherche, vérification, modération, candidature, alerte, import ReliefWeb, collage UNjobs : ok");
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
