'use strict';

const DUREE_SORTIE_MS = 200;
const ATTENTE_POLICE_MAX_MS = 600;
const DELAI_MAX_MS = 100000;
const DELAI_MESSAGE_ATTENTE_MS = 12000;
const LONGUEUR_MAX_DEBUT = 500;
const SEUIL_COMPTEUR = 400;
const LONGUEUR_MIN_VERS = 24;

const TITRES = {
  'bienvenue': 'Poemia',
  'ecrire': 'Écrire un poème – Poemia',
  'a-propos': 'À propos – Poemia'
};

const DEBUTS = [
  'La mer au petit matin',
  'Dans la ville endormie',
  "Sous la pluie d'octobre",
  'Le vent sur la colline',
  'Quand la neige est tombée',
  'Au bout du jardin'
];

const MESSAGES = {
  422: 'Ce début ne peut pas être utilisé. Écrivez entre 1 et 500 caractères, puis réessayez.',
  429: 'Trop de demandes à la suite. Réessayez dans une minute.',
  503: 'Poemia écrit déjà pour plusieurs personnes. Réessayez dans un instant.'
};
const MESSAGE_PAR_DEFAUT = "Le poème n’a pas pu être écrit. Réessayez dans quelques minutes.";
const MESSAGE_RESEAU = 'Connexion impossible. Vérifiez votre réseau, puis réessayez.';
const MESSAGE_DELAI = 'Poemia met trop de temps à répondre. Réessayez dans un instant.';

const $ = id => document.getElementById(id);
const debut = $('debut');
const feuille = $('feuille');
const etat = $('etat');
const poeme = $('poeme');
const copier = $('copier');
const generer = $('generer');
const annuler = $('annuler');

const mouvementReduit = matchMedia('(prefers-reduced-motion: reduce)');

/* Navigation : un ecran par adresse, pour que le bouton Retour fonctionne. */
function ecranDemande() {
  const nom = location.hash.slice(1);
  return Object.hasOwn(TITRES, nom) ? nom : 'bienvenue';
}

function afficherEcran(nom) {
  for (const ecran of document.querySelectorAll('.ecran')) {
    ecran.hidden = ecran.id !== `ecran-${nom}`;
    ecran.classList.remove('sortant');
  }
  document.body.dataset.ecran = nom;
  document.title = TITRES[nom];
  animations.entrer($(`ecran-${nom}`));
}

let sortieEnCours = 0;

/* L'ecran quitte s'efface pendant que la mer rejoint deja son nouveau niveau. */
function changerEcran() {
  clearTimeout(sortieEnCours);
  const nom = ecranDemande();
  document.querySelector('.ecran:not([hidden])').classList.add('sortant');
  document.body.dataset.ecran = nom;
  sortieEnCours = setTimeout(() => {
    afficherEcran(nom);
    window.scrollTo(0, 0);
    $(`ecran-${nom}`).querySelector('h1').focus({ preventScroll: true });
  }, mouvementReduit.matches ? 0 : DUREE_SORTIE_MS);
}

function montrerFeuille() {
  feuille.scrollIntoView({ block: 'nearest', behavior: mouvementReduit.matches ? 'auto' : 'smooth' });
}

