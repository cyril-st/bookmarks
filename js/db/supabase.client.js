window.App = window.App || {};

// Client Supabase unique, construit depuis la lib UMD vendorée (assets/supabase.min.js,
// global `supabase`). La session est persistée en localStorage et le token rafraîchi
// automatiquement → reconnexion silencieuse au rechargement de la page.
// App.sb peut être null si la lib n'a pas chargé : l'app reste utilisable en local.
App.sb = (function () {
  if (!window.supabase || !window.supabase.createClient) {
    console.warn('[supabase] lib absente — mode local uniquement.');
    return null;
  }
  if (!App.config || !App.config.supabaseUrl) {
    console.warn('[supabase] config absente — mode local uniquement.');
    return null;
  }
  return window.supabase.createClient(App.config.supabaseUrl, App.config.supabaseAnonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      storage: window.localStorage,
      storageKey: 'bookmark-auth',
    },
  });
})();
