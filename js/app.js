window.App = window.App || {};

// Orchestrateur : charge les données, branche l'UI, gère filtres et rendu de la liste.
(function () {
  const U = App.util;
  const store = App.store;
  const repo = App.repo;
  let listEl, filtersEl;

  async function refreshTaxonomy() {
    const [categories, labels] = await Promise.all([repo.categories.list(), repo.labels.list()]);
    store.set({ categories, labels });
  }

  async function reloadItems() {
    const items = await repo.items.list();
    store.set({ items });
  }

  function filtered(state) {
    const { items, categories, labels, filters } = state;
    const q = filters.search.trim().toLowerCase();
    const catName = (id) => (categories.find((c) => c.id === id) || {}).name || '';
    const labName = (id) => (labels.find((l) => l.id === id) || {}).name || '';
    return items.filter((it) => {
      if (filters.categoryId && it.categoryId !== filters.categoryId) return false;
      if (filters.labelIds.length && !filters.labelIds.every((id) => (it.labelIds || []).includes(id)))
        return false;
      if (q) {
        const hay = [it.title, it.url, it.note, it.description, catName(it.categoryId)]
          .concat((it.labelIds || []).map(labName))
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function onFilterCategory(id) {
    store.setFilters({ categoryId: store.state.filters.categoryId === id ? null : id });
  }

  function onFilterLabel(id) {
    const cur = store.state.filters.labelIds;
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    store.setFilters({ labelIds: next });
  }

  async function onDeleteCategory(id) {
    const c = store.state.categories.find((x) => x.id === id);
    const ok = await App.modals.openConfirm(
      'Êtes-vous sûr de vouloir supprimer la catégorie « ' +
        (c ? c.name : '') +
        ' » ? Les items concernés la perdront.',
      { title: 'Supprimer la catégorie' }
    );
    if (!ok) return;
    await repo.categories.remove(id);
    if (store.state.filters.categoryId === id) store.setFilters({ categoryId: null });
    await refreshTaxonomy();
    await reloadItems();
  }

  async function onDeleteLabel(id) {
    const l = store.state.labels.find((x) => x.id === id);
    const ok = await App.modals.openConfirm(
      'Êtes-vous sûr de vouloir supprimer le tag « #' + (l ? l.name : '') + ' » ?',
      { title: 'Supprimer le tag' }
    );
    if (!ok) return;
    await repo.labels.remove(id);
    if (store.state.filters.labelIds.includes(id)) {
      store.setFilters({ labelIds: store.state.filters.labelIds.filter((x) => x !== id) });
    }
    await refreshTaxonomy();
    await reloadItems();
  }

  async function onEdit(item) {
    const r = await App.modals.openEdit(item);
    if (r && (r.saved || r.deleted)) {
      await refreshTaxonomy();
      await reloadItems();
      // L'URL a changé : l'icône du nouveau site doit être retéléchargée maintenant
      // (le rendu ne déclenche aucune capture).
      if (r.urlChanged) {
        const fresh = store.state.items.find((x) => x.id === item.id);
        if (fresh) cacheIcon(fresh).then((ok) => ok && store.emit());
      }
    }
  }

  function onLightbox(item) {
    App.lightbox.open(item.image || item.thumb);
  }

  function onOpenNote(item) {
    App.modals.openNote(item);
  }

  // Easter egg : 10 clics rapides sur le logo Bookmarks proposent de vider la base.
  function setupSecretReset(brand) {
    if (!brand) return;
    let count = 0;
    let timer = null;
    brand.addEventListener('click', async (e) => {
      if (e.target.closest('button')) return; // ignore recherche / compte
      count += 1;
      clearTimeout(timer);
      timer = setTimeout(() => (count = 0), 1500); // la série doit rester rapide
      if (count < 10) return;
      count = 0;
      clearTimeout(timer);
      const ok = await App.modals.openConfirm(
        'Voulez-vous supprimer l’intégralité des items et des liens ? Cette action est irréversible.',
        { title: 'Tout supprimer', confirmLabel: 'Tout supprimer' }
      );
      if (!ok) return;
      const n = await repo.items.removeAll();
      await reloadItems();
      U.toast(n ? n + ' élément(s) supprimé(s).' : 'Aucun élément à supprimer.');
    });
  }

  // Une sync qui échoue en boucle n'était visible que dans la console. On prévient une
  // seule fois par session : l'app reste utilisable, seule la copie cloud est en retard.
  let syncWarned = false;
  function reportSync(r) {
    if (!r || r.ok || r.skipped) return;
    if (syncWarned) return;
    syncWarned = true;
    U.toast('Synchronisation cloud en échec — données locales intactes.');
  }

  // --- Icônes mises en cache localement -----------------------------------
  // Les favicons et miniatures étaient re-téléchargés à chaque affichage. On les
  // télécharge UNE fois en dataURL, rangée dans le cache LOCAL (App.iconCache) et non
  // dans l'item : écrire dans l'item bumperait updatedAt/dirty et un push aveugle
  // pourrait écraser une version distante plus récente (voir js/iconcache.js).
  function iconSourceFor(item) {
    if (item.type !== 'link' || !item.url) return null;
    return (
      App.metadata.youtubeThumb(item.url) || item.favicon || App.metadata.faviconFor(item.url)
    );
  }

  async function cacheIcon(item) {
    if (!item || App.iconCache.has(item.id)) return false;
    const src = iconSourceFor(item);
    if (!src) return false;
    const data = await App.images.fetchAsDataUrl(src, 96);
    if (!data) return false; // échec -> on garde l'URL distante, rien n'est cassé
    await App.iconCache.set(item.id, data);
    return true;
  }

  // Rattrapage des items déjà en base : séquentiel, espacé et plafonné, pour ne pas
  // déclencher une rafale de requêtes réseau au démarrage.
  let backfilling = false;
  async function backfillIcons() {
    if (backfilling) return;
    backfilling = true;
    try {
      const todo = store.state.items
        .filter((it) => !App.iconCache.has(it.id) && iconSourceFor(it))
        .slice(0, 40);
      let changed = false;
      for (const it of todo) {
        if (await cacheIcon(it)) changed = true;
        await new Promise((r) => setTimeout(r, 250));
      }
      // Rien n'a changé en base : un simple re-rendu suffit à afficher les icônes.
      if (changed) store.emit();
    } finally {
      backfilling = false;
    }
  }

  // Le champ de capture mélange texte et lien : on extrait le 1er lien (début/milieu/fin),
  // le reste du texte devient la note, le lien fournit favicon/titre/description.
  const URL_RE = /\b(?:https?:\/\/|www\.)[^\s]+/i;
  let submitting = false;

  async function onValidate(rawText) {
    if (submitting) return; // le bouton est désactivé, mais Ctrl/Cmd+Entrée pourrait re-déclencher
    const d = store.state.draft;
    const text = (rawText || '').trim();
    const match = text.match(URL_RE);
    // On retire la ponctuation de fin de phrase collée au lien (« …example.com. »).
    const url = match ? U.normalizeUrl(match[0].replace(/[.,;:!?)\]]+$/, '')) : null;
    const note = (match ? text.replace(match[0], ' ').trim() : text) || null;

    if (!url && !d.image && !note) {
      U.toast('Ajoute un lien, une note ou une image.');
      return;
    }

    submitting = true;
    try {
      // Un filtre actif s'applique au nouvel item (catégorie + tags du contexte courant).
      const f = store.state.filters;
      const data = { categoryId: f.categoryId, labelIds: [...f.labelIds], note };
      if (d.image) {
        data.image = d.image;
        data.thumb = d.thumb;
        data.title = d.imageName;
      }
      if (url) {
        data.url = url;
        App.toolbar.setLoading(true);
        let meta;
        try {
          meta = await App.metadata.fetch(url);
        } finally {
          App.toolbar.setLoading(false);
        }
        data.favicon = meta.favicon;
        data.description = meta.description;
        if (!data.title) data.title = meta.title;
        // Récupération auto KO -> saisie manuelle (sauf si une image rend déjà l'item utile).
        if (!meta.ok && !d.image) {
          const manual = await App.modals.openManualMeta(url, {
            title: data.title,
            description: data.description,
          });
          if (manual.title) data.title = manual.title;
          data.description = manual.description;
        }
      }
      if (!data.title && note) data.title = note.split('\n')[0].slice(0, 90);
      data.type = U.deriveType(data);

      const created = await repo.items.add(data);
      store.resetDraft();
      App.toolbar.clearUrl();
      await reloadItems();
      // Icône téléchargée en tâche de fond : n'allonge pas la validation.
      if (created) cacheIcon(created).then((ok) => ok && store.emit());
    } finally {
      submitting = false;
    }
  }

  function renderFilters(state) {
    const { filters, categories, labels } = state;
    filtersEl.innerHTML = '';
    const chips = [];
    if (filters.categoryId) {
      const c = categories.find((x) => x.id === filters.categoryId);
      if (c) chips.push({ label: c.name, dot: c.color, clear: () => onFilterCategory(c.id) });
    }
    filters.labelIds.forEach((id) => {
      const l = labels.find((x) => x.id === id);
      if (l) chips.push({ label: '#' + l.name, clear: () => onFilterLabel(id) });
    });
    if (!chips.length) {
      filtersEl.classList.add('hidden');
      return;
    }
    filtersEl.classList.remove('hidden');
    const lbl = document.createElement('span');
    lbl.className = 'filters-label';
    lbl.textContent = 'Filtres';
    filtersEl.appendChild(lbl);
    chips.forEach((ch) => {
      const b = document.createElement('button');
      b.className = 'filter-chip';
      if (ch.dot) {
        const dot = document.createElement('span');
        dot.className = 'dot';
        dot.style.background = ch.dot;
        b.appendChild(dot);
      }
      const s = document.createElement('span');
      s.textContent = ch.label;
      b.appendChild(s);
      const x = document.createElement('i');
      x.dataset.lucide = 'x';
      b.appendChild(x);
      b.onclick = ch.clear;
      filtersEl.appendChild(b);
    });
    const clearAll = document.createElement('button');
    clearAll.className = 'filter-clear';
    clearAll.textContent = 'Tout effacer';
    clearAll.onclick = () => store.setFilters({ categoryId: null, labelIds: [] });
    filtersEl.appendChild(clearAll);
    U.icons();
  }

  function renderList(state) {
    const items = filtered(state);
    listEl.innerHTML = '';
    if (!items.length) {
      const e = document.createElement('div');
      e.className = 'empty';
      const hasData = state.items.length > 0;
      e.innerHTML =
        '<i data-lucide="' +
        (hasData ? 'search-x' : 'inbox') +
        '"></i><p>' +
        (hasData ? 'Aucun résultat.' : 'Colle un lien ou ajoute une note pour commencer.') +
        '</p>';
      listEl.appendChild(e);
      U.icons();
      return;
    }
    const ctx = {
      categories: state.categories,
      labels: state.labels,
      onFilterCategory,
      onFilterLabel,
      onEdit,
      onLightbox,
      onOpenNote,
    };
    items.forEach((it, i) => {
      const card = App.itemView.createCard(it, ctx);
      card.style.animationDelay = Math.min(i, 12) * 0.025 + 's';
      listEl.appendChild(card);
    });
    U.icons();
  }

  function render(state) {
    renderFilters(state);
    renderList(state);
  }

  async function init() {
    const app = document.getElementById('app');
    App.toolbar.mount(app, {
      onValidate,
      refreshTaxonomy,
      onFilterCategory,
      onFilterLabel,
      onDeleteCategory,
      onDeleteLabel,
    });

    // Bouton compte / synchronisation dans la barre de titre.
    App.account.mount(app.querySelector('.brand'));
    setupSecretReset(app.querySelector('.brand'));

    const main = document.createElement('main');
    main.className = 'content';
    filtersEl = document.createElement('div');
    filtersEl.className = 'filters hidden';
    listEl = document.createElement('div');
    listEl.className = 'list';
    main.append(filtersEl, listEl);
    app.appendChild(main);

    store.subscribe(render);
    // Données locales d'abord (instantané, marche hors-ligne)...
    // Les icônes en cache sont chargées AVANT le premier rendu (buildIcon les lit
    // de façon synchrone) pour éviter un flash d'icônes distantes.
    await App.iconCache.load();
    await refreshTaxonomy();
    await reloadItems();
    render(store.state);
    U.icons();

    // ...puis init auth + sync Supabase (pull/push si une session existe).
    // try/catch : si l'init auth échoue, sync.start() DOIT quand même s'exécuter,
    // sinon aucun déclencheur (réveil, retour en ligne) n'est câblé de la session.
    try {
      await App.auth.init();
    } catch (e) {
      console.warn('[auth] init échec:', e);
    }
    App.sync.start({
      // Quand un pull distant modifie le local, on recharge la liste.
      onChange: async () => {
        await refreshTaxonomy();
        await reloadItems();
      },
      onStatus: reportSync,
    });

    // Rattrapage des icônes en tâche de fond, une fois l'UI affichée.
    backfillIcons();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
