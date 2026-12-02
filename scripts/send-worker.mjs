// Local sending worker. Calls the app's cron endpoint every minute, which sends
// whatever emails are due. Run next to the dev server:
//   npm run dev        (terminal 1)
//   npm run worker     (terminal 2)
// Uses APP_URL (default http://localhost:8080) and CRON_SECRET from .env.

const url = `${process.env.APP_URL ?? "http://localhost:8080"}/api/cron/send`;
const secret = process.env.CRON_SECRET;
if (!secret) {
  console.error("CRON_SECRET is missing. Add it to .env first.");
  process.exit(1);
}

async function tick() {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}` },
      signal: AbortSignal.timeout(90_000),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok)
      console.error(new Date().toISOString(), res.status, body.error ?? "");
    else
      console.log(
        new Date().toISOString(),
        `sent=${body.sent} failed=${body.failed} campaigns=${body.campaignsTouched}`,
        body.errors?.length ? `errors=${body.errors.length}` : "",
      );
  } catch (err) {
    console.error(new Date().toISOString(), "worker call failed:", err.message);
  }
}

console.log(`Sending worker started → ${url}`);
await tick();
setInterval(tick, 60_000);
