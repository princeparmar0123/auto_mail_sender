import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Upload, Trash2, FileText, Paperclip, Loader2 } from "lucide-react";
import { attachmentsQuery } from "@/lib/queries";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import {
  Page,
  PageHeader,
  Card,
  EmptyState,
  Callout,
  RouteError,
} from "@/components/app/kit";
import { Button } from "@/components/ui/button";
import { APP_NAME } from "@/lib/brand";

export const Route = createFileRoute("/_authenticated/attachments")({
  head: () => ({ meta: [{ title: `Attachments — ${APP_NAME}` }] }),
  loader: ({ context }) =>
    context.queryClient.ensureQueryData(attachmentsQuery),
  component: AttachmentsPage,
  errorComponent: RouteError,
});

function AttachmentsPage() {
  const { data: files } = useSuspenseQuery(attachmentsQuery);
  const { user } = useAuth();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);

  async function onFile(file: File | undefined) {
    if (!file || !user) return;
    if (file.size > 5 * 1024 * 1024)
      return toast.error(
        "Keep attachments under 5 MB — large files hurt deliverability.",
      );
    setBusy(true);
    const path = `${user.id}/${Date.now()}-${file.name.replace(/[^\w.-]+/g, "_")}`;
    const { error: uErr } = await supabase.storage
      .from("resumes")
      .upload(path, file);
    if (uErr) {
      setBusy(false);
      return toast.error(uErr.message);
    }
    const { error } = await supabase
      .from("resumes")
      .insert({
        user_id: user.id,
        name: file.name,
        storage_path: path,
        file_size: file.size,
        mime_type: file.type,
      });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success("Uploaded");
    qc.invalidateQueries({ queryKey: ["attachments"] });
  }

  async function remove(id: string, path: string) {
    if (!confirm("Delete this file?")) return;
    await supabase.storage.from("resumes").remove([path]);
    const { error } = await supabase.from("resumes").delete().eq("id", id);
    if (error) return toast.error(error.message);
    qc.invalidateQueries({ queryKey: ["attachments"] });
  }

  return (
    <Page size="md">
      <PageHeader
        title="Attachments"
        description="Brochures, price lists or decks you can attach to a campaign."
        actions={
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90">
            {busy ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Upload className="size-4" />
            )}{" "}
            Upload file
            <input
              type="file"
              accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.png,.jpg"
              className="hidden"
              onChange={(e) => onFile(e.target.files?.[0])}
              disabled={busy}
            />
          </label>
        }
      />
      <Callout tone="info" className="mb-4">
        For first-touch cold emails, attachments often trigger spam filters. A
        better pattern: no attachment in email #1, then send the file to people
        who reply.
      </Callout>
      <Card>
        {files.length === 0 ? (
          <EmptyState
            icon={Paperclip}
            title="No files yet"
            description="Upload a PDF or document to use it in campaigns."
          />
        ) : (
          <div className="divide-y divide-border">
            {files.map((f) => (
              <div key={f.id} className="flex items-center gap-3 px-4 py-3">
                <div className="grid size-9 place-items-center rounded-lg bg-accent text-accent-foreground">
                  <FileText className="size-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{f.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {((f.file_size ?? 0) / 1024).toFixed(0)} KB ·{" "}
                    {new Date(f.created_at).toLocaleDateString()}
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Delete"
                  onClick={() => remove(f.id, f.storage_path)}
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
            ))}
          </div>
        )}
      </Card>
    </Page>
  );
}
