import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  Inbox,
  Plus,
  MoreHorizontal,
  Pencil,
  Trash2,
  Send,
  ShieldCheck,
  Loader2,
  Upload,
  Gauge,
  AlertCircle,
} from "lucide-react";
import { senderAccountsQuery, type SenderAccount } from "@/lib/queries";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import { testSenderAccount } from "@/lib/sending.functions";
import {
  Page,
  PageHeader,
  Card,
  StatCard,
  EmptyState,
  StatusBadge,
  ProgressBar,
  RouteError,
  timeAgo,
} from "@/components/app/kit";
import { DomainHealth } from "@/components/app/email-tools";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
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

export const Route = createFileRoute("/_authenticated/senders")({
  head: () => ({ meta: [{ title: `Sender accounts — ${APP_NAME}` }] }),
  loader: ({ context }) =>
    context.queryClient.ensureQueryData(senderAccountsQuery),
  component: SendersPage,
  errorComponent: RouteError,
});

const PRESETS = {
  google: {
    label: "Gmail / Google Workspace",
    host: "smtp.gmail.com",
    port: 587,
    limit: 50,
    help: "Use an App Password (Google Account → Security → 2-Step Verification → App passwords).",
  },
  microsoft: {
    label: "Outlook / Microsoft 365",
    host: "smtp.office365.com",
    port: 587,
    limit: 50,
    help: "SMTP AUTH must be enabled for the mailbox in the Microsoft 365 admin center.",
  },
  zoho: {
    label: "Zoho Mail",
    host: "smtp.zoho.com",
    port: 465,
    limit: 50,
    help: "Use smtp.zoho.in for India-hosted accounts. Generate an app-specific password if 2FA is on.",
  },
  custom: {
    label: "Other SMTP",
    host: "",
    port: 587,
    limit: 50,
    help: "Use the SMTP details from your email provider. Port 587 (STARTTLS) or 465 (SSL).",
  },
} as const;
type PresetKey = keyof typeof PRESETS;

function guessPreset(host: string): PresetKey {
  if (host.includes("gmail") || host.includes("google")) return "google";
  if (host.includes("office365") || host.includes("outlook"))
    return "microsoft";
  if (host.includes("zoho")) return "zoho";
  return "custom";
}

type FormState = {
  id?: string;
  preset: PresetKey;
  label: string;
  sender_name: string;
  from_email: string;
  reply_to: string;
  smtp_host: string;
  smtp_port: string;
  smtp_username: string;
  smtp_password: string;
  daily_limit: string;
};

const emptyForm = (): FormState => ({
  preset: "google",
  label: "",
  sender_name: "",
  from_email: "",
  reply_to: "",
  smtp_host: PRESETS.google.host,
  smtp_port: String(PRESETS.google.port),
  smtp_username: "",
  smtp_password: "",
  daily_limit: String(PRESETS.google.limit),
});

