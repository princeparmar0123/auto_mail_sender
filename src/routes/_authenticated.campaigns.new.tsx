import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  Upload,
  ClipboardList,
  Users,
  PenLine,
  Settings2,
  Rocket,
  ChevronLeft,
  ChevronRight,
  Check,
  Loader2,
  Send,
  FileSpreadsheet,
  X,
  Inbox,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import {
  templatesQuery,
  attachmentsQuery,
  senderAccountsQuery,
  suppressionsQuery,
} from "@/lib/queries";
import {
  parseCsv,
  contactsFromRows,
  contactsFromText,
  isRoleBased,
  type ImportResult,
  type Contact,
} from "@/lib/csv";
import { parseExcelFile } from "@/lib/excel";
import {
  BUILT_IN_VARIABLES,
  extractVariables,
  variablesWithoutFallback,
} from "@/lib/template";
import { splitAcrossAccounts, countsByAccount } from "@/lib/distribute";
import { analyzeContent } from "@/lib/spam-check";
import { sendPreviewEmail } from "@/lib/sending.functions";
import {
  Page,
  PageHeader,
  Card,
  CardHeader,
  Callout,
  CheckIcon,
} from "@/components/app/kit";
import {
  MessageEditor,
  EmailPreview,
  SpamScorePanel,
} from "@/components/app/email-tools";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { APP_NAME } from "@/lib/brand";

export const Route = createFileRoute("/_authenticated/campaigns/new")({
  head: () => ({ meta: [{ title: `New campaign — ${APP_NAME}` }] }),
  component: NewCampaign,
});

const STEPS = [
  { key: "contacts", label: "Contacts", icon: Users },
  { key: "message", label: "Message", icon: PenLine },
  { key: "sending", label: "Sending", icon: Settings2 },
  { key: "review", label: "Review & launch", icon: Rocket },
] as const;

const SPEEDS = {
  careful: {
    label: "Careful",
    min: 90,
    max: 180,
    desc: "1 email every 1.5–3 min per account. Best for new mailboxes.",
  },
  normal: {
    label: "Normal",
    min: 45,
    max: 120,
    desc: "1 email every 45s–2 min per account. Recommended.",
  },
  faster: {
    label: "Faster",
    min: 20,
    max: 60,
    desc: "1 email every 20–60s per account. Warmed-up accounts only.",
  },
} as const;
type SpeedKey = keyof typeof SPEEDS;

const DEFAULT_BODY = `{Hi|Hello} {{first_name|there}},

I noticed {{company|your team}} … (one line on why you're reaching out to them specifically).

We help companies like yours … (one line on the result you deliver).

Would it be worth a quick 15-minute call next week?

Best,
Your name

P.S. Not the right person? Just reply and let me know and I won't follow up.`;

