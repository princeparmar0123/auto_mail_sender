import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import {
  useQueryClient,
  useSuspenseQuery,
  useQuery,
} from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Play,
  Pause,
  Trash2,
  MoreHorizontal,
  RotateCcw,
  Download,
  Loader2,
  CheckCircle2,
  XCircle,
  Clock,
  MinusCircle,
  ChevronLeft,
  Pencil,
  Search,
  Activity,
  Server,
} from "lucide-react";
import { campaignDetailQuery, senderAccountsQuery } from "@/lib/queries";
import { supabase } from "@/integrations/supabase/client";
import { toCsv, downloadFile } from "@/lib/csv";
import { buildVars } from "@/lib/template";
import {
  Page,
  PageHeader,
  Card,
  CardHeader,
  StatCard,
  StatusBadge,
  ProgressBar,
  Callout,
  RouteError,
  timeAgo,
} from "@/components/app/kit";
import {
  EmailPreview,
  MessageEditor,
  SpamScorePanel,
} from "@/components/app/email-tools";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { APP_NAME } from "@/lib/brand";

export const Route = createFileRoute("/_authenticated/campaigns/$id")({
  head: () => ({ meta: [{ title: `Campaign — ${APP_NAME}` }] }),
  loader: ({ context, params }) =>
    context.queryClient.ensureQueryData(campaignDetailQuery(params.id)),
  component: CampaignDetail,
  errorComponent: RouteError,
});

type Filter = "all" | "pending" | "sent" | "failed" | "skipped";

