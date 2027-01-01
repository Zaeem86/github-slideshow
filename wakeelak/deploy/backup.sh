#!/bin/sh
# نسخة احتياطية مضغوطة من قاعدة البيانات، وحذف ما مضى عليه أكثر من 14 يوماً.
# cron يومي:  15 3 * * * /opt/wakeelak/deploy/backup.sh >> /var/log/wakeelak-backup.log 2>&1
set -eu
cd "$(dirname "$0")/.."
mkdir -p backups
f="backups/wakeelak-$(date +%F-%H%M).sql.gz"
docker compose -f docker-compose.yml -f deploy/docker-compose.prod.yml exec -T postgres pg_dump -U postgres --clean --if-exists wakeelak | gzip > "$f.tmp"
mv "$f.tmp" "$f"
find backups -name 'wakeelak-*.sql.gz' -mtime +14 -delete
echo "$(date -Is) $f $(du -h "$f" | cut -f1)"
