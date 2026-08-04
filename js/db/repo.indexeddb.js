window.App = window.App || {};

// Implémentation IndexedDB de l'interface Repository.
// L'UI n'appelle JAMAIS idb directement : tout passe par App.repo (voir repository.js).
// Pour passer en prod : créer repo.supabase.js avec la même interface et changer repository.js.
App.repoIndexedDB = (function () {
  const idb = App.idb;
  const uid = App.util.uid;
  const ITEMS = 'items';
  const CATS = 'categories';
  const LABELS = 'labels';
  const ICONS = 'icons';

  const items = {
    async list() {
      const all = await idb.getAll(ITEMS);
      // Les tombstones (deleted) restent en base pour propager la suppression, mais ne s'affichent pas.
      return all.filter((i) => !i.deleted).sort((a, b) => (a.position || 0) - (b.position || 0));
    },
    get(id) {
      return idb.get(ITEMS, id);
    },
    async add(data) {
      const now = Date.now();
      const all = await idb.getAll(ITEMS);
      const maxPos = all.reduce((m, i) => Math.max(m, i.position || 0), 0);
      const item = {
        id: uid(),
        type: 'note',
        url: null,
        title: '',
        note: null,
        description: null,
        categoryId: null,
        labelIds: [],
        image: null,
        thumb: null,
        favicon: null,
        position: maxPos + 1,
        createdAt: now,
        updatedAt: now,
        deleted: false,
        dirty: true, // à pousser vers Supabase à la prochaine sync
        ...data,
      };
      await idb.put(ITEMS, item);
      App.sync && App.sync.schedulePush();
      return item;
    },
    async update(id, patch) {
      const cur = await idb.get(ITEMS, id);
      if (!cur) return null;
      const next = { ...cur, ...patch, updatedAt: Date.now(), dirty: true };
      await idb.put(ITEMS, next);
      App.sync && App.sync.schedulePush();
      return next;
    },
    // Soft-delete : on marque le tombstone au lieu de supprimer (sinon la suppression
    // faite hors-ligne ne pourrait pas se propager aux autres appareils).
    async remove(id) {
      const cur = await idb.get(ITEMS, id);
      if (!cur) return;
      await idb.put(ITEMS, { ...cur, deleted: true, dirty: true, updatedAt: Date.now() });
      App.sync && App.sync.schedulePush();
    },
    // Nettoyage complet : tombstone sur chaque item vivant (propage la suppression au
    // cloud), puis une seule sync. Retourne le nombre d'items supprimés.
    async removeAll() {
      const now = Date.now();
      const all = await idb.getAll(ITEMS);
      const live = all.filter((i) => !i.deleted);
      await Promise.all(
        live.map((i) => idb.put(ITEMS, { ...i, deleted: true, dirty: true, updatedAt: now }))
      );
      App.sync && App.sync.schedulePush();
      return live.length;
    },
  };

  const categories = {
    async list() {
      const all = await idb.getAll(CATS);
      return all.filter((c) => !c.deleted).sort((a, b) => a.name.localeCompare(b.name));
    },
    async add({ name, color }) {
      const now = Date.now();
      const c = { id: uid(), name, color, createdAt: now, updatedAt: now, deleted: false, dirty: true };
      await idb.put(CATS, c);
      App.sync && App.sync.schedulePush();
      return c;
    },
    // Suppression (soft) : tombstone sur la catégorie + détachement des items concernés
    // (pas d'orphelins). Les items modifiés deviennent dirty pour propager le détachement.
    async remove(id) {
      const now = Date.now();
      const cur = await idb.get(CATS, id);
      if (cur) await idb.put(CATS, { ...cur, deleted: true, dirty: true, updatedAt: now });
      const all = await idb.getAll(ITEMS);
      const affected = all.filter((i) => i.categoryId === id && !i.deleted);
      await Promise.all(
        affected.map((i) => idb.put(ITEMS, { ...i, categoryId: null, dirty: true, updatedAt: now }))
      );
      App.sync && App.sync.schedulePush();
    },
  };

  const labels = {
    async list() {
      const all = await idb.getAll(LABELS);
      return all.filter((l) => !l.deleted);
    },
    async add({ name }) {
      const now = Date.now();
      const l = { id: uid(), name, createdAt: now, updatedAt: now, deleted: false, dirty: true };
      await idb.put(LABELS, l);
      App.sync && App.sync.schedulePush();
      return l;
    },
    async remove(id) {
      const now = Date.now();
      const cur = await idb.get(LABELS, id);
      if (cur) await idb.put(LABELS, { ...cur, deleted: true, dirty: true, updatedAt: now });
      const all = await idb.getAll(ITEMS);
      const affected = all.filter((i) => (i.labelIds || []).includes(id) && !i.deleted);
      await Promise.all(
        affected.map((i) =>
          idb.put(ITEMS, {
            ...i,
            labelIds: i.labelIds.filter((x) => x !== id),
            dirty: true,
            updatedAt: now,
          })
        )
      );
      App.sync && App.sync.schedulePush();
    },
  };

  // Cache d'icônes : purement local, JAMAIS synchronisé (voir idb.js v3).
  const icons = {
    list() {
      return idb.getAll(ICONS);
    },
    async put(id, data) {
      await idb.put(ICONS, { id, data });
    },
    remove(id) {
      return idb.delete(ICONS, id);
    },
  };

  async function exportAll() {
    const [i, c, l] = await Promise.all([
      idb.getAll(ITEMS),
      idb.getAll(CATS),
      idb.getAll(LABELS),
    ]);
    return { version: 1, exportedAt: Date.now(), items: i, categories: c, labels: l };
  }

  async function importAll(data) {
    if (data.items) await idb.bulkPut(ITEMS, data.items);
    if (data.categories) await idb.bulkPut(CATS, data.categories);
    if (data.labels) await idb.bulkPut(LABELS, data.labels);
  }

  return { items, categories, labels, icons, exportAll, importAll };
})();
