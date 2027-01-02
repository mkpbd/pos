#!/usr/bin/env bash
# Enterprise POS — update a server that runs straight from a git checkout (docs/DEPLOYMENT_GUIDE.md "Update").
#
# One command instead of `git pull` and seven more steps. A pull alone leaves old routes in the cache, tables
# that do not exist yet, permissions nobody has, and the old screens: each of them looks like a bug.
# Servers with the release layout (/srv/pos/releases) use release.sh instead.
#
# What it does, in this order:
#   1. fetches the new version and builds the web app from it in a temporary folder — the shop keeps running,
#      and when the build fails nothing has changed;
#   2. backs up the database and the uploaded files (stop here with Ctrl+C or a failed backup, and nothing
#      has changed); an update that is repaired is backed up after its packages are complete, before step 3
#      changes the database;
#   3. puts the site in maintenance mode, takes over the new code, installs the PHP packages, migrates the
#      database, syncs the permissions, rebuilds the caches, switches the web app, and opens the site again;
#   4. restarts PHP-FPM (if POS_FPM_SERVICE is set) and the queue workers, and lists what needs attention.
#
# Usage:   deploy/scripts/update.sh [--force] [--no-backup] [--skip-pdf-renderer]
#   --force              run every step even when there is no new version (repairs a half-done update)
#   --no-backup          do not back up the database first
#   --skip-pdf-renderer  do not install backend/pdf-renderer (PDF exports then answer 503 PDF_UNAVAILABLE)
#
# Environment: POS_PHP (php), POS_COMPOSER (composer), POS_NPM (npm), POS_FPM_SERVICE (e.g. php8.4-fpm, needs a
# sudoers rule for `systemctl reload <service>`), POS_ASSET_KEEP_DAYS (7: for so long after an update the files
# of the web app it replaced stay, because open browser tabs may still ask for them).
#
# Run it as the user that owns the files, never as root, and inside `tmux` or `screen`: a connection that drops
# stops it half-way. Nothing secret is printed.

set -euo pipefail
umask 022

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
PHP="${POS_PHP:-php}"
COMPOSER="${POS_COMPOSER:-composer}"
NPM="${POS_NPM:-npm}"
FPM_SERVICE="${POS_FPM_SERVICE:-}"
ASSET_KEEP_DAYS="${POS_ASSET_KEEP_DAYS:-7}"
FORCE=0
BACKUP=1
SKIP_PDF=0
STEP="start"
CHANGED=0
FINISHED=0
WORK=""

die() {
    printf '\nERROR: %s\n' "$*" >&2
    exit 1
}

step() {
    STEP="$*"
    printf '\n==> [%s] %s\n' "$(date '+%H:%M:%S')" "$*"
}

run() {
    printf '    $ %s\n' "$*"
    "$@"
}

artisan() {
    (cd "$ROOT/backend" && run "$PHP" artisan "$@")
}

in_maintenance() {
    [[ -e "$ROOT/backend/storage/framework/down" ]]
}

# Whatever ends the run — a failed step, Ctrl+C, a closed connection — says how the site was left.
on_exit() {
    local status=$?
    if [[ -n "$WORK" && -d "$WORK" ]]; then
        rm -rf "$WORK"
    fi
    if [[ $FINISHED -eq 1 ]]; then
        return
    fi
    printf '\nUpdate STOPPED during: %s (exit %s)\n' "$STEP" "$status" >&2
    if [[ $CHANGED -eq 1 ]]; then
        printf 'Fix the problem, then run this again with --force: every step can be repeated.\n' >&2
    else
        printf 'This run changed nothing.\n' >&2
    fi
    if in_maintenance; then
        printf 'The site is in MAINTENANCE mode: nobody can use it. Run this again with --force, or open it as it is: cd %s/backend && %s artisan up\n' "$ROOT" "$PHP" >&2
    fi
}
trap on_exit EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP

back_up() {
    step "Back up (--no-backup leaves this out)"
    artisan pos:backup
}

