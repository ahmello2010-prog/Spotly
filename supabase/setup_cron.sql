-- =====================================================================
-- Spotly — Optional Automatic Scheduler Setup (pg_cron + pg_net)
-- Run ONLY after deploying the `send-push` Edge Function and setting
-- its secrets (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT,
-- PUSH_CRON_SECRET).
--
-- Replace:
--   1) <YOUR_PROJECT_REF> with your Supabase project ref (e.g. zjcoinnqrfpmlmdzwqep)
--   2) <YOUR_PUSH_CRON_SECRET> with the SAME secret value you saved in Edge Function Secrets
-- =====================================================================

create extension if not exists pg_cron with schema extensions;
create extension if not exists pg_net with schema extensions;

-- Remove old schedule safely if re-running
select cron.unschedule('spotly-push-scheduler')
where exists (
  select 1 from cron.job where jobname = 'spotly-push-scheduler'
);

-- Runs every 15 minutes (Africa/Cairo DST & quiet hours handled inside the Edge Function)
select cron.schedule(
  'spotly-push-scheduler',
  '*/15 * * * *',
  $$
  select net.http_post(
    url := 'https://<YOUR_PROJECT_REF>.supabase.co/functions/v1/send-push',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', '<YOUR_PUSH_CRON_SECRET>'
    ),
    body := jsonb_build_object('action', 'run_scheduler')
  );
  $$
);
