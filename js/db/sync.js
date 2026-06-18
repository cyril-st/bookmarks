window.App = window.App || {};

// Moteur de synchronisation offline-first entre IndexedDB (source de vérité locale)
// et Supabase (distant). Stratégie de fusion : last-write-wins sur updatedAt.
// - PUSH : tout enregistrement local `dirty` est upserté vers Supabase, puis dé-flaggé.
// - PULL : on récupère ce qui a changé côté serveur depuis un curseur (store `meta`)
//   et on fusionne localement (en respectant les éditions locales hors-ligne plus récentes).
// L'app reste 100% utilisable hors-ligne : la sync ne tourne que connecté ET en ligne.
App.sync = (function () {
  const idb = App.idb;

  const TABLES = [
    { store: 'categories', remote: 'categories' },
    { store: 'labels', remote: 'labels' },
    { store: 'items', remote: 'items' },
  ];

  let enabled = false; // session présente
  let running = false; // un cycle est en cours
  let pushTimer = null;
  let onChange = null; // appelé quand des données distantes ont modifié le local (reload UI)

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
        favicon: r.favicon ?? null,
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
  async function push() {
    const sb = sbc();
    if (!enabled || !sb) return;
    for (const t of TABLES) {
      const dirty = (await idb.getAll(t.store)).filter((r) => r.dirty);
      if (!dirty.length) continue;
      const rows = dirty.map((r) => localToRemote(t.store, r));
      const { error } = await sb.from(t.remote).upsert(rows, { onConflict: 'id' });
      if (error) {
        console.warn('[sync] push ' + t.store + ' échec:', error.message);
        continue; // on retentera plus tard : les records restent dirty
      }
      // Dé-flagge, sauf si l'enregistrement a été ré-édité entre-temps (updatedAt changé).
      for (const r of dirty) {
        const cur = await idb.get(t.store, r.id);
        if (cur && cur.updatedAt === r.updatedAt) await idb.put(t.store, { ...cur, dirty: false });
      }
    }
  }

  // --- PULL ----------------------------------------------------------------
  async function pull() {
    const sb = sbc();
    if (!enabled || !sb) return false;
    let changed = false;
    for (const t of TABLES) {
      const cursor = (await idb.getMeta('pull:' + t.store)) || '1970-01-01T00:00:00+00:00';
      const { data, error } = await sb
        .from(t.remote)
        .select('*')
        .gt('updated_at', cursor)
        .order('updated_at', { ascending: true });
      if (error) {
        console.warn('[sync] pull ' + t.store + ' échec:', error.message);
        continue;
      }
      if (!data || !data.length) continue;
      let maxMs = toMs(cursor);
      let maxRaw = cursor;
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
      await idb.setMeta('pull:' + t.store, maxRaw);
    }
    return changed;
  }

  // --- Cycle complet -------------------------------------------------------
  async function syncNow() {
    const sb = sbc();
    if (!enabled || !sb || running || !navigator.onLine) return;
    running = true;
    try {
      await push();
      const changed = await pull();
      if (changed && onChange) await onChange();
    } catch (e) {
      console.warn('[sync] cycle erreur:', e);
    } finally {
      running = false;
    }
  }

  // Push différé après une mutation locale (regroupe les rafales d'écritures).
  function schedulePush() {
    if (!enabled) return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(syncNow, 800);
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
    window.addEventListener('online', syncNow);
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
