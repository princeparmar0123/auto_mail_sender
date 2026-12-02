import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { ListChecks, Search, Download } from "lucide-react";
import { logsQuery } from "@/lib/queries";
import { toCsv, downloadFile } from "@/lib/csv";
import {
  Page,
  PageHeader,
  Card,
  EmptyState,
  StatusBadge,
  RouteError,
} from "@/components/app/kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { APP_NAME } from "@/lib/brand";

export const Route = createFileRoute("/_authenticated/logs")({
  head: () => ({ meta: [{ title: `Sent log — ${APP_NAME}` }] }),
  loader: ({ context }) => context.queryClient.ensureQueryData(logsQuery),
  component: LogsPage,
  errorComponent: RouteError,
});

function LogsPage() {
  const { data: logs } = useSuspenseQuery(logsQuery);
  const [status, setStatus] = useState<"all" | "sent" | "failed">("all");
  const [sender, setSender] = useState("all");
  const [q, setQ] = useState("");
  const senders = useMemo(
    () =>
      [...new Set(logs.map((l) => l.from_email).filter(Boolean))] as string[],
    [logs],
  );
  const list = logs.filter(
    (l) =>
      (status === "all" || l.status === status) &&
      (sender === "all" || l.from_email === sender) &&
      (!q ||
        l.recipient_email.includes(q.toLowerCase()) ||
        (l.subject ?? "").toLowerCase().includes(q.toLowerCase())),
  );

  return (
    <Page size="xl">
      <PageHeader
        title="Sent log"
        description="Every email sent or attempted (latest 500)."
        actions={
          logs.length > 0 && (
            <Button
              variant="outline"
              onClick={() =>
                downloadFile(
                  "sent-log.csv",
                  toCsv(
                    list.map((l) => ({
                      time: l.created_at,
                      to: l.recipient_email,
                      from: l.from_email ?? "",
                      subject: l.subject ?? "",
                      status: l.status,
                      error: l.error_message ?? "",
                    })),
                  ),
                )
              }
            >
              <Download className="size-4" /> Export
            </Button>
          )
        }
      />
      <Card>
        {logs.length === 0 ? (
          <EmptyState
            icon={ListChecks}
            title="Nothing sent yet"
            description="Emails show up here as campaigns send them."
          />
        ) : (
          <>
            <div className="flex flex-col gap-3 border-b border-border p-3 md:flex-row md:items-center">
              <div className="flex gap-1">
                {(["all", "sent", "failed"] as const).map((s) => (
                  <button
                    key={s}
                    onClick={() => setStatus(s)}
                    className={cn(
                      "rounded-md px-2.5 py-1 text-xs font-medium capitalize",
                      status === s
                        ? "bg-accent text-accent-foreground"
                        : "text-muted-foreground hover:bg-secondary",
                    )}
                  >
                    {s}
                  </button>
                ))}
              </div>
              {senders.length > 1 && (
                <Select value={sender} onValueChange={setSender}>
                  <SelectTrigger className="h-8 w-full text-xs md:w-60">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All sender accounts</SelectItem>
                    {senders.map((s) => (
                      <SelectItem key={s} value={s}>
                        {s}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              <div className="relative md:ml-auto md:w-64">
                <Search className="absolute left-2.5 top-2.5 size-3.5 text-muted-foreground" />
                <Input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Search recipient or subject"
                  className="h-8 pl-8 text-xs"
                />
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr className="border-b border-border">
                    <th className="px-4 py-2 font-medium">When</th>
                    <th className="px-4 py-2 font-medium">To</th>
                    <th className="px-4 py-2 font-medium">From</th>
                    <th className="px-4 py-2 font-medium">Subject</th>
                    <th className="px-4 py-2 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {list.map((l) => (
                    <tr key={l.id} className="align-top">
                      <td className="whitespace-nowrap px-4 py-2.5 text-xs text-muted-foreground">
                        {new Date(l.created_at).toLocaleString()}
                      </td>
                      <td className="px-4 py-2.5">{l.recipient_email}</td>
                      <td className="px-4 py-2.5 text-xs text-muted-foreground">
                        {l.from_email ?? "—"}
                      </td>
                      <td className="max-w-xs px-4 py-2.5 text-xs">
                        <div className="truncate">{l.subject ?? "—"}</div>
                        {l.error_message && (
                          <div className="mt-0.5 whitespace-normal text-red-600">
                            {l.error_message}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        <StatusBadge status={l.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>
    </Page>
  );
}
