import { useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { ShieldCheck, Loader2, Search, Shuffle, Braces } from "lucide-react";
import { analyzeContent } from "@/lib/spam-check";
import { buildVars, renderTemplate, type ContactLike } from "@/lib/template";
import { checkDomainHealth } from "@/lib/sending.functions";
import type { DomainReport } from "@/lib/dns-check.server";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CheckIcon } from "@/components/app/kit";
import { cn } from "@/lib/utils";

// ---------- Spam score ----------

export function SpamScorePanel({
  subject,
  body,
  hasAttachment,
  compact,
}: {
  subject: string;
  body: string;
  hasAttachment?: boolean;
  compact?: boolean;
}) {
  const report = useMemo(
    () => analyzeContent({ subject, body, hasAttachment }),
    [subject, body, hasAttachment],
  );
  const color =
    report.score >= 85
      ? "text-emerald-600"
      : report.score >= 70
        ? "text-lime-600"
        : report.score >= 50
          ? "text-amber-600"
          : "text-red-600";
  const ring =
    report.score >= 85
      ? "#059669"
      : report.score >= 70
        ? "#65a30d"
        : report.score >= 50
          ? "#d97706"
          : "#dc2626";
  const issues = report.checks.filter((c) => c.level !== "pass");
  const passes = report.checks.filter((c) => c.level === "pass");
  return (
    <Card>
      <CardHeader
        icon={ShieldCheck}
        title="Spam check"
        description="Checks your wording for things that send cold email to spam."
      />
      <div className="flex items-center gap-4 px-5 py-4">
        <div className="relative size-16 shrink-0">
          <svg viewBox="0 0 36 36" className="size-16 -rotate-90">
            <circle
              cx="18"
              cy="18"
              r="15.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="3"
              className="text-secondary"
            />
            <circle
              cx="18"
              cy="18"
              r="15.5"
              fill="none"
              stroke={ring}
              strokeWidth="3"
              strokeLinecap="round"
              strokeDasharray={`${(report.score / 100) * 97.4} 97.4`}
            />
          </svg>
          <div
            className={cn(
              "absolute inset-0 grid place-items-center text-lg font-semibold tabular-nums",
              color,
            )}
          >
            {report.score}
          </div>
        </div>
        <div>
          <div className={cn("text-base font-semibold", color)}>
            {report.grade}
          </div>
          <div className="text-xs text-muted-foreground">
            {issues.length === 0
              ? "No problems found in the content."
              : `${issues.length} thing${issues.length > 1 ? "s" : ""} to improve`}
          </div>
        </div>
      </div>
      <ul className="space-y-2.5 border-t border-border px-5 py-4">
        {issues.map((c) => (
          <li key={c.id} className="flex gap-2.5">
            <CheckIcon level={c.level} className="mt-0.5" />
            <div className="min-w-0">
              <div className="text-sm font-medium">{c.title}</div>
              <div className="text-xs text-muted-foreground">{c.detail}</div>
            </div>
          </li>
        ))}
        {!compact &&
          passes.map((c) => (
            <li key={c.id} className="flex gap-2.5">
              <CheckIcon level="pass" className="mt-0.5" />
              <div className="text-sm text-muted-foreground">{c.title}</div>
            </li>
          ))}
      </ul>
    </Card>
  );
}

// ---------- Preview ----------

export function EmailPreview({
  subject,
  body,
  contact,
  fromLabel,
  attachmentName,
}: {
  subject: string;
  body: string;
  contact?: ContactLike | null;
  fromLabel?: string;
  attachmentName?: string | null;
}) {
  const c = contact ?? {
    email: "alex@example.com",
    recruiter_name: "Alex Morgan",
    company_name: "Acme Inc",
    job_title: "Head of Operations",
  };
  const vars = buildVars(c);
  const s = renderTemplate(subject, vars, c.email + ":s");
  const b = renderTemplate(body, vars, c.email);
  return (
    <div className="overflow-hidden rounded-lg border border-border bg-white">
      <div className="space-y-1 border-b border-border bg-secondary/50 px-4 py-3 text-[13px]">
        {fromLabel && (
          <div className="flex gap-2">
            <span className="w-14 shrink-0 text-muted-foreground">From</span>
            <span className="truncate">{fromLabel}</span>
          </div>
        )}
        <div className="flex gap-2">
          <span className="w-14 shrink-0 text-muted-foreground">To</span>
          <span className="truncate">{c.email}</span>
        </div>
        <div className="flex gap-2">
          <span className="w-14 shrink-0 text-muted-foreground">Subject</span>
          <span className="truncate font-medium">
            {s || <em className="text-muted-foreground">No subject</em>}
          </span>
        </div>
      </div>
      <div className="max-h-[420px] overflow-y-auto whitespace-pre-wrap break-words px-4 py-4 font-[Arial,Helvetica,sans-serif] text-sm leading-relaxed text-zinc-800">
        {b || (
          <em className="text-muted-foreground">
            Your message will appear here.
          </em>
        )}
      </div>
      {attachmentName && (
        <div className="border-t border-border px-4 py-2 text-xs text-muted-foreground">
          📎 {attachmentName}
        </div>
      )}
    </div>
  );
}

// ---------- Message editor with variable chips ----------

