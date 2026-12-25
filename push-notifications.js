// ============================================================
// Push subscription management for synced reminder notifications
// ============================================================
(function () {
    const config = window.REMINDME_CONFIG || {};

    function isSupported() {
        return Boolean(
            window.isSecureContext
            && 'Notification' in window
            && 'serviceWorker' in navigator
            && 'PushManager' in window
        );
    }

    function decodeApplicationServerKey(value) {
        const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
        const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
        return Uint8Array.from(atob(padded), (character) => character.charCodeAt(0));
    }

    async function getSubscription() {
        if (!isSupported()) return null;
        const registration = await navigator.serviceWorker.ready;
        return registration.pushManager.getSubscription();
    }

    async function enable() {
        if (!isSupported()) {
            throw new Error('Push notifications are not supported by this browser.');
        }
        if (!config.VAPID_PUBLIC_KEY) {
            throw new Error('Push notifications are not configured yet.');
        }
        if (!window.RemindMeCloud || !window.RemindMeCloud.isConfigured()) {
            throw new Error('Cloud sync is not configured.');
        }

        let permission = Notification.permission;
        if (permission === 'default') {
            permission = await Notification.requestPermission();
        }
        if (permission !== 'granted') {
            throw new Error('Allow notifications in your browser settings to enable reminders.');
        }

        const registration = await navigator.serviceWorker.ready;
        let subscription = await registration.pushManager.getSubscription();
        if (!subscription) {
            subscription = await registration.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: decodeApplicationServerKey(config.VAPID_PUBLIC_KEY)
            });
        }

        try {
            const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
            await window.RemindMeCloud.savePushSubscription(subscription, timeZone);
        } catch (error) {
            if (subscription) await subscription.unsubscribe();
            throw error;
        }

        return subscription;
    }

    async function disable() {
        const subscription = await getSubscription();
        if (!subscription) return;

        if (window.RemindMeCloud && window.RemindMeCloud.isConfigured()) {
            await window.RemindMeCloud.deletePushSubscription(subscription.endpoint);
        }

        await subscription.unsubscribe();
    }

    window.RemindMePush = {
        isSupported,
        getSubscription,
        enable,
        disable
    };
})();
