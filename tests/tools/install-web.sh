#!/bin/bash
# Met deploy/web/install.sh à l'épreuve sur un vrai nginx, avec de faux voisins et un faux GitHub. Écrit dans /etc/nginx, /srv et
# /var/backups : seulement sur une machine jetable (GitHub Actions, conteneur), jamais sur un vrai serveur.
# Usage : sudo DISPOSABLE=yes bash tests/tools/install-web.sh [essai...]   (sans nom : tous ; -essai : tous sauf celui-là)
set -uo pipefail
[[ ${DISPOSABLE:-} == yes && $EUID == 0 ]] || { echo "Seulement en root sur une machine jetable, avec DISPOSABLE=yes." >&2; exit 2; }
here=$(cd "$(dirname "$0")/../.." && pwd)
installer=$here/deploy/web/install.sh
lab=/opt/essai-tapertou
site=/etc/nginx/sites-available/loicdelaunay.com
snippet=/etc/nginx/snippets/tapertou.conf
export LC_ALL=C HOME=$lab/home
unset https_proxy HTTPS_PROXY http_proxy HTTP_PROXY all_proxy ALL_PROXY

# Certaines machines de GitHub ont déjà un programme à elles sur le port 443 d'une autre adresse locale. On ne le dérange pas : le site
# d'essai se contente alors de 127.0.0.1.
https=443
if ss -ltnpH 'sport = :443' | grep -qv '"nginx"'; then https=127.0.0.1:443; fi

# ── Le décor ──

certificate() { # nom...
  openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -days 30 -keyout "$lab/$1.key" -out "$lab/$1.crt" \
    -subj "/CN=$1" -addext "subjectAltName=$(printf 'DNS:%s,' "$@" | sed 's/,$//')" 2> /dev/null
}

