# Push reminders

The app sends one generic push per active reminder due date at 8:00 AM in the timezone last recorded for each subscribed device. The scheduler runs every minute and catches up later that local day if a run was missed. Push delivery is best-effort; Android's push service can queue an offline message for up to 28 days.

## Why the migration deployment failed

The Supabase project already has migration versions `20261225083009` (`init_documents_and_storage`) and `20261225085242` (`add_completed_at_to_documents`). The repository was missing both files, so the migration runner stopped before applying the push-reminder migration. Matching baseline files now live in `supabase/migrations/`; they recreate the existing tables, bucket, policies, and indexes on a fresh database. On the current project, Supabase should recognize those versions as already applied and continue with the newer migration. Do not manually mark these versions reverted or reapply the baseline SQL to the live database.

## One-time setup locations

1. **Generate the keys:** In a terminal, run `npx web-push generate-vapid-keys`. Keep the private key out of GitHub.
2. **Set the public key for the website:** In the GitHub repository, edit the root `config.js` file and set `VAPID_PUBLIC_KEY` to the generated public key. Commit and deploy this change with the website.
3. **Store server secrets:** In the Supabase Dashboard, select the `remindme` project (`lvgtkxhwdwkyqiwugdpc`), then open **Edge Functions > Secrets**. Add `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (for example, `mailto:address-you-control@example.com`), and a strong random `PUSH_CRON_SECRET`. Never put the private key or cron secret in `config.js` or commit them.
4. **Deploy the migrations:** If your GitHub-connected Supabase deployment runs migrations, rerun it after the matching files are merged. This repository has no `.github/workflows` directory, so any automatic migration job is configured outside the repository. If deploying manually instead, run these commands in a terminal from the repository root:

   ```sh
   supabase link --project-ref lvgtkxhwdwkyqiwugdpc
   supabase db push
   ```

   The two baseline versions are already recorded in the remote project; apply any newer pending migrations, including push reminders, optional reminder attachments, and expanded file-type support.
5. **Deploy the sender:** From the repository root, deploy the Edge Function with `supabase functions deploy send-push-reminders`.
6. **Save the scheduler credentials:** In the Supabase Dashboard, open **SQL Editor** and run the following, replacing the placeholder with the exact `PUSH_CRON_SECRET` from step 3:

   ```sql
   select vault.create_secret('https://lvgtkxhwdwkyqiwugdpc.supabase.co', 'project_url');
   select vault.create_secret('<PUSH_CRON_SECRET>', 'push_cron_secret');
   ```

7. **Install the schedule:** In the same **SQL Editor**, run the complete contents of `supabase/schedule-push-reminders.sql`. It creates the required `pg_cron` and `pg_net` extensions and schedules the Edge Function every minute.
8. **Enable on Android:** After the website is deployed, sign in on each Android browser/device and tap **Enable on this device** in the app. Notification permission is per device.

The Edge Function authenticates scheduled calls using `PUSH_CRON_SECRET`; the cron request does not contain the Supabase service-role key. A notification already queued while a phone is offline may be stale if its reminder changes before the phone reconnects.
