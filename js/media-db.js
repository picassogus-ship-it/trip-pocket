// Trip Pocket — IndexedDB Local Media Storage (Photos & Videos)

const DB_NAME = 'TripPocketMediaDB';
const DB_VERSION = 1;
const STORE_NAME = 'media_blobs';

let dbPromise = null;
const objectUrlCache = new Map();

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!window.indexedDB) {
      reject(new Error('IndexedDB not supported'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}

export async function saveMediaBlob(id, fileOrBlob, meta = {}) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.put({
      id,
      blob: fileOrBlob,
      name: meta.name || fileOrBlob.name || id,
      mimeType: meta.mimeType || fileOrBlob.type || 'application/octet-stream',
      createdAt: Date.now()
    });
    tx.oncomplete = () => resolve(id);
    tx.onerror = () => reject(tx.error);
  });
}

export async function getMediaBlobUrl(id) {
  if (!id) return null;
  if (objectUrlCache.has(id)) return objectUrlCache.get(id);
  try {
    const db = await openDB();
    const record = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(id);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    if (!record || !record.blob) return null;
    const url = URL.createObjectURL(record.blob);
    objectUrlCache.set(id, url);
    return url;
  } catch (err) {
    console.warn('getMediaBlobUrl error:', err);
    return null;
  }
}

export async function deleteMediaBlob(id) {
  if (!id) return;
  if (objectUrlCache.has(id)) {
    URL.revokeObjectURL(objectUrlCache.get(id));
    objectUrlCache.delete(id);
  }
  try {
    const db = await openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn('deleteMediaBlob error:', err);
  }
}

export async function resolveMediaSrc(item) {
  if (!item) return '';
  if (item.url && !item.url.startsWith('idb://')) {
    return item.url;
  }
  const blobId = item.blobId || (item.url && item.url.startsWith('idb://') ? item.url.slice(6) : null);
  if (blobId) {
    const blobUrl = await getMediaBlobUrl(blobId);
    if (blobUrl) return blobUrl;
  }
  return item.previewUrl || '';
}
