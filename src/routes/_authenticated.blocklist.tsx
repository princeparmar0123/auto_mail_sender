import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Ban, Plus, Trash2, Search, Download, Loader2 } from "lucide-react";
import { suppressionsQuery } from "@/lib/queries";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import { toCsv, downloadFile } from "@/lib/csv";
import {
  Page,
  PageHeader,
  Card,
  EmptyState,
  StatusBadge,
  RouteError,
  timeAgo,
} from "@/components/app/kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { APP_NAME } from "@/lib/brand";

export const Route = createFileRoute("/_authenticated/blocklist")({
  head: () => ({ meta: [{ title: `Blocklist — ${APP_NAME}` }] }),
  loader: ({ context }) =>
    context.queryClient.ensureQueryData(suppressionsQuery),
  component: BlocklistPage,
  errorComponent: RouteError,
});

function BlocklistPage() {
  const { data: rows } = useSuspenseQuery(suppressionsQuery);
  const { user } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [reason, setReason] = useState("unsubscribed");
  const [q, setQ] = useState("");
  const [saving, setSaving] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ["suppressions"] });

  const entries = [
    ...new Set(
      text
        .split(/[\s,;]+/)
        .map((e) => e.trim().toLowerCase())
        .filter((e) => e.includes("@")),
    ),
  ];
  const list = rows.filter((r) =>
    r.email.toLowerCase().includes(q.toLowerCase()),
  );

  async function add() {
    if (!user || !entries.length) return;
    setSaving(true);
    const { error } = await supabase.from("suppressions").upsert(
      entries.map((email) => ({ user_id: user.id, email, reason })),
      { ignoreDuplicates: true },
    );
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success(
      `${entries.length} address(es) added. They'll be skipped in every campaign.`,
    );
    setText("");
    setOpen(false);
    refresh();
  }

  async function remove(id: string) {
    const { error } = await supabase.from("suppressions").delete().eq("id", id);
    if (error) return toast.error(error.message);
    refresh();
  }

  return (
    <Page size="md">
      <PageHeader
        title="Blocklist"
        description="People who unsubscribed, bounced or asked not to be contacted. They're skipped automatically in every campaign."
        actions={
          <>
            {rows.length > 0 && (
              <Button
                variant="outline"
                onClick={() =>
                  downloadFile(
                    "blocklist.csv",
                    toCsv(
                      rows.map((r) => ({
                        email: r.email,
                        reason: r.reason,
                        added: r.created_at,
                      })),
                    ),
                  )
                }
              >
                <Download className="size-4" /> Export
              </Button>
            )}
            <Button onClick={() => setOpen(true)}>
              <Plus className="size-4" /> Add emails
            </Button>
          </>
        }
      />
      <Card>
        {rows.length === 0 ? (
          <EmptyState
            icon={Ban}
            title="Blocklist is empty"
            description="When someone replies “unsubscribe” or “not interested”, add them here. Hard bounces are added automatically."
          />
        ) : (
          <>
            <div className="border-b border-border p-3">
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 size-3.5 text-muted-foreground" />
                <Input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder={`Search ${rows.length} addresses`}
                  className="h-8 pl-8 text-xs"
                />
              </div>
            </div>
            <div className="divide-y divide-border">
              {list.slice(0, 500).map((r) => (
                <div key={r.id} className="flex items-center gap-3 px-4 py-2.5">
                  <span className="min-w-0 flex-1 truncate text-sm">
                    {r.email}
                  </span>
                  <StatusBadge status={r.reason} />
                  <span className="hidden w-20 text-right text-xs text-muted-foreground sm:block">
                    {timeAgo(r.created_at)}
                  </span>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-8"
                    aria-label="Remove"
                    onClick={() => remove(r.id)}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              ))}
            </div>
          </>
        )}
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add to blocklist</DialogTitle>
            <DialogDescription>
              Paste one or more email addresses.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            rows={6}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={"someone@company.com\nother@company.com"}
            className="font-mono text-xs"
          />
          <Select value={reason} onValueChange={setReason}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="unsubscribed">
                Unsubscribed / not interested
              </SelectItem>
              <SelectItem value="bounced">Bounced</SelectItem>
              <SelectItem value="manual">Do not contact</SelectItem>
            </SelectContent>
          </Select>
          <DialogFooter>
            <Button onClick={add} disabled={saving || !entries.length}>
              {saving && <Loader2 className="size-4 animate-spin" />} Add{" "}
              {entries.length || ""}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Page>
  );
}
