// ============================================================
// Supabase Auth, Database & Storage Sync Module
// ============================================================
(function () {
    const config = window.REMINDME_CONFIG || {};
    const BUCKET = config.STORAGE_BUCKET || 'documents';

    let client = null;
    if (window.supabase && config.SUPABASE_URL && config.SUPABASE_PUBLISHABLE_KEY) {
        client = window.supabase.createClient(config.SUPABASE_URL, config.SUPABASE_PUBLISHABLE_KEY, {
            auth: {
                persistSession: true,
                autoRefreshToken: true,
                detectSessionInUrl: true
            }
        });
    }

    function ensureClient() {
        if (!client) {
            throw new Error('Supabase client is not initialized. Check config.js and network access.');
        }
        return client;
    }

    function isUUID(value) {
        return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value || ''));
    }

    function generateUUID() {
        if (window.crypto && typeof window.crypto.randomUUID === 'function') {
            return window.crypto.randomUUID();
        }
        return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
            const r = (Math.random() * 16) | 0;
            const v = c === 'x' ? r : (r & 0x3) | 0x8;
            return v.toString(16);
        });
    }

    function sanitizeFileName(name) {
        return (name || 'document')
            .replace(/[^a-zA-Z0-9._-]+/g, '_')
            .replace(/^_+|_+$/g, '')
            .slice(0, 120) || 'document';
    }

    function rowToDoc(row) {
        return {
            id: row.id,
            userId: row.user_id,
            title: row.title,
            docDate: row.doc_date,
            tag: row.tag || '',
            note: row.note || '',
            fileName: row.file_name,
            fileType: row.file_type,
            fileSize: Number(row.file_size) || 0,
            storagePath: row.storage_path,
            uploadedAt: Number(row.uploaded_at) || Date.now(),
            updatedAt: row.updated_at || null,
            fileBlob: null,
            previewUrl: ''
        };
    }

    function buildStoragePath(userId, docId, fileName) {
        return `${userId}/${docId}/${sanitizeFileName(fileName)}`;
    }

    async function getSession() {
        if (!client) return null;
        const { data, error } = await client.auth.getSession();
        if (error) {
            console.warn('Supabase getSession error:', error);
            return null;
        }
        return data.session || null;
    }

    function onAuthStateChange(callback) {
        if (!client) return { unsubscribe: () => {} };
        const { data } = client.auth.onAuthStateChange((event, session) => {
            callback(event, session);
        });
        return data.subscription;
    }

    async function signInWithPassword(email, password) {
        const sb = ensureClient();
        const { data, error } = await sb.auth.signInWithPassword({ email, password });
        if (error) throw error;
        return data;
    }

    async function signUpWithPassword(email, password) {
        const sb = ensureClient();
        const { data, error } = await sb.auth.signUp({ email, password });
        if (error) throw error;
        return data;
    }

    async function signOut() {
        if (!client) return;
        const { error } = await client.auth.signOut();
        if (error) throw error;
    }

    async function fetchDocuments() {
        const sb = ensureClient();
        const { data, error } = await sb
            .from('documents')
            .select('*')
            .order('doc_date', { ascending: true })
            .order('uploaded_at', { ascending: true });

        if (error) throw error;
        const docs = (data || []).map(rowToDoc);

        // Batch-create signed URLs for thumbnails and previews
        const paths = docs.map(d => d.storagePath).filter(Boolean);
        if (paths.length > 0) {
            const { data: signedList, error: signErr } = await sb.storage
                .from(BUCKET)
                .createSignedUrls(paths, 3600);

            if (!signErr && Array.isArray(signedList)) {
                const urlByPath = new Map();
                signedList.forEach(item => {
                    if (item && item.path && item.signedUrl) {
                        urlByPath.set(item.path, item.signedUrl);
                    }
                });
                docs.forEach(d => {
                    d.previewUrl = urlByPath.get(d.storagePath) || '';
                });
            }
        }

        return docs;
    }

    async function getSignedUrl(storagePath, expiresIn = 3600) {
        const sb = ensureClient();
        const { data, error } = await sb.storage
            .from(BUCKET)
            .createSignedUrl(storagePath, expiresIn);
        if (error) throw error;
        return data.signedUrl;
    }

    async function downloadFileBlob(storagePath) {
        const sb = ensureClient();
        const { data, error } = await sb.storage
            .from(BUCKET)
            .download(storagePath);
        if (error) throw error;
        return data;
    }

    async function uploadNewDocument(doc, userId) {
        const sb = ensureClient();
        const docId = isUUID(doc.id) ? doc.id : generateUUID();
        const storagePath = buildStoragePath(userId, docId, doc.fileName);

        const contentType = doc.fileType || (doc.fileBlob && doc.fileBlob.type) || 'application/octet-stream';
        const { error: uploadErr } = await sb.storage
            .from(BUCKET)
            .upload(storagePath, doc.fileBlob, {
                contentType,
                upsert: true
            });

        if (uploadErr) throw uploadErr;

        const payload = {
            id: docId,
            user_id: userId,
            title: doc.title,
            doc_date: doc.docDate,
            tag: doc.tag || '',
            note: doc.note || '',
            file_name: doc.fileName,
            file_type: contentType,
            file_size: Number(doc.fileSize) || (doc.fileBlob ? doc.fileBlob.size : 0),
            storage_path: storagePath,
            uploaded_at: Number(doc.uploadedAt) || Date.now()
        };

        const { data, error: dbErr } = await sb
            .from('documents')
            .upsert(payload, { onConflict: 'id' })
            .select()
            .single();

        if (dbErr) {
            // Roll back orphan storage file
            await sb.storage.from(BUCKET).remove([storagePath]).catch(() => {});
            throw dbErr;
        }

        const saved = rowToDoc(data);
        saved.fileBlob = doc.fileBlob || null;
        try {
            saved.previewUrl = await getSignedUrl(saved.storagePath, 3600);
        } catch (e) {
            saved.previewUrl = '';
        }
        return saved;
    }

    async function updateDocumentMetadata(doc) {
        const sb = ensureClient();
        const { data, error } = await sb
            .from('documents')
            .update({
                title: doc.title,
                doc_date: doc.docDate,
                tag: doc.tag || '',
                note: doc.note || ''
            })
            .eq('id', doc.id)
            .select()
            .single();

        if (error) throw error;
        const updated = rowToDoc(data);
        updated.previewUrl = doc.previewUrl || '';
        updated.fileBlob = doc.fileBlob || null;
        return updated;
    }

    async function deleteDocument(doc) {
        const sb = ensureClient();
        const { error: dbErr } = await sb
            .from('documents')
            .delete()
            .eq('id', doc.id);
        if (dbErr) throw dbErr;

        if (doc.storagePath) {
            await sb.storage.from(BUCKET).remove([doc.storagePath]).catch((err) => {
                console.warn('Could not delete file from storage:', err);
            });
        }
    }

    function subscribeToDocuments(userId, onChange) {
        if (!client || !userId) return null;
        const channel = client
            .channel(`documents-sync-${userId}`)
            .on(
                'postgres_changes',
                {
                    event: '*',
                    schema: 'public',
                    table: 'documents',
                    filter: `user_id=eq.${userId}`
                },
                (payload) => onChange(payload)
            )
            .subscribe();

        return channel;
    }

    function unsubscribeChannel(channel) {
        if (client && channel) {
            client.removeChannel(channel);
        }
    }

    window.RemindMeCloud = {
        isConfigured: () => Boolean(client),
        getSession,
        onAuthStateChange,
        signInWithPassword,
        signUpWithPassword,
        signOut,
        fetchDocuments,
        getSignedUrl,
        downloadFileBlob,
        uploadNewDocument,
        updateDocumentMetadata,
        deleteDocument,
        subscribeToDocuments,
        unsubscribeChannel,
        generateUUID
    };
})();