# switch_web_app <new build> <folder the web server shows>
switch_web_app() {
    local new="$1" dist="$2" file
    # Which files belong to this build: the next update has to keep them for the tabs that are open then.
    (cd "$new" && find assets -type f) >"$new/.build-files"
    if [[ -d "$dist/assets" ]]; then
        # The build that is replaced now: its files stay for POS_ASSET_KEEP_DAYS from today, however old they are.
        if [[ -f "$dist/.build-files" ]]; then cat "$dist/.build-files"; else (cd "$dist" && find assets -type f); fi >"$WORK/replaced"
        # Builds before it: until their time is over.
        (cd "$dist" && find assets -type f -mtime "-$ASSET_KEEP_DAYS") >"$WORK/older"
        while IFS= read -r file; do
            if [[ -f "$dist/$file" && ! -e "$new/$file" ]]; then
                mkdir -p "$new/$(dirname "$file")"
                cp "$dist/$file" "$new/$file"
            fi
        done <"$WORK/replaced"
        while IFS= read -r file; do
            if [[ -f "$dist/$file" && ! -e "$new/$file" ]]; then
                mkdir -p "$new/$(dirname "$file")"
                cp -p "$dist/$file" "$new/$file"
            fi
        done <"$WORK/older"
    fi
    # Newer than the source files that the merge has just written: System status compares the two.
    touch "$new/index.html"
    if [[ -L "$ROOT/frontend/dist" ]]; then
        # The folder itself stays: it belongs to the web server's settings.
        find "$dist" -mindepth 1 -maxdepth 1 -exec rm -rf {} +
        cp -R -p "$new/." "$dist/"
        return
    fi
    if [[ -e "$dist" ]]; then
        mv "$dist" "$WORK/dist.old"
    fi
    mv "$new" "$dist"
}

