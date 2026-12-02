-- ============================================================
-- JobMailer AI — full schema setup (safe to run more than once)
-- Paste all of this into Supabase Dashboard → SQL Editor → Run
-- ============================================================

-- Enum types
DO $$ BEGIN CREATE TYPE public.file_kind AS ENUM ('resume', 'cover_letter'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE public.campaign_status AS ENUM ('draft', 'sending', 'completed', 'failed', 'paused'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE public.recipient_status AS ENUM ('pending', 'sending', 'sent', 'failed', 'skipped'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Profiles
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT,
  phone TEXT,
  linkedin_url TEXT,
  github_url TEXT,
  portfolio_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Resumes / cover letters (file metadata; files live in Storage)
CREATE TABLE IF NOT EXISTS public.resumes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  kind public.file_kind NOT NULL DEFAULT 'resume',
  storage_path TEXT NOT NULL,
  file_size BIGINT,
  mime_type TEXT,
  is_default BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS resumes_user_idx ON public.resumes(user_id);

-- SMTP settings
CREATE TABLE IF NOT EXISTS public.smtp_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  sender_name TEXT,
  from_email TEXT,
  smtp_host TEXT,
  smtp_port INT,
  smtp_username TEXT,
  smtp_password TEXT,
  provider TEXT NOT NULL DEFAULT 'stub',
  openai_api_key TEXT,
  last_tested_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Templates
CREATE TABLE IF NOT EXISTS public.templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  is_default BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS templates_user_idx ON public.templates(user_id);

-- Campaigns
CREATE TABLE IF NOT EXISTS public.campaigns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  template_id UUID REFERENCES public.templates(id) ON DELETE SET NULL,
  resume_id UUID REFERENCES public.resumes(id) ON DELETE SET NULL,
  cover_letter_id UUID REFERENCES public.resumes(id) ON DELETE SET NULL,
  status public.campaign_status NOT NULL DEFAULT 'draft',
  total_recipients INT NOT NULL DEFAULT 0,
  sent_count INT NOT NULL DEFAULT 0,
  failed_count INT NOT NULL DEFAULT 0,
  use_ai_personalization BOOLEAN NOT NULL DEFAULT false,
  min_delay_seconds INT NOT NULL DEFAULT 30,
  max_delay_seconds INT NOT NULL DEFAULT 90,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS campaigns_user_idx ON public.campaigns(user_id);

-- Campaign recipients (from CSV)
CREATE TABLE IF NOT EXISTS public.campaign_recipients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id UUID NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  company_name TEXT,
  recruiter_name TEXT,
  email TEXT NOT NULL,
  job_title TEXT,
  status public.recipient_status NOT NULL DEFAULT 'pending',
  personalized_subject TEXT,
  personalized_body TEXT,
  sent_at TIMESTAMPTZ,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS recipients_campaign_idx ON public.campaign_recipients(campaign_id);
CREATE INDEX IF NOT EXISTS recipients_user_idx ON public.campaign_recipients(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS recipients_unique_per_campaign ON public.campaign_recipients(campaign_id, lower(email));

-- Email logs
CREATE TABLE IF NOT EXISTS public.email_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  campaign_id UUID REFERENCES public.campaigns(id) ON DELETE CASCADE,
  recipient_email TEXT NOT NULL,
  company_name TEXT,
  status TEXT NOT NULL,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS logs_user_idx ON public.email_logs(user_id);
CREATE INDEX IF NOT EXISTS logs_campaign_idx ON public.email_logs(campaign_id);

-- Grants + row level security
GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles, public.resumes, public.smtp_settings, public.templates,
  public.campaigns, public.campaign_recipients, public.email_logs TO authenticated;
GRANT ALL ON public.profiles, public.resumes, public.smtp_settings, public.templates,
  public.campaigns, public.campaign_recipients, public.email_logs TO service_role;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.resumes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.smtp_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.campaign_recipients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "profiles_select_own" ON public.profiles;
DROP POLICY IF EXISTS "profiles_insert_own" ON public.profiles;
DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_select_own" ON public.profiles FOR SELECT TO authenticated USING (auth.uid() = id);
CREATE POLICY "profiles_insert_own" ON public.profiles FOR INSERT TO authenticated WITH CHECK (auth.uid() = id);
CREATE POLICY "profiles_update_own" ON public.profiles FOR UPDATE TO authenticated USING (auth.uid() = id);

DROP POLICY IF EXISTS "resumes_own" ON public.resumes;
CREATE POLICY "resumes_own" ON public.resumes FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "smtp_own" ON public.smtp_settings;
CREATE POLICY "smtp_own" ON public.smtp_settings FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "templates_own" ON public.templates;
CREATE POLICY "templates_own" ON public.templates FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "campaigns_own" ON public.campaigns;
CREATE POLICY "campaigns_own" ON public.campaigns FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "recipients_own" ON public.campaign_recipients;
CREATE POLICY "recipients_own" ON public.campaign_recipients FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "logs_own" ON public.email_logs;
CREATE POLICY "logs_own" ON public.email_logs FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- updated_at trigger
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END $$;

DROP TRIGGER IF EXISTS profiles_updated ON public.profiles;
DROP TRIGGER IF EXISTS smtp_updated ON public.smtp_settings;
DROP TRIGGER IF EXISTS templates_updated ON public.templates;
CREATE TRIGGER profiles_updated BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER smtp_updated BEFORE UPDATE ON public.smtp_settings FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER templates_updated BEFORE UPDATE ON public.templates FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Auto-create profile on signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name)
  VALUES (NEW.id, COALESCE(NEW.raw_user_meta_data->>'full_name', ''))
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.set_updated_at() FROM PUBLIC, anon, authenticated;

-- Storage bucket for resumes / cover letters (private)
INSERT INTO storage.buckets (id, name, public) VALUES ('resumes', 'resumes', false) ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "resumes_storage_select_own" ON storage.objects;
DROP POLICY IF EXISTS "resumes_storage_insert_own" ON storage.objects;
DROP POLICY IF EXISTS "resumes_storage_update_own" ON storage.objects;
DROP POLICY IF EXISTS "resumes_storage_delete_own" ON storage.objects;
CREATE POLICY "resumes_storage_select_own" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'resumes' AND auth.uid()::text = (storage.foldername(name))[1]);
CREATE POLICY "resumes_storage_insert_own" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'resumes' AND auth.uid()::text = (storage.foldername(name))[1]);
CREATE POLICY "resumes_storage_update_own" ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'resumes' AND auth.uid()::text = (storage.foldername(name))[1]);
CREATE POLICY "resumes_storage_delete_own" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'resumes' AND auth.uid()::text = (storage.foldername(name))[1]);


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

-- ============================================================
-- Background sending: the server (not the browser tab) sends emails.
-- next_send_at: when the next email for this campaign is due.
-- locked_until: short lock so two workers never send for the same campaign at once.
-- Safe to run more than once.
-- ============================================================
ALTER TABLE public.campaigns ADD COLUMN IF NOT EXISTS next_send_at TIMESTAMPTZ;
ALTER TABLE public.campaigns ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS campaigns_due_idx ON public.campaigns(next_send_at) WHERE status = 'sending';

NOTIFY pgrst, 'reload schema';
