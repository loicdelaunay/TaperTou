#!/bin/bash
# Installe le serveur de jeu en ligne de TaperTou, puis le met à jour. En root, sur le serveur. Voir README.md.
#
#   bash install.sh                  installe la dernière version publiée sur GitHub
#   bash install.sh --file FICHIER   installe un fichier apporté à la main (npm run build:server)
#   bash install.sh --check          dit ce qui serait fait, sans rien changer
#   bash install.sh --now            même si des joueurs sont en pleine partie : elle s'arrêtera pour eux
#   bash install.sh --uninstall      retire le service et son programme ; les comptes des joueurs restent
#
# Il ne touche pas à nginx : l'adresse /tapertou-server fait partie de la recette posée par deploy/web/install.sh.
set -Eeuo pipefail
shopt -s inherit_errexit
umask 022
export LC_ALL=C PATH=/usr/sbin:/usr/bin:/sbin:/bin

readonly SERVICE=tapertou-server
readonly UNIT=/etc/systemd/system/$SERVICE.service
readonly BASE=/opt/$SERVICE
readonly PROGRAM=$BASE/tapertou-server.mjs
# Là où systemd range ce que le service garde (StateDirectory) : un fichier par compte.
readonly ACCOUNTS=/var/lib/private/$SERVICE
# Le même que dans la recette de nginx.
readonly PORT=8790
readonly GITHUB=https://github.com/loicdelaunay/TaperTou/releases/latest/download
readonly SIGNATURE='# TaperTou, serveur de jeu en ligne. Écrit par deploy/server/install.sh, qui réécrira ce fichier.'

say() { printf '%s\n' "$*"; }
fail() {
  explained=1
  printf '✗ %s\n' "$*" >&2
  exit 1
}

# ── Quoi qu'il arrive, remettre le serveur qui marchait ──

tmp='' explained=0 undo=''
finish() {
  local code=$1
  trap - EXIT ERR
  trap '' INT TERM HUP
  set +e
  if ((code != 0)); then
    ((explained)) || say "✗ Arrêt inattendu, ligne ${broken:-inconnue}." >&2
    if [[ $undo == first ]]; then remove; say "  Rien n'est resté installé." >&2
    elif [[ $undo == previous ]]; then
      cp -a -- "$tmp/before/program" "$PROGRAM" && cp -a -- "$tmp/before/unit" "$UNIT" && systemctl daemon-reload && systemctl restart "$SERVICE"
      if healthy; then say '  La version précédente est de retour.' >&2; else say "  ATTENTION : la version précédente ne repart pas non plus. Voir : journalctl -u $SERVICE" >&2; fi
    else say "  Rien n'a été changé." >&2; fi
  fi
  [[ -z $tmp ]] || rm -rf -- "$tmp"
  exit "$code"
}
trap 'broken=$LINENO' ERR
trap 'finish $?' EXIT
trap 'fail Interrompu.' INT TERM HUP

ours() { [[ -f $UNIT && $(head -n 1 "$UNIT") == "$SIGNATURE" ]]; }
status() { curl -fsS --noproxy '*' --max-time 3 "http://127.0.0.1:$PORT/" 2> /dev/null; }
field() { sed -n "s/.*\"$1\":\"\{0,1\}\([^,\"}]*\).*/\1/p"; }
healthy() {
  local _
  for _ in {1..50}; do
    # Le bon programme, et pas un autre qui aurait pris ce port.
    if [[ $(status | field version) == "${1:-}"* ]] && systemctl is-active --quiet "$SERVICE" && status | grep -q '"protocol":'; then return 0; fi
    sleep 0.2
  done
  return 1
}

remove() {
  systemctl disable --quiet --now "$SERVICE" 2> /dev/null || true
  rm -f -- "$UNIT"
  rm -rf -- "$BASE"
  systemctl daemon-reload
  systemctl reset-failed "$SERVICE" 2> /dev/null || true
  # Vide, le dossier des comptes n'a plus de raison d'être. Sinon, ce n'est pas à moi de l'effacer.
  if rmdir -- "$ACCOUNTS" 2> /dev/null; then rm -f -- "/var/lib/$SERVICE"; fi
}

# ── Ce qu'il faut sur la machine ──

look_around() {
  [[ -d /run/systemd/system ]] || fail 'Il me faut systemd.'
  node=$(command -v node) || fail "Il me faut Node 20 ou plus récent : « apt install nodejs », puis relance-moi."
  (($("$node" -p 'process.versions.node.split(".")[0]') >= 20)) || fail "Node $("$node" -v) est trop ancien : il me faut la version 20 ou une plus récente."
  if [[ -e $UNIT ]] && ! ours; then fail "$UNIT existe déjà et ne vient pas de moi : je n'y touche pas."; fi
  if [[ -e $BASE ]] && ! ours; then fail "$BASE existe déjà et ne vient pas de moi : je n'y touche pas."; fi
  if ! ours && [[ -n $(ss -ltnH "sport = :$PORT") ]]; then fail "Le port $PORT est déjà pris par un autre programme."; fi
}

