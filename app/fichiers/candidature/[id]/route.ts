import { canReadApplication, fileResponse } from "@/lib/files";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const application = await canReadApplication((await context.params).id);
  if (!application) return new Response("Non autorisé", { status: 403 });
  return fileResponse(application.cvKey, application.cvFileName || "cv");
}
