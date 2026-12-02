import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { FileText, Plus, Pencil, Trash2, Copy, Loader2 } from "lucide-react";
import { templatesQuery } from "@/lib/queries";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import { analyzeContent } from "@/lib/spam-check";
import { BUILT_IN_VARIABLES } from "@/lib/template";
import {
  Page,
  PageHeader,
  Card,
  EmptyState,
  RouteError,
  timeAgo,
} from "@/components/app/kit";
import {
  MessageEditor,
  EmailPreview,
  SpamScorePanel,
} from "@/components/app/email-tools";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { APP_NAME } from "@/lib/brand";

export const Route = createFileRoute("/_authenticated/templates")({
  head: () => ({ meta: [{ title: `Templates — ${APP_NAME}` }] }),
  loader: ({ context }) => context.queryClient.ensureQueryData(templatesQuery),
  component: TemplatesPage,
  errorComponent: RouteError,
});

const STARTERS = [
  {
    name: "Intro — short & direct",
    subject: "{{company|your team}} + quick idea",
    body: `{Hi|Hello} {{first_name|there}},

I came across {{company|your company}} and had a quick idea on how you could … (specific benefit).

We recently helped a similar company … (one concrete result).

Open to a 15-minute chat next week?

Best,
Your name

P.S. If this isn't relevant, just reply "no" and I won't follow up.`,
  },
  {
    name: "Follow-up",
    subject: "Re: quick idea for {{company|your team}}",
    body: `{Hi|Hey} {{first_name|there}},

Just floating this back to the top of your inbox — would it make sense to talk about … this month?

If someone else handles this at {{company|your company}}, I'd appreciate a pointer.

Thanks,
Your name`,
  },
];

type Draft = { id?: string; name: string; subject: string; body: string };

function TemplatesPage() {
  const { data: templates } = useSuspenseQuery(templatesQuery);
  const { user } = useAuth();
  const qc = useQueryClient();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ["templates"] });

  async function save() {
    if (!user || !draft) return;
    if (!draft.name.trim()) return toast.error("Give the template a name.");
    setSaving(true);
    const payload = {
      name: draft.name.trim(),
      subject: draft.subject,
      body: draft.body,
    };
    const { error } = draft.id
      ? await supabase.from("templates").update(payload).eq("id", draft.id)
      : await supabase
          .from("templates")
          .insert({ ...payload, user_id: user.id });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success("Template saved");
    setDraft(null);
    refresh();
  }

  async function remove(id: string) {
    if (
      !confirm(
        "Delete this template? Campaigns that used it keep their own copy of the message.",
      )
    )
      return;
    const { error } = await supabase.from("templates").delete().eq("id", id);
    if (error) return toast.error(error.message);
    refresh();
  }

  return (
    <Page>
      <PageHeader
        title="Templates"
        description="Save messages you reuse. Each one gets a live spam score."
        actions={
          <Button
            onClick={() =>
              setDraft({
                name: "",
                subject: STARTERS[0].subject,
                body: STARTERS[0].body,
              })
            }
          >
            <Plus className="size-4" /> New template
          </Button>
        }
      />

      {templates.length === 0 ? (
        <Card>
          <EmptyState
            icon={FileText}
            title="No templates yet"
            description="Start from one of these proven cold-email structures, or write your own."
            action={
              <div className="flex flex-wrap justify-center gap-2">
                {STARTERS.map((s) => (
                  <Button
                    key={s.name}
                    variant="outline"
                    onClick={() => setDraft({ ...s })}
                  >
                    {s.name}
                  </Button>
                ))}
              </div>
            }
          />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {templates.map((t) => {
            const r = analyzeContent({ subject: t.subject, body: t.body });
            return (
              <Card key={t.id} className="flex flex-col p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate font-medium">{t.name}</div>
                    <div className="truncate text-xs text-muted-foreground">
                      {t.subject}
                    </div>
                  </div>
                  <span
                    title="Spam check score"
                    className={cn(
                      "shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums",
                      r.score >= 85
                        ? "bg-emerald-50 text-emerald-700"
                        : r.score >= 70
                          ? "bg-lime-50 text-lime-700"
                          : r.score >= 50
                            ? "bg-amber-50 text-amber-700"
                            : "bg-red-50 text-red-700",
                    )}
                  >
                    {r.score}
                  </span>
                </div>
                <p className="mt-3 line-clamp-5 flex-1 whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">
                  {t.body}
                </p>
                <div className="mt-4 flex items-center justify-between border-t border-border pt-3">
                  <span className="text-[11px] text-muted-foreground">
                    Updated {timeAgo(t.updated_at)}
                  </span>
                  <div className="flex gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-8"
                      aria-label="Duplicate"
                      onClick={() =>
                        setDraft({
                          name: `${t.name} (copy)`,
                          subject: t.subject,
                          body: t.body,
                        })
                      }
                    >
                      <Copy className="size-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-8"
                      aria-label="Delete"
                      onClick={() => remove(t.id)}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setDraft({
                          id: t.id,
                          name: t.name,
                          subject: t.subject,
                          body: t.body,
                        })
                      }
                    >
                      <Pencil className="size-3.5" /> Edit
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog open={!!draft} onOpenChange={(o) => !o && setDraft(null)}>
        <DialogContent className="max-h-[92vh] max-w-5xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {draft?.id ? "Edit template" : "New template"}
            </DialogTitle>
          </DialogHeader>
          {draft && (
            <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <Label>Template name</Label>
                  <Input
                    value={draft.name}
                    onChange={(e) =>
                      setDraft({ ...draft, name: e.target.value })
                    }
                    placeholder="e.g. Intro — agencies"
                  />
                </div>
                <MessageEditor
                  subject={draft.subject}
                  body={draft.body}
                  onSubject={(subject) => setDraft({ ...draft, subject })}
                  onBody={(body) => setDraft({ ...draft, body })}
                  variables={BUILT_IN_VARIABLES.filter((v) => v !== "email")}
                  rows={13}
                />
              </div>
              <div className="space-y-4">
                <EmailPreview subject={draft.subject} body={draft.body} />
                <SpamScorePanel
                  subject={draft.subject}
                  body={draft.body}
                  compact
                />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDraft(null)}>
              Cancel
            </Button>
            <Button onClick={save} disabled={saving}>
              {saving && <Loader2 className="size-4 animate-spin" />} Save
              template
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Page>
  );
}
