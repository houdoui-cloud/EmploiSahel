import { runAlerts } from "../lib/alerts";

const result = await runAlerts();
console.log(JSON.stringify(result));