# Le site tel qu'il est décrit : un bloc HTTP qui redirige, un bloc HTTPS avec un service derrière, MotorCoop vers la ligne 30.
write_site() {
  cat <<END
# loicdelaunay.com : le site, et les jeux qui s'y ajoutent.
map \$http_upgrade \$loic_upgrade { default upgrade; '' close; }

server {
    listen 80;
    server_name loicdelaunay.com www.loicdelaunay.com;
    location ^~ /.well-known/acme-challenge/ { root /var/www/html; }
    location / { return 301 https://\$host\$request_uri; } # tout en HTTPS
}

server {
    listen $https ssl;
    server_name www.loicdelaunay.com loicdelaunay.com;

    ssl_certificate $lab/loicdelaunay.com.crt; # managed by Certbot
    ssl_certificate_key $lab/loicdelaunay.com.key; # managed by Certbot
    ssl_protocols TLSv1.2 TLSv1.3;

    add_header Strict-Transport-Security "max-age=31536000" always;
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header Content-Security-Policy "default-src 'none'" always;
    client_max_body_size 20m;
    error_page 404 = @app;
    gzip off;

    # Les autres jeux
    include /etc/nginx/snippets/moto-coop.conf; # MotorCoop (deploy/setup.sh)

    location ~* \.(js|css|webp|json|png)\$ {
        add_header X-Regle-Du-Site "oui";
        proxy_pass http://127.0.0.1:3000;
    }
    location ~ "^/(photo|video)/[0-9]{4}/" { proxy_pass http://127.0.0.1:3000; }
    location @app { proxy_pass http://127.0.0.1:3000; }
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host \$host;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection \$loic_upgrade;
    }
}
END
}

build_world() {
  mkdir -p "$lab/home" "$lab/github"
  certificate loicdelaunay.com www.loicdelaunay.com
  certificate github.com
  # curl lit ce fichier tout seul : « github.com » mène ici, sans rien changer au script essayé.
  printf 'connect-to = "github.com:443:127.0.0.1:8443"\ncacert = "%s"\n' "$lab/github.com.crt" > "$HOME/.curlrc"
  rm -f /etc/nginx/sites-enabled/default
  write_site > "$site"
  ln -sf "$site" /etc/nginx/sites-enabled/loicdelaunay.com
  cat > /etc/nginx/snippets/moto-coop.conf <<'END'
location = /moto-coop { return 301 /moto-coop/; }
location /moto-coop/ { proxy_pass http://127.0.0.1:3001/; proxy_http_version 1.1; }
END
  cat > /etc/nginx/sites-enabled/autre-projet <<'END'
server { listen 80; server_name autre.test; location / { proxy_pass http://127.0.0.1:3002; } }
END
  # Les services derrière nginx, et GitHub : un second nginx, à part.
  cat > "$lab/voisins.conf" <<END
pid $lab/voisins.pid;
error_log $lab/voisins.log;
events {}
http {
  access_log $lab/github.log combined;
  server { listen 127.0.0.1:3000; location / { default_type text/html; return 200 "Bienvenue sur le site \$uri"; } location = /absent { return 404 "Page du site introuvable"; } }
  server { listen 127.0.0.1:3001; location / { default_type text/html; return 200 "MotorCoop \$uri"; } }
  server { listen 127.0.0.1:3002; location / { default_type text/html; return 200 "Autre projet \$uri"; } }
  server {
    listen 127.0.0.1:8443 ssl;
    ssl_certificate $lab/github.com.crt;
    ssl_certificate_key $lab/github.com.key;
    root $lab/github;
    location /loicdelaunay/TaperTou/releases/latest/download/ { alias $lab/github/latest/; }
    location ~ ^/loicdelaunay/TaperTou/releases/download/v([^/]+)/(.+)\$ { alias $lab/github/\$1/\$2; limit_rate \$debit; }
    set \$debit 0;
    if (-f $lab/github/lent) { set \$debit 40k; }
  }
}
END
  nginx -c "$lab/voisins.conf"
  restart_nginx
}
reload_nginx() { if [[ -d /run/systemd/system ]]; then systemctl reload nginx; else nginx -s reload; fi; }
restart_nginx() {
  if [[ -d /run/systemd/system ]]; then
    local _
    for _ in 1 2 3 4 5; do
      systemctl reset-failed nginx 2> /dev/null # systemd refuse trop de démarrages d'affilée
      systemctl restart nginx && return
      sleep 2
    done
    # Sans lui, chaque vérification échouerait pour une raison qui n'a rien à voir avec l'installateur.
    journalctl -u nginx -n 15 -o cat --no-pager
    ss -ltnp | grep -E ':(80|443) '
    echo "nginx ne démarre pas sur cette machine : rien ne peut être essayé." >&2
    exit 2
  else
    nginx -s stop 2> /dev/null
    sleep 0.5
    nginx
  fi
}

stamped() { # contenu, nom, extension : « nom.<empreinte>.extension »
  printf '%s.%s.%s' "$2" "$(printf %s "$1" | sha256sum | cut -c 1-10)" "$3"
}

# Un petit paquet de la même forme que le vrai. package <version> [clé=contenu...] : chaque clé est une image.
package() {
  local version=$1 dir=$lab/build/$1 pair name image js units='{'
  shift
  rm -rf "$dir"
  mkdir -p "$dir/assets/units" "$dir/assets/art" "$dir/assets/music"
  js=assets/$(stamped "code $version" index js)
  printf 'console.log("%s")' "$version" > "$dir/$js"
  for pair in "$@"; do
    name=${pair%%=*} image=${pair#*=}
    printf %s "$image" > "$dir/assets/units/$(stamped "$image" "$name" webp)"
    units+="\"$name\":{\"file\":\"units/$(stamped "$image" "$name" webp)\"},"
  done
  printf '%s}' "${units%,}" > "$dir/assets/units/units.json"
  printf '{}' > "$dir/assets/art/art.json"
  printf '{"tracks":[]}' > "$dir/assets/music/manifest.json"
  printf 'musique' > "$dir/assets/music/menu.$(printf musique | sha256sum | cut -c 1-10).ogg"
  printf 'licences' > "$dir/licences.txt"
  printf '{"version":"%s"}' "$version" > "$dir/version.json"
  printf '<!doctype html><title>TaperTou</title><script type="module" crossorigin src="./%s"></script><div id="app"></div>' "$js" > "$dir/index.html"
  archive "$version" "$dir"
}
archive() { # version, dossier : écrit le paquet et son annonce
  local out=$lab/github/$1
  mkdir -p "$out"
  (cd "$2" && find . -mindepth 1 -printf '%P\n' | sort | tar --no-recursion --owner=0 --group=0 --numeric-owner -czf "$out/TaperTou-$1-web.tar.gz" -T -)
  announce "$1"
}
announce() { # version [empreinte]
  local file=$lab/github/$1/TaperTou-$1-web.tar.gz
  printf '{\n  "version": "%s",\n  "file": "TaperTou-%s-web.tar.gz",\n  "sha256": "%s",\n  "size": %s\n}\n' \
    "$1" "$1" "${2:-$(sha256sum < "$file" | cut -d ' ' -f 1)}" "$(stat -c %s "$file")" > "$lab/github/$1/latest-web.json"
}
publish() { rm -rf "$lab/github/latest"; cp -r "$lab/github/$1" "$lab/github/latest"; }
heavy() { # octets : alourdit la 1.0.0 d'une image de cette taille
  head -c "$1" /dev/urandom > "$lab/build/1.0.0/assets/art/gros.0123456789.webp"
  archive 1.0.0 "$lab/build/1.0.0"
  publish 1.0.0
}

# ── Les outils ──

get() { # chemin [options de curl] : corps de la réponse, puis « code type » sur la dernière ligne
  local path=$1
  shift
  curl -sk --resolve loicdelaunay.com:443:127.0.0.1 -w '\n%{http_code} %{content_type}' "$@" "https://loicdelaunay.com$path"
}
neighbours() { # ce que répondent les voisins, en entier
  local path
  for path in / /absent /photo/2024/chat /style.css /moto-coop /moto-coop/jeu.js; do echo "$path : $(get "$path" | tr '\n' ' ')"; done
  echo "http : $(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' --resolve loicdelaunay.com:80:127.0.0.1 http://loicdelaunay.com/tapertou/)"
  echo "autre projet : $(curl -s --resolve autre.test:80:127.0.0.1 http://autre.test/x)"
}
# Tout ce que le script pourrait toucher hors de son dossier.
landscape() {
  local places=(/etc /srv /opt/tapertou-server /usr/local/lib/tapertou /var/backups /var/spool /var/www /root)
  find "${places[@]}" -path /srv/tapertou -prune -o -type d -printf '%p/ %m %u:%g\n' -o -printf '%p %y %m %u:%g %T@ %l\n' 2> /dev/null | sort
  find "${places[@]}" -path /srv/tapertou -prune -o -type f -exec md5sum {} + 2> /dev/null | sort -k 2
}

failures=0
check() { # libellé, commande...
  local label=$1
  shift
  if "$@" > "$lab/check.log" 2>&1; then echo "  ✓ $label"; else echo "  ✗ $label"; tail -n 12 "$lab/check.log" "$lab/sortie" | sed 's/^/      /'; failures=$((failures + 1)); fi
}
run() { # lance l'installateur, garde sa sortie et son code
  bash "$installer" "$@" > "$lab/sortie" 2>&1
  code=$?
  sed 's/^/    | /' "$lab/sortie"
}
says() { grep -qF -- "$1" "$lab/sortie"; }
serves() { [[ $(get /tapertou/version.json) == *"\"$1\""* ]]; }
file_of() { # version, image : adresse de cette image
  printf '/tapertou/assets/units/%s' "$(cd "$lab/build/$1/assets/units" && echo "$2".*)"
}
answers() { [[ $(get "$1" | tail -n 1) == "$2"* ]]; }
same_as_before() { diff "$lab/avant" <(landscape); }
same_neighbours() { diff "$lab/voisins" <(neighbours); }
one_line_added() { [[ $(diff "$lab/site" "$site" | grep '^[<>]') == '>     include /etc/nginx/snippets/tapertou.conf; # TaperTou (deploy/web/install.sh)' ]]; }
untouched() { check "le fichier du site est intact" cmp "$lab/site" "$site"; check "rien n'a changé hors de /srv/tapertou" same_as_before; check "les voisins répondent pareil" same_neighbours; }
nothing_left() { untouched; check "aucun dossier laissé dans /srv" test ! -e /srv/tapertou; }

snapshot() { landscape > "$lab/avant"; neighbours > "$lab/voisins"; cp "$site" "$lab/site"; }
refused() { # libellé : l'installateur a refusé, et tout est resté comme avant
  check "$1" test "$code" = 1
  nothing_left
}
slow_run() { # lance l'installateur derrière un réseau lent, et rend la main pendant le téléchargement
  heavy "$1"
  touch "$lab/github/lent"
  setsid bash "$installer" > "$lab/sortie" 2>&1 &
  sleep 1.5
}
end_of_run() { # attend l'installateur lancé en arrière-plan
  wait $! 2> /dev/null
  code=$?
  rm -f "$lab/github/lent"
  sed 's/^/    | /' "$lab/sortie"
}
close_site() { # nginx accepte tout, mais le site refuse nos pages : seule la vérification finale peut le voir
  sed -i 's|^    gzip off;$|&\n    if ($uri ~ ^/tapertou) { return 403; }|' "$site"
  touch -d '1 hour ago' "$site"
  restart_nginx
}

# ── Les essais ──

try_first_install() {
  run --check
  check "--check réussit" test "$code" = 0
  check "--check montre la ligne qui serait ajoutée" says '+    include /etc/nginx/snippets/tapertou.conf;'
  nothing_left
  run
  check "installation réussie" test "$code" = 0
  check "version 1.0.0 en ligne" serves 1.0.0
  check "une seule ligne ajoutée au fichier du site" one_line_added
  check "les voisins répondent pareil" same_neighbours
  diff "$lab/avant" <(landscape) | grep '^[<>]' | sed 's/^/    /'
}

try_same_again() {
  run
  snapshot
  local before
  before=$(find /srv/tapertou -printf '%p %T@ %i\n' | sort | md5sum)
  run
  check "deuxième passage réussi" test "$code" = 0
  check "il dit que rien n'a changé" says "TaperTou 1.0.0 est déjà en ligne"
  untouched
  check "rien n'a bougé dans /srv/tapertou" test "$(find /srv/tapertou -printf '%p %T@ %i\n' | sort | md5sum)" = "$before"
}

try_recipe() {
  run
  local js
  js=/tapertou/$(get /tapertou/ | grep -o 'assets/index\.[0-9a-f]*\.js')
  headers() { curl -sk --compressed -o /dev/null -D - --resolve loicdelaunay.com:443:127.0.0.1 "$@" | tr -d '\r'; }
  has() { local want=$1; shift; headers "$@" | grep -ixF -- "$want"; }
  lacks() { local want=$1; shift; ! headers "$@" | grep -i -- "$want"; }
  local url=https://loicdelaunay.com
  check "/tapertou mène à /tapertou/, paramètres compris" has 'location: /tapertou/?a=1' "$url/tapertou?a=1"
  check "la page n'est jamais gardée sans redemander" has 'cache-control: no-cache' "$url/tapertou/"
  check "version.json non plus" has 'cache-control: no-cache' "$url/tapertou/version.json"
  check "les manifestes non plus" has 'cache-control: no-cache' "$url/tapertou/assets/units/units.json"
  check "un fichier à empreinte est gardé un an" has 'cache-control: public, max-age=31536000, immutable' "$url$js"
  check "une erreur n'est jamais gardée" lacks immutable "$url/tapertou/assets/nulle-part.0123456789.js"
  check "politique de contenu sur la page" has "content-security-policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' data: blob:; worker-src 'self' blob:; connect-src 'self' data: blob: wss://loicdelaunay.com; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'" "$url/tapertou/"
  check "politique de contenu sur le code" has 'x-content-type-options: nosniff' "$url$js"
  check "pas de politique du site mélangée à la nôtre" lacks "default-src 'none'" "$url/tapertou/"
  check "la règle du site sur les .js ne passe pas devant" lacks x-regle-du-site "$url$js"
  check "fichier absent : 404, pas la page du site" answers /tapertou/nulle-part.png 404
  check "pas de liste des fichiers" test "$(get /tapertou/assets/ | tail -n 1 | cut -c 1-2)" = 40
  check "fichiers cachés refusés" answers /tapertou/.htaccess 404
  check "ni POST ni DELETE" test "$(get /tapertou/ -X POST -d x | tail -n 1 | cut -c 1-3)$(get "$js" -X DELETE | tail -n 1 | cut -c 1-3)" = 403403
  check "HEAD marche" has 'content-type: text/html; charset=utf-8' -I "$url/tapertou/"
  local way
  for way in ../../LISEZMOI.txt %2e%2e/%2e%2e/LISEZMOI.txt ..%2f..%2fLISEZMOI.txt; do
    check "pas de sortie du dossier par $way" test -z "$(get "/tapertou/$way" --path-as-is | grep 'TaperTou, version web')"
  done
  printf 'x' > /srv/tapertou/www/tapertou/assets/essai.0123456789.woff2
  check "type des polices" answers /tapertou/assets/essai.0123456789.woff2 '200 font/woff2'
  ln -s /etc/hostname /srv/tapertou/www/tapertou/voisin.txt
  chown -h nobody /srv/tapertou/www/tapertou/voisin.txt
  check "un lien vers le fichier d'un autre est refusé" test "$(get /tapertou/voisin.txt | tail -n 1 | cut -c 1-3)" = 403
}

try_rate_limits() {
  # Le site limite le nombre de requêtes par visiteur : le jeu, qui demande des dizaines de fichiers d'un coup, doit y échapper.
  sed -i 's|^map |limit_req_zone $binary_remote_addr zone=essai:1m rate=1r/s;\n&|; s|^    gzip off;$|&\n    limit_req zone=essai burst=20 nodelay;|' "$site"
  restart_nginx
  run
  check "installation réussie" test "$code" = 0
  local image
  image=https://loicdelaunay.com$(file_of 1.0.0 lola)
  burst() { # adresse : soixante demandes à la fois, et combien de chaque réponse
    local many=() i
    for i in {1..60}; do many+=("$1?$i" -o /dev/null); done
    curl -sk --parallel --parallel-immediate --resolve loicdelaunay.com:443:127.0.0.1 -w '%{http_code}\n' "${many[@]}" | sort | uniq -c | tr -s ' '
  }
  check "soixante images d'un coup : toutes servies" test "$(burst "$image")" = ' 60 200'
  check "le reste du site est toujours protégé" test "$(burst https://loicdelaunay.com/ | grep -c ' 503')" = 1
}

try_new_version() {
  package 1.1.0 lola="lola deux" kevin="kevin un"
  package 1.2.0 lola="lola trois" kevin="kevin un"
  package 1.3.0 lola="lola quatre" kevin="kevin un"
  run
  local old inode workers
  old=$(file_of 1.0.0 lola)
  workers=$(cat /proc/"$(cat /run/nginx.pid)"/task/*/children)
  inode=$(stat -c %i "/srv/tapertou/www$(file_of 1.0.0 kevin)")
  snapshot
  publish 1.1.0
  run
  check "1.1.0 en ligne" serves 1.1.0
  untouched
  check "nginx n'a même pas été rechargé" test "$(cat /proc/"$(cat /run/nginx.pid)"/task/*/children)" = "$workers"
  check "une page ouverte sur 1.0.0 trouve encore ses images" answers "$old" 200
  check "l'image inchangée est le même fichier sur le disque" test "$(stat -c %i "/srv/tapertou/www$(file_of 1.1.0 kevin)")" = "$inode"
  publish 1.2.0
  run
  check "1.2.0 en ligne" serves 1.2.0
  check "les images de 1.1.0 restent" answers "$(file_of 1.1.0 lola)" 200
  check "celles de 1.0.0 sont parties : une seule génération" answers "$old" 404
  publish 1.3.0
  run
  check "seules les deux versions précédentes sont gardées" test "$(cd /srv/tapertou/releases && echo */ | sed 's/-[0-9a-f]*//g')" = '1.1.0/ 1.2.0/ 1.3.0/'
  run --back
  check "--back remet 1.2.0" serves 1.2.0
  check "une page ouverte sur 1.3.0 trouve encore ses images" answers "$(file_of 1.3.0 lola)" 200
  check "l'image propre à 1.1.0 n'est pas revenue avec" answers "$(file_of 1.1.0 lola)" 404
  run --back
  check "--back une deuxième fois remet 1.3.0" serves 1.3.0
  untouched
}

try_wrong_checksum() {
  announce 1.0.0 "$(printf x | sha256sum | cut -d ' ' -f 1)"
  publish 1.0.0
  run
  refused "mauvaise empreinte refusée"
  package 1.0.0 lola="lola un"
  publish 1.0.0
  run
  package 1.1.0 lola="lola deux"
  announce 1.1.0 "$(printf y | sha256sum | cut -d ' ' -f 1)"
  publish 1.1.0
  snapshot
  run
  check "mauvaise empreinte refusée pendant une mise à jour" test "$code" = 1
  untouched
  check "1.0.0 est toujours en ligne" serves 1.0.0
  check "rien ne reste de 1.1.0" test -z "$(find /srv/tapertou -name '*1.1.0*' -o -name '.*')"
}

try_odd_archives() {
  local file=$lab/github/1.0.0/TaperTou-1.0.0-web.tar.gz dir=$lab/build/1.0.0 odd
  for odd in lien lien-dur parent absolu cache espace tube fourmis baleine; do
    rm -rf "$dir"/assets/art/x*
    case $odd in
      lien) ln -s /etc/passwd "$dir/assets/art/x.png"; tar -C "$dir" -czf "$file" index.html version.json assets ;;
      lien-dur) echo a > "$dir/assets/art/xa"; ln "$dir/assets/art/xa" "$dir/assets/art/xb"; tar -C "$dir" -czf "$file" index.html version.json assets ;;
      parent) tar -C "$dir" -czPf "$file" version.json index.html --transform 's,^index.html$,assets/../../../../etc/cron.d/x,' ;;
      absolu) tar -C "$dir" -czPf "$file" version.json index.html --transform 's,^index.html$,/etc/cron.d/x,' ;;
      cache) echo a > "$dir/assets/art/.x"; tar -C "$dir" -czf "$file" index.html version.json assets; rm "$dir/assets/art/.x" ;;
      espace) echo a > "$dir/assets/art/x y"; tar -C "$dir" -czf "$file" index.html version.json assets ;;
      tube) mkfifo "$dir/assets/art/x"; tar -C "$dir" -czf "$file" index.html version.json assets ;;
      # Quelques centaines de Ko à télécharger, mais bien plus une fois ouverts.
      fourmis) touch "$dir"/assets/art/x{1..20000}; tar -C "$dir" -czf "$file" index.html version.json assets ;;
      baleine) truncate -s 2G "$dir/assets/art/x"; tar -C "$dir" -cSzf "$file" index.html version.json assets ;;
    esac
    announce 1.0.0
    publish 1.0.0
    run
    refused "archive refusée : $odd"
  done
  head -c 300 "$file" > "$file.court"
  mv "$file.court" "$file"
  announce 1.0.0
  publish 1.0.0
  run
  refused "archive tronquée refusée"
  package 1.0.0 lola="lola un"
  printf '%20000s' >> "$lab/github/1.0.0/latest-web.json"
  publish 1.0.0
  run
  refused "annonce démesurée refusée"
}

