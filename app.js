// ============================================================
// 1. IndexedDB Persistence Layer
// ============================================================
const DB_NAME = 'DocVaultDB';
const DB_VERSION = 1;
const STORE_NAME = 'documents';

let dbInstance = null;

function openDatabase() {
    return new Promise((resolve, reject) => {
        if (dbInstance) return resolve(dbInstance);
        const request = indexedDB.open(DB_NAME, DB_VERSION);

        request.onupgradeneeded = (event) => {
            const db = event.target.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
                const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
                store.createIndex('docDate', 'docDate', { unique: false });
                store.createIndex('uploadedAt', 'uploadedAt', { unique: false });
            }
        };

        request.onsuccess = (event) => {
            dbInstance = event.target.result;
            resolve(dbInstance);
        };

        request.onerror = (event) => {
            reject(event.target.error);
        };
    });
}

async function getAllDocumentsFromDB() {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
    });
}

async function saveDocumentToDB(doc) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const req = store.put(doc);
        req.onsuccess = () => resolve(doc);
        req.onerror = () => reject(req.error);
    });
}

async function deleteDocumentFromDB(id) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const req = store.delete(id);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
    });
}

// ============================================================
// 2. App State & DOM References
// ============================================================
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'application/pdf'];
const ALLOWED_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.pdf'];

let documents = [];
let selectedFile = null;
let selectedPreviewUrl = null;
let activeViewMode = 'timeline'; // 'timeline' | 'grid'
let activeStatusFilter = 'all'; // 'all' | 'overdue' | 'today' | 'upcoming'
let activeTagFilter = ''; // '' or specific tag name
let objectUrlCache = new Map(); // doc.id -> objectURL for thumbnails
let modalObjectUrl = null;
let pendingDeleteId = null;

// Cloud Auth & Sync state
const cloud = window.RemindMeCloud || null;
let currentSession = null;
let currentUser = null;
let realtimeChannel = null;
let realtimeRefreshTimer = null;
let authMode = 'signin'; // 'signin' | 'signup'
let pendingMigrationDocs = [];
let isLoadingDocuments = false;

// Upload form elements
const uploadForm = document.getElementById('uploadForm');
const dropzone = document.getElementById('dropzone');
const fileInput = document.getElementById('fileInput');
const dropzonePrompt = document.getElementById('dropzonePrompt');
const filePreviewArea = document.getElementById('filePreviewArea');
const imagePreview = document.getElementById('imagePreview');
const pdfPreviewBadge = document.getElementById('pdfPreviewBadge');
const selectedFileName = document.getElementById('selectedFileName');
const selectedFileMeta = document.getElementById('selectedFileMeta');
const clearFileBtn = document.getElementById('clearFileBtn');
const docTitleInput = document.getElementById('docTitle');
const docDateInput = document.getElementById('docDate');
const docTagInput = document.getElementById('docTag');
const docNoteInput = document.getElementById('docNote');
const fileError = document.getElementById('fileError');
const dateError = document.getElementById('dateError');
const scrollToUploadBtn = document.getElementById('scrollToUploadBtn');
const quickTagPills = document.getElementById('quickTagPills');

// Library controls
const searchInput = document.getElementById('searchInput');
const monthFilter = document.getElementById('monthFilter');
const exactDateFilter = document.getElementById('exactDateFilter');
const clearFiltersBtn = document.getElementById('clearFiltersBtn');
const sortSelect = document.getElementById('sortSelect');
const timelineViewBtn = document.getElementById('timelineViewBtn');
const gridViewBtn = document.getElementById('gridViewBtn');
const timelineViewContainer = document.getElementById('timelineViewContainer');
const gridViewContainer = document.getElementById('gridViewContainer');
const filterChipsRow = document.getElementById('filterChipsRow');
const dynamicTagChips = document.getElementById('dynamicTagChips');
const emptyState = document.getElementById('emptyState');
const emptyStateTitle = document.getElementById('emptyStateTitle');
const emptyStateSubtitle = document.getElementById('emptyStateSubtitle');
const addSamplesBtn = document.getElementById('addSamplesBtn');
const resultsSummary = document.getElementById('resultsSummary');
const docCountText = document.getElementById('docCountText');

// Preview modal elements
const previewModal = document.getElementById('previewModal');
const modalImage = document.getElementById('modalImage');
const modalPdfFrame = document.getElementById('modalPdfFrame');
const closeModalBtn = document.getElementById('closeModalBtn');
const closeModalBtnMobile = document.getElementById('closeModalBtnMobile');
const editDocForm = document.getElementById('editDocForm');
const editDocId = document.getElementById('editDocId');
const editTitle = document.getElementById('editTitle');
const editDate = document.getElementById('editDate');
const editTag = document.getElementById('editTag');
const editNote = document.getElementById('editNote');
const modalFileName = document.getElementById('modalFileName');
const modalFileMeta = document.getElementById('modalFileMeta');
const modalUploadedAt = document.getElementById('modalUploadedAt');
const modalDownloadBtn = document.getElementById('modalDownloadBtn');
const modalDeleteBtn = document.getElementById('modalDeleteBtn');

// Delete confirm modal
const deleteConfirmModal = document.getElementById('deleteConfirmModal');
const deleteDocName = document.getElementById('deleteDocName');
const cancelDeleteBtn = document.getElementById('cancelDeleteBtn');
const confirmDeleteBtn = document.getElementById('confirmDeleteBtn');

// Auth & Sync UI elements
const syncStatusDot = document.getElementById('syncStatusDot');
const syncModeText = document.getElementById('syncModeText');
const openAuthBtn = document.getElementById('openAuthBtn');
const accountChip = document.getElementById('accountChip');
const accountEmailText = document.getElementById('accountEmailText');
const signOutBtn = document.getElementById('signOutBtn');
const migrateBanner = document.getElementById('migrateBanner');
const migrateBannerText = document.getElementById('migrateBannerText');
const dismissMigrateBtn = document.getElementById('dismissMigrateBtn');
const confirmMigrateBtn = document.getElementById('confirmMigrateBtn');
const authModal = document.getElementById('authModal');
const authModalTitle = document.getElementById('authModalTitle');
const authModalSubtitle = document.getElementById('authModalSubtitle');
const closeAuthModalBtn = document.getElementById('closeAuthModalBtn');
const authTabSignIn = document.getElementById('authTabSignIn');
const authTabSignUp = document.getElementById('authTabSignUp');
const authForm = document.getElementById('authForm');
const authEmailInput = document.getElementById('authEmail');
const authPasswordInput = document.getElementById('authPassword');
const authMessage = document.getElementById('authMessage');
const authSubmitBtn = document.getElementById('authSubmitBtn');

// ============================================================
// 3. Utility Helpers
// ============================================================
function getTodayISO() {
    const now = new Date();
    const offset = now.getTimezoneOffset();
    const local = new Date(now.getTime() - offset * 60000);
    return local.toISOString().split('T')[0];
}