/* Le modele renvoie un texte continu : on passe a la ligne a la ponctuation. */
function mettreEnVers(texte, longueurInitiale) {
  let longueur = longueurInitiale;
  let resultat = '';
  for (const morceau of texte.split(/(\s+)/)) {
    if (/^\s+$/.test(morceau)) {
      const finDePhrase = /[.!?;:…]["»”]?$/.test(resultat);
      const finDeVers = /,$/.test(resultat) && longueur >= LONGUEUR_MIN_VERS;
      const saut = morceau.includes('\n') || finDePhrase || finDeVers;
      resultat += saut ? '\n' : ' ';
      longueur = saut ? 0 : longueur + 1;
    } else {
      resultat += morceau;
      longueur += morceau.length;
    }
  }
  resultat = resultat.trimEnd();
  // La longueur demandee coupe souvent la derniere phrase.
  return /[.!?…]["»”]?$/.test(resultat) ? resultat : `${resultat}…`;
}

function creerElement(balise, texte, classe = '') {
  return Object.assign(document.createElement(balise), { textContent: texte.replaceAll("'", '’'), className: classe });
}

function afficherPoeme(texteDebut, texteComplet) {
  const reprendDebut = texteComplet.startsWith(texteDebut);
  const suite = mettreEnVers(
    reprendDebut ? texteComplet.slice(texteDebut.length) : texteComplet,
    reprendDebut ? texteDebut.length : 0
  );
  poeme.replaceChildren(...suite.split('\n').map(vers => creerElement('span', vers, 'ligne')));
  if (reprendDebut) poeme.firstChild.prepend(creerElement('strong', texteDebut));
  poeme.hidden = false;
}

function changerEtat(nom, message) {
  feuille.dataset.etat = nom;
  etat.textContent = message;
}

function occuper(occupe) {
  generer.disabled = occupe;
  $('generer-texte').textContent = occupe ? 'Poemia écrit…' : 'Envoyer';
  feuille.setAttribute('aria-busy', String(occupe));
  annuler.hidden = !occupe;
  document.body.toggleAttribute('data-occupe', occupe);
  animations.occuper(occupe);
}

function signalerDebutVide(vide) {
  $('erreur-debut').hidden = !vide;
  debut.setAttribute('aria-invalid', String(vide));
}

function actualiserSaisie() {
  if (debut.value.trim()) signalerDebutVide(false);
  const compteur = $('compteur');
  compteur.hidden = debut.value.length < SEUIL_COMPTEUR;
  compteur.textContent = `${debut.value.length} caractères sur ${LONGUEUR_MAX_DEBUT}`;
}

let demande = null;

async function demanderPoeme(texteDebut, longueur, signal) {
  const reponse = await fetch('/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: texteDebut, max_new_tokens: longueur }),
    signal
  });
  if (!reponse.ok) return { erreur: MESSAGES[reponse.status] || MESSAGE_PAR_DEFAUT };
  const { generated_text: texte } = await reponse.json();
  return typeof texte === 'string' ? { texte } : { erreur: MESSAGE_PAR_DEFAUT };
}

function messageException(e) {
  if (e.name === 'TimeoutError') return MESSAGE_DELAI;
  return e instanceof TypeError ? MESSAGE_RESEAU : MESSAGE_PAR_DEFAUT;
}

async function ecrire(evenement) {
  evenement.preventDefault();
  if (demande) return;
  const texteDebut = debut.value.trim();
  if (!texteDebut) {
    signalerDebutVide(true);
    animations.refuser(debut);
    debut.focus();
    return;
  }

  demande = new AbortController();
  const delai = setTimeout(() => demande.abort(new DOMException('', 'TimeoutError')), DELAI_MAX_MS);
  const patience = setTimeout(
    () => changerEtat('attente', "C’est plus long que d’habitude : Poemia écrit un seul poème à la fois."),
    DELAI_MESSAGE_ATTENTE_MS
  );
  animations.envoyer(generer.querySelector('.icone'), feuille);
  occuper(true);
  copier.disabled = true;
  changerEtat('attente', 'Poemia cherche la suite…');
  montrerFeuille();

  try {
    const longueur = Number(document.querySelector('input[name="longueur"]:checked').value);
    const { texte, erreur } = await demanderPoeme(texteDebut, longueur, demande.signal);
    if (erreur) {
      changerEtat('erreur', erreur);
      animations.refuser(etat.parentElement);
    } else {
      afficherPoeme(texteDebut, texte);
      copier.hidden = false;
      animations.afficherVers(poeme.children, copier);
      libellerCopie('Copier le poème', 'copier');
      changerEtat('pret', 'Voici votre poème. Relancez pour une autre suite.');
    }
  } catch (e) {
    if (e.name === 'AbortError') {
      changerEtat('vide', "Écriture annulée. Votre début est toujours là.");
    } else {
      console.error(e);
      changerEtat('erreur', messageException(e));
      animations.refuser(etat.parentElement);
    }
  } finally {
    clearTimeout(delai);
    clearTimeout(patience);
    copier.disabled = false;
    demande = null;
    occuper(false);
    montrerFeuille();
  }
}

function libellerCopie(texte, icone) {
  $('copier-texte').textContent = texte;
  copier.querySelector('use').setAttribute('href', `#i-${icone}`);
}

async function copierPoeme() {
  try {
    await navigator.clipboard.writeText([...poeme.children].map(ligne => ligne.textContent).join('\n'));
    libellerCopie('Poème copié', 'coche');
    animations.confirmer(copier.querySelector('.icone'));
  } catch {
    libellerCopie('Copie bloquée : sélectionnez le texte', 'alerte');
  }
}

function proposerDebut() {
  const autres = DEBUTS.filter(d => d !== debut.value.trim());
  debut.value = autres[Math.floor(Math.random() * autres.length)];
  actualiserSaisie();
  animations.lancerDe($('idee').querySelector('.icone'));
}

$('ecriture').addEventListener('submit', ecrire);
$('idee').addEventListener('click', proposerDebut);
annuler.addEventListener('click', () => demande?.abort());
copier.addEventListener('click', copierPoeme);
debut.addEventListener('input', actualiserSaisie);
debut.addEventListener('keydown', e => {
  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') $('ecriture').requestSubmit();
});

/* Attendre les polices evite un decalage du texte pendant l'animation, mais pas longtemps. */
async function demarrer() {
  await Promise.race([
    Promise.all(['Oblata Display', 'Archivo'].map(police => document.fonts.load(`1em "${police}"`))).catch(() => {}),
    new Promise(suite => setTimeout(suite, ATTENTE_POLICE_MAX_MS))
  ]);
  delete document.body.dataset.chargement;
  animations.demarrer();
  afficherEcran(ecranDemande());
  window.addEventListener('hashchange', changerEcran);
}

demarrer();
