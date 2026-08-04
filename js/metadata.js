window.App = window.App || {};

// Récupération titre/description/favicon/image d'un lien.
// Le navigateur ne peut pas lire le HTML d'un site tiers (CORS) -> services externes.
// Stratégie en cascade FUSIONNANTE : chaque maillon complète le précédent (un maillon
// qui ne rend qu'un titre ne bloque plus les suivants), chacun avec SON propre timeout.
//   0) YouTube : oEmbed officiel (titre + chaîne, sans clé) passé par un proxy CORS,
//      + miniature déduite de l'ID vidéo (aucune API).
//   1) microlink (JSON propre, mais quota/400 fréquents sur le plan gratuit)
//   2) HTML brut via proxys CORS, parsing og/twitter/JSON-LD/h1/title
//   3) r.jina.ai — SAUVETAGE uniquement (aucun titre trouvé) : rendu navigateur côté
//      serveur, seul maillon qui franchit les challenges Cloudflare (ex. decathlon.fr).
//      Lent (5-15 s) : jamais appelé si un titre a déjà été obtenu.
//   4) repli : nom de domaine + favicon Google.
// Module volontairement isolé : changer de fournisseur = éditer ce seul fichier.
App.metadata = (function () {
  const U = App.util;

  // Budget avant d'engager un maillon supplémentaire (le bouton Valider est bloqué
  // pendant toute la récupération : mieux vaut un repli rapide qu'une attente absurde).
  const MAX_TOTAL_MS = 22000;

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

  // Pages « interstitielles » (challenge anti-bot). Cloudflare sert un <title>
  // « Just a moment... » avec un HTTP 403 que certains proxys normalisent en 200 :
  // sans ce garde-fou on enregistrerait ce titre comme titre du bookmark.
  // Volontairement étroit : pas de « forbidden » ni « not found », qui rejetteraient
  // des titres légitimes sans qu'un autre proxy fasse mieux.
  const BLOCK_TITLES = [
    'just a moment',
    'attention required',
    'access denied',
    'checking your browser',
    'verifying you are human',
    'verify you are human',
    'security check',
    'bot verification',
    'ddos-guard',
  ];

  function isBlockedPage(doc, html) {
    const el = doc.querySelector('title');
    const t = ((el && el.textContent) || '').trim().toLowerCase();
    if (t && BLOCK_TITLES.some((b) => t.startsWith(b))) return true;
    // Une page qui expose un og:title est une vraie page : les widgets anti-bot
    // (Turnstile, tag DataDome) sont présents dans le HTML LÉGITIME d'énormément de
    // sites, les chercher seuls produirait des faux positifs massifs.
    if (doc.querySelector('meta[property="og:title"]')) return false;
    // Signatures propres aux PAGES de challenge elles-mêmes, pas aux widgets.
    return /__cf_chl|cf_chl_opt|cf-browser-verification|geo\.captcha-delivery\.com/i.test(html);
  }

  // JSON-LD : source de titre/description la plus fiable sur les fiches produit
  // (e-commerces qui n'exposent pas toujours des balises og).
  function fromJsonLd(doc) {
    const out = { title: null, description: null, image: null };
    const nodes = [];
    doc.querySelectorAll('script[type="application/ld+json"]').forEach((s) => {
      let data;
      try {
        data = JSON.parse(s.textContent);
      } catch {
        return;
      }
      const stack = [data];
      while (stack.length) {
        const n = stack.pop();
        if (!n || typeof n !== 'object') continue;
        if (Array.isArray(n)) {
          stack.push(...n);
          continue;
        }
        if (Array.isArray(n['@graph'])) stack.push(...n['@graph']);
        nodes.push(n);
      }
    });
    const rank = (n) => {
      const t = [].concat(n['@type'] || []).join(' ').toLowerCase();
      if (t.includes('product')) return 4;
      if (t.includes('article') || t.includes('recipe') || t.includes('videoobject')) return 3;
      if (t.includes('webpage')) return 2;
      return 0;
    };
    nodes.sort((a, b) => rank(b) - rank(a));
    for (const n of nodes) {
      if (!rank(n)) continue;
      if (!out.title && typeof n.name === 'string') out.title = n.name.trim() || null;
      if (!out.title && typeof n.headline === 'string') out.title = n.headline.trim() || null;
      if (!out.description && typeof n.description === 'string') {
        out.description = n.description.trim() || null;
      }
      if (!out.image) {
        const im = n.image;
        const u =
          typeof im === 'string'
            ? im
            : Array.isArray(im)
              ? typeof im[0] === 'string'
                ? im[0]
                : im[0] && im[0].url
              : im && im.url;
        if (typeof u === 'string') out.image = u;
      }
    }
    return out;
  }

  // « Lot de 3 aiguilles à ballon | DECATHLON » -> « Lot de 3 aiguilles à ballon ».
  // Séparateurs volontairement restreints (ni ':' ni '-', trop courants DANS un titre)
  // et la marque doit être le dernier segment complet.
  function cleanTitle(t, url) {
    if (!t) return null;
    let s = String(t).replace(/\s+/g, ' ').trim();
    try {
      const brand = new URL(url).hostname.replace(/^www\./, '').split('.')[0];
      const esc = brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      s = s.replace(new RegExp('\\s*[|–—·]\\s*' + esc + '\\s*$', 'i'), '').trim();
    } catch {
      /* url invalide : on garde le titre brut */
    }
    return s || null;
  }

  function parseHtml(html, url) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    if (isBlockedPage(doc, html)) {
      return { blocked: true, title: null, description: null, favicon: null, image: null };
    }

    const content = (sel) => {
      const el = doc.querySelector(sel);
      return el ? (el.getAttribute('content') || '').trim() || null : null;
    };
    const ld = fromJsonLd(doc);
    const titleTag = doc.querySelector('title');
    const h1 = doc.querySelector('h1');

    // og:title d'abord (optimisé pour le partage), puis JSON-LD, puis les sources
    // les plus bruitées (h1, <title>).
    const title = cleanTitle(
      content('meta[property="og:title"]') ||
        ld.title ||
        content('meta[name="twitter:title"]') ||
        (h1 && h1.textContent.trim()) ||
        (titleTag && titleTag.textContent.trim()) ||
        null,
      url
    );
    const description =
      content('meta[property="og:description"]') ||
      content('meta[name="description"]') ||
      content('meta[name="twitter:description"]') ||
      ld.description ||
      null;
    const image = abs(
      content('meta[property="og:image"]') || content('meta[name="twitter:image"]') || ld.image,
      url
    );
    const iconEl = doc.querySelector('link[rel~="icon"]');
    const favicon = iconEl ? abs(iconEl.getAttribute('href'), url) : null;
    return { blocked: false, title, description, favicon, image };
  }

  // Proxys CORS qui renvoient le HTML brut. On essaie dans l'ordre.
  // codetabs a été retiré : mesuré en panne (HTTP 521) sur 100% des requêtes, il ne
  // coûtait que 8 s de timeout par ajout de lien — y compris sur le chemin oEmbed YouTube.
  const HTML_PROXIES = [
    (u) => 'https://corsproxy.io/?url=' + encodeURIComponent(u),
    (u) => 'https://api.allorigins.win/raw?url=' + encodeURIComponent(u),
  ];

  async function viaHtml(url) {
    let partial = null;
    for (const make of HTML_PROXIES) {
      try {
        const html = await getWith(make(url), 6000, 'text');
        if (!html || html.length < 50) continue;
        const meta = parseHtml(html, url);
        if (meta.blocked) continue; // page de challenge -> proxy suivant
        if (meta.title && meta.description) return meta; // complet -> on s'arrête
        // Réponse partielle : on la garde SANS court-circuiter les proxys suivants,
        // qui peuvent faire mieux.
        if (meta.title || meta.description || meta.image) partial = partial || meta;
      } catch {
        /* proxy suivant */
      }
    }
    if (partial) return partial;
    throw new Error('html proxies failed');
  }

  // Lecteur Jina : rend la page dans un vrai navigateur côté serveur, il franchit donc
  // les challenges JS (Cloudflare) qui renvoient un 403 aux proxys HTTP bruts.
  // CORS vérifié (l'en-tête reflète l'origine appelante) et aucune clé requise.
  // On n'en extrait QUE le titre : le markdown commence souvent par un bandeau cookies,
  // qu'une heuristique de description enregistrerait comme description du bookmark.
  async function viaJina(url) {
    // Un '#' deviendrait le fragment de l'URL externe et ne serait jamais transmis.
    const txt = await getWith('https://r.jina.ai/' + url.split('#')[0], 14000, 'text');
    if (!txt) throw new Error('jina empty');
    const m = txt.slice(0, 4000).match(/^Title:\s*(.+)$/m);
    const title = cleanTitle(m && m[1], url);
    if (!title) throw new Error('jina no title');
    // favicon volontairement null : sinon il verrouillerait le repli Google et le vrai
    // link[rel=icon] extrait par viaHtml ne serait jamais retenu.
    return { title, description: null, favicon: null, image: null };
  }

  // Identifiant vidéo depuis une URL YouTube (watch?v=, youtu.be, shorts, embed, live).
  function youtubeId(url) {
    try {
      const u = new URL(url);
      const h = u.hostname.replace(/^www\./, '');
      if (h === 'youtu.be') return u.pathname.slice(1).split('/')[0] || null;
      if (h === 'youtube.com' || h.endsWith('.youtube.com')) {
        if (u.searchParams.get('v')) return u.searchParams.get('v');
        const m = u.pathname.match(/^\/(?:shorts|embed|live)\/([^/?]+)/);
        if (m) return m[1];
      }
      return null;
    } catch {
      return null;
    }
  }

  function ytThumb(id) {
    return 'https://img.youtube.com/vi/' + id + '/hqdefault.jpg';
  }

  // Miniature d'un lien YouTube, déduite de l'URL (null sinon). Déterministe :
  // la vue la recalcule au rendu, pas besoin de la stocker ni de la synchroniser.
  function youtubeThumb(url) {
    const id = youtubeId(url);
    return id ? ytThumb(id) : null;
  }

  // oEmbed YouTube : l'endpoint officiel n'envoie pas d'en-tête CORS -> on le passe
  // par les mêmes proxys que le HTML brut, puis on parse le JSON renvoyé.
  async function viaYouTube(url, id) {
    const oembed =
      'https://www.youtube.com/oembed?url=' + encodeURIComponent(url) + '&format=json';
    let data = null;
    for (const make of HTML_PROXIES) {
      try {
        const json = JSON.parse(await getWith(make(oembed), 7000, 'text'));
        if (json && json.title) {
          data = json;
          break;
        }
      } catch {
        /* proxy suivant */
      }
    }
    return {
      title: (data && data.title) || null,
      // oEmbed n'a pas de description et le modèle n'a pas de champ auteur :
      // on expose la chaîne ici pour répondre au besoin « titre + auteur ».
      description: (data && data.author_name) || null,
      favicon: faviconFor(url),
      image: (data && data.thumbnail_url) || ytThumb(id),
    };
  }

  async function fetchMeta(url) {
    const ytId = youtubeId(url);

    // YouTube en premier : oEmbed via proxy. Si on obtient un titre, on s'arrête là.
    if (ytId) {
      try {
        const yt = await viaYouTube(url, ytId);
        if (yt.title) return { ok: true, ...yt };
      } catch {
        /* cascade générique ci-dessous */
      }
    }

    // Cascade fusionnante : chaque maillon COMPLÈTE le précédent, une réponse partielle
    // ne bloque jamais un maillon ultérieur. On s'arrête dès qu'on a titre + description.
    // Plafond global : sans lui, l'addition des timeouts pouvait bloquer le bouton
    // Valider ~45 s. On n'ENGAGE plus un nouveau maillon au-delà (le maillon en cours
    // garde son propre timeout, il n'est pas interrompu à mi-course).
    const deadline = Date.now() + MAX_TOTAL_MS;
    let best = { title: null, description: null, favicon: null, image: null };
    for (const step of [viaMicrolink, viaHtml, viaJina]) {
      if (Date.now() > deadline) break;
      // jina est lent (rendu navigateur) : réservé au sauvetage quand rien n'a de titre.
      if (step === viaJina && best.title) break;
      try {
        const r = await step(url);
        if (r) {
          best = {
            title: best.title || r.title,
            description: best.description || r.description,
            favicon: best.favicon || r.favicon,
            image: best.image || r.image,
          };
        }
      } catch {
        /* maillon suivant */
      }
      if (best.title && best.description) break;
    }

    // ok = un vrai titre a été récupéré (sinon on ne fait que retomber sur le domaine).
    return {
      ok: !!best.title,
      title: best.title || U.hostname(url),
      description: best.description || null,
      favicon: best.favicon || faviconFor(url),
      image: best.image || (ytId ? ytThumb(ytId) : null),
    };
  }

  return { fetch: fetchMeta, faviconFor, youtubeThumb };
})();