function formatFileSize(bytes) {
    if (!bytes) return '0 B';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getShortType(mimeType, fileName = '') {
    if (mimeType === 'application/pdf' || fileName.toLowerCase().endsWith('.pdf')) return 'PDF';
    if (mimeType === 'image/png' || fileName.toLowerCase().endsWith('.png')) return 'PNG';
    return 'JPG';
}

function formatDisplayDate(isoDate) {
    if (!isoDate) return '—';
    const parts = isoDate.split('-');
    if (parts.length !== 3) return isoDate;
    const dateObj = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    return dateObj.toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric'
    });
}

function formatMonthLabel(ym) {
    if (!ym || ym.length < 7) return 'Undated';
    const [year, month] = ym.split('-').map(Number);
    const dateObj = new Date(year, month - 1, 1);
    return dateObj.toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'long'
    });
}

function getDateStatus(isoDate) {
    if (!isoDate) return { status: 'upcoming', diffDays: 999, label: 'No date' };
    const [y, m, d] = isoDate.split('-').map(Number);
    const target = new Date(y, m - 1, d);
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const diffDays = Math.round((target - today) / (1000 * 60 * 60 * 24));

    if (diffDays < 0) {
        const abs = Math.abs(diffDays);
        return {
            status: 'overdue',
            diffDays,
            label: abs === 1 ? 'Yesterday' : `${abs} days ago`
        };
    }
    if (diffDays === 0) {
        return { status: 'today', diffDays: 0, label: 'Today' };
    }
    if (diffDays === 1) {
        return { status: 'upcoming', diffDays: 1, label: 'Tomorrow' };
    }
    return { status: 'upcoming', diffDays, label: `In ${diffDays} days` };
}

function getDateParts(isoDate) {
    if (!isoDate) return { day: '—', month: '', year: '' };
    const [y, m, d] = isoDate.split('-').map(Number);
    const dateObj = new Date(y, m - 1, d);
    return {
        day: d,
        month: dateObj.toLocaleDateString('en-US', { month: 'short' }),
        year: y
    };
}

function offsetDateISO(daysFromToday) {
    const d = new Date();
    d.setDate(d.getDate() + daysFromToday);
    const offset = d.getTimezoneOffset();
    return new Date(d.getTime() - offset * 60000).toISOString().split('T')[0];
}

function formatRelativeTimestamp(timestamp) {
    return new Date(timestamp).toLocaleString('en-US', {
        month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit'
    });
}

function stripExtension(filename) {
    return filename.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim();
}

function escapeHtml(str = '') {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
}

function getObjectUrlForDoc(doc) {
    if (doc.previewUrl) return doc.previewUrl;
    if (objectUrlCache.has(doc.id)) return objectUrlCache.get(doc.id);
    if (!doc.fileBlob) return '';
    const url = URL.createObjectURL(doc.fileBlob);
    objectUrlCache.set(doc.id, url);
    return url;
}

function revokeDocObjectUrl(id) {
    if (objectUrlCache.has(id)) {
        URL.revokeObjectURL(objectUrlCache.get(id));
        objectUrlCache.delete(id);
    }
}

function clearAllObjectUrls() {
    objectUrlCache.forEach(url => URL.revokeObjectURL(url));
    objectUrlCache.clear();
}

function showToast(message, type = 'success') {
    const container = document.getElementById('toastContainer');
    const toast = document.createElement('div');
    const colorClasses = type === 'error'
        ? 'bg-rose-600 text-white'
        : 'bg-slate-900 text-white';

    toast.className = `${colorClasses} px-4 py-2.5 rounded-xl shadow-lg text-xs font-medium flex items-center gap-2 pointer-events-auto animate-fade-in`;
    toast.innerHTML = `
        <span>${type === 'error' ? '⚠️' : '✓'}</span>
        <span>${escapeHtml(message)}</span>
    `;
    container.appendChild(toast);
    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transition = 'opacity 0.25s ease';
        setTimeout(() => toast.remove(), 250);
    }, 3000);
}

function isValidFile(file) {
    if (!file) return false;
    const lowerName = file.name.toLowerCase();
    const extValid = ALLOWED_EXTENSIONS.some(ext => lowerName.endsWith(ext));
    return ALLOWED_TYPES.includes(file.type) || extValid;
}

// ============================================================
// 4. Upload Form Logic
// ============================================================
function handleSelectedFile(file) {
    fileError.classList.add('hidden');

    if (!file) return;
    if (!isValidFile(file)) {
        fileError.textContent = 'Please select a valid JPG, JPEG, PNG, or PDF file.';
        fileError.classList.remove('hidden');
        return;
    }

    if (selectedPreviewUrl) {
        URL.revokeObjectURL(selectedPreviewUrl);
        selectedPreviewUrl = null;
    }

    selectedFile = file;
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');

    dropzonePrompt.classList.add('hidden');
    filePreviewArea.classList.remove('hidden');
    selectedFileName.textContent = file.name;
    selectedFileMeta.textContent = `${getShortType(file.type, file.name)} • ${formatFileSize(file.size)}`;

    if (isPdf) {
        imagePreview.classList.add('hidden');
        pdfPreviewBadge.classList.remove('hidden');
        pdfPreviewBadge.classList.add('flex');
    } else {
        selectedPreviewUrl = URL.createObjectURL(file);
        imagePreview.src = selectedPreviewUrl;
        imagePreview.classList.remove('hidden');
        pdfPreviewBadge.classList.add('hidden');
        pdfPreviewBadge.classList.remove('flex');
    }

    // Auto-fill title if blank
    if (!docTitleInput.value.trim()) {
        docTitleInput.value = stripExtension(file.name);
    }
}

function resetUploadForm() {
    if (selectedPreviewUrl) {
        URL.revokeObjectURL(selectedPreviewUrl);
        selectedPreviewUrl = null;
    }
    selectedFile = null;
    fileInput.value = '';
    uploadForm.reset();
    docDateInput.value = getTodayISO();
    dropzonePrompt.classList.remove('hidden');
    filePreviewArea.classList.add('hidden');
    imagePreview.src = '';
    fileError.classList.add('hidden');
    dateError.classList.add('hidden');
}

dropzone.addEventListener('click', (e) => {
    if (e.target.closest('#clearFileBtn')) return;
    fileInput.click();
});

dropzone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        fileInput.click();
    }
});

fileInput.addEventListener('change', (e) => {
    if (e.target.files && e.target.files[0]) {
        handleSelectedFile(e.target.files[0]);
    }
});

['dragenter', 'dragover'].forEach(evtName => {
    dropzone.addEventListener(evtName, (e) => {
        e.preventDefault();
        e.stopPropagation();
        dropzone.classList.add('dropzone-active');
    });
});

