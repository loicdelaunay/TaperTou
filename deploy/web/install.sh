#!/bin/bash
# Met TaperTou en ligne sur https://loicdelaunay.com/tapertou/, puis le met à jour. En root, sur le serveur. Voir README.md.
#
#   bash install.sh                     installe la dernière version publiée sur GitHub
#   bash install.sh --archive FICHIER   installe un paquet apporté à la main (npm run build:web)
#   bash install.sh --check             dit ce qui serait fait, sans rien changer (possible avec --archive)
#   bash install.sh --back              remet la version précédente
#   bash install.sh --auto              met ensuite le jeu à jour tout seul, toutes les 30 minutes ; « --auto off » arrête
#   bash install.sh --uninstall         retire la ligne, la recette et le dossier, et rien d'autre
#
# Le serveur porte d'autres projets. Ce script n'ajoute donc qu'une ligne au fichier du site, l'essaie avant de l'écrire, recharge
# nginx sans jamais le redémarrer, compare la page d'accueil avant et après, et remet tout comme avant au premier ennui.
set -Eeuo pipefail
shopt -s inherit_errexit nullglob
umask 022
export LC_ALL=C PATH=/usr/sbin:/usr/bin:/sbin:/bin

readonly DOMAIN=loicdelaunay.com
readonly SITE=/etc/nginx/sites-enabled/$DOMAIN
readonly RECIPE=/etc/nginx/snippets/tapertou.conf
readonly LINE="include $RECIPE; # TaperTou (deploy/web/install.sh)"
readonly BASE=/srv/tapertou
readonly BACKUPS=/var/backups/tapertou
# Le serveur de jeu en ligne, posé à part par deploy/server/install.sh.
readonly RELAY_PORT=8790
# Octets que le jeu laisse toujours libres : un disque plein, et ce sont les bases de données des autres projets qui s'arrêtent.
readonly MARGIN=500000000
readonly GITHUB=https://github.com/loicdelaunay/TaperTou/releases
readonly SIGNATURE='TaperTou, version web. Ce dossier est rempli, rangé et effacé par deploy/web/install.sh : rien à y changer à la main.'
# Mises à jour automatiques, seulement avec --auto.
readonly SERVICE=tapertou-web
readonly SERVICE_USER=tapertou
readonly TOOLS=/usr/local/lib/tapertou

exec 3>&2 # l'écran, même pour une erreur survenue au milieu de « … > fichier 2>&1 »
say() { printf '%s\n' "$*"; }
fail() {
  explained=1
  printf '✗ %s\n' "$*" >&3
  exit 1
}

# ── Quoi qu'il arrive, tout remettre comme avant ──

tmp='' work='' broken='' explained=0 settled=0
undo=() # ce qu'il faudra défaire si la suite échoue ; la dernière action se défait en premier

