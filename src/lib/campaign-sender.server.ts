// Server-side campaign sending. Runs without a browser: the cron route calls
// runCampaignWorker(), which sends every email that is due across all campaigns.
// Uses the service-role client, so it must only run on the server.
import { timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import {
  sendEmail,
  type EmailAttachment,
  type SmtpAccountRow,
} from "@/lib/email.server";
import { buildVars, renderTemplate } from "@/lib/template";

export type Db = SupabaseClient<Database>;

const DAY_MS = 24 * 60 * 60 * 1000;
const RETRY_LATER_MS = 15 * 60 * 1000; // daily limit reached: check again in 15 min
const LOCK_MS = 90 * 1000;
const ERROR_RETRY_MS = 60 * 1000;

// ---------- helpers ----------

const attachmentCache = new Map<
  string,
  { at: number; file: EmailAttachment }
>();

export async function loadAttachments(
  supabase: Db,
  ids: (string | null | undefined)[],
): Promise<EmailAttachment[]> {
  const unique = [...new Set(ids.filter(Boolean))] as string[];
  if (!unique.length) return [];
  const { data: rows, error } = await supabase
    .from("resumes")
    .select("id, name, storage_path, mime_type")
    .in("id", unique);
  if (error) throw new Error(error.message);
  const out: EmailAttachment[] = [];
  for (const row of rows ?? []) {
    const cached = attachmentCache.get(row.storage_path);
    if (cached && Date.now() - cached.at < 10 * 60 * 1000) {
      out.push(cached.file);
      continue;
    }
    const { data: blob, error: dlErr } = await supabase.storage
      .from("resumes")
      .download(row.storage_path);
    if (dlErr || !blob)
      throw new Error(
        `Could not load attachment "${row.name}": ${dlErr?.message ?? "missing file"}`,
      );
    const file = {
      filename: row.name,
      content: Buffer.from(await blob.arrayBuffer()),
      contentType: row.mime_type ?? undefined,
    };
    attachmentCache.set(row.storage_path, { at: Date.now(), file });
    out.push(file);
  }
  return out;
}

/** Emails sent per account in the last 24 hours (rolling window, like Gmail/Outlook limits). */
async function sentLast24h(supabase: Db, accountIds: string[]) {
  const counts = new Map<string, number>(accountIds.map((id) => [id, 0]));
  if (!accountIds.length) return counts;
  const { data, error } = await supabase
    .from("email_logs")
    .select("smtp_account_id")
    .eq("status", "sent")
    .in("smtp_account_id", accountIds)
    .gte("created_at", new Date(Date.now() - DAY_MS).toISOString())
    .limit(20000);
  if (error) throw new Error(error.message);
  for (const row of data ?? []) {
    if (row.smtp_account_id)
      counts.set(
        row.smtp_account_id,
        (counts.get(row.smtp_account_id) ?? 0) + 1,
      );
  }
  return counts;
}

function pickAccount(accounts: SmtpAccountRow[], counts: Map<string, number>) {
  const available = accounts.filter(
    (a) => (counts.get(a.id) ?? 0) < a.daily_limit,
  );
  if (!available.length) return { account: null, available };
  // Least-used first (by % of its own limit) so every mailbox warms up evenly.
  const sorted = [...available].sort(
    (a, b) =>
      (counts.get(a.id) ?? 0) / a.daily_limit -
        (counts.get(b.id) ?? 0) / b.daily_limit || Math.random() - 0.5,
  );
  return { account: sorted[0], available };
}

async function refreshCampaignCounts(supabase: Db, campaignId: string) {
  const count = async (
    status: Database["public"]["Enums"]["recipient_status"],
  ) => {
    const { count } = await supabase
      .from("campaign_recipients")
      .select("id", { count: "exact", head: true })
      .eq("campaign_id", campaignId)
      .eq("status", status);
    return count ?? 0;
  };
  const [sent, failed, pending, sending] = await Promise.all([
    count("sent"),
    count("failed"),
    count("pending"),
    count("sending"),
  ]);
  return { sent, failed, remaining: pending + sending };
}

// ---------- one email ----------

export type SendStepResult =
  | {
      state: "sent" | "failed" | "skipped";
      email: string;
      from?: string;
      error?: string;
      remaining: number;
      nextDelayMs: number;
    }
  | { state: "completed" | "paused"; remaining: number }
  | {
      state: "limit_reached";
      remaining: number;
      message: string;
      nextDelayMs: number;
    }
  | { state: "no_accounts"; remaining: number; message: string }
  | {
      state: "account_error";
      remaining: number;
      message: string;
      nextDelayMs: number;
    };

/** Sends (at most) one email for a campaign. Safe to call repeatedly. */
export async function sendOneForCampaign(
  supabase: Db,
  campaignId: string,
): Promise<SendStepResult> {
  const { data: campaign, error: cErr } = await supabase
    .from("campaigns")
    .select("*, templates(subject, body)")
    .eq("id", campaignId)
    .maybeSingle();
  if (cErr) throw new Error(cErr.message);
  if (!campaign) throw new Error("Campaign not found");
  if (campaign.status !== "sending") {
    const { remaining } = await refreshCampaignCounts(supabase, campaign.id);
    return { state: "paused", remaining };
  }

  const userId = campaign.user_id;
  const template = (
    campaign as unknown as {
      templates: { subject: string; body: string } | null;
    }
  ).templates;
  // Campaign-level message is the fallback. A contact's own email_subject / email_body
  // (from the CSV or Excel) take priority.
  const subjectTpl = campaign.subject ?? template?.subject ?? "";
  const bodyTpl = campaign.body ?? template?.body ?? "";

  let accountsQuery = supabase
    .from("smtp_accounts")
    .select("*")
    .eq("is_active", true);
  if (campaign.smtp_account_ids?.length)
    accountsQuery = accountsQuery.in("id", campaign.smtp_account_ids);
  const { data: accounts, error: aErr } = await accountsQuery;
  if (aErr) throw new Error(aErr.message);
  if (!accounts?.length) {
    await supabase
      .from("campaigns")
      .update({ status: "paused", next_send_at: null })
      .eq("id", campaign.id);
    const { remaining } = await refreshCampaignCounts(supabase, campaign.id);
    return {
      state: "no_accounts",
      remaining,
      message:
        "No active sender accounts for this campaign. Add or re-enable one under Sender accounts.",
    };
  }

  const counts = await sentLast24h(
    supabase,
    accounts.map((a) => a.id),
  );
  const { account: leastUsed, available } = pickAccount(accounts, counts);
  if (!leastUsed) {
    // Keep the campaign running; it will continue automatically when the 24h window frees up.
    const { remaining } = await refreshCampaignCounts(supabase, campaign.id);
    return {
      state: "limit_reached",
      remaining,
      message:
        "Daily limits reached on every sender account. Sending resumes automatically when the 24-hour window frees up.",
      nextDelayMs: RETRY_LATER_MS,
    };
  }

  const { data: next } = await supabase
    .from("campaign_recipients")
    .select("id")
    .eq("campaign_id", campaign.id)
    .eq("status", "pending")
    .order("created_at")
    .limit(1)
    .maybeSingle();
  if (!next) {
    const counts2 = await refreshCampaignCounts(supabase, campaign.id);
    if (counts2.remaining === 0) {
      await supabase
        .from("campaigns")
        .update({
          status: "completed",
          next_send_at: null,
          completed_at: new Date().toISOString(),
          sent_count: counts2.sent,
          failed_count: counts2.failed,
        })
        .eq("id", campaign.id);
      return { state: "completed", remaining: 0 };
    }
    return {
      state: "account_error",
      remaining: counts2.remaining,
      message: "Waiting for in-flight emails…",
      nextDelayMs: 3000,
    };
  }
  const { data: claimed } = await supabase
    .from("campaign_recipients")
    .update({ status: "sending" })
    .eq("id", next.id)
    .eq("status", "pending")
    .select("*")
    .maybeSingle();
  if (!claimed) {
    const { remaining } = await refreshCampaignCounts(supabase, campaign.id);
    return { state: "skipped", email: "", remaining, nextDelayMs: 500 };
  }

  // Prefer the account this contact was assigned to (auto-split), if it is still usable.
  const assigned = available.find((a) => a.id === claimed.smtp_account_id);
  const account = assigned ?? leastUsed;

  const delayMs = () => {
    const min = Math.max(0, campaign.min_delay_seconds) * 1000;
    const max =
      Math.max(campaign.min_delay_seconds, campaign.max_delay_seconds) * 1000;
    const base = min + Math.floor(Math.random() * (max - min + 1));
    // With N accounts we can go N× faster overall.
    return Math.round(base / Math.max(1, available.length));
  };

  const { data: blocked } = await supabase
    .from("suppressions")
    .select("id")
    .ilike("email", claimed.email)
    .limit(1);
  if (blocked?.length) {
    await supabase
      .from("campaign_recipients")
      .update({ status: "skipped", error_message: "On blocklist" })
      .eq("id", claimed.id);
    const c = await refreshCampaignCounts(supabase, campaign.id);
    return {
      state: "skipped",
      email: claimed.email,
      error: "On blocklist",
      remaining: c.remaining,
      nextDelayMs: 300,
    };
  }

  const vars = buildVars(claimed);
  const own = (claimed.custom_fields ?? {}) as Record<string, unknown>;
  const ownSubject =
    typeof own.email_subject === "string" ? own.email_subject.trim() : "";
  const ownBody =
    typeof own.email_body === "string" ? own.email_body.trim() : "";
  const finalSubjectTpl = ownSubject || subjectTpl;
  const finalBodyTpl = ownBody || bodyTpl;
  if (!finalSubjectTpl.trim() || !finalBodyTpl.trim()) {
    await supabase
      .from("campaign_recipients")
      .update({
        status: "failed",
        error_message: "No subject or message for this contact",
      })
      .eq("id", claimed.id);
    const c = await refreshCampaignCounts(supabase, campaign.id);
    return {
      state: "failed",
      email: claimed.email,
      error: "No subject or message for this contact",
      remaining: c.remaining,
      nextDelayMs: 300,
    };
  }
  const subject = renderTemplate(finalSubjectTpl, vars, claimed.email + ":s");
  const body = renderTemplate(finalBodyTpl, vars, claimed.email);
  const attachments = await loadAttachments(supabase, [
    campaign.resume_id,
    campaign.cover_letter_id,
  ]);

  const result = await sendEmail(account, {
    to: claimed.email,
    subject,
    body,
    attachments,
  });

  if (!result.ok && (result.kind === "auth" || result.kind === "rate_limit")) {
    // Not the contact's fault: put them back in the queue and rest this account.
    await supabase
      .from("campaign_recipients")
      .update({ status: "pending" })
      .eq("id", claimed.id);
    await supabase
      .from("smtp_accounts")
      .update({
        last_error: result.error,
        ...(result.kind === "auth" ? { is_active: false } : {}),
      })
      .eq("id", account.id);
    const { remaining } = await refreshCampaignCounts(supabase, campaign.id);
    return {
      state: "account_error",
      remaining,
      message:
        result.kind === "auth"
          ? `${account.from_email} could not log in and was turned off. Fix it under Sender accounts. Other accounts keep sending.`
          : `${account.from_email} is being rate-limited by the mail server. Slowing down.`,
      nextDelayMs: result.kind === "auth" ? 1000 : 60_000,
    };
  }

  const now = new Date().toISOString();
  await Promise.all([
    supabase
      .from("campaign_recipients")
      .update(
        result.ok
          ? {
              status: "sent",
              sent_at: now,
              personalized_subject: subject,
              personalized_body: body,
              smtp_account_id: account.id,
              error_message: null,
            }
          : {
              status: "failed",
              error_message: result.error,
              smtp_account_id: account.id,
            },
      )
      .eq("id", claimed.id),
    supabase.from("email_logs").insert({
      user_id: userId,
      campaign_id: campaign.id,
      recipient_email: claimed.email,
      company_name: claimed.company_name,
      status: result.ok ? "sent" : "failed",
      error_message: result.ok ? null : result.error,
      smtp_account_id: account.id,
      from_email: account.from_email,
      subject,
    }),
    !result.ok && result.kind === "bounce"
      ? supabase.from("suppressions").upsert(
          {
            user_id: userId,
            email: claimed.email.toLowerCase(),
            reason: "bounced",
          },
          { ignoreDuplicates: true },
        )
      : Promise.resolve(),
    result.ok && account.last_error
      ? supabase
          .from("smtp_accounts")
          .update({ last_error: null })
          .eq("id", account.id)
      : Promise.resolve(),
  ]);

  const c = await refreshCampaignCounts(supabase, campaign.id);
  await supabase
    .from("campaigns")
    .update({
      sent_count: c.sent,
      failed_count: c.failed,
      started_at: campaign.started_at ?? now,
      ...(c.remaining === 0
        ? {
            status: "completed" as const,
            completed_at: now,
            next_send_at: null,
          }
        : {}),
    })
    .eq("id", campaign.id);

  return {
    state: result.ok ? "sent" : "failed",
    email: claimed.email,
    from: account.from_email,
    error: result.ok ? undefined : result.error,
    remaining: c.remaining,
    nextDelayMs: c.remaining === 0 ? 0 : delayMs(),
  };
}

// ---------- worker ----------

export type WorkerStats = {
  sent: number;
  failed: number;
  campaignsTouched: number;
  errors: string[];
};

const sleep = (ms: number) =>
  new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));