try_nginx_already_broken() {
  echo 'server { listen 80; server_name casse.test; directive_inconnue; }' > /etc/nginx/sites-enabled/casse
  snapshot
  run
  refused "nginx déjà cassé par un autre : refus"
  check "il dit que ça ne vient pas de lui" says "sans que j'y sois pour rien"
  run --uninstall
  check "désinstaller est refusé aussi" test "$code" = 1
  rm /etc/nginx/sites-enabled/casse
}
try_nginx_rejects_us() {
  # Le site a déjà un /tapertou/ à lui : notre recette ferait doublon.
  sed -i 's|^    location / {$|    location ^~ /tapertou/ { return 204; }\n&|' "$site"
  reload_nginx
  sleep 1.2
  snapshot
  run
  refused "nginx refuse notre recette : essai à blanc, rien d'écrit"
  check "il donne la raison de nginx" says duplicate
  # Même chose là où l'essai à blanc est impossible : le refus arrive après l'écriture.
  printf '#!/bin/sh\nexit 1\n' > "$lab/unshare"
  chmod +x "$lab/unshare"
  mount --bind "$lab/unshare" /usr/bin/unshare
  run
  umount /usr/bin/unshare
  refused "nginx refuse notre recette une fois écrite : tout est remis"
}
try_closed_site() {
  close_site
  snapshot
  run
  refused "la page ne répond pas : tout est remis"
}
try_nginx_keeps_old_config() {
  # nginx -t est content, mais le vrai nginx ne peut pas prendre la nouvelle configuration : il garde l'ancienne sans le dire.
  # Une adresse et « toutes les adresses » ne se partagent pas un port : on passe de l'une à l'autre, d'où que l'on parte.
  local other=443
  [[ $https != 443 ]] || other=127.0.0.1:443
  sed -i "s/^    listen $https ssl;$/    listen $other ssl;/" "$site"
  touch -d '1 hour ago' "$site"
  snapshot
  run
  refused "nginx garde son ancienne configuration : tout est remis"
  check "il le dit" says "garde son ancienne configuration"
}
try_failed_rollback() {
  # Pendant les vérifications, un autre projet casse la configuration de nginx : il ne peut plus revenir en arrière tout seul.
  close_site
  snapshot
  (until grep -q tapertou.conf "$site"; do sleep 0.05; done; sleep 2; echo casse > /etc/nginx/sites-enabled/casse) &
  run
  wait
  rm /etc/nginx/sites-enabled/casse
  check "il échoue, et prévient qu'il n'a pas tout remis" says "ATTENTION : je n'ai pas tout remis comme avant"
  nothing_left
}
try_power_cut() {
  # Tué net, d'abord pendant le téléchargement, puis pendant les vérifications, sans pouvoir ranger : relancer doit suffire.
  slow_run 400000
  kill -KILL -$!
  end_of_run
  close_site
  setsid bash "$installer" > /dev/null 2>&1 &
  until grep -q tapertou.conf "$site"; do sleep 0.05; done
  sleep 2
  kill -KILL -$!
  wait $! 2> /dev/null
  check "nginx pourrait redémarrer tel quel" nginx -t
  sed -i '/return 403/d' "$site"
  touch -d '1 hour ago' "$site"
  restart_nginx
  run
  check "relancer suffit" serves 1.0.0
  check "rien ne traîne" test -z "$(find /etc/nginx /srv/tapertou -name '.t*')"
  run --uninstall
  check "le fichier du site est revenu à l'octet près" cmp "$lab/site" "$site"
}
try_killed_before_reload() {
  # Tué net entre l'écriture de la ligne et le rechargement : tout est sur le disque, mais nginx n'en sait rien.
  run
  cp "$site" "$lab/avec-la-ligne"
  cp "$snippet" "$lab/recette"
  run --uninstall > /dev/null
  sleep 3
  cp "$lab/recette" "$snippet"
  cat "$lab/avec-la-ligne" > "$site"
  run
  check "il ne recharge pas à la légère un fichier qui vient de changer" says "systemctl reload nginx"
  touch -d '1 hour ago' "$site"
  run
  check "sinon, relancer suffit" serves 1.0.0
  cp "$lab/site" "$site"
  touch -d '1 hour ago' "$site"
  run --uninstall
  check "même chose pour la désinstallation : /tapertou/ est rendu au site" test "$(get /tapertou/version.json | head -n 1)" = "Bienvenue sur le site /tapertou/version.json"
}
try_unloaded_changes() {
  sleep 3
  echo '# en plein travail' >> /etc/nginx/sites-enabled/autre-projet
  snapshot
  run
  refused "un autre projet a des changements pas encore chargés : refus"
  check "il dit lequel" says /etc/nginx/sites-enabled/autre-projet
}

