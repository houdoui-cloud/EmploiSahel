import { importUnjobsJobs } from "@/lib/unjobs";

export const dynamic = "force-dynamic";

function allowed(request: Request) {
  const secret = process.env.CRON_SECRET || "";
  return Boolean(secret) && request.headers.get("authorization") === `Bearer ${secret}`;
}

export async function POST(request: Request) {
  if (!allowed(request)) return Response.json({ error: "non autorisé" }, { status: 401 });
  const result = await importUnjobsJobs();
  if (result.fetched === 0 && result.errors.length > 0) {
    return Response.json(
      {
        error: "unjobs",
        message: result.errors[0],
        ...result,
      },
      { status: 502 },
    );
  }
  return Response.json(result);
}
