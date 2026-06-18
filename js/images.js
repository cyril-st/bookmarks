window.App = window.App || {};

App.images = (function () {
  // Redimensionne une image et renvoie une dataURL (string) — stockée telle quelle
  // dans IndexedDB ET Supabase (colonne text), et sérialisable en JSON (export/import).
  // WebP par défaut (bonne compression) ; fallback JPEG si le navigateur ne le sait pas.
  function downscale(file, max, quality) {
    max = max || 1280;
    quality = quality || 0.8;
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
        let data = canvas.toDataURL('image/webp', quality);
        if (data.indexOf('image/webp') === -1) data = canvas.toDataURL('image/jpeg', quality);
        resolve(data);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(null);
      };
      img.src = url;
    });
  }

  // Cache des object-URLs par Blob (évite les fuites au re-render).
  const cache = new WeakMap();
  function objectUrl(src) {
    if (!src) return '';
    // dataURL (nouveau format image) : utilisable directement comme src.
    if (typeof src === 'string') return src;
    // Blob (ancien format encore possible en cache local) : object-URL mis en cache.
    if (cache.has(src)) return cache.get(src);
    const u = URL.createObjectURL(src);
    cache.set(src, u);
    return u;
  }

  return { downscale, objectUrl };
})();
