window.App = window.App || {};

// Moteur de synchronisation offline-first entre IndexedDB (source de vérité locale)
// et Supabase (distant). Stratégie de fusion : last-write-wins sur updatedAt.
// - PUSH : tout enregistrement local `dirty` est upserté vers Supabase, puis dé-flaggé.
// - PULL : on récupère ce qui a changé côté serveur depuis un curseur (store `meta`)
//   et on fusionne localement (en respectant les éditions locales hors-ligne plus récentes).
// L'app reste 100% utilisable hors-ligne : la sync ne tourne que connecté ET en ligne.
// syncNow() RETOURNE l'issue du cycle : l'UI ne doit pas annoncer « Synchronisé »
// quand rien n'est parti (le silence complet a masqué une panne de configuration).
App.sync = (function () {
  const idb = App.idb;

  const TABLES = [
    { store: 'categories', remote: 'categories' },
    { store: 'labels', remote: 'labels' },
    { store: 'items', remote: 'items' },
  ];

  // Les lignes `items` portent des dataURL (images, icônes) : un upsert unique de tous
  // les enregistrements dirty dépasserait vite la taille de requête acceptée.
  const PUSH_BATCH = 50;
  const PULL_PAGE = 200;
  // Deux réveils rapprochés (visibilitychange + pageshow arrivent souvent dans le même
  // tick) ne doivent déclencher qu'un seul cycle.
  const RESUME_MIN_MS = 30000;

  let enabled = false; // session présente
  let running = false; // un cycle est en cours
  let pushTimer = null;
  let lastSyncAt = 0;
  let onChange = null; // appelé quand des données distantes ont modifié le local (reload UI)
  let onStatus = null; // appelé à chaque fin de cycle (remontée d'erreur à l'UI)

  const sbc = () => App.sb;
  const toIso = (ms) => new Date(ms || Date.now()).toISOString();
  const toMs = (iso) => (iso ? Date.parse(iso) : Date.now());
  const isStr = (v) => typeof v === 'string';

  // --- Mapping local <-> distant (camelCase <-> snake_case) ----------------
  function localToRemote(store, r) {
    const base = {
      id: r.id,
      created_at: toIso(r.createdAt),
      updated_at: toIso(r.updatedAt),
      deleted: !!r.deleted,
    };
    if (store === 'items') {
      return {
        ...base,
        url: r.url ?? null,
        title: r.title ?? null,
        description: r.description ?? null,
        note: r.note ?? null,
        // favicon peut désormais contenir une dataURL (icône mise en cache) : même
        // garde que image/thumb, on n'envoie que des chaînes sérialisables.
        favicon: isStr(r.favicon) ? r.favicon : null,
        // images : on ne synchronise que des dataURL (string) ; un éventuel Blob legacy
        // non sérialisable est ignoré (les images sont anecdotiques).
        image: isStr(r.image) ? r.image : null,
        thumb: isStr(r.thumb) ? r.thumb : null,
        category_id: r.categoryId ?? null,
        label_ids: r.labelIds || [],
        type: r.type ?? null,
        position: r.position ?? null,
      };
    }
    if (store === 'categories') return { ...base, name: r.name ?? null, color: r.color ?? null };
    return { ...base, name: r.name ?? null }; // labels
  }

  function remoteToLocal(store, r) {
    const base = {
      id: r.id,
      createdAt: toMs(r.created_at),
      updatedAt: toMs(r.updated_at),
      deleted: !!r.deleted,
      dirty: false,
    };
    if (store === 'items') {
      return {
        ...base,
        url: r.url,
        title: r.title,
        description: r.description,
        note: r.note,
        favicon: r.favicon,
        image: r.image,
        thumb: r.thumb,
        categoryId: r.category_id,
        labelIds: r.label_ids || [],
        type: r.type,
        position: r.position,
      };
    }
    if (store === 'categories') return { ...base, name: r.name, color: r.color };
    return { ...base, name: r.name }; // labels
  }

  // --- PUSH ----------------------------------------------------------------
  // Renvoie un message d'erreur, ou null si tout est parti.
  async function push() {
    const sb = sbc();
    if (!enabled || !sb) return null;
    let failure = null;
    for (const t of TABLES) {
      const dirty = (await idb.getAll(t.store)).filter((r) => r.dirty);
      if (!dirty.length) continue;
      for (let i = 0; i < dirty.length; i += PUSH_BATCH) {
        const chunk = dirty.slice(i, i + PUSH_BATCH);
        const rows = chunk.map((r) => localToRemote(t.store, r));
        const { error } = await sb.from(t.remote).upsert(rows, { onConflict: 'id' });
        if (error) {
          console.warn('[sync] push ' + t.store + ' échec:', error.message);
          failure = failure || error.message;
          break; // lots suivants non tentés : ils restent dirty, on retentera
        }
        // Dé-flagge LOT PAR LOT (jamais globalement : un lot jamais envoyé doit garder
        // son flag dirty), sauf si l'enregistrement a été ré-édité entre-temps.
        for (const r of chunk) {
          const cur = await idb.get(t.store, r.id);
          if (cur && cur.updatedAt === r.updatedAt) {
            await idb.put(t.store, { ...cur, dirty: false });
          }
        }
      }
    }
    return failure;
  }

  // --- PULL ----------------------------------------------------------------
  async function pull() {
    const sb = sbc();
    if (!enabled || !sb) return { changed: false, error: null };
    let changed = false;
    let failure = null;
    for (const t of TABLES) {
      const cursor = (await idb.getMeta('pull:' + t.store)) || '1970-01-01T00:00:00+00:00';
      let maxMs = toMs(cursor);
      let maxRaw = cursor;
      let complete = true;
      // Pagination par offset (et non par curseur ré-avancé) : plusieurs lignes peuvent
      // partager le même updated_at, une boucle sur `.gt(cursor)` ne terminerait pas.
      // Tri sur (updated_at, id) : `updated_at` seul n'est pas un ordre TOTAL, et chaque
      // page étant une requête indépendante, des ex æquo pourraient être renvoyés deux
      // fois — ou sautés — d'une page à l'autre (cas courant : removeAll(), qui estampille
      // tous les tombstones avec le même timestamp).
      for (let from = 0; ; from += PULL_PAGE) {
        const { data, error } = await sb
          .from(t.remote)
          .select('*')
          .gt('updated_at', cursor)
          .order('updated_at', { ascending: true })
          .order('id', { ascending: true })
          .range(from, from + PULL_PAGE - 1);
        if (error) {
          console.warn('[sync] pull ' + t.store + ' échec:', error.message);
          failure = failure || error.message;
          complete = false;
          break;
        }
        if (!data || !data.length) break;
        for (const row of data) {
          const ms = toMs(row.updated_at);
          if (ms > maxMs) {
            maxMs = ms;
            maxRaw = row.updated_at;
          }
          const incoming = remoteToLocal(t.store, row);
          const local = await idb.get(t.store, row.id);
          // Last-write-wins : ne pas écraser un enregistrement local plus récent
          // (typiquement édité hors-ligne et pas encore poussé).
          if (local && local.updatedAt > incoming.updatedAt) continue;
          await idb.put(t.store, incoming);
          changed = true;
        }
        if (data.length < PULL_PAGE) break;
      }
      // Curseur avancé UNIQUEMENT si toutes les pages ont été appliquées : avec le
      // filtre strict `.gt(cursor)`, avancer après un échec partiel sauterait
      // définitivement les lignes non récupérées qui partagent ce timestamp.
      if (complete && maxRaw !== cursor) await idb.setMeta('pull:' + t.store, maxRaw);
    }
    return { changed, error: failure };
  }

  // --- Cycle complet -------------------------------------------------------
  async function syncNow() {
    const sb = sbc();
    if (!enabled || !sb) return { ok: false, skipped: 'inactive' };
    if (!navigator.onLine) return { ok: false, skipped: 'offline' };
    if (running) return { ok: false, skipped: 'busy' };
    running = true;
    lastSyncAt = Date.now();
    let res;
    try {
      const pushErr = await push();
      const pulled = await pull();
      if (pulled.changed && onChange) await onChange();
      const error = pushErr || pulled.error || null;
      res = { ok: !error, error };
    } catch (e) {
      console.warn('[sync] cycle erreur:', e);
      res = { ok: false, error: (e && e.message) || String(e) };
    } finally {
      running = false;
    }
    if (onStatus) onStatus(res);
    return res;
  }

  // Push différé après une mutation locale (regroupe les rafales d'écritures).
  function schedulePush() {
    if (!enabled) return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(syncNow, 800);
  }

  // Retour au premier plan. Sur mobile, rouvrir l'app depuis l'arrière-plan NE recharge
  // pas la page : ni DOMContentLoaded, ni `online`, ni changement d'identité — donc
  // aucun pull, et la liste reste figée sur l'état du dernier chargement.
  function syncOnResume() {
    if (!enabled) return;
    const now = Date.now();
    if (now - lastSyncAt < RESUME_MIN_MS) return;
    lastSyncAt = now; // posé AVANT l'appel : visibilitychange et pageshow tombent
    syncNow(); //        souvent dans le même tick, le second doit être ignoré.
  }

  function watchResume() {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') syncOnResume();
    });
    // Filet bfcache (retour arrière iOS) : aucun visibilitychange n'est émis.
    window.addEventListener('pageshow', (e) => {
      if (e.persisted) syncOnResume();
    });
  }

  // Première sync après migration : marque tout le local existant comme dirty
  // afin qu'il remonte une fois en base (exécuté une seule fois).
  async function seedInitial() {
    if (await idb.getMeta('initialSeedDone')) return;
    for (const t of TABLES) {
      const all = await idb.getAll(t.store);
      for (const r of all) if (!r.dirty) await idb.put(t.store, { ...r, dirty: true });
    }
    await idb.setMeta('initialSeedDone', true);
  }

  async function activate() {
    enabled = true;
    await seedInitial();
    await syncNow();
  }

  function start(opts) {
    onChange = (opts && opts.onChange) || onChange;
    onStatus = (opts && opts.onStatus) || onStatus;
    window.addEventListener('online', syncNow);
    watchResume();
    // S'active/désactive au fil de l'état d'authentification.
    App.auth.onChange((user) => {
      if (user) {
        activate();
      } else {
        enabled = false;
      }
    });
    if (App.auth.current()) activate();
  }

  return { start, syncNow, schedulePush };
})();
