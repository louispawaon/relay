const database = new Promise((resolve, reject) => {
  const request = indexedDB.open('relay', 2);
  request.onupgradeneeded = ({ oldVersion }) => {
    const db = request.result;
    const gallery = db.createObjectStore('gallery', { keyPath: 'id', autoIncrement: true });
    if (oldVersion === 1) {
      const saved = request.transaction.objectStore('signatures').get('saved');
      saved.onsuccess = () => {
        if (saved.result) gallery.add(saved.result);
        db.deleteObjectStore('signatures');
      };
    }
  };
  request.onsuccess = () => {
    request.result.onversionchange = () => request.result.close();
    resolve(request.result);
  };
  request.onerror = () => reject(request.error);
});

async function transact(mode, action) {
  const db = await database;
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('gallery', mode);
    const request = action(transaction.objectStore('gallery'));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error ?? new Error('Storage transaction aborted'));
  });
}

export function readSignatures() {
  return transact('readonly', (store) => store.getAll());
}

export function addSignature({ blob, width, height }) {
  return transact('readwrite', (store) => store.add({ blob, width, height, version: 1, savedAt: Date.now() }));
}

export function deleteSignature(id) {
  return transact('readwrite', (store) => store.delete(id));
}
