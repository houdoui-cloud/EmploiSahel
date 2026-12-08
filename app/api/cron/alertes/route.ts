import { runAlerts } from "@/lib/alerts";

export const dynamic = "force-dynamic";

function allowed(request: Request) {
  const secret = process.env.CRON_SECRET || "";
  return Boolean(secret) && request.headers.get("authorization") === `Bearer ${secret}`;
}

export async function POST(request: Request) {
  if (!allowed(request)) return Response.json({ error: "non autorisé" }, { status: 401 });
  const result = await runAlerts();
  return Response.json(result);
}
