#!/usr/bin/env sh
set -eu

APP_DIR="${APP_DIR:-/opt/zeroone-website}"

cd "$APP_DIR"

if [ ! -f ".env" ]; then
  echo "Missing $APP_DIR/.env. Copy .env.docker.example to .env and fill production secrets first."
  exit 1
fi

compose() {
  docker compose --env-file .env "$@"
}

mysql_root() {
  compose exec -T mysql sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql --user=root "$@"' mysql "$@"
}

compose config >/dev/null
compose build api web
compose up -d --wait --wait-timeout 180 mysql

umask 077
mkdir -p .deploy-backups
backup=$(mktemp ".deploy-backups/pre-deploy-$(date -u +%Y%m%dT%H%M%SZ)-XXXXXX")
compose exec -T mysql sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysqldump --user=root --single-transaction --no-tablespaces --databases "$MYSQL_DATABASE"' > "$backup"
echo "Created production database backup at $backup"

compose up -d --wait --wait-timeout 240 api

# MySQL restricts trigger creation while binary logging is enabled. Grant the
# existing schema user permission for migrations and restore the setting afterward.
trigger_setting=$(mysql_root --batch --skip-column-names --execute 'SELECT @@GLOBAL.log_bin_trust_function_creators')
if [ "$trigger_setting" = 0 ]; then
  trap "mysql_root --execute 'SET GLOBAL log_bin_trust_function_creators = OFF'" EXIT
  trap 'exit 1' HUP INT TERM
  mysql_root --execute 'SET GLOBAL log_bin_trust_function_creators = ON'
fi

compose exec -T -e WORKSPACE_MODE=live api npm run db:migrate
compose exec -T -e WORKSPACE_MODE=live api npm run db:migrate:finance

if [ "$trigger_setting" = 0 ]; then
  mysql_root --execute 'SET GLOBAL log_bin_trust_function_creators = OFF'
  trap - EXIT HUP INT TERM
fi

compose exec -T -e WORKSPACE_MODE=live api node <<'NODE'
const { users } = require('./src/master-data/service');
const { get } = require('./src/master-data/payout-settings');
const { ensureDefaults } = require('./src/finance/corporate-banks');
const { sequelize } = require('./src/config/database');

ensureDefaults().then(banks => {
  console.log('Bank routing configured for ' + banks.map(bank => bank.currency).sort().join(' and ') + '.');
  return Promise.all([users(), get()]);
}).then(([accounts]) => {
  console.log(`Master Data verified with ${accounts.length} admin accounts.`);
  const owner = accounts.find(account => account.ownerKey === 'alriza');
  console.log(owner?.isActive ? 'Finance owner account is active.' : 'Finance owner account requires activation.');
}).catch(error => {
  console.error('Production data verification failed.', error.statusCode === 409 ? error.message : error.original?.code || error.name);
  process.exitCode = 1;
}).finally(() => sequelize.close());
NODE

compose exec -T -e WORKSPACE_MODE=live api node src/scripts/remove-selected-overdue-bills.js
compose exec -T -e WORKSPACE_MODE=live api node src/scripts/remove-orphaned-billing-projects.js

compose up -d --wait --wait-timeout 240 --remove-orphans web
compose ps
