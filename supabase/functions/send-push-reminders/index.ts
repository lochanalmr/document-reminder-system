import { createClient } from "@supabase/supabase-js";
import webpush from "web-push";

type PushSubscriptionRow = {
    id: string;
    user_id: string;
    endpoint: string;
    subscription: {
        endpoint: string;
        expirationTime?: number | null;
        keys: { p256dh: string; auth: string };
    };
    time_zone: string;
};

type ReminderRow = {
    id: string;
};

function jsonResponse(body: Record<string, unknown>, status = 200) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" }
    });
}

function localDateAndHour(timeZone: string, now: Date) {
    const parts = new Intl.DateTimeFormat("en-US", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        hourCycle: "h23"
    }).formatToParts(now);
    const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    return {
        date: `${values.year}-${values.month}-${values.day}`,
        hour: Number(values.hour)
    };
}

async function fetchAllSubscriptions(client: ReturnType<typeof createClient>) {
    const rows: PushSubscriptionRow[] = [];
    const pageSize = 500;
    for (let from = 0; ; from += pageSize) {
        const { data, error } = await client
            .from("push_subscriptions")
            .select("id,user_id,endpoint,subscription,time_zone")
            .order("id")
            .range(from, from + pageSize - 1);
        if (error) throw error;
        rows.push(...(data || []) as PushSubscriptionRow[]);
        if (!data || data.length < pageSize) return rows;
    }
}

Deno.serve(async (request) => {
    if (request.method !== "POST") {
        return jsonResponse({ error: "Method not allowed" }, 405);
    }

    const cronSecret = Deno.env.get("PUSH_CRON_SECRET");
    if (!cronSecret || request.headers.get("x-cron-secret") !== cronSecret) {
        return jsonResponse({ error: "Unauthorized" }, 401);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const vapidPublicKey = Deno.env.get("VAPID_PUBLIC_KEY");
    const vapidPrivateKey = Deno.env.get("VAPID_PRIVATE_KEY");
    const vapidSubject = Deno.env.get("VAPID_SUBJECT");
    if (!supabaseUrl || !serviceRoleKey || !vapidPublicKey || !vapidPrivateKey || !vapidSubject) {
        console.error("Push sender is missing required environment secrets.");
        return jsonResponse({ error: "Push sender is not configured." }, 500);
    }

    const client = createClient(supabaseUrl, serviceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false }
    });
    webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);

    let sent = 0;
    let skipped = 0;
    let failed = 0;
    const now = new Date();

    try {
        const subscriptions = await fetchAllSubscriptions(client);
        for (const subscription of subscriptions) {
            let endpoint: URL;
            try {
                endpoint = new URL(subscription.endpoint);
            } catch (error) {
                console.warn(`Removing invalid push endpoint for subscription ${subscription.id}:`, error);
                const { error: deleteError } = await client
                    .from("push_subscriptions")
                    .delete()
                    .eq("id", subscription.id);
                if (deleteError) throw deleteError;
                skipped++;
                continue;
            }
            if (endpoint.protocol !== "https:" || endpoint.hostname !== "fcm.googleapis.com") {
                console.warn(`Removing unsupported push endpoint for subscription ${subscription.id}.`);
                const { error: deleteError } = await client
                    .from("push_subscriptions")
                    .delete()
                    .eq("id", subscription.id);
                if (deleteError) throw deleteError;
                skipped++;
                continue;
            }

            let localTime;
            try {
                localTime = localDateAndHour(subscription.time_zone, now);
            } catch (error) {
                console.warn(`Skipping invalid timezone for subscription ${subscription.id}:`, error);
                skipped++;
                continue;
            }
            if (localTime.hour < 8) {
                skipped++;
                continue;
            }

            const { data: reminders, error: remindersError } = await client
                .from("documents")
                .select("id")
                .eq("user_id", subscription.user_id)
                .eq("doc_date", localTime.date)
                .is("completed_at", null);
            if (remindersError) throw remindersError;

            for (const reminder of (reminders || []) as ReminderRow[]) {
                const { data: claimed, error: claimError } = await client.rpc(
                    "claim_push_reminder_delivery",
                    {
                        p_subscription_id: subscription.id,
                        p_document_id: reminder.id,
                        p_due_date: localTime.date
                    }
                );
                if (claimError) throw claimError;
                if (!claimed) continue;

                try {
                    await webpush.sendNotification(
                        subscription.subscription,
                        JSON.stringify({
                            title: "Document reminder due today",
                            body: "Open RemindMe to view your reminder.",
                            tag: `reminder-${reminder.id}-${localTime.date}`,
                            url: "./"
                        }),
                        { TTL: 2419200, urgency: "high" }
                    );

                    const { error: completeError } = await client.rpc(
                        "complete_push_reminder_delivery",
                        {
                            p_subscription_id: subscription.id,
                            p_document_id: reminder.id,
                            p_due_date: localTime.date
                        }
                    );
                    if (completeError) throw completeError;
                    sent++;
                } catch (error) {
                    const statusCode = (error as { statusCode?: number }).statusCode;
                    if (statusCode === 404 || statusCode === 410) {
                        const { error: deleteError } = await client
                            .from("push_subscriptions")
                            .delete()
                            .eq("id", subscription.id);
                        if (deleteError) throw deleteError;
                    } else {
                        const { error: retryError } = await client.rpc(
                            "retry_push_reminder_delivery",
                            {
                                p_subscription_id: subscription.id,
                                p_document_id: reminder.id,
                                p_due_date: localTime.date
                            }
                        );
                        if (retryError) throw retryError;
                        console.error(`Could not deliver reminder ${reminder.id}:`, error);
                        failed++;
                    }
                }
            }
        }

        return jsonResponse({ sent, skipped, failed }, failed ? 500 : 200);
    } catch (error) {
        console.error("Push reminder run failed:", error);
        return jsonResponse({ error: "Push reminder run failed." }, 500);
    }
});
