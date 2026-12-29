#!/bin/sh
# Importa e ativa os fluxos no n8n do docker compose. Pode rodar de novo depois de mudar um fluxo.
set -eu
export MSYS_NO_PATHCONV=1
docker compose exec -T n8n n8n import:workflow --separate --input=/fluxos
for id in vendasRecuperacao crmQualificacao marketingCampanhas; do
  docker compose exec -T n8n n8n publish:workflow --id="$id"
done
# Reiniciar garante que os webhooks já estejam no ar quando o script terminar.
docker compose restart n8n
docker compose up -d --wait
