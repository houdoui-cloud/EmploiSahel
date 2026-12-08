import { prisma } from "@/lib/db";
import { fileResponse } from "@/lib/files";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const employer = await prisma.employerProfile.findUnique({ where: { id: (await context.params).id } });
  if (!employer?.logoKey) return new Response("Introuvable", { status: 404 });
  return fileResponse(employer.logoKey, employer.logoFileName || "logo", true);
}