['dragleave', 'drop'].forEach(evtName => {
    dropzone.addEventListener(evtName, (e) => {
        e.preventDefault();
        e.stopPropagation();
        dropzone.classList.remove('dropzone-active');
    });
});

dropzone.addEventListener('drop', (e) => {
    const dt = e.dataTransfer;
    if (dt && dt.files && dt.files[0]) {
        handleSelectedFile(dt.files[0]);
    }
});

clearFileBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (selectedPreviewUrl) {
        URL.revokeObjectURL(selectedPreviewUrl);
        selectedPreviewUrl = null;
    }
    selectedFile = null;
    fileInput.value = '';
    dropzonePrompt.classList.remove('hidden');
    filePreviewArea.classList.add('hidden');
    imagePreview.src = '';
});

scrollToUploadBtn.addEventListener('click', () => {
    document.getElementById('uploadSection').scrollIntoView({ behavior: 'smooth' });
});

quickTagPills.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-quick-tag]');
    if (!btn) return;
    docTagInput.value = btn.dataset.quickTag;
    quickTagPills.querySelectorAll('[data-quick-tag]').forEach(el => {
        const isSelected = el === btn;
        el.classList.toggle('bg-indigo-600', isSelected);
        el.classList.toggle('text-white', isSelected);
        el.classList.toggle('border-indigo-600', isSelected);
        el.classList.toggle('bg-slate-50', !isSelected);
        el.classList.toggle('text-slate-600', !isSelected);
        el.classList.toggle('border-slate-200', !isSelected);
    });
});

uploadForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    let valid = true;

    fileError.classList.add('hidden');
    dateError.classList.add('hidden');

    if (!selectedFile) {
        fileError.textContent = 'Please select a document file to upload.';
        fileError.classList.remove('hidden');
        valid = false;
    }

    if (!docDateInput.value) {
        dateError.textContent = 'Please choose a reminder date for this document.';
        dateError.classList.remove('hidden');
        valid = false;
    }

    if (!valid) return;

    const submitBtn = document.getElementById('submitBtn');
    submitBtn.disabled = true;

    try {
        let newDoc = {
            id: (crypto && crypto.randomUUID) ? crypto.randomUUID() : `doc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
            title: docTitleInput.value.trim() || stripExtension(selectedFile.name) || 'Untitled Document',
            docDate: docDateInput.value,
            tag: docTagInput.value.trim(),
            note: docNoteInput.value.trim(),
            fileName: selectedFile.name,
            fileType: selectedFile.type || (selectedFile.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg'),
            fileSize: selectedFile.size,
            fileBlob: selectedFile,
            uploadedAt: Date.now()
        };

        if (currentUser && cloud) {
            newDoc = await cloud.uploadNewDocument(newDoc, currentUser.id);
        } else {
            await saveDocumentToDB(newDoc);
        }

        documents.push(newDoc);
        resetUploadForm();
        populateMonthFilter();
        renderDynamicTagChips();
        renderDocuments();
        showToast(currentUser ? 'Document uploaded & synced!' : 'Document added locally!');
    } catch (err) {
        console.error('Failed to save document:', err);
        showToast(currentUser ? (err.message || 'Could not upload document to cloud.') : 'Could not save file. Storage may be full.', 'error');
    } finally {
        submitBtn.disabled = false;
    }
});

// ============================================================
// 5. Filtering, Sorting & Rendering (Vertical Timeline + Grid)
// ============================================================
function populateMonthFilter() {
    const currentVal = monthFilter.value;
    const monthsSet = new Set();
    documents.forEach(doc => {
        if (doc.docDate && doc.docDate.length >= 7) {
            monthsSet.add(doc.docDate.slice(0, 7));
        }
    });

    const sortedMonths = Array.from(monthsSet).sort((a, b) => a.localeCompare(b));
    monthFilter.innerHTML = `<option value="all">All dates</option>`;
    sortedMonths.forEach(ym => {
        const opt = document.createElement('option');
        opt.value = ym;
        opt.textContent = formatMonthLabel(ym);
        monthFilter.appendChild(opt);
    });

    if (sortedMonths.includes(currentVal)) {
        monthFilter.value = currentVal;
    } else {
        monthFilter.value = 'all';
    }
}

function renderDynamicTagChips() {
    const tags = [...new Set(documents.map(d => (d.tag || '').trim()).filter(Boolean))].sort();
    if (activeTagFilter && !tags.includes(activeTagFilter)) {
        activeTagFilter = '';
    }
    dynamicTagChips.innerHTML = tags.map(tag => {
        const active = activeTagFilter === tag;
        const cls = active
            ? 'bg-indigo-600 text-white border-indigo-600'
            : 'bg-white text-slate-600 border-slate-200 hover:border-indigo-300 hover:text-indigo-700';
        return `<button type="button" data-tag-filter="${escapeHtml(tag)}" class="text-xs font-medium px-2.5 py-1 rounded-full border transition cursor-pointer ${cls}">${escapeHtml(tag)}</button>`;
    }).join('');
}

function updateStatusChipStyles() {
    filterChipsRow.querySelectorAll('.status-chip').forEach(btn => {
        const filter = btn.dataset.statusFilter;
        const isActive = activeStatusFilter === filter;
        btn.className = 'status-chip text-xs font-medium px-3 py-1 rounded-full transition cursor-pointer ';
        if (filter === 'all') {
            btn.className += isActive ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200';
        } else if (filter === 'overdue') {
            btn.className += isActive ? 'bg-rose-600 text-white' : 'bg-rose-50 text-rose-700 hover:bg-rose-100';
        } else if (filter === 'today') {
            btn.className += isActive ? 'bg-amber-500 text-white' : 'bg-amber-50 text-amber-700 hover:bg-amber-100';
        } else {
            btn.className += isActive ? 'bg-indigo-600 text-white' : 'bg-indigo-50 text-indigo-700 hover:bg-indigo-100';
        }
    });
}

function getFilteredAndSortedDocs() {
    const query = searchInput.value.trim().toLowerCase();
    const monthVal = monthFilter.value;
    const exactDateVal = exactDateFilter.value;
    const sortVal = sortSelect.value;

    const hasActiveFilter = Boolean(
        query || monthVal !== 'all' || exactDateVal || activeStatusFilter !== 'all' || activeTagFilter
    );
    clearFiltersBtn.classList.toggle('hidden', !hasActiveFilter);

    let filtered = documents.filter(doc => {
        if (query) {
            const haystack = `${doc.title} ${doc.tag || ''} ${doc.note || ''} ${doc.fileName || ''}`.toLowerCase();
            if (!haystack.includes(query)) return false;
        }
        if (exactDateVal && doc.docDate !== exactDateVal) {
            return false;
        } else if (monthVal !== 'all' && (!doc.docDate || !doc.docDate.startsWith(monthVal))) {
            return false;
        }
        if (activeStatusFilter !== 'all') {
            const { status } = getDateStatus(doc.docDate);
            if (status !== activeStatusFilter) return false;
        }
        if (activeTagFilter && (doc.tag || '').trim() !== activeTagFilter) {
            return false;
        }
        return true;
    });

    filtered.sort((a, b) => {
        if (sortVal === 'date-desc') {
            return (b.docDate || '').localeCompare(a.docDate || '') || b.uploadedAt - a.uploadedAt;
        }
        // Default: Soonest First (Chronological)
        return (a.docDate || '').localeCompare(b.docDate || '') || a.uploadedAt - b.uploadedAt;
    });

    return filtered;
}

function renderThumbnailHtml(doc, sizeClasses = 'w-14 h-14') {
    const shortType = getShortType(doc.fileType, doc.fileName);
    if (shortType === 'PDF') {
        return `
            <div class="${sizeClasses} rounded-xl bg-rose-50 border border-rose-200/70 text-rose-600 flex flex-col items-center justify-center shrink-0">
                <svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
                </svg>
                <span class="text-[9px] font-bold leading-none mt-0.5">PDF</span>
            </div>
        `;
    }
    const url = getObjectUrlForDoc(doc);
    return `
        <div class="${sizeClasses} rounded-xl bg-slate-100 border border-slate-200 overflow-hidden shrink-0">
            <img src="${url}" alt="${escapeHtml(doc.title)}" class="w-full h-full object-cover">
        </div>
    `;
}

function getStatusVisuals(status) {
    if (status === 'overdue') {
        return {
            node: 'bg-rose-500 ring-4 ring-rose-100',
            pill: 'bg-rose-50 text-rose-700 border-rose-200',
            accentBorder: 'border-l-rose-400',
            dateText: 'text-rose-700'
        };
    }
    if (status === 'today') {
        return {
            node: 'bg-amber-500 ring-4 ring-amber-100 pulse-today',
            pill: 'bg-amber-50 text-amber-700 border-amber-200',
            accentBorder: 'border-l-amber-400',
            dateText: 'text-amber-700'
        };
    }
    return {
        node: 'bg-indigo-500 ring-4 ring-indigo-50',
        pill: 'bg-indigo-50 text-indigo-700 border-indigo-200',
        accentBorder: 'border-l-indigo-400',
        dateText: 'text-slate-800'
    };
}

function renderDocuments() {
    const totalCount = documents.length;
    docCountText.textContent = `${totalCount} ${totalCount === 1 ? 'reminder' : 'reminders'}`;

    const filtered = getFilteredAndSortedDocs();

    if (totalCount === 0) {
        timelineViewContainer.classList.add('hidden');
        gridViewContainer.classList.add('hidden');
        emptyState.classList.remove('hidden');
        emptyStateTitle.textContent = 'Your reminder timeline is empty';
        emptyStateSubtitle.textContent = 'Upload your first JPG, PNG, or PDF document on the left with a reminder date to see it appear along the timeline.';
        addSamplesBtn.classList.remove('hidden');
        resultsSummary.textContent = '0 reminders in timeline';
        return;
    }

    if (filtered.length === 0) {
        timelineViewContainer.classList.add('hidden');
        gridViewContainer.classList.add('hidden');
        emptyState.classList.remove('hidden');
        emptyStateTitle.textContent = 'No matching reminders';
        emptyStateSubtitle.textContent = 'Try adjusting your search query, status chip, or date filter to see more results.';
        addSamplesBtn.classList.add('hidden');
        resultsSummary.textContent = `Showing 0 of ${totalCount} reminders`;
        return;
    }

    emptyState.classList.add('hidden');
    resultsSummary.textContent = filtered.length === totalCount
        ? `Showing ${totalCount} ${totalCount === 1 ? 'reminder' : 'reminders'} ordered by reminder date`
        : `Showing ${filtered.length} of ${totalCount} reminders`;

    if (activeViewMode === 'timeline') {
        gridViewContainer.classList.add('hidden');
        timelineViewContainer.classList.remove('hidden');

        // Group by Month & Year header along the vertical spine
        const groups = [];
        filtered.forEach(doc => {
            const ym = (doc.docDate && doc.docDate.length >= 7) ? doc.docDate.slice(0, 7) : 'unknown';
            let lastGroup = groups[groups.length - 1];
            if (!lastGroup || lastGroup.ym !== ym) {
                lastGroup = { ym, items: [] };
                groups.push(lastGroup);
            }
            lastGroup.items.push(doc);
        });

        const html = groups.map(group => {
            const monthHeading = group.ym === 'unknown' ? 'Undated' : formatMonthLabel(group.ym);
            const itemsHtml = group.items.map(doc => {
                const dateInfo = getDateStatus(doc.docDate);
                const parts = getDateParts(doc.docDate);
                const vis = getStatusVisuals(dateInfo.status);
                const shortType = getShortType(doc.fileType, doc.fileName);
                const typeBadgeCls = shortType === 'PDF'
                    ? 'bg-rose-50 text-rose-700 border-rose-200/70'
                    : shortType === 'PNG'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200/70'
                        : 'bg-indigo-50 text-indigo-700 border-indigo-200/70';

                return `
                    <div class="relative grid grid-cols-[24px_1fr] sm:grid-cols-[112px_28px_1fr] gap-3 sm:gap-4 items-start animate-fade-in">
                        <!-- Desktop Date Column -->
                        <div class="hidden sm:flex flex-col items-end pt-3 text-right">
                            <span class="text-sm font-bold ${vis.dateText} leading-tight">${parts.month} ${parts.day}</span>
                            <span class="text-[11px] text-slate-400 leading-tight">${parts.year}</span>
                            <span class="mt-1.5 inline-block text-[10px] font-semibold px-2 py-0.5 rounded-full border ${vis.pill}">${dateInfo.label}</span>
                        </div>

                        <!-- Timeline Node on Spine -->
                        <div class="flex flex-col items-center pt-5 sm:pt-4 relative z-10">
                            <span class="w-3.5 h-3.5 rounded-full ${vis.node} transition-transform"></span>
                        </div>

                        <!-- Horizontal Document Card -->
                        <article class="bg-white rounded-2xl border border-slate-200/80 border-l-4 ${vis.accentBorder} shadow-sm hover:shadow-md transition p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center gap-3.5">
                            <!-- Mobile inline date badge -->
                            <div class="flex sm:hidden items-center justify-between gap-2 pb-2 border-b border-slate-100">
                                <span class="text-xs font-bold ${vis.dateText}">${formatDisplayDate(doc.docDate)}</span>
                                <span class="text-[10px] font-semibold px-2 py-0.5 rounded-full border ${vis.pill}">${dateInfo.label}</span>
                            </div>

                            <!-- Thumbnail + Details -->
                            <div class="flex items-center gap-3.5 flex-1 min-w-0 cursor-pointer group" data-action="view" data-id="${doc.id}">
                                ${renderThumbnailHtml(doc, 'w-14 h-14 sm:w-16 sm:h-16')}
                                <div class="min-w-0 flex-1">
                                    <h4 class="text-sm font-semibold text-slate-900 group-hover:text-indigo-600 transition truncate">${escapeHtml(doc.title)}</h4>
                                    <div class="flex flex-wrap items-center gap-1.5 mt-1">
                                        ${doc.tag ? `<span class="text-[10px] font-medium bg-slate-100 text-slate-700 px-2 py-0.5 rounded-full">${escapeHtml(doc.tag)}</span>` : ''}
                                        <span class="text-[10px] font-bold border px-1.5 py-0.5 rounded-md ${typeBadgeCls}">${shortType}</span>
                                        <span class="text-[11px] text-slate-400">${formatFileSize(doc.fileSize)}</span>
                                    </div>
                                    ${doc.note ? `<p class="text-xs text-slate-500 mt-1.5 line-clamp-1">${escapeHtml(doc.note)}</p>` : ''}
                                </div>
                            </div>

                            <!-- Quick Actions -->
                            <div class="flex items-center justify-end gap-1 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100">
                                <button type="button" data-action="view" data-id="${doc.id}" title="View / Edit"
                                        class="p-2 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 transition cursor-pointer">
                                    <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                                        <path stroke-linecap="round" stroke-linejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                                        <path stroke-linecap="round" stroke-linejoin="round" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                                    </svg>
                                </button>
                                <button type="button" data-action="download" data-id="${doc.id}" title="Download"
                                        class="p-2 rounded-lg text-slate-500 hover:text-emerald-600 hover:bg-emerald-50 transition cursor-pointer">
                                    <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                                        <path stroke-linecap="round" stroke-linejoin="round" d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5m0 0l5-5m-5 5V4" />
                                    </svg>
                                </button>
                                <button type="button" data-action="delete" data-id="${doc.id}" title="Delete"
                                        class="p-2 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer">
                                    <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                                        <path stroke-linecap="round" stroke-linejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                    </svg>
                                </button>
                            </div>
                        </article>
                    </div>
                `;
            }).join('');

            return `
                <div class="mb-6 last:mb-0">
                    <div class="relative z-10 mb-3 sm:pl-[128px] flex items-center gap-2">
                        <span class="text-xs font-bold uppercase tracking-wider text-slate-500 bg-slate-100 border border-slate-200/80 px-3 py-1 rounded-full">${monthHeading}</span>
                        <span class="text-[11px] text-slate-400">${group.items.length} ${group.items.length === 1 ? 'item' : 'items'}</span>
                    </div>
                    <div class="space-y-4">${itemsHtml}</div>
                </div>
            `;
        }).join('');

        // Vertical spine line running continuously behind all nodes
        timelineViewContainer.innerHTML = `
            <div class="absolute top-0 bottom-0 left-[11px] sm:left-[141px] w-0.5 bg-slate-200 pointer-events-none"></div>
            ${html}
        `;
    } else {
        timelineViewContainer.classList.add('hidden');
        gridViewContainer.classList.remove('hidden');

        gridViewContainer.innerHTML = filtered.map(doc => {
            const shortType = getShortType(doc.fileType, doc.fileName);
            const dateInfo = getDateStatus(doc.docDate);
            const vis = getStatusVisuals(dateInfo.status);
            const url = getObjectUrlForDoc(doc);
            const previewBlock = shortType === 'PDF'
                ? `<div class="w-full h-40 bg-rose-50/70 flex flex-col items-center justify-center text-rose-600">
                        <svg class="w-12 h-12" fill="none" stroke="currentColor" stroke-width="1.5" viewBox="0 0 24 24">
                            <path stroke-linecap="round" stroke-linejoin="round" d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
                        </svg>
                        <span class="text-xs font-bold mt-1">PDF DOCUMENT</span>
                   </div>`
                : `<img src="${url}" alt="${escapeHtml(doc.title)}" class="w-full h-40 object-cover">`;

            return `
                <article class="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden flex flex-col hover:shadow-md transition animate-fade-in">
                    <div class="relative cursor-pointer group bg-slate-100" data-action="view" data-id="${doc.id}">
                        ${previewBlock}
                        <span class="absolute top-2.5 left-2.5 text-[10px] font-bold bg-white/90 text-slate-800 px-2 py-0.5 rounded-md shadow-sm">${shortType}</span>
                        <span class="absolute top-2.5 right-2.5 text-[10px] font-semibold px-2 py-0.5 rounded-full border shadow-sm ${vis.pill}">${dateInfo.label}</span>
                    </div>
                    <div class="p-4 flex-1 flex flex-col">
                        <h3 data-action="view" data-id="${doc.id}" class="text-sm font-semibold text-slate-900 hover:text-indigo-600 cursor-pointer truncate">${escapeHtml(doc.title)}</h3>
                        <p class="text-xs font-medium ${vis.dateText} mt-0.5">${formatDisplayDate(doc.docDate)}</p>
                        ${doc.tag ? `<span class="mt-2 self-start text-[10px] font-medium bg-slate-100 text-slate-600 px-2 py-0.5 rounded-full">${escapeHtml(doc.tag)}</span>` : ''}
                        ${doc.note ? `<p class="text-xs text-slate-500 mt-2 line-clamp-2">${escapeHtml(doc.note)}</p>` : ''}
                        <div class="mt-auto pt-3 flex items-center justify-between border-t border-slate-100 text-xs text-slate-400">
                            <span>${formatFileSize(doc.fileSize)}</span>
                            <div class="flex items-center gap-1">
                                <button type="button" data-action="view" data-id="${doc.id}" title="View" class="p-1.5 rounded-lg hover:bg-indigo-50 hover:text-indigo-600 transition cursor-pointer">
                                    <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                                        <path stroke-linecap="round" stroke-linejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                                        <path stroke-linecap="round" stroke-linejoin="round" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                                    </svg>
                                </button>
                                <button type="button" data-action="download" data-id="${doc.id}" title="Download" class="p-1.5 rounded-lg hover:bg-emerald-50 hover:text-emerald-600 transition cursor-pointer">
                                    <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                                        <path stroke-linecap="round" stroke-linejoin="round" d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5m0 0l5-5m-5 5V4" />
                                    </svg>
                                </button>
                                <button type="button" data-action="delete" data-id="${doc.id}" title="Delete" class="p-1.5 rounded-lg hover:bg-rose-50 hover:text-rose-600 transition cursor-pointer">
                                    <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                                        <path stroke-linecap="round" stroke-linejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                    </svg>
                                </button>
                            </div>
                        </div>
                    </div>
                </article>
            `;
        }).join('');
    }
}

// Sample reminders generator (uses inline SVG thumbnails rendered as Blob)
function createSampleImageBlob(title, bgColor, accentColor) {
    const svg = `
        <svg xmlns="http://www.w3.org/2000/svg" width="600" height="400" viewBox="0 0 600 400">
            <rect width="600" height="400" fill="${bgColor}"/>
            <rect x="40" y="40" width="520" height="320" rx="16" fill="#ffffff" stroke="${accentColor}" stroke-width="4"/>
            <rect x="76" y="84" width="180" height="18" rx="9" fill="${accentColor}"/>
            <rect x="76" y="124" width="420" height="12" rx="6" fill="#e2e8f0"/>
            <rect x="76" y="152" width="380" height="12" rx="6" fill="#e2e8f0"/>
            <rect x="76" y="180" width="320" height="12" rx="6" fill="#e2e8f0"/>
            <text x="76" y="290" font-family="Inter, Arial, sans-serif" font-size="28" font-weight="700" fill="#1e293b">${title}</text>
            <text x="76" y="324" font-family="Inter, Arial, sans-serif" font-size="16" fill="#64748b">Sample Document Preview</text>
        </svg>
    `;
    return new Blob([svg], { type: 'image/svg+xml' });
}

addSamplesBtn.addEventListener('click', async () => {
    const samples = [
        {
            title: 'Internet Bill - Past Due',
            docDate: offsetDateISO(-3),
            tag: 'Bills',
            note: 'Fiber broadband monthly statement #INV-4092',
            fileName: 'internet_bill_sample.jpg',
            fileType: 'image/jpeg',
            fileBlob: createSampleImageBlob('Internet Bill', '#fff1f2', '#f43f5e')
        },
        {
            title: 'Dental Checkup Receipt',
            docDate: offsetDateISO(0),
            tag: 'Medical',
            note: 'Claim reimbursement before end of day',
            fileName: 'dental_receipt_sample.jpg',
            fileType: 'image/jpeg',
            fileBlob: createSampleImageBlob('Dental Receipt', '#fffbeb', '#f59e0b')
        },
        {
            title: 'Laptop Warranty Card',
            docDate: offsetDateISO(12),
            tag: 'Warranty',
            note: '2-year coverage expires soon — check battery health',
            fileName: 'laptop_warranty_sample.png',
            fileType: 'image/png',
            fileBlob: createSampleImageBlob('Laptop Warranty', '#eef2ff', '#6366f1')
        }
    ];

    addSamplesBtn.disabled = true;
    try {
        for (const s of samples) {
            let doc = {
                id: (crypto && crypto.randomUUID) ? crypto.randomUUID() : `sample_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
                ...s,
                fileSize: s.fileBlob.size,
                uploadedAt: Date.now()
            };
            if (currentUser && cloud) {
                doc = await cloud.uploadNewDocument(doc, currentUser.id);
            } else {
                await saveDocumentToDB(doc);
            }
            documents.push(doc);
        }
        populateMonthFilter();
        renderDynamicTagChips();
        renderDocuments();
        showToast(currentUser ? 'Sample reminders synced to cloud!' : 'Sample reminders added to timeline!');
    } catch (err) {
        console.error('Failed to add samples:', err);
        showToast('Could not add sample reminders.', 'error');
    } finally {
        addSamplesBtn.disabled = false;
    }
});

