const database = new Promise((resolve, reject) => {
  const request = indexedDB.open('relay', 1);
  request.onupgradeneeded = () => request.result.createObjectStore('signatures');
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

async function transact(mode, action) {
  const db = await database;
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('signatures', mode);
    const request = action(transaction.objectStore('signatures'));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error ?? new Error('Storage transaction aborted'));
  });
}

export function readSignature() {
  return transact('readonly', (store) => store.get('saved'));
}

export function writeSignature({ blob, width, height }) {
  return transact('readwrite', (store) => store.put({ blob, width, height, version: 1 }, 'saved'));
}

export function deleteSignature() {
  return transact('readwrite', (store) => store.delete('saved'));
}