function SendersPage() {
  const { data } = useSuspenseQuery(senderAccountsQuery);
  const { accounts, usage } = data;
  const qc = useQueryClient();
  const [form, setForm] = useState<FormState | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [domainFor, setDomainFor] = useState<string | null>(null);

  const active = accounts.filter((a) => a.is_active);
  const capacity = active.reduce((sum, a) => sum + a.daily_limit, 0);
  const used = active.reduce((sum, a) => sum + (usage[a.id] ?? 0), 0);
  const refresh = () => qc.invalidateQueries({ queryKey: ["sender-accounts"] });

  return (
    <Page>
      <PageHeader
        title="Sender accounts"
        description="Connect several mailboxes. Campaigns rotate between them and each one stays under its own daily limit."
        actions={
          <>
            <Button variant="outline" onClick={() => setBulkOpen(true)}>
              <Upload className="size-4" /> Bulk add
            </Button>
            <Button onClick={() => setForm(emptyForm())}>
              <Plus className="size-4" /> Add account
            </Button>
          </>
        }
      />

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard
          label="Active accounts"
          value={active.length}
          hint={`${accounts.length} total`}
          icon={Inbox}
          tone="primary"
        />
        <StatCard
          label="Daily capacity"
          value={capacity}
          hint="emails / 24h across accounts"
          icon={Gauge}
        />
        <StatCard
          label="Sent last 24h"
          value={used}
          hint={
            capacity
              ? `${Math.round((used / capacity) * 100)}% of capacity`
              : "—"
          }
          icon={Send}
          tone="success"
        />
        <StatCard
          label="Need attention"
          value={accounts.filter((a) => a.last_error || !a.is_active).length}
          hint="errors or turned off"
          icon={AlertCircle}
          tone="warning"
        />
      </div>

      {accounts.length === 0 ? (
        <Card>
          <EmptyState
            icon={Inbox}
            title="Connect your first sender account"
            description="Add the mailboxes you want to send from. More accounts = more emails per day without hurting any single mailbox's reputation."
            action={
              <Button onClick={() => setForm(emptyForm())}>
                <Plus className="size-4" /> Add account
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="grid gap-3">
          {accounts.map((a) => (
            <AccountRow
              key={a.id}
              account={a}
              sent={usage[a.id] ?? 0}
              onEdit={() =>
                setForm({
                  id: a.id,
                  preset: guessPreset(a.smtp_host),
                  label: a.label ?? "",
                  sender_name: a.sender_name ?? "",
                  from_email: a.from_email,
                  reply_to: a.reply_to ?? "",
                  smtp_host: a.smtp_host,
                  smtp_port: String(a.smtp_port),
                  smtp_username: a.smtp_username,
                  smtp_password: "",
                  daily_limit: String(a.daily_limit),
                })
              }
              onDomain={() => setDomainFor(a.from_email.split("@")[1] ?? null)}
              onChanged={refresh}
            />
          ))}
        </div>
      )}

      <Card className="mt-6 p-5">
        <h3 className="text-sm font-semibold">Recommended daily limits</h3>
        <ul className="mt-2 grid gap-1.5 text-sm text-muted-foreground sm:grid-cols-2">
          <li>
            • New mailbox (first 2 weeks):{" "}
            <strong className="text-foreground">20–30 / day</strong>
          </li>
          <li>
            • Warmed-up Google Workspace / M365:{" "}
            <strong className="text-foreground">50–80 / day</strong>
          </li>
          <li>
            • Free Gmail / Outlook.com:{" "}
            <strong className="text-foreground">under 50 / day</strong>
          </li>
          <li>• Need more volume? Add more mailboxes, don't raise limits.</li>
        </ul>
      </Card>

      {form && (
        <AccountDialog form={form} setForm={setForm} onSaved={refresh} />
      )}
      <BulkAddDialog
        open={bulkOpen}
        onOpenChange={setBulkOpen}
        onSaved={refresh}
      />
      <Dialog open={!!domainFor} onOpenChange={(o) => !o && setDomainFor(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Domain health: {domainFor}</DialogTitle>
            <DialogDescription>
              SPF, DKIM and DMARC tell Gmail and Outlook your emails are really
              from you. Missing records are the #1 cause of spam-folder
              placement.
            </DialogDescription>
          </DialogHeader>
          {domainFor && (
            <DomainHealth initialDomain={domainFor} autoRun key={domainFor} />
          )}
        </DialogContent>
      </Dialog>
    </Page>
  );
}

function AccountRow({
  account: a,
  sent,
  onEdit,
  onDomain,
  onChanged,
}: {
  account: SenderAccount;
  sent: number;
  onEdit: () => void;
  onDomain: () => void;
  onChanged: () => void;
}) {
  const test = useServerFn(testSenderAccount);
  const [testing, setTesting] = useState(false);
  const pct = (sent / Math.max(1, a.daily_limit)) * 100;

  async function runTest() {
    setTesting(true);
    try {
      const r = await test({ data: { accountId: a.id } });
      toast.success(`Connected. Test email sent to ${r.sentTo}`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setTesting(false);
      onChanged();
    }
  }

  async function toggle(on: boolean) {
    const { error } = await supabase
      .from("smtp_accounts")
      .update({ is_active: on, ...(on ? { last_error: null } : {}) })
      .eq("id", a.id);
    if (error) toast.error(error.message);
    onChanged();
  }

  async function remove() {
    if (!confirm(`Remove ${a.from_email}? Past send history is kept.`)) return;
    const { error } = await supabase
      .from("smtp_accounts")
      .delete()
      .eq("id", a.id);
    if (error) toast.error(error.message);
    else toast.success("Account removed");
    onChanged();
  }

  const status = a.last_error ? "error" : a.is_active ? "active" : "inactive";
  return (
    <Card className={cn("p-4", !a.is_active && "opacity-75")}>
      <div className="flex flex-col gap-4 md:flex-row md:items-center">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div className="grid size-10 shrink-0 place-items-center rounded-full bg-accent text-sm font-semibold uppercase text-accent-foreground">
            {(a.sender_name || a.from_email)[0]}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="truncate font-medium">
                {a.sender_name || a.from_email}
              </span>
              <StatusBadge status={status} />
              {a.label && (
                <span className="text-xs text-muted-foreground">
                  · {a.label}
                </span>
              )}
            </div>
            <div className="truncate text-xs text-muted-foreground">
              {a.from_email} · {a.smtp_host}:{a.smtp_port} · tested{" "}
              {timeAgo(a.last_tested_at)}
            </div>
          </div>
        </div>

        <div className="w-full md:w-48">
          <div className="mb-1 flex justify-between text-xs">
            <span className="text-muted-foreground">Last 24h</span>
            <span className="font-medium tabular-nums">
              {sent} / {a.daily_limit}
            </span>
          </div>
          <ProgressBar value={pct} tone={pct >= 100 ? "success" : "primary"} />
        </div>

        <div className="flex items-center gap-2">
          <Switch
            checked={a.is_active}
            onCheckedChange={toggle}
            aria-label="Active"
          />
          <Button
            variant="outline"
            size="sm"
            onClick={runTest}
            disabled={testing}
          >
            {testing ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Send className="size-3.5" />
            )}{" "}
            Test
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="More">
                <MoreHorizontal className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={onEdit}>
                <Pencil className="size-4" /> Edit
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onDomain}>
                <ShieldCheck className="size-4" /> Check domain (SPF/DKIM/DMARC)
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={remove}
                className="text-destructive focus:text-destructive"
              >
                <Trash2 className="size-4" /> Remove
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      {a.last_error && (
        <div className="mt-3 rounded-md bg-red-50 px-3 py-2 text-xs text-red-800">
          {a.last_error}
        </div>
      )}
    </Card>
  );
}

function AccountDialog({
  form,
  setForm,
  onSaved,
}: {
  form: FormState;
  setForm: (f: FormState | null) => void;
  onSaved: () => void;
}) {
  const { user } = useAuth();
  const test = useServerFn(testSenderAccount);
  const [saving, setSaving] = useState(false);
  const isEdit = Boolean(form.id);
  const set = (patch: Partial<FormState>) => setForm({ ...form, ...patch });

  function applyPreset(p: PresetKey) {
    set({
      preset: p,
      smtp_host: PRESETS[p].host || form.smtp_host,
      smtp_port: String(PRESETS[p].port),
    });
  }

  async function save(andTest: boolean) {
    if (!user) return;
    if (!form.from_email.includes("@"))
      return toast.error("Enter the email address to send from.");
    if (!form.smtp_host.trim()) return toast.error("SMTP host is required.");
    if (!isEdit && !form.smtp_password.trim())
      return toast.error("Password / app password is required.");
    setSaving(true);
    const payload = {
      label: form.label.trim() || null,
      sender_name: form.sender_name.trim() || null,
      from_email: form.from_email.trim().toLowerCase(),
      reply_to: form.reply_to.trim() || null,
      smtp_host: form.smtp_host.trim(),
      smtp_port: Number(form.smtp_port) || 587,
      smtp_username: (
        form.smtp_username.trim() || form.from_email.trim()
      ).toLowerCase(),
      daily_limit: Math.max(1, Number(form.daily_limit) || 50),
      last_error: null,
      ...(form.smtp_password.trim()
        ? { smtp_password: form.smtp_password.replace(/\s+/g, "") }
        : {}),
    };
    const res = isEdit
      ? await supabase
          .from("smtp_accounts")
          .update(payload)
          .eq("id", form.id!)
          .select("id")
          .single()
      : await supabase
          .from("smtp_accounts")
          .insert({
            ...payload,
            user_id: user.id,
            smtp_password: form.smtp_password.replace(/\s+/g, ""),
          })
          .select("id")
          .single();
    if (res.error || !res.data) {
      setSaving(false);
      return toast.error(res.error?.message ?? "Could not save");
    }
    onSaved();
    if (andTest) {
      try {
        const r = await test({ data: { accountId: res.data.id } });
        toast.success(`Saved and connected. Test email sent to ${r.sentTo}`);
        setForm(null);
      } catch (e) {
        toast.error(
          `Saved, but the connection failed: ${(e as Error).message}`,
        );
        setForm({ ...form, id: res.data.id, smtp_password: "" });
      } finally {
        onSaved();
      }
    } else {
      toast.success("Saved");
      setForm(null);
    }
    setSaving(false);
  }

  return (
    <Dialog open onOpenChange={(o) => !o && setForm(null)}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {isEdit ? "Edit sender account" : "Add sender account"}
          </DialogTitle>
          <DialogDescription>{PRESETS[form.preset].help}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {(Object.keys(PRESETS) as PresetKey[]).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => applyPreset(p)}
                className={cn(
                  "rounded-lg border px-2 py-2 text-xs font-medium transition-colors",
                  form.preset === p
                    ? "border-primary bg-accent text-accent-foreground"
                    : "border-border hover:bg-secondary",
                )}
              >
                {PRESETS[p].label}
              </button>
            ))}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Sender name"
              hint="Shown in the inbox, e.g. a real person's name"
            >
              <Input
                value={form.sender_name}
                onChange={(e) => set({ sender_name: e.target.value })}
                placeholder="Priya Sharma"
              />
            </Field>
            <Field label="Send from (email)">
              <Input
                type="email"
                value={form.from_email}
                onChange={(e) => set({ from_email: e.target.value })}
                placeholder="priya@yourcompany.com"
              />
            </Field>
          </div>
          <Field
            label={
              isEdit
                ? "Password / app password (leave blank to keep)"
                : "Password / app password"
            }
          >
            <Input
              type="password"
              autoComplete="new-password"
              value={form.smtp_password}
              onChange={(e) => set({ smtp_password: e.target.value })}
              placeholder={isEdit ? "••••••••" : "16-character app password"}
            />
          </Field>
          <details
            className="group rounded-lg border border-border px-3 py-2"
            open={form.preset === "custom"}
          >
            <summary className="cursor-pointer text-sm font-medium text-muted-foreground">
              Server settings & limits
            </summary>
            <div className="mt-3 grid gap-4 pb-1 sm:grid-cols-2">
              <Field label="SMTP host">
                <Input
                  value={form.smtp_host}
                  onChange={(e) => set({ smtp_host: e.target.value })}
                  placeholder="smtp.yourprovider.com"
                />
              </Field>
              <Field label="Port">
                <Input
                  type="number"
                  value={form.smtp_port}
                  onChange={(e) => set({ smtp_port: e.target.value })}
                />
              </Field>
              <Field label="Username" hint="Usually the same as the email">
                <Input
                  value={form.smtp_username}
                  onChange={(e) => set({ smtp_username: e.target.value })}
                  placeholder={form.from_email || "same as email"}
                />
              </Field>
              <Field label="Daily limit" hint="Max emails per rolling 24h">
                <Input
                  type="number"
                  min={1}
                  value={form.daily_limit}
                  onChange={(e) => set({ daily_limit: e.target.value })}
                />
              </Field>
              <Field
                label="Reply-to (optional)"
                hint="Where replies go, if different"
              >
                <Input
                  type="email"
                  value={form.reply_to}
                  onChange={(e) => set({ reply_to: e.target.value })}
                />
              </Field>
              <Field label="Label (optional)" hint="e.g. Sales team, Domain B">
                <Input
                  value={form.label}
                  onChange={(e) => set({ label: e.target.value })}
                />
              </Field>
            </div>
          </details>
        </div>
        <DialogFooter className="gap-2">
          <Button
            variant="outline"
            onClick={() => save(false)}
            disabled={saving}
          >
            Save
          </Button>
          <Button onClick={() => save(true)} disabled={saving}>
            {saving ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Send className="size-4" />
            )}{" "}
            Save & send test
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function BulkAddDialog({
  open,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onSaved: () => void;
}) {
  const { user } = useAuth();
  const [preset, setPreset] = useState<PresetKey>("google");
  const [host, setHost] = useState<string>(PRESETS.google.host);
  const [port, setPort] = useState<string>(String(PRESETS.google.port));
  const [limit, setLimit] = useState("40");
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);

  const lines = text
    .split("\n")
    .map((l) => l.split(/[,\t;]/).map((c) => c.trim()))
    .filter((c) => c[0]?.includes("@") && c[1]);

  async function save() {
    if (!user || !lines.length) return;
    setSaving(true);
    const rows = lines.map(([email, password, name]) => ({
      user_id: user.id,
      from_email: email.toLowerCase(),
      smtp_username: email.toLowerCase(),
      smtp_password: password.replace(/\s+/g, ""),
      sender_name: name || null,
      smtp_host: host,
      smtp_port: Number(port) || 587,
      daily_limit: Number(limit) || 40,
    }));
    const { error } = await supabase.from("smtp_accounts").insert(rows);
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success(
      `Added ${rows.length} accounts. Use "Test" on each to confirm they connect.`,
    );
    setText("");
    onOpenChange(false);
    onSaved();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Bulk add sender accounts</DialogTitle>
          <DialogDescription>
            For teams with many mailboxes on the same provider. One account per
            line.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {(Object.keys(PRESETS) as PresetKey[]).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => {
                  setPreset(p);
                  if (PRESETS[p].host) setHost(PRESETS[p].host);
                  setPort(String(PRESETS[p].port));
                }}
                className={cn(
                  "rounded-lg border px-2 py-2 text-xs font-medium",
                  preset === p
                    ? "border-primary bg-accent text-accent-foreground"
                    : "border-border hover:bg-secondary",
                )}
              >
                {PRESETS[p].label}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-3">
            <Field label="SMTP host">
              <Input value={host} onChange={(e) => setHost(e.target.value)} />
            </Field>
            <Field label="Port">
              <Input value={port} onChange={(e) => setPort(e.target.value)} />
            </Field>
            <Field label="Daily limit each">
              <Input value={limit} onChange={(e) => setLimit(e.target.value)} />
            </Field>
          </div>
          <Field
            label="Accounts"
            hint="email, app password, sender name (optional)"
          >
            <Textarea
              rows={7}
              value={text}
              onChange={(e) => setText(e.target.value)}
              className="font-mono text-xs"
              placeholder={
                "priya@company.com, abcd efgh ijkl mnop, Priya Sharma\nrahul@company.com, qrst uvwx yzab cdef, Rahul Mehta"
              }
            />
          </Field>
          <div className="text-xs text-muted-foreground">
            {lines.length} account(s) ready to add
          </div>
        </div>
        <DialogFooter>
          <Button onClick={save} disabled={saving || !lines.length}>
            {saving && <Loader2 className="size-4 animate-spin" />} Add{" "}
            {lines.length || ""} accounts
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-[13px]">{label}</Label>
      {children}
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}