// Event delegation for document actions
function handleLibraryClick(e) {
    const target = e.target.closest('[data-action]');
    if (!target) return;
    const action = target.dataset.action;
    const id = target.dataset.id;
    const doc = documents.find(d => d.id === id);
    if (!doc) return;

    if (action === 'view') {
        openPreviewModal(doc);
    } else if (action === 'download') {
        downloadDocument(doc);
    } else if (action === 'delete') {
        promptDeleteDocument(doc);
    }
}

timelineViewContainer.addEventListener('click', handleLibraryClick);
gridViewContainer.addEventListener('click', handleLibraryClick);

// Quick filter chips delegation
filterChipsRow.addEventListener('click', (e) => {
    const statusBtn = e.target.closest('[data-status-filter]');
    if (statusBtn) {
        activeStatusFilter = statusBtn.dataset.statusFilter;
        updateStatusChipStyles();
        renderDocuments();
        return;
    }
    const tagBtn = e.target.closest('[data-tag-filter]');
    if (tagBtn) {
        const clickedTag = tagBtn.dataset.tagFilter;
        activeTagFilter = activeTagFilter === clickedTag ? '' : clickedTag;
        renderDynamicTagChips();
        renderDocuments();
    }
});

// View toggle buttons
timelineViewBtn.addEventListener('click', () => {
    activeViewMode = 'timeline';
    timelineViewBtn.className = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition bg-white text-slate-900 shadow-sm cursor-pointer';
    gridViewBtn.className = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition text-slate-600 hover:text-slate-900 cursor-pointer';
    renderDocuments();
});

