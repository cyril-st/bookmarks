window.App = window.App || {};

// État central + pub/sub minimal. L'UI s'abonne et réagit.
App.store = (function () {
  // Brouillon du prochain item : seulement l'image jointe.
  // Catégorie et tags ne sont plus composés ici : si un filtre est actif à la création,
  // il s'applique au nouvel item (voir onValidate). Texte/lien viennent du champ de capture.
  function emptyDraft() {
    return {
      image: null,
      thumb: null,
      imageName: null,
    };
  }

  const state = {
    items: [],
    categories: [],
    labels: [],
    draft: emptyDraft(),
    filters: { search: '', categoryId: null, labelIds: [] },
    searchMode: false,
  };

  const listeners = new Set();

  function subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function emit() {
    listeners.forEach((fn) => fn(state));
  }

  function set(patch) {
    Object.assign(state, patch);
    emit();
  }

  function setDraft(patch) {
    state.draft = { ...state.draft, ...patch };
    emit();
  }

  function resetDraft() {
    state.draft = emptyDraft();
    emit();
  }

  function setFilters(patch) {
    state.filters = { ...state.filters, ...patch };
    emit();
  }

  return { state, subscribe, emit, set, setDraft, resetDraft, setFilters };
})();
