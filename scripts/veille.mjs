// Collecte de la veille à partir de flux RSS/Atom publiés par les sites eux-mêmes.
// Aucune page web n'est aspirée : on lit seulement les flux prévus pour ça.
// Lancer à la main : node scripts/veille.mjs   (Node 20 ou plus, sans dépendance)
import { readFile, writeFile } from 'node:fs/promises';

const FICHIER = new URL('../data/veille.json', import.meta.url);
const MAX_ARTICLES = 60;
const MAX_PAR_SOURCE = 12;
const MAX_JOURS = 120;

// iaSeule: true = flux déjà spécialisé (droit, sécurité) : il suffit que le titre parle d'IA
const SOURCES = [
  { nom: 'Le Monde Informatique (IA)', url: 'https://www.lemondeinformatique.fr/flux-rss/thematique/intelligence-artificielle/rss.xml' },
  { nom: 'Le Monde Informatique (dév.)', url: 'https://www.lemondeinformatique.fr/flux-rss/thematique/developpement/rss.xml' },
  { nom: 'Developpez.com (IA)', url: 'https://intelligence-artificielle.developpez.com/index/rss' },
  { nom: 'Developpez.com (Web)', url: 'https://web.developpez.com/index/rss' },
  { nom: 'Next', url: 'https://next.ink/feed/' },
  { nom: 'CNIL', url: 'https://www.cnil.fr/fr/rss.xml', theme: 'reglementation', iaSeule: true },
  { nom: 'The Hacker News', url: 'https://feeds.feedburner.com/TheHackersNews', langue: 'en', theme: 'risque', iaSeule: true },
  { nom: 'GitHub Copilot (changelog)', url: 'https://github.blog/changelog/label/copilot/feed/', langue: 'en' },
  { nom: 'GitHub Blog (IA)', url: 'https://github.blog/ai-and-ml/feed/', langue: 'en' },
];

