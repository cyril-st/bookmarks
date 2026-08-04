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

  const MAX_SOURCE_BYTES = 2000000; // garde-fou au téléchargement
  const MAX_STORED_CHARS = 40000; // ~30 Ko : tout est synchronisé en colonne text

  async function fetchBlob(target) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 8000);
    try {
      const res = await fetch(target, { signal: ctrl.signal });
      if (!res.ok) return null;
      const blob = await res.blob();
      if (!blob || !blob.size || blob.size > MAX_SOURCE_BYTES) return null;
      if (!/^image\//.test(blob.type)) return null;
      return blob;
    } catch {
      return null;
    } finally {
      clearTimeout(t);
    }
  }

  // Télécharge une image tierce et la renvoie en dataURL, stockable et synchronisable.
  // Obstacle : beaucoup d'hôtes d'icônes (dont le service de favicons de Google)
  // n'envoient aucun en-tête CORS, et un <img> cross-origin « teinte » le canvas, ce qui
  // fait échouer toDataURL(). Astuce : un Blob récupéré par fetch() donne une URL blob:
  // same-origin — le canvas n'est alors PAS teinté et le redimensionnement redevient
  // possible. On tente donc le fetch direct (img.youtube.com renvoie ACAO: *), puis
  // images.weserv.nl (ACAO: *) pour les hôtes fermés.
  async function fetchAsDataUrl(url, size) {
    if (!url) return null;
    size = size || 96;
    const bare = String(url).replace(/^https?:\/\//, '');
    const targets = [
      url,
      'https://images.weserv.nl/?url=' + encodeURIComponent(bare) + '&w=' + size + '&h=' + size,
    ];
    for (const target of targets) {
      const blob = await fetchBlob(target);
      if (!blob) continue;
      const data = await downscale(blob, size, 0.82);
      // WebP obligatoire : le repli JPEG de downscale() aplatit la transparence sur du
      // noir, et les favicons sont majoritairement des PNG transparents — on stockerait
      // des carrés noirs. Sans WebP, on renonce au cache et l'URL distante reste affichée.
      if (!data || data.indexOf('image/webp') === -1) continue;
      if (data.length <= MAX_STORED_CHARS) return data;
    }
    return null;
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

  return { downscale, objectUrl, fetchAsDataUrl };
})();
