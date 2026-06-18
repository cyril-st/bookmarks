window.App = window.App || {};

// Point de bascule unique de la persistance.
// Aujourd'hui : IndexedDB (local). Plus tard (prod) : App.repo = App.repoSupabase;
App.repo = App.repoIndexedDB;
