import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

// Columns safe to load in the browser (never the SMTP password)
const ACCOUNT_COLUMNS =
  "id,user_id,label,sender_name,from_email,reply_to,smtp_host,smtp_port,smtp_username,daily_limit,is_active,last_tested_at,last_error,created_at,updated_at";

export type SenderAccount = {
  id: string;
  user_id: string;
  label: string | null;
  sender_name: string | null;
  from_email: string;
  reply_to: string | null;
  smtp_host: string;
  smtp_port: number;
  smtp_username: string;
  daily_limit: number;
  is_active: boolean;
  last_tested_at: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
};

export const senderAccountsQuery = queryOptions({
  queryKey: ["sender-accounts"],
  queryFn: async () => {
    const [accounts, logs] = await Promise.all([
      supabase
        .from("smtp_accounts")
        .select(ACCOUNT_COLUMNS)
        .order("created_at"),
      supabase
        .from("email_logs")
        .select("smtp_account_id")
        .eq("status", "sent")
        .not("smtp_account_id", "is", null)
        .gte(
          "created_at",
          new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
        )
        .limit(20000),
    ]);
    if (accounts.error) throw accounts.error;
    const usage: Record<string, number> = {};
    for (const l of logs.data ?? [])
      if (l.smtp_account_id)
        usage[l.smtp_account_id] = (usage[l.smtp_account_id] ?? 0) + 1;
    return {
      accounts: (accounts.data ?? []) as unknown as SenderAccount[],
      usage,
    };
  },
});

export const dashboardStatsQuery = queryOptions({
  queryKey: ["dashboard-stats"],
  queryFn: async () => {
    const since7d = new Date(
      Date.now() - 7 * 24 * 60 * 60 * 1000,
    ).toISOString();
    const [campaigns, logs, pending, templates] = await Promise.all([
      supabase
        .from("campaigns")
        .select(
          "id,name,status,sent_count,failed_count,total_recipients,created_at",
        )
        .order("created_at", { ascending: false }),
      supabase
        .from("email_logs")
        .select("status,created_at")
        .gte("created_at", since7d)
        .limit(20000),
      supabase
        .from("campaign_recipients")
        .select("id", { count: "exact", head: true })
        .eq("status", "pending"),
      supabase.from("templates").select("id", { count: "exact", head: true }),
    ]);
    const camps = campaigns.data ?? [];
    const logRows = logs.data ?? [];
    const days: { day: string; sent: number; failed: number }[] = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(Date.now() - i * 24 * 60 * 60 * 1000);
      days.push({
        day: d.toLocaleDateString(undefined, { weekday: "short" }),
        sent: 0,
        failed: 0,
      });
    }
    for (const l of logRows) {
      const idx =
        6 -
        Math.floor(
          (Date.now() - new Date(l.created_at).getTime()) /
            (24 * 60 * 60 * 1000),
        );
      if (idx >= 0 && idx < 7) {
        if (l.status === "sent") days[idx].sent++;
        else days[idx].failed++;
      }
    }
    const sent7d = logRows.filter((l) => l.status === "sent").length;
    const failed7d = logRows.filter((l) => l.status !== "sent").length;
    return {
      campaigns: camps,
      days,
      totals: {
        sent7d,
        failed7d,
        pending: pending.count ?? 0,
        activeCampaigns: camps.filter((c) => c.status === "sending").length,
        totalCampaigns: camps.length,
        templates: templates.count ?? 0,
      },
    };
  },
});

export const campaignsQuery = queryOptions({
  queryKey: ["campaigns"],
  queryFn: async () => {
    const { data, error } = await supabase
      .from("campaigns")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) throw error;
    return data ?? [];
  },
});

export const templatesQuery = queryOptions({
  queryKey: ["templates"],
  queryFn: async () => {
    const { data, error } = await supabase
      .from("templates")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) throw error;
    return data ?? [];
  },
});

export const attachmentsQuery = queryOptions({
  queryKey: ["attachments"],
  queryFn: async () => {
    const { data, error } = await supabase
      .from("resumes")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) throw error;
    return data ?? [];
  },
});

export const suppressionsQuery = queryOptions({
  queryKey: ["suppressions"],
  queryFn: async () => {
    const { data, error } = await supabase
      .from("suppressions")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(5000);
    if (error) throw error;
    return data ?? [];
  },
});

export const logsQuery = queryOptions({
  queryKey: ["email-logs"],
  queryFn: async () => {
    const { data, error } = await supabase
      .from("email_logs")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(500);
    if (error) throw error;
    return data ?? [];
  },
});

export function campaignDetailQuery(id: string) {
  return queryOptions({
    queryKey: ["campaign", id],
    queryFn: async () => {
      const [c, r] = await Promise.all([
        supabase
          .from("campaigns")
          .select("*, templates(name, subject, body)")
          .eq("id", id)
          .maybeSingle(),
        supabase
          .from("campaign_recipients")
          .select("*")
          .eq("campaign_id", id)
          .order("created_at")
          .limit(10000),
      ]);
      if (c.error) throw c.error;
      if (r.error) throw r.error;
      return { campaign: c.data, recipients: r.data ?? [] };
    },
  });
}
