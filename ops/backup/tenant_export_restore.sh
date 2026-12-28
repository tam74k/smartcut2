#!/usr/bin/env bash
# ==============================================================================
# Smart Cut V2 — Safe Single-Tenant (Salon) / Branch Export & Selective Restore
# Target Path on VPS: /root/tenant_export_restore.sh
#
# Features:
#   - Exports a single salon_id (and optional branch_id) in strict FK Parent->Child order
#   - Restores non-destructively inside a single transaction using staging + ON CONFLICT DO NOTHING
#   - Strictly BLOCKS hard deletion of completed financial records (invoices, transactions, work_shifts)
#
# Usage:
#   Export whole salon:
#     /root/tenant_export_restore.sh export <SALON_UUID> [OUTPUT_DIR]
#   Export single branch of a salon:
#     /root/tenant_export_restore.sh export <SALON_UUID> [OUTPUT_DIR] <BRANCH_UUID>
#   Restore exported bundle (non-destructive merge into target DB):
#     /root/tenant_export_restore.sh restore <EXPORT_TAR_GZ> [TARGET_DB_NAME]
# ==============================================================================

set -euo pipefail
umask 077

ENV_FILE="${SUPABASE_BACKUP_ENV:-/etc/supabase-backup.env}"
if [[ -f "${ENV_FILE}" ]]; then
  # shellcheck disable=SC1090
  source "${ENV_FILE}"
fi

DB_CONTAINER="${DB_CONTAINER:-supabase_supabase-db-1}"
DB_USER="${DB_USER:-postgres}"
DB_NAME="${DB_NAME:-postgres}"

UUID_RE='^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'

# Exact Smart Cut V2 Foreign Key dependency order (Parent -> Child)
ORDERED_TENANT_TABLES=(
  "salons"
  "branches"
  "custom_roles"
  "app_settings"
  "booking_rules"
  "tenant_subscriptions"
  "users"
  "categories"
  "suppliers"
  "partners"
  "promo_codes"
  "employees"
  "clients"
  "client_portal_accounts"
  "partner_salons"
  "services"
  "products"
  "employee_branch_transfers"
  "employee_custodies"
  "work_shifts"
  "daily_shifts"
  "bookings"
  "purchase_invoices"
  "supplier_payments"
  "partner_transactions"
  "partner_drawings"
  "partner_exit_installments"
  "profit_distributions"
  "customer_complaints"
  "client_complaints"
  "invoices"
  "sales_returns"
  "held_invoices"
  "transactions"
  "tips"
  "promo_code_usages"
  "inventory_counts"
  "item_movements"
  "queue_tickets"
  "fingerprint_logs"
)

table_exists() {
  local tbl="$1"
  local target_db="${2:-${DB_NAME}}"
  docker exec "${DB_CONTAINER}" psql -U "${DB_USER}" -d "${target_db}" -tAc \
    "SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='${tbl}';" | grep -q '^1$'
}

column_exists() {
  local tbl="$1"
  local col="$2"
  local target_db="${3:-${DB_NAME}}"
  docker exec "${DB_CONTAINER}" psql -U "${DB_USER}" -d "${target_db}" -tAc \
    "SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='${tbl}' AND column_name='${col}';" | grep -q '^1$'
}

cmd_export() {
  local salon_id="${1:-}"
  local out_dir="${2:-/root/backups/tenants}"
  local branch_id="${3:-}"

  [[ "${salon_id}" =~ ${UUID_RE} ]] || { echo "ERROR: Invalid salon UUID: ${salon_id}" >&2; exit 1; }
  if [[ -n "${branch_id}" ]]; then
    [[ "${branch_id}" =~ ${UUID_RE} ]] || { echo "ERROR: Invalid branch UUID: ${branch_id}" >&2; exit 1; }
  fi

  mkdir -p "${out_dir}"
  local ts
  ts="$(date -u +%Y%m%d_%H%M%S)"
  local label="tenant_${salon_id}"
  [[ -n "${branch_id}" ]] && label="${label}_branch_${branch_id}"
  local work_dir
  work_dir="$(mktemp -d "/tmp/${label}.XXXXXX")"
  trap 'rm -rf "${work_dir}"' RETURN

  echo "Exporting salon=${salon_id} branch=${branch_id:-ALL} in strict FK order..."

  local idx=0
  for tbl in "${ORDERED_TENANT_TABLES[@]}"; do
    if ! table_exists "${tbl}"; then
      continue
    fi

    local where_clause=""
    if [[ "${tbl}" == "salons" ]]; then
      where_clause="id = '${salon_id}'::uuid"
    elif [[ "${tbl}" == "branches" && -n "${branch_id}" ]]; then
      where_clause="salon_id = '${salon_id}'::uuid AND id = '${branch_id}'::uuid"
    elif column_exists "${tbl}" "salon_id"; then
      where_clause="salon_id = '${salon_id}'::uuid"
      if [[ -n "${branch_id}" ]] && column_exists "${tbl}" "branch_id"; then
        where_clause="${where_clause} AND (branch_id = '${branch_id}'::uuid OR branch_id IS NULL)"
      fi
    else
      continue
    fi

    idx=$((idx + 1))
    local file_prefix
    file_prefix="$(printf '%02d_%s' "${idx}" "${tbl}")"
    docker exec "${DB_CONTAINER}" psql -U "${DB_USER}" -d "${DB_NAME}" -v ON_ERROR_STOP=1 -c \
      "\\copy (SELECT * FROM public.\"${tbl}\" WHERE ${where_clause}) TO STDOUT WITH (FORMAT csv, HEADER true, NULL '\\N')" \
      > "${work_dir}/${file_prefix}.csv"

    local line_count
    line_count=$(( $(wc -l < "${work_dir}/${file_prefix}.csv") - 1 ))
    echo "  [${file_prefix}] exported ${line_count} rows"
  done

  cat > "${work_dir}/tenant_manifest.json" <<EOF
{
  "salon_id": "${salon_id}",
  "branch_id": "${branch_id}",
  "exported_at_utc": "$(date -u +"%Y-%m-%dT%H:%M:%SZ")",
  "mode": "fk_ordered_csv_non_destructive"
}
EOF

  (cd "${work_dir}" && sha256sum *.csv tenant_manifest.json > SHA256SUMS)
  local archive="${out_dir}/${label}_${ts}.tar.gz"
  tar -czf "${archive}" -C "${work_dir}" .
  echo "SUCCESS: Exported tenant bundle -> ${archive}"
}