// \b ne connaît pas les accents : on compare sur du texte sans accents, en minuscules
const IA = /\b(ia|ai|llm|gpt|chatgpt|copilot|claude|gemini|mistral|openai|anthropic|codex|cursor|agents?|agentique|agentic|intelligence artificielle|machine learning)\b/;
const DEV = /\b(code|coder|codage|coding|codex|copilot|cursor|developpeu(r|se|rs|ses)|developpement (web|logiciel|d'app\w*|d'agents?)|developers?|software|programmation|programming|github|gitlab|ide|sdk|mcp|open source|javascript|typescript|python|java|kotlin|php|bugs?|pull requests?)\b/;
// Le premier thème reconnu dans le titre gagne ; sinon l'article va dans « Actualités »
const THEMES = [
  ['reglementation', /\b(ai act|rgpd|cnil|reglement\w*|loi|directive|juridique|justice|tribunal|proces|copyright|droits? d'auteur|amende|commission europeenne|conformite|souverain\w*)\b/],
  ['risque', /\b(failles?|vulnerabilit\w*|securite|cybersecurite|security|attaques?|attack\w*|malware|malveillant\w*|piratage|pirates?|fuites?|injections?|cve|risques?|backdoor|phishing)\b/],
  ['etude', /\b(etudes?|sondage|enquete|rapport|selon une|survey|research|chercheurs?|benchmark|barometre|etat de l'ia)\b/],
  ['outil', /\b(copilot|codex|cursor|claude|visual studio|vs code|xcode|sdk|mcp|framework\w*|librairie|bibliotheque|agents?|ide|cli|github|spring|python|java|kotlin|javascript|typescript)\b/],
];

const sansAccents = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/’/g, "'").toLowerCase();

const ENTITES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', rsquo: '’', lsquo: '‘', laquo: '«', raquo: '»', ldquo: '“', rdquo: '”', ndash: '–', mdash: '—', eacute: 'é', egrave: 'è', ecirc: 'ê', agrave: 'à', acirc: 'â', ccedil: 'ç', ocirc: 'ô', ucirc: 'û', ugrave: 'ù', icirc: 'î', euml: 'ë', iuml: 'ï', Eacute: 'É', Agrave: 'À', euro: '€', oelig: 'œ' };
function decoder(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (tout, e) => {
    if (e[0] !== '#') return ENTITES[e] ?? tout;
    const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
  });
}
function texte(s = '') {
  // Plusieurs passages : le HTML des flux est souvent échappé dans le XML
  const brut = decoder(s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1'));
  return decoder(decoder(brut.replace(/<[^>]*>/g, ' '))).replace(/\s+/g, ' ').trim();
}
function balise(bloc, ...noms) {
  for (const n of noms) {
    const m = bloc.match(new RegExp(`<${n}(?:\\s[^>]*)?>([\\s\\S]*?)</${n}>`, 'i'));
    if (m) return m[1];
  }
  return '';
}
function lien(bloc) {
  const atom = [...bloc.matchAll(/<link\b([^>]*)\/?>/gi)].map((m) => m[1])
    .filter((a) => /href=/.test(a) && !/rel=["'](?!alternate)/.test(a))[0];
  const brut = atom ? decoder(atom.match(/href=["']([^"']+)/)[1]) : texte(balise(bloc, 'link'));
  try {
    const u = new URL(brut);
    if (!/^https?:$/.test(u.protocol)) return '';
    for (const p of [...u.searchParams.keys()]) if (/^utm_/.test(p)) u.searchParams.delete(p);
    return u.href;
  } catch { return ''; }
}
function couper(s, n) {
  if (s.length <= n) return s;
  return s.slice(0, s.lastIndexOf(' ', n)).replace(/[\s,;:.]+$/, '') + '…';
}

async function lire(source) {
  const r = await fetch(source.url, {
    headers: { 'User-Agent': 'veille-rss/1.0', Accept: 'application/rss+xml, application/atom+xml, application/xml' },
    signal: AbortSignal.timeout(20000),
  });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const octets = new Uint8Array(await r.arrayBuffer());
  const debut = new TextDecoder('latin1').decode(octets.slice(0, 200));
  const charset = debut.match(/encoding=["']([\w-]+)/i)?.[1]
    ?? r.headers.get('content-type')?.match(/charset=([\w-]+)/i)?.[1] ?? 'utf-8';
  const xml = new TextDecoder(charset).decode(octets);
  const blocs = xml.match(/<(item|entry)\b[\s\S]*?<\/\1>/gi) ?? [];
  if (!blocs.length) throw new Error('flux vide ou illisible');

  return blocs.map((b) => {
    const titre = texte(balise(b, 'title'));
    let resume = texte(balise(b, 'description', 'summary', 'content'))
      .replace(/\s*(The post .* appeared first on .*|\(?lire la suite\)?.*)$/i, '');
    if (resume.startsWith(titre)) resume = resume.slice(titre.length).replace(/^[\s.:–-]+/, '');
    const date = new Date(texte(balise(b, 'pubDate', 'published', 'updated', 'dc:date')));
    const t = sansAccents(titre + ' ' + resume);
    const garder = source.iaSeule ? IA.test(sansAccents(titre)) : IA.test(t) && DEV.test(t);
    if (!garder || !titre || !lien(b) || isNaN(date)) return null;
    return {
      titre, lien: lien(b), source: source.nom, langue: source.langue ?? 'fr',
      date: date.toISOString(),
      theme: source.theme ?? THEMES.find(([, re]) => re.test(sansAccents(titre)))?.[0] ?? 'actu',
      extrait: couper(resume, 180),
    };
  }).filter(Boolean);
}

const ancien = await readFile(FICHIER, 'utf8').then(JSON.parse).catch((e) => {
  if (e.code === 'ENOENT') return { articles: [] };
  throw e; // fichier abîmé : on s'arrête plutôt que d'effacer l'historique
});

const resultats = await Promise.allSettled(SOURCES.map(lire));
const nouveaux = [];
resultats.forEach((r, i) => {
  if (r.status === 'fulfilled') {
    nouveaux.push(...r.value);
    console.log(`ok     ${SOURCES[i].nom} : ${r.value.length} article(s) retenu(s)`);
  } else console.log(`ÉCHEC  ${SOURCES[i].nom} : ${r.reason.message}`);
});
if (resultats.every((r) => r.status === 'rejected')) {
  console.error('Aucun flux lisible : ancienne veille conservée.');
  process.exit(1);
}

const limite = Date.now() - MAX_JOURS * 864e5;
const liens = new Set(), titres = new Set(), parSource = {};
const articles = [...nouveaux, ...ancien.articles]
  .filter((a) => Date.parse(a.date) > limite && Date.parse(a.date) < Date.now() + 864e5)
  .sort((a, b) => b.date.localeCompare(a.date))
  .filter((a) => {
    const t = sansAccents(a.titre);
    if (liens.has(a.lien) || titres.has(t)) return false;
    liens.add(a.lien); titres.add(t);
    parSource[a.source] = (parSource[a.source] ?? 0) + 1;
    return parSource[a.source] <= MAX_PAR_SOURCE;
  })
  .slice(0, MAX_ARTICLES);

await writeFile(FICHIER, JSON.stringify({
  maj: new Date().toISOString(),
  sources: SOURCES.map((s, i) => ({ nom: s.nom, ok: resultats[i].status === 'fulfilled' })),
  articles,
}, null, 1) + '\n');
console.log(`${articles.length} articles enregistrés.`);
