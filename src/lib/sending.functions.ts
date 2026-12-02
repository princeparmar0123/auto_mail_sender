import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { sendEmail, verifyAccount } from "@/lib/email.server";
import { loadAttachments } from "@/lib/campaign-sender.server";
import { checkDomain } from "@/lib/dns-check.server";
import { buildVars, renderTemplate } from "@/lib/template";

// Campaign sending itself runs on the server (see lib/campaign-sender.server.ts
// and the /api/cron/send route). This file holds the user-facing server functions.

// ---------- sender accounts ----------

export const testSenderAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    z
      .object({
        accountId: z.string().uuid(),
        to: z.string().email().optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const { data: account, error } = await supabase
      .from("smtp_accounts")
      .select("*")
      .eq("id", data.accountId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!account) throw new Error("Sender account not found.");

    const verify = await verifyAccount(account);
    if (!verify.ok) {
      await supabase
        .from("smtp_accounts")
        .update({ last_error: verify.error })
        .eq("id", account.id);
      throw new Error(verify.error);
    }
    const to = data.to ?? account.from_email;
    const result = await sendEmail(account, {
      to,
      subject: `Test from ${account.from_email}`,
      body: `Hi,\n\nThis is a test message to confirm the sender account ${account.from_email} is connected.\n\nThanks`,
    });
    if (!result.ok) {
      await supabase
        .from("smtp_accounts")
        .update({ last_error: result.error })
        .eq("id", account.id);
      throw new Error(result.error);
    }
    await supabase
      .from("smtp_accounts")
      .update({ last_tested_at: new Date().toISOString(), last_error: null })
      .eq("id", account.id);
    return { sentTo: to };
  });

export const sendPreviewEmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    z
      .object({
        accountId: z.string().uuid().optional(),
        to: z.string().email(),
        subject: z.string().min(1),
        body: z.string().min(1),
        contact: z
          .object({
            email: z.string(),
            recruiter_name: z.string().nullable().optional(),
            company_name: z.string().nullable().optional(),
            job_title: z.string().nullable().optional(),
            custom_fields: z.record(z.string(), z.unknown()).optional(),
          })
          .optional(),
        attachmentId: z.string().uuid().optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    let q = supabase.from("smtp_accounts").select("*").eq("is_active", true);
    if (data.accountId) q = q.eq("id", data.accountId);
    const { data: accounts, error } = await q.limit(1);
    if (error) throw new Error(error.message);
    const account = accounts?.[0];
    if (!account) throw new Error("Add an active sender account first.");

    const vars = buildVars(data.contact ?? { email: data.to });
    const seed = data.contact?.email ?? data.to;
    const attachments = await loadAttachments(supabase, [data.attachmentId]);
    const result = await sendEmail(account, {
      to: data.to,
      subject: renderTemplate(data.subject, vars, seed + ":s"),
      body: renderTemplate(data.body, vars, seed),
      attachments,
    });
    if (!result.ok) throw new Error(result.error);
    return { sentTo: data.to, from: account.from_email };
  });

export const checkDomainHealth = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    z
      .object({
        domain: z
          .string()
          .min(3)
          .max(253)
          .regex(/^[^\s]+\.[^\s]+$/, "Enter a domain like yourcompany.com"),
      })
      .parse(input),
  )
  .handler(async ({ data }) => checkDomain(data.domain));
