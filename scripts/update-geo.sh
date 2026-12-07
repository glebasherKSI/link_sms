#!/bin/sh
# Free DB-IP City Lite database (CC BY 4.0, https://db-ip.com) in MaxMind format,
# for Shlink when there is no MaxMind GeoLite2 license key. Run monthly from cron.
set -eu
cd "$(dirname "$0")/.."
mkdir -p geo
base=https://download.db-ip.com/free/dbip-city-lite
# the new month's file appears a few days into the month, so fall back to the previous one
curl -fsSL "$base-$(date +%Y-%m).mmdb.gz" -o geo/new.mmdb.gz \
  || curl -fsSL "$base-$(date -d "$(date +%Y-%m-01) -1 day" +%Y-%m).mmdb.gz" -o geo/new.mmdb.gz
gunzip -f geo/new.mmdb.gz
mv geo/new.mmdb geo/GeoLite2-City.mmdb
# a file bind mount keeps the old inode, so Shlink must be recreated to see the new file
docker compose up -d --force-recreate shlink
