#!/usr/bin/env bash
# Deploie un commit de main sur le VPS. A installer une fois, a la main :
#   install -m 0755 -o root -g root deploy/deploy.sh /usr/local/sbin/poemia-deploy
# C'est la seule commande que la cle SSH de la CI peut lancer.
#
#   argument : SHA complet du commit a deployer
#
# docker-compose.yml n'est jamais mis a jour ici : il decide des droits du
# conteneur sur le serveur, donc un changement s'installe a la main.
set -euo pipefail

readonly DEPOT=https://github.com/juka-sln/Poem-ia.git
readonly APP_DIR=/opt/poemia
readonly URL=http://127.0.0.1:8097
readonly ATTENTE_DEMARRAGE_S=300
readonly JOURNAL=/var/log/poemia-deploy.log

log() { printf '%s %s\n' "$(date -u +%FT%TZ)" "$*"; }
echouer() { log "ERREUR : $*"; exit 1; }

sha="${1:-}"
[[ "$sha" =~ ^[0-9a-f]{40}$ ]] || echouer "l'argument doit etre un SHA complet"

exec 9>/run/lock/poemia-deploy.lock
flock -n 9 || echouer "un deploiement est deja en cours"

# Une coupure reseau ne doit pas arreter un deploiement a mi-chemin : le script
# continue sans son client, et le journal garde la trace.
trap '' HUP PIPE
exec > >(exec tee -p -a "$JOURNAL") 2>&1

travail="$(mktemp -d)"
trap 'rm -rf "$travail"' EXIT

git clone --quiet --single-branch --branch main "$DEPOT" "$travail/src"
git -C "$travail/src" merge-base --is-ancestor "$sha" origin/main 2>/dev/null \
  || echouer "$sha n'est pas dans main"
# Un lien symbolique pourrait faire copier un fichier du serveur par ce script.
if git -C "$travail/src" ls-tree -r "$sha" | grep -q '^120000'; then
  echouer "liens symboliques refuses"
fi
git -C "$travail/src" checkout --quiet --detach "$sha"
cmp -s "$travail/src/docker-compose.yml" "$APP_DIR/docker-compose.yml" \
  || log "ATTENTION : docker-compose.yml a change, a installer a la main"

cd "$APP_DIR"
demarrer() { docker compose up --detach --no-build --wait --wait-timeout "$ATTENTE_DEMARRAGE_S"; }
genere_un_poeme() {
  curl -fsS --max-time 90 -X POST "$URL/generate" -H 'Content-Type: application/json' \
    -d '{"prompt":"La mer au petit matin","max_new_tokens":10}' | grep -q generated_text
}

log "construction de l'image pour ${sha:0:12}"
docker build --quiet --tag poemia:candidate "$travail/src" >/dev/null

actuelle="$(docker image inspect --format '{{.Id}}' poemia:latest)"
ancienne="$(docker image inspect --format '{{.Id}}' poemia:previous 2>/dev/null || true)"
candidate="$(docker image inspect --format '{{.Id}}' poemia:candidate)"
docker tag poemia:candidate poemia:latest
docker image rm poemia:candidate >/dev/null

log "demarrage"
if ! { demarrer && genere_un_poeme; }; then
  docker compose logs --tail 40 api || true
  docker tag "$actuelle" poemia:latest
  demarrer || log "ERREUR : la version precedente ne redemarre pas"
  echouer "deploiement annule, retour a la version precedente"
fi

if [[ "$candidate" != "$actuelle" ]]; then
  docker tag "$actuelle" poemia:previous
  if [[ -n "$ancienne" && "$ancienne" != "$actuelle" && "$ancienne" != "$candidate" ]]; then
    docker image rm "$ancienne" >/dev/null || log "ancienne image conservee"
  fi
fi

# Garde les sources deployees a cote de docker-compose.yml.
for fichier in app.py requirements.txt Dockerfile .dockerignore README.md; do
  install -m 0644 "$travail/src/$fichier" "$APP_DIR/$fichier"
done
rsync --archive --delete --chown=root:root "$travail/src/static/" "$APP_DIR/static/"
log "version ${sha:0:12} en ligne"
