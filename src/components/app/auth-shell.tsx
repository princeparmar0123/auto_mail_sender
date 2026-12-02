import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Mail, ShieldCheck, Inbox, Users } from "lucide-react";
import { APP_NAME, APP_TAGLINE } from "@/lib/brand";

export function AuthShell({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
  footer: ReactNode;
}) {
  return (
    <div className="grid min-h-screen bg-background lg:grid-cols-2">
      <div className="relative hidden flex-col justify-between overflow-hidden bg-gradient-primary p-10 text-primary-foreground lg:flex">
        <Link to="/" className="flex items-center gap-2.5">
          <div className="grid size-9 place-items-center rounded-lg bg-white/15">
            <Mail className="size-4" />
          </div>
          <span className="text-lg font-semibold">{APP_NAME}</span>
        </Link>
        <div className="max-w-md">
          <h2 className="text-3xl font-semibold leading-tight">
            {APP_TAGLINE}.
          </h2>
          <ul className="mt-8 space-y-4 text-sm text-white/85">
            <li className="flex gap-3">
              <Users className="size-5 shrink-0" /> Upload a list, write one
              email, every contact gets a personalised copy.
            </li>
            <li className="flex gap-3">
              <Inbox className="size-5 shrink-0" /> Rotate across many sender
              accounts with per-account daily limits.
            </li>
            <li className="flex gap-3">
              <ShieldCheck className="size-5 shrink-0" /> Spam score, domain
              checks and safe pacing to stay out of spam.
            </li>
          </ul>
        </div>
        <div className="text-xs text-white/60">
          © {new Date().getFullYear()} {APP_NAME}
        </div>
      </div>
      <div className="flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-2.5 lg:hidden">
            <div className="grid size-8 place-items-center rounded-lg bg-gradient-primary">
              <Mail className="size-4 text-primary-foreground" />
            </div>
            <span className="font-semibold">{APP_NAME}</span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>
          <div className="mt-8">{children}</div>
          <p className="mt-6 text-center text-sm text-muted-foreground">
            {footer}
          </p>
        </div>
      </div>
    </div>
  );
}
