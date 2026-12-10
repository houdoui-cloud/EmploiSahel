import type { Job } from "@prisma/client";
import { contractLabel, countryName, sectorLabel } from "@/lib/catalog";
import { postedLabel } from "@/lib/text";

export function JobCard({ job }: { job: Job }) {
  return (
    <a className="job-card" href={`/offres/${job.slug}`}>
      <span className="badges">
        <span className={`badge contract-${job.contractType}`}>{contractLabel(job.contractType)}</span>
        <span className="badge quiet">{sectorLabel(job.sector)}</span>
        {job.source === "reliefweb" ? <span className="badge quiet">ReliefWeb</span> : null}
      </span>
      <span className="job-title">{job.title}</span>
      <span className="job-company">{job.company}</span>
      <span className="job-meta">
        {job.city}, {countryName(job.country)}
        {job.salary ? ` · ${job.salary}` : ""}
      </span>
      <span className="job-date">{postedLabel(job.postedAt)}</span>
    </a>
  );
}
