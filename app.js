// ============================================================
// 1. IndexedDB Persistence Layer
// ============================================================
const DB_NAME = 'DocVaultDB';
const DB_VERSION = 1;
const STORE_NAME = 'documents';
const FILE_TYPE_BY_EXTENSION = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.avif': 'image/avif',
    '.jxl': 'image/jxl',
    '.heic': 'image/heic',
    '.heif': 'image/heif',
    '.svg': 'image/svg+xml',
    '.pdf': 'application/pdf',
    '.doc': 'application/msword',
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.odt': 'application/vnd.oasis.opendocument.text',
    '.rtf': 'application/rtf',
    '.xls': 'application/vnd.ms-excel',
    '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    '.ods': 'application/vnd.oasis.opendocument.spreadsheet',
    '.csv': 'text/csv',
    '.ppt': 'application/vnd.ms-powerpoint',
    '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    '.odp': 'application/vnd.oasis.opendocument.presentation',
    '.txt': 'text/plain',
    '.md': 'text/markdown'
};
const FILE_LABEL_BY_EXTENSION = {
    '.jpg': 'JPG',
    '.jpeg': 'JPG',
    '.png': 'PNG',
    '.gif': 'GIF',
    '.webp': 'WEBP',
    '.avif': 'AVIF',
    '.jxl': 'JXL',
    '.heic': 'HEIC',
    '.heif': 'HEIF',
    '.svg': 'SVG',
    '.pdf': 'PDF',
    '.doc': 'DOC',
    '.docx': 'DOCX',
    '.odt': 'ODT',
    '.rtf': 'RTF',
    '.xls': 'XLS',
    '.xlsx': 'XLSX',
    '.ods': 'ODS',
    '.csv': 'CSV',
    '.ppt': 'PPT',
    '.pptx': 'PPTX',
    '.odp': 'ODP',
    '.txt': 'TXT',
    '.md': 'MD'
};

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
const ALLOWED_TYPES = [...new Set(Object.values(FILE_TYPE_BY_EXTENSION))];
const ALLOWED_EXTENSIONS = Object.keys(FILE_TYPE_BY_EXTENSION);
const ARCHIVE_RETENTION_DAYS = 30;
const ARCHIVE_RETENTION_MS = ARCHIVE_RETENTION_DAYS * 24 * 60 * 60 * 1000;

let documents = [];
let selectedFile = null;
let selectedPreviewUrl = null;
let activeSection = 'active'; // 'active' | 'archive'
let activeViewMode = 'timeline'; // 'timeline' | 'grid'
let activeStatusFilter = 'all'; // 'all' | 'overdue' | 'today' | 'upcoming'
let activeTagFilter = ''; // '' or specific tag name
let objectUrlCache = new Map(); // doc.id -> objectURL for thumbnails
let modalObjectUrl = null;
let pendingDeleteId = null;
let pendingDeleteAllArchived = false;

// Cloud Auth & Sync state
const cloud = window.RemindMeCloud || null;
let currentSession = null;
let currentUser = null;
let realtimeChannel = null;
let realtimeRefreshTimer = null;
let authMode = 'signin'; // 'signin' | 'signup'
let pendingMigrationDocs = [];
let isLoadingDocuments = false;
let pushReminderNeedsSync = false;
let summaryGenerationId = 0;
let autoGeneratedTitle = '';
let autoGeneratedNotes = '';
let titleManuallyEdited = false;
let notesManuallyEdited = false;

// Upload form elements
const uploadForm = document.getElementById('uploadForm');
const dropzone = document.getElementById('dropzone');
const fileInput = document.getElementById('fileInput');
const dropzonePrompt = document.getElementById('dropzonePrompt');
const filePreviewArea = document.getElementById('filePreviewArea');
const imagePreview = document.getElementById('imagePreview');
const fileTypePreviewBadge = document.getElementById('fileTypePreviewBadge');
const fileTypePreviewText = document.getElementById('fileTypePreviewText');
const selectedFileName = document.getElementById('selectedFileName');
const selectedFileMeta = document.getElementById('selectedFileMeta');
const clearFileBtn = document.getElementById('clearFileBtn');
const docTitleInput = document.getElementById('docTitle');
const docTitleGenerationStatus = document.getElementById('docTitleGenerationStatus');
const docDateInput = document.getElementById('docDate');
const docTagInput = document.getElementById('docTag');
const docNoteInput = document.getElementById('docNote');
const docNoteGenerationStatus = document.getElementById('docNoteGenerationStatus');
const fileError = document.getElementById('fileError');
const dateError = document.getElementById('dateError');

// Library controls
const searchInput = document.getElementById('searchInput');
const searchFiltersToggleBtn = document.getElementById('searchFiltersToggleBtn');
const searchFilters = document.getElementById('searchFilters');
const searchFiltersToggleIcon = document.getElementById('searchFiltersToggleIcon');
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
const tagFiltersRow = document.getElementById('tagFiltersRow');
const emptyState = document.getElementById('emptyState');
const emptyStateTitle = document.getElementById('emptyStateTitle');
const emptyStateSubtitle = document.getElementById('emptyStateSubtitle');
const resultsSummary = document.getElementById('resultsSummary');
const docCountText = document.getElementById('docCountText');
const activeTabBtn = document.getElementById('activeTabBtn');
const archiveTabBtn = document.getElementById('archiveTabBtn');
const activeTabCount = document.getElementById('activeTabCount');
const archiveTabCount = document.getElementById('archiveTabCount');
const archiveInfoBanner = document.getElementById('archiveInfoBanner');
const emptyArchiveBtn = document.getElementById('emptyArchiveBtn');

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
const modalUploadedAtLabel = document.getElementById('modalUploadedAtLabel');
const modalPreviewMessage = document.getElementById('modalPreviewMessage');
const modalOpenInNewTabBtn = document.getElementById('modalOpenInNewTabBtn');
const modalFileActions = document.getElementById('modalFileActions');
const modalCompletedRow = document.getElementById('modalCompletedRow');
const modalCompletedAt = document.getElementById('modalCompletedAt');
const modalAutoDeleteRow = document.getElementById('modalAutoDeleteRow');
const modalAutoDeleteText = document.getElementById('modalAutoDeleteText');
const modalToggleCompleteBtn = document.getElementById('modalToggleCompleteBtn');
const modalToggleCompleteText = document.getElementById('modalToggleCompleteText');
const modalDownloadBtn = document.getElementById('modalDownloadBtn');
const modalDeleteBtn = document.getElementById('modalDeleteBtn');

// Delete confirm modal
const deleteConfirmModal = document.getElementById('deleteConfirmModal');
const deleteConfirmTitle = document.getElementById('deleteConfirmTitle');
const deleteConfirmMessage = document.getElementById('deleteConfirmMessage');
const deleteDocName = document.getElementById('deleteDocName');
const cancelDeleteBtn = document.getElementById('cancelDeleteBtn');
const confirmDeleteBtn = document.getElementById('confirmDeleteBtn');

