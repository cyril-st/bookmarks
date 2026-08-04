window.App = window.App || {};

// Identifiants Supabase — PUBLICS par design (URL + clé « publishable »).
// Sûrs à committer sur un repo public : la sécurité repose sur la RLS Postgres
// (chaque ligne porte un user_id, policy auth.uid() = user_id) et sur la
// désactivation des inscriptions, PAS sur le secret de cette clé.
// La clé service_role (secrète) ne doit JAMAIS apparaître ici.
// ATTENTION : la clé ci-dessous appartient à l'ANCIEN projet (supprimé) et sera
// rejetée par celui-ci. À remplacer par la clé publishable du nouveau projet :
// Dashboard Supabase > Project Settings > API Keys > publishable (sb_publishable_…).
// Tant qu'elle n'est pas à jour, l'app fonctionne en local seul (IndexedDB).
App.config = {
  supabaseUrl: 'https://mzufzjdmractzxysouzw.supabase.co',
  supabaseAnonKey: 'sb_publishable_ogLb8b-a2u1OxIgA2S7biw_F7RMlXZj',
};
