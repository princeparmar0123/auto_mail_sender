import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Plus, Send, ArrowRight, Search } from "lucide-react";
import { campaignsQuery } from "@/lib/queries";
import {
  Page,
  PageHeader,
  Card,
  EmptyState,
  StatusBadge,
  ProgressBar,
  RouteError,
  timeAgo,
} from "@/components/app/kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { APP_NAME } from "@/lib/brand";

export const Route = createFileRoute("/_authenticated/campaigns/")({
  head: () => ({ meta: [{ title: `Campaigns — ${APP_NAME}` }] }),
  loader: ({ context }) => context.queryClient.ensureQueryData(campaignsQuery),
  component: CampaignsList,
  errorComponent: RouteError,
});

const FILTERS = ["all", "sending", "paused", "draft", "completed"] as const;

function CampaignsList() {
  const { data: campaigns } = useSuspenseQuery(campaignsQuery);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("all");
  const [q, setQ] = useState("");
  const list = campaigns.filter(
    (c) =>
      (filter === "all" || c.status === filter) &&
      c.name.toLowerCase().includes(q.toLowerCase()),
  );

  return (
    <Page>
      <PageHeader
        title="Campaigns"
        description="Each campaign sends one message to a list of contacts, in safe batches."
        actions={
          <Link to="/campaigns/new">
            <Button>
              <Plus className="size-4" /> New campaign
            </Button>
          </Link>
        }
      />
      <Card>
        {campaigns.length > 0 && (
          <div className="flex flex-col gap-3 border-b border-border p-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap gap-1">
              {FILTERS.map((f) => (
                <button
                  key={f}
                  onClick={() => setFilter(f)}
                  className={cn(
                    "rounded-md px-2.5 py-1 text-xs font-medium capitalize",
                    filter === f
                      ? "bg-accent text-accent-foreground"
                      : "text-muted-foreground hover:bg-secondary",
                  )}
                >
                  {f}
                </button>
              ))}
            </div>
            <div className="relative sm:w-60">
              <Search className="absolute left-2.5 top-2.5 size-3.5 text-muted-foreground" />
              <Input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search campaigns"
                className="h-8 pl-8 text-xs"
              />
            </div>
          </div>
        )}
        {campaigns.length === 0 ? (
          <EmptyState
            icon={Send}
            title="No campaigns yet"
            description="Create a campaign to email a list of contacts with a personalised message."
            action={
              <Link to="/campaigns/new">
                <Button>
                  <Plus className="size-4" /> Create your first campaign
                </Button>
              </Link>
            }
          />
        ) : list.length === 0 ? (
          <div className="px-5 py-10 text-center text-sm text-muted-foreground">
            No campaigns match.
          </div>
        ) : (
          <div className="divide-y divide-border">
            {list.map((c) => {
              const done = c.sent_count + c.failed_count;
              const pct = c.total_recipients
                ? (done / c.total_recipients) * 100
                : 0;
              return (
                <Link
                  key={c.id}
                  to="/campaigns/$id"
                  params={{ id: c.id }}
                  search={{}}
                  className="grid grid-cols-[1fr_auto] items-center gap-4 px-5 py-4 hover:bg-secondary/50 md:grid-cols-[1fr_220px_120px_auto]"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-medium">{c.name}</span>
                      <StatusBadge status={c.status} />
                    </div>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      Created {timeAgo(c.created_at)}
                    </div>
                  </div>
                  <div className="hidden md:block">
                    <ProgressBar
                      value={pct}
                      tone={c.status === "completed" ? "success" : "primary"}
                    />
                    <div className="mt-1 text-xs tabular-nums text-muted-foreground">
                      {c.sent_count} sent · {c.failed_count} failed ·{" "}
                      {c.total_recipients} total
                    </div>
                  </div>
                  <div className="hidden text-right text-sm font-medium tabular-nums md:block">
                    {Math.round(pct)}%
                  </div>
                  <ArrowRight className="size-4 text-muted-foreground" />
                </Link>
              );
            })}
          </div>
        )}
      </Card>
    </Page>
  );
}