function NewCampaign() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { data: templates = [] } = useQuery(templatesQuery);
  const { data: attachments = [] } = useQuery(attachmentsQuery);
  const { data: senders } = useQuery(senderAccountsQuery);
  const { data: suppressions = [] } = useQuery(suppressionsQuery);
  const sendPreview = useServerFn(sendPreviewEmail);

  const [step, setStep] = useState(0);
  const [name, setName] = useState("");

  // Contacts
  const [source, setSource] = useState<"csv" | "excel" | "paste">("csv");
  const [fileName, setFileName] = useState<string | null>(null);
  const [imported, setImported] = useState<ImportResult | null>(null);
  const [pasted, setPasted] = useState("");
  const [skipRoleBased, setSkipRoleBased] = useState(false);
  // Excel source: which sheet columns become each contact's subject and body
  const [subjectColumn, setSubjectColumn] = useState("email_body");
  const [bodyColumn, setBodyColumn] = useState("email_body");

  // Message
  const [templateId, setTemplateId] = useState<string>("none");
  const [subject, setSubject] = useState(
    "Quick question, {{first_name|there}}",
  );
  const [body, setBody] = useState(DEFAULT_BODY);
  const [previewIndex, setPreviewIndex] = useState(0);

  // Sending
  const accounts = senders?.accounts ?? [];
  const usage = senders?.usage ?? {};
  const activeAccounts = accounts.filter((a) => a.is_active);
  const [selectedAccounts, setSelectedAccounts] = useState<string[] | null>(
    null,
  );
  const chosenAccountIds = selectedAccounts ?? activeAccounts.map((a) => a.id);
  const [speed, setSpeed] = useState<SpeedKey>("normal");
  const [attachmentId, setAttachmentId] = useState("none");

  // Review
  const [testTo, setTestTo] = useState(user?.email ?? "");
  const [testing, setTesting] = useState(false);
  const [creating, setCreating] = useState(false);

  const blocked = useMemo(
    () => new Set(suppressions.map((s) => s.email.toLowerCase())),
    [suppressions],
  );
  const result =
    source === "paste"
      ? pasted.trim()
        ? contactsFromText(pasted)
        : null
      : imported;
  const contacts: Contact[] = useMemo(() => {
    if (!result) return [];
    return result.valid.filter(
      (c) =>
        !blocked.has(c.email) &&
        !(skipRoleBased && isRoleBased(c.email)) &&
        // Excel rows need a value in the chosen subject and body columns
        (source !== "excel" ||
          (!!c.fields[subjectColumn]?.trim() &&
            !!c.fields[bodyColumn]?.trim())),
    );
  }, [result, blocked, skipRoleBased, source, subjectColumn, bodyColumn]);
  const blockedCount = result
    ? result.valid.filter((c) => blocked.has(c.email)).length
    : 0;

  const columns = result?.columns ?? [];
  const variables = [
    ...new Set([
      ...BUILT_IN_VARIABLES,
      ...columns.filter((c) => !/email/.test(c)),
    ]),
  ];
  const previewContact = contacts[previewIndex % Math.max(1, contacts.length)];
  const previewLike = previewContact
    ? {
        email: previewContact.email,
        recruiter_name: previewContact.name,
        company_name: previewContact.company,
        job_title: previewContact.title,
        custom_fields: contactFields(previewContact),
      }
    : null;
  const attachment = attachments.find((a) => a.id === attachmentId);
  const chosenAccounts = activeAccounts.filter((a) =>
    chosenAccountIds.includes(a.id),
  );
  const capacityLeft = chosenAccounts.reduce(
    (s, a) => s + Math.max(0, a.daily_limit - (usage[a.id] ?? 0)),
    0,
  );
  const dailyCapacity = chosenAccounts.reduce((s, a) => s + a.daily_limit, 0);

  // Auto-split: assign every contact to a sender account, balanced by remaining capacity.
  const [autoSplit, setAutoSplit] = useState(true);
  const splitPlan = useMemo(
    () =>
      autoSplit
        ? splitAcrossAccounts(
            contacts.length,
            chosenAccounts.map((a) => ({
              id: a.id,
              capacity: Math.max(0, a.daily_limit - (usage[a.id] ?? 0)),
            })),
          )
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [autoSplit, contacts.length, chosenAccountIds.join(","), senders],
  );
  const splitCounts = useMemo(() => countsByAccount(splitPlan), [splitPlan]);
  const avgDelay = (SPEEDS[speed].min + SPEEDS[speed].max) / 2;
  const estMinutes = chosenAccounts.length
    ? Math.ceil(
        (Math.min(contacts.length, capacityLeft) * avgDelay) /
          chosenAccounts.length /
          60,
      )
    : 0;
  const daysNeeded = dailyCapacity
    ? Math.ceil(contacts.length / dailyCapacity)
    : 0;

  // Variables used without fallback that most contacts don't have
  const missingVars = useMemo(() => {
    const used = variablesWithoutFallback(subject, body);
    if (!contacts.length) return [];
    return used
      .map((v) => {
        const empty = contacts.filter((c) => {
          const vals: Record<string, string> = {
            ...c.fields,
            email: c.email,
            name: c.name,
            company: c.company,
            company_name: c.company,
            title: c.title,
            job_title: c.title,
            first_name: c.fields.first_name || c.name.split(" ")[0] || "",
            last_name:
              c.fields.last_name || c.name.split(" ").slice(1).join(" "),
          };
          return !vals[v];
        }).length;
        return { v, empty };
      })
      .filter((x) => x.empty > 0);
  }, [subject, body, contacts]);

  const spam = useMemo(
    () => analyzeContent({ subject, body, hasAttachment: !!attachment }),
    [subject, body, attachment],
  );

  // Excel campaigns: each contact's subject and body come from their own row.
  const sheetMode = source === "excel" && !!imported;
  const previewFields = previewContact ? contactFields(previewContact) : null;
  const shownSubject =
    sheetMode && previewFields ? (previewFields.email_subject ?? "") : subject;
  const shownBody =
    sheetMode && previewFields ? (previewFields.email_body ?? "") : body;

  function onFile(file: File | undefined) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const { headers, rows } = parseCsv(String(reader.result));
      if (!headers.length) return toast.error("That file looks empty.");
      const r = contactsFromRows(headers, rows);
      if (!r.valid.length)
        return toast.error(
          "No email addresses found. Make sure there's an 'email' column.",
        );
      setImported(r);
      setFileName(file.name);
      if (!name)
        setName(file.name.replace(/\.csv$/i, "").replace(/[_-]+/g, " "));
      setPreviewIndex(0);
    };
    reader.readAsText(file);
  }

  async function onExcel(file: File | undefined) {
    if (!file) return;
    try {
      const { headers, rows } = await parseExcelFile(file);
      if (!headers.length) return toast.error("That sheet looks empty.");
      const r = contactsFromRows(headers, rows);
      if (!r.valid.length)
        return toast.error(
          "No email addresses found. The first sheet needs an 'email' column.",
        );
      setImported(r);
      setFileName(file.name);
      if (!name)
        setName(file.name.replace(/\.xlsx?$/i, "").replace(/[_-]+/g, " "));
      const def = r.columns.includes("email_body")
        ? "email_body"
        : (r.columns[0] ?? "");
      setSubjectColumn(def);
      setBodyColumn(def);
      setPreviewIndex(0);
    } catch {
      toast.error(
        "Could not read this Excel file. Save it as .xlsx and try again.",
      );
    }
  }

  // Excel contacts: map the chosen columns onto the subject/body fields used when sending.
  function contactFields(c: Contact): Record<string, string> {
    if (source !== "excel") return c.fields;
    return {
      ...c.fields,
      email_subject: c.fields[subjectColumn] ?? "",
      email_body: c.fields[bodyColumn] ?? "",
    };
  }

  function pickTemplate(id: string) {
    setTemplateId(id);
    const t = templates.find((x) => x.id === id);
    if (t) {
      setSubject(t.subject);
      setBody(t.body);
    }
  }

  const canNext = [
    contacts.length > 0,
    subject.trim().length > 0 && body.trim().length > 0,
    chosenAccounts.length > 0,
    true,
  ];

  async function sendTest() {
    if (!testTo.includes("@"))
      return toast.error("Enter an email to send the test to.");
    setTesting(true);
    try {
      const r = await sendPreview({
        data: {
          to: testTo,
          subject,
          body,
          accountId: chosenAccounts[0]?.id,
          contact: previewLike
            ? { ...previewLike, custom_fields: contactFields(previewContact!) }
            : undefined,
          attachmentId: attachment?.id,
        },
      });
      toast.success(
        `Test sent to ${r.sentTo} from ${r.from}. Check whether it landed in Inbox or Spam.`,
      );
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setTesting(false);
    }
  }

  async function create(start: boolean) {
    if (!user) return;
    if (!name.trim()) {
      setStep(3);
      return toast.error("Give your campaign a name.");
    }
    setCreating(true);
    const { data: campaign, error } = await supabase
      .from("campaigns")
      .insert({
        user_id: user.id,
        name: name.trim(),
        template_id: templateId === "none" ? null : templateId,
        subject,
        body,
        resume_id: attachment?.id ?? null,
        smtp_account_ids: chosenAccountIds,
        min_delay_seconds: SPEEDS[speed].min,
        max_delay_seconds: SPEEDS[speed].max,
        total_recipients: contacts.length,
        status: start ? "sending" : "draft",
        started_at: start ? new Date().toISOString() : null,
        next_send_at: start ? new Date().toISOString() : null,
      })
      .select("id")
      .single();
    if (error || !campaign) {
      setCreating(false);
      return toast.error(error?.message ?? "Could not create campaign");
    }
    const rows = contacts.map((c, i) => ({
      campaign_id: campaign.id,
      user_id: user.id,
      email: c.email,
      recruiter_name: c.name || null,
      company_name: c.company || null,
      job_title: c.title || null,
      custom_fields: contactFields(c),
      smtp_account_id: autoSplit ? (splitPlan[i] ?? null) : null,
    }));
    for (let i = 0; i < rows.length; i += 500) {
      const { error: rErr } = await supabase
        .from("campaign_recipients")
        .insert(rows.slice(i, i + 500));
      if (rErr) {
        setCreating(false);
        await supabase.from("campaigns").delete().eq("id", campaign.id);
        return toast.error(rErr.message);
      }
    }
    toast.success(start ? "Campaign started" : "Saved as draft");
    navigate({ to: "/campaigns/$id", params: { id: campaign.id } });
  }

  return (
    <Page size="xl">
      <PageHeader
        title="New campaign"
        description="Four quick steps. Nothing is sent until you press Start sending."
        actions={
          <Link to="/campaigns">
            <Button variant="ghost">
              <X className="size-4" /> Cancel
            </Button>
          </Link>
        }
      />

      {/* Stepper */}
      <ol className="mb-6 grid grid-cols-4 gap-2">
        {STEPS.map((s, i) => {
          const done = i < step;
          const current = i === step;
          const reachable = i <= step || canNext.slice(0, i).every(Boolean);
          return (
            <li key={s.key}>
              <button
                type="button"
                disabled={!reachable}
                onClick={() => reachable && setStep(i)}
                className={cn(
                  "flex w-full items-center gap-2.5 rounded-lg border px-3 py-2.5 text-left transition-colors",
                  current
                    ? "border-primary bg-accent"
                    : done
                      ? "border-border bg-card hover:bg-secondary"
                      : "border-border bg-card opacity-70",
                )}
              >
                <span
                  className={cn(
                    "grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold",
                    done
                      ? "bg-emerald-500 text-white"
                      : current
                        ? "bg-primary text-primary-foreground"
                        : "bg-secondary text-muted-foreground",
                  )}
                >
                  {done ? <Check className="size-3.5" /> : i + 1}
                </span>
                <span
                  className={cn(
                    "hidden truncate text-sm font-medium sm:block",
                    current ? "text-accent-foreground" : "text-foreground",
                  )}
                >
                  {s.label}
                </span>
              </button>
            </li>
          );
        })}
      </ol>

      {/* STEP 1: Contacts */}
      {step === 0 && (
        <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
          <Card>
            <CardHeader
              icon={Users}
              title="Who are you emailing?"
              description="Upload a CSV from your CRM / spreadsheet, or paste a list of emails."
            />
            <div className="space-y-4 p-5">
              <div className="inline-flex rounded-lg border border-border bg-secondary p-1">
                {(["csv", "excel", "paste"] as const).map((s) => (
                  <button
                    key={s}
                    onClick={() => setSource(s)}
                    className={cn(
                      "flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium",
                      source === s
                        ? "bg-card shadow-sm"
                        : "text-muted-foreground",
                    )}
                  >
                    {s === "csv" ? (
                      <FileSpreadsheet className="size-4" />
                    ) : (
                      <ClipboardList className="size-4" />
                    )}
                    {s === "csv"
                      ? "Upload CSV"
                      : s === "excel"
                        ? "Upload Excel"
                        : "Paste emails"}
                  </button>
                ))}
              </div>

              {source === "csv" || source === "excel" ? (
                <label
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (source === "excel")
                      void onExcel(e.dataTransfer.files?.[0]);
                    else onFile(e.dataTransfer.files?.[0]);
                  }}
                  className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-border bg-secondary/40 px-6 py-10 text-center hover:border-primary/50 hover:bg-accent/40"
                >
                  <Upload className="size-6 text-muted-foreground" />
                  <div className="text-sm font-medium">
                    {fileName
                      ? `Loaded ${fileName} — click to replace`
                      : "Drop your CSV here or click to browse"}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    Needs an <code className="font-mono">email</code> column.
                    Every other column (first_name, company, city…) becomes a{" "}
                    {"{{variable}}"}.
                  </div>
                  <input
                    type="file"
                    accept={source === "excel" ? ".xlsx" : ".csv,text/csv"}
                    className="hidden"
                    onChange={(e) =>
                      source === "excel"
                        ? void onExcel(e.target.files?.[0])
                        : onFile(e.target.files?.[0])
                    }
                  />
                </label>
              ) : (
                <div className="space-y-1.5">
                  <Textarea
                    rows={9}
                    value={pasted}
                    onChange={(e) => setPasted(e.target.value)}
                    className="font-mono text-xs"
                    placeholder={
                      "anita@acme.com\nRaj Patel <raj@globex.com>\nsam@initech.io, lee@umbrella.com"
                    }
                  />
                  <p className="text-xs text-muted-foreground">
                    One per line or comma-separated. “Name &lt;email&gt;” fills{" "}
                    {"{{first_name}}"} too.
                  </p>
                </div>
              )}

              {source === "excel" && imported && (
                <div className="space-y-3 rounded-lg border border-border bg-secondary/40 p-4">
                  <div className="text-xs font-medium text-muted-foreground">
                    Map sheet columns to the email
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label className="text-[13px]">Subject comes from</Label>
                      <Select
                        value={subjectColumn}
                        onValueChange={setSubjectColumn}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {imported.columns.map((c) => (
                            <SelectItem key={c} value={c}>
                              {c}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-[13px]">Body comes from</Label>
                      <Select value={bodyColumn} onValueChange={setBodyColumn}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {imported.columns.map((c) => (
                            <SelectItem key={c} value={c}>
                              {c}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Each row's email goes to that row's address, using the text
                    from the columns above. Rows with an empty subject or body
                    are skipped.
                  </p>
                </div>
              )}

              {result && result.valid.length > 0 && (
                <div className="overflow-hidden rounded-lg border border-border">
                  <div className="border-b border-border bg-secondary/50 px-3 py-2 text-xs font-medium text-muted-foreground">
                    Preview (first 5 contacts)
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-border text-left text-muted-foreground">
                          {columns.slice(0, 6).map((c) => (
                            <th
                              key={c}
                              className="whitespace-nowrap px-3 py-2 font-medium"
                            >
                              {c}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {result.valid.slice(0, 5).map((c) => (
                          <tr key={c.email}>
                            {columns.slice(0, 6).map((col) => (
                              <td
                                key={col}
                                className="max-w-[180px] truncate whitespace-nowrap px-3 py-2"
                              >
                                {c.fields[col] || (
                                  <span className="text-muted-foreground">
                                    —
                                  </span>
                                )}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          </Card>

          <div className="space-y-4">
            <Card className="p-5">
              <div className="text-xs font-medium text-muted-foreground">
                Ready to email
              </div>
              {result &&
                result.columns.includes("email_subject") &&
                result.columns.includes("email_body") && (
                  <div className="mt-3 rounded-md bg-accent px-3 py-2 text-xs text-accent-foreground">
                    Your CSV has its own subject and body for each contact. Each
                    contact gets their own email; the message in the next step
                    is only a fallback.
                  </div>
                )}
              <div className="mt-1 text-4xl font-semibold tabular-nums">
                {contacts.length}
              </div>
              {result && (
                <ul className="mt-4 space-y-2 text-sm">
                  <SummaryRow
                    level="pass"
                    label="Valid emails"
                    value={result.valid.length}
                  />
                  {result.duplicates > 0 && (
                    <SummaryRow
                      level="info"
                      label="Duplicates removed"
                      value={result.duplicates}
                    />
                  )}
                  {result.invalid.length > 0 && (
                    <SummaryRow
                      level="fail"
                      label="Invalid / missing email"
                      value={result.invalid.length}
                    />
                  )}
                  {blockedCount > 0 && (
                    <SummaryRow
                      level="warn"
                      label="On your blocklist (skipped)"
                      value={blockedCount}
                    />
                  )}
                  {result.roleBased > 0 && (
                    <SummaryRow
                      level="warn"
                      label="Generic (info@, sales@…)"
                      value={result.roleBased}
                    />
                  )}
                </ul>
              )}
              {result && result.roleBased > 0 && (
                <label className="mt-4 flex items-start gap-2 text-sm">
                  <Checkbox
                    checked={skipRoleBased}
                    onCheckedChange={(v) => setSkipRoleBased(Boolean(v))}
                    className="mt-0.5"
                  />
                  <span>
                    Skip generic addresses
                    <span className="block text-xs text-muted-foreground">
                      They rarely reply and get flagged as spam more often.
                    </span>
                  </span>
                </label>
              )}
            </Card>
            {result && result.invalid.length > 0 && (
              <Card className="p-4">
                <div className="mb-2 text-xs font-medium text-muted-foreground">
                  Skipped rows
                </div>
                <ul className="max-h-40 space-y-1 overflow-y-auto text-xs">
                  {result.invalid.slice(0, 50).map((r) => (
                    <li key={r.row} className="flex justify-between gap-2">
                      <span className="truncate font-mono">
                        {r.value || `row ${r.row}`}
                      </span>
                      <span className="shrink-0 text-muted-foreground">
                        {r.reason}
                      </span>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </div>
        </div>
      )}

      {/* STEP 2: Message */}
      {step === 1 && (
        <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
          <Card>
            <CardHeader
              icon={PenLine}
              title="Write your email"
              description="Short, personal and plain-text gets the best inbox placement."
              actions={
                templates.length > 0 &&
                !sheetMode && (
                  <Select value={templateId} onValueChange={pickTemplate}>
                    <SelectTrigger className="h-8 w-48 text-xs">
                      <SelectValue placeholder="Load a template" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Write from scratch</SelectItem>
                      {templates.map((t) => (
                        <SelectItem key={t.id} value={t.id}>
                          {t.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )
              }
            />
            <div className="space-y-4 p-5">
              {sheetMode ? (
                <Callout
                  tone="info"
                  title="Subject and body come from your Excel sheet"
                >
                  Each contact gets the subject from column “{subjectColumn}”
                  and the body from column “{bodyColumn}” in their own row. The
                  preview on the right shows the real text. To change an email,
                  edit the Excel file and upload it again.
                </Callout>
              ) : (
                <MessageEditor
                  subject={subject}
                  body={body}
                  onSubject={setSubject}
                  onBody={setBody}
                  variables={variables}
                  rows={14}
                />
              )}
              {!sheetMode && missingVars.length > 0 && (
                <Callout tone="warn" title="Some contacts are missing values">
                  {missingVars.map((m) => (
                    <div key={m.v}>
                      <code className="font-mono">{`{{${m.v}}}`}</code> is empty
                      for {m.empty} of {contacts.length} contacts. Add a
                      fallback like{" "}
                      <code className="font-mono">{`{{${m.v}|there}}`}</code>.
                    </div>
                  ))}
                </Callout>
              )}
            </div>
          </Card>
          <div className="space-y-4">
            <Card className="p-4">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground">
                  Preview{" "}
                  {contacts.length
                    ? `· contact ${(previewIndex % contacts.length) + 1} of ${contacts.length}`
                    : ""}
                </span>
                <div className="flex gap-1">
                  <Button
                    variant="outline"
                    size="icon"
                    className="size-7"
                    onClick={() =>
                      setPreviewIndex(
                        (i) =>
                          (i - 1 + contacts.length) %
                          Math.max(1, contacts.length),
                      )
                    }
                  >
                    <ChevronLeft className="size-3.5" />
                  </Button>
                  <Button
                    variant="outline"
                    size="icon"
                    className="size-7"
                    onClick={() =>
                      setPreviewIndex(
                        (i) => (i + 1) % Math.max(1, contacts.length),
                      )
                    }
                  >
                    <ChevronRight className="size-3.5" />
                  </Button>
                </div>
              </div>
              <EmailPreview
                subject={shownSubject}
                body={shownBody}
                contact={previewLike}
                fromLabel={
                  chosenAccounts[0]
                    ? `${chosenAccounts[0].sender_name ?? ""} <${chosenAccounts[0].from_email}>`
                    : undefined
                }
              />
            </Card>
            <SpamScorePanel
              subject={shownSubject}
              body={shownBody}
              hasAttachment={!!attachment}
              compact
            />
          </div>
        </div>
      )}

      {/* STEP 3: Sending */}
      {step === 2 && (
        <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
          <div className="space-y-6">
            <Card>
              <CardHeader
                icon={Inbox}
                title="Send from"
                description="Contacts are split automatically across the selected accounts. Each account respects its own daily limit."
                actions={
                  <button
                    type="button"
                    onClick={() => setAutoSplit((v) => !v)}
                    className={cn(
                      "rounded-md border px-2.5 py-1 text-xs font-medium",
                      autoSplit
                        ? "border-primary bg-accent text-accent-foreground"
                        : "border-border text-muted-foreground hover:bg-secondary",
                    )}
                  >
                    Auto-split: {autoSplit ? "On" : "Off"}
                  </button>
                }
              />
              <div className="p-5">
                {activeAccounts.length === 0 ? (
                  <Callout tone="warn" title="No sender accounts yet">
                    <Link to="/senders" className="font-medium underline">
                      Add a sender account
                    </Link>{" "}
                    first, then come back. Your contacts and message are kept
                    while this tab stays open.
                  </Callout>
                ) : (
                  <div className="space-y-2">
                    {activeAccounts.map((a) => {
                      const checked = chosenAccountIds.includes(a.id);
                      const left = Math.max(
                        0,
                        a.daily_limit - (usage[a.id] ?? 0),
                      );
                      return (
                        <label
                          key={a.id}
                          className={cn(
                            "flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5",
                            checked
                              ? "border-primary/50 bg-accent/50"
                              : "border-border",
                          )}
                        >
                          <Checkbox
                            checked={checked}
                            onCheckedChange={(v) =>
                              setSelectedAccounts(
                                v
                                  ? [...chosenAccountIds, a.id]
                                  : chosenAccountIds.filter(
                                      (id) => id !== a.id,
                                    ),
                              )
                            }
                          />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-medium">
                              {a.sender_name || a.from_email}
                            </div>
                            <div className="truncate text-xs text-muted-foreground">
                              {a.from_email}
                            </div>
                          </div>
                          <div className="text-right text-xs">
                            <div className="font-medium tabular-nums">
                              {left} left today
                            </div>
                            <div className="text-muted-foreground">
                              limit {a.daily_limit}/day
                            </div>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            </Card>

            <Card>
              <CardHeader
                icon={Settings2}
                title="Sending speed"
                description="Random gaps between emails look human and protect your accounts."
              />
              <div className="grid gap-2 p-5 sm:grid-cols-3">
                {(Object.keys(SPEEDS) as SpeedKey[]).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setSpeed(k)}
                    className={cn(
                      "rounded-lg border p-3 text-left",
                      speed === k
                        ? "border-primary bg-accent"
                        : "border-border hover:bg-secondary",
                    )}
                  >
                    <div className="text-sm font-medium">
                      {SPEEDS[k].label}{" "}
                      {k === "normal" && (
                        <span className="text-xs font-normal text-muted-foreground">
                          (recommended)
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      {SPEEDS[k].desc}
                    </div>
                  </button>
                ))}
              </div>
            </Card>

            <Card>
              <CardHeader
                title="Attachment (optional)"
                description="Not recommended for a first cold email — attachments from unknown senders are often filtered."
              />
              <div className="p-5">
                <Select value={attachmentId} onValueChange={setAttachmentId}>
                  <SelectTrigger className="max-w-sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">No attachment</SelectItem>
                    {attachments.map((a) => (
                      <SelectItem key={a.id} value={a.id}>
                        {a.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </Card>
          </div>

          <Card className="h-fit p-5">
            <div className="text-xs font-medium text-muted-foreground">
              Estimate
            </div>
            <dl className="mt-3 space-y-3 text-sm">
              <EstRow label="Contacts" value={contacts.length} />
              <EstRow label="Sender accounts" value={chosenAccounts.length} />
              {autoSplit && chosenAccounts.length > 0 && (
                <div className="space-y-1.5 rounded-md bg-secondary/60 p-2.5">
                  <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                    Auto-split by account
                  </div>
                  {chosenAccounts.map((a) => (
                    <div
                      key={a.id}
                      className="flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="truncate">{a.from_email}</span>
                      <span className="shrink-0 font-medium tabular-nums">
                        {splitCounts.get(a.id) ?? 0} contacts
                      </span>
                    </div>
                  ))}
                </div>
              )}
              <EstRow
                label="Can send right now"
                value={`${Math.min(capacityLeft, contacts.length)} emails`}
              />
              <EstRow
                label="Time for that batch"
                value={
                  estMinutes
                    ? estMinutes > 90
                      ? `~${Math.round(estMinutes / 60)} h`
                      : `~${estMinutes} min`
                    : "—"
                }
              />
              <EstRow
                label="Days to finish"
                value={
                  daysNeeded
                    ? `${daysNeeded} day${daysNeeded > 1 ? "s" : ""}`
                    : "—"
                }
              />
            </dl>
            {contacts.length > capacityLeft && chosenAccounts.length > 0 && (
              <p className="mt-4 rounded-md bg-secondary px-3 py-2 text-xs text-muted-foreground">
                The campaign pauses automatically when daily limits are reached.
                Press Resume the next day to continue.
              </p>
            )}
          </Card>
        </div>
      )}

      {/* STEP 4: Review */}
      {step === 3 && (
        <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
          <div className="space-y-6">
            <Card className="p-5">
              <Label htmlFor="cname">Campaign name</Label>
              <Input
                id="cname"
                className="mt-1.5"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Q1 SaaS founders — Mumbai"
              />
            </Card>
            <Card>
              <CardHeader icon={Check} title="Pre-flight checklist" />
              <ul className="space-y-3 p-5 text-sm">
                <ChecklistItem
                  ok={contacts.length > 0}
                  label={`${contacts.length} contacts ready`}
                />
                <ChecklistItem
                  ok={chosenAccounts.length > 0}
                  label={`${chosenAccounts.length} sender account${chosenAccounts.length === 1 ? "" : "s"} selected`}
                />
                <ChecklistItem
                  ok={spam.score >= 70}
                  warn={spam.score >= 50}
                  label={`Spam check: ${spam.score}/100 (${spam.grade})`}
                  action={
                    spam.score < 70 ? (
                      <button
                        className="text-primary underline"
                        onClick={() => setStep(1)}
                      >
                        Improve
                      </button>
                    ) : null
                  }
                />
                <ChecklistItem
                  ok={missingVars.length === 0}
                  warn
                  label={
                    missingVars.length
                      ? "Some variables are empty for some contacts"
                      : "All variables have values or fallbacks"
                  }
                />
                <ChecklistItem
                  ok={!attachment}
                  warn
                  label={
                    attachment
                      ? `Attachment: ${attachment.name}`
                      : "No attachment"
                  }
                />
                <ChecklistItem
                  ok={SPEEDS[speed].min >= 45}
                  warn
                  label={`Speed: ${SPEEDS[speed].label}`}
                />
              </ul>
            </Card>
            <Card>
              <CardHeader
                icon={Send}
                title="Send yourself a test first"
                description="Check it lands in Inbox (not Spam/Promotions) before launching. Tip: send to the address shown on mail-tester.com for a full report."
              />
              <div className="flex flex-col gap-2 p-5 sm:flex-row">
                <Input
                  type="email"
                  value={testTo}
                  onChange={(e) => setTestTo(e.target.value)}
                  placeholder="you@company.com"
                />
                <Button
                  variant="outline"
                  onClick={sendTest}
                  disabled={testing || !chosenAccounts.length}
                >
                  {testing ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Send className="size-4" />
                  )}{" "}
                  Send test
                </Button>
              </div>
            </Card>
          </div>
          <div className="space-y-4">
            <Card className="p-4">
              <div className="mb-3 text-xs font-medium text-muted-foreground">
                What contact #1 receives
              </div>
              <EmailPreview
                subject={shownSubject}
                body={shownBody}
                contact={previewLike}
                attachmentName={attachment?.name}
                fromLabel={
                  chosenAccounts[0]
                    ? `${chosenAccounts[0].sender_name ?? ""} <${chosenAccounts[0].from_email}>`
                    : undefined
                }
              />
            </Card>
          </div>
        </div>
      )}

      {/* Footer nav */}
      <div className="sticky bottom-0 z-10 -mx-4 mt-8 flex items-center justify-between border-t border-border bg-background/95 px-4 py-4 backdrop-blur sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
        <Button
          variant="ghost"
          onClick={() => setStep((s) => Math.max(0, s - 1))}
          disabled={step === 0}
        >
          <ChevronLeft className="size-4" /> Back
        </Button>
        {step < 3 ? (
          <Button
            onClick={() => setStep((s) => s + 1)}
            disabled={!canNext[step]}
          >
            Continue <ChevronRight className="size-4" />
          </Button>
        ) : (
          <div className="flex gap-2">
            <Button
              variant="outline"
              onClick={() => create(false)}
              disabled={creating}
            >
              Save as draft
            </Button>
            <Button
              onClick={() => create(true)}
              disabled={creating || !contacts.length || !chosenAccounts.length}
            >
              {creating ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Rocket className="size-4" />
              )}{" "}
              Start sending
            </Button>
          </div>
        )}
      </div>
    </Page>
  );
}

function SummaryRow({
  level,
  label,
  value,
}: {
  level: "pass" | "warn" | "fail" | "info";
  label: string;
  value: number;
}) {
  return (
    <li className="flex items-center gap-2">
      <CheckIcon level={level} />
      <span className="flex-1 text-muted-foreground">{label}</span>
      <span className="font-medium tabular-nums">{value}</span>
    </li>
  );
}

function EstRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium tabular-nums">{value}</dd>
    </div>
  );
}

function ChecklistItem({
  ok,
  warn,
  label,
  action,
}: {
  ok: boolean;
  warn?: boolean;
  label: string;
  action?: React.ReactNode;
}) {
  return (
    <li className="flex items-center gap-2.5">
      <CheckIcon level={ok ? "pass" : warn ? "warn" : "fail"} />
      <span className="flex-1">{label}</span>
      {action}
    </li>
  );
}