try_disk_full() {
  heavy 30000000
  mkdir /srv/tapertou
  mount -t tmpfs -o size=400m tmpfs /srv/tapertou
  run
  check "il resterait trop peu de place aux voisins : refus avant de télécharger" test "$code" = 1
  check "il dit combien il en faut" says "Mo libres"
  untouched
  check "rien n'est resté dans le dossier" test -z "$(ls -A /srv/tapertou)"
  # Le disque se remplit pendant le travail.
  mount -o remount,size=600m /srv/tapertou
  (until [[ -s /srv/tapertou/.travail/paquet ]]; do sleep 0.01; done; mount -o remount,size=40m /srv/tapertou) &
  run
  wait
  check "disque plein en plein travail : refus" test "$code" = 1
  untouched
  check "rien n'est resté dans le dossier" test -z "$(ls -A /srv/tapertou)"
  umount /srv/tapertou
  rmdir /srv/tapertou
}

tiny_disk() { # dossier : le met sur un disque à lui, plein à ras bord
  mkdir -p "$lab/avant-disque"
  cp -a "$1/." "$lab/avant-disque/"
  mount -t tmpfs -o size=256k tmpfs "$1"
  cp -a "$lab/avant-disque/." "$1/"
  rm -r "$lab/avant-disque"
  head -c 1000000 /dev/zero > "$1/.plein" 2> /dev/null
}
try_etc_full() {
  # Plus un octet là où se trouve le fichier du site, puis là où va la recette : rien ne doit disparaître.
  local place
  for place in /etc/nginx/sites-available /etc/nginx/snippets; do
    tiny_disk "$place"
    snapshot
    run
    refused "$place plein : refus"
    check "il dit ce qu'il n'a pas pu écrire" says "Je n'arrive pas à écrire $place"
    umount "$place"
  done
}
try_read_only() {
  # Le disque du fichier du site passe en lecture seule pendant les vérifications : la ligne ne peut plus être retirée. La recette
  # doit alors rester, sinon nginx ne redémarrerait plus.
  close_site
  tiny_disk /etc/nginx/sites-available
  rm /etc/nginx/sites-available/.plein
  (until grep -q tapertou.conf "$site"; do sleep 0.05; done; sleep 2; mount -o remount,ro /etc/nginx/sites-available) &
  run
  wait
  check "il échoue, et prévient qu'il n'a pas tout remis" says "ATTENTION : je n'ai pas tout remis comme avant"
  check "nginx pourrait redémarrer tel quel" nginx -t
  check "la copie datée est toujours là" test -n "$(ls /var/backups/tapertou)"
  umount /etc/nginx/sites-available
}