# In a function, so that bash has read all of it before `git merge` replaces this very file.
main() {
    while [[ $# -gt 0 ]]; do
        case "$1" in
            --force) FORCE=1 ;;
            --no-backup) BACKUP=0 ;;
            --skip-pdf-renderer) SKIP_PDF=1 ;;
            -h | --help) FINISHED=1; sed -n '2,/^$/{s/^# \{0,1\}//;p}' "${BASH_SOURCE[0]}"; exit 0 ;;
            *) die "unknown option: $1 (see --help)" ;;
        esac
        shift
    done

    step "Checks"
    [[ "$ASSET_KEEP_DAYS" =~ ^[0-9]+$ ]] || die "POS_ASSET_KEEP_DAYS must be a number"
    [[ "${POS_ALLOW_ROOT:-0}" == 1 || $EUID -ne 0 ]] || die "run as the user that owns $ROOT, not as root"
    local tool
    for tool in git tar find node "$PHP" "${COMPOSER%% *}" "$NPM"; do
        command -v "$tool" >/dev/null || die "$tool is not installed (POS_PHP, POS_COMPOSER and POS_NPM name other places)"
    done
    "$PHP" -r 'exit(PHP_VERSION_ID >= 80400 ? 0 : 1);' || die "PHP 8.4 is required"
    node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=12)?0:1)' || die "Node.js 22.12 or newer is required"
    [[ -f "$ROOT/backend/.env" ]] || die "$ROOT/backend/.env is missing"
    cd "$ROOT"
    [[ -z "$(git status --porcelain --untracked-files=no)" ]] || die "files of the program were changed on this server; look at them with: git -C $ROOT status"
    local dist="$ROOT/frontend/dist"
    if [[ -L "$dist" ]]; then
        # The web server shows another folder: that one gets the new files.
        dist="$(readlink -f "$dist")" && [[ -d "$dist" && -w "$dist" ]] || die "frontend/dist is a link to a folder that is missing or that $(id -un) may not write to"
    fi
    if [[ -n "$FPM_SERVICE" ]]; then
        # Asked now and not at the last step, when the site is closed.
        sudo -n -l systemctl reload "$FPM_SERVICE" >/dev/null 2>&1 || die "$(id -un) may not reload $FPM_SERVICE. Add this line with: sudo visudo -f /etc/sudoers.d/pos
    $(id -un) ALL=(root) NOPASSWD: $(command -v systemctl) reload $FPM_SERVICE"
    fi
    local upstream
    upstream="$(git rev-parse --abbrev-ref --symbolic-full-name '@{upstream}' 2>/dev/null)" || die "this branch follows no remote branch"

    step "Fetch $upstream"
    run git fetch --quiet
    local old new
    old="$(git rev-parse HEAD)"
    new="$(git rev-parse '@{upstream}')"
    git merge-base --is-ancestor "$old" "$new" || die "this server has commits that $upstream does not have; nothing was changed"
    if [[ "$old" == "$new" && $FORCE -eq 0 ]]; then
        if in_maintenance; then
            die "the code is the newest (${new:0:12}), but an update did not finish"
        fi
        step "Already up to date (${new:0:12}). Use --force to repeat every step."
        FINISHED=1
        return
    fi
    git --no-pager log --oneline --no-decorate --max-count=20 "$old..$new" | sed 's/^/    /'

    WORK="$(mktemp -d "$ROOT/.update.XXXXXX")"
    step "Build the web app of ${new:0:12} (the shop keeps running)"
    git archive --format=tar "$new" frontend | tar -x -C "$WORK"
    # Build settings of this server, when it has any.
    local file
    for file in "$ROOT"/frontend/.env "$ROOT"/frontend/.env.local "$ROOT"/frontend/.env.production "$ROOT"/frontend/.env.production.local; do
        if [[ -f "$file" && ! -e "$WORK/frontend/$(basename "$file")" ]]; then
            cp -p "$file" "$WORK/frontend/"
        fi
    done
    (cd "$WORK/frontend" && run "$NPM" ci --no-audit --no-fund && run "$NPM" run build)
    for file in index.html storefront.html builder-canvas.html; do
        [[ -f "$WORK/frontend/dist/$file" ]] || die "the build has no $file"
    done

    # The program can only be asked for a backup while it is complete: before the new code arrives, or, when
    # a half-done update is repaired, once the packages are there.
    if [[ $BACKUP -eq 1 && "$old" != "$new" ]]; then
        back_up
    fi

    step "Maintenance mode on"
    if in_maintenance; then
        printf '    it is on already\n'
    elif [[ "$old" == "$new" ]]; then
        # With packages missing this fails, and nobody can use the site anyway.
        artisan down --retry=60 --render=errors::503 || printf '    not possible now; going on with the repair\n'
    else
        artisan down --retry=60 --render=errors::503
    fi

    step "New code"
    CHANGED=1
    # The first time the script was fetched on its own and is not part of the old version: git would refuse
    # to write over it. Bash has read all of it, so it may go.
    if ! git ls-files --error-unmatch deploy/scripts/update.sh >/dev/null 2>&1 && git cat-file -e "$new:deploy/scripts/update.sh" 2>/dev/null; then
        rm -f deploy/scripts/update.sh
    fi
    run git merge --ff-only --quiet "$new"

    step "PHP packages"
    # Caches of the old version can stop the new one from starting.
    rm -f "$ROOT"/backend/bootstrap/cache/{config,events,packages,services}.php "$ROOT"/backend/bootstrap/cache/routes-*.php
    # shellcheck disable=SC2086 # POS_COMPOSER may be a command with arguments.
    (cd "$ROOT/backend" && run $COMPOSER install --no-dev --optimize-autoloader --no-interaction --no-progress --prefer-dist)
    if [[ $SKIP_PDF -eq 0 ]]; then
        (cd "$ROOT/backend/pdf-renderer" && run env PUPPETEER_SKIP_DOWNLOAD=1 "$NPM" ci --omit=dev --no-audit --no-fund)
    fi

    if [[ $BACKUP -eq 1 && "$old" == "$new" ]]; then
        back_up
    fi

    step "Database, permissions, caches"
    artisan migrate --force
    artisan pos:permissions:sync
    [[ -e "$ROOT/backend/public/storage" ]] || artisan storage:link
    artisan optimize:clear
    artisan optimize

    step "Switch the web app"
    switch_web_app "$WORK/frontend/dist" "$dist"

    step "Restart"
    if [[ -n "$FPM_SERVICE" ]]; then
        run sudo -n systemctl reload "$FPM_SERVICE"
    else
        printf '    POS_FPM_SERVICE is not set: reload PHP-FPM yourself if the old pages stay (sudo systemctl reload php8.4-fpm)\n'
    fi
    artisan queue:restart
    artisan up
    FINISHED=1

    step "Updated ${old:0:12} -> ${new:0:12}"
    artisan pos:status || true
}

main "$@"
exit
