import { importUnjobsJobs } from "../lib/unjobs";

async function main() {
  const result = await importUnjobsJobs();
  console.log(JSON.stringify(result));
  if (result.fetched === 0 && result.errors.length > 0) process.exit(2);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
