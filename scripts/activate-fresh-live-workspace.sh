# Sourced by deploy-vps.sh after an original database backup is complete.
activate_fresh_workspace() {
  local marker original fresh grant_name app_user pending env_backup
  [ "${ZEROONE_APPROVED_LIVE_RESET:-}" = 20261215 ] || return 0
  marker=.deploy-backups/live-reset-20261215.completed
  [ ! -f "$marker" ] || return 0

  original=$(compose exec -T mysql printenv MYSQL_DATABASE)
  app_user=$(compose exec -T mysql printenv MYSQL_USER)
  case "$original" in
    *_fresh_20261215) return 0 ;;
    ''|*[!a-zA-Z0-9_]*) echo 'Unexpected live database name. Reset stopped.' >&2; return 1 ;;
  esac
  case "$app_user" in
    ''|*[!a-zA-Z0-9_]*) echo 'Unexpected database login name. Reset stopped.' >&2; return 1 ;;
  esac
  [ "${#original}" -le 49 ] || { echo 'Live database name is too long for the new schema.' >&2; return 1; }
  fresh="${original}_fresh_20261215"
  [ -s "$backup" ] || { echo 'No pre-deployment backup exists. Reset stopped.' >&2; return 1; }

  grant_name=$fresh
  if [ "$(mysql_root --batch --skip-column-names --execute 'SELECT @@GLOBAL.partial_revokes')" = 0 ]; then
    grant_name=$(printf '%s' "$fresh" | sed 's/_/\\_/g')
  fi
  mysql_root --execute "CREATE DATABASE IF NOT EXISTS \`$fresh\` CHARACTER SET utf8mb4; GRANT ALL PRIVILEGES ON \`$grant_name\`.* TO '$app_user'@'%';"
  compose run --rm -T --no-deps -e DB_NAME="$fresh" -e WORKSPACE_MODE=live \
    -e RESET_SOURCE_DATABASE="$original" api node src/scripts/prepare-fresh-live-workspace.js

  env_backup=$(mktemp .deploy-backups/pre-reset-env-XXXXXX)
  cp .env "$env_backup"
  pending=$(mktemp .reset-env-XXXXXX)
  awk '!/^[[:space:]]*(export[[:space:]]+)?MYSQL_DATABASE[[:space:]]*=/' .env > "$pending"
  printf '\nMYSQL_DATABASE=%s\n' "$fresh" >> "$pending"
  mv "$pending" .env

  if ! compose up -d --wait --wait-timeout 240 api ||
     [ "$(compose exec -T api printenv DB_NAME)" != "$fresh" ]; then
    cp "$env_backup" .env
    compose up -d --wait --wait-timeout 240 api
    echo 'The fresh workspace failed to start. Restored the original live configuration.' >&2
    return 1
  fi

  printf '%s\n' "$backup" > "$marker"
  echo 'Activated the fresh live workspace. The previous database is retained in the pre-reset backup.'
}
