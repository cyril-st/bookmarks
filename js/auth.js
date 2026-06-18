window.App = window.App || {};

// Authentification Supabase — CONNEXION SEULE (aucune inscription côté app ;
// les inscriptions sont aussi désactivées côté projet). La session est persistée
// par le client Supabase (localStorage) → reconnexion silencieuse au rechargement.
App.auth = (function () {
  const sb = App.sb;
  let user = null;
  const listeners = new Set();

  function notify() {
    listeners.forEach((fn) => fn(user));
  }

  async function init() {
    if (!sb) return null;
    const { data } = await sb.auth.getSession();
    user = data && data.session ? data.session.user : null;
    // Réagit aux changements (connexion, déconnexion, refresh de token).
    sb.auth.onAuthStateChange((_event, session) => {
      const next = session ? session.user : null;
      const changed = (next && next.id) !== (user && user.id);
      user = next;
      if (changed) notify();
    });
    return user;
  }

  async function signIn(email, password) {
    if (!sb) return { error: { message: 'Supabase indisponible (mode local).' } };
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (!error) {
      user = data.user;
      notify();
    }
    return { error };
  }

  async function signOut() {
    if (!sb) return;
    await sb.auth.signOut();
    user = null;
    notify();
  }

  function current() {
    return user;
  }

  function onChange(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  return { init, signIn, signOut, current, onChange };
})();
