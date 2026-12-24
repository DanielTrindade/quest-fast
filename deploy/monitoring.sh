#!/bin/sh
# Cria ou atualiza no Cloud Monitoring a verificação de /api/health e os
# alertas da VM. Pode ser repetido: recursos com o mesmo nome são atualizados.
#
#   sh deploy/monitoring.sh voce@exemplo.com
set -eu

email=${1:?uso: sh deploy/monitoring.sh <email para os alertas>}
config=${GCLOUD_CONFIG-quest-fast}
host=${HOST:-questfast.com.br}
vm=${VM:-quest-fast}
regions=usa-iowa,usa-virginia,south-america

g() {
  gcloud ${config:+--configuration="$config"} "$@"
}

fail() {
  echo "$1" >&2
  exit 1
}

# Captura a saída antes de cortar a primeira linha: num pipeline direto, uma
# falha do gcloud sumiria e o script criaria recursos duplicados.
first() {
  out=$(g "$@") || fail "falhou: gcloud $*"
  printf '%s\n' "$out" | head -n 1
}

project=$(g config get-value project 2>/dev/null)
[ -n "$project" ] && [ "$project" != "(unset)" ] || fail "nenhum projeto na configuração '$config' do gcloud"

instance_id=$(first compute instances list --filter="name=$vm" --format='value(id)')
[ -n "$instance_id" ] || fail "VM '$vm' não encontrada no projeto $project"

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

email_channel=$(first beta monitoring channels list \
  --filter="type=\"email\" AND labels.email_address=\"$email\"" --format='value(name)')
if [ -z "$email_channel" ]; then
  email_channel=$(g beta monitoring channels create --display-name="E-mail dos alertas" \
    --type=email --channel-labels=email_address="$email" --format='value(name)')
fi

# O canal do app do Google Cloud aparece sozinho quando você entra no app com a
# conta do projeto; rode o script de novo depois disso para incluí-lo.
channels="\"$email_channel\""
mobile=$(g beta monitoring channels list --filter='type="mobile_push"' --format='value(name)') ||
  fail "falhou ao listar os canais do app"
for c in $mobile; do
  channels="$channels, \"$c\""
done

# No Git Bash, o MSYS converteria /api/health num caminho do Windows, e o check
# passaria a testar a SPA, que responde 200 a qualquer rota.
checks=$(g monitoring uptime list-configs --filter="displayName=\"quest-fast health\"" \
  --format='value(name,monitoredResource.labels.host)') || fail "falhou ao listar as verificações"
check=$(printf '%s\n' "$checks" | awk -v host="$host" '$2 == host { print $1; exit }')
stale=$(printf '%s\n' "$checks" | awk -v keep="$check" 'NF && $1 != keep { print $1 }')
if [ -n "$check" ]; then
  MSYS2_ARG_CONV_EXCL='--path=' g monitoring uptime update "$check" \
    --path=/api/health --period=5 --timeout=10 --set-regions="$regions"
fi
if [ -z "$check" ]; then
  check=$(MSYS2_ARG_CONV_EXCL='--path=' g monitoring uptime create "quest-fast health" \
    --resource-type=uptime-url --resource-labels="host=$host,project_id=$project" \
    --protocol=https --path=/api/health --period=5 --timeout=10 \
    --regions="$regions" --format='value(name)')
fi
check_id=${check##*/}
[ -n "$check_id" ] || fail "não consegui o id da verificação de /api/health"

cat > "$tmp/health.json" <<EOF
{
  "displayName": "quest-fast fora do ar",
  "combiner": "OR",
  "conditions": [{
    "displayName": "/api/health falhando em mais de uma região",
    "conditionThreshold": {
      "filter": "metric.type=\"monitoring.googleapis.com/uptime_check/check_passed\" AND resource.type=\"uptime_url\" AND metric.label.check_id=\"$check_id\"",
      "aggregations": [{
        "alignmentPeriod": "600s",
        "perSeriesAligner": "ALIGN_NEXT_OLDER",
        "crossSeriesReducer": "REDUCE_COUNT_FALSE",
        "groupByFields": ["resource.label.host"]
      }],
      "comparison": "COMPARISON_GT",
      "thresholdValue": 1,
      "duration": "300s",
      "trigger": { "count": 1 }
    }
  }],
  "alertStrategy": { "autoClose": "1800s" },
  "notificationChannels": [$channels],
  "documentation": {
    "mimeType": "text/markdown",
    "content": "O site não responde em https://$host/api/health. Veja o console serial da VM; se ela estiver travada, rode \`gcloud compute instances reset $vm\`."
  }
}
EOF

# Picos normais (deploy, backup) chegam a 94% por alguns minutos; o que
# importa é ficar alto por muito tempo.
cat > "$tmp/memory.json" <<EOF
{
  "displayName": "quest-fast sem memória",
  "combiner": "OR",
  "conditions": [{
    "displayName": "RAM acima de 92% por 30 min",
    "conditionPrometheusQueryLanguage": {
      "query": "compute_googleapis_com:instance_memory_balloon_ram_used{monitored_resource=\"gce_instance\",instance_id=\"$instance_id\"} / compute_googleapis_com:instance_memory_balloon_ram_size{monitored_resource=\"gce_instance\",instance_id=\"$instance_id\"} > 0.92",
      "duration": "1800s",
      "evaluationInterval": "60s"
    }
  }],
  "notificationChannels": [$channels],
  "documentation": {
    "mimeType": "text/markdown",
    "content": "A VM está quase sem memória. Em 19/11/2026 ela travou assim: veja \`free -m\` e \`docker stats\` antes que o SSH pare de responder."
  }
}
EOF

# A VM sem memória fica relendo o disco: em 19/11/2026 foram 90 a 180 leituras
# por segundo contra ~1 no uso normal. 15 min deixam o pico do deploy de fora.
cat > "$tmp/thrashing.json" <<EOF
{
  "displayName": "quest-fast travando",
  "combiner": "OR",
  "conditions": [{
    "displayName": "Leitura de disco acima de 40/s por 15 min",
    "conditionPrometheusQueryLanguage": {
      "query": "sum by (instance_id) (rate(compute_googleapis_com:instance_disk_read_ops_count{monitored_resource=\"gce_instance\",instance_id=\"$instance_id\"}[5m])) > 40",
      "duration": "900s",
      "evaluationInterval": "60s"
    }
  }],
  "notificationChannels": [$channels],
  "documentation": {
    "mimeType": "text/markdown",
    "content": "A VM está relendo o disco sem parar, sinal de memória esgotada. Se o SSH não responder, rode \`gcloud compute instances reset $vm\`."
  }
}
EOF

for policy in health memory thrashing; do
  name=$(sed -n 's/^  "displayName": "\(.*\)",$/\1/p' "$tmp/$policy.json")
  [ -n "$name" ] || fail "sem displayName em $policy.json"
  existing=$(first monitoring policies list --filter="displayName=\"$name\"" --format='value(name)')
  if [ -n "$existing" ]; then
    g monitoring policies update "$existing" --policy-from-file="$tmp/$policy.json"
  else
    g monitoring policies create --policy-from-file="$tmp/$policy.json"
  fi
done

# Só agora: o Google recusa apagar uma verificação que um alerta ainda usa.
for c in $stale; do
  g monitoring uptime delete "$c" --quiet
done
