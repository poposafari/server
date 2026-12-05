#!/usr/bin/env bash
set -euo pipefail

CONTAINER="${REDIS_CONTAINER:-poposerver_redis}"

for pattern in 'wild:*' 'wild-uids:*'; do
  docker exec "$CONTAINER" redis-cli --scan --pattern "$pattern" \
    | xargs -r -n 500 docker exec -i "$CONTAINER" redis-cli UNLINK >/dev/null
done

echo "left: $(docker exec "$CONTAINER" redis-cli --scan --pattern 'wild*' | wc -l)"
