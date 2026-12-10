import { createHash, randomBytes } from "crypto";
import { Prisma } from "@prisma/client";
import { cityInCountry, countryByCode, sectorByCode } from "@/lib/catalog";
import { prisma } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { InputError } from "@/lib/errors";
import { fileField, isEmail, textField } from "@/lib/form";
import { hashPassword, verifyPassword } from "@/lib/password";
import { rateLimit } from "@/lib/rate-limit";
import { siteUrl } from "@/lib/site";
import { storeCv, storeLogo } from "@/lib/storage";
import { cleanLine, cleanText, fold } from "@/lib/text";

const verifyMs = 1000 * 60 * 60 * 48;
const resetMs = 1000 * 60 * 60 * 2;

function tokenPair() {
  const token = randomBytes(32).toString("base64url");
  const hash = createHash("sha256").update(token).digest("hex");
  return { token, hash };
}

async function uniqueCompanySlug(name: string) {
  const base = fold(name).replace(/ /g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "entreprise";
  let slug = base;
  let n = 2;
  while (await prisma.employerProfile.findUnique({ where: { slug } })) slug = `${base}-${n++}`;
  return slug;
}

async function sendVerification(account: { id: string; email: string }) {
  const { token, hash } = tokenPair();
  await prisma.account.update({
    where: { id: account.id },
    data: { verifyTokenHash: hash, verifyExpiresAt: new Date(Date.now() + verifyMs) },
  });
  const url = `${siteUrl()}/verifier?token=${token}`;
  await sendEmail({
    to: account.email,
    subject: "Confirmez votre adresse EmploiSahel",
    text: `Bonjour,\n\nConfirmez votre adresse pour publier une offre ou postuler :\n${url}\n\nCe lien expire dans 48 heures.\n`,
  });
}

function uniqueEmail(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new InputError("email");
  throw error;
}

export async function registerCandidate(formData: FormData, ip = "local") {
  rateLimit(`signup-ip:${ip}`, 12, 60 * 60_000);
  const fullName = cleanLine(textField(formData, "nom"), 80);
  const email = cleanLine(textField(formData, "email"), 160).toLowerCase();
  const phone = cleanLine(textField(formData, "telephone"), 40);
  const country = textField(formData, "pays");
  const city = textField(formData, "ville");
  const headline = cleanLine(textField(formData, "metier"), 120);
  const bio = cleanText(textField(formData, "presentation"), 1000);
  const password = textField(formData, "motdepasse");
  rateLimit(`signup:${email}`, 5, 60 * 60_000);
  if (fullName.length < 2 || phone.length < 6 || headline.length < 2 || password.length < 8 || password.length > 72 || !isEmail(email)) {
    throw new InputError("champs");
  }
  if (!countryByCode(country)) throw new InputError("catalogue");
  if (!cityInCountry(city, country)) throw new InputError("ville");
  const cv = fileField(formData, "cv");
  const stored = cv ? await storeCv(cv) : null;
  try {
    const account = await prisma.account.create({
      data: {
        email,
        passwordHash: hashPassword(password),
        role: "candidate",
        candidate: {
          create: {
            fullName,
            phone,
            country,
            city,
            headline,
            bio,
            cvKey: stored?.key,
            cvFileName: stored?.filename,
          },
        },
      },
      include: { candidate: true },
    });
    await sendVerification(account);
    return account;
  } catch (error) {
    uniqueEmail(error);
  }
}

export async function registerEmployer(formData: FormData, ip = "local") {
  rateLimit(`signup-ip:${ip}`, 12, 60 * 60_000);
  const name = cleanLine(textField(formData, "nom"), 120);
  const email = cleanLine(textField(formData, "email"), 160).toLowerCase();
  const password = textField(formData, "motdepasse");
  const sector = textField(formData, "secteur");
  const country = textField(formData, "pays");
  const city = textField(formData, "ville");
  const description = cleanText(textField(formData, "description"), 3000);
  const contactEmail = cleanLine(textField(formData, "contact") || email, 160).toLowerCase();
  const contactPhone = cleanLine(textField(formData, "telephone"), 40);
  rateLimit(`signup:${email}`, 5, 60 * 60_000);
  if (name.length < 2 || description.length < 20 || password.length < 8 || password.length > 72) throw new InputError("champs");
  if (!isEmail(email) || !isEmail(contactEmail)) throw new InputError("champs");
  if (!sectorByCode(sector) || !countryByCode(country) || !cityInCountry(city, country)) throw new InputError("catalogue");
  if (contactPhone && contactPhone.length < 6) throw new InputError("champs");
  const logo = fileField(formData, "logo");
  const stored = logo ? await storeLogo(logo) : null;
  try {
    const account = await prisma.account.create({
      data: {
        email,
        passwordHash: hashPassword(password),
        role: "employer",
        employer: {
          create: {
            name,
            slug: await uniqueCompanySlug(name),
            sector,
            country,
            city,
            description,
            contactEmail,
            contactPhone: contactPhone || null,
            logoKey: stored?.key,
            logoFileName: stored?.filename,
          },
        },
      },
      include: { employer: true },
    });
    await sendVerification(account);
    return account;
  } catch (error) {
    uniqueEmail(error);
  }
}

export async function loginAccount(emailRaw: string, password: string, ip = "local") {
  const email = cleanLine(emailRaw, 160).toLowerCase();
  rateLimit(`login:${email}`, 8, 15 * 60_000);
  rateLimit(`login-ip:${ip}`, 30, 15 * 60_000);
  const account = await prisma.account.findUnique({ where: { email }, include: { candidate: true, employer: true } });
  if (!account || !verifyPassword(password, account.passwordHash)) throw new InputError("auth");
  return account;
}

export async function verifyEmail(token: string) {
  const hash = createHash("sha256").update(token).digest("hex");
  const account = await prisma.account.findFirst({ where: { verifyTokenHash: hash } });
  if (!account || !account.verifyExpiresAt || account.verifyExpiresAt.getTime() < Date.now()) throw new InputError("verifie");
  return prisma.account.update({
    where: { id: account.id },
    data: { emailVerifiedAt: new Date(), verifyTokenHash: null, verifyExpiresAt: null },
  });
}

export async function resendVerification(accountId: string) {
  const account = await prisma.account.findUnique({ where: { id: accountId } });
  if (!account) throw new InputError("session");
  if (account.emailVerifiedAt) return account;
  await sendVerification(account);
  return account;
}

export async function requestPasswordReset(emailRaw: string, ip = "local") {
  const email = cleanLine(emailRaw, 160).toLowerCase();
  rateLimit(`reset:${email || ip}`, 5, 60 * 60_000);
  const account = email ? await prisma.account.findUnique({ where: { email } }) : null;
  // Comptes système (mot de passe inutilisable) : pas de lien de réinitialisation.
  if (!account || !account.passwordHash.startsWith("scrypt$")) return;
  const { token, hash } = tokenPair();
  await prisma.account.update({
    where: { id: account.id },
    data: { resetTokenHash: hash, resetExpiresAt: new Date(Date.now() + resetMs) },
  });
  const url = `${siteUrl()}/mot-de-passe?token=${token}`;
  await sendEmail({
    to: account.email,
    subject: "Réinitialiser votre mot de passe EmploiSahel",
    text: `Bonjour,\n\nChoisissez un nouveau mot de passe :\n${url}\n\nCe lien expire dans 2 heures. Si vous n'êtes pas à l'origine de cette demande, ignorez ce message.\n`,
  });
}

export async function resetPassword(token: string, password: string) {
  if (password.length < 8 || password.length > 72) throw new InputError("champs");
  const hash = createHash("sha256").update(token).digest("hex");
  const account = await prisma.account.findFirst({ where: { resetTokenHash: hash } });
  if (!account || !account.resetExpiresAt || account.resetExpiresAt.getTime() < Date.now()) throw new InputError("verifie");
  return prisma.account.update({
    where: { id: account.id },
    data: { passwordHash: hashPassword(password), resetTokenHash: null, resetExpiresAt: null },
  });
}

export async function updateCandidate(accountId: string, formData: FormData) {
  const profile = await prisma.candidateProfile.findUnique({ where: { accountId } });
  if (!profile) throw new InputError("session");
  const fullName = cleanLine(textField(formData, "nom"), 80);
  const email = cleanLine(textField(formData, "email"), 160).toLowerCase();
  const phone = cleanLine(textField(formData, "telephone"), 40);
  const country = textField(formData, "pays");
  const city = textField(formData, "ville");
  const headline = cleanLine(textField(formData, "metier"), 120);
  const bio = cleanText(textField(formData, "presentation"), 1000);
  if (fullName.length < 2 || phone.length < 6 || headline.length < 2 || !isEmail(email)) throw new InputError("champs");
  if (!countryByCode(country) || !cityInCountry(city, country)) throw new InputError("ville");
  const cv = fileField(formData, "cv");
  const stored = cv ? await storeCv(cv) : null;
  const account = await prisma.account.findUnique({ where: { id: accountId } });
  try {
    return await prisma.candidateProfile.update({
      where: { id: profile.id },
      data: {
        fullName,
        phone,
        country,
        city,
        headline,
        bio,
        ...(stored ? { cvKey: stored.key, cvFileName: stored.filename } : {}),
        account: {
          update: {
            email,
            ...(account && account.email !== email ? { emailVerifiedAt: null } : {}),
          },
        },
      },
    });
  } catch (error) {
    uniqueEmail(error);
  }
}

export async function updateEmployer(accountId: string, formData: FormData) {
  const profile = await prisma.employerProfile.findUnique({ where: { accountId } });
  if (!profile) throw new InputError("session");
  const name = cleanLine(textField(formData, "nom"), 120);
  const sector = textField(formData, "secteur");
  const country = textField(formData, "pays");
  const city = textField(formData, "ville");
  const description = cleanText(textField(formData, "description"), 3000);
  const contactEmail = cleanLine(textField(formData, "contact"), 160).toLowerCase();
  const contactPhone = cleanLine(textField(formData, "telephone"), 40);
  if (name.length < 2 || description.length < 20 || !isEmail(contactEmail)) throw new InputError("champs");
  if (!sectorByCode(sector) || !countryByCode(country) || !cityInCountry(city, country)) throw new InputError("catalogue");
  const logo = fileField(formData, "logo");
  const stored = logo ? await storeLogo(logo) : null;
  return prisma.employerProfile.update({
    where: { id: profile.id },
    data: {
      name,
      sector,
      country,
      city,
      description,
      contactEmail,
      contactPhone: contactPhone || null,
      ...(stored ? { logoKey: stored.key, logoFileName: stored.filename } : {}),
    },
  });
}

export async function createStaffAccount(emailRaw: string, password: string, role: "moderator" | "admin") {
  const email = cleanLine(emailRaw, 160).toLowerCase();
  if (!isEmail(email) || password.length < 8) throw new InputError("champs");
  try {
    return await prisma.account.create({
      data: {
        email,
        passwordHash: hashPassword(password),
        role,
        emailVerifiedAt: new Date(),
      },
    });
  } catch (error) {
    uniqueEmail(error);
  }
}
