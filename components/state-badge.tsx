import { fr } from "@/lib/i18n/fr";
import { jobState, type JobState } from "@/lib/jobs";

export function JobStateBadge({
  job,
}: {
  job: { status: string; expiresAt: Date; closedAt: Date | null };
}) {
  const state = jobState(job);
  return <span className={`badge status-${state}`}>{fr.jobState[state]}</span>;
}

export function ApplicationBadge({ status }: { status: string }) {
  const key = (status in fr.applicationState ? status : "received") as keyof typeof fr.applicationState;
  return <span className={`badge status-${status}`}>{fr.applicationState[key]}</span>;
}

export function stateLabel(state: JobState) {
  return fr.jobState[state];
}