gridViewBtn.addEventListener('click', () => {
    activeViewMode = 'grid';
    gridViewBtn.className = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition bg-white text-slate-900 shadow-sm cursor-pointer';
    timelineViewBtn.className = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition text-slate-600 hover:text-slate-900 cursor-pointer';
    renderDocuments();
});

// Filters & Sort listeners
searchInput.addEventListener('input', renderDocuments);
sortSelect.addEventListener('change', renderDocuments);
monthFilter.addEventListener('change', () => {
    if (monthFilter.value !== 'all') exactDateFilter.value = '';
    renderDocuments();
});
exactDateFilter.addEventListener('change', () => {
    if (exactDateFilter.value) monthFilter.value = 'all';
    renderDocuments();
});
clearFiltersBtn.addEventListener('click', () => {
    searchInput.value = '';
    monthFilter.value = 'all';
    exactDateFilter.value = '';
    activeStatusFilter = 'all';
    activeTagFilter = '';
    updateStatusChipStyles();
    renderDynamicTagChips();
    renderDocuments();
});

// ============================================================
// 6. Preview Modal, Edit, Download & Delete
// ============================================================
async function openPreviewModal(doc) {
    if (modalObjectUrl) {
        URL.revokeObjectURL(modalObjectUrl);
        modalObjectUrl = null;
    }

    let mediaUrl = '';
    if (doc.fileBlob) {
        modalObjectUrl = URL.createObjectURL(doc.fileBlob);
        mediaUrl = modalObjectUrl;
    } else if (doc.previewUrl) {
        mediaUrl = doc.previewUrl;
    } else if (doc.storagePath && cloud) {
        try {
            mediaUrl = await cloud.getSignedUrl(doc.storagePath, 3600);
            doc.previewUrl = mediaUrl;
        } catch (err) {
            console.error('Could not load signed preview URL:', err);
            showToast('Could not load file preview.', 'error');
        }
    }

    const isPdf = getShortType(doc.fileType, doc.fileName) === 'PDF';

    if (isPdf) {
        modalImage.classList.add('hidden');
        modalPdfFrame.src = mediaUrl;
        modalPdfFrame.classList.remove('hidden');
    } else {
        modalPdfFrame.classList.add('hidden');
        modalPdfFrame.src = '';
        modalImage.src = mediaUrl;
        modalImage.classList.remove('hidden');
    }

    editDocId.value = doc.id;
    editTitle.value = doc.title;
    editDate.value = doc.docDate;
    editTag.value = doc.tag || '';
    editNote.value = doc.note || '';
    modalFileName.textContent = doc.fileName;
    modalFileMeta.textContent = `${getShortType(doc.fileType, doc.fileName)} • ${formatFileSize(doc.fileSize)}`;
    modalUploadedAt.textContent = formatRelativeTimestamp(doc.uploadedAt);

    previewModal.classList.remove('hidden');
    previewModal.classList.add('flex');
    document.body.style.overflow = 'hidden';
}

