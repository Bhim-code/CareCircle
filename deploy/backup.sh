#!/bin/sh
# Daily database backup, kept for 14 days. Run by cron (see AZURE.md):
#   15 3 * * * /home/azureuser/carecircle/deploy/backup.sh >> /home/azureuser/backups/backup.log 2>&1
set -eu
cd "$(dirname "$0")"
BACKUPS="$HOME/backups"
mkdir -p "$BACKUPS"
STAMP=$(date +%Y-%m-%d_%H%M)
docker compose exec -T db pg_dump -U carecircle --format=custom carecircle > "$BACKUPS/carecircle-$STAMP.dump"
# Photos and documents too.
docker compose exec -T api tar -C /data -czf - . > "$BACKUPS/files-$STAMP.tar.gz"
find "$BACKUPS" -name 'carecircle-*.dump' -mtime +14 -delete
find "$BACKUPS" -name 'files-*.tar.gz' -mtime +14 -delete
echo "$STAMP backup done"
