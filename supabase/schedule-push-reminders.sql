create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

select cron.unschedule(jobid)
from cron.job
where jobname = 'send-push-reminders';

select cron.schedule(
    'send-push-reminders',
    '* * * * *',
    $$
    select net.http_post(
        url := (select decrypted_secret
                from vault.decrypted_secrets
                where name = 'project_url')
            || '/functions/v1/send-push-reminders',
        headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'x-cron-secret', (
                select decrypted_secret
                from vault.decrypted_secrets
                where name = 'push_cron_secret'
            )
        ),
        body := '{}'::jsonb
    );
    $$
);
