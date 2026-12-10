import { importReliefWebJobs, ReliefWebError } from "@/lib/reliefweb";

export const dynamic = "force-dynamic";

function allowed(request: Request) {
  const secret = process.env.CRON_SECRET || "";
  return Boolean(secret) && request.headers.get("authorization") === `Bearer ${secret}`;
}

export async function POST(request: Request) {
  if (!allowed(request)) return Response.json({ error: "non autorisé" }, { status: 401 });
  try {
    return Response.json(await importReliefWebJobs());
  } catch (error) {
    const relief = error instanceof ReliefWebError ? error : null;
    return Response.json(
      {
        error: "reliefweb",
        message: error instanceof Error ? error.message : "ReliefWeb indisponible",
        needsApproval: relief?.needsApproval ?? false,
        appname: relief?.appname ?? null,
        fetched: 0,
        created: 0,
        skipped: 0,
      },
      { status: 502 },
    );
  }
}
