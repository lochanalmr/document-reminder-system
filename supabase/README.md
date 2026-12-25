# Push reminders

Push reminders are sent at 8:00 AM in each subscribed device's most recently recorded timezone, once per active reminder due that day. The scheduler runs every minute and sends any due reminder from 8:00 AM onward that day. Web Push delivery is best-effort; the push service can queue an offline device's notification for up to 28 days.

## Deploy

1. Apply `migrations/20261225220000_push_reminders.sql` to the Supabase project.
2. Generate a VAPID key pair with `npx web-push generate-vapid-keys`. Add the public key to `VAPID_PUBLIC_KEY` in the site's `config.js`. Set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (a `mailto:` address or site URL), and a strong random `PUSH_CRON_SECRET` as Supabase Edge Function secrets, for example with `supabase secrets set VAPID_PUBLIC_KEY="<public>" VAPID_PRIVATE_KEY="<private>" VAPID_SUBJECT="mailto:you@example.com" PUSH_CRON_SECRET="<random-secret>"`. Never commit the private or cron secret.
3. Deploy the Edge Function with the Supabase CLI: `supabase functions deploy send-push-reminders`.
4. In the Supabase SQL editor, store the project URL and the same cron secret in Vault:

   ```sql
   select vault.create_secret('https://<project-ref>.supabase.co', 'project_url');
   select vault.create_secret('<same PUSH_CRON_SECRET>', 'push_cron_secret');
   ```

5. Run `schedule-push-reminders.sql` in the SQL editor to schedule the sender once per minute.
6. Deploy the site over HTTPS. A signed-in user enables notifications separately on each Android browser/device using the **Enable on this device** button.

The function authenticates scheduled calls with `PUSH_CRON_SECRET`; it does not expose the Supabase service-role key in the cron request. Delivery records prevent duplicate notifications and allow failed sends to retry.