// Auth & Sync UI elements
const syncStatusDot = document.getElementById('syncStatusDot');
const syncModeText = document.getElementById('syncModeText');
const openAuthBtn = document.getElementById('openAuthBtn');
const accountMenu = document.getElementById('accountMenu');
const accountMenuBtn = document.getElementById('accountMenuBtn');
const accountMenuDropdown = document.getElementById('accountMenuDropdown');
const accountInitial = document.getElementById('accountInitial');
const accountEmailText = document.getElementById('accountEmailText');
const signOutBtn = document.getElementById('signOutBtn');
const pushReminderPanel = document.getElementById('pushReminderPanel');
const pushReminderMessage = document.getElementById('pushReminderMessage');
const togglePushRemindersBtn = document.getElementById('togglePushRemindersBtn');
const uploadSection = document.getElementById('uploadSection');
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
    if (!mimeType && !fileName) return 'No attachment';
    const lowerName = (fileName || '').toLowerCase();
    const extension = ALLOWED_EXTENSIONS.find(ext => lowerName.endsWith(ext));
    if (extension) return FILE_LABEL_BY_EXTENSION[extension];
    const matchingExtension = ALLOWED_EXTENSIONS.find(ext => FILE_TYPE_BY_EXTENSION[ext] === mimeType);
    return matchingExtension ? FILE_LABEL_BY_EXTENSION[matchingExtension] : 'FILE';
}

function hasDocumentFile(doc) {
    return Boolean(doc.fileBlob || doc.fileName || doc.storagePath);
}

function isPdfFile(doc) {
    return doc.fileType === 'application/pdf' || (doc.fileName || '').toLowerCase().endsWith('.pdf');
}

function isPreviewableImage(doc) {
    const lowerName = (doc.fileName || '').toLowerCase();
    return ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/svg+xml', 'image/avif', 'image/jxl'].includes(doc.fileType)
        || ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg', '.avif', '.jxl'].some(ext => lowerName.endsWith(ext));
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

function formatRelativeTimestamp(timestamp) {
    return new Date(timestamp).toLocaleString('en-US', {
        month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit'
    });
}

function getActiveDocs() {
    return documents.filter(d => !d.completedAt);
}

function getArchivedDocs() {
    return documents.filter(d => Boolean(d.completedAt));
}

function getSectionDocs() {
    return activeSection === 'archive' ? getArchivedDocs() : getActiveDocs();
}

function getArchiveExpiryInfo(completedAt) {
    if (!completedAt) return null;
    const expiresAt = completedAt + ARCHIVE_RETENTION_MS;
    const remainingMs = expiresAt - Date.now();
    const daysLeft = Math.max(0, Math.ceil(remainingMs / (1000 * 60 * 60 * 24)));
    let label = `Deletes in ${daysLeft} days`;
    if (daysLeft <= 0) label = 'Deletes today';
    else if (daysLeft === 1) label = 'Deletes tomorrow';
    return {
        expiresAt,
        daysLeft,
        label,
        isUrgent: daysLeft <= 3
    };
}

function renderTickButtonHtml(doc, isArchived) {
    if (isArchived) {
        return `
            <button type="button" data-action="toggle-complete" data-id="${doc.id}"
                    title="Restore to Active reminders" aria-label="Restore ${escapeHtml(doc.title)} to active reminders"
                    class="tick-btn w-6 h-6 rounded-full bg-emerald-500 border-2 border-emerald-500 text-white hover:bg-emerald-600 hover:border-emerald-600 flex items-center justify-center shrink-0 transition cursor-pointer shadow-xs">
                <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="3" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7" />
                </svg>
            </button>
        `;
    }
    return `
        <button type="button" data-action="toggle-complete" data-id="${doc.id}"
                title="Mark complete & move to Archive" aria-label="Mark ${escapeHtml(doc.title)} as complete"
                class="tick-btn w-6 h-6 rounded-full bg-white border-2 border-slate-300 text-emerald-600 hover:border-emerald-500 hover:bg-emerald-50 flex items-center justify-center shrink-0 transition cursor-pointer">
            <svg class="w-3.5 h-3.5 opacity-0 transition-opacity" fill="none" stroke="currentColor" stroke-width="3" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7" />
            </svg>
        </button>
    `;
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

function getFileType(file) {
    const lowerName = file.name.toLowerCase();
    const extension = ALLOWED_EXTENSIONS.find(ext => lowerName.endsWith(ext));
    return (extension && FILE_TYPE_BY_EXTENSION[extension]) || file.type || 'application/octet-stream';
}

function setSummaryStatus(statusElement, message, isLoading = false) {
    statusElement.querySelector('span:last-child').textContent = message;
    statusElement.classList.toggle('hidden', !message);
    statusElement.classList.toggle('flex', Boolean(message));
    statusElement.classList.toggle('text-indigo-600', isLoading);
    statusElement.classList.toggle('text-slate-500', !isLoading);
    statusElement.querySelector('.summary-spinner').classList.toggle('hidden', !isLoading);
}

async function generateSelectedFileSummary(file) {
    const requestId = ++summaryGenerationId;
    setSummaryStatus(docTitleGenerationStatus, 'Generating title...', true);
    setSummaryStatus(docNoteGenerationStatus, 'Generating notes...', true);
    docTitleInput.setAttribute('aria-busy', 'true');
    docNoteInput.setAttribute('aria-busy', 'true');

    try {
        if (!cloud) throw new Error('Document summaries are not configured.');
        const summary = await cloud.generateDocumentSummary(file, getFileType(file));
        if (requestId !== summaryGenerationId || selectedFile !== file) return;

        if (!titleManuallyEdited && summary.title.trim()) {
            docTitleInput.value = summary.title.trim();
            autoGeneratedTitle = docTitleInput.value;
        }
        if (!notesManuallyEdited && summary.notes.trim()) {
            docNoteInput.value = summary.notes.trim();
            autoGeneratedNotes = docNoteInput.value;
        }
    } catch (error) {
        if (requestId !== summaryGenerationId || selectedFile !== file) return;
        console.warn('Could not generate document title and notes:', error);
        const errorMessage = error instanceof Error ? error.message : '';
        const message = errorMessage.includes('Sign in') || errorMessage.includes('4 MB')
            ? errorMessage
            : 'Could not generate automatically. Enter these manually.';
        setSummaryStatus(docTitleGenerationStatus, message);
        setSummaryStatus(docNoteGenerationStatus, message);
    } finally {
        if (requestId === summaryGenerationId) {
            docTitleInput.removeAttribute('aria-busy');
            docNoteInput.removeAttribute('aria-busy');
            if (!docTitleGenerationStatus.querySelector('.summary-spinner').classList.contains('hidden')) {
                setSummaryStatus(docTitleGenerationStatus, '');
            }
            if (!docNoteGenerationStatus.querySelector('.summary-spinner').classList.contains('hidden')) {
                setSummaryStatus(docNoteGenerationStatus, '');
            }
        }
    }
}

// ============================================================
// 4. Upload Form Logic
// ============================================================
function handleSelectedFile(file) {
    fileError.classList.add('hidden');

    if (!file) return;
    if (!isValidFile(file)) {
        fileError.textContent = 'Please select a supported image, PDF, Office, CSV, or text file.';
        fileError.classList.remove('hidden');
        return;
    }

    if (selectedPreviewUrl) {
        URL.revokeObjectURL(selectedPreviewUrl);
        selectedPreviewUrl = null;
    }

    selectedFile = file;
    const selectedFileType = getFileType(file);
    const selectedDoc = { fileType: selectedFileType, fileName: file.name };

    dropzonePrompt.classList.add('hidden');
    filePreviewArea.classList.remove('hidden');
    selectedFileName.textContent = file.name;
    selectedFileMeta.textContent = `${getShortType(selectedFileType, file.name)} • ${formatFileSize(file.size)}`;

    if (isPdfFile(selectedDoc)) {
        imagePreview.classList.add('hidden');
        fileTypePreviewBadge.classList.remove('hidden');
        fileTypePreviewBadge.classList.add('flex');
        fileTypePreviewText.textContent = 'PDF document';
    } else if (isPreviewableImage(selectedDoc)) {
        selectedPreviewUrl = URL.createObjectURL(file);
        imagePreview.src = selectedPreviewUrl;
        imagePreview.classList.remove('hidden');
        fileTypePreviewBadge.classList.add('hidden');
        fileTypePreviewBadge.classList.remove('flex');
    } else {
        imagePreview.classList.add('hidden');
        fileTypePreviewBadge.classList.remove('hidden');
        fileTypePreviewBadge.classList.add('flex');
        fileTypePreviewText.textContent = `${getShortType(selectedFileType, file.name)} file`;
    }

    if (!titleManuallyEdited || docTitleInput.value === autoGeneratedTitle) {
        docTitleInput.value = stripExtension(file.name);
        autoGeneratedTitle = docTitleInput.value;
        titleManuallyEdited = false;
    }
    if (!notesManuallyEdited || docNoteInput.value === autoGeneratedNotes) {
        docNoteInput.value = '';
        autoGeneratedNotes = '';
        notesManuallyEdited = false;
    }

    generateSelectedFileSummary(file);
}

function resetUploadForm() {
    summaryGenerationId++;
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
    autoGeneratedTitle = '';
    autoGeneratedNotes = '';
    titleManuallyEdited = false;
    notesManuallyEdited = false;
    docTitleInput.removeAttribute('aria-busy');
    docNoteInput.removeAttribute('aria-busy');
    setSummaryStatus(docTitleGenerationStatus, '');
    setSummaryStatus(docNoteGenerationStatus, '');
}

docTitleInput.addEventListener('input', () => {
    titleManuallyEdited = true;
    autoGeneratedTitle = '';
    setSummaryStatus(docTitleGenerationStatus, '');
});

docNoteInput.addEventListener('input', () => {
    notesManuallyEdited = true;
    autoGeneratedNotes = '';
    setSummaryStatus(docNoteGenerationStatus, '');
});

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
    summaryGenerationId++;
    if (selectedPreviewUrl) {
        URL.revokeObjectURL(selectedPreviewUrl);
        selectedPreviewUrl = null;
    }
    selectedFile = null;
    fileInput.value = '';
    dropzonePrompt.classList.remove('hidden');
    filePreviewArea.classList.add('hidden');
    imagePreview.src = '';
    docTitleInput.removeAttribute('aria-busy');
    docNoteInput.removeAttribute('aria-busy');
    setSummaryStatus(docTitleGenerationStatus, '');
    setSummaryStatus(docNoteGenerationStatus, '');
});

uploadForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    let valid = true;

    fileError.classList.add('hidden');
    dateError.classList.add('hidden');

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
            title: docTitleInput.value.trim() || (selectedFile ? stripExtension(selectedFile.name) : '') || 'Untitled Reminder',
            docDate: docDateInput.value,
            tag: docTagInput.value.trim(),
            note: docNoteInput.value.trim(),
            fileName: selectedFile ? selectedFile.name : null,
            fileType: selectedFile ? getFileType(selectedFile) : null,
            fileSize: selectedFile ? selectedFile.size : 0,
            fileBlob: selectedFile,
            uploadedAt: Date.now()
        };

        if (currentUser && cloud) {
            newDoc = await cloud.uploadNewDocument(newDoc, currentUser.id);
        } else {
            await saveDocumentToDB(newDoc);
        }

        documents.push(newDoc);
        const hasAttachment = Boolean(newDoc.fileBlob);
        resetUploadForm();
        populateMonthFilter();
        renderDynamicTagChips();
        renderDocuments();
        showToast(currentUser
            ? (hasAttachment ? 'Document uploaded & synced!' : 'Reminder synced!')
            : (hasAttachment ? 'Document added locally!' : 'Reminder added locally!'));
    } catch (err) {
        console.error('Failed to save document:', err);
        showToast(currentUser ? (err.message || 'Could not save reminder to cloud.') : 'Could not save reminder.', 'error');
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
    getSectionDocs().forEach(doc => {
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
    const tags = [...new Set(getSectionDocs().map(d => (d.tag || '').trim()).filter(Boolean))].sort();
    if (activeTagFilter && !tags.includes(activeTagFilter)) {
        activeTagFilter = '';
    }
    tagFiltersRow.classList.toggle('hidden', tags.length === 0);
    dynamicTagChips.innerHTML = tags.map(tag => {
        const active = activeTagFilter === tag;
        const cls = active
            ? 'bg-indigo-600 text-white border-indigo-600'
            : 'bg-white text-slate-600 border-slate-200 hover:border-indigo-300 hover:text-indigo-700';
        return `<button type="button" data-tag-filter="${escapeHtml(tag)}" class="text-xs font-medium px-2.5 py-1 rounded-full border transition cursor-pointer ${cls}">${escapeHtml(tag)}</button>`;
    }).join('');
}

function updateSectionTabsUI() {
    const activeCount = getActiveDocs().length;
    const archiveCount = getArchivedDocs().length;
    const isArchive = activeSection === 'archive';

    activeTabCount.textContent = activeCount;
    archiveTabCount.textContent = archiveCount;

    activeTabBtn.setAttribute('aria-selected', String(!isArchive));
    archiveTabBtn.setAttribute('aria-selected', String(isArchive));

    activeTabBtn.className = `inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
        !isArchive ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
    }`;
    archiveTabBtn.className = `inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
        isArchive ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
    }`;

    archiveInfoBanner.classList.toggle('hidden', !isArchive);
    emptyArchiveBtn.classList.toggle('hidden', !isArchive || archiveCount === 0);

    // Hide Active-only overdue/today/upcoming status chips in Archive mode
    filterChipsRow.querySelectorAll('.status-chip').forEach(btn => {
        btn.classList.toggle('hidden', isArchive && btn.dataset.statusFilter !== 'all');
    });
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
    const isArchive = activeSection === 'archive';

    const hasActiveFilter = Boolean(
        query || monthVal !== 'all' || exactDateVal || (!isArchive && activeStatusFilter !== 'all') || activeTagFilter
    );
    clearFiltersBtn.classList.toggle('hidden', !hasActiveFilter);

    let filtered = getSectionDocs().filter(doc => {
        if (query) {
            const haystack = `${doc.title} ${doc.tag || ''} ${doc.note || ''} ${doc.fileName || ''}`.toLowerCase();
            if (!haystack.includes(query)) return false;
        }
        if (exactDateVal && doc.docDate !== exactDateVal) {
            return false;
        } else if (monthVal !== 'all' && (!doc.docDate || !doc.docDate.startsWith(monthVal))) {
            return false;
        }
        if (!isArchive && activeStatusFilter !== 'all') {
            const { status } = getDateStatus(doc.docDate);
            if (status !== activeStatusFilter) return false;
        }
        if (activeTagFilter && (doc.tag || '').trim() !== activeTagFilter) {
            return false;
        }
        return true;
    });

    filtered.sort((a, b) => {
        if (isArchive) {
            // In Archive, show soonest-to-be-deleted first when ascending, or most recently completed first when descending
            if (sortVal === 'date-desc') {
                return (b.completedAt || 0) - (a.completedAt || 0);
            }
            return (a.completedAt || 0) - (b.completedAt || 0);
        }
        if (sortVal === 'date-desc') {
            return (b.docDate || '').localeCompare(a.docDate || '') || b.uploadedAt - a.uploadedAt;
        }
        // Default: Soonest First (Chronological)
        return (a.docDate || '').localeCompare(b.docDate || '') || a.uploadedAt - b.uploadedAt;
    });

    return filtered;
}

function renderThumbnailHtml(doc, sizeClasses = 'w-14 h-14') {
    if (!hasDocumentFile(doc)) {
        return `
            <div class="${sizeClasses} rounded-xl bg-slate-100 border border-slate-200 text-slate-400 flex flex-col items-center justify-center shrink-0">
                <svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24" aria-hidden="true">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M7 3h7l5 5v13H7a2 2 0 01-2-2V5a2 2 0 012-2zM14 3v5h5" />
                </svg>
                <span class="text-[8px] font-medium mt-0.5">No file</span>
            </div>
        `;
    }
    const shortType = getShortType(doc.fileType, doc.fileName);
    if (isPdfFile(doc)) {
        return `
            <div class="${sizeClasses} rounded-xl bg-rose-50 border border-rose-200/70 text-rose-600 flex flex-col items-center justify-center shrink-0">
                <svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
                </svg>
                <span class="text-[9px] font-bold leading-none mt-0.5">PDF</span>
            </div>
        `;
    }
    if (!isPreviewableImage(doc)) {
        return `
            <div class="${sizeClasses} rounded-xl bg-indigo-50 border border-indigo-200/70 text-indigo-600 flex flex-col items-center justify-center shrink-0">
                <svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24" aria-hidden="true">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M7 3h7l5 5v13H7a2 2 0 01-2-2V5a2 2 0 012-2zM14 3v5h5" />
                </svg>
                <span class="text-[8px] font-bold mt-0.5">${shortType}</span>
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
    updateSectionTabsUI();

    const activeCount = getActiveDocs().length;
    const isArchive = activeSection === 'archive';
    const sectionDocs = getSectionDocs();
    const sectionTotal = sectionDocs.length;

    docCountText.textContent = `${activeCount} active`;

    const filtered = getFilteredAndSortedDocs();

    if (sectionTotal === 0) {
        timelineViewContainer.classList.add('hidden');
        gridViewContainer.classList.add('hidden');
        emptyState.classList.remove('hidden');
        if (isArchive) {
            emptyStateTitle.textContent = 'Your archive is empty';
            emptyStateSubtitle.textContent = 'Completed reminders are moved here and automatically deleted after 30 days.';
            resultsSummary.textContent = '0 archived reminders';
        } else {
            emptyStateTitle.textContent = 'Your reminder timeline is empty';
            emptyStateSubtitle.textContent = 'Upload your first JPG, PNG, or PDF document on the left with a reminder date to see it appear along the timeline.';
            resultsSummary.textContent = '0 active reminders in timeline';
        }
        return;
    }

    if (filtered.length === 0) {
        timelineViewContainer.classList.add('hidden');
        gridViewContainer.classList.add('hidden');
        emptyState.classList.remove('hidden');
        emptyStateTitle.textContent = isArchive ? 'No matching archived reminders' : 'No matching reminders';
        emptyStateSubtitle.textContent = 'Try adjusting your search query, status chip, or date filter to see more results.';
        resultsSummary.textContent = `Showing 0 of ${sectionTotal} ${isArchive ? 'archived ' : ''}reminders`;
        return;
    }

    emptyState.classList.add('hidden');
    if (isArchive) {
        resultsSummary.textContent = filtered.length === sectionTotal
            ? `Showing ${sectionTotal} archived ${sectionTotal === 1 ? 'reminder' : 'reminders'}`
            : `Showing ${filtered.length} of ${sectionTotal} archived reminders`;
    } else {
        resultsSummary.textContent = filtered.length === sectionTotal
            ? `Showing ${sectionTotal} ${sectionTotal === 1 ? 'reminder' : 'reminders'} ordered by reminder date`
            : `Showing ${filtered.length} of ${sectionTotal} reminders`;
    }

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
                const expiryInfo = isArchive ? getArchiveExpiryInfo(doc.completedAt) : null;
                const vis = isArchive
                    ? {
                        node: 'bg-emerald-500 ring-4 ring-emerald-100',
                        pill: expiryInfo && expiryInfo.isUrgent
                            ? 'bg-rose-50 text-rose-700 border-rose-200'
                            : 'bg-amber-50 text-amber-700 border-amber-200',
                        accentBorder: 'border-l-emerald-400',
                        dateText: 'text-slate-500'
                    }
                    : getStatusVisuals(dateInfo.status);
                const badgeLabel = isArchive ? expiryInfo.label : dateInfo.label;
                const hasFile = hasDocumentFile(doc);
                const shortType = hasFile ? getShortType(doc.fileType, doc.fileName) : 'No attachment';
                const typeBadgeCls = !hasFile
                    ? 'bg-slate-100 text-slate-600 border-slate-200'
                    : shortType === 'PDF'
                    ? 'bg-rose-50 text-rose-700 border-rose-200/70'
                    : shortType === 'PNG'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200/70'
                        : 'bg-indigo-50 text-indigo-700 border-indigo-200/70';

                return `
                    <div class="relative grid grid-cols-[24px_minmax(0,1fr)] sm:grid-cols-[112px_28px_minmax(0,1fr)] gap-3 sm:gap-4 items-start animate-fade-in">
                        <!-- Desktop Date Column -->
                        <div class="hidden sm:flex flex-col items-end pt-3 text-right">
                            <span class="text-sm font-bold ${vis.dateText} leading-tight">${parts.month} ${parts.day}</span>
                            <span class="text-[11px] text-slate-400 leading-tight">${parts.year}</span>
                            <span class="mt-1.5 inline-block text-[10px] font-semibold px-2 py-0.5 rounded-full border ${vis.pill}">${badgeLabel}</span>
                        </div>

                        <!-- Timeline Node on Spine -->
                        <div class="flex flex-col items-center pt-5 sm:pt-4 relative z-10">
                            <span class="w-3.5 h-3.5 rounded-full ${vis.node} transition-transform"></span>
                        </div>

                        <!-- Horizontal Document Card -->
                        <article class="min-w-0 bg-white rounded-2xl border border-slate-200/80 border-l-4 ${vis.accentBorder} shadow-sm hover:shadow-md transition p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center gap-3.5 ${isArchive ? 'opacity-90' : ''}">
                            <!-- Mobile inline date badge -->
                            <div class="flex sm:hidden items-center justify-between gap-2 pb-2 border-b border-slate-100">
                                <span class="text-xs font-bold ${vis.dateText}">${formatDisplayDate(doc.docDate)}</span>
                                <span class="text-[10px] font-semibold px-2 py-0.5 rounded-full border ${vis.pill}">${badgeLabel}</span>
                            </div>

                            <!-- Tick Button + Thumbnail + Details -->
                            <div class="flex items-center gap-3 flex-1 min-w-0">
                                ${renderTickButtonHtml(doc, isArchive)}
                                <div class="flex items-center gap-3.5 flex-1 min-w-0 cursor-pointer group" data-action="view" data-id="${doc.id}">
                                    ${renderThumbnailHtml(doc, 'w-14 h-14 sm:w-16 sm:h-16')}
                                    <div class="min-w-0 flex-1">
                                        <h4 class="text-sm font-semibold ${isArchive ? 'text-slate-600 line-through decoration-slate-400' : 'text-slate-900'} group-hover:text-indigo-600 transition break-words sm:truncate">${escapeHtml(doc.title)}</h4>
                                        <div class="flex flex-wrap items-center gap-1.5 mt-1">
                                            ${doc.tag ? `<span class="text-[10px] font-medium bg-slate-100 text-slate-700 px-2 py-0.5 rounded-full">${escapeHtml(doc.tag)}</span>` : ''}
                                            <span class="text-[10px] font-bold border px-1.5 py-0.5 rounded-md ${typeBadgeCls}">${shortType}</span>
                                            ${hasFile ? `<span class="text-[11px] text-slate-400">${formatFileSize(doc.fileSize)}</span>` : ''}
                                        </div>
                                        ${isArchive && doc.completedAt ? `<p class="text-[11px] text-emerald-700 mt-1">Completed ${formatRelativeTimestamp(doc.completedAt)}</p>` : ''}
                                        ${!isArchive && doc.note ? `<p class="text-xs text-slate-500 mt-1.5 line-clamp-1">${escapeHtml(doc.note)}</p>` : ''}
                                    </div>
                                </div>
                            </div>

                            <!-- Quick Actions -->
                            <div class="flex items-center justify-end gap-1 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100">
                                ${isArchive ? `
                                <button type="button" data-action="toggle-complete" data-id="${doc.id}" title="Restore to Active"
                                        class="p-2 rounded-lg text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 transition cursor-pointer">
                                    <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                                        <path stroke-linecap="round" stroke-linejoin="round" d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6" />
                                    </svg>
                                </button>
                                ` : ''}
                                <button type="button" data-action="view" data-id="${doc.id}" title="View / Edit"
                                        class="p-2 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 transition cursor-pointer">
                                    <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                                        <path stroke-linecap="round" stroke-linejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                                        <path stroke-linecap="round" stroke-linejoin="round" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                                    </svg>
                                </button>
                                ${hasFile ? `<button type="button" data-action="download" data-id="${doc.id}" title="Download"
                                        class="p-2 rounded-lg text-slate-500 hover:text-emerald-600 hover:bg-emerald-50 transition cursor-pointer">
                                    <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                                        <path stroke-linecap="round" stroke-linejoin="round" d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5m0 0l5-5m-5 5V4" />
                                    </svg>
                                </button>` : ''}
                                <button type="button" data-action="delete" data-id="${doc.id}" title="Delete permanently"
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
            const hasFile = hasDocumentFile(doc);
            const shortType = hasFile ? getShortType(doc.fileType, doc.fileName) : 'No attachment';
            const dateInfo = getDateStatus(doc.docDate);
            const expiryInfo = isArchive ? getArchiveExpiryInfo(doc.completedAt) : null;
            const vis = isArchive
                ? {
                    pill: expiryInfo && expiryInfo.isUrgent
                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                        : 'bg-amber-50 text-amber-700 border-amber-200',
                    dateText: 'text-slate-500'
                }
                : getStatusVisuals(dateInfo.status);
            const badgeLabel = isArchive ? expiryInfo.label : dateInfo.label;
            const url = getObjectUrlForDoc(doc);
            const previewBlock = !hasFile
                ? `<div class="w-full h-40 bg-slate-100 flex flex-col items-center justify-center text-slate-400">
                        <svg class="w-12 h-12" fill="none" stroke="currentColor" stroke-width="1.5" viewBox="0 0 24 24" aria-hidden="true">
                            <path stroke-linecap="round" stroke-linejoin="round" d="M7 3h7l5 5v13H7a2 2 0 01-2-2V5a2 2 0 012-2zM14 3v5h5" />
                        </svg>
                        <span class="text-xs font-medium mt-1">NO ATTACHMENT</span>
                   </div>`
                : isPdfFile(doc)
                ? `<div class="w-full h-40 bg-rose-50/70 flex flex-col items-center justify-center text-rose-600">
                        <svg class="w-12 h-12" fill="none" stroke="currentColor" stroke-width="1.5" viewBox="0 0 24 24">
                            <path stroke-linecap="round" stroke-linejoin="round" d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
                        </svg>
                        <span class="text-xs font-bold mt-1">PDF DOCUMENT</span>
                   </div>`
                : isPreviewableImage(doc)
                    ? `<img src="${url}" alt="${escapeHtml(doc.title)}" class="w-full h-40 object-cover">`
                    : `<div class="w-full h-40 bg-indigo-50 flex flex-col items-center justify-center text-indigo-600">
                            <svg class="w-12 h-12" fill="none" stroke="currentColor" stroke-width="1.5" viewBox="0 0 24 24" aria-hidden="true">
                                <path stroke-linecap="round" stroke-linejoin="round" d="M7 3h7l5 5v13H7a2 2 0 01-2-2V5a2 2 0 012-2zM14 3v5h5" />
                            </svg>
                            <span class="text-xs font-bold mt-1">${shortType} FILE</span>
                       </div>`;

            return `
                <article class="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden flex flex-col hover:shadow-md transition animate-fade-in ${isArchive ? 'opacity-90' : ''}">
                    <div class="relative cursor-pointer group bg-slate-100" data-action="view" data-id="${doc.id}">
                        ${previewBlock}
                        <span class="absolute top-2.5 left-2.5 text-[10px] font-bold bg-white/90 text-slate-800 px-2 py-0.5 rounded-md shadow-sm">${shortType}</span>
                        <span class="absolute top-2.5 right-2.5 text-[10px] font-semibold px-2 py-0.5 rounded-full border shadow-sm ${vis.pill}">${badgeLabel}</span>
                    </div>
                    <div class="p-4 flex-1 flex flex-col">
                        <div class="flex items-start gap-2.5">
                            ${renderTickButtonHtml(doc, isArchive)}
                            <div class="min-w-0 flex-1">
                                <h3 data-action="view" data-id="${doc.id}" class="text-sm font-semibold ${isArchive ? 'text-slate-600 line-through decoration-slate-400' : 'text-slate-900'} hover:text-indigo-600 cursor-pointer truncate">${escapeHtml(doc.title)}</h3>
                                <p class="text-xs font-medium ${vis.dateText} mt-0.5">${formatDisplayDate(doc.docDate)}</p>
                            </div>
                        </div>
                        ${doc.tag ? `<span class="mt-2 self-start text-[10px] font-medium bg-slate-100 text-slate-600 px-2 py-0.5 rounded-full">${escapeHtml(doc.tag)}</span>` : ''}
                        ${isArchive && doc.completedAt ? `<p class="text-[11px] text-emerald-700 mt-2">Completed ${formatRelativeTimestamp(doc.completedAt)}</p>` : ''}
                        ${!isArchive && doc.note ? `<p class="text-xs text-slate-500 mt-2 line-clamp-2">${escapeHtml(doc.note)}</p>` : ''}
                        <div class="mt-auto pt-3 flex items-center justify-between border-t border-slate-100 text-xs text-slate-400">
                            <span>${hasFile ? formatFileSize(doc.fileSize) : 'No attachment'}</span>
                            <div class="flex items-center gap-1">
                                ${isArchive ? `
                                <button type="button" data-action="toggle-complete" data-id="${doc.id}" title="Restore to Active" class="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 transition cursor-pointer">
                                    <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                                        <path stroke-linecap="round" stroke-linejoin="round" d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6" />
                                    </svg>
                                </button>
                                ` : ''}
                                <button type="button" data-action="view" data-id="${doc.id}" title="View" class="p-1.5 rounded-lg hover:bg-indigo-50 hover:text-indigo-600 transition cursor-pointer">
                                    <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                                        <path stroke-linecap="round" stroke-linejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                                        <path stroke-linecap="round" stroke-linejoin="round" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                                    </svg>
                                </button>
                                ${hasFile ? `<button type="button" data-action="download" data-id="${doc.id}" title="Download" class="p-1.5 rounded-lg hover:bg-emerald-50 hover:text-emerald-600 transition cursor-pointer">
                                    <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                                        <path stroke-linecap="round" stroke-linejoin="round" d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5m0 0l5-5m-5 5V4" />
                                    </svg>
                                </button>` : ''}
                                <button type="button" data-action="delete" data-id="${doc.id}" title="Delete permanently" class="p-1.5 rounded-lg hover:bg-rose-50 hover:text-rose-600 transition cursor-pointer">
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

// Section tab switching (Active <-> Archive)
function setActiveSection(section) {
    if (activeSection === section) return;
    activeSection = section;
    activeStatusFilter = 'all';
    activeTagFilter = '';
    monthFilter.value = 'all';
    exactDateFilter.value = '';
    updateStatusChipStyles();
    populateMonthFilter();
    renderDynamicTagChips();
    renderDocuments();
}

activeTabBtn.addEventListener('click', () => setActiveSection('active'));
archiveTabBtn.addEventListener('click', () => setActiveSection('archive'));
emptyArchiveBtn.addEventListener('click', () => promptDeleteAllArchived());

// Event delegation for document actions
function handleLibraryClick(e) {
    const target = e.target.closest('[data-action]');
    if (!target) return;
    const action = target.dataset.action;
    const id = target.dataset.id;
    const doc = documents.find(d => d.id === id);
    if (!doc) return;

    if (action === 'toggle-complete') {
        toggleCompleteDocument(doc);
    } else if (action === 'view') {
        openPreviewModal(doc);
    } else if (action === 'download') {
        downloadDocument(doc);
    } else if (action === 'delete') {
        promptDeleteDocument(doc);
    }
}

async function toggleCompleteDocument(doc) {
    const isCurrentlyArchived = Boolean(doc.completedAt);
    const nextCompletedAt = isCurrentlyArchived ? null : Date.now();

    try {
        if (currentUser && cloud) {
            const updated = await cloud.updateDocumentCompletion(doc, nextCompletedAt);
            Object.assign(doc, updated);
        } else {
            doc.completedAt = nextCompletedAt;
            await saveDocumentToDB(doc);
        }

        if (!previewModal.classList.contains('hidden') && editDocId.value === doc.id) {
            updateModalCompletionUI(doc);
        }

        populateMonthFilter();
        renderDynamicTagChips();
        renderDocuments();

        if (nextCompletedAt) {
            showToast(`Moved "${doc.title}" to Archive (auto-deletes in 30 days).`);
        } else {
            showToast(`Restored "${doc.title}" to Active reminders.`);
        }
    } catch (err) {
        console.error('Failed to update completion status:', err);
        showToast('Could not update reminder status.', 'error');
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
    }
});

dynamicTagChips.addEventListener('click', (e) => {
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
searchFiltersToggleBtn.addEventListener('click', () => {
    const expanded = searchFiltersToggleBtn.getAttribute('aria-expanded') === 'true';
    const nextExpanded = !expanded;
    searchFiltersToggleBtn.setAttribute('aria-expanded', String(nextExpanded));
    searchFiltersToggleBtn.setAttribute('aria-label', nextExpanded ? 'Hide filters and view options' : 'Show filters and view options');
    searchFiltersToggleBtn.title = nextExpanded ? 'Hide filters and view options' : 'Show filters and view options';
    searchFilters.classList.toggle('hidden', !nextExpanded);
    searchFiltersToggleIcon.classList.toggle('rotate-180', nextExpanded);
});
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
    releaseModalObjectUrl();

    const hasFile = hasDocumentFile(doc);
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

    const isPdf = isPdfFile(doc);
    const canPreviewImage = isPreviewableImage(doc);
    const canPreviewPdf = isPdf && window.matchMedia('(min-width: 1024px)').matches;
    const isSafeMediaUrl = /^(?:blob:|https?:\/\/)/i.test(mediaUrl);
    const canPreview = hasFile && isSafeMediaUrl && (canPreviewImage || canPreviewPdf);
    const canOpenInNewTab = hasFile && isSafeMediaUrl && !canPreview;
    if (!hasFile) {
        modalPreviewMessage.textContent = 'No document attached';
    } else if (!isSafeMediaUrl) {
        modalPreviewMessage.textContent = 'Could not load the attached file.';
    } else if (isPdf && !canPreviewPdf) {
        modalPreviewMessage.textContent = 'PDF preview is available on desktop. Open it in a new tab on this device.';
    } else {
        modalPreviewMessage.textContent = `Preview is unavailable for ${getShortType(doc.fileType, doc.fileName)} files. Open this file in a new tab.`;
    }
    modalPreviewMessage.classList.toggle('hidden', canPreview);
    modalOpenInNewTabBtn.href = canOpenInNewTab ? mediaUrl : '';
    modalOpenInNewTabBtn.classList.toggle('hidden', !canOpenInNewTab);
    if (!canPreview) {
        modalImage.classList.add('hidden');
        modalImage.src = '';
        modalPdfFrame.classList.add('hidden');
        modalPdfFrame.src = '';
    } else if (isPdf) {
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
    modalFileName.textContent = doc.fileName || 'No attachment';
    modalFileMeta.textContent = hasFile ? `${getShortType(doc.fileType, doc.fileName)} • ${formatFileSize(doc.fileSize)}` : 'No file attached';
    modalUploadedAtLabel.textContent = hasFile ? 'Uploaded' : 'Created';
    modalUploadedAt.textContent = formatRelativeTimestamp(doc.uploadedAt);
    modalDownloadBtn.classList.toggle('hidden', !hasFile);
    modalFileActions.classList.toggle('grid-cols-1', !hasFile);
    modalFileActions.classList.toggle('grid-cols-2', hasFile);
    updateModalCompletionUI(doc);

    previewModal.classList.remove('hidden');
    previewModal.classList.add('flex');
    document.body.style.overflow = 'hidden';
}

function updateModalCompletionUI(doc) {
    const isArchived = Boolean(doc.completedAt);
    if (isArchived) {
        const expiry = getArchiveExpiryInfo(doc.completedAt);
        modalCompletedRow.classList.remove('hidden');
        modalCompletedRow.classList.add('flex');
        modalCompletedAt.textContent = formatRelativeTimestamp(doc.completedAt);
        modalAutoDeleteRow.classList.remove('hidden');
        modalAutoDeleteRow.classList.add('flex');
        modalAutoDeleteText.textContent = expiry ? expiry.label : 'Within 30 days';
        modalToggleCompleteBtn.className = 'w-full inline-flex items-center justify-center gap-1.5 border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold py-2.5 px-3 rounded-xl transition cursor-pointer';
        modalToggleCompleteText.textContent = 'Restore to Active Reminders';
    } else {
        modalCompletedRow.classList.add('hidden');
        modalCompletedRow.classList.remove('flex');
        modalAutoDeleteRow.classList.add('hidden');
        modalAutoDeleteRow.classList.remove('flex');
        modalToggleCompleteBtn.className = 'w-full inline-flex items-center justify-center gap-1.5 border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-semibold py-2.5 px-3 rounded-xl transition cursor-pointer';
        modalToggleCompleteText.textContent = 'Mark Complete & Archive';
    }
}

function closePreviewModal() {
    previewModal.classList.add('hidden');
    previewModal.classList.remove('flex');
    modalImage.src = '';
    modalPdfFrame.src = '';
    document.body.style.overflow = '';
    releaseModalObjectUrl();
}

function releaseModalObjectUrl() {
    if (!modalObjectUrl) return;
    const objectUrl = modalObjectUrl;
    modalObjectUrl = null;
    setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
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

modalToggleCompleteBtn.addEventListener('click', () => {
    const doc = documents.find(d => d.id === editDocId.value);
    if (doc) toggleCompleteDocument(doc);
});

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
    pendingDeleteAllArchived = false;
    deleteConfirmTitle.textContent = 'Permanently delete reminder?';
    deleteConfirmMessage.innerHTML = `This will permanently erase <span id="deleteDocName" class="font-medium text-slate-700">"${escapeHtml(doc.title)}"</span> and any attached file from the database. This cannot be undone.`;
    confirmDeleteBtn.textContent = 'Delete Permanently';
    deleteConfirmModal.classList.remove('hidden');
    deleteConfirmModal.classList.add('flex');
}

function promptDeleteAllArchived() {
    const archived = getArchivedDocs();
    if (archived.length === 0) return;
    pendingDeleteId = null;
    pendingDeleteAllArchived = true;
    deleteConfirmTitle.textContent = `Empty archive (${archived.length})?`;
    deleteConfirmMessage.innerHTML = `This will permanently erase all <span class="font-medium text-slate-700">${archived.length} archived ${archived.length === 1 ? 'reminder' : 'reminders'}</span> and their stored files from the database. This cannot be undone.`;
    confirmDeleteBtn.textContent = 'Erase All Permanently';
    deleteConfirmModal.classList.remove('hidden');
    deleteConfirmModal.classList.add('flex');
}

function closeDeleteConfirm() {
    pendingDeleteId = null;
    pendingDeleteAllArchived = false;
    deleteConfirmModal.classList.add('hidden');
    deleteConfirmModal.classList.remove('flex');
}

cancelDeleteBtn.addEventListener('click', closeDeleteConfirm);
deleteConfirmModal.addEventListener('click', (e) => {
    if (e.target === deleteConfirmModal) closeDeleteConfirm();
});

confirmDeleteBtn.addEventListener('click', async () => {
    if (pendingDeleteAllArchived) {
        closeDeleteConfirm();
        const archivedDocs = getArchivedDocs();
        if (archivedDocs.length === 0) return;
        try {
            let deletedIds = [];
            let failedCount = 0;
            if (currentUser && cloud) {
                const res = await cloud.purgeDocuments(archivedDocs);
                deletedIds = res.deletedIds;
                failedCount = res.failedCount;
            } else {
                for (const d of archivedDocs) {
                    await deleteDocumentFromDB(d.id);
                    deletedIds.push(d.id);
                }
            }
            const deletedSet = new Set(deletedIds);
            deletedIds.forEach(id => revokeDocObjectUrl(id));
            documents = documents.filter(d => !deletedSet.has(d.id));
            if (deletedSet.has(editDocId.value) && !previewModal.classList.contains('hidden')) {
                closePreviewModal();
            }
            populateMonthFilter();
            renderDynamicTagChips();
            renderDocuments();
            if (failedCount > 0) {
                showToast(`Erased ${deletedIds.length} archived item(s). ${failedCount} could not be deleted.`, 'error');
            } else {
                showToast(`Permanently erased ${deletedIds.length} archived ${deletedIds.length === 1 ? 'reminder' : 'reminders'}.`);
            }
        } catch (err) {
            console.error('Failed to empty archive:', err);
            showToast('Could not empty archive.', 'error');
        }
        return;
    }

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
        showToast(currentUser ? 'File and entry permanently erased.' : 'Document permanently deleted.');
    } catch (err) {
        console.error('Failed to delete document:', err);
        showToast(err.message || 'Could not delete document.', 'error');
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
        } else if (!accountMenuDropdown.classList.contains('hidden')) {
            closeAccountMenu(true);
        }
    }
});

// ============================================================
// 7. Authentication, Cloud Sync & Local Migration
// ============================================================
async function refreshPushReminderUI() {
    const push = window.RemindMePush;
    if (!currentUser || !push || !push.isSupported()) {
        positionPushReminderPanel(false);
        pushReminderPanel.classList.add('hidden');
        return;
    }

    pushReminderPanel.classList.remove('hidden');
    let subscription = null;
    pushReminderNeedsSync = false;
    try {
        subscription = await push.getSubscription();
        if (subscription) {
            const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
            await cloud.savePushSubscription(subscription, timeZone);
            togglePushRemindersBtn.textContent = 'Turn off on this device';
            pushReminderMessage.textContent = 'Notifications are enabled here for 8:00 AM local time on each due date.';
            pushReminderMessage.classList.add('hidden');
        } else if (Notification.permission === 'denied') {
            togglePushRemindersBtn.textContent = 'Notifications blocked';
            pushReminderMessage.textContent = 'Allow notifications for RemindMe in your browser settings to receive reminders.';
            pushReminderMessage.classList.remove('hidden');
        } else {
            togglePushRemindersBtn.textContent = 'Enable on this device';
            pushReminderMessage.textContent = 'Get a notification at 8:00 AM local time on each due date.';
            pushReminderMessage.classList.remove('hidden');
        }
    } catch (error) {
        console.error('Could not refresh push reminder status:', error);
        pushReminderNeedsSync = true;
        togglePushRemindersBtn.textContent = subscription ? 'Retry notification setup' : 'Enable on this device';
        pushReminderMessage.textContent = "Could not sync this device's notification settings.";
        pushReminderMessage.classList.remove('hidden');
    }

    positionPushReminderPanel(Boolean(subscription));
}

function positionPushReminderPanel(belowUpload) {
    uploadSection.classList.toggle('lg:sticky', !belowUpload);
    uploadSection.classList.toggle('lg:top-24', !belowUpload);
    const nextPanelSibling = belowUpload ? uploadSection.nextSibling : uploadSection;
    pushReminderPanel.parentNode.insertBefore(pushReminderPanel, nextPanelSibling);
}

function closeAccountMenu(restoreFocus = false) {
    accountMenuDropdown.classList.add('hidden');
    accountMenuBtn.setAttribute('aria-expanded', 'false');
    if (restoreFocus) accountMenuBtn.focus();
}

function updateAuthUI() {
    if (currentUser) {
        openAuthBtn.classList.add('hidden');
        accountMenu.classList.remove('hidden');
        accountEmailText.textContent = currentUser.email || 'Signed in';
        accountInitial.textContent = (currentUser.email || 'S').trim().charAt(0).toUpperCase() || 'S';
        syncStatusDot.className = 'w-2 h-2 rounded-full bg-emerald-500';
        syncModeText.textContent = 'Synced';
        refreshPushReminderUI();
    } else {
        openAuthBtn.classList.remove('hidden');
        accountMenu.classList.add('hidden');
        closeAccountMenu();
        syncStatusDot.className = 'w-2 h-2 rounded-full bg-amber-400';
        syncModeText.textContent = 'Local only';
        migrateBanner.classList.add('hidden');
        positionPushReminderPanel(false);
        pushReminderPanel.classList.add('hidden');
    }
}

accountMenuBtn.addEventListener('click', () => {
    const isOpen = !accountMenuDropdown.classList.contains('hidden');
    accountMenuDropdown.classList.toggle('hidden', isOpen);
    accountMenuBtn.setAttribute('aria-expanded', String(!isOpen));
});

document.addEventListener('click', (event) => {
    if (!accountMenu.contains(event.target)) closeAccountMenu();
});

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
                setAuthMode('signin');
                showToast('Account created. Check your email to confirm your address before signing in.');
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
        if (window.RemindMePush && await window.RemindMePush.getSubscription()) {
            await window.RemindMePush.disable();
        }
        await cloud.signOut();
        showToast('Signed out. Switched back to local mode.');
    } catch (err) {
        console.error('Sign out error:', err);
        showToast('Could not sign out.', 'error');
    }
});

togglePushRemindersBtn.addEventListener('click', async () => {
    const push = window.RemindMePush;
    if (!currentUser || !push) return;

    togglePushRemindersBtn.disabled = true;
    try {
        const subscription = await push.getSubscription();
        if (subscription && !pushReminderNeedsSync) {
            await push.disable();
            showToast('Push reminders disabled on this device.');
        } else {
            await push.enable();
            pushReminderNeedsSync = false;
            showToast('Push reminders enabled on this device.');
        }
        await refreshPushReminderUI();
    } catch (err) {
        console.error('Push reminder setup failed:', err);
        showToast(err.message || 'Could not update push reminders.', 'error');
    } finally {
        togglePushRemindersBtn.disabled = false;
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

async function purgeExpiredLocalDocuments(docs) {
    const cutoff = Date.now() - ARCHIVE_RETENTION_MS;
    const expired = (docs || []).filter(d => d.completedAt && d.completedAt <= cutoff);
    if (expired.length === 0) return { deletedIds: [], failedCount: 0 };

    const deletedIds = [];
    let failedCount = 0;
    for (const doc of expired) {
        try {
            await deleteDocumentFromDB(doc.id);
            deletedIds.push(doc.id);
        } catch (err) {
            console.warn('Failed to auto-purge local doc:', doc.id, err);
            failedCount++;
        }
    }
    return { deletedIds, failedCount };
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
            const { deletedIds } = await cloud.purgeExpiredArchivedDocuments(documents);
            if (deletedIds.length > 0) {
                const purgedSet = new Set(deletedIds);
                documents = documents.filter(d => !purgedSet.has(d.id));
                showToast(`Auto-deleted ${deletedIds.length} expired archived ${deletedIds.length === 1 ? 'reminder' : 'reminders'} (30+ days).`);
            }
        } else {
            documents = await getAllDocumentsFromDB();
            const { deletedIds } = await purgeExpiredLocalDocuments(documents);
            if (deletedIds.length > 0) {
                const purgedSet = new Set(deletedIds);
                documents = documents.filter(d => !purgedSet.has(d.id));
                showToast(`Auto-deleted ${deletedIds.length} expired archived ${deletedIds.length === 1 ? 'reminder' : 'reminders'} (30+ days).`);
            }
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
        if (nextUserId && selectedFile) {
            generateSelectedFileSummary(selectedFile);
        }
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