function closePreviewModal() {
    previewModal.classList.add('hidden');
    previewModal.classList.remove('flex');
    modalImage.src = '';
    modalPdfFrame.src = '';
    document.body.style.overflow = '';
    if (modalObjectUrl) {
        URL.revokeObjectURL(modalObjectUrl);
        modalObjectUrl = null;
    }
}

closeModalBtn.addEventListener('click', closePreviewModal);
closeModalBtnMobile.addEventListener('click', closePreviewModal);
previewModal.addEventListener('click', (e) => {
    if (e.target === previewModal) closePreviewModal();
});

editDocForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = editDocId.value;
    const doc = documents.find(d => d.id === id);
    if (!doc) return;

    doc.title = editTitle.value.trim() || doc.title;
    doc.docDate = editDate.value || doc.docDate;
    doc.tag = editTag.value.trim();
    doc.note = editNote.value.trim();

    try {
        if (currentUser && cloud) {
            const updated = await cloud.updateDocumentMetadata(doc);
            Object.assign(doc, updated);
        } else {
            await saveDocumentToDB(doc);
        }
        populateMonthFilter();
        renderDynamicTagChips();
        renderDocuments();
        showToast(currentUser ? 'Reminder updated & synced.' : 'Reminder updated & re-ordered.');
    } catch (err) {
        console.error('Failed to update document:', err);
        showToast('Failed to update document.', 'error');
    }
});

async function downloadDocument(doc) {
    try {
        let blob = doc.fileBlob;
        if (!blob && doc.storagePath && cloud) {
            blob = await cloud.downloadFileBlob(doc.storagePath);
            doc.fileBlob = blob;
        }
        if (!blob) {
            showToast('File data not available.', 'error');
            return;
        }
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = doc.fileName || `${doc.title}.${getShortType(doc.fileType).toLowerCase()}`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
        console.error('Download failed:', err);
        showToast('Could not download file.', 'error');
    }
}

modalDownloadBtn.addEventListener('click', () => {
    const doc = documents.find(d => d.id === editDocId.value);
    if (doc) downloadDocument(doc);
});

modalDeleteBtn.addEventListener('click', () => {
    const doc = documents.find(d => d.id === editDocId.value);
    if (doc) promptDeleteDocument(doc);
});

function promptDeleteDocument(doc) {
    pendingDeleteId = doc.id;
    deleteDocName.textContent = `"${doc.title}"`;
    deleteConfirmModal.classList.remove('hidden');
    deleteConfirmModal.classList.add('flex');
}

function closeDeleteConfirm() {
    pendingDeleteId = null;
    deleteConfirmModal.classList.add('hidden');
    deleteConfirmModal.classList.remove('flex');
}

cancelDeleteBtn.addEventListener('click', closeDeleteConfirm);
deleteConfirmModal.addEventListener('click', (e) => {
    if (e.target === deleteConfirmModal) closeDeleteConfirm();
});

confirmDeleteBtn.addEventListener('click', async () => {
    if (!pendingDeleteId) return;
    const idToDelete = pendingDeleteId;
    closeDeleteConfirm();

    try {
        const docToDelete = documents.find(d => d.id === idToDelete);
        if (currentUser && cloud && docToDelete) {
            await cloud.deleteDocument(docToDelete);
        } else {
            await deleteDocumentFromDB(idToDelete);
        }
        revokeDocObjectUrl(idToDelete);
        documents = documents.filter(d => d.id !== idToDelete);
        if (editDocId.value === idToDelete && !previewModal.classList.contains('hidden')) {
            closePreviewModal();
        }
        populateMonthFilter();
        renderDynamicTagChips();
        renderDocuments();
        showToast(currentUser ? 'Document deleted from cloud.' : 'Document deleted.');
    } catch (err) {
        console.error('Failed to delete document:', err);
        showToast('Could not delete document.', 'error');
    }
});

// Keyboard Escape support
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        if (!authModal.classList.contains('hidden')) {
            closeAuthModal();
        } else if (!deleteConfirmModal.classList.contains('hidden')) {
            closeDeleteConfirm();
        } else if (!previewModal.classList.contains('hidden')) {
            closePreviewModal();
        }
    }
});

// ============================================================
// 7. Authentication, Cloud Sync & Local Migration
// ============================================================
function updateAuthUI() {
    if (currentUser) {
        openAuthBtn.classList.add('hidden');
        accountChip.classList.remove('hidden');
        accountChip.classList.add('flex');
        accountEmailText.textContent = currentUser.email || 'Signed in';
        syncStatusDot.className = 'w-2 h-2 rounded-full bg-emerald-500';
        syncModeText.textContent = 'Synced';
    } else {
        openAuthBtn.classList.remove('hidden');
        accountChip.classList.add('hidden');
        accountChip.classList.remove('flex');
        syncStatusDot.className = 'w-2 h-2 rounded-full bg-amber-400';
        syncModeText.textContent = 'Local only';
        migrateBanner.classList.add('hidden');
    }
}

function setAuthMode(mode) {
    authMode = mode;
    authMessage.classList.add('hidden');
    const isSignIn = mode === 'signin';

    authTabSignIn.className = `py-1.5 text-xs font-semibold rounded-lg transition cursor-pointer ${isSignIn ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`;
    authTabSignUp.className = `py-1.5 text-xs font-semibold rounded-lg transition cursor-pointer ${!isSignIn ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`;
    authModalTitle.textContent = isSignIn ? 'Sign in to RemindMe' : 'Create your account';
    authModalSubtitle.textContent = isSignIn
        ? 'Sync your documents and reminders across all your devices.'
        : 'Start syncing your reminders privately in the cloud.';
    authSubmitBtn.textContent = isSignIn ? 'Sign In' : 'Create Account';
    authPasswordInput.setAttribute('autocomplete', isSignIn ? 'current-password' : 'new-password');
}

