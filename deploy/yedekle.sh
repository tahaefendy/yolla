#!/bin/sh
# Günlük yedek: veritabanı + fotoğraflar. 14 günden eskiler silinir.
# Örnek cron:  15 3 * * * /opt/yolla/deploy/yedekle.sh
set -eu
umask 077
cd "$(dirname "$0")"
mkdir -p ../backups
day=$(date +%F)
docker compose exec -T db pg_dump -U yolla -Fc yolla > "../backups/db-$day.dump.tmp"
mv "../backups/db-$day.dump.tmp" "../backups/db-$day.dump"
docker compose exec -T api tar -C /data -czf - uploads > "../backups/uploads-$day.tar.gz.tmp"
mv "../backups/uploads-$day.tar.gz.tmp" "../backups/uploads-$day.tar.gz"
find ../backups -type f -mtime +14 -delete
