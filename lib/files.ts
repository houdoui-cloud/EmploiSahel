import { prisma } from "@/lib/db";
import { getAccount } from "@/lib/session";
import { contentTypeFor, readStored } from "@/lib/storage";

function disposition(filename: string, inline = false) {
  const safe = filename.replace(/[^\w.\- ]+/g, "_") || "fichier";
  return `${inline ? "inline" : "attachment"}; filename="${safe}"`;
}

export async function fileResponse(key: string, filename: string, inline = false) {
  const bytes = await readStored(key);
  return new Response(bytes, {
    headers: {
      "Content-Type": contentTypeFor(key),
      "Content-Disposition": disposition(filename, inline),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function canReadProfileCv(candidateId: string) {
  const account = await getAccount();
  if (!account) return false;
  if (account.role === "admin" || account.role === "moderator") return true;
  return account.candidate?.id === candidateId;
}

export async function canReadApplication(applicationId: string) {
  const application = await prisma.application.findUnique({
    where: { id: applicationId },
    include: { job: true, candidate: true },
  });
  if (!application) return null;
  const account = await getAccount();
  if (!account) return null;
  const staff = account.role === "admin" || account.role === "moderator";
  const owner = account.candidate?.id === application.candidateId;
  const employer = account.employer?.id === application.job.employerId;
  if (!staff && !owner && !employer) return null;
  return application;
}
