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