function showAuthMessage(text, type = 'error') {
    authMessage.textContent = text;
    authMessage.className = `rounded-xl px-3.5 py-2.5 text-xs font-medium ${
        type === 'error'
            ? 'bg-rose-50 text-rose-700 border border-rose-200'
            : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
    }`;
}

function openAuthModal(defaultMode = 'signin') {
    setAuthMode(defaultMode);
    authForm.reset();
    authModal.classList.remove('hidden');
    authModal.classList.add('flex');
    document.body.style.overflow = 'hidden';
    setTimeout(() => authEmailInput.focus(), 50);
}

function closeAuthModal() {
    authModal.classList.add('hidden');
    authModal.classList.remove('flex');
    document.body.style.overflow = '';
}

openAuthBtn.addEventListener('click', () => openAuthModal('signin'));
closeAuthModalBtn.addEventListener('click', closeAuthModal);
authModal.addEventListener('click', (e) => {
    if (e.target === authModal) closeAuthModal();
});
authTabSignIn.addEventListener('click', () => setAuthMode('signin'));
authTabSignUp.addEventListener('click', () => setAuthMode('signup'));

authForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!cloud || !cloud.isConfigured()) {
        showAuthMessage('Cloud sync is not configured. Check config.js.');
        return;
    }

    const email = authEmailInput.value.trim();
    const password = authPasswordInput.value;
    if (!email || !password) return;

    authMessage.classList.add('hidden');
    authSubmitBtn.disabled = true;
    authSubmitBtn.textContent = authMode === 'signin' ? 'Signing in...' : 'Creating account...';

    try {
        if (authMode === 'signin') {
            await cloud.signInWithPassword(email, password);
            closeAuthModal();
            showToast('Signed in! Syncing your reminders...');
        } else {
            const data = await cloud.signUpWithPassword(email, password);
            if (data.session) {
                closeAuthModal();
                showToast('Account created & signed in!');
            } else {
                showAuthMessage('Account created! Please check your email inbox to confirm your address, then sign in.', 'success');
                setAuthMode('signin');
            }
        }
    } catch (err) {
        console.error('Auth error:', err);
        showAuthMessage(err.message || 'Authentication failed. Please try again.', 'error');
    } finally {
        authSubmitBtn.disabled = false;
        authSubmitBtn.textContent = authMode === 'signin' ? 'Sign In' : 'Create Account';
    }
});

signOutBtn.addEventListener('click', async () => {
    if (!cloud) return;
    try {
        await cloud.signOut();
        showToast('Signed out. Switched back to local mode.');
    } catch (err) {
        console.error('Sign out error:', err);
        showToast('Could not sign out.', 'error');
    }
});

async function checkPendingLocalMigration() {
    if (!currentUser) {
        pendingMigrationDocs = [];
        migrateBanner.classList.add('hidden');
        return;
    }
    try {
        const localDocs = await getAllDocumentsFromDB();
        pendingMigrationDocs = localDocs || [];
        if (pendingMigrationDocs.length > 0) {
            const count = pendingMigrationDocs.length;
            migrateBannerText.textContent = `We found ${count} local ${count === 1 ? 'reminder' : 'reminders'} on this device. Upload them to sync everywhere.`;
            migrateBanner.classList.remove('hidden');
        } else {
            migrateBanner.classList.add('hidden');
        }
    } catch (err) {
        console.warn('Could not check local DB for migration:', err);
    }
}

dismissMigrateBtn.addEventListener('click', () => {
    migrateBanner.classList.add('hidden');
});

confirmMigrateBtn.addEventListener('click', async () => {
    if (!currentUser || !cloud || pendingMigrationDocs.length === 0) return;

    confirmMigrateBtn.disabled = true;
    const total = pendingMigrationDocs.length;
    let uploaded = 0;

    try {
        for (const localDoc of pendingMigrationDocs) {
            confirmMigrateBtn.textContent = `Uploading ${uploaded + 1}/${total}...`;
            await cloud.uploadNewDocument(localDoc, currentUser.id);
            await deleteDocumentFromDB(localDoc.id);
            uploaded++;
        }
        pendingMigrationDocs = [];
        migrateBanner.classList.add('hidden');
        await loadActiveDocuments();
        showToast(`Synced ${uploaded} local ${uploaded === 1 ? 'reminder' : 'reminders'} to your account!`);
    } catch (err) {
        console.error('Migration error:', err);
        showToast(`Uploaded ${uploaded}/${total}. Error: ${err.message || 'Unknown error'}`, 'error');
        await checkPendingLocalMigration();
        await loadActiveDocuments();
    } finally {
        confirmMigrateBtn.disabled = false;
        confirmMigrateBtn.textContent = 'Upload & sync';
    }
});

function setupRealtimeSync() {
    if (realtimeChannel && cloud) {
        cloud.unsubscribeChannel(realtimeChannel);
        realtimeChannel = null;
    }
    if (!currentUser || !cloud) return;

    realtimeChannel = cloud.subscribeToDocuments(currentUser.id, () => {
        clearTimeout(realtimeRefreshTimer);
        realtimeRefreshTimer = setTimeout(() => {
            loadActiveDocuments({ silent: true });
        }, 350);
    });
}

async function loadActiveDocuments({ silent = false } = {}) {
    if (isLoadingDocuments) return;
    isLoadingDocuments = true;
    if (!silent) {
        resultsSummary.textContent = currentUser ? 'Syncing reminders...' : 'Loading timeline...';
    }

    try {
        clearAllObjectUrls();
        if (currentUser && cloud) {
            documents = await cloud.fetchDocuments();
        } else {
            documents = await getAllDocumentsFromDB();
        }
    } catch (err) {
        console.error('Failed to load documents:', err);
        if (!silent) {
            showToast(currentUser ? 'Could not sync with cloud.' : 'Could not open local storage database.', 'error');
        }
        documents = [];
    } finally {
        isLoadingDocuments = false;
    }

    populateMonthFilter();
    renderDynamicTagChips();
    renderDocuments();
}

async function applySession(session) {
    const prevUserId = currentUser ? currentUser.id : null;
    currentSession = session || null;
    currentUser = currentSession ? currentSession.user : null;
    const nextUserId = currentUser ? currentUser.id : null;

    updateAuthUI();

    if (prevUserId !== nextUserId) {
        setupRealtimeSync();
        await loadActiveDocuments();
        await checkPendingLocalMigration();
    }
}

// ============================================================
// 8. Initialization
// ============================================================
async function initApp() {
    docDateInput.value = getTodayISO();
    updateAuthUI();

    if (cloud && cloud.isConfigured()) {
        currentSession = await cloud.getSession();
        currentUser = currentSession ? currentSession.user : null;
        updateAuthUI();
        setupRealtimeSync();
        await loadActiveDocuments();
        await checkPendingLocalMigration();

        cloud.onAuthStateChange((_event, session) => {
            applySession(session);
        });
    } else {
        await loadActiveDocuments();
    }
}

initApp();