try_every_failure() {
  # Une panne à chaque commande du script, l'une après l'autre : elle échoue sans rien faire. À la fin, soit le jeu est en ligne, soit tout
  # est resté comme avant ; jamais entre les deux, et jamais aux dépens des voisins.
  local k spy=$lab/panne.sh wrong=''
  cat > "$spy" << 'END'
# Lu par bash avant le script : compte ses commandes, et fait échouer celle de rang FAULT.
[[ $0 == */install.sh ]] || return 0
its_turn() {
  local n
  exec 8>> "$COUNT.verrou" # les commandes d'un même tube comptent en même temps
  command flock 8
  n=$(($(< "$COUNT") + 1))
  echo "$n" > "$COUNT"
  exec 8>&-
  ((n == FAULT))
}
for c in awk basename cat chmod cmp comm cp curl date df dirname find flock grep head ln ls mkdir mktemp mv nginx readlink rm rmdir sed sha256sum sort stat sync systemctl tail tar touch tr unshare xargs; do
  eval "$c() { if its_turn; then return 1; fi; command $c \"\$@\"; }"
done
END
  for ((k = 1; ; k++)); do
    reset_world
    echo 0 > "$lab/compte"
    FAULT=$k COUNT=$lab/compte BASH_ENV=$spy bash "$installer" > "$lab/sortie" 2>&1
    (($(< "$lab/compte") >= k)) || break # il n'y a pas tant de commandes : on les a toutes essayées
    if [[ -e /srv/tapertou ]]; then serves 1.0.0 && one_line_added; else same_as_before > /dev/null; fi || wrong+=" $k:état"
    nginx -t 2> /dev/null || wrong+=" $k:nginx"
    same_neighbours > /dev/null || wrong+=" $k:voisins"
  done
  check "$((k - 1)) commandes, $((k - 1)) pannes, jamais rien de cassé$wrong" test "$k" -gt 50 -a -z "$wrong"
}

try_two_at_once() {
  slow_run 200000
  local first=$!
  bash "$installer" > "$lab/deuxieme" 2>&1
  check "le deuxième refuse tout de suite" test $? = 1
  check "il dit pourquoi" grep -q "Une autre installation est en cours" "$lab/deuxieme"
  wait "$first"
  check "le premier finit son travail" test $? = 0
  rm "$lab/github/lent"
  check "1.0.0 en ligne" serves 1.0.0
}
try_hangup() {
  slow_run 400000
  kill -HUP -$!
  end_of_run
  refused "connexion coupée en plein téléchargement : tout est remis"
}

try_foreign_files() {
  mkdir /srv/tapertou
  echo "à quelqu'un d'autre" > /srv/tapertou/important
  run
  check "dossier d'un autre : refus" test "$code" = 1
  untouched
  check "son contenu est intact" test "$(cat /srv/tapertou/important)" = "à quelqu'un d'autre"
  run --uninstall
  check "désinstaller n'y touche pas non plus" test -f /srv/tapertou/important
  rm -r /srv/tapertou
  echo '# à un autre projet' > "$snippet"
  snapshot
  run
  refused "recette d'un autre, sous notre nom : refus"
  run --uninstall
  check "désinstaller n'y touche pas non plus" grep -q 'un autre projet' "$snippet"
}

