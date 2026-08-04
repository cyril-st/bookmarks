window.App = window.App || {};

App.util = (function () {
  function uid() {
    return crypto.randomUUID
      ? crypto.randomUUID()
      : 'id-' + Date.now() + '-' + Math.random().toString(16).slice(2);
  }

  // Type primaire dérivé du contenu (image > lien > note).
  function deriveType(d) {
    if (d.image) return 'image';
    if (d.url) return 'link';
    return 'note';
  }

  function hostname(url) {
    try {
      return new URL(url).hostname.replace(/^www\./, '');
    } catch {
      return url || '';
    }
  }

  function normalizeUrl(s) {
    s = (s || '').trim();
    if (!s) return '';
    if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
    return s;
  }

  function debounce(fn, ms) {
    let t;
    return function (...args) {
      clearTimeout(t);
      t = setTimeout(() => fn.apply(this, args), ms);
    };
  }

  // Texte -> fragment DOM où les URLs deviennent des <a> cliquables, le reste en
  // nœuds texte (jamais d'innerHTML sur du contenu utilisateur -> anti-XSS).
  function linkify(text) {
    const frag = document.createDocumentFragment();
    const s = text || '';
    const re = /\b(?:https?:\/\/|www\.)[^\s]+/gi;
    let last = 0;
    let m;
    while ((m = re.exec(s))) {
      if (m.index > last) frag.appendChild(document.createTextNode(s.slice(last, m.index)));
      let url = m[0];
      // Ponctuation de fin collée (« …exemple.com. ») rendue hors du lien. Les
      // parenthèses/crochets ne sont retirés que s'ils ne sont PAS appariés, sinon on
      // casserait les URLs qui en contiennent (ex. Wikipédia « ..._(film) »).
      let trail = '';
      for (;;) {
        const last = url.slice(-1);
        if ('.,;:!?'.includes(last)) {
          trail = last + trail;
        } else if (
          (last === ')' && (url.match(/\(/g) || []).length < (url.match(/\)/g) || []).length) ||
          (last === ']' && (url.match(/\[/g) || []).length < (url.match(/\]/g) || []).length)
        ) {
          trail = last + trail;
        } else {
          break;
        }
        url = url.slice(0, -1);
      }
      const a = document.createElement('a');
      a.href = /^https?:\/\//i.test(url) ? url : 'https://' + url;
      a.textContent = url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.className = 'inline-link';
      frag.appendChild(a);
      if (trail) frag.appendChild(document.createTextNode(trail));
      last = m.index + m[0].length;
    }
    if (last < s.length) frag.appendChild(document.createTextNode(s.slice(last)));
    return frag;
  }

  function icons() {
    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
  }

  function toast(msg) {
    let el = document.querySelector('.toast');
    if (!el) {
      el = document.createElement('div');
      el.className = 'toast';
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove('show'), 2400);
  }

  return { uid, deriveType, hostname, normalizeUrl, debounce, linkify, icons, toast };
})();