finish() {
  local code=$1 i whole=1
  trap - EXIT ERR
  # Connexion coupée, Ctrl-C répété : on finit de ranger quand même.
  trap '' INT TERM HUP PIPE
  set +e
  exec 1>&3 2>&3
  if ((code != 0)); then
    ((explained)) || printf '✗ Arrêt inattendu%s.\n' "${broken:+, ligne $broken}" >&2
    for ((i = ${#undo[@]} - 1; i >= 0; i--)); do
      (set -e; "${undo[i]}")
      whole=$((whole && ! $?))
    done
    if ((!whole)); then printf "  ATTENTION : je n'ai pas tout remis comme avant. À regarder tout de suite : nginx -t, puis %s.\n" "$SITE" >&2
    elif ((${#undo[@]} > 0)); then say '  Tout est remis comme avant.'
    elif ((settled)); then say "  L'essentiel était fait : relance-moi pour finir."
    else say "  Rien n'a été changé."; fi
  fi
  [[ -z $work ]] || rm -rf -- "$work"
  [[ -z $tmp ]] || rm -rf -- "$tmp"
  exit "$code"
}
trap 'broken=$LINENO' ERR
trap 'finish $?' EXIT
trap 'fail Interrompu.' INT TERM HUP PIPE

# ── nginx et le site ──

# Lit le fichier du site mot à mot, comme nginx : guillemets, commentaires, accolades. Une ligne par bloc « server » qui répond en
# HTTPS au nom du site : sa dernière ligne, celle de MotorCoop, celle de TaperTou (0 : absente ou inutilisable), l'adresse d'écoute.
https_blocks() {
  awk -v domain="$DOMAIN" -v recipe="$RECIPE" '
    function push() { if (open) w[++n] = word; word = ""; open = 0 }
    function clear() { while (n > 0) delete w[n--] }
    function sentence(rest, i) {
      push()
      if (depth == 1 && server) {
        if (w[1] == "listen") for (i = 3; i <= n; i++) if (w[i] == "ssl") {
          https = 1
          if (address == "-" || address ~ /^\[/) address = w[2]
        }
        if (w[1] == "server_name") for (i = 2; i <= n; i++) if (w[i] == domain) named = 1
        if (w[1] == "include" && w[2] == recipe) ours = NR
        if (w[1] == "include" && w[2] ~ /\/moto-coop\.conf$/ && rest ~ /^[ \t\r]*(#.*)?$/) neighbour = NR
      }
      clear()
    }
    function enter() {
      push()
      if (depth++ == 0) { server = (w[1] == "server"); https = named = neighbour = ours = 0; address = "-" }
      clear()
    }
    function leave(before) {
      if (--depth < 0) exit
      if (depth == 0 && server && https && named) print (before ~ /^[ \t]*$/ ? NR : 0), neighbour, ours, address
    }
    {
      size = length($0)
      for (i = 1; i <= size; i++) {
        c = substr($0, i, 1)
        if (quote != "") {
          if (c == "\\") word = word c substr($0, ++i, 1)
          else if (c == quote) quote = ""
          else word = word c
        }
        else if (c == " " || c == "\t" || c == "\r") push()
        else if (!open && c == "#") break
        else if (!open && (c == "\"" || c == "\047")) { quote = c; open = 1 }
        else if (c == ";") sentence(substr($0, i + 1))
        else if (c == "{" && word !~ /\$$/) enter()
        else if (c == "}" && !open) leave(substr($0, 1, i - 1))
        else { word = word c; open = 1; if (c == "\\") word = word substr($0, ++i, 1) }
      }
      if (quote == "") push()
    }
    END { exit (depth != 0 || quote != "") }'
}

# Trouve le bloc HTTPS du site dans un fichier. S'il y en a plusieurs, c'est celui où MotorCoop est déjà.
read_site() {
  local blocks
  blocks=$(https_blocks < "$1") || return 1
  if [[ $blocks == *$'\n'* ]]; then blocks=$(awk '$2 > 0' <<< "$blocks"); fi
  [[ -n $blocks && $blocks != *$'\n'* ]] || return 1
  read -r last neighbour ours address <<< "$blocks"
}

nginx_accepts() { nginx -t > "$tmp/nginx" 2>&1; }
nginx_complaint() { sed 's/^/    /' "$tmp/nginx" >&2; }
nginx_files() { nginx -T 2> /dev/null | sed -n 's/^# configuration file \(.*\):$/\1/p'; }

# Départ du plus jeune processus de travail de nginx, en centièmes de seconde depuis le démarrage : ils sont renouvelés à chaque chargement.
youngest_worker() {
  { cat /proc/[0-9]*/stat 2> /dev/null || true; } | awk -v master="$(< /run/nginx.pid)" '$4 == master && $22 > t { t = $22 } END { printf "%d", t }'
}
reload_nginx() {
  local before _
  before=$(youngest_worker)
  if [[ -d /run/systemd/system ]]; then systemctl reload nginx; else nginx -s reload; fi > "$tmp/nginx" 2>&1 || return 1
  for _ in {1..60}; do
    sleep 0.3
    # Les anciens processus ne prennent plus personne : ce qui répond maintenant, c'est la nouvelle configuration.
    if (($(youngest_worker) > before)); then sleep 0.3; return; fi
  done
  say "nginx a reçu l'ordre de se recharger, mais garde son ancienne configuration." > "$tmp/nginx"
  return 1
}

# Demande une page à nginx, sur cette machine mais sous le vrai nom du site. Le certificat n'est pas en cause : personne entre nous.
answer() {
  local ip=127.0.0.1 port=${address##*:}
  case $address in
    0.0.0.0:*) ;;
    \[::\]:*) ip='[::1]' ;;
    \[*:* | *.*:*) ip=${address%:*} ;;
  esac
  curl -sk --noproxy '*' --max-time 15 --resolve "$DOMAIN:$port:$ip" -o "$tmp/page" -w '%{http_code} %{content_type} %{redirect_url}' \
    "https://$DOMAIN:$port$1" | sed 's/ *$//' || true
}

# Ce qui était déjà cassé doit être réparé par qui le connaît, pas recouvert par une installation.
look_at_server() {
  [[ -e $SITE ]] || fail "$SITE n'existe pas : ce n'est pas le serveur que j'attends."
  site=$(readlink -f -- "$SITE")
  [[ -s /run/nginx.pid ]] || fail "nginx ne tourne pas."
  if [[ -s $RECIPE ]] && ! grep -q '^# TaperTou, version web' "$RECIPE"; then fail "$RECIPE existe déjà et ne vient pas de moi : je n'y touche pas."; fi
  if ! nginx_accepts; then
    nginx_complaint
    if read_site "$site" && ((ours > 0)) && [[ ! -e $RECIPE ]]; then fail "Ma recette a disparu, et le site la réclame. Fais « touch $RECIPE », puis relance-moi."; fi
    fail "nginx refuse déjà sa configuration, sans que j'y sois pour rien. Répare-la d'abord."
  fi
  read_site "$site" || fail "Je ne trouve pas, dans $site, un bloc « server » en HTTPS pour $DOMAIN, et un seul."
  home=$(answer /)
  [[ $home == [234]* ]] || fail "La page d'accueil du site répond déjà mal en HTTPS sur ce serveur : « $home ». Répare-la d'abord."
}

# Un fichier de nginx modifié depuis son dernier chargement, c'est un autre projet en plein travail : recharger mettrait ce travail en
# ligne avec TaperTou.
refuse_unloaded_changes() {
  local loaded changes
  loaded=$(($(awk '/^btime/ { print $2 }' /proc/stat) + $(youngest_worker) / 100))
  changes=$(nginx_files | grep -vxF -- "$RECIPE" | while read -r file; do
    (($(stat -L -c %Y -- "$file") <= loaded + 2)) || say "    $file"
  done)
  [[ -z $changes ]] || fail "Ces fichiers de nginx ont changé depuis son dernier chargement :
$changes
  Ce n'est pas à moi de les mettre en ligne. Si tout y est prêt : « systemctl reload nginx », puis relance-moi."
}

# ── La version à installer ──

readonly DOWNLOAD=(curl -fsSL --proto '=https' --proto-redir '=https' --connect-timeout 20 --retry 3)

# Une annonce : { version, file, sha256, size }, et rien de travers.
read_news() {
  [[ $1 =~ \"version\":[[:space:]]*\"([0-9]+\.[0-9]+\.[0-9]+[0-9A-Za-z.-]*)\" ]] && version=${BASH_REMATCH[1]} &&
    [[ $1 =~ \"sha256\":[[:space:]]*\"([0-9a-f]{64})\" ]] && sha=${BASH_REMATCH[1]} &&
    [[ $1 =~ \"size\":[[:space:]]*([0-9]{1,9})[^0-9] ]] && size=${BASH_REMATCH[1]} &&
    [[ $1 =~ \"file\":[[:space:]]*\"([^\"]*)\" ]] && [[ ${BASH_REMATCH[1]} == "TaperTou-$version-web.tar.gz" ]]
}

choose_version() {
  local news name
  if [[ -z $archive ]]; then
    news=$("${DOWNLOAD[@]}" --max-time 60 --max-filesize 10000 "$GITHUB/latest/download/latest-web.json") ||
      fail "La dernière publication n'a pas de version web, ou GitHub ne répond pas."
    read_news "$news" || fail "L'annonce de GitHub, latest-web.json, est incompréhensible."
  else
    name=$(basename -- "$archive")
    [[ -f $archive && $name =~ ^TaperTou-([0-9]+\.[0-9]+\.[0-9]+[0-9A-Za-z.-]*)-web\.tar\.gz$ ]] ||
      fail "Il me faut un fichier TaperTou-<version>-web.tar.gz, pas « $archive »."
    version=${BASH_REMATCH[1]}
    news=$(dirname -- "$archive")/latest-web.json
    if [[ -f $news ]]; then
      if ! read_news "$(< "$news")" || [[ $name != "TaperTou-$version-web.tar.gz" ]]; then fail "$news n'annonce pas $name."; fi
    else
      size=$(stat -L -c %s -- "$archive")
      sha=$(sha256sum < "$archive")
      sha=${sha%% *}
      say "Pas de latest-web.json à côté du paquet : compare toi-même son empreinte, $sha."
    fi
  fi
  id=$version-${sha:0:8}
}

# ── Les fichiers ──

# Dossier de la version en ligne ; rien s'il n'y en a pas.
current() { if [[ -L $BASE/www/tapertou ]]; then basename -- "$(readlink -- "$BASE/www/tapertou")"; fi; }

# Tous les fichiers de cette version sont-ils encore là ?
complete() { [[ -f $BASE/releases/$1.liste ]] && (cd "$BASE/releases/$1" && xargs -d '\n' stat -- < "../$1.liste") > /dev/null 2>&1; }

# Reconnu à ses premiers mots : la suite du texte peut changer d'une version de ce script à l'autre.
signed() { [[ -f $BASE/LISEZMOI.txt && $(< "$BASE/LISEZMOI.txt") == "${SIGNATURE%%.*}"* ]]; }

room() {
  local free
  free=$(df --output=avail -B1 -- "$BASE" | tail -n 1)
  ((free > $1 + MARGIN)) ||
    fail "Il faut $((($1 + MARGIN) / 1000000 + 1)) Mo libres dans $BASE, dont $((MARGIN / 1000000)) que je laisse aux autres projets. Il en reste $((free / 1000000))."
}

undo_base() {
  if [[ -d $BASE ]]; then find "$BASE" -mindepth 1 -delete; fi
  ((found)) || rm -rf -- "$BASE"
}
prepare_base() {
  if ! signed; then
    found=0
    if [[ -e $BASE ]]; then
      found=1
      [[ -d $BASE && -z $(ls -A -- "$BASE") ]] || fail "$BASE existe déjà et ne vient pas de moi : je n'y touche pas."
    fi
    undo+=(undo_base)
    # Signé avant d'être rempli : tué juste après, le prochain passage saura reconnaître ce dossier.
    mkdir -p -- "$BASE"
    say "$SIGNATURE" > "$BASE/LISEZMOI.txt"
  fi
  mkdir -p -- "$BASE/www" "$BASE/releases"
}

fetch() {
  work=$BASE/.travail
  rm -rf -- "$work"
  mkdir -- "$work"
  room $((size * 2))
  if [[ -n $archive ]]; then
    cp -- "$archive" "$work/paquet"
  else
    say "Je télécharge la version $version ($((size / 1000000)) Mo)."
    "${DOWNLOAD[@]}" --max-time 1500 --max-filesize "$size" -o "$work/paquet" "$GITHUB/download/v$version/TaperTou-$version-web.tar.gz" ||
      fail "Le téléchargement de la version $version a échoué."
  fi
}

# Ouvre le paquet à l'écart, et refuse tout ce qui n'est pas un simple fichier bien rangé. Un paquet piégé tient dans quelques Mo et se
# gonfle sans fin en s'ouvrant : la mémoire de tar, la liste des fichiers et leur poids ont donc une limite.
unpack() {
  local odd total
  [[ $(stat -c %s -- "$work/paquet") == "$size" && $(sha256sum < "$work/paquet") == "$sha  -" ]] ||
    fail "Le paquet reçu n'est pas celui qui est annoncé : empreinte ou taille différente."
  (ulimit -v 500000 && tar --numeric-owner -tvzf "$work/paquet" | head -c 1000000 > "$tmp/contents" && tar -tzf "$work/paquet" | head -c 1000000 > "$tmp/names") 2> /dev/null ||
    fail "Le paquet est illisible, ou démesuré."
  odd=$(grep -m 1 '^[^-d]' "$tmp/contents" || true)
  [[ -z $odd ]] || fail "Le paquet contient un lien ou un fichier spécial : $odd"
  odd=$(grep -vE -m 1 '^([A-Za-z0-9_][A-Za-z0-9._-]*/)*([A-Za-z0-9_][A-Za-z0-9._-]*)?$' "$tmp/names" || true)
  [[ -z $odd ]] || fail "Le paquet contient un nom de fichier suspect : $odd"
  total=$(awk '{ total += $3 } END { printf "%d", (total < 1e9 ? total : 1e9) }' "$tmp/contents")
  ((total < 1000000000)) || fail "Le paquet pèserait plus d'un Go une fois ouvert : ce n'est pas le jeu."
  room "$total"
  mkdir -- "$work/release"
  # --touch : à la date d'installation. D'après sa date et sa taille, nginx dit au navigateur si un fichier a changé.
  tar -xzf "$work/paquet" -C "$work/release" --no-same-owner --no-same-permissions --touch || fail "Le paquet ne se déballe pas."
  find "$work/release" -type f -exec chmod 644 {} +
  [[ -f $work/release/index.html && $(cat -- "$work/release/version.json") == *"\"$version\""* ]] || fail "Ce paquet n'est pas la version $version de TaperTou."
  (cd "$work/release" && find . -type f -printf '%P\n' | sort) > "$work/liste"
}

undo_release() { rm -rf -- "$BASE/releases/${id:?}" "$BASE/releases/$id.liste"; }
store() {
  # Déjà là, mais il y manquait des fichiers : le dossier neuf prend sa place.
  if [[ -e $BASE/releases/$id ]]; then mv -T -- "$BASE/releases/$id" "$work/incomplet"; else undo+=(undo_release); fi
  mv -T -- "$work/liste" "$BASE/releases/$id.liste"
  mv -T -- "$work/release" "$BASE/releases/$id"
  # Écrit pour de bon sur le disque avant d'être en ligne : une coupure de courant ne laissera pas de fichiers vides.
  sync -f -- "$BASE/releases/$id"
}

# Une page ouverte sur l'ancienne version va encore demander ses images et ses musiques. La nouvelle les garde donc à la même adresse,
# sans prendre de place : un lien, c'est le même fichier sur le disque. Une seule génération : la liste d'une version ne compte que ses
# propres fichiers, pas ceux qu'elle avait gardés.
keep_files_of() {
  local file old=$BASE/releases/$1 new=$BASE/releases/$id
  (cd "$new" && find . -type f -printf '%P\n' | sort | comm -23 - "../$id.liste" | xargs -r -d '\n' rm -f --)
  { grep -E '\.[0-9a-f]{10}\.[a-z0-9]+$' "$old.liste" || true; } | while read -r file; do
    [[ -f $old/$file ]] || continue
    if [[ ! -e $new/$file ]]; then mkdir -p -- "$(dirname -- "$new/$file")"; elif ! cmp -s -- "$old/$file" "$new/$file"; then continue; fi
    ln -f -- "$old/$file" "$new/$file"
  done
}

point_to() {
  ln -sfn -- "../releases/$1" "$BASE/www/.tapertou"
  mv -fT -- "$BASE/www/.tapertou" "$BASE/www/tapertou"
}
undo_switch() { if [[ -n $previous ]]; then point_to "$previous"; else rm -f -- "$BASE/www/tapertou"; fi; }
switch() {
  previous=$(current)
  if [[ $previous == "$id" ]]; then return; fi
  if [[ -n $previous && -f $BASE/releases/$previous.liste ]]; then keep_files_of "$previous"; fi
  undo+=(undo_switch)
  point_to "$id"
  # La date du dossier est celle de sa mise en ligne : --back et le ménage s'y fient.
  touch -- "$BASE/releases/$id"
}

# Les autres versions encore sur le disque, de la plus récemment en ligne à la plus ancienne.
others() { (cd "$BASE/releases" && ls -dt -- */) | tr -d / | grep -vxF -- "$id" || true; }
tidy() {
  local name
  rm -rf -- "$BASE/.travail" # reste d'une installation tuée net
  for name in $(others | tail -n +3); do rm -rf -- "$BASE/releases/${name:?}" "$BASE/releases/$name.liste"; done
}

# ── La ligne et la recette ──

# Les règles de nginx pour le jeu. Un bloc qui pose un en-tête n'en reçoit plus aucun du bloc qui le contient : ils sont donc répétés.
write_recipe() {
  local common
  common="limit_except GET { deny all; }
    add_header Content-Security-Policy \"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' data: blob:; worker-src 'self' blob:; connect-src 'self' data: blob: wss://$DOMAIN; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'\" always;
    add_header X-Content-Type-Options nosniff always;
    add_header Referrer-Policy same-origin always;"
  cat << END
# TaperTou, version web. Écrit par deploy/web/install.sh, qui réécrira ce fichier : rien à y changer à la main.
location = /tapertou {
    absolute_redirect off;
    return 301 /tapertou/\$is_args\$args;
}

# « ^~ » : aucune règle du site, même en expression rationnelle, ne passe devant celle-ci.
location ^~ /tapertou/ {
    root $BASE/www;
    index index.html;
    autoindex off;
    open_file_cache off;
    # Un lien n'est suivi que vers un fichier du même propriétaire : ce dossier ne montrera jamais ceux d'un autre projet.
    disable_symlinks if_not_owner from=\$document_root;
    # Un fichier absent est absent : ni la page d'erreur du site, ni sa page d'accueil.
    error_page 404 = @tapertou-absent;
    # Une partie demande des dizaines de petits fichiers d'un coup : si le site freine les visiteurs pressés, ces fichiers y échappent.
    limit_req_dry_run on;
    limit_conn_dry_run on;

    types {
        text/html html;
        text/css css;
        text/javascript js;
        text/plain txt;
        application/json json;
        application/manifest+json webmanifest;
        image/webp webp;
        image/png png;
        image/jpeg jpg;
        image/svg+xml svg;
        image/x-icon ico;
        font/woff2 woff2;
        font/woff woff;
        audio/ogg ogg;
        audio/mpeg mp3;
    }
    default_type application/octet-stream;
    charset utf-8;
    charset_types text/css text/javascript text/plain application/json application/manifest+json;
    gzip on;
    gzip_vary on;
    gzip_proxied any;
    gzip_comp_level 6;
    gzip_min_length 512;
    gzip_types text/css text/javascript text/plain application/json application/manifest+json image/svg+xml;

    # La page, version.json, les manifestes : gardés, mais le navigateur demande à chaque fois s'ils ont changé.
    expires off;
    add_header Cache-Control no-cache always;
    $common

    location ~ /\. {
        return 404;
    }

    # Un nom à empreinte désigne toujours le même contenu : gardé un an sans rien demander. Sans « always » : une erreur ne se garde pas.
    location ~ "\.[0-9a-f]{10}\.[a-z0-9]+\$" {
        add_header Cache-Control "public, max-age=31536000, immutable";
        ${common//$'\n'/$'\n    '}
    }
}

location @tapertou-absent {
    return 404;
}

# Jeu en ligne : une connexion WebSocket par joueur, ouverte pendant toute la partie. Rien ne répond ici tant que le serveur de jeu n'est
# pas installé (deploy/server/install.sh), et le jeu le dit.
location = /tapertou-server {
    proxy_pass http://127.0.0.1:$RELAY_PORT;
    proxy_http_version 1.1;
    proxy_set_header Upgrade \$http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host \$host;
    # La vraie adresse du joueur, écrite ici et pas recopiée : le serveur de jeu s'en sert pour limiter les abus.
    proxy_set_header X-Real-IP \$remote_addr;
    # Chaque ordre part tout de suite, et un silence ne coupe pas la partie.
    proxy_buffering off;
    proxy_connect_timeout 5s;
    proxy_read_timeout 1h;
    proxy_send_timeout 1h;
    limit_req_dry_run on;
    limit_conn_dry_run on;
}
END
}

# Prépare à l'écart la recette et le nouveau fichier du site, avec la ligne ou sans elle ($1 : with, without).
draft() {
  local at=$neighbour indent
  write_recipe > "$tmp/recipe"
  cp -- "$site" "$tmp/site"
  if [[ $1 == with ]] && ((ours == 0)); then
    # Sous la ligne de MotorCoop, décalée comme elle ; à défaut, juste avant la fin du bloc.
    if ((at > 0)); then indent=$(sed -n "${at}s/^\([[:blank:]]*\).*/\1/p" "$site"); else at=$((last - 1)) indent='    '; fi
    ((at > 0)) || fail "Je ne vois pas où ajouter la ligne dans $site."
    { head -n "$at" "$site"; say "$indent$LINE"; tail -n +"$((at + 1))" "$site"; } > "$tmp/site"
  elif [[ $1 == without ]] && ((ours > 0)); then
    sed -n "${ours}p" "$site" | grep -qE "^[[:blank:]]*include $RECIPE;[[:blank:]]*(#.*)?$" || fail "La ligne $ours de $site a été changée à la main : retire-la toi-même."
    { head -n "$((ours - 1))" "$site"; tail -n +"$((ours + 1))" "$site"; } > "$tmp/site"
  fi
}

differs() { ! cmp -s -- "$1" "$2"; }
# Y a-t-il quelque chose à changer dans nginx ?
pending() { differs "$tmp/site" "$site" || { [[ $1 == with ]] && differs "$tmp/recipe" "$RECIPE"; }; }

# nginx accepterait-il cette configuration ? Pour ce seul essai, les fichiers préparés prennent la place des vrais.
rehearse() {
  unshare --mount true 2> /dev/null || return 0
  rm -rf -- "$tmp/snippets"
  cp -a -- "$(dirname -- "$RECIPE")" "$tmp/snippets"
  cp -- "$tmp/recipe" "$tmp/snippets/$(basename -- "$RECIPE")"
  # shellcheck disable=SC2016 # c'est l'autre bash qui lit $1 à $4
  unshare --mount bash -c 'mount --bind "$1" "$2" && mount --bind "$3" "$4" && exec nginx -t' - \
    "$tmp/site" "$site" "$tmp/snippets" "$(dirname -- "$RECIPE")" > "$tmp/nginx" 2>&1 ||
    { nginx_complaint; fail "nginx refuserait la nouvelle configuration."; }
}

prepare_nginx() {
  look_at_server
  draft "$1"
  if pending "$1"; then
    refuse_unloaded_changes
    rehearse
  fi
}

# Remplace un fichier d'un seul coup : personne ne peut en lire une moitié. Les noms en « . » échappent aux « include dossier/* » de nginx.
beside() { printf '%s/.tapertou-%s-%s' "$(dirname -- "$2")" "$1" "$(basename -- "$2")"; }
place() {
  local new
  new=$(beside neuf "$2")
  if ! { { [[ ! -e $2 ]] || cp -a -- "$2" "$new"; } && cat -- "$1" > "$new" && sync -- "$new" && mv -fT -- "$new" "$2"; }; then
    rm -f -- "$new"
    fail "Je n'arrive pas à écrire $2."
  fi
}
# Garde l'original à côté, sous un autre nom, jusqu'à la fin des vérifications : le remettre ne demandera pas un octet de disque.
set_aside() { ln -f -- "$1" "$(beside original "$1")"; }
put_back() {
  local original
  original=$(beside original "$1")
  # Pas encore remplacé : ce sont deux noms du même fichier, ou il n'y en a qu'un. Il suffit de retirer celui en trop.
  if [[ ! -e $original || $original -ef $1 ]]; then rm -f -- "$original"; else mv -fT -- "$original" "$1"; fi
}
clear_leftovers() { rm -f -- "$(beside neuf "$RECIPE")" "$(beside original "$RECIPE")" "$(beside neuf "$site")" "$(beside original "$site")"; }

undo_recipe() {
  if ((had_recipe)); then put_back "$RECIPE"
  # Si la ligne n'a pas pu être retirée, nginx réclame encore la recette : sans elle, tout le serveur refuserait de redémarrer.
  elif ! grep -qF "include $RECIPE;" "$site"; then rm -f -- "$RECIPE"; fi
  rm -f -- "$(beside neuf "$RECIPE")"
}
undo_line() {
  put_back "$site"
  rm -f -- "$(beside neuf "$site")"
}
undo_copy() {
  # Un original encore de côté, c'est que le fichier du site n'est pas revenu : sa copie est alors précieuse.
  if [[ ! -e $(beside original "$site") ]]; then rm -f -- "$copy"; fi
  if [[ -d $BACKUPS ]]; then rmdir --ignore-fail-on-non-empty -- "$BACKUPS"; fi
}
undo_reload() {
  case $reloaded in
    no) return ;;
    refused) reload_nginx || true ;; # il tourne encore avec la configuration d'avant
    yes)
      nginx_accepts
      reload_nginx
      ;;
  esac
  expect_no home_changed
}

# Écrit la recette, puis la ligne, puis recharge nginx. Dans cet ordre, la configuration sur le disque est bonne à chaque instant.
apply() {
  reloaded=no
  clear_leftovers
  undo+=(undo_reload)
  if [[ $1 == with ]] && differs "$tmp/recipe" "$RECIPE"; then
    had_recipe=0
    if [[ -e $RECIPE ]]; then had_recipe=1; fi
    undo+=(undo_recipe)
    if ((had_recipe)); then set_aside "$RECIPE"; fi
    place "$tmp/recipe" "$RECIPE"
  fi
  if differs "$tmp/site" "$site"; then
    copy=$BACKUPS/$DOMAIN.$(date +%Y-%m-%d-%Hh%Mm%S)
    undo+=(undo_copy)
    mkdir -p -- "$BACKUPS"
    chmod 700 -- "$BACKUPS"
    cp -a -- "$site" "$copy"
    undo+=(undo_line)
    set_aside "$site"
    place "$tmp/site" "$site"
  fi
  nginx_accepts || { nginx_complaint; fail "nginx refuse la nouvelle configuration."; }
  reloaded=refused
  reload_nginx || { nginx_complaint; fail "nginx ne s'est pas rechargé."; }
  reloaded=yes
}

# Tout est écrit, mais nginx ne l'a pas lu : un passage précédent a été tué avant de le recharger.
catch_up() {
  refuse_unloaded_changes
  reload_nginx || { nginx_complaint; fail "nginx ne s'est pas rechargé."; }
}

# ── Vérifications ──

home_changed() {
  local got
  [[ -n $home ]] || return 0
  got=$(answer /)
  [[ $got == "$home" ]] || say "La page d'accueil du site répond « $got » au lieu de « $home »."
}

# Ce qui cloche en ligne, vu à travers nginx comme chez un joueur. Rien : tout va bien.
defect() {
  local got script
  got=$(answer /tapertou/version.json)
  [[ $got == '200 application/json'* ]] || { say "/tapertou/version.json répond « $got »."; return; }
  cmp -s -- "$tmp/page" "$BASE/releases/$id/version.json" || { say "Ce n'est pas la version $version qui répond."; return; }
  got=$(answer /tapertou/)
  script=$(grep -oE -m 1 'assets/index\.[0-9a-f]{10}\.js' "$tmp/page" || true)
  [[ $got == '200 text/html'* && -n $script && -f $BASE/releases/$id/$script ]] || { say "/tapertou/ répond « $got », et ce n'est pas la page du jeu."; return; }
  got=$(answer "/tapertou/$script")
  [[ $got == '200 text/javascript'* ]] || { say "/tapertou/$script répond « $got »."; return; }
  got=$(answer /tapertou)
  [[ $got == 301*/tapertou/ ]] || { say "/tapertou répond « $got » au lieu de mener à /tapertou/."; return; }
  home_changed
}

# Échoue si un défaut dure : un service du site peut avoir un hoquet au même moment.
expect_no() {
  local problem _
  for _ in {1..20}; do
    problem=$("$1")
    if [[ -z $problem ]]; then return; fi
    sleep 0.5
  done
  fail "$problem"
}

# Tout est vérifié : plus rien à défaire. Un ménage raté ne gêne personne, le prochain passage le refera.
keep() {
  undo=()
  settled=1
  clear_leftovers || true
}

# ── Mises à jour automatiques, seulement si on les demande ──

automatic() { [[ -e /etc/systemd/system/$SERVICE.timer ]]; }
# L'utilisateur du service, reconnu à la description que je lui donne.
own_user() { [[ $(getent passwd "$SERVICE_USER") == *":TaperTou web:$BASE:"* ]]; }

# Le service tourne sous un utilisateur qui ne possède que le dossier du jeu. Il ne peut écrire nulle part ailleurs, ni toucher à nginx,
# ni exécuter quoi que ce soit qui vienne de ce dossier.
# Pas de RestrictSUIDSGID : il interdit openat2, dont tar se sert depuis ses correctifs de sécurité de 2026, et plus rien ne se déballe.
write_units() {
  mkdir -p -- "$TOOLS"
  install -m 644 -- "$0" "$TOOLS/install.sh"
  cat > "/etc/systemd/system/$SERVICE.service" << END
[Unit]
Description=TaperTou, version web : met en ligne la dernière version publiée
Documentation=https://github.com/loicdelaunay/TaperTou/blob/main/deploy/web/README.md
Wants=network-online.target
After=network-online.target nginx.service
StartLimitIntervalSec=0

[Service]
Type=oneshot
ExecStart=/bin/bash $TOOLS/install.sh --update
Environment=ADDRESS=$address
User=$SERVICE_USER
Group=$SERVICE_USER
UMask=0022
Nice=10
IOSchedulingClass=idle
TimeoutStartSec=40min
MemoryMax=512M
TasksMax=64
ProtectSystem=strict
ReadWritePaths=$BASE
NoExecPaths=$BASE
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectProc=invisible
ProcSubset=pid
ProtectClock=yes
ProtectHostname=yes
ProtectKernelLogs=yes
ProtectKernelModules=yes
ProtectKernelTunables=yes
ProtectControlGroups=yes
NoNewPrivileges=yes
CapabilityBoundingSet=
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
RestrictNamespaces=yes
RestrictRealtime=yes
LockPersonality=yes
MemoryDenyWriteExecute=yes
RemoveIPC=yes
SystemCallArchitectures=native
SystemCallFilter=@system-service
SystemCallFilter=~@privileged @resources
END
  cat > "/etc/systemd/system/$SERVICE.timer" << END
[Unit]
Description=TaperTou, version web : cherche une nouvelle version toutes les 30 minutes

[Timer]
OnCalendar=*:0/30
RandomizedDelaySec=10min

[Install]
WantedBy=timers.target
END
  systemctl daemon-reload
}

run_service() {
  local since
  since=$(date +%s)
  # Le temps de son travail, c'est le service qui tient le verrou.
  flock -u 9
  systemctl start "$SERVICE.service" 2> /dev/null || { journalctl -u "$SERVICE.service" --since "@$since" -n 40 -o cat --no-pager >&2; fail "La mise à jour automatique a échoué."; }
  flock 9
  id=$(current)
  version=${id%-*}
}

undo_auto() {
  systemctl disable --quiet --now "$SERVICE.timer" 2> /dev/null || true
  systemctl stop "$SERVICE.service" 2> /dev/null || true
  rm -f -- "/etc/systemd/system/$SERVICE."{timer,service} "/etc/systemd/system/timers.target.wants/$SERVICE.timer" "$TOOLS/install.sh"
  if [[ -d $TOOLS ]]; then rmdir --ignore-fail-on-non-empty -- "$TOOLS"; fi
  systemctl daemon-reload
  systemctl reset-failed "$SERVICE.service" 2> /dev/null || true
  if [[ -d $BASE ]]; then chown -R root:root -- "$BASE"; fi
  if own_user; then userdel "$SERVICE_USER"; fi
}
auto_on() {
  [[ -d /run/systemd/system ]] || fail "Les mises à jour automatiques demandent systemd."
  [[ -f $0 ]] || fail "Lance-moi depuis un fichier : bash install.sh --auto"
  if getent passwd "$SERVICE_USER" > /dev/null && ! own_user; then fail "Un utilisateur « $SERVICE_USER » existe déjà, et ne vient pas de moi."; fi
  deploy
  if ! automatic; then
    undo+=(undo_auto)
    own_user || useradd --system --user-group --no-create-home --home-dir "$BASE" --shell /usr/sbin/nologin --comment 'TaperTou web' "$SERVICE_USER"
    chown -R "$SERVICE_USER:$SERVICE_USER" -- "$BASE"
    write_units
    run_service
  fi
  systemctl enable --quiet --now "$SERVICE.timer"
  expect_no defect
  keep
  say "✓ Il se mettra à jour tout seul, toutes les 30 minutes. Journal : journalctl -u $SERVICE"
}
auto_off() {
  automatic || fail "Les mises à jour automatiques ne sont pas en marche."
  undo_auto
  say "✓ Plus de mises à jour automatiques. La version en ligne ne bouge pas."
}

# Le travail du service : les fichiers, et eux seuls.
update() {
  local online refused=$BASE/.refus
  address=$ADDRESS
  online=$(current)
  choose_version
  if [[ $id == "$online" ]]; then say "TaperTou $version est déjà en ligne."; return; fi
  # Publication retirée de GitHub, ou essai posé à la main : on ne recule jamais tout seul.
  if [[ $(printf '%s\n' "${online%-*}" "$version" | sort -V | tail -n 1) != "$version" ]]; then
    say "GitHub propose la version $version, plus ancienne que ${online%-*} : je n'y touche pas."
    return
  fi
  # Un paquet refusé le serait encore dans 30 minutes : inutile de télécharger tout le jeu plus d'une fois par jour.
  if [[ -f $refused && $(< "$refused") == "$id" && -n $(find "$refused" -mmin -1440) ]]; then fail "La version $version a été refusée il y a moins d'un jour."; fi
  if ! complete "$id"; then
    fetch
    say "$id" > "$refused"
    unpack
    store
  fi
  switch
  expect_no defect
  undo=() settled=1
  rm -f -- "$refused"
  tidy
  say "TaperTou $version est en ligne, à la place de ${online%-*}."
}

# ── Ce qu'on peut demander ──

deploy() {
  local online already=''
  prepare_nginx with
  choose_version
  online=$(current)
  if ((check)); then report "$online"; return; fi
  if automatic; then
    [[ -z $archive ]] || fail "Les mises à jour automatiques remplaceraient ce paquet : arrête-les d'abord, avec --auto off."
    write_units
    run_service
  else
    prepare_base
    complete "$id" || { fetch; unpack; store; }
    switch
  fi
  # Le téléchargement a pu durer : on relit le site, un autre projet l'a peut-être modifié entre-temps.
  prepare_nginx with
  if pending with; then apply with
  elif [[ -n $(defect) ]]; then catch_up
  elif [[ $online == "$id" ]]; then already='déjà '; fi
  expect_no defect
  keep
  automatic || tidy || true
  say "✓ TaperTou $version est ${already}en ligne : https://$DOMAIN/tapertou/"
}

report() {
  if [[ $1 == "$id" ]]; then say "TaperTou $version est déjà en ligne."
  else say "En ligne : ${1:-rien}. À installer : $id ($((size / 1000000)) Mo), dans $BASE/releases."; fi
  if differs "$tmp/recipe" "$RECIPE"; then say "Recette de nginx à écrire : $RECIPE"; fi
  if differs "$tmp/site" "$site"; then
    say "Ligne à ajouter au fichier du site, après une copie dans $BACKUPS :"
    diff -U 2 --label "$site" --label "$site" -- "$site" "$tmp/site" || true
  fi
  say "Rien n'a été changé."
}

back() {
  if automatic; then fail "Les mises à jour automatiques remettraient aussitôt la dernière version : arrête-les d'abord, avec --auto off."; fi
  look_at_server
  id=$(current)
  [[ -n $id ]] || fail "TaperTou n'est pas installé."
  id=$(others | head -n 1)
  if [[ -z $id ]] || ! complete "$id"; then fail "Il n'y a pas de version précédente sur ce serveur."; fi
  version=${id%-*}
  switch
  expect_no defect
  keep
  say "✓ TaperTou $version est de retour, à la place de ${previous%-*} : https://$DOMAIN/tapertou/"
}

uninstall() {
  local file
  [[ ! -e $BASE ]] || signed || fail "$BASE ne vient pas de moi : je n'y touche pas."
  prepare_nginx without
  # Sans la recette, un autre fichier qui l'appellerait encore empêcherait nginx de repartir.
  for file in "$tmp/site" $(nginx_files | grep -vxF -e "$SITE" -e "$RECIPE"); do
    if grep -qE "^[^#]*$RECIPE" -- "$file"; then fail "${file/$tmp\/site/$site} se sert encore de $RECIPE."; fi
  done
  if pending without; then
    apply without
    expect_no home_changed
    keep
    say "Ligne retirée de $site ; l'ancien fichier est dans $BACKUPS."
  elif [[ $(answer /tapertou/version.json) == '200 application/json'* ]]; then catch_up; fi
  if automatic || own_user; then undo_auto; fi
  clear_leftovers
  rm -rf -- "$RECIPE" "$BASE"
  say "✓ TaperTou est désinstallé."
}

main() {
  local action=deploy
  archive='' check=0 home=''
  while (($# > 0)); do
    case $1 in
      --archive) archive=${2:-}; [[ -n $archive ]] || fail "--archive attend un fichier."; shift ;;
      --check) check=1 ;;
      --back | --uninstall | --update) action=${1#--} ;;
      --auto) if [[ ${2:-} == off ]]; then action=auto_off; shift; else action=auto_on; fi ;;
      -h | --help) sed -n '4,9s/^# *//p' "$0"; return ;;
      *) fail "Option inconnue : $1. Voir --help." ;;
    esac
    shift
  done
  if [[ $action == update ]]; then [[ -n ${ADDRESS:-} && $EUID != 0 ]] || fail "--update est réservé au service."
  else ((EUID == 0)) || fail "À lancer en root : sudo bash $0"; fi
  command -v curl > /dev/null || fail "Il me faut curl. Fais « apt install curl », puis relance-moi."
  if ((check)) && [[ $action != deploy ]]; then fail "--check ne s'emploie qu'avec une installation."; fi
  # Deux installations à la fois se marcheraient dessus. Le verrou est le dossier où se range le nôtre : rien de plus à créer.
  exec 9< "$(dirname -- "$BASE")"
  flock -n 9 || fail "Une autre installation est en cours : laisse-la finir."
  tmp=$(mktemp -d)
  "$action"
}

main "$@"
