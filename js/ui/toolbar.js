window.App = window.App || {};

// En-tête : champ de capture (lien et/ou note) + Valider, bascule recherche,
// et barre de filtres (catégorie / tags via dropdowns) + ajout d'image.
// Les dropdowns FILTRENT la liste ; un filtre actif s'applique au nouvel item à la création.
App.toolbar = (function () {
  const U = App.util;
  const store = App.store;
  const repo = App.repo;
  let root, urlInput, searchInput, catTrigger, catMenu, tagTrigger, tagMenu, fileInput;

  function mount(container, handlers) {
    root = document.createElement('header');
    root.className = 'topbar';
    root.innerHTML =
      '<div class="topbar-inner">' +
      '  <div class="brand"><i data-lucide="bookmark"></i><span class="brand-name">Bookmarks</span>' +
      '    <button class="icon-btn search-toggle" data-search aria-label="Rechercher"><i data-lucide="search"></i></button>' +
      '  </div>' +
      '  <div class="url-row">' +
      '    <textarea class="url-input" rows="1" placeholder="Coller un lien ou écrire une note…"></textarea>' +
      '    <button class="btn primary validate"><i data-lucide="arrow-right"></i><span>Valider</span></button>' +
      '  </div>' +
      '  <div class="search-row">' +
      '    <i data-lucide="search"></i>' +
      '    <input class="search-input" type="text" placeholder="Rechercher dans tout…" />' +
      '    <button class="icon-btn" data-search-close aria-label="Fermer la recherche"><i data-lucide="x"></i></button>' +
      '  </div>' +
      '  <div class="compose-row">' +
      '    <div class="dropdown">' +
      '      <button class="pill cat-trigger" data-cat-trigger><span class="dot hidden"></span><i data-lucide="folder"></i><span class="cat-label">Catégorie</span><i data-lucide="chevron-down" class="chev"></i></button>' +
      '      <div class="dd-menu hidden" data-cat-menu></div>' +
      '    </div>' +
      '    <div class="dropdown">' +
      '      <button class="pill tag-trigger" data-tag-trigger><i data-lucide="tag"></i><span>Tags</span><span class="badge hidden" data-tag-count>0</span><i data-lucide="chevron-down" class="chev"></i></button>' +
      '      <div class="dd-menu hidden" data-tag-menu></div>' +
      '    </div>' +
      '    <button class="pill" data-act="image"><i data-lucide="image-plus"></i><span>Image</span></button>' +
      '    <input type="file" accept="image/*" class="file-input hidden" />' +
      '  </div>' +
      '</div>';
    container.appendChild(root);

    urlInput = root.querySelector('.url-input');
    searchInput = root.querySelector('.search-input');
    catTrigger = root.querySelector('[data-cat-trigger]');
    catMenu = root.querySelector('[data-cat-menu]');
    tagTrigger = root.querySelector('[data-tag-trigger]');
    tagMenu = root.querySelector('[data-tag-menu]');
    fileInput = root.querySelector('.file-input');

    root.querySelector('.validate').addEventListener('click', () => handlers.onValidate(urlInput.value));
    // Entrée = saut de ligne (note multi-ligne) ; Ctrl/Cmd+Entrée = valider.
    urlInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        handlers.onValidate(urlInput.value);
      }
    });
    urlInput.addEventListener('input', autoGrow);

    root.querySelector('[data-search]').addEventListener('click', () => store.set({ searchMode: true }));
    root.querySelector('[data-search-close]').addEventListener('click', () => {
      searchInput.value = '';
      store.setFilters({ search: '' });
      store.set({ searchMode: false });
    });
    searchInput.addEventListener(
      'input',
      U.debounce(() => store.setFilters({ search: searchInput.value }), 120)
    );

    root.querySelector('[data-act="image"]').addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', async () => {
      const f = fileInput.files[0];
      if (!f) return;
      // dataURL downscalées : miniature (liste) + image « pleine » (lightbox / sync).
      const [thumb, image] = await Promise.all([
        App.images.downscale(f, 240, 0.82),
        App.images.downscale(f, 1280, 0.8),
      ]);
      store.setDraft({ image, thumb, imageName: f.name.replace(/\.[^.]+$/, '') });
      fileInput.value = '';
    });

    function toggleMenu(menu, render) {
      const willOpen = menu.classList.contains('hidden');
      catMenu.classList.add('hidden');
      tagMenu.classList.add('hidden');
      if (willOpen) {
        render();
        menu.classList.remove('hidden');
      }
    }
    catTrigger.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleMenu(catMenu, () => renderCatMenu(handlers));
    });
    tagTrigger.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleMenu(tagMenu, () => renderTagMenu(handlers));
    });
    catMenu.addEventListener('click', (e) => e.stopPropagation());
    tagMenu.addEventListener('click', (e) => e.stopPropagation());
    document.addEventListener('click', () => {
      catMenu.classList.add('hidden');
      tagMenu.classList.add('hidden');
    });

    store.subscribe(update);
    U.icons();
    update(store.state);
  }

  // Nombre d'items par catégorie / par tag (calculé à la lecture).
  function catCount(id) {
    return store.state.items.filter((i) => i.categoryId === id).length;
  }
  function tagCount(id) {
    return store.state.items.filter((i) => (i.labelIds || []).includes(id)).length;
  }

  // Une ligne de dropdown : zone cliquable (sélection/filtre) + croix de suppression.
  function ddRow(opts) {
    const row = document.createElement('div');
    row.className = 'dd-row';

    const pick = document.createElement('button');
    pick.className = 'dd-pick' + (opts.selected ? ' sel' : '');
    if (opts.color) {
      const dot = document.createElement('span');
      dot.className = 'dot';
      dot.style.background = opts.color;
      pick.appendChild(dot);
    }
    const name = document.createElement('span');
    name.className = 'dd-name';
    name.textContent = opts.label;
    pick.appendChild(name);
    const count = document.createElement('span');
    count.className = 'dd-count';
    count.textContent = opts.count;
    pick.appendChild(count);
    pick.onclick = opts.onPick;
    row.appendChild(pick);

    const del = document.createElement('button');
    del.className = 'dd-del';
    del.setAttribute('aria-label', 'Supprimer');
    const x = document.createElement('i');
    x.dataset.lucide = 'x';
    del.appendChild(x);
    del.onclick = (e) => {
      e.stopPropagation();
      opts.onDelete();
    };
    row.appendChild(del);

    return row;
  }

  function renderCatMenu(handlers) {
    catMenu.innerHTML = '';
    const active = store.state.filters.categoryId;
    const cats = [...store.state.categories].sort((a, b) => a.name.localeCompare(b.name));
    if (!cats.length) {
      const e = document.createElement('p');
      e.className = 'dd-empty';
      e.textContent = 'Aucune catégorie.';
      catMenu.appendChild(e);
    }
    cats.forEach((c) => {
      catMenu.appendChild(
        ddRow({
          label: c.name,
          color: c.color,
          count: catCount(c.id),
          selected: active === c.id,
          onPick: () => {
            handlers.onFilterCategory(c.id);
            catMenu.classList.add('hidden');
          },
          onDelete: async () => {
            await handlers.onDeleteCategory(c.id);
            if (!catMenu.classList.contains('hidden')) renderCatMenu(handlers);
          },
        })
      );
    });
    const sep = document.createElement('div');
    sep.className = 'dd-sep';
    catMenu.appendChild(sep);
    const add = document.createElement('button');
    add.className = 'dd-add';
    add.innerHTML = '<i data-lucide="plus"></i><span>Ajouter une catégorie</span>';
    add.onclick = async () => {
      const res = await App.modals.openAddCategory();
      if (res) {
        await repo.categories.add(res);
        await handlers.refreshTaxonomy();
        if (!catMenu.classList.contains('hidden')) renderCatMenu(handlers);
      }
    };
    catMenu.appendChild(add);
    U.icons();
  }

  function renderTagMenu(handlers) {
    tagMenu.innerHTML = '';
    const active = store.state.filters.labelIds;
    // Tri par usage décroissant, puis alphabétique.
    const labels = [...store.state.labels].sort(
      (a, b) => tagCount(b.id) - tagCount(a.id) || a.name.localeCompare(b.name)
    );
    if (!labels.length) {
      const e = document.createElement('p');
      e.className = 'dd-empty';
      e.textContent = 'Aucun tag.';
      tagMenu.appendChild(e);
    }
    labels.forEach((l) => {
      tagMenu.appendChild(
        ddRow({
          label: '#' + l.name,
          count: tagCount(l.id),
          selected: active.includes(l.id),
          onPick: () => {
            handlers.onFilterLabel(l.id);
            tagMenu.classList.add('hidden');
          },
          onDelete: async () => {
            await handlers.onDeleteLabel(l.id);
            if (!tagMenu.classList.contains('hidden')) renderTagMenu(handlers);
          },
        })
      );
    });
    const sep = document.createElement('div');
    sep.className = 'dd-sep';
    tagMenu.appendChild(sep);
    const add = document.createElement('button');
    add.className = 'dd-add';
    add.innerHTML = '<i data-lucide="plus"></i><span>Ajouter un tag</span>';
    add.onclick = async () => {
      const name = await App.modals.openPrompt({
        title: 'Nouveau tag',
        placeholder: 'Nom du tag',
      });
      if (name) {
        const exists = store.state.labels.find((l) => l.name.toLowerCase() === name.toLowerCase());
        if (!exists) await repo.labels.add({ name });
        await handlers.refreshTaxonomy();
        if (!tagMenu.classList.contains('hidden')) renderTagMenu(handlers);
      }
    };
    tagMenu.appendChild(add);
    U.icons();
  }

  function update(state) {
    root.classList.toggle('search-active', !!state.searchMode);
    if (state.searchMode) setTimeout(() => searchInput.focus(), 0);

    // Pastille catégorie = reflet du filtre catégorie actif.
    const cat = state.categories.find((c) => c.id === state.filters.categoryId);
    const dot = catTrigger.querySelector('.dot');
    const lab = catTrigger.querySelector('.cat-label');
    if (cat) {
      dot.style.background = cat.color;
      dot.classList.remove('hidden');
      lab.textContent = cat.name;
      catTrigger.classList.add('active');
    } else {
      dot.classList.add('hidden');
      lab.textContent = 'Catégorie';
      catTrigger.classList.remove('active');
    }

    // Pastille tags = nombre de filtres tag actifs.
    const tagBadge = tagTrigger.querySelector('[data-tag-count]');
    const n = (state.filters.labelIds || []).length;
    if (n) {
      tagBadge.textContent = n;
      tagBadge.classList.remove('hidden');
      tagTrigger.classList.add('active');
    } else {
      tagBadge.classList.add('hidden');
      tagTrigger.classList.remove('active');
    }

    root.querySelector('[data-act="image"]').classList.toggle('active', !!state.draft.image);
  }

  // Le textarea grandit avec le contenu (1 ligne -> max 200px puis scroll).
  // +2 : bordures, car box-sizing:border-box exclut la bordure du scrollHeight.
  function autoGrow() {
    if (!urlInput) return;
    urlInput.style.height = 'auto';
    urlInput.style.height = Math.min(urlInput.scrollHeight + 2, 200) + 'px';
  }

  function clearUrl() {
    if (!urlInput) return;
    urlInput.value = '';
    urlInput.style.height = 'auto';
  }

  // Spinner sur Valider pendant la récupération des métadonnées (et anti double-clic).
  function setLoading(on) {
    const btn = root && root.querySelector('.validate');
    if (!btn) return;
    btn.disabled = on;
    btn.classList.toggle('loading', on);
  }

  return { mount, clearUrl, setLoading };
})();