choose_file() {
  local wanted='' got
  if [[ -n $file ]]; then
    [[ -f $file ]] || fail "Je ne trouve pas « $file »."
    cp -- "$file" "$tmp/program"
    if [[ -f $file.sha256 ]]; then wanted=$(cut -d ' ' -f 1 "$file.sha256"); fi
  else
    local download=(curl -fsSL --proto '=https' --proto-redir '=https' --connect-timeout 20 --max-time 120 --retry 3 --max-filesize 10000000)
    "${download[@]}" -o "$tmp/program" "$GITHUB/tapertou-server.mjs" || fail "GitHub ne répond pas, ou la dernière version n'a pas de serveur de jeu."
    wanted=$("${download[@]}" "$GITHUB/tapertou-server.mjs.sha256" | cut -d ' ' -f 1) || fail "L'empreinte du serveur de jeu manque sur GitHub."
  fi
  got=$(sha256sum < "$tmp/program")
  [[ -z $wanted || $got == "$wanted  -" ]] || fail "Ce fichier n'est pas celui qui est annoncé : empreinte différente."
  version=$(sed -n '1s/^\/\/ TaperTou \([0-9A-Za-z.-]*\), serveur de jeu en ligne\..*/\1/p' "$tmp/program")
  [[ -n $version ]] || fail "Ce fichier n'est pas le serveur de jeu de TaperTou."
}

# Le service n'a pas d'utilisateur à lui : systemd lui en prête un, qui n'existe que pendant qu'il tourne et ne possède rien. Il ne peut
# parler qu'à nginx, sur cette machine, et n'écrit que les comptes, dans un dossier fermé à tous les autres. Sa mémoire est bornée : les
# autres projets passent d'abord.
write_unit() {
  cat << END
$SIGNATURE
[Unit]
Description=TaperTou, serveur de jeu en ligne
Documentation=https://github.com/loicdelaunay/TaperTou/blob/main/deploy/server/README.md
After=network.target

[Service]
ExecStart=$node --max-old-space-size=256 $PROGRAM --port $PORT
Environment=NODE_ENV=production
Restart=always
RestartSec=2
TimeoutStopSec=10
DynamicUser=yes
StateDirectory=$SERVICE
StateDirectoryMode=0700
UMask=0077
MemoryMax=400M
TasksMax=64
CPUWeight=50
LimitNOFILE=4096
IPAddressDeny=any
IPAddressAllow=localhost
SocketBindDeny=any
SocketBindAllow=tcp:$PORT
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
PrivateIPC=yes
ProtectProc=invisible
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
RestrictSUIDSGID=yes
LockPersonality=yes
RemoveIPC=yes
SystemCallArchitectures=native
SystemCallFilter=@system-service
SystemCallFilter=~@privileged @resources
SystemCallErrorNumber=EPERM

[Install]
WantedBy=multi-user.target
END
}

# ── Ce qu'on peut demander ──

deploy() {
  local playing
  look_around
  choose_file
  write_unit > "$tmp/unit"
  if ours && cmp -s -- "$tmp/program" "$PROGRAM" && cmp -s -- "$tmp/unit" "$UNIT" && systemctl is-enabled --quiet "$SERVICE" && healthy "$version"; then
    say "✓ Le serveur de jeu $version tourne déjà."
    return
  fi
  playing=$(status | field players || true)
  if ((check)); then
    if ours; then say "Installé : $(status | field version || true). À installer : $version. Joueurs reliés : ${playing:-0}."
    else say "À installer : le serveur de jeu $version, dans $BASE, sur le port $PORT de cette machine, avec $node."; fi
    say "Rien n'a été changé."
    return
  fi
  if ours && ((${playing:-0} > 0 && !now)); then fail "$playing joueur(s) relié(s) : leur partie s'arrêterait. Attends un peu, ou relance-moi avec --now."; fi
  if ours; then
    mkdir -- "$tmp/before"
    cp -a -- "$PROGRAM" "$tmp/before/program"
    cp -a -- "$UNIT" "$tmp/before/unit"
    undo=previous
  else undo=first; fi
  # L'unité d'abord : c'est à elle qu'on reconnaît ce qui est à nous.
  install -m 644 -- "$tmp/unit" "$UNIT"
  mkdir -p -- "$BASE"
  install -m 644 -- "$tmp/program" "$PROGRAM.neuf"
  mv -f -- "$PROGRAM.neuf" "$PROGRAM"
  systemctl daemon-reload
  systemctl enable --quiet "$SERVICE"
  systemctl restart "$SERVICE" || true
  if ! healthy "$version"; then
    journalctl -u "$SERVICE" -n 15 -o cat --no-pager >&2 || true
    fail "Le serveur de jeu $version ne répond pas."
  fi
  undo=''
  say "✓ Le serveur de jeu $version tourne, sur le port $PORT de cette machine. Journal : journalctl -u $SERVICE"
  if status | grep -q '"accounts":false'; then say "  ATTENTION : il ne peut pas garder de comptes. Voir le journal."; fi
}

uninstall() {
  ours || fail "Le serveur de jeu n'est pas installé."
  remove
  say '✓ Le serveur de jeu est désinstallé.'
  if [[ -d $ACCOUNTS ]]; then say "  Les comptes des joueurs restent dans $ACCOUNTS. Pour les effacer pour de bon : rm -r $ACCOUNTS /var/lib/$SERVICE"; fi
}

main() {
  local action=deploy
  file='' check=0 now=0
  while (($# > 0)); do
    case $1 in
      --file) file=${2:-}; [[ -n $file ]] || fail '--file attend un fichier.'; shift ;;
      --check) check=1 ;;
      --now) now=1 ;;
      --uninstall) action=uninstall ;;
      -h | --help) sed -n '4,8s/^# *//p' "$0"; return ;;
      *) fail "Option inconnue : $1. Voir --help." ;;
    esac
    shift
  done
  ((EUID == 0)) || fail "À lancer en root : sudo bash $0"
  exec 9> /run/lock/tapertou-server
  flock -n 9 || fail 'Une autre installation est en cours : laisse-la finir.'
  tmp=$(mktemp -d)
  "$action"
}

main "$@"
