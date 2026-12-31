#!/usr/bin/env bash
# Build here, then release into a Proxmox container. Keeps the last three releases and rolls back if the new one is unhealthy.
#   PVE=<ssh host> CTID=<container id> deploy/proxmox.sh
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f deploy/local.env ] && . deploy/local.env
: "${PVE:?Set PVE to the ssh name of the Proxmox host}" "${CTID:?Set CTID to the container id}"
npm run build >/dev/null
rel=$(date -u +%Y%m%d%H%M%S)
COPYFILE_DISABLE=1 tar czf - dist server deploy/radar4you.service package.json LICENSE | ssh -o BatchMode=yes "$PVE" "pct exec $CTID -- bash -c '
set -e
d=/opt/radar4you; old=\$(readlink \$d/current || true)
mkdir -p \$d/releases/$rel; tar xzf - -C \$d/releases/$rel --no-same-owner 2>/dev/null
unit=/etc/systemd/system/radar4you.service; was=\$(mktemp); cp \$unit \$was 2>/dev/null || true
healthy() { for i in 1 2 3 4 5 6 7 8 9 10; do sleep 0.5; curl -fsS -m 2 localhost:8080/healthz >/dev/null 2>&1 && return 0; done; return 1; }
# Pages already open keep asking for the files they started with, so earlier ones stay available for two weeks
[ -n \"\$old\" ] && cp -pn \$old/dist/assets/* \$d/releases/$rel/dist/assets/ 2>/dev/null || true; find \$d/releases/$rel/dist/assets -mtime +14 -delete
ln -sfn \$d/releases/$rel \$d/current
cmp -s \$d/current/deploy/radar4you.service \$unit || { cp \$d/current/deploy/radar4you.service \$unit; systemctl daemon-reload; systemctl enable -q radar4you; }
if ! systemctl restart radar4you || ! healthy; then
  echo Release failed its health check
  if [ -n \"\$old\" ]; then
    ln -sfn \$old \$d/current; [ -s \$was ] && cp \$was \$unit; systemctl daemon-reload; systemctl reset-failed radar4you || true; systemctl restart radar4you || true
    healthy && echo Went back to \$(basename \$old) || echo The previous release is not healthy either
  fi
  rm -rf \$d/releases/$rel; rm -f \$was; exit 1
fi
rm -f \$was; ls -1dt \$d/releases/* | tail -n +4 | xargs -r rm -rf
echo Released $rel
'"
