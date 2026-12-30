#!/bin/zsh
# Génère l'installeur Windows (NSIS, x64) depuis un Mac ou un Linux, dans Docker.
#
#   apps/desktop/scripts/windows/build.sh            # build
#   apps/desktop/scripts/windows/build.sh --shell    # ouvre un shell dans l'environnement (dépannage)
#   apps/desktop/scripts/windows/build.sh --purger   # supprime les caches (volumes Docker)
#
# Le dépôt est exporté tel que commité (git archive) dans un volume Docker,
# puis complété des modifications en cours et des fichiers pas encore suivis :
# tout se passe sur un système de fichiers Linux natif (pas de montage macOS,
# lent et incompatible avec les liens physiques de pnpm). Les caches cargo,
# xwin (SDK Windows) et pnpm sont conservés entre deux builds.
# Résultat : apps/desktop/dist-windows/QuincaPro_<version>_x64-setup.exe
set -euo pipefail

RACINE="$(cd "$(dirname "$0")/../../../.." && pwd)"
IMAGE="quinca-pro/windows-builder:1"
SORTIE="$RACINE/apps/desktop/dist-windows"
VOLUMES=(
  -v quinca-work:/work
  -v quinca-cargo-registry:/usr/local/cargo/registry
  -v quinca-cargo-git:/usr/local/cargo/git
  -v quinca-xwin-cache:/root/.cache/cargo-xwin
  -v quinca-pnpm-store:/root/.local/share/pnpm/store
  -v quinca-target-windows:/work/apps/desktop/src-tauri/target
)

if [[ "${1:-}" == "--purger" ]]; then
  docker volume rm -f quinca-work quinca-cargo-registry quinca-cargo-git quinca-xwin-cache quinca-pnpm-store quinca-target-windows
  exit 0
fi

docker build -t "$IMAGE" "$RACINE/apps/desktop/scripts/windows"

# Export du dépôt (HEAD), puis des modifications suivies du workspace, dans le volume de travail.
docker run --rm -v quinca-work:/work "$IMAGE" bash -c 'find /work -mindepth 1 -maxdepth 1 ! -name apps -exec rm -rf {} + ; find /work/apps -mindepth 1 -maxdepth 1 ! -name desktop -exec rm -rf {} + 2>/dev/null; find /work/apps/desktop -mindepth 1 -maxdepth 1 ! -name src-tauri -exec rm -rf {} + 2>/dev/null; find /work/apps/desktop/src-tauri -mindepth 1 -maxdepth 1 ! -name target -exec rm -rf {} + 2>/dev/null; true'
git -C "$RACINE" archive HEAD | docker run --rm -i -v quinca-work:/work "$IMAGE" tar -x -C /work
# Le commit seul ignorerait les corrections en cours, notamment le code à compiler.
# Rien à appliquer quand l'arbre est propre — et il faut le dire avant d'essayer :
# `git apply` refuse un patch vide (« No valid patches in input ») et, sous
# `set -e`, le build s'arrêtait là. Autrement dit il ne marchait qu'avec des
# modifications en cours, et échouait juste après un commit.
if [[ -n "$(git -C "$RACINE" diff HEAD --name-only)" ]]; then
  git -C "$RACINE" diff HEAD --binary | docker run --rm -i -v quinca-work:/work "$IMAGE" bash -c 'cd /work && git apply --binary'
fi
# Un fichier créé depuis le dernier commit, et pas encore ajouté à Git, n'est
# pas dans `git diff HEAD` : le module manquait au build, qui s'arrêtait sur un
# import introuvable. On copie donc aussi les fichiers non suivis — ceux que
# `.gitignore` n'écarte pas, comme le ferait un `git add` (le `.env`, ignoré,
# suit juste après par son propre chemin). COPYFILE_DISABLE évite que le tar
# de macOS glisse ses fichiers `._*` d'attributs étendus dans l'archive.
if [[ -n "$(git -C "$RACINE" ls-files --others --exclude-standard)" ]]; then
  git -C "$RACINE" ls-files -z --others --exclude-standard \
    | (cd "$RACINE" && COPYFILE_DISABLE=1 tar --null -T - --no-xattrs -cf -) \
    | docker run --rm -i -v quinca-work:/work "$IMAGE" tar -x --no-same-owner -C /work
fi
docker run --rm -i -v quinca-work:/work "$IMAGE" bash -c 'cat > /work/apps/desktop/.env' < "$RACINE/apps/desktop/.env"

if [[ "${1:-}" == "--shell" ]]; then
  exec docker run --rm -it "${VOLUMES[@]}" -w /work "$IMAGE" bash --noprofile
fi

docker run --rm "${VOLUMES[@]}" -w /work "$IMAGE" bash -c '
  set -euo pipefail
  pnpm config set store-dir /root/.local/share/pnpm/store
  pnpm install --frozen-lockfile
  pnpm --filter @quinca/desktop exec tauri build --runner cargo-xwin --target x86_64-pc-windows-msvc --bundles nsis
'

# Seul l'installeur de la version construite sort du volume. Le dossier
# `nsis/` du cache garde ceux de chaque build précédent : copié en entier, il
# remettait dans `dist-windows` les anciennes versions qu'on en avait retirées.
VERSION="$(sed -n 's/^  "version": "\(.*\)",$/\1/p' "$RACINE/apps/desktop/src-tauri/tauri.conf.json")"
INSTALLEUR="QuincaPro_${VERSION}_x64-setup.exe"
mkdir -p "$SORTIE"
CID=$(docker create "${VOLUMES[@]}" "$IMAGE" true)
docker cp "$CID:/work/apps/desktop/src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/$INSTALLEUR" "$SORTIE/"
docker rm "$CID" > /dev/null
echo "Installeur Windows : $SORTIE/$INSTALLEUR"
