import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  isWorkerAuthorized,
  runCampaignWorker,
} from "@/lib/campaign-sender.server";

// Sends every email that is due. Call it every minute from a scheduler
// (see scripts/send-worker.mjs for local use). Protected by CRON_SECRET.
const BUDGET_MS = 50_000;

export const Route = createFileRoute("/api/cron/send")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const secret = process.env.CRON_SECRET;
        if (!secret) {
          return Response.json(
            { error: "CRON_SECRET is not set on the server." },
            { status: 500 },
          );
        }
        if (!isWorkerAuthorized(request.headers.get("authorization"), secret)) {
          return Response.json({ error: "Unauthorized" }, { status: 401 });
        }
        try {
          const stats = await runCampaignWorker(supabaseAdmin, BUDGET_MS);
          return Response.json({ ok: true, ...stats });
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          console.error("[cron/send]", message);
          return Response.json({ error: message }, { status: 500 });
        }
      },
    },
  },
});
