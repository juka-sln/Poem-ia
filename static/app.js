'use strict';

const DUREE_SORTIE_MS = 200;
const ATTENTE_POLICE_MAX_MS = 600;

const TITRES = {
  'bienvenue': 'Poemia',
  'ecrire': 'Écrire un poème – Poemia',
  'a-propos': 'À propos – Poemia'
};

const $ = id => document.getElementById(id);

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