try_uninstall() {
  run
  run --uninstall
  check "désinstallation réussie" test "$code" = 0
  check "le fichier du site est revenu à l'octet près" cmp "$lab/site" "$site"
  check "recette et dossier partis" test ! -e "$snippet" -a ! -e /srv/tapertou
  check "les voisins répondent pareil" same_neighbours
  check "/tapertou/ est rendu au site" answers /tapertou/ 200
  diff "$lab/avant" <(landscape) | grep '^[<>]' | sed 's/^/    /'
  run --uninstall
  check "une deuxième fois ne fait rien de plus" test "$code" = 0
}

try_site_shapes() {
  # D'autres façons d'écrire le même fichier. Chaque fois : une ligne, au bon endroit, et le fichier d'origine à la désinstallation.
  local form
  for form in sans-motocoop fichier-direct adresse deux-blocs accolades sans-fin-de-ligne windows; do
    write_site > "$site"
    rm -f /etc/nginx/sites-enabled/loicdelaunay.com
    ln -s "$site" /etc/nginx/sites-enabled/loicdelaunay.com
    case $form in
      sans-motocoop) sed -i '/moto-coop/d' "$site" ;;
      fichier-direct) mv "$site" /etc/nginx/sites-enabled/loicdelaunay.com; site=/etc/nginx/sites-enabled/loicdelaunay.com ;;
      adresse) sed -i 's/^    listen 443 ssl;$/    listen 127.0.0.1:443 ssl;/' "$site" ;;
      deux-blocs) # www à part, et un bloc HTTPS de plus au même nom, sur un autre port
        sed -i 's/^    server_name www.loicdelaunay.com loicdelaunay.com;$/    server_name loicdelaunay.com;/' "$site"
        printf 'server {\n    listen '"$https"' ssl;\n    server_name www.loicdelaunay.com;\n    ssl_certificate %s;\n    ssl_certificate_key %s;\n    return 301 https://loicdelaunay.com$request_uri;\n}\nserver { listen 8444 ssl; server_name loicdelaunay.com; ssl_certificate %s; ssl_certificate_key %s; }\n' \
          "$lab/loicdelaunay.com."{crt,key,crt,key} >> "$site" ;;
      accolades) # des accolades et des points-virgules là où nginx n'en tient pas compte
        sed -i 's|^    # Les autres jeux$|    # } un commentaire { ; include /etc/nginx/snippets/tapertou.conf;\n    add_header X-Essai "} ; { # \\" fin" always;\n    set $a "${uri}}";|; s|^    server_name www.loicdelaunay.com loicdelaunay.com;$|    server_name\n        www.loicdelaunay.com\n        "loicdelaunay.com";|; s|^server {$|server\n{|' "$site" ;;
      sans-fin-de-ligne) truncate -s -1 "$site" ;;
      windows) sed -i 's/$/\r/' "$site" ;;
    esac
    nginx -t 2> "$lab/nginx-t" || { check "$form : le décor est valable" cat "$lab/nginx-t" /dev/null/x; continue; }
    restart_nginx
    snapshot
    run > /dev/null
    check "$form : 1.0.0 en ligne" serves 1.0.0
    check "$form : une seule ligne en plus" test "$(diff "$lab/site" "$site" | grep -c '^>')$(diff "$lab/site" "$site" | grep -c '^<')" = 10
    check "$form : les voisins répondent pareil" same_neighbours
    run --uninstall > /dev/null
    check "$form : fichier rendu à l'octet près" cmp "$lab/site" "$site"
    site=/etc/nginx/sites-available/loicdelaunay.com
  done
  rm -f /etc/nginx/sites-enabled/loicdelaunay.com
  ln -s "$site" /etc/nginx/sites-enabled/loicdelaunay.com
}

try_work_of_others() {
  # Pendant notre téléchargement, l'installateur d'un autre jeu ajoute sa propre ligne : elle doit survivre.
  slow_run 200000
  sed -i 's|^    # Les autres jeux$|&\n    location = /nouveau-jeu { return 204; }|' "$site"
  reload_nginx
  end_of_run
  check "installation réussie" test "$code" = 0
  check "la ligne de l'autre jeu est toujours là" answers /nouveau-jeu 204
  check "1.0.0 en ligne" serves 1.0.0
}

try_old_recipe() {
  # Une mise à jour change la recette, puis échoue : l'ancienne recette revient, et l'ancienne version avec.
  run
  echo '# ancienne recette' >> "$snippet"
  reload_nginx
  package 1.1.0 lola="lola deux"
  sed -i 's/index\./autre./' "$lab/build/1.1.0/index.html"
  archive 1.1.0 "$lab/build/1.1.0"
  publish 1.1.0
  sleep 1.2
  snapshot
  run
  check "page cassée : refus" test "$code" = 1
  check "1.0.0 de retour en ligne" serves 1.0.0
  check "l'ancienne recette aussi" grep -q '^# ancienne recette' "$snippet"
  untouched
  package 1.1.0 lola="lola deux"
  publish 1.1.0
  run
  check "bonne version : la recette est remise à jour" test "$code$(grep -c 'ancienne recette' "$snippet")" = 00
  check "rien ne traîne à côté des fichiers de nginx" test -z "$(find /etc/nginx -name '.tapertou*')"
}

try_local_archive() {
  cp "$lab/github/1.0.0/TaperTou-1.0.0-web.tar.gz" "$lab/"
  run --archive "$lab/TaperTou-1.0.0-web.tar.gz"
  check "un paquet apporté à la main s'installe" serves 1.0.0
  check "son empreinte est affichée" says "$(sha256sum < "$lab/TaperTou-1.0.0-web.tar.gz" | cut -d ' ' -f 1)"
  package 1.1.0 lola="lola deux"
  announce 1.1.0 "$(printf x | sha256sum | cut -d ' ' -f 1)"
  snapshot
  run --archive "$lab/github/1.1.0/TaperTou-1.1.0-web.tar.gz"
  check "l'annonce posée à côté fait foi" test "$code" = 1
  untouched
  rm "$lab/TaperTou-1.0.0-web.tar.gz"
}

try_small_troubles() {
  # Sortie coupée (« install.sh | head -1 ») : le script s'arrête, et range derrière lui.
  bash "$installer" 2> "$lab/sortie" | head -c 1 > /dev/null
  run --check
  check "le serveur est resté en état" test "$code" = 0
  # Des fichiers effacés à la main : relancer répare.
  run
  rm "/srv/tapertou/www$(file_of 1.0.0 lola)"
  run
  check "relancer répare un dossier abîmé" answers "$(file_of 1.0.0 lola)" 200
  rm "$snippet"
  run
  check "recette effacée à la main : il dit quoi faire" says "touch $snippet"
  touch "$snippet"
  run
  check "et répare ensuite" serves 1.0.0
}

