import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ShieldCheck, Globe, PenLine, BookOpen } from "lucide-react";
import { senderAccountsQuery } from "@/lib/queries";
import {
  Page,
  PageHeader,
  Card,
  CardHeader,
  CheckIcon,
} from "@/components/app/kit";
import { DomainHealth, SpamScorePanel } from "@/components/app/email-tools";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { APP_NAME } from "@/lib/brand";

export const Route = createFileRoute("/_authenticated/deliverability")({
  head: () => ({ meta: [{ title: `Deliverability — ${APP_NAME}` }] }),
  component: DeliverabilityPage,
});

const PRACTICES: { title: string; detail: string; auto?: boolean }[] = [
  {
    title: "Random delay between emails",
    detail:
      "Sends are spaced out with random gaps so they don't look like a blast.",
    auto: true,
  },
  {
    title: "Daily limit per mailbox",
    detail:
      "Each sender account stops at its own limit; campaigns pause and resume later.",
    auto: true,
  },
  {
    title: "Rotation across accounts",
    detail: "Volume is spread over all selected mailboxes evenly.",
    auto: true,
  },
  {
    title: "Unsubscribe header",
    detail:
      "Every email has a List-Unsubscribe header so people can opt out instead of pressing ‘Spam’.",
    auto: true,
  },
  {
    title: "Bounces auto-blocked",
    detail:
      "Addresses that hard-bounce are added to the blocklist and never emailed again.",
    auto: true,
  },
  {
    title: "Plain, image-free emails",
    detail:
      "No tracking pixels or heavy HTML — those are a common spam signal for cold email.",
    auto: true,
  },
  {
    title: "Use a separate sending domain",
    detail:
      "e.g. getyourcompany.com — protects your main domain's reputation if something goes wrong.",
  },
  {
    title: "Warm up new mailboxes",
    detail:
      "Start at 10–20 emails/day and increase by ~5 a day over 2–3 weeks.",
  },
  {
    title: "Verify your list",
    detail:
      "Bounce rate above 3% hurts reputation fast. Clean lists with a verifier before uploading.",
  },
  {
    title: "Keep it short and personal",
    detail:
      "50–150 words, one clear question, no attachments or link shorteners in the first email.",
  },
];

function DeliverabilityPage() {
  const { data } = useQuery(senderAccountsQuery);
  const domains = [
    ...new Set(
      (data?.accounts ?? [])
        .map((a) => a.from_email.split("@")[1])
        .filter(Boolean),
    ),
  ];
  const [selected, setSelected] = useState<string | null>(null);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");

  return (
    <Page>
      <PageHeader
        title="Deliverability"
        description="Make sure your emails land in the inbox, not spam."
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader
            icon={Globe}
            title="Domain check"
            description="Checks the DNS records Gmail, Outlook and Yahoo use to trust your emails."
          />
          <div className="space-y-4 p-5">
            {domains.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                <span className="mr-1 self-center text-xs text-muted-foreground">
                  Your sending domains:
                </span>
                {domains.map((d) => (
                  <button
                    key={d}
                    onClick={() => setSelected(d)}
                    className={cn(
                      "rounded-md border px-2 py-1 text-xs",
                      selected === d
                        ? "border-primary bg-accent text-accent-foreground"
                        : "border-border hover:bg-secondary",
                    )}
                  >
                    {d}
                  </button>
                ))}
              </div>
            )}
            {selected ? (
              <DomainHealth key={selected} initialDomain={selected} autoRun />
            ) : (
              <DomainHealth />
            )}
            <details className="rounded-lg border border-border px-3 py-2 text-sm">
              <summary className="cursor-pointer font-medium">
                How do I fix a failing record?
              </summary>
              <div className="mt-2 space-y-2 text-xs leading-relaxed text-muted-foreground">
                <p>
                  <strong className="text-foreground">SPF</strong> — add a TXT
                  record on your domain. Google Workspace:{" "}
                  <code className="font-mono">
                    v=spf1 include:_spf.google.com ~all
                  </code>
                  . Microsoft 365:{" "}
                  <code className="font-mono">
                    v=spf1 include:spf.protection.outlook.com ~all
                  </code>
                  . Only one SPF record per domain.
                </p>
                <p>
                  <strong className="text-foreground">DKIM</strong> — turn it on
                  in your provider's admin (Google Admin → Apps → Gmail →
                  Authenticate email; Microsoft Defender → DKIM), then add the
                  record they give you.
                </p>
                <p>
                  <strong className="text-foreground">DMARC</strong> — add a TXT
                  record at{" "}
                  <code className="font-mono">_dmarc.yourdomain.com</code>:{" "}
                  <code className="font-mono">
                    v=DMARC1; p=none; rua=mailto:you@yourdomain.com
                  </code>
                </p>
                <p>DNS changes can take up to a few hours to show up.</p>
              </div>
            </details>
          </div>
        </Card>

        <Card>
          <CardHeader icon={BookOpen} title="What's protecting your sends" />
          <ul className="space-y-3 p-5">
            {PRACTICES.map((p) => (
              <li key={p.title} className="flex gap-2.5">
                <CheckIcon
                  level={p.auto ? "pass" : "info"}
                  className="mt-0.5"
                />
                <div>
                  <div className="text-sm font-medium">
                    {p.title}{" "}
                    {p.auto ? (
                      <span className="ml-1 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-emerald-700">
                        Automatic
                      </span>
                    ) : (
                      <span className="ml-1 rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-blue-700">
                        Your side
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {p.detail}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader
          icon={PenLine}
          title="Test any email copy"
          description="Paste a subject and message to get an instant spam score."
        />
        <div className="grid gap-6 p-5 lg:grid-cols-[1fr_360px]">
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>Subject</Label>
              <Input
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Quick question about {{company}}"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Message</Label>
              <Textarea
                rows={12}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="Paste your email here…"
              />
            </div>
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <ShieldCheck className="size-3.5" /> For a full inbox test, send a
              test email from a campaign to the address shown on
              mail-tester.com.
            </p>
          </div>
          <SpamScorePanel subject={subject} body={body} />
        </div>
      </Card>
    </Page>
  );
}