function CampaignDetail() {
  const { id } = Route.useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  // While the server is sending, refresh the numbers every few seconds.
  const { data } = useSuspenseQuery({
    ...campaignDetailQuery(id),
    refetchInterval: (q) =>
      q.state.data?.campaign?.status === "sending" ? 4000 : false,
  });
  const { data: senders } = useQuery(senderAccountsQuery);

  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [editOpen, setEditOpen] = useState(false);

  const c = data.campaign;
  const recipients = data.recipients;
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["campaign", id] });
    qc.invalidateQueries({ queryKey: ["sender-accounts"] });
  };

  const counts = useMemo(() => {
    const out = { pending: 0, sending: 0, sent: 0, failed: 0, skipped: 0 };
    for (const r of recipients) out[r.status]++;
    return out;
  }, [recipients]);
  const total = recipients.length;
  const done = counts.sent + counts.failed + counts.skipped;
  const remaining = counts.pending + counts.sending;
  const isSending = c?.status === "sending";

  /** Start or resume: the server picks it up and sends in the background. */
  async function start() {
    if (!c) return;
    if (c.locked_until && new Date(c.locked_until) > new Date()) {
      return toast.info("Finishing the last email. Try again in a moment.");
    }
    setBusy(true);
    try {
      // Anything left "in flight" by an interrupted worker goes back to the queue.
      await supabase
        .from("campaign_recipients")
        .update({ status: "pending" })
        .eq("campaign_id", id)
        .eq("status", "sending");
      const now = new Date().toISOString();
      const { error } = await supabase
        .from("campaigns")
        .update({
          status: "sending",
          started_at: c.started_at ?? now,
          completed_at: null,
          next_send_at: now,
        })
        .eq("id", id);
      if (error) throw error;
      toast.success(
        "Sending started. You can close this tab; emails keep going.",
      );
      refresh();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function pause() {
    setBusy(true);
    const { error } = await supabase
      .from("campaigns")
      .update({ status: "paused", next_send_at: null })
      .eq("id", id);
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success("Paused. Emails already sent stay sent.");
    refresh();
  }

  async function retryFailed() {
    const { error } = await supabase
      .from("campaign_recipients")
      .update({ status: "pending", error_message: null })
      .eq("campaign_id", id)
      .eq("status", "failed");
    if (error) return toast.error(error.message);
    await supabase
      .from("campaigns")
      .update({ status: "paused", next_send_at: null, completed_at: null })
      .eq("id", id);
    toast.success(
      `${counts.failed} contacts moved back to the queue. Press Resume to send.`,
    );
    refresh();
  }

  async function remove() {
    if (
      !confirm(
        "Delete this campaign and its contact list? The sent log is kept.",
      )
    )
      return;
    await supabase.from("campaign_recipients").delete().eq("campaign_id", id);
    const { error } = await supabase.from("campaigns").delete().eq("id", id);
    if (error) return toast.error(error.message);
    qc.invalidateQueries({ queryKey: ["campaigns"] });
    navigate({ to: "/campaigns" });
  }

  function exportCsv() {
    const accountsById = new Map(
      (senders?.accounts ?? []).map((a) => [a.id, a.from_email]),
    );
    const rows = recipients.map((r) => ({
      ...((r.custom_fields as Record<string, string>) ?? {}),
      email: r.email,
      status: r.status,
      sent_at: r.sent_at ?? "",
      sent_from: r.smtp_account_id
        ? (accountsById.get(r.smtp_account_id) ?? "")
        : "",
      error: r.error_message ?? "",
    }));
    downloadFile(
      `${(c?.name ?? "campaign").replace(/[^a-z0-9]+/gi, "-")}-results.csv`,
      toCsv(rows),
    );
  }

  const accountStats = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of recipients)
      if (r.status === "sent" && r.smtp_account_id)
        map.set(r.smtp_account_id, (map.get(r.smtp_account_id) ?? 0) + 1);
    return map;
  }, [recipients]);

  const recentSent = useMemo(
    () =>
      recipients
        .filter((r) => r.sent_at)
        .sort((a, b) => (b.sent_at ?? "").localeCompare(a.sent_at ?? ""))
        .slice(0, 8),
    [recipients],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return recipients.filter(
      (r) =>
        (filter === "all" ||
          r.status === filter ||
          (filter === "pending" && r.status === "sending")) &&
        (!q ||
          r.email.includes(q) ||
          (r.company_name ?? "").toLowerCase().includes(q) ||
          (r.recruiter_name ?? "").toLowerCase().includes(q)),
    );
  }, [recipients, filter, query]);

  if (!c) {
    return (
      <Page>
        <Callout tone="fail" title="Campaign not found" />
      </Page>
    );
  }

  const template = (
    c as unknown as { templates: { subject: string; body: string } | null }
  ).templates;
  const subject = c.subject ?? template?.subject ?? "";
  const body = c.body ?? template?.body ?? "";
  const campaignAccounts = (senders?.accounts ?? []).filter(
    (a) => !c.smtp_account_ids?.length || c.smtp_account_ids.includes(a.id),
  );
  const nextDue = c.next_send_at ? new Date(c.next_send_at) : null;

  return (
    <Page size="xl">
      <Link
        to="/campaigns"
        className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ChevronLeft className="size-4" /> Campaigns
      </Link>
      <PageHeader
        title={c.name}
        eyebrow={<StatusBadge status={c.status} />}
        description={`Created ${new Date(c.created_at).toLocaleString()} · ${total} contacts · ${campaignAccounts.length} sender account${campaignAccounts.length === 1 ? "" : "s"}`}
        actions={
          <>
            {isSending ? (
              <Button variant="outline" onClick={pause} disabled={busy}>
                <Pause className="size-4" /> Pause
              </Button>
            ) : remaining > 0 ? (
              <Button onClick={start} disabled={busy}>
                {busy ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Play className="size-4" />
                )}{" "}
                {c.status === "draft" ? "Start sending" : "Resume sending"}
              </Button>
            ) : null}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon" aria-label="More actions">
                  <MoreHorizontal className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  onClick={() => setEditOpen(true)}
                  disabled={isSending}
                >
                  <Pencil className="size-4" /> Edit message
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={retryFailed}
                  disabled={isSending || counts.failed === 0}
                >
                  <RotateCcw className="size-4" /> Retry failed ({counts.failed}
                  )
                </DropdownMenuItem>
                <DropdownMenuItem onClick={exportCsv}>
                  <Download className="size-4" /> Export results (CSV)
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={remove}
                  className="text-destructive focus:text-destructive"
                >
                  <Trash2 className="size-4" /> Delete campaign
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      />

      {isSending && (
        <Callout tone="info" className="mb-4" title="Sending in the background">
          The server sends these emails, so you can close this tab. Progress
          updates here while it's open.
          {nextDue && (
            <>
              {" "}
              Next email around{" "}
              {nextDue.toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
              })}
              .
            </>
          )}
        </Callout>
      )}
      {!isSending && c.status === "paused" && remaining > 0 && (
        <Callout tone="warn" className="mb-4">
          Paused. Press <strong>Resume sending</strong> to continue. Nothing is
          sent until you resume.
        </Callout>
      )}
      {c.status === "completed" && (
        <Callout tone="pass" className="mb-4">
          All done. Every contact has been processed.
        </Callout>
      )}

      {/* Progress */}
      <Card className="mb-6 p-5">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <div className="text-xs font-medium text-muted-foreground">
              Progress
            </div>
            <div className="mt-1 text-3xl font-semibold tabular-nums">
              {total ? Math.round((done / total) * 100) : 0}%
              <span className="ml-2 text-sm font-normal text-muted-foreground">
                {done} of {total} processed
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            {isSending ? (
              <>
                <Server className="size-4" /> Sending on the server
              </>
            ) : remaining === 0 ? (
              <>
                <CheckCircle2 className="size-4 text-emerald-600" /> Finished{" "}
                {timeAgo(c.completed_at)}
              </>
            ) : null}
          </div>
        </div>
        <ProgressBar
          value={total ? (done / total) * 100 : 0}
          className="mt-4 h-2"
          tone={remaining === 0 ? "success" : "primary"}
        />
        <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-4">
          <StatCard
            label="Sent"
            value={counts.sent}
            icon={CheckCircle2}
            tone="success"
          />
          <StatCard
            label="Queued"
            value={remaining}
            icon={Clock}
            tone="primary"
          />
          <StatCard
            label="Failed"
            value={counts.failed}
            icon={XCircle}
            tone="danger"
            hint={
              counts.failed ? "Bounces are added to the blocklist" : undefined
            }
          />
          <StatCard
            label="Skipped"
            value={counts.skipped}
            icon={MinusCircle}
            hint={counts.skipped ? "On blocklist" : undefined}
          />
        </div>
      </Card>

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <Tabs defaultValue="contacts">
          <TabsList>
            <TabsTrigger value="contacts">Contacts</TabsTrigger>
            <TabsTrigger value="message">Message</TabsTrigger>
            <TabsTrigger value="senders">Sender accounts</TabsTrigger>
          </TabsList>

          <TabsContent value="contacts">
            <Card>
              <div className="flex flex-col gap-3 border-b border-border p-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap gap-1">
                  {(
                    [
                      ["all", "All", total],
                      ["pending", "Queued", remaining],
                      ["sent", "Sent", counts.sent],
                      ["failed", "Failed", counts.failed],
                      ["skipped", "Skipped", counts.skipped],
                    ] as const
                  ).map(([key, label, n]) => (
                    <button
                      key={key}
                      onClick={() => setFilter(key)}
                      className={cn(
                        "rounded-md px-2.5 py-1 text-xs font-medium",
                        filter === key
                          ? "bg-accent text-accent-foreground"
                          : "text-muted-foreground hover:bg-secondary",
                      )}
                    >
                      {label}{" "}
                      <span className="tabular-nums opacity-70">{n}</span>
                    </button>
                  ))}
                </div>
                <div className="relative sm:w-56">
                  <Search className="absolute left-2.5 top-2.5 size-3.5 text-muted-foreground" />
                  <Input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search"
                    className="h-8 pl-8 text-xs"
                  />
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-muted-foreground">
                    <tr className="border-b border-border">
                      <th className="px-4 py-2 font-medium">Contact</th>
                      <th className="px-4 py-2 font-medium">Company</th>
                      <th className="px-4 py-2 font-medium">Status</th>
                      <th className="px-4 py-2 font-medium">When</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {filtered.slice(0, 300).map((r) => (
                      <tr key={r.id} className="align-top">
                        <td className="px-4 py-2.5">
                          <div className="font-medium">
                            {r.recruiter_name || r.email}
                          </div>
                          {r.recruiter_name && (
                            <div className="text-xs text-muted-foreground">
                              {r.email}
                            </div>
                          )}
                          {r.error_message && (
                            <div className="mt-0.5 max-w-md text-xs text-red-600">
                              {r.error_message}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-muted-foreground">
                          {r.company_name || "—"}
                        </td>
                        <td className="px-4 py-2.5">
                          <StatusBadge status={r.status} />
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-xs text-muted-foreground">
                          {r.sent_at ? timeAgo(r.sent_at) : "—"}
                        </td>
                      </tr>
                    ))}
                    {filtered.length === 0 && (
                      <tr>
                        <td
                          colSpan={4}
                          className="px-4 py-10 text-center text-sm text-muted-foreground"
                        >
                          No contacts here.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              {filtered.length > 300 && (
                <div className="border-t border-border px-4 py-2 text-xs text-muted-foreground">
                  Showing 300 of {filtered.length}. Export CSV for the full
                  list.
                </div>
              )}
            </Card>
          </TabsContent>

          <TabsContent value="message">
            <div className="grid gap-4 md:grid-cols-2">
              <EmailPreview
                subject={subject}
                body={body}
                contact={recipients[0] ?? null}
              />
              <SpamScorePanel
                subject={subject}
                body={body}
                hasAttachment={!!c.resume_id}
                compact
              />
            </div>
          </TabsContent>

          <TabsContent value="senders">
            <Card>
              <div className="divide-y divide-border">
                {campaignAccounts.map((a) => (
                  <div key={a.id} className="flex items-center gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">
                        {a.sender_name || a.from_email}
                      </div>
                      <div className="truncate text-xs text-muted-foreground">
                        {a.from_email}
                      </div>
                    </div>
                    <StatusBadge
                      status={
                        a.last_error
                          ? "error"
                          : a.is_active
                            ? "active"
                            : "inactive"
                      }
                    />
                    <div className="w-28 text-right text-xs">
                      <div className="font-medium tabular-nums">
                        {accountStats.get(a.id) ?? 0} sent
                      </div>
                      <div className="text-muted-foreground">
                        {senders?.usage[a.id] ?? 0}/{a.daily_limit} today
                      </div>
                    </div>
                  </div>
                ))}
                {campaignAccounts.length === 0 && (
                  <div className="px-4 py-8 text-center text-sm text-muted-foreground">
                    No sender accounts.
                  </div>
                )}
              </div>
            </Card>
          </TabsContent>
        </Tabs>

        <Card className="h-fit">
          <CardHeader
            icon={Activity}
            title="Recently sent"
            description="Latest emails from this campaign"
          />
          <ul className="divide-y divide-border">
            {recentSent.length === 0 && (
              <li className="px-4 py-10 text-center text-sm text-muted-foreground">
                {remaining > 0 ? "Nothing sent yet." : "No emails were sent."}
              </li>
            )}
            {recentSent.map((r) => (
              <li key={r.id} className="flex gap-2.5 px-4 py-2.5">
                <span className="mt-1.5 size-2 shrink-0 rounded-full bg-emerald-500" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm">
                    {r.recruiter_name || r.email}
                  </div>
                  <div className="truncate text-xs text-muted-foreground">
                    {r.email}
                  </div>
                </div>
                <span className="shrink-0 text-[11px] text-muted-foreground">
                  {timeAgo(r.sent_at)}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      {editOpen && (
        <EditMessageDialog
          campaignId={id}
          initialSubject={subject}
          initialBody={body}
          variables={[
            ...new Set([
              "first_name",
              "company",
              "title",
              ...Object.keys(buildVars(recipients[0] ?? { email: "" })),
            ]),
          ].filter((v) => v !== "email" && v !== "recruiter_name")}
          onClose={() => setEditOpen(false)}
          onSaved={refresh}
        />
      )}
    </Page>
  );
}

function EditMessageDialog({
  campaignId,
  initialSubject,
  initialBody,
  variables,
  onClose,
  onSaved,
}: {
  campaignId: string;
  initialSubject: string;
  initialBody: string;
  variables: string[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [subject, setSubject] = useState(initialSubject);
  const [body, setBody] = useState(initialBody);
  const [saving, setSaving] = useState(false);
  async function save() {
    setSaving(true);
    const { error } = await supabase
      .from("campaigns")
      .update({ subject, body })
      .eq("id", campaignId);
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success("Message updated. Applies to emails not sent yet.");
    onSaved();
    onClose();
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Edit message</DialogTitle>
        </DialogHeader>
        <MessageEditor
          subject={subject}
          body={body}
          onSubject={setSubject}
          onBody={setBody}
          variables={variables}
        />
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} disabled={saving}>
            {saving && <Loader2 className="size-4 animate-spin" />} Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
