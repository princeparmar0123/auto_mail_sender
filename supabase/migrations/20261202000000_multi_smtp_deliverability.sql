-- ============================================================
-- Multiple sender (SMTP) accounts, rotation, blocklist, custom CSV fields
-- Safe to run more than once.
-- ============================================================

-- Sender accounts (one row per mailbox)
CREATE TABLE IF NOT EXISTS public.smtp_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  label TEXT,
  sender_name TEXT,
  from_email TEXT NOT NULL,
  reply_to TEXT,
  smtp_host TEXT NOT NULL,
  smtp_port INT NOT NULL DEFAULT 587,
  smtp_username TEXT NOT NULL,
  smtp_password TEXT NOT NULL,
  daily_limit INT NOT NULL DEFAULT 50,
  is_active BOOLEAN NOT NULL DEFAULT true,
  last_tested_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS smtp_accounts_user_idx ON public.smtp_accounts(user_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.smtp_accounts TO authenticated;
GRANT ALL ON public.smtp_accounts TO service_role;
ALTER TABLE public.smtp_accounts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "smtp_accounts_own" ON public.smtp_accounts;
CREATE POLICY "smtp_accounts_own" ON public.smtp_accounts FOR ALL TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP TRIGGER IF EXISTS smtp_accounts_updated ON public.smtp_accounts;
CREATE TRIGGER smtp_accounts_updated BEFORE UPDATE ON public.smtp_accounts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Move the old single SMTP setting into the new accounts table
INSERT INTO public.smtp_accounts (user_id, label, sender_name, from_email, smtp_host, smtp_port, smtp_username, smtp_password, last_tested_at)
SELECT s.user_id, 'Primary', s.sender_name, s.from_email, s.smtp_host, COALESCE(s.smtp_port, 587), s.smtp_username, s.smtp_password, s.last_tested_at
FROM public.smtp_settings s
WHERE COALESCE(s.from_email, '') <> '' AND COALESCE(s.smtp_host, '') <> ''
  AND COALESCE(s.smtp_username, '') <> '' AND COALESCE(s.smtp_password, '') <> ''
  AND NOT EXISTS (
    SELECT 1 FROM public.smtp_accounts a WHERE a.user_id = s.user_id AND lower(a.from_email) = lower(s.from_email)
  );

-- Campaigns: which accounts to rotate through + message snapshot
ALTER TABLE public.campaigns ADD COLUMN IF NOT EXISTS smtp_account_ids UUID[];
ALTER TABLE public.campaigns ADD COLUMN IF NOT EXISTS subject TEXT;
ALTER TABLE public.campaigns ADD COLUMN IF NOT EXISTS body TEXT;

-- Recipients: keep every CSV column for {{variables}}, remember which account sent it
ALTER TABLE public.campaign_recipients ADD COLUMN IF NOT EXISTS custom_fields JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.campaign_recipients ADD COLUMN IF NOT EXISTS smtp_account_id UUID REFERENCES public.smtp_accounts(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS recipients_campaign_status_idx ON public.campaign_recipients(campaign_id, status);

-- Logs: which account + subject
ALTER TABLE public.email_logs ADD COLUMN IF NOT EXISTS smtp_account_id UUID REFERENCES public.smtp_accounts(id) ON DELETE SET NULL;
ALTER TABLE public.email_logs ADD COLUMN IF NOT EXISTS from_email TEXT;
ALTER TABLE public.email_logs ADD COLUMN IF NOT EXISTS subject TEXT;
CREATE INDEX IF NOT EXISTS logs_account_day_idx ON public.email_logs(smtp_account_id, created_at);

-- Blocklist: unsubscribes, bounces, manual "do not contact"
CREATE TABLE IF NOT EXISTS public.suppressions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT 'manual',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS suppressions_user_email_idx ON public.suppressions(user_id, lower(email));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.suppressions TO authenticated;
GRANT ALL ON public.suppressions TO service_role;
ALTER TABLE public.suppressions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "suppressions_own" ON public.suppressions;
CREATE POLICY "suppressions_own" ON public.suppressions FOR ALL TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

NOTIFY pgrst, 'reload schema';
