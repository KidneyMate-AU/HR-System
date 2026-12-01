// Netlify Scheduled Function: calls the app's one scheduler endpoint every 5 minutes (UTC cron).
// URL is the site's main address, set by Netlify; CRON_SECRET must be scoped to Functions.
export default async function cronTick() {
  const res = await fetch(`${process.env.URL}/api/cron/tick`, {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
  });
  console.log("cron tick", res.status, await res.text());
}

export const config = { schedule: "*/5 * * * *" };