/**
 * Sends every email that is due, for up to budgetMs. Each campaign has a
 * next_send_at time; the worker locks a campaign while it sends one email,
 * then schedules the next one. Runs repeatedly until the budget is used up.
 */
export async function runCampaignWorker(
  db: Db,
  budgetMs: number,
): Promise<WorkerStats> {
  const started = Date.now();
  const stats: WorkerStats = {
    sent: 0,
    failed: 0,
    campaignsTouched: 0,
    errors: [],
  };
  const touched = new Set<string>();

  while (Date.now() - started < budgetMs) {
    const nowIso = new Date().toISOString();
    const { data: due, error } = await db
      .from("campaigns")
      .select("id, locked_until")
      .eq("status", "sending")
      .lte("next_send_at", nowIso)
      .order("next_send_at")
      .limit(50);
    if (error) throw new Error(error.message);

    const ready = (due ?? []).filter(
      (c) => !c.locked_until || c.locked_until < nowIso,
    );
    if (!ready.length) {
      await sleep(Math.min(2000, budgetMs - (Date.now() - started)));
      continue;
    }

    for (const c of ready) {
      if (Date.now() - started >= budgetMs) break;
      // Take the lock; if another worker got it first, skip.
      const { data: got } = await db
        .from("campaigns")
        .update({
          locked_until: new Date(Date.now() + LOCK_MS).toISOString(),
        })
        .eq("id", c.id)
        .eq("status", "sending")
        .or(`locked_until.is.null,locked_until.lt.${nowIso}`)
        .select("id")
        .maybeSingle();
      if (!got) continue;
      touched.add(c.id);

      let nextAt: number | null;
      try {
        const res = await sendOneForCampaign(db, c.id);
        if (res.state === "sent") stats.sent++;
        if (res.state === "failed") stats.failed++;
        nextAt =
          res.state === "completed" ||
          res.state === "paused" ||
          res.state === "no_accounts"
            ? null
            : Date.now() +
              ("nextDelayMs" in res ? res.nextDelayMs : ERROR_RETRY_MS);
      } catch (err) {
        stats.errors.push(
          `${c.id}: ${err instanceof Error ? err.message : String(err)}`,
        );
        nextAt = Date.now() + ERROR_RETRY_MS;
      }

      await db
        .from("campaigns")
        .update({
          locked_until: null,
          next_send_at: nextAt ? new Date(nextAt).toISOString() : null,
        })
        .eq("id", c.id);
    }
  }
  stats.campaignsTouched = touched.size;
  return stats;
}

/** Constant-time check of "Authorization: Bearer <CRON_SECRET>". */
export function isWorkerAuthorized(header: string | null, secret: string) {
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(header ?? "");
  return given.length === expected.length && timingSafeEqual(given, expected);
}
