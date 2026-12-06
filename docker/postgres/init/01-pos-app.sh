#!/bin/sh
# Enterprise POS — first start of an empty PostgreSQL volume only (docker-entrypoint-initdb.d).
# Creates the application role and its database; the superuser stays for administration.
set -e

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
    -v app_password="$POS_DB_PASSWORD" <<'SQL'
CREATE ROLE pos_app LOGIN PASSWORD :'app_password';
CREATE DATABASE pos OWNER pos_app;
SQL
