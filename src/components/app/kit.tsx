import type { ComponentType, ReactNode } from "react";
import { CheckCircle2, AlertTriangle, XCircle, Info } from "lucide-react";
import { cn } from "@/lib/utils";

export function Page({
  children,
  className,
  size = "lg",
}: {
  children: ReactNode;
  className?: string;
  size?: "md" | "lg" | "xl";
}) {
  return (
    <div
      className={cn(
        "mx-auto w-full px-4 py-6 sm:px-6 lg:px-8 lg:py-8",
        size === "md" ? "max-w-3xl" : size === "lg" ? "max-w-6xl" : "max-w-7xl",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  eyebrow?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow && <div className="mb-1.5">{eyebrow}</div>}
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">
          {title}
        </h1>
        {description && (
          <p className="mt-1 text-sm text-muted-foreground">{description}</p>
        )}
      </div>
      {actions && (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {actions}
        </div>
      )}
    </div>
  );
}

export function Card({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "rounded-xl border border-border bg-card shadow-card",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function CardHeader({
  title,
  description,
  actions,
  icon: Icon,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  icon?: ComponentType<{ className?: string }>;
}) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
      <div className="flex min-w-0 items-start gap-3">
        {Icon && (
          <div className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent text-accent-foreground">
            <Icon className="size-4" />
          </div>
        )}
        <div className="min-w-0">
          <h2 className="text-sm font-semibold">{title}</h2>
          {description && (
            <p className="mt-0.5 text-xs text-muted-foreground">
              {description}
            </p>
          )}
        </div>
      </div>
      {actions}
    </div>
  );
}

const STATUS_STYLES: Record<string, string> = {
  draft: "bg-secondary text-secondary-foreground border-border",
  sending: "bg-blue-50 text-blue-700 border-blue-200",
  paused: "bg-amber-50 text-amber-700 border-amber-200",
  completed: "bg-emerald-50 text-emerald-700 border-emerald-200",
  failed: "bg-red-50 text-red-700 border-red-200",
  pending: "bg-secondary text-muted-foreground border-border",
  sent: "bg-emerald-50 text-emerald-700 border-emerald-200",
  skipped: "bg-zinc-100 text-zinc-600 border-zinc-200",
  active: "bg-emerald-50 text-emerald-700 border-emerald-200",
  inactive: "bg-zinc-100 text-zinc-600 border-zinc-200",
  error: "bg-red-50 text-red-700 border-red-200",
  bounced: "bg-red-50 text-red-700 border-red-200",
  unsubscribed: "bg-amber-50 text-amber-700 border-amber-200",
  manual: "bg-secondary text-secondary-foreground border-border",
};

const STATUS_LABELS: Record<string, string> = {
  sending: "Sending",
  pending: "Queued",
  completed: "Completed",
};

export function StatusBadge({
  status,
  className,
}: {
  status: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium capitalize",
        STATUS_STYLES[status] ?? STATUS_STYLES.draft,
        className,
      )}
    >
      {status === "sending" && (
        <span className="size-1.5 animate-pulse rounded-full bg-blue-500" />
      )}
      {STATUS_LABELS[status] ?? status}
    </span>
  );
}

export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = "default",
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: ComponentType<{ className?: string }>;
  tone?: "default" | "success" | "danger" | "warning" | "primary";
}) {
  const tones = {
    default: "bg-secondary text-muted-foreground",
    primary: "bg-accent text-accent-foreground",
    success: "bg-emerald-50 text-emerald-600",
    danger: "bg-red-50 text-red-600",
    warning: "bg-amber-50 text-amber-600",
  };
  return (
    <Card className="p-4">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-muted-foreground">
          {label}
        </span>
        {Icon && (
          <span
            className={cn(
              "grid size-7 place-items-center rounded-md",
              tones[tone],
            )}
          >
            <Icon className="size-3.5" />
          </span>
        )}
      </div>
      <div className="mt-2 text-2xl font-semibold tracking-tight tabular-nums">
        {value}
      </div>
      {hint && (
        <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>
      )}
    </Card>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: ComponentType<{ className?: string }>;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="grid size-12 place-items-center rounded-full bg-accent text-accent-foreground">
        <Icon className="size-5" />
      </div>
      <h3 className="mt-4 text-sm font-semibold">{title}</h3>
      {description && (
        <p className="mt-1 max-w-sm text-sm text-muted-foreground">
          {description}
        </p>
      )}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ProgressBar({
  value,
  className,
  tone = "primary",
}: {
  value: number;
  className?: string;
  tone?: "primary" | "success";
}) {
  return (
    <div
      className={cn(
        "h-1.5 w-full overflow-hidden rounded-full bg-secondary",
        className,
      )}
    >
      <div
        className={cn(
          "h-full rounded-full transition-all duration-500",
          tone === "success" ? "bg-emerald-500" : "bg-primary",
        )}
        style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
      />
    </div>
  );
}

export function CheckIcon({
  level,
  className,
}: {
  level: "pass" | "warn" | "fail" | "info";
  className?: string;
}) {
  if (level === "pass")
    return (
      <CheckCircle2
        className={cn("size-4 shrink-0 text-emerald-600", className)}
      />
    );
  if (level === "warn")
    return (
      <AlertTriangle
        className={cn("size-4 shrink-0 text-amber-500", className)}
      />
    );
  if (level === "fail")
    return (
      <XCircle className={cn("size-4 shrink-0 text-red-600", className)} />
    );
  return <Info className={cn("size-4 shrink-0 text-blue-600", className)} />;
}

export function Callout({
  tone = "info",
  title,
  children,
  className,
}: {
  tone?: "info" | "warn" | "fail" | "pass";
  title?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  const tones = {
    info: "border-blue-200 bg-blue-50/60 text-blue-900",
    warn: "border-amber-200 bg-amber-50/70 text-amber-900",
    fail: "border-red-200 bg-red-50/70 text-red-900",
    pass: "border-emerald-200 bg-emerald-50/70 text-emerald-900",
  };
  return (
    <div
      className={cn(
        "flex gap-3 rounded-lg border px-4 py-3 text-sm",
        tones[tone],
        className,
      )}
    >
      <CheckIcon level={tone} className="mt-0.5" />
      <div className="min-w-0">
        {title && <div className="font-medium">{title}</div>}
        {children && (
          <div className={cn("text-[13px] opacity-90", title && "mt-0.5")}>
            {children}
          </div>
        )}
      </div>
    </div>
  );
}

export function timeAgo(iso: string | null | undefined) {
  if (!iso) return "—";
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.round(diff / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d}d ago`;
  return new Date(iso).toLocaleDateString();
}

/** Route error screen. Explains the most likely cause (database not updated yet). */
export function RouteError({ error }: { error: unknown }) {
  const message = error instanceof Error ? error.message : String(error);
  const missing =
    /smtp_accounts|suppressions|custom_fields|smtp_account|schema cache|column .* does not exist/i.test(
      message,
    );
  return (
    <Page size="md">
      <Callout
        tone="fail"
        title={missing ? "Database update needed" : "Something went wrong"}
      >
        {missing ? (
          <>
            Run{" "}
            <code className="font-mono">
              supabase/migrations/20261202000000_multi_smtp_deliverability.sql
            </code>{" "}
            in the Supabase SQL editor, then reload this page.
          </>
        ) : (
          message
        )}
      </Callout>
    </Page>
  );
}
