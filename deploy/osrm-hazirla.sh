#!/bin/sh
# Türkiye yol verisini indirip OSRM için hazırlar. Çok bellek ister; 8 GB sunucuda
# yetmezse daha güçlü bir bilgisayarda çalıştırıp deploy/osrm klasörünü kopyalayın.
set -eu
cd "$(dirname "$0")"
mkdir -p osrm
[ -f osrm/turkey-latest.osm.pbf ] ||
  curl -fL -o osrm/turkey-latest.osm.pbf https://download.geofabrik.de/europe/turkey-latest.osm.pbf
run() { docker run --rm -v "$PWD/osrm:/data" ghcr.io/project-osrm/osrm-backend:latest "$@"; }
run osrm-extract -p /opt/car.lua /data/turkey-latest.osm.pbf
run osrm-partition /data/turkey-latest.osrm
run osrm-customize /data/turkey-latest.osrm
echo "Hazır. deploy/.env içinde OSRM_URL=http://osrm:5000 yapın."
