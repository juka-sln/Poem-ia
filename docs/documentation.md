# Documentation de Poemia

Poemia génère des poèmes en français à partir d'un début de texte. Une API FastAPI
sert le modèle public [`LeVraiRon/POMY`](https://huggingface.co/LeVraiRon/POMY), un
GPT-2 affiné sur de la poésie. Elle tourne dans Docker sur un VPS.

Relevés effectués le 29 décembre 2026.

- [Architecture](#architecture)
- [Dépôt](#dépôt)
- [Interface](#interface)
- [API](#api)
- [Configuration](#configuration)
- [Installation sur un serveur](#installation-sur-un-serveur)
- [Exploitation](#exploitation)
- [Dépannage](#dépannage)
- [Choix techniques](#choix-techniques)
- [Vérifications effectuées](#vérifications-effectuées)
- [Limites connues](#limites-connues)
- [Livrables du cours](#livrables-du-cours)

## Architecture

![Architecture de Poemia](architecture.png)

Parcours d'une demande :

1. Le visiteur ouvre la page. Cloudflare reçoit la requête HTTPS et la transmet au VPS.
2. nginx applique les limites de débit et relaie vers `127.0.0.1:8097`.
3. Le conteneur vérifie la demande, attend son tour, puis génère le poème sur le processeur.
4. Le poème revient au visiteur en JSON.

Le modèle est téléchargé depuis Hugging Face au démarrage du conteneur, dans un
`tmpfs`. Il reste en mémoire et n'est jamais écrit sur le disque du serveur.

## Dépôt

| Chemin | Rôle |
|---|---|
| `app.py` | API, chargement du modèle, envoi des pages |
| `static/` | Interface : page, styles, script, page introuvable, polices |
| `requirements.txt` | Dépendances de production, avec PyTorch pour processeur |
| `requirements-dev.txt` | Dépendances de test |
| `Dockerfile` | Image, exécutée par un utilisateur non root |
| `docker-compose.yml` | Déploiement sur le VPS, limites et healthcheck |
| `deploy/nginx-poemia.conf` | Modèle de vhost nginx, avec un domaine d'exemple |
| `.github/workflows/ci-cd.yml` | Tests, image Docker, envoi vers un Space |
| `tests/test_api.py` | 16 tests de l'API et de l'interface |
| `scripts/empreinte.py` | Mesure de la mémoire utilisée |
| `docs/architecture.svg`, `.png` | Schéma du pipeline : source et export |

## Interface

Chaque écran a sa propre adresse : le bouton Retour du navigateur fonctionne.

| Écran | Adresse | Rôle |
|---|---|---|
| Bienvenue | `#bienvenue` | Message d'accueil et bouton « Start » |
| Écriture | `#ecrire` | Début, longueur, poème, copie |
| À propos | `#a-propos` | Projet, confidentialité, contact ; lien depuis l'écriture |

- La mer, faite de vers générés par le modèle, descend quand on passe à l'écriture et
  s'agite pendant une génération. Elle porte le bouton principal.
- Les animations utilisent GSAP et SplitText 3.15, servis depuis `static/vendor/`. Elles
  sont réunies dans `static/animations.js` : titre qui émerge lettre par lettre, houle,
  avion en papier à l'envoi, vers qui montent un par un. Sans GSAP, l'interface reste
  utilisable.
- « Envoyer » lance la génération. Pendant l'attente : roue dans le bouton, lignes
  animées à la place du poème et bouton « Annuler ». Si un poème est déjà affiché, il
  reste visible, estompé.
- Le poème passe à la ligne à la ponctuation : le modèle renvoie un texte continu.
- Longueurs proposées : 40 (par défaut), 70 et 150 tokens.
- Une icône accompagne chaque action, toujours avec son texte. Elles sont dessinées dans
  `index.html` (`<symbol>`), sans bibliothèque externe.
- Thème clair ou sombre selon l'appareil ; animations coupées si l'appareil le demande.
- Polices Oblata Display et Archivo, servies par Poemia. Leur licence libre (SIL OFL)
  est jointe dans `static/fonts/`.

## API

### `GET /health`

Répond `{"status": "ok"}`. Le modèle est chargé avant l'ouverture du port : une
réponse signifie donc que le modèle est prêt.

### `GET /`

Interface web. Une adresse inconnue affiche une page lisible dans un navigateur, et du
JSON pour les autres clients. Les fichiers de l'interface sont sous `/static/`.

### `POST /generate`

| Champ | Type | Obligatoire | Bornes |
|---|---|---|---|
| `prompt` | texte | oui | 1 à 500 caractères |
| `max_new_tokens` | entier | non, 70 par défaut | 1 à 300 |

```bash
curl -X POST http://localhost:8097/generate \
  -H 'Content-Type: application/json' \
  -d '{"prompt": "La mer au petit matin", "max_new_tokens": 70}'
```

La réponse contient le début fourni, suivi du texte généré :

```json
{"generated_text": "La mer au petit matin ..."}
```

| Code | Cause | Que faire |
|---|---|---|
| `200` | Poème généré | |
| `422` | Champ absent ou hors bornes | Corriger la demande |
| `429` | Plus de 20 demandes par minute (nginx) | Attendre une minute |
| `503` | Plus de 45 s d'attente dans la file | Réessayer |

L'API n'a pas d'authentification et accepte les appels depuis tout site (CORS `*`).
Le tirage est aléatoire : un même début donne des poèmes différents.

## Configuration

| Variable | Défaut | Valeur sur le VPS | Rôle |
|---|---|---|---|
| `MODEL_DTYPE` | `bfloat16` | `float32` | Précision des poids |
| `TORCH_THREADS` | `2` | `2` | Threads de calcul |
| `PORT` | `7860` | `7860` | Port dans le conteneur |
| `HF_HUB_DISABLE_XET` | | `1` | Évite un second cache en mémoire |

Aucun secret n'est nécessaire pour faire tourner l'application : le modèle est public.

## Installation sur un serveur

Prérequis : Docker avec Compose, nginx, un domaine et son certificat, environ
1,5 Go de mémoire libre, un accès sortant vers Hugging Face.

1. Copier `app.py`, `static/`, `requirements.txt`, `Dockerfile`, `.dockerignore` et
   `docker-compose.yml` dans `/opt/poemia`.
2. Démarrer, puis attendre l'état `healthy` :

   ```bash
   cd /opt/poemia
   docker compose up -d --build
   docker compose ps
   curl http://127.0.0.1:8097/health
   ```

3. Copier `deploy/nginx-poemia.conf` dans `/etc/nginx/sites-available/`. Remplacer le
   domaine et les chemins du certificat, puis créer le lien dans `sites-enabled`.
4. Vérifier que le serveur possède les deux éléments que ce vhost utilise sans les
   définir : la zone `ddos_perip` et `snippets/cloudflare-real-ip.conf`. À défaut,
   les créer ou retirer les lignes correspondantes.
5. Tester avant de recharger :

   ```bash
   nginx -t && systemctl reload nginx
   ```

Le domaine réel ne doit pas être écrit dans le dépôt, qui est public.

Le certificat vient de Let's Encrypt (`certbot certonly --webroot`) et se renouvelle seul.
L'ancien domaine redirige vers le nouveau.

## Exploitation

Commandes à lancer depuis `/opt/poemia` :

| Besoin | Commande |
|---|---|
| État | `docker compose ps` |
| Journaux | `docker compose logs --tail 100 api` |
| Mémoire et processeur | `docker stats --no-stream poemia-api-1` |
| Redémarrer | `docker compose restart api` |
| Arrêter | `docker compose down` |

Un redémarrage télécharge de nouveau le modèle et interrompt le service pendant ce
temps. Vérifier d'abord que Hugging Face est joignable.

### Mettre à jour

Le déploiement sur le VPS est manuel : la CI n'y touche pas.

```bash
docker tag poemia:latest poemia:previous
rm -rf /opt/poemia.previous && cp -a /opt/poemia /opt/poemia.previous
# copier les fichiers modifiés dans /opt/poemia
docker compose up -d --build
curl http://127.0.0.1:8097/health
```

### Revenir en arrière

```bash
docker tag poemia:previous poemia:latest
docker compose up -d --no-build
```

Remettre aussi les fichiers de `/opt/poemia.previous` dans `/opt/poemia`, sinon la prochaine
construction reprendra la version fautive.

## Dépannage

| Symptôme | Cause probable | Action |
|---|---|---|
| Erreur 525 de Cloudflare | Vhost ou certificat absent | Vérifier le lien dans `sites-enabled`, puis `nginx -t` |
| Erreur 502 | Conteneur arrêté ou en cours de démarrage | `docker compose ps`, puis les journaux |
| Redémarrages en boucle | Hugging Face injoignable, ou mémoire dépassée | Lire les journaux ; `docker inspect -f '{{.State.OOMKilled}}' poemia-api-1` |
| `503` fréquents | Trop de demandes simultanées | Réduire la longueur demandée |
| Génération trois fois plus lente | `bfloat16` émulé par le processeur | Vérifier `MODEL_DTYPE=float32` |
| État `unhealthy` | Application bloquée | Redémarrer : Docker ne le fait pas pour cet état |

## Choix techniques

| Choix | Raison |
|---|---|
| VPS plutôt que Space Docker | Les Spaces Docker exigent une offre payante ; `teamya/Poemia` est en pause |
| Modèle en mémoire seulement | Le modèle reste publié sur Hugging Face, sans copie sur le disque du serveur |
| `float32` sur le VPS | 3,9 s pour 70 tokens, contre 11,5 s en `bfloat16` |
| Une génération à la fois | Une génération utilise déjà les deux cœurs alloués |
| 2 cœurs, 1,5 Go, sans swap | Protège les autres applications du serveur |
| Port ouvert sur `127.0.0.1` | L'API n'est joignable de l'extérieur que par nginx |
| Droits du conteneur réduits | `cap_drop: ALL`, `no-new-privileges`, utilisateur non root |

La décomposition de la mémoire figure dans le [README](../README.md#empreinte-memoire).

## Vérifications effectuées

| Vérification | Résultat |
|---|---|
| Tests `pytest`, dans l'image déployée | 16 sur 16 réussis |
| Parcours complet dans Chrome, sur le site en ligne | Réussi en 5 formats, de 320 à 1440 px, clair et sombre |
| Saisie vide, annulation, hors ligne, service occupé | Message clair à chaque fois |
| Page publique et `/health` | `200`, et HTTP redirigé vers HTTPS |
| Génération de 70 tokens dans le conteneur | 3,9 s |
| Génération de 300 tokens dans le conteneur | 16,3 s |
| Génération par l'adresse publique | 2,9 à 6,1 s |
| 4 demandes simultanées | Toutes réussies, en 3,9 / 7,7 / 11,8 / 15,4 s |
| 16 demandes d'affilée | 11 transmises à l'API, 5 refusées (`429`) |
| Texte vide, longueur de 99999 | `422` |
| Mémoire du conteneur | Environ 800 Mio sur 1,46 Gio |
| Poids du modèle sur le disque | Aucun |
| 8 autres sites du serveur | Répondent normalement |

## Limites connues

- Le modèle passe parfois à l'anglais en cours de poème. Rester à 70 tokens ou moins
  réduit le problème ; le corriger demande un nouvel entraînement.
- Le service ne redémarre pas si Hugging Face est injoignable.
- La version du modèle n'est pas figée : un redémarrage prend la dernière publiée.
- Les versions de `requirements.txt` ne sont pas figées : une reconstruction peut
  installer des bibliothèques plus récentes.
- La dérive des données n'est pas mesurée et aucune alerte n'est envoyée en cas de panne.
- L'origine du corpus et la licence du modèle ne sont pas documentées.
- Si le secret `HF_TOKEN` est ajouté alors que le Space est en pause, le job `deploy`
  attend 20 minutes puis échoue : il ne reconnaît pas l'état `PAUSED`.

## Livrables du cours

| Livrable | État |
|---|---|
| Capture du pipeline | Terminé : [`architecture.png`](architecture.png) |
| Dépôt avec le code et l'API | Terminé : <https://github.com/juka-sln/Poem-ia> |
| Déploiement en ligne | Terminé sur le VPS, adresse communiquée sur demande |
| Lien d'un Space Hugging Face | À faire : un Space statique, gratuit, qui appelle l'API du VPS |

Le code d'un Space statique est public : l'adresse de l'API y serait visible.
