window.App = window.App || {};

// Pop-ups natives <dialog> : note, ajout de catégorie, labels (multi), édition.
// Chaque modale résout sa promesse via l'événement 'close' -> Échap, clic backdrop
// et boutons mènent tous à une résolution propre (pas de promesse fantôme).
App.modals = (function () {
  const U = App.util;
  const COLORS = [
    '#3b6ef5', '#16a34a', '#ef4444', '#f59e0b',
    '#8b5cf6', '#ec4899', '#14b8a6', '#64748b',
  ];

  function buildDialog(cls) {
    const d = document.createElement('dialog');
    d.className = 'modal ' + (cls || '');
    document.body.appendChild(d);
    // Fermer au clic sur le backdrop (hors de la boîte).
    d.addEventListener('click', (e) => {
      if (e.target !== d) return;
      const r = d.getBoundingClientRect();
      const inside =
        e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      if (!inside) d.close();
    });
    return d;
  }

  // -- Confirmation (alerte de suppression) -------------------------------
  function openConfirm(message, opts) {
    return new Promise((resolve) => {
      const o = opts || {};
      const d = buildDialog('modal-confirm');
      let result = false;
      d.innerHTML =
        '<div class="modal-head"><h3></h3><button class="icon-btn" data-x><i data-lucide="x"></i></button></div>' +
        '<p class="modal-hint" data-msg></p>' +
        '<div class="modal-foot"><button class="btn ghost" data-cancel>Annuler</button><button class="btn danger" data-ok></button></div>';
      d.querySelector('h3').textContent = o.title || 'Confirmer';
      d.querySelector('[data-msg]').textContent = message;
      d.querySelector('[data-ok]').textContent = o.confirmLabel || 'Supprimer';
      d.querySelector('[data-ok]').onclick = () => {
        result = true;
        d.close();
      };
      d.querySelector('[data-cancel]').onclick = () => d.close();
      d.querySelector('[data-x]').onclick = () => d.close();
      d.addEventListener('close', () => {
        d.remove();
        resolve(result);
      });
      U.icons();
      d.showModal();
      d.querySelector('[data-cancel]').focus();
    });
  }

  // -- Saisie d'un nom (ex. nouveau tag) ----------------------------------
  function openPrompt(opts) {
    return new Promise((resolve) => {
      const o = opts || {};
      const d = buildDialog('modal-prompt');
      let result = null;
      d.innerHTML =
        '<div class="modal-head"><h3></h3><button class="icon-btn" data-x><i data-lucide="x"></i></button></div>' +
        '<input class="modal-input" />' +
        '<div class="modal-foot"><button class="btn ghost" data-cancel>Annuler</button><button class="btn primary" data-ok></button></div>';
      d.querySelector('h3').textContent = o.title || 'Ajouter';
      const inp = d.querySelector('input');
      inp.placeholder = o.placeholder || '';
      d.querySelector('[data-ok]').textContent = o.confirmLabel || 'Ajouter';
      const done = () => {
        const v = inp.value.trim();
        if (!v) {
          inp.focus();
          return;
        }
        result = v;
        d.close();
      };
      d.querySelector('[data-ok]').onclick = done;
      d.querySelector('[data-cancel]').onclick = () => d.close();
      d.querySelector('[data-x]').onclick = () => d.close();
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') done();
      });
      d.addEventListener('close', () => {
        d.remove();
        resolve(result);
      });
      U.icons();
      d.showModal();
      inp.focus();
    });
  }

  // -- Ajout de catégorie -------------------------------------------------
  function openAddCategory() {
    return new Promise((resolve) => {
      const d = buildDialog('modal-cat');
      let result = null;
      d.innerHTML =
        '<div class="modal-head"><h3>Nouvelle catégorie</h3><button class="icon-btn" data-x><i data-lucide="x"></i></button></div>' +
        '<input class="modal-input" placeholder="Nom de la catégorie" />' +
        '<div class="swatches"></div>' +
        '<div class="modal-foot"><button class="btn ghost" data-cancel>Annuler</button><button class="btn primary" data-ok>Ajouter</button></div>';
      let color = COLORS[0];
      const sw = d.querySelector('.swatches');
      COLORS.forEach((c, i) => {
        const b = document.createElement('button');
        b.className = 'swatch' + (i === 0 ? ' sel' : '');
        b.style.background = c;
        b.onclick = () => {
          color = c;
          sw.querySelectorAll('.swatch').forEach((x) => x.classList.remove('sel'));
          b.classList.add('sel');
        };
        sw.appendChild(b);
      });
      const inp = d.querySelector('input');
      const done = () => {
        const name = inp.value.trim();
        if (!name) {
          inp.focus();
          return;
        }
        result = { name, color };
        d.close();
      };
      d.querySelector('[data-x]').onclick = () => d.close();
      d.querySelector('[data-cancel]').onclick = () => d.close();
      d.querySelector('[data-ok]').onclick = done;
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') done();
      });
      d.addEventListener('close', () => {
        d.remove();
        resolve(result);
      });
      U.icons();
      d.showModal();
      inp.focus();
    });
  }

  // -- Saisie manuelle des métadonnées (quand la récupération auto échoue) -
  // Toute fermeture applique les valeurs courantes : un lien garde toujours un titre.
  function openManualMeta(url, suggested) {
    return new Promise((resolve) => {
      const d = buildDialog('modal-meta');
      const s = suggested || {};
      d.innerHTML =
        '<div class="modal-head"><h3>Compléter le lien</h3><button class="icon-btn" data-x><i data-lucide="x"></i></button></div>' +
        '<p class="modal-hint">Titre introuvable automatiquement. Renseigne-le pour garder un lien utile.</p>' +
        '<label class="field"><span>Lien</span><input class="modal-input" data-url readonly /></label>' +
        '<label class="field"><span>Titre</span><input class="modal-input" data-title placeholder="Titre du lien" /></label>' +
        '<label class="field"><span>Description</span><textarea class="modal-textarea sm" data-desc placeholder="Description (optionnel)"></textarea></label>' +
        '<div class="modal-foot"><button class="btn primary" data-ok>Enregistrer</button></div>';
      const urlEl = d.querySelector('[data-url]');
      const titleEl = d.querySelector('[data-title]');
      const descEl = d.querySelector('[data-desc]');
      urlEl.value = url;
      titleEl.value = s.title || '';
      descEl.value = s.description || '';
      let result = { title: titleEl.value.trim(), description: descEl.value.trim() || null };
      const commit = () => {
        result = { title: titleEl.value.trim(), description: descEl.value.trim() || null };
        d.close();
      };
      d.querySelector('[data-ok]').onclick = commit;
      d.querySelector('[data-x]').onclick = commit;
      titleEl.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') commit();
      });
      d.addEventListener('close', () => {
        d.remove();
        resolve(result);
      });
      U.icons();
      d.showModal();
      titleEl.focus();
      titleEl.select();
    });
  }

  // -- Lecture seule d'une note (texte scrollable + catégorie/tags) -------
  function openNote(item) {
    const store = App.store;
    const d = buildDialog('modal-note');
    d.innerHTML =
      '<div class="modal-head"><h3>Note</h3><button class="icon-btn" data-x><i data-lucide="x"></i></button></div>' +
      '<div class="note-read"></div>' +
      '<div class="note-meta"></div>';

    // Texte : retours à la ligne préservés (CSS pre-wrap) + URLs cliquables.
    d.querySelector('.note-read').appendChild(U.linkify(item.note || ''));

    const metaEl = d.querySelector('.note-meta');
    const cat = store.state.categories.find((c) => c.id === item.categoryId);
    if (cat) {
      const chip = document.createElement('span');
      chip.className = 'chip chip-cat';
      const dot = document.createElement('span');
      dot.className = 'dot';
      dot.style.background = cat.color;
      const name = document.createElement('span');
      name.textContent = cat.name;
      chip.append(dot, name);
      metaEl.appendChild(chip);
    }
    (item.labelIds || []).forEach((id) => {
      const l = store.state.labels.find((x) => x.id === id);
      if (!l) return;
      const chip = document.createElement('span');
      chip.className = 'chip chip-label';
      chip.textContent = '#' + l.name;
      metaEl.appendChild(chip);
    });
    if (!metaEl.children.length) metaEl.remove();

    d.querySelector('[data-x]').onclick = () => d.close();
    d.addEventListener('close', () => d.remove());
    U.icons();
    d.showModal();
  }

  // -- Labels (multi-sélection + création) --------------------------------
  // Toute fermeture (Valider / x / Échap / backdrop) applique la sélection courante.
  function openLabels(selectedIds) {
    return new Promise((resolve) => {
      const store = App.store;
      const repo = App.repo;
      const selected = new Set(selectedIds || []);

      const d = buildDialog('modal-labels');
      d.innerHTML =
        '<div class="modal-head"><h3>Labels</h3><button class="icon-btn" data-x><i data-lucide="x"></i></button></div>' +
        '<div class="label-add"><input class="modal-input" placeholder="Nouveau label…" /><button class="btn primary sm" data-add><i data-lucide="plus"></i></button></div>' +
        '<div class="label-list"></div>' +
        '<div class="modal-foot"><button class="btn primary" data-ok>Valider</button></div>';

      const listEl = d.querySelector('.label-list');
      const inp = d.querySelector('.label-add input');

      function counts() {
        const m = {};
        store.state.items.forEach((it) =>
          (it.labelIds || []).forEach((id) => (m[id] = (m[id] || 0) + 1))
        );
        return m;
      }

      function renderList() {
        const c = counts();
        const labels = [...store.state.labels].sort(
          (a, b) => (c[b.id] || 0) - (c[a.id] || 0) || a.name.localeCompare(b.name)
        );
        listEl.innerHTML = '';
        if (!labels.length) {
          const e = document.createElement('p');
          e.className = 'muted empty-line';
          e.textContent = 'Aucun label pour l’instant.';
          listEl.appendChild(e);
          return;
        }
        labels.forEach((l) => {
          const row = document.createElement('button');
          row.className = 'label-row' + (selected.has(l.id) ? ' sel' : '');
          const chk = document.createElement('i');
          chk.dataset.lucide = 'check';
          chk.className = 'label-check';
          const name = document.createElement('span');
          name.className = 'label-row-name';
          name.textContent = '#' + l.name;
          const meta = document.createElement('span');
          meta.className = 'label-row-meta';
          meta.textContent = c[l.id] || 0;
          row.append(chk, name, meta);
          row.onclick = () => {
            if (selected.has(l.id)) selected.delete(l.id);
            else selected.add(l.id);
            row.classList.toggle('sel');
          };
          listEl.appendChild(row);
        });
        U.icons();
      }

      async function addNew() {
        const name = inp.value.trim();
        if (!name) return;
        let lab = store.state.labels.find((l) => l.name.toLowerCase() === name.toLowerCase());
        if (!lab) {
          lab = await repo.labels.add({ name });
          store.state.labels.push(lab);
        }
        selected.add(lab.id);
        inp.value = '';
        renderList();
        inp.focus();
      }

      d.querySelector('[data-add]').onclick = addNew;
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          addNew();
        }
      });
      d.querySelector('[data-ok]').onclick = () => d.close();
      d.querySelector('[data-x]').onclick = () => d.close();
      d.addEventListener('close', () => {
        d.remove();
        resolve([...selected]);
      });

      renderList();
      U.icons();
      d.showModal();
      inp.focus();
    });
  }

  // -- Édition (toutes les données + suppression) -------------------------
  function openEdit(item) {
    return new Promise((resolve) => {
      const store = App.store;
      const repo = App.repo;
      const working = {
        type: item.type,
        url: item.url,
        image: item.image,
        thumb: item.thumb,
        favicon: item.favicon,
        categoryId: item.categoryId,
        labelIds: [...(item.labelIds || [])],
      };
      let result = null;

      const d = buildDialog('modal-edit');
      d.innerHTML =
        '<div class="modal-head"><h3>Modifier</h3><button class="icon-btn" data-x><i data-lucide="x"></i></button></div>' +
        '<div class="edit-media"></div>' +
        '<label class="field"><span>Titre</span><input class="modal-input" data-title /></label>' +
        '<label class="field"><span>Lien</span><input class="modal-input" data-url placeholder="https://…" /></label>' +
        '<label class="field"><span>Note</span><textarea class="modal-textarea sm" data-note></textarea></label>' +
        '<div class="field"><span>Catégorie</span><div class="edit-cats"></div></div>' +
        '<div class="field"><span>Labels</span><div class="edit-labels"></div></div>' +
        '<div class="modal-foot between"><button class="btn danger" data-del><i data-lucide="trash-2"></i> Supprimer</button><button class="btn primary" data-save>Enregistrer</button></div>';

      d.querySelector('[data-title]').value = item.title || '';
      d.querySelector('[data-url]').value = item.url || '';
      d.querySelector('[data-note]').value = item.note || '';

      const media = d.querySelector('.edit-media');
      function renderMedia() {
        media.innerHTML = '';
        if (working.image || working.thumb) {
          const im = document.createElement('img');
          im.src = App.images.objectUrl(working.thumb || working.image);
          media.appendChild(im);
          const rm = document.createElement('button');
          rm.className = 'btn ghost sm';
          rm.textContent = 'Retirer l’image';
          rm.onclick = () => {
            working.image = null;
            working.thumb = null;
            renderMedia();
          };
          media.appendChild(rm);
          media.classList.remove('hidden');
        } else {
          media.classList.add('hidden');
        }
      }
      renderMedia();

      const catsEl = d.querySelector('.edit-cats');
      function renderCats() {
        catsEl.innerHTML = '';
        const none = document.createElement('button');
        none.className = 'chip-choice' + (!working.categoryId ? ' sel' : '');
        none.textContent = 'Aucune';
        none.onclick = () => {
          working.categoryId = null;
          renderCats();
        };
        catsEl.appendChild(none);
        store.state.categories.forEach((c) => {
          const b = document.createElement('button');
          b.className = 'chip-choice' + (working.categoryId === c.id ? ' sel' : '');
          const dot = document.createElement('span');
          dot.className = 'dot';
          dot.style.background = c.color;
          const s = document.createElement('span');
          s.textContent = c.name;
          b.append(dot, s);
          b.onclick = () => {
            working.categoryId = c.id;
            renderCats();
          };
          catsEl.appendChild(b);
        });
      }
      renderCats();

      const labelsEl = d.querySelector('.edit-labels');
      function renderLabels() {
        labelsEl.innerHTML = '';
        working.labelIds.forEach((id) => {
          const l = store.state.labels.find((x) => x.id === id);
          if (!l) return;
          const c = document.createElement('span');
          c.className = 'chip chip-label';
          c.textContent = '#' + l.name;
          labelsEl.appendChild(c);
        });
        const add = document.createElement('button');
        add.className = 'btn ghost sm';
        add.innerHTML = '<i data-lucide="tag"></i> Choisir';
        add.onclick = async () => {
          working.labelIds = await openLabels(working.labelIds);
          renderLabels();
        };
        labelsEl.appendChild(add);
        U.icons();
      }
      renderLabels();

      d.querySelector('[data-x]').onclick = () => d.close();
      d.querySelector('[data-del]').onclick = async () => {
        if (!confirm('Supprimer cet élément ?')) return;
        await repo.items.remove(item.id);
        result = { deleted: true };
        d.close();
      };
      d.querySelector('[data-save]').onclick = async () => {
        const patch = {
          title: d.querySelector('[data-title]').value.trim(),
          url: U.normalizeUrl(d.querySelector('[data-url]').value) || null,
          note: d.querySelector('[data-note]').value.trim() || null,
          categoryId: working.categoryId,
          labelIds: working.labelIds,
          image: working.image,
          thumb: working.thumb,
          favicon: working.favicon,
        };
        patch.type = U.deriveType(patch);
        await repo.items.update(item.id, patch);
        // URL modifiée : l'icône en cache pointe encore sur l'ancien site. On la purge
        // et on signale à l'appelant qu'il faut la recapturer.
        const urlChanged = patch.url !== item.url;
        if (urlChanged) await App.iconCache.remove(item.id);
        result = { saved: true, urlChanged };
        d.close();
      };
      d.addEventListener('close', () => {
        d.remove();
        resolve(result);
      });

      U.icons();
      d.showModal();
    });
  }

  return { openConfirm, openPrompt, openAddCategory, openManualMeta, openLabels, openEdit, openNote };
})();
