window.App = window.App || {};

// Wrapper Promise minimal autour d'IndexedDB. Aucune dépendance.
App.idb = (function () {
  const DB_NAME = 'bookmark-db';
  // v2 : ajout du store `meta` (curseur de pull pour la sync Supabase).
  // v3 : ajout du store `icons` — cache LOCAL des favicons/miniatures en dataURL.
  //      Volontairement hors des tables synchronisées : écrire une icône ne doit
  //      jamais toucher updatedAt/dirty d'un item (sinon un push aveugle réécrirait
  //      une ligne périmée par-dessus une version distante plus récente).
  const DB_VERSION = 3;
  const STORES = ['items', 'categories', 'labels', 'meta', 'icons'];
  let dbPromise = null;

  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        STORES.forEach((name) => {
          if (!db.objectStoreNames.contains(name)) {
            db.createObjectStore(name, { keyPath: 'id' });
          }
        });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }

  function store(name, mode) {
    return open().then((db) => db.transaction(name, mode).objectStore(name));
  }

  function p(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  return {
    getAll(name) {
      return store(name, 'readonly').then((s) => p(s.getAll()));
    },
    get(name, key) {
      return store(name, 'readonly').then((s) => p(s.get(key)));
    },
    put(name, value) {
      return store(name, 'readwrite').then((s) => p(s.put(value)).then(() => value));
    },
    delete(name, key) {
      return store(name, 'readwrite').then((s) => p(s.delete(key)));
    },
    clear(name) {
      return store(name, 'readwrite').then((s) => p(s.clear()));
    },
    bulkPut(name, values) {
      return open().then(
        (db) =>
          new Promise((resolve, reject) => {
            const t = db.transaction(name, 'readwrite');
            const s = t.objectStore(name);
            values.forEach((v) => s.put(v));
            t.oncomplete = () => resolve();
            t.onerror = () => reject(t.error);
          })
      );
    },
    // Métadonnées de sync (curseur de pull, etc.), stockées dans le store `meta`.
    getMeta(key) {
      return store('meta', 'readonly')
        .then((s) => p(s.get(key)))
        .then((r) => (r ? r.value : undefined));
    },
    setMeta(key, value) {
      return store('meta', 'readwrite').then((s) => p(s.put({ id: key, value })));
    },
  };
})();
