window.App = window.App || {};

App.images = (function () {
  // Génère une miniature JPEG (Blob) pour l'affichage en liste.
  function makeThumb(file, max) {
    max = max || 240;
    return new Promise((resolve) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        canvas.getContext('2d').drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url);
        canvas.toBlob((b) => resolve(b || file), 'image/jpeg', 0.82);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(file);
      };
      img.src = url;
    });
  }

  // Cache des object-URLs par Blob (évite les fuites au re-render).
  const cache = new WeakMap();
  function objectUrl(blob) {
    if (!blob) return '';
    if (cache.has(blob)) return cache.get(blob);
    const u = URL.createObjectURL(blob);
    cache.set(blob, u);
    return u;
  }

  return { makeThumb, objectUrl };
})();