try_sick_site() {
  kill "$(cat "$lab/voisins.pid")"
  sleep 0.5
  sed -i 's|github.com:443:127.0.0.1:8443|github.com:443:127.0.0.1:9|' "$HOME/.curlrc"
  run
  check "le site répond déjà 502 : refus" test "$code" = 1
  check "rien dans /srv" test ! -e /srv/tapertou
  sed -i 's|github.com:443:127.0.0.1:9|github.com:443:127.0.0.1:8443|' "$HOME/.curlrc"
  nginx -c "$lab/voisins.conf"
}

# Le service a son propre curl : lui aussi doit trouver le faux GitHub.
service_finds_github() {
  mkdir -p /etc/systemd/system/tapertou-web.service.d
  printf '[Service]\nEnvironment=CURL_HOME=%s\n' "$HOME" > /etc/systemd/system/tapertou-web.service.d/essai.conf
  snapshot
}

try_auto() {
  [[ -d /run/systemd/system ]] || { echo "  (pas de systemd ici : essai sauté)"; return; }
  service_finds_github
  local downloads old
  tick() {
    local since
    since=$(date +%s)
    systemctl start tapertou-web.service
    code=$?
    journalctl -u tapertou-web.service --since "@$since" -n 40 -o cat --no-pager | sed 's/^/    | /'
  }

  run --auto
  check "--auto réussit" test "$code" = 0
  check "1.0.0 en ligne" serves 1.0.0
  check "la minuterie tourne" systemctl is-active tapertou-web.timer
  check "le dossier est à l'utilisateur du jeu, et rien d'autre" test -z "$(find /etc /srv /usr/local/lib/tapertou /var /root /home -xdev -user tapertou ! -path '/srv/tapertou*')"
  check "tout le dossier est à lui" test -z "$(find /srv/tapertou ! -user tapertou)"
  check "le script lancé par le service n'est pas à lui" test "$(stat -c %U:%a /usr/local/lib/tapertou/install.sh)" = root:644
  old=$(file_of 1.0.0 lola)

  package 1.1.0 lola="lola deux" kevin="kevin un"
  publish 1.1.0
  cp "$snippet" "$lab/recette"
  tick
  check "le service met 1.1.0 en ligne" serves 1.1.0
  check "une page ouverte sur 1.0.0 trouve encore ses images" answers "$old" 200
  check "nginx n'a pas été touché" cmp "$snippet" "$lab/recette"
  tick
  check "rien à faire la fois suivante" test "$code" = 0

  package 1.2.0 lola="lola trois"
  announce 1.2.0 "$(printf z | sha256sum | cut -d ' ' -f 1)"
  publish 1.2.0
  tick
  check "un paquet abîmé est refusé" test "$code" = 1
  check "1.1.0 reste en ligne" serves 1.1.0
  downloads=$(grep -c 'TaperTou-1.2.0-web.tar.gz' "$lab/github.log")
  tick
  check "et n'est pas retéléchargé toutes les 30 minutes" test "$code$(grep -c 'TaperTou-1.2.0-web.tar.gz' "$lab/github.log")" = "1$downloads"
  publish 1.0.0
  tick
  check "une version plus ancienne n'est pas remise toute seule" serves 1.1.0

  package 1.3.0 lola="lola quatre"
  publish 1.3.0
  run --archive "$lab/github/1.3.0/TaperTou-1.3.0-web.tar.gz"
  check "--archive refusé pendant les mises à jour automatiques" test "$code" = 1
  run --back
  check "--back aussi" test "$code" = 1
  run
  check "une installation normale passe par le service" serves 1.3.0
  check "le dossier reste à l'utilisateur du jeu" test -z "$(find /srv/tapertou ! -user tapertou)"

  # Ce que le service pourrait faire de pire : le même bac à sable, avec un autre programme.
  cat > /usr/local/lib/tapertou/pire.sh <<'END'
cp /bin/true /srv/tapertou/programme && chmod +x /srv/tapertou/programme && /srv/tapertou/programme && echo "a exécuté un programme du dossier"
for file in /etc/nginx/snippets/tapertou.conf /etc/nginx/x /srv/x /usr/local/lib/tapertou/install.sh /var/backups/x /root/x /home/x; do
  (echo x >> "$file") 2> /dev/null && echo "a écrit dans $file"
done
nginx -s reload 2> /dev/null && echo "a rechargé nginx"
ls /root 2> /dev/null && echo "a lu /root"
sudo -n true 2> /dev/null && echo "est devenu root"
rm -f /srv/tapertou/programme
echo fini
END
  cp /etc/systemd/system/tapertou-web.service "$lab/unite"
  sed -i 's|install.sh --update|pire.sh|' /etc/systemd/system/tapertou-web.service
  systemctl daemon-reload
  tick
  check "le bac à sable tient" test "$(journalctl -u tapertou-web.service -n 12 -o cat --no-pager | grep -E '^(a |est |fini)')" = fini
  cp "$lab/unite" /etc/systemd/system/tapertou-web.service
  rm /usr/local/lib/tapertou/pire.sh
  systemctl daemon-reload

  run --auto off
  check "--auto off réussit" test "$code" = 0
  check "plus d'utilisateur, d'unités ni de script" test -z "$(getent passwd tapertou; ls -d /etc/systemd/system/tapertou-web.{service,timer} /etc/systemd/system/timers.target.wants/tapertou* /usr/local/lib/tapertou 2> /dev/null)"
  check "le dossier est revenu à root" test -z "$(find /srv/tapertou ! -user root)"
  check "1.3.0 toujours en ligne" serves 1.3.0
  useradd --system --user-group --no-create-home --home-dir /srv/tapertou --comment 'TaperTou web' tapertou # reste d'un --auto tué net
  run --auto
  check "--auto reprend un utilisateur laissé en plan" systemctl is-active tapertou-web.timer
  run --uninstall
  check "--uninstall arrête aussi les mises à jour" test -z "$(getent passwd tapertou; ls -d /etc/systemd/system/tapertou-web.{service,timer} /usr/local/lib/tapertou /srv/tapertou 2> /dev/null)"
  check "les voisins répondent pareil" same_neighbours
  diff "$lab/avant" <(landscape) | grep '^[<>]' | grep -v ' [fl] ' | sed 's/^/    /'
}

