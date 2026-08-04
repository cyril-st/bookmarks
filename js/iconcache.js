window.App = window.App || {};

// Cache LOCAL des icônes de cartes (favicon ou miniature vidéo) en dataURL.
//
// Pourquoi un store séparé plutôt que le champ `favicon` de l'item : écrire dans un item
// passe par repo.items.update(), qui bumpe updatedAt et lève le flag dirty. Le push part
// AVANT le pull et fait un upsert aveugle : une ligne locale périmée (parce que le pull
// précédent avait échoué) écraserait alors la version distante plus récente — jusqu'à
// ressusciter un item supprimé sur un autre appareil. Le cache d'icônes est donc
// strictement local : il n'entre dans aucune table synchronisée.
//
// Les dataURL sont tenues en mémoire pour que le rendu des cartes reste synchrone.
App.iconCache = (function () {
  const mem = new Map();
  let loaded = false;

  async function load() {
    if (loaded) return;
    loaded = true;
    try {
      const rows = await App.repo.icons.list();
      rows.forEach((r) => r && r.data && mem.set(r.id, r.data));
    } catch (e) {
      console.warn('[icons] chargement échec:', e);
    }
  }

  function get(id) {
    return mem.get(id) || null;
  }

  function has(id) {
    return mem.has(id);
  }

  async function set(id, data) {
    if (!id || !data) return;
    mem.set(id, data);
    try {
      await App.repo.icons.put(id, data);
    } catch (e) {
      console.warn('[icons] écriture échec:', e);
    }
  }

  async function remove(id) {
    mem.delete(id);
    try {
      await App.repo.icons.remove(id);
    } catch {
      /* sans conséquence : le cache mémoire est déjà purgé */
    }
  }

  return { load, get, has, set, remove };
})();
