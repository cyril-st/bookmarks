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

  const items = {
    async list() {
      const all = await idb.getAll(ITEMS);
      return all.sort((a, b) => (a.position || 0) - (b.position || 0));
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
        ...data,
      };
      await idb.put(ITEMS, item);
      return item;
    },
    async update(id, patch) {
      const cur = await idb.get(ITEMS, id);
      if (!cur) return null;
      const next = { ...cur, ...patch, updatedAt: Date.now() };
      await idb.put(ITEMS, next);
      return next;
    },
    remove(id) {
      return idb.delete(ITEMS, id);
    },
  };

  const categories = {
    async list() {
      const all = await idb.getAll(CATS);
      return all.sort((a, b) => a.name.localeCompare(b.name));
    },
    async add({ name, color }) {
      const c = { id: uid(), name, color, createdAt: Date.now() };
      await idb.put(CATS, c);
      return c;
    },
    // Suppression : on détache la catégorie des items concernés (pas d'orphelins).
    async remove(id) {
      await idb.delete(CATS, id);
      const all = await idb.getAll(ITEMS);
      const affected = all.filter((i) => i.categoryId === id);
      await Promise.all(affected.map((i) => idb.put(ITEMS, { ...i, categoryId: null })));
    },
  };

  const labels = {
    list() {
      return idb.getAll(LABELS);
    },
    async add({ name }) {
      const l = { id: uid(), name, createdAt: Date.now() };
      await idb.put(LABELS, l);
      return l;
    },
    async remove(id) {
      await idb.delete(LABELS, id);
      const all = await idb.getAll(ITEMS);
      const affected = all.filter((i) => (i.labelIds || []).includes(id));
      await Promise.all(
        affected.map((i) => idb.put(ITEMS, { ...i, labelIds: i.labelIds.filter((x) => x !== id) }))
      );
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

  return { items, categories, labels, exportAll, importAll };
})();
