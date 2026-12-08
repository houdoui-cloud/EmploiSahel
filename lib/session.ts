import { cookies } from "next/headers";
import { prisma } from "@/lib/db";
import { sign, unsign } from "@/lib/password";

const sessionCookie = "es_session";

function secret() {
  return process.env.SESSION_SECRET || "";
}

function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  };
}

export async function setSession(accountId: string) {
  const jar = await cookies();
  jar.set(sessionCookie, sign(accountId, secret()), cookieOptions());
}

export async function clearSession() {
  const jar = await cookies();
  jar.delete(sessionCookie);
}

export async function getSessionId() {
  const jar = await cookies();
  return unsign(jar.get(sessionCookie)?.value, secret());
}

export async function getAccount() {
  const id = await getSessionId();
  if (!id) return null;
  return prisma.account.findUnique({
    where: { id },
    include: { candidate: true, employer: true },
  });
}

export async function getLocale() {
  const jar = await cookies();
  return jar.get("es_langue")?.value || "fr";
}
