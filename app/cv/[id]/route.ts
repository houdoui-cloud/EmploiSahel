import { prisma } from "@/lib/db";
import { canReadProfileCv, fileResponse } from "@/lib/files";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const profile = await prisma.candidateProfile.findUnique({ where: { id: (await context.params).id } });
  if (!profile?.cvKey || !(await canReadProfileCv(profile.id))) return new Response("Non autorisé", { status: 403 });
  return fileResponse(profile.cvKey, profile.cvFileName || "cv");
}
