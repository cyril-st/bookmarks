window.App = window.App || {};

// Identifiants Supabase — PUBLICS par design (URL + clé « publishable »).
// Sûrs à committer sur un repo public : la sécurité repose sur la RLS Postgres
// (chaque ligne porte un user_id, policy auth.uid() = user_id) et sur la
// désactivation des inscriptions, PAS sur le secret de cette clé.
// La clé service_role (secrète) ne doit JAMAIS apparaître ici.
App.config = {
  supabaseUrl: 'https://vowzxypnfubxqsgjcnid.supabase.co',
  supabaseAnonKey: 'sb_publishable_ogLb8b-a2u1OxIgA2S7biw_F7RMlXZj',
};
