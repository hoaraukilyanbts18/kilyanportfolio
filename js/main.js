// Menu mobile, commun à toutes les pages
(function () {
  var bouton = document.getElementById('navToggle');
  var menu = document.getElementById('siteNav');
  if (!bouton || !menu) return;

  function basculer(ouvert) {
    menu.classList.toggle('is-open', ouvert);
    bouton.setAttribute('aria-expanded', String(ouvert));
    bouton.setAttribute('aria-label', ouvert ? 'Fermer le menu' : 'Ouvrir le menu');
  }

  bouton.addEventListener('click', function () {
    basculer(!menu.classList.contains('is-open'));
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && menu.classList.contains('is-open')) {
      basculer(false);
      bouton.focus();
    }
  });
})();
