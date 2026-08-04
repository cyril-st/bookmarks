window.App = window.App || {};

// Bouton compte (dans la barre de titre) + boîte de dialogue de connexion / état de sync.
// Connexion seule : email + mot de passe, aucun lien d'inscription.
App.account = (function () {
  const U = App.util;
  let btn, dlg;

  function mount(brandEl) {
    btn = document.createElement('button');
    btn.className = 'icon-btn account-btn';
    btn.setAttribute('aria-label', 'Compte et synchronisation');
    brandEl.appendChild(btn);

    dlg = document.createElement('dialog');
    dlg.className = 'auth-dialog';
    document.body.appendChild(dlg);
    dlg.addEventListener('click', (e) => {
      if (e.target === dlg) dlg.close();
    });

    btn.addEventListener('click', () => {
      render();
      dlg.showModal();
    });

    App.auth.onChange(() => {
      reflect();
      if (dlg.open) render();
    });
    reflect();
  }

  // Icône du bouton : nuage plein = connecté/sync, nuage barré = local seulement.
  function reflect() {
    const user = App.auth.current();
    btn.innerHTML = user ? '<i data-lucide="cloud"></i>' : '<i data-lucide="cloud-off"></i>';
    btn.classList.toggle('synced', !!user);
    U.icons();
  }

  function closeBtn() {
    const b = document.createElement('button');
    b.className = 'auth-close';
    b.setAttribute('aria-label', 'Fermer');
    b.innerHTML = '<i data-lucide="x"></i>';
    b.onclick = () => dlg.close();
    return b;
  }

  function render() {
    const user = App.auth.current();
    dlg.innerHTML = '';
    dlg.appendChild(closeBtn());
    dlg.appendChild(user ? connectedBox(user) : loginForm());
    U.icons();
  }

  function connectedBox(user) {
    const box = document.createElement('div');
    box.className = 'auth-box';

    const h = document.createElement('h3');
    h.textContent = 'Synchronisation active';
    const sub = document.createElement('p');
    sub.className = 'auth-sub';
    sub.textContent = user.email || '';

    const sync = document.createElement('button');
    sync.className = 'btn';
    sync.innerHTML = '<i data-lucide="refresh-cw"></i><span>Synchroniser maintenant</span>';
    sync.onclick = async () => {
      sync.disabled = true;
      sync.classList.add('loading');
      const r = await App.sync.syncNow();
      sync.disabled = false;
      sync.classList.remove('loading');
      // Ne jamais annoncer un succès sans en avoir la preuve : une erreur silencieuse
      // (serveur injoignable, projet supprimé) laissait croire que tout était à jour.
      U.toast(r && r.ok ? 'Synchronisé.' : syncError(r));
    };

    const out = document.createElement('button');
    out.className = 'btn danger';
    out.textContent = 'Se déconnecter';
    out.onclick = async () => {
      await App.auth.signOut();
      dlg.close();
    };

    box.append(h, sub, sync, out);
    return box;
  }

  function loginForm() {
    const form = document.createElement('form');
    form.className = 'auth-box';
    form.innerHTML =
      '<h3>Connexion</h3>' +
      '<p class="auth-sub">Connecte-toi pour synchroniser tes bookmarks.</p>' +
      '<input class="auth-input" type="email" name="email" placeholder="Email" autocomplete="username" required />' +
      '<input class="auth-input" type="password" name="password" placeholder="Mot de passe" autocomplete="current-password" required />' +
      '<p class="auth-err hidden"></p>' +
      '<button class="btn primary" type="submit"><span>Se connecter</span></button>';

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = form.email.value.trim();
      const password = form.password.value;
      const err = form.querySelector('.auth-err');
      const submit = form.querySelector('button[type=submit]');
      err.classList.add('hidden');
      submit.disabled = true;
      submit.classList.add('loading');
      const { error } = await App.auth.signIn(email, password);
      submit.disabled = false;
      submit.classList.remove('loading');
      if (error) {
        err.textContent = translate(error.message);
        err.classList.remove('hidden');
        return;
      }
      dlg.close();
      U.toast('Connecté.');
    });
    return form;
  }

  // Message d'échec de sync, en clair. Les données locales ne sont jamais en danger :
  // l'app est local-first, seule la copie cloud est en retard.
  function syncError(r) {
    if (!r) return 'Synchronisation impossible.';
    if (r.skipped === 'offline') return 'Hors ligne — synchronisation reportée.';
    if (r.skipped === 'busy') return 'Synchronisation déjà en cours…';
    if (r.skipped === 'inactive') return 'Non connecté — données locales uniquement.';
    const m = r.error || '';
    if (/failed to fetch|network|dns|name not resolved/i.test(m)) {
      return 'Serveur injoignable — vérifie la configuration Supabase.';
    }
    if (/jwt|token|expired/i.test(m)) return 'Session expirée — reconnecte-toi.';
    return 'Échec de synchronisation : ' + m;
  }

  function translate(msg) {
    if (/invalid login credentials/i.test(msg)) return 'Email ou mot de passe incorrect.';
    if (/email not confirmed/i.test(msg)) return 'Email non confirmé.';
    if (/network|fetch/i.test(msg)) return 'Pas de réseau — réessaie une fois en ligne.';
    return msg;
  }

  return { mount };
})();
