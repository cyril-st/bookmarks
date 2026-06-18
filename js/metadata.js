window.App = window.App || {};

// Récupération titre/description/favicon/image d'un lien.
// Le navigateur ne peut pas lire le HTML d'un site tiers (CORS) -> services externes.
// Stratégie en cascade, chaque tentative avec SON propre timeout (pas de budget partagé,
// sinon un service lent abandonne le suivant -> NS_BINDING_ABORTED) :
//   1) microlink (JSON propre, mais quota/400 fréquents sur le plan gratuit)
//   2) HTML brut via proxys CORS (corsproxy -> codetabs -> allorigins), parsing og/meta
//   3) repli : nom de domaine + favicon Google.
// Module volontairement isolé : changer de fournisseur = éditer ce seul fichier.
App.metadata = (function () {
  const U = App.util;

  function faviconFor(url) {
    try {
      const h = new URL(url).hostname;
      return 'https://www.google.com/s2/favicons?domain=' + h + '&sz=64';
    } catch {
      return null;
    }
  }

  function abs(href, base) {
    if (!href) return null;
    try {
      return new URL(href, base).href;
    } catch {
      return href;
    }
  }

  // fetch avec timeout indépendant (AbortController dédié à CETTE requête).
  async function getWith(u, ms, kind) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), ms);
    try {
      const res = await fetch(u, { signal: ctrl.signal });
      if (!res.ok) throw new Error('http ' + res.status);
      return kind === 'json' ? await res.json() : await res.text();
    } finally {
      clearTimeout(t);
    }
  }

  async function viaMicrolink(url) {
    const json = await getWith(
      'https://api.microlink.io/?url=' + encodeURIComponent(url),
      7000,
      'json'
    );
    if (json.status !== 'success') throw new Error('microlink status');
    const d = json.data || {};
    return {
      title: d.title || null,
      description: d.description || null,
      favicon: (d.logo && d.logo.url) || null,
      image: (d.image && d.image.url) || null,
    };
  }

  function parseHtml(html, url) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const content = (sel) => {
      const el = doc.querySelector(sel);
      return el ? (el.getAttribute('content') || '').trim() || null : null;
    };
    const titleTag = doc.querySelector('title');
    const title =
      content('meta[property="og:title"]') ||
      content('meta[name="twitter:title"]') ||
      (titleTag && titleTag.textContent.trim()) ||
      null;
    const description =
      content('meta[property="og:description"]') ||
      content('meta[name="description"]') ||
      content('meta[name="twitter:description"]') ||
      null;
    const image = abs(
      content('meta[property="og:image"]') || content('meta[name="twitter:image"]'),
      url
    );
    const iconEl = doc.querySelector('link[rel~="icon"]');
    const favicon = iconEl ? abs(iconEl.getAttribute('href'), url) : null;
    return { title, description, favicon, image };
  }

  // Proxys CORS qui renvoient le HTML brut. On essaie dans l'ordre, 1er succès gagne.
  const HTML_PROXIES = [
    (u) => 'https://corsproxy.io/?url=' + encodeURIComponent(u),
    (u) => 'https://api.codetabs.com/v1/proxy/?quest=' + encodeURIComponent(u),
    (u) => 'https://api.allorigins.win/raw?url=' + encodeURIComponent(u),
  ];

  async function viaHtml(url) {
    for (const make of HTML_PROXIES) {
      try {
        const html = await getWith(make(url), 8000, 'text');
        if (!html || html.length < 50) continue;
        const meta = parseHtml(html, url);
        if (meta.title || meta.description || meta.image) return meta;
      } catch {
        /* proxy suivant */
      }
    }
    throw new Error('html proxies failed');
  }

  function pick(a, b, key) {
    return (a && a[key]) || (b && b[key]) || null;
  }

  async function fetchMeta(url) {
    let meta = null;
    try {
      meta = await viaMicrolink(url);
    } catch {
      meta = null;
    }
    // Si microlink échoue ou ne renvoie pas de titre, on tente le HTML brut.
    if (!meta || !meta.title) {
      try {
        const alt = await viaHtml(url);
        meta = {
          title: pick(meta, alt, 'title'),
          description: pick(meta, alt, 'description'),
          favicon: pick(meta, alt, 'favicon'),
          image: pick(meta, alt, 'image'),
        };
      } catch {
        /* on garde ce qu'on a (souvent rien) */
      }
    }
    // ok = un vrai titre a été récupéré (sinon on ne fait que retomber sur le domaine).
    return {
      ok: !!(meta && meta.title),
      title: (meta && meta.title) || U.hostname(url),
      description: (meta && meta.description) || null,
      favicon: (meta && meta.favicon) || faviconFor(url),
      image: (meta && meta.image) || null,
    };
  }

  return { fetch: fetchMeta, faviconFor };
})();