# Le serveur de jeu en ligne : son propre installateur (deploy/server/install.sh), son service, et un joueur qui passe par nginx.
# Il faut Node, et le serveur construit par « npm run build:server » ; sans eux, cet essai est sauté.
try_relay() {
  local relay=$here/deploy/server/install.sh program=$here/release/tapertou-server.mjs log=$lab/relay before
  relay() { code=0; bash "$relay" "$@" > "$log" 2>&1 || code=$?; }
  told() { grep -qF -- "$1" "$log"; }
  probe() { node "$here/tests/tools/ws-probe.mjs" "$@"; }
  if ! command -v node > /dev/null || [[ ! -f $program ]]; then echo '  (sauté : ni Node, ni release/tapertou-server.mjs)'; return; fi
  run
  check "sans lui, son adresse répond 502 et le jeu marche" answers /tapertou-server 502
  before=$(landscape)

  relay --file "$program" --check
  check "--check ne change rien" test "$code" = 0 -a "$before" = "$(landscape)"
  relay --file "$program"
  check "s'installe" test "$code" = 0 || cat "$log"
  check "répond à travers nginx" answers /tapertou-server '200 application/json'
  check "un joueur du site y entre" test "$(probe)" = '{"t":"rooms","rooms":[]}'
  check "un autre site n'y entre pas" test "$(probe --origin https://ailleurs.test)" = 'refus 403'
  check "un jeu d'une autre époque est prévenu" has_text '"reason":"server"' "$(PROTOCOL=1 probe)"
  check "il tourne sans droits" test "$(ps -o user= -p "$(systemctl show -P MainPID tapertou-server)")" != root
  check "il garde des comptes" answers_with '"accounts":true'
  check "dans un dossier fermé aux autres" test "$(stat -Lc %a /var/lib/private/tapertou-server)" = 700
  check "un joueur y crée un compte" has_text '"recovery":' "$(probe --account create)"
  check "il n'écoute que sur cette machine" test "$(ss -ltnH 'sport = :8790' | awk '{ print $4 }')" = 127.0.0.1:8790
  check "les voisins répondent pareil" same_neighbours
  relay --file "$program"
  check "déjà là : rien à refaire" told 'tourne déjà'

  probe --play 6 > "$lab/joueur" &
  sleep 1
  { head -n 1 "$program" | sed 's/TaperTou [^,]*/TaperTou 9.9.9/'; echo 'process.exit(3);'; } > "$lab/casse.mjs"
  relay --file "$lab/casse.mjs"
  check "ne coupe pas un joueur sans prévenir" told "1 joueur(s) relié(s)"
  check "un nginx qui se recharge ne coupe pas le joueur" reload_nginx
  wait $!
  check "le joueur n'a rien senti" test "$(< "$lab/joueur")" = "resté jusqu'au bout"
  relay --file "$lab/casse.mjs" --now
  check "une version qui ne démarre pas est refusée" test "$code" = 1
  check "et l'ancienne revient" told 'de retour'
  check "avec ses comptes" answers_with '"accounts":true'
  check "un joueur y entre encore" test "$(probe)" = '{"t":"rooms","rooms":[]}'
  systemctl kill -s KILL tapertou-server
  sleep 4
  check "et le compte s'ouvre encore" has_text '"token":' "$(probe --account login)"
  check "tué net, il repart seul" test "$(probe)" = '{"t":"rooms","rooms":[]}'
  sed 's/a/b/' "$program" > "$lab/abime.mjs"
  cp "$program.sha256" "$lab/abime.mjs.sha256"
  relay --file "$lab/abime.mjs"
  check "un fichier abîmé est refusé" told 'empreinte différente'

  relay --uninstall
  check "se désinstaller n'efface pas les comptes des joueurs" test "$(ls /var/lib/private/tapertou-server | wc -l)" = 1
  check "et dit où ils sont" told 'Les comptes des joueurs restent dans'
  rm -r /var/lib/private/tapertou-server /var/lib/tapertou-server
  check "se désinstalle sans laisser de trace" test "$code" = 0 -a "$before" = "$(landscape)" || diff <(echo "$before") <(landscape) | head
  check "son adresse répond de nouveau 502" answers /tapertou-server 502
  mkdir /opt/tapertou-server
  relay --file "$program"
  check "un dossier du même nom qui n'est pas à lui est laissé" told "existe déjà"
  rmdir /opt/tapertou-server
}
# Un site installé avant le jeu en ligne, qui se met à jour tout seul : ce que tape son propriétaire pour ouvrir le jeu en ligne.
try_open_online() {
  local program=$here/release/tapertou-server.mjs
  if ! command -v node > /dev/null || [[ ! -f $program ]]; then echo '  (sauté : ni Node, ni release/tapertou-server.mjs)'; return; fi
  service_finds_github
  run --auto
  check "le site se met à jour tout seul" systemctl is-active tapertou-web.timer
  # La recette d'avant ne connaît pas l'adresse du serveur de jeu.
  sed -i '/^# Jeu en ligne/,$d; s| wss://loicdelaunay.com||' "$snippet"
  touch -d '1 hour ago' "$snippet"
  reload_nginx
  sleep 1 # les anciens processus de nginx répondent encore un instant
  check "avant, rien ne mène au serveur de jeu" not_relay
  mkdir -p "$lab/telephone"
  cp "$here/deploy/server/install.sh" "$lab/telephone/jeu.sh"
  cp "$here/deploy/web/install.sh" "$lab/telephone/site.sh"
  check "les deux installateurs, l'un après l'autre" bash -c "cd '$lab/telephone' && bash jeu.sh --file '$program' && bash site.sh"
  check "l'adresse répond" answers /tapertou-server '200 application/json'
  check "un joueur du site y entre" test "$(node "$here/tests/tools/ws-probe.mjs")" = '{"t":"rooms","rooms":[]}'
  check "la page a le droit de s'y connecter" grep -q 'wss://loicdelaunay.com' "$snippet"
  check "le site se met toujours à jour tout seul" systemctl is-active tapertou-web.timer
  check "les voisins répondent pareil" same_neighbours
  bash "$here/deploy/server/install.sh" --uninstall > /dev/null
  run --uninstall
}
answers_with() { [[ $(get /tapertou-server) == *"$1"* ]]; }
not_relay() { ! grep -q tapertou-server "$snippet" && [[ $(get /tapertou-server | tail -n 1) != 502* ]]; }
has_text() { [[ $2 == *"$1"* ]]; }

# ── Lancement : chaque essai repart d'un serveur propre ──

reset_world() {
  rm -rf /srv/tapertou /var/backups/tapertou "$snippet" "$lab/github" "$lab/build"
  mkdir -p "$lab/github" "$lab/build"
  write_site > "$site"
  touch -d '1 hour ago' "$site"
  reload_nginx
  package 1.0.0 lola="lola un" kevin="kevin un" > /dev/null
  publish 1.0.0
  sleep 0.3
  snapshot
}

[[ -d $lab ]] || { mkdir -p "$lab/github"; build_world; }
names=() without=' '
for name in "$@"; do if [[ $name == -* ]]; then without+="${name#-} "; else names+=("$name"); fi; done
((${#names[@]} > 0)) || mapfile -t names < <(declare -F | sed -n 's/^declare -f try_//p')
for name in "${names[@]}"; do
  [[ $without != *" $name "* ]] || continue
  echo "── $name"
  reset_world
  "try_$name"
done
echo
((failures == 0)) && echo "Tout va bien." || echo "$failures échec(s)."
exit $((failures > 0))