export function MessageEditor({
  subject,
  body,
  onSubject,
  onBody,
  variables,
  rows = 12,
}: {
  subject: string;
  body: string;
  onSubject: (v: string) => void;
  onBody: (v: string) => void;
  variables: string[];
  rows?: number;
}) {
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const subjectRef = useRef<HTMLInputElement>(null);
  const [lastFocus, setLastFocus] = useState<"subject" | "body">("body");

  function insert(text: string) {
    const el = lastFocus === "subject" ? subjectRef.current : bodyRef.current;
    const value = lastFocus === "subject" ? subject : body;
    const set = lastFocus === "subject" ? onSubject : onBody;
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    const next = value.slice(0, start) + text + value.slice(end);
    set(next);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + text.length, start + text.length);
    });
  }

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="subject">Subject</Label>
        <Input
          id="subject"
          ref={subjectRef}
          value={subject}
          onFocus={() => setLastFocus("subject")}
          onChange={(e) => onSubject(e.target.value)}
          placeholder="Quick question, {{first_name}}"
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="body">Message</Label>
        <Textarea
          id="body"
          ref={bodyRef}
          rows={rows}
          value={body}
          onFocus={() => setLastFocus("body")}
          onChange={(e) => onBody(e.target.value)}
          className="font-[inherit] leading-relaxed"
          placeholder={"{Hi|Hello} {{first_name|there}},\n\n…"}
        />
      </div>
      <div className="rounded-lg border border-dashed border-border bg-secondary/40 p-3">
        <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          <Braces className="size-3.5" /> Click to insert into the{" "}
          {lastFocus === "subject" ? "subject" : "message"}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {variables.map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => insert(`{{${v}}}`)}
              className="rounded-md border border-border bg-card px-2 py-1 font-mono text-xs text-foreground hover:border-primary hover:text-primary"
            >
              {`{{${v}}}`}
            </button>
          ))}
          <button
            type="button"
            onClick={() => insert("{Hi|Hello|Hey}")}
            className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-1 text-xs hover:border-primary hover:text-primary"
          >
            <Shuffle className="size-3" /> Variation
          </button>
        </div>
        <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
          <code className="font-mono">{"{{first_name|there}}"}</code> uses
          “there” when a contact has no first name.{" "}
          <code className="font-mono">{"{Hi|Hello}"}</code> picks one option per
          contact so emails aren't identical.
        </p>
      </div>
    </div>
  );
}

// ---------- Domain health ----------

export function DomainHealth({
  initialDomain,
  autoRun,
}: {
  initialDomain?: string;
  autoRun?: boolean;
}) {
  const check = useServerFn(checkDomainHealth);
  const [domain, setDomain] = useState(initialDomain ?? "");
  const [report, setReport] = useState<DomainReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(d = domain) {
    if (!d.trim()) return;
    setLoading(true);
    setError(null);
    try {
      setReport(
        await check({ data: { domain: d.trim().replace(/^.*@/, "") } }),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (autoRun && initialDomain) void run(initialDomain);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoRun, initialDomain]);

  return (
    <div className="space-y-3">
      {!autoRun && (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void run();
          }}
        >
          <Input
            value={domain}
            onChange={(e) => setDomain(e.target.value)}
            placeholder="yourcompany.com"
          />
          <Button type="submit" disabled={loading || !domain.trim()}>
            {loading ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Search className="size-4" />
            )}{" "}
            Check
          </Button>
        </form>
      )}
      {loading && autoRun && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Checking DNS records…
        </div>
      )}
      {error && <div className="text-sm text-destructive">{error}</div>}
      {report && <DomainReportView report={report} />}
    </div>
  );
}

export function DomainReportView({ report }: { report: DomainReport }) {
  const rows = [
    {
      key: "SPF",
      status: report.spf.status,
      detail: report.spf.detail,
      record: report.spf.record,
    },
    {
      key: "DKIM",
      status: report.dkim.status,
      detail: report.dkim.detail,
      record: null,
    },
    {
      key: "DMARC",
      status: report.dmarc.status,
      detail: report.dmarc.detail,
      record: report.dmarc.record,
    },
    {
      key: "MX",
      status: report.mx.status,
      detail: report.mx.records.length
        ? `Receives mail via ${report.mx.records[0]}`
        : "No MX records — replies to this domain will bounce.",
      record: null,
    },
  ];
  return (
    <div className="space-y-2">
      {report.isFreeMailbox && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <strong>{report.domain}</strong> is a personal mailbox. It works for
          small volumes (keep under ~50/day per account), but for company
          outreach use your own domain (Google Workspace / Microsoft 365) —
          ideally a separate one like{" "}
          <em>try{report.domain.split(".")[0]}.com</em>.
        </div>
      )}
      <div className="divide-y divide-border rounded-lg border border-border">
        {rows.map((r) => (
          <div key={r.key} className="flex gap-3 px-3 py-2.5">
            <CheckIcon level={r.status} className="mt-0.5" />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium">{r.key}</div>
              <div className="text-xs text-muted-foreground">{r.detail}</div>
              {r.record && (
                <code className="mt-1 block truncate font-mono text-[11px] text-muted-foreground">
                  {r.record}
                </code>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
