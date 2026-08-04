window.App = window.App || {};

// Construit la carte DOM d'un item. Texte utilisateur via textContent (anti-XSS).
App.itemView = (function () {
  const U = App.util;
  const IMG = App.images;

  function chip(text, cls, onClick, dotColor) {
    const b = document.createElement('button');
    b.className = 'chip ' + (cls || '');
    if (dotColor) {
      const d = document.createElement('span');
      d.className = 'dot';
      d.style.background = dotColor;
      b.appendChild(d);
    }
    const span = document.createElement('span');
    span.textContent = text;
    b.appendChild(span);
    if (onClick) {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        onClick();
      });
    }
    return b;
  }

  function buildIcon(item, onLightbox) {
    const ic = document.createElement('div');
    ic.className = 'card-icon';
    if (item.type === 'image' && item.thumb) {
      const im = document.createElement('img');
      im.src = IMG.objectUrl(item.thumb);
      im.alt = item.title || '';
      ic.appendChild(im);
      ic.classList.add('clickable');
      ic.addEventListener('click', () => onLightbox(item));
    } else if (
      item.type === 'link' &&
      (App.iconCache.get(item.id) || App.metadata.youtubeThumb(item.url) || item.favicon)
    ) {
      // Priorité à l'icône mise en cache (dataURL locale, aucune requête au rendu).
      // Sinon : miniature YouTube distante, sinon favicon distant.
      const cached = App.iconCache.get(item.id);
      const yt = cached ? null : App.metadata.youtubeThumb(item.url);
      const im = document.createElement('img');
      im.src = cached || yt || item.favicon;
      im.alt = '';
      im.referrerPolicy = 'no-referrer';
      im.onerror = () => {
        // Miniature distante KO -> favicon ; favicon KO -> icône lien générique.
        if (yt && item.favicon && im.src !== item.favicon) {
          im.src = item.favicon;
          return;
        }
        ic.innerHTML = '';
        const i = document.createElement('i');
        i.dataset.lucide = 'link';
        ic.appendChild(i);
        U.icons();
      };
      ic.appendChild(im);
    } else {
      const i = document.createElement('i');
      i.dataset.lucide = item.type === 'note' ? 'sticky-note' : 'link';
      ic.appendChild(i);
    }
    return ic;
  }

  function createCard(item, ctx) {
    const { categories, labels, onFilterCategory, onFilterLabel, onEdit, onLightbox, onOpenNote } =
      ctx;
    const cat = categories.find((c) => c.id === item.categoryId);

    const art = document.createElement('article');
    art.className = 'card';
    art.dataset.id = item.id;

    art.appendChild(buildIcon(item, onLightbox));

    const body = document.createElement('div');
    body.className = 'card-body';

    const title = document.createElement('button');
    title.className = 'card-title';
    title.textContent =
      item.type === 'note'
        ? item.note || 'Note'
        : item.title || U.hostname(item.url) || 'Sans titre';
    if (item.type === 'link' && item.url) {
      title.classList.add('is-link');
      title.addEventListener('click', () => window.open(item.url, '_blank', 'noopener'));
    } else if (item.type === 'image') {
      title.addEventListener('click', () => onLightbox(item));
    } else if (item.type === 'note') {
      // Pas de lien à ouvrir : le clic ouvre la note en lecture seule (popup).
      title.classList.add('is-link');
      title.addEventListener('click', () => onOpenNote(item));
    }
    body.appendChild(title);

    if (item.note && item.type !== 'note') {
      const n = document.createElement('p');
      n.className = 'card-note clickable';
      n.appendChild(U.linkify(item.note));
      // Clic sur l'aperçu (hors lien inline) -> note complète en lecture seule.
      n.addEventListener('click', (e) => {
        if (e.target.closest('a')) return; // un lien inline garde son comportement
        onOpenNote(item);
      });
      body.appendChild(n);
    }

    if (item.description && item.type === 'link') {
      const dsc = document.createElement('p');
      dsc.className = 'card-desc';
      dsc.textContent = item.description;
      body.appendChild(dsc);
    }

    const meta = document.createElement('div');
    meta.className = 'card-meta';
    if (cat) meta.appendChild(chip(cat.name, 'chip-cat', () => onFilterCategory(cat.id), cat.color));
    (item.labelIds || []).forEach((id) => {
      const l = labels.find((x) => x.id === id);
      if (l) meta.appendChild(chip('#' + l.name, 'chip-label', () => onFilterLabel(id)));
    });
    if (meta.children.length) body.appendChild(meta);

    art.appendChild(body);

    const edit = document.createElement('button');
    edit.className = 'card-edit';
    edit.setAttribute('aria-label', 'Éditer');
    const ei = document.createElement('i');
    ei.dataset.lucide = 'pencil';
    edit.appendChild(ei);
    edit.addEventListener('click', () => onEdit(item));
    art.appendChild(edit);

    return art;
  }

  return { createCard };
})();