cmd_restore() {
  local archive="${1:-}"
  local target_db="${2:-${DB_NAME}}"

  [[ -f "${archive}" ]] || { echo "ERROR: Archive not found: ${archive}" >&2; exit 1; }

  local work_dir
  work_dir="$(mktemp -d "/tmp/tenant_restore.XXXXXX")"
  trap 'rm -rf "${work_dir}"' RETURN

  tar -xzf "${archive}" -C "${work_dir}"
  (cd "${work_dir}" && sha256sum -c SHA256SUMS)

  echo "=================================================================="
  echo "Non-Destructive Tenant Restore into DB: ${target_db}"
  echo "Policy: NO hard-deletes of completed financial records (ON CONFLICT DO NOTHING)"
  echo "=================================================================="

  # Build single transactional SQL script using TEMP staging tables + ON CONFLICT DO NOTHING
  local sql_file="${work_dir}/restore_tx.sql"
  {
    echo "BEGIN;"
    echo "SET CONSTRAINTS ALL DEFERRED;"
  } > "${sql_file}"

  for csv_path in "${work_dir}"/[0-9][0-9]_*.csv; do
    [[ -f "${csv_path}" ]] || continue
    local base tbl row_count
    base="$(basename "${csv_path}" .csv)"
    tbl="${base#[0-9][0-9]_}"
    row_count=$(( $(wc -l < "${csv_path}") - 1 ))
    if (( row_count <= 0 )); then
      continue
    fi
    if ! table_exists "${tbl}" "${target_db}"; then
      echo "  [skip] Table public.${tbl} does not exist in ${target_db}"
      continue
    fi

    local header_cols
    header_cols="$(head -n 1 "${csv_path}")"
    local stage_tbl="stage_${tbl}"

    echo "  [queue] public.${tbl} (${row_count} rows -> staging + ON CONFLICT DO NOTHING)"
    {
      echo "CREATE TEMP TABLE \"${stage_tbl}\" (LIKE public.\"${tbl}\" INCLUDING DEFAULTS) ON COMMIT DROP;"
      echo "\\copy \"${stage_tbl}\" (${header_cols}) FROM STDIN WITH (FORMAT csv, HEADER true, NULL '\\N')"
      cat "${csv_path}"
      echo "\\."
      echo "INSERT INTO public.\"${tbl}\" (${header_cols}) SELECT ${header_cols} FROM \"${stage_tbl}\" ON CONFLICT DO NOTHING;"
    } >> "${sql_file}"
  done

  echo "COMMIT;" >> "${sql_file}"

  docker exec -i "${DB_CONTAINER}" psql -U "${DB_USER}" -d "${target_db}" -v ON_ERROR_STOP=1 < "${sql_file}"
  echo "SUCCESS: Non-destructive tenant restore committed cleanly into '${target_db}'!"
}

ACTION="${1:-}"
shift || true
case "${ACTION}" in
  export)  cmd_export "$@" ;;
  restore) cmd_restore "$@" ;;
  *)
    echo "Usage:" >&2
    echo "  $0 export <SALON_UUID> [OUTPUT_DIR] [BRANCH_UUID]" >&2
    echo "  $0 restore <EXPORT_TAR_GZ> [TARGET_DB_NAME]" >&2
    exit 1
    ;;
esac
