(function () {
  var THEMES = { outil: 'Outils', risque: 'Risques', reglementation: 'Réglementation', etude: 'Études', actu: 'Actualités' };
  var LOT = 12;
  var $ = function (id) { return document.getElementById(id); };
  var articles = [], theme = 'tous', visibles = LOT;

  function el(nom, classe, texte) {
    var e = document.createElement(nom);
    if (classe) e.className = classe;
    if (texte) e.textContent = texte; // jamais innerHTML : le texte vient d'autres sites
    return e;
  }
  function dateFr(iso) {
    return new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
  }
  function simple(s) {
    return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  }
  function json(url) {
    return fetch(url, { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }

  function carte(a) {
    var c = el('article', 'card');
    var haut = el('div', 'card-top');
    haut.append(el('span', 'dot-tag tag-' + a.theme, THEMES[a.theme]), el('time', 'card-date', dateFr(a.date)));
    var h = el('h3'), l = el('a', '', a.titre);
    l.href = a.lien; l.target = '_blank'; l.rel = 'noopener';
    if (a.langue !== 'fr') l.lang = a.langue;
    h.append(l);
    c.append(haut, h);
    if (a.extrait) {
      var p = el('p', '', a.extrait);
      if (a.langue !== 'fr') p.lang = a.langue;
      c.append(p);
    }
    c.append(el('span', 'card-source', a.source + (a.langue === 'en' ? ' · en anglais' : '')));
    return c;
  }

  function afficher() {
    var q = simple($('recherche').value.trim());
    var liste = articles.filter(function (a) {
      return (theme === 'tous' || a.theme === theme) &&
        (!q || simple(a.titre + ' ' + a.extrait + ' ' + a.source).indexOf(q) !== -1);
    });
    $('grille').replaceChildren.apply($('grille'), liste.slice(0, visibles).map(carte));
    $('etat').textContent = liste.length
      ? liste.length + (liste.length > 1 ? ' articles' : ' article')
      : 'Aucun article ne correspond. Essaie un autre thème ou un autre mot.';
    $('plus').hidden = liste.length <= visibles;
  }

  function filtres() {
    Object.keys(THEMES).filter(function (t) {
      return articles.some(function (a) { return a.theme === t; });
    }).concat('tous').sort(function (a, b) { return (b === 'tous') - (a === 'tous'); })
      .forEach(function (t) {
        var b = el('button', 'filter-btn' + (t === theme ? ' is-active' : ''), t === 'tous' ? 'Tous' : THEMES[t]);
        b.type = 'button';
        b.setAttribute('aria-pressed', String(t === theme));
        b.onclick = function () {
          theme = t; visibles = LOT;
          $('filtres').querySelectorAll('button').forEach(function (x) {
            x.classList.toggle('is-active', x === b);
            x.setAttribute('aria-pressed', String(x === b));
          });
          afficher();
        };
        $('filtres').append(b);
      });
  }

  json('data/veille.json').then(function (d) {
    articles = d.articles;
    $('maj').textContent = 'Dernière collecte : ' + dateFr(d.maj);
    $('sources').textContent = d.sources.map(function (s) { return s.nom; }).join(', ');
    filtres();
    $('recherche').oninput = function () { visibles = LOT; afficher(); };
    $('plus').onclick = function () { visibles += LOT; afficher(); };
    $('barre').hidden = false;
    afficher();
  }).catch(function () {
    $('etat').textContent = 'La veille n’a pas pu être chargée. Recharge la page pour réessayer.';
  });

  // La section reste cachée tant que data/analyses.json est vide
  json('data/analyses.json').then(function (liste) {
    if (!liste.length) return;
    liste.forEach(function (a) {
      var bloc = el('article', 'analyse');
      bloc.append(el('h3', '', a.titre), el('p', 'card-date', dateFr(a.date)));
      a.texte.split('\n\n').forEach(function (p) { bloc.append(el('p', '', p)); });
      $('analyses').append(bloc);
    });
    $('bloc-analyses').hidden = false;
  }).catch(function (e) { console.error('analyses.json illisible', e); });
})();
