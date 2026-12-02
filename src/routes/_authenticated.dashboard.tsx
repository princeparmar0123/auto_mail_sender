import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import {
  Send,
  CheckCircle2,
  XCircle,
  Clock,
  Plus,
  Inbox,
  FileText,
  ShieldCheck,
  ArrowRight,
  Rocket,
  Check,
} from "lucide-react";
import {
  Bar,
  BarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { dashboardStatsQuery, senderAccountsQuery } from "@/lib/queries";
import {
  Page,
  PageHeader,
  Card,
  CardHeader,
  StatCard,
  StatusBadge,
  ProgressBar,
  EmptyState,
  RouteError,
  timeAgo,
} from "@/components/app/kit";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { APP_NAME } from "@/lib/brand";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({ meta: [{ title: `Dashboard — ${APP_NAME}` }] }),
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(dashboardStatsQuery),
      context.queryClient.ensureQueryData(senderAccountsQuery),
    ]),
  component: DashboardPage,
  errorComponent: RouteError,
});

function DashboardPage() {
  const { data } = useSuspenseQuery(dashboardStatsQuery);
  const { data: senders } = useSuspenseQuery(senderAccountsQuery);
  const { totals, campaigns, days } = data;
  const active = senders.accounts.filter((a) => a.is_active);
  const capacity = active.reduce((s, a) => s + a.daily_limit, 0);
  const usedToday = active.reduce((s, a) => s + (senders.usage[a.id] ?? 0), 0);

  const setup = [
    {
      done: senders.accounts.length > 0,
      label: "Connect a sender account",
      desc: "The mailbox(es) your emails come from",
      to: "/senders",
      icon: Inbox,
    },
    {
      done: totals.templates > 0,
      label: "Save an email template",
      desc: "Reuse your best-performing message",
      to: "/templates",
      icon: FileText,
    },
    {
      done: false,
      label: "Check your domain",
      desc: "SPF, DKIM & DMARC keep you out of spam",
      to: "/deliverability",
      icon: ShieldCheck,
      optional: true,
    },
    {
      done: totals.totalCampaigns > 0,
      label: "Launch your first campaign",
      desc: "Upload contacts and start sending",
      to: "/campaigns/new",
      icon: Rocket,
    },
  ] as const;
  const setupDone = setup.filter((s) => s.done).length;
  const showSetup =
    senders.accounts.length === 0 || totals.totalCampaigns === 0;
  const deliveryRate =
    totals.sent7d + totals.failed7d
      ? Math.round((totals.sent7d / (totals.sent7d + totals.failed7d)) * 100)
      : null;

  return (
    <Page>
      <PageHeader
        title="Dashboard"
        description="Your outreach at a glance."
        actions={
          <Link to="/campaigns/new">
            <Button>
              <Plus className="size-4" /> New campaign
            </Button>
          </Link>
        }
      />

      {showSetup && (
        <Card className="mb-6">
          <CardHeader
            title="Get set up"
            description={`${setupDone} of 3 required steps done`}
            icon={Rocket}
          />
          <div className="grid gap-px bg-border sm:grid-cols-2 lg:grid-cols-4">
            {setup.map((s) => (
              <Link
                key={s.label}
                to={s.to}
                className="group flex gap-3 bg-card p-4 hover:bg-secondary/50"
              >
                <span
                  className={cn(
                    "grid size-7 shrink-0 place-items-center rounded-full border",
                    s.done
                      ? "border-emerald-500 bg-emerald-500 text-white"
                      : "border-border text-muted-foreground",
                  )}
                >
                  {s.done ? (
                    <Check className="size-3.5" />
                  ) : (
                    <s.icon className="size-3.5" />
                  )}
                </span>
                <div className="min-w-0">
                  <div
                    className={cn(
                      "text-sm font-medium",
                      s.done && "text-muted-foreground line-through",
                    )}
                  >
                    {s.label}{" "}
                    {"optional" in s && (
                      <span className="text-xs font-normal text-muted-foreground">
                        (recommended)
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-muted-foreground">{s.desc}</div>
                </div>
              </Link>
            ))}
          </div>
        </Card>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="Sent (7 days)"
          value={totals.sent7d}
          icon={CheckCircle2}
          tone="success"
          hint={
            deliveryRate !== null
              ? `${deliveryRate}% delivered`
              : "No sends yet"
          }
        />
        <StatCard
          label="Failed (7 days)"
          value={totals.failed7d}
          icon={XCircle}
          tone="danger"
        />
        <StatCard
          label="Waiting in queue"
          value={totals.pending}
          icon={Clock}
          tone="warning"
          hint={`${totals.activeCampaigns} campaign(s) sending`}
        />
        <StatCard
          label="Capacity today"
          value={`${Math.max(0, capacity - usedToday)}`}
          icon={Inbox}
          tone="primary"
          hint={`of ${capacity} across ${active.length} account(s)`}
        />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_360px]">
        <Card>
          <CardHeader
            title="Recent campaigns"
            actions={
              <Link
                to="/campaigns"
                className="text-xs font-medium text-primary hover:underline"
              >
                View all
              </Link>
            }
          />
          {campaigns.length === 0 ? (
            <EmptyState
              icon={Send}
              title="No campaigns yet"
              description="Upload a list, write one email, and we'll send it to everyone — personalised and spaced out."
              action={
                <Link to="/campaigns/new">
                  <Button>
                    <Plus className="size-4" /> Create campaign
                  </Button>
                </Link>
              }
            />
          ) : (
            <div className="divide-y divide-border">
              {campaigns.slice(0, 6).map((c) => {
                const done = c.sent_count + c.failed_count;
                return (
                  <Link
                    key={c.id}
                    to="/campaigns/$id"
                    params={{ id: c.id }}
                    search={{}}
                    className="flex items-center gap-4 px-5 py-3.5 hover:bg-secondary/50"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium">
                          {c.name}
                        </span>
                        <StatusBadge status={c.status} />
                      </div>
                      <div className="mt-1.5 flex items-center gap-3">
                        <ProgressBar
                          value={
                            c.total_recipients
                              ? (done / c.total_recipients) * 100
                              : 0
                          }
                          className="max-w-[220px]"
                          tone={
                            c.status === "completed" ? "success" : "primary"
                          }
                        />
                        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                          {c.sent_count}/{c.total_recipients} sent
                        </span>
                      </div>
                    </div>
                    <span className="hidden text-xs text-muted-foreground sm:block">
                      {timeAgo(c.created_at)}
                    </span>
                    <ArrowRight className="size-4 text-muted-foreground" />
                  </Link>
                );
              })}
            </div>
          )}
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Last 7 days" description="Emails sent per day" />
            <div className="h-44 px-2 py-3">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={days}
                  margin={{ top: 4, right: 8, left: -24, bottom: 0 }}
                >
                  <XAxis
                    dataKey="day"
                    tickLine={false}
                    axisLine={false}
                    fontSize={11}
                    stroke="var(--muted-foreground)"
                  />
                  <YAxis
                    allowDecimals={false}
                    tickLine={false}
                    axisLine={false}
                    fontSize={11}
                    stroke="var(--muted-foreground)"
                  />
                  <Tooltip
                    cursor={{ fill: "var(--secondary)" }}
                    contentStyle={{
                      borderRadius: 8,
                      border: "1px solid var(--border)",
                      fontSize: 12,
                    }}
                  />
                  <Bar
                    dataKey="sent"
                    name="Sent"
                    stackId="a"
                    fill="var(--chart-1)"
                    radius={[0, 0, 0, 0]}
                  />
                  <Bar
                    dataKey="failed"
                    name="Failed"
                    stackId="a"
                    fill="var(--chart-5)"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Sender accounts"
              actions={
                <Link
                  to="/senders"
                  className="text-xs font-medium text-primary hover:underline"
                >
                  Manage
                </Link>
              }
            />
            <div className="divide-y divide-border">
              {senders.accounts.length === 0 && (
                <div className="px-5 py-6 text-center text-sm text-muted-foreground">
                  No accounts connected.
                </div>
              )}
              {senders.accounts.slice(0, 6).map((a) => {
                const sent = senders.usage[a.id] ?? 0;
                return (
                  <div key={a.id} className="px-5 py-3">
                    <div className="flex items-center justify-between gap-2 text-sm">
                      <span className="truncate">{a.from_email}</span>
                      {a.last_error ? (
                        <StatusBadge status="error" />
                      ) : !a.is_active ? (
                        <StatusBadge status="inactive" />
                      ) : (
                        <span className="text-xs tabular-nums text-muted-foreground">
                          {sent}/{a.daily_limit}
                        </span>
                      )}
                    </div>
                    <ProgressBar
                      value={(sent / Math.max(1, a.daily_limit)) * 100}
                      className="mt-2"
                    />
                  </div>
                );
              })}
            </div>
          </Card>
        </div>
      </div>
    </Page>
  );
}
