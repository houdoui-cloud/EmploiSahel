import { importReliefWebJobs, ReliefWebError } from "../lib/reliefweb";

async function main() {
  try {
    const result = await importReliefWebJobs();
    console.log(JSON.stringify(result));
  } catch (error) {
    if (error instanceof ReliefWebError) {
      console.error(error.message);
      process.exit(2);
    }
    throw error;
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
