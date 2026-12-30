'use strict';

/* Toutes les animations GSAP. Aucune n'est necessaire au fonctionnement : sans
   GSAP, ou si l'appareil demande moins de mouvement, chaque fonction ne fait rien. */
const animations = (() => {
  const mouvementReduit = matchMedia('(prefers-reduced-motion: reduce)');
  const possible = () => Boolean(window.gsap) && !mouvementReduit.matches;
  const AU_REPOS = 1;
  const PENDANT_UNE_GENERATION = 4;

  let houle = null;
  let entree = null;

  function demarrer() {
    if (!possible()) return;
    houle = gsap.fromTo('.vagues', { x: -45 }, { x: 45, duration: 9, ease: 'sine.inOut', repeat: -1, yoyo: true });
    gsap.from('.vagues', { y: 140, duration: 1.6, ease: 'power3.out' });
  }

  /* Les lettres du titre remontent comme a la surface de l'eau. */
  function entrerBienvenue(ecran, chronologie) {
    const titre = SplitText.create(ecran.querySelector('h1'), { type: 'words,chars' });
    chronologie
      .from(titre.chars, { yPercent: 70, opacity: 0, duration: .9, ease: 'power3.out', stagger: .028 })
      .from(ecran.querySelector('.chapeau'), { y: 18, opacity: 0, duration: .7, ease: 'power2.out' }, '-=.55')
      .from(ecran.querySelector('.actions'), { y: 40, opacity: 0, duration: .7, ease: 'power3.out', clearProps: 'transform,opacity' }, '-=.45')
      .add(() => titre.revert());
  }

  function entrerContenu(ecran, chronologie) {
    const blocs = ecran.querySelectorAll('.saisie > *, .feuille, .texte > *');
    chronologie
      .from(blocs, { y: 20, opacity: 0, duration: .55, ease: 'power2.out', stagger: .05, clearProps: 'transform,opacity' })
      .from(ecran.querySelector('.actions'), { y: 30, opacity: 0, duration: .5, ease: 'power2.out', clearProps: 'transform,opacity' }, .15);
  }

  function entrer(ecran) {
    entree?.progress(1);
    if (!possible()) return;
    entree = gsap.timeline();
    if (ecran.id === 'ecran-bienvenue') entrerBienvenue(ecran, entree);
    else entrerContenu(ecran, entree);
  }

  function occuper(occupe) {
    if (houle) gsap.to(houle, { timeScale: occupe ? PENDANT_UNE_GENERATION : AU_REPOS, duration: 1, overwrite: true });
  }

  /* L'avion quitte le bouton et vole vers l'endroit ou le poeme va s'ecrire. */
  function envoyer(icone, destination) {
    if (!possible()) return;
    const depart = icone.getBoundingClientRect();
    const arrivee = destination.getBoundingClientRect();
    if (!depart.width) return;
    const avion = icone.cloneNode(true);
    avion.classList.add('avion');
    Object.assign(avion.style, { left: `${depart.left}px`, top: `${depart.top}px` });
    document.body.append(avion);
    const hauteur = Math.min(arrivee.top, innerHeight * .7) - depart.top;
    // Deux courbes differentes en x et en y donnent une trajectoire en arc.
    gsap.timeline({ onComplete: () => avion.remove() })
      .to(avion, { x: Math.max(arrivee.left - depart.left, 90), duration: .9, ease: 'power1.in' }, 0)
      .to(avion, { y: hauteur, duration: .9, ease: 'power2.out' }, 0)
      .to(avion, { scale: 1.7, duration: .45, yoyo: true, repeat: 1, ease: 'sine.inOut' }, 0)
      // Jaune sur la mer, puis couleur du texte pour rester visible sur le ciel.
      .to(avion, { color: getComputedStyle(document.body).color, duration: .2 }, .1)
      .to(avion, { opacity: 0, duration: .25 }, .65);
  }

  function afficherVers(lignes, bouton) {
    if (!possible()) return;
    gsap.timeline()
      .from(lignes, { y: 22, opacity: 0, duration: .8, ease: 'power3.out', stagger: .13, clearProps: 'transform,opacity' })
      .from(bouton, { opacity: 0, duration: .4, clearProps: 'opacity' }, '-=.4');
  }

  function lancerDe(icone) {
    if (possible()) gsap.fromTo(icone, { rotation: 0 }, { rotation: 360, duration: .7, ease: 'back.out(1.6)', overwrite: true });
  }

  function confirmer(icone) {
    if (possible()) gsap.fromTo(icone, { scale: .4 }, { scale: 1, duration: .5, ease: 'back.out(2.5)', overwrite: true });
  }

  function refuser(element) {
    if (possible()) gsap.fromTo(element, { x: 0 }, { keyframes: { x: [0, -7, 6, -4, 2, 0] }, duration: .45, ease: 'none', overwrite: true });
  }

  return { demarrer, entrer, occuper, envoyer, afficherVers, lancerDe, confirmer, refuser };
})();
