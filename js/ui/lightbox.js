window.App = window.App || {};

App.lightbox = (function () {
  let dlg;

  function ensure() {
    if (dlg) return dlg;
    dlg = document.createElement('dialog');
    dlg.className = 'lightbox';
    dlg.innerHTML =
      '<button class="lightbox-close" aria-label="Fermer"><i data-lucide="x"></i></button><img alt="" />';
    document.body.appendChild(dlg);
    dlg.querySelector('.lightbox-close').addEventListener('click', () => dlg.close());
    dlg.addEventListener('click', (e) => {
      if (e.target === dlg || e.target.tagName === 'IMG') dlg.close();
    });
    return dlg;
  }

  function open(blob) {
    if (!blob) return;
    const d = ensure();
    d.querySelector('img').src = App.images.objectUrl(blob);
    App.util.icons();
    d.showModal();
  }

  return { open };
})();
