#!/bin/sh
# Enterprise POS — container start (docker/README.md).
# POS_ROLE=app runs migrations, refreshes roles and then PHP-FPM; worker/scheduler only warm the config cache.
set -e
cd /var/www/backend

until php -r '
    try {
        new PDO(sprintf("pgsql:host=%s;port=%s;dbname=%s", getenv("DB_HOST"), getenv("DB_PORT"), getenv("DB_DATABASE")),
            getenv("DB_USERNAME"), getenv("DB_PASSWORD"));
    } catch (Throwable $e) { exit(1); }'; do
    echo "pos: waiting for the database..."
    sleep 2
done

mkdir -p storage/app/public storage/app/private storage/framework/cache/data storage/framework/sessions \
    storage/framework/views storage/logs

if [ "${POS_ROLE:-app}" = "app" ]; then
    if [ "${POS_RUN_MIGRATIONS:-true}" = "true" ]; then
        php artisan migrate --force --no-interaction
    fi
    php artisan pos:permissions:sync --no-interaction
fi

php artisan optimize --no-interaction

exec "$@"
