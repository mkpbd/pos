# syntax=docker/dockerfile:1
# Enterprise POS — images for docker/compose.yaml (docker/README.md).
# Build context: the repository root.  Targets: `app` (PHP-FPM, also queue worker + scheduler) and `web` (Nginx).

ARG NODE_VERSION=22
ARG PHP_VERSION=8.4

# --- Frontend build (admin SPA, storefront, builder canvas) -------------------------------------------
FROM node:${NODE_VERSION}-bookworm-slim AS frontend
WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

# --- PDF renderer dependencies (puppeteer-core; Chrome comes from the Debian chromium package) --------
FROM node:${NODE_VERSION}-bookworm-slim AS pdf-renderer
WORKDIR /src/pdf-renderer
COPY backend/pdf-renderer/package.json backend/pdf-renderer/package-lock.json* ./
RUN PUPPETEER_SKIP_DOWNLOAD=1 npm ci --omit=dev --no-audit --no-fund

FROM node:${NODE_VERSION}-bookworm-slim AS node
FROM composer:2 AS composer

# --- PHP-FPM application ------------------------------------------------------------------------------
FROM php:${PHP_VERSION}-fpm-bookworm AS app

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        libpq-dev libicu-dev libzip-dev libpng-dev libjpeg62-turbo-dev libfreetype6-dev libwebp-dev \
        unzip git chromium fonts-noto-core fonts-noto-color-emoji \
    && docker-php-ext-configure gd --with-freetype --with-jpeg --with-webp \
    && docker-php-ext-install -j"$(nproc)" pdo_pgsql pgsql intl zip bcmath gd opcache pcntl exif \
    && rm -rf /var/lib/apt/lists/*

# Node runs the PDF renderer (backend/pdf-renderer needs Node >= 22.12; Debian's is older).
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=composer /usr/bin/composer /usr/bin/composer

COPY docker/app/php.ini /usr/local/etc/php/conf.d/99-pos.ini
COPY deploy/php/opcache.ini /usr/local/etc/php/conf.d/99-pos-opcache.ini
COPY docker/app/fpm-pool.conf /usr/local/etc/php-fpm.d/zz-pos.conf

WORKDIR /var/www/backend
COPY backend/composer.json backend/composer.lock ./
RUN composer install --no-dev --no-interaction --no-scripts --no-autoloader --prefer-dist

COPY backend/ ./
COPY --from=pdf-renderer /src/pdf-renderer/node_modules ./pdf-renderer/node_modules
COPY --from=frontend /src/frontend/dist /var/www/frontend/dist
COPY docker/app/entrypoint.sh /usr/local/bin/pos-entrypoint

RUN composer dump-autoload --optimize --no-dev --no-interaction \
    && rm -f bootstrap/cache/*.php \
    && mkdir -p storage/app/public storage/app/private storage/framework/cache/data storage/framework/sessions \
        storage/framework/views storage/logs \
    && ln -sfn ../storage/app/public public/storage \
    && chmod +x /usr/local/bin/pos-entrypoint \
    && chown -R www-data:www-data storage bootstrap/cache

USER www-data
ENTRYPOINT ["pos-entrypoint"]
CMD ["php-fpm", "--nodaemonize"]

# --- Nginx: built frontend + FastCGI to the app container --------------------------------------------
FROM nginx:1.27-alpine AS web
COPY --from=frontend /src/frontend/dist /var/www/frontend/dist
COPY deploy/nginx/snippets/pos-admin-headers.conf /etc/nginx/snippets/pos-admin-headers.conf
COPY deploy/nginx/snippets/pos-common.conf /tmp/pos-common.conf
# Same rules as production (deploy/nginx); only the paths and the PHP-FPM address differ.
RUN sed -e 's#{{APP_ROOT}}/current#/var/www#g' -e 's#unix:{{PHP_FPM_SOCKET}}#app:9000#' /tmp/pos-common.conf \
        > /etc/nginx/snippets/pos-common.conf \
    && rm /tmp/pos-common.conf \
    && mkdir -p /var/www/backend/storage/app/public /var/www/backend/public \
    && ln -sfn ../storage/app/public /var/www/backend/public/storage
COPY docker/nginx/default.conf /etc/nginx/conf.d/default.conf
