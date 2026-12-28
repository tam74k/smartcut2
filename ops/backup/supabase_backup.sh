#!/usr/bin/env bash
# ==============================================================================
# Smart Cut V2 — Hardened Self-Hosted Supabase Backup Script
# Target Path on VPS: /root/supabase_backup.sh
# Schedule: 04:00, 16:00, 22:00 server time (via systemd timer or cron + flock)
# ==============================================================================

set -euo pipefail
umask 077

ENV_FILE="${SUPABASE_BACKUP_ENV:-/etc/supabase-backup.env}"
if [[ -f "${ENV_FILE}" ]]; then
  # shellcheck disable=SC1090
  source "${ENV_FILE}"
fi

# ---- Defaults (overridable via /etc/supabase-backup.env) ---------------------
DB_CONTAINER="${DB_CONTAINER:-supabase_supabase-db-1}"
DB_USER="${DB_USER:-postgres}"
DB_NAME="${DB_NAME:-postgres}"
BACKUP_SCHEMAS="${BACKUP_SCHEMAS:-public auth storage}"
EXCLUDE_TABLE_DATA="${EXCLUDE_TABLE_DATA:-}"
BACKUP_INCLUDE_ROLE_PASSWORDS="${BACKUP_INCLUDE_ROLE_PASSWORDS:-true}"

BACKUP_ROOT="${BACKUP_ROOT:-/root/backups/supabase}"
LOCK_FILE="${LOCK_FILE:-/var/lock/supabase_backup.lock}"
LOCAL_KEEP_COUNT="${LOCAL_KEEP_COUNT:-2}"

STORAGE_BACKUP_MODE="${STORAGE_BACKUP_MODE:-docker_volume}"
STORAGE_CONTAINER="${STORAGE_CONTAINER:-supabase_supabase-storage-1}"
STORAGE_CONTAINER_PATH="${STORAGE_CONTAINER_PATH:-/var/lib/storage}"
STORAGE_HOST_PATH="${STORAGE_HOST_PATH:-}"
STORAGE_RCLONE_SOURCE="${STORAGE_RCLONE_SOURCE:-}"

BACKUP_ENCRYPTION="${BACKUP_ENCRYPTION:-none}"
AGE_RECIPIENT="${AGE_RECIPIENT:-}"
GPG_RECIPIENT="${GPG_RECIPIENT:-}"
GPG_PASSPHRASE_FILE="${GPG_PASSPHRASE_FILE:-}"

RCLONE_CONFIG="${RCLONE_CONFIG:-/root/.config/rclone/rclone.conf}"
RCLONE_REMOTE="${RCLONE_REMOTE:-VPS-Backup}"
GDRIVE_FOLDER_ID="${GDRIVE_FOLDER_ID:-15Lq6045ONGMkS1Y91Y5yN5j5J9qhoVp7}"
GDRIVE_KEEP_DAYS="${GDRIVE_KEEP_DAYS:-30}"
GDRIVE_MIN_KEEP="${GDRIVE_MIN_KEEP:-6}"

ALERT_WEBHOOK_URL="${ALERT_WEBHOOK_URL:-}"
ALERT_WEBHOOK_AUTH_HEADER="${ALERT_WEBHOOK_AUTH_HEADER:-}"
ALERT_EMAIL="${ALERT_EMAIL:-}"
SERVER_LABEL="${SERVER_LABEL:-$(hostname -s)}"

# Critical Smart Cut V2 tables that MUST exist in postgres.dump TOC before upload
REQUIRED_TABLES=(
  "salons"
  "branches"
  "app_settings"
  "users"
  "employees"
  "clients"
  "services"
  "invoices"
  "transactions"
  "work_shifts"
)

TIMESTAMP="$(date -u +"%Y%m%d_%H%M%S")"
BACKUP_NAME="supabase_backup_${TIMESTAMP}"
WORK_DIR=""
FINAL_ARCHIVE=""
CURRENT_STEP="init"

log() {
  printf '[%s] [%s] %s\n' "$(date -u +"%Y-%m-%dT%H:%M:%SZ")" "${SERVER_LABEL}" "$*"
}

send_alert() {
  local severity="$1"
  local message="$2"
  log "ALERT [${severity}]: ${message}"

  if [[ -n "${ALERT_WEBHOOK_URL}" ]]; then
    local payload
    payload="$(printf '{"severity":"%s","server":"%s","backup":"%s","step":"%s","message":"%s","timestamp":"%s"}' \
      "${severity}" "${SERVER_LABEL}" "${BACKUP_NAME}" "${CURRENT_STEP}" \
      "$(printf '%s' "${message}" | sed 's/"/\\"/g')" "$(date -u +"%Y-%m-%dT%H:%M:%SZ")")"

    if [[ -n "${ALERT_WEBHOOK_AUTH_HEADER}" ]]; then
      curl -fsS --max-time 15 -X POST \
        -H "Content-Type: application/json" \
        -H "${ALERT_WEBHOOK_AUTH_HEADER}" \
        -d "${payload}" "${ALERT_WEBHOOK_URL}" >/dev/null 2>&1 || true
    else
      curl -fsS --max-time 15 -X POST \
        -H "Content-Type: application/json" \
        -d "${payload}" "${ALERT_WEBHOOK_URL}" >/dev/null 2>&1 || true
    fi
  fi

  if [[ -n "${ALERT_EMAIL}" ]] && command -v mail >/dev/null 2>&1; then
    printf 'Server: %s\nBackup: %s\nStep: %s\nError: %s\nTime: %s\n' \
      "${SERVER_LABEL}" "${BACKUP_NAME}" "${CURRENT_STEP}" "${message}" "$(date -u +"%Y-%m-%dT%H:%M:%SZ")" \
      | mail -s "[${severity}] Supabase Backup Failed (${SERVER_LABEL})" "${ALERT_EMAIL}" || true
  fi
}

cleanup() {
  local exit_code=$?
  if [[ -n "${WORK_DIR}" && -d "${WORK_DIR}" ]]; then
    rm -rf "${WORK_DIR}"
  fi
  if [[ ${exit_code} -ne 0 ]]; then
    # Remove partial archive if backup failed before completion
    if [[ -n "${FINAL_ARCHIVE}" && -f "${FINAL_ARCHIVE}" ]]; then
      rm -f "${FINAL_ARCHIVE}"
    fi
    send_alert "CRITICAL" "Backup failed at step '${CURRENT_STEP}' with exit code ${exit_code}"
  fi
}
trap cleanup EXIT

# ---- 0. Single-instance lock (prevents overlapping cron/systemd runs) --------
CURRENT_STEP="acquire_lock"
mkdir -p "$(dirname "${LOCK_FILE}")" "${BACKUP_ROOT}"
exec 9>"${LOCK_FILE}"
if ! flock -n 9; then
  log "Another backup instance is already running (${LOCK_FILE}). Exiting cleanly."
  exit 0
fi

# ---- 1. Pre-flight checks ----------------------------------------------------
CURRENT_STEP="preflight"
for cmd in docker rclone sha256sum tar gzip; do
  command -v "${cmd}" >/dev/null 2>&1 || { echo "Missing required command: ${cmd}" >&2; exit 1; }
done

if ! docker inspect -f '{{.State.Running}}' "${DB_CONTAINER}" 2>/dev/null | grep -q '^true$'; then
  echo "Database container '${DB_CONTAINER}' is not running." >&2
  exit 1
fi

if [[ ! -f "${RCLONE_CONFIG}" ]]; then
  echo "rclone config not found at ${RCLONE_CONFIG}" >&2
  exit 1
fi

WORK_DIR="$(mktemp -d "${BACKUP_ROOT}/.tmp_${BACKUP_NAME}.XXXXXX")"
log "Starting backup ${BACKUP_NAME} in ${WORK_DIR}"

PG_VERSION="$(docker exec "${DB_CONTAINER}" psql -U "${DB_USER}" -d "${DB_NAME}" -tAc "SHOW server_version;" | tr -d '\r')"
log "Detected PostgreSQL version: ${PG_VERSION}"

# ---- 2. Dump cluster roles separately (roles.sql) ----------------------------
CURRENT_STEP="dump_roles"
ROLES_FLAGS=(--globals-only)
if [[ "${BACKUP_INCLUDE_ROLE_PASSWORDS}" != "true" ]]; then
  ROLES_FLAGS+=(--no-role-passwords)
fi
docker exec "${DB_CONTAINER}" pg_dumpall -U "${DB_USER}" "${ROLES_FLAGS[@]}" > "${WORK_DIR}/roles.sql"
[[ -s "${WORK_DIR}/roles.sql" ]] || { echo "roles.sql is empty!" >&2; exit 1; }
log "Exported roles.sql ($(stat -c%s "${WORK_DIR}/roles.sql") bytes)"

# ---- 3. Dump application database in Custom Format (postgres.dump) -----------
# Targets ONLY application schemas (public, auth, storage) -> avoids _supabase, oban_jobs, Logflare
CURRENT_STEP="dump_postgres"
SCHEMA_ARGS=()
for sc in ${BACKUP_SCHEMAS}; do
  SCHEMA_ARGS+=(--schema="${sc}")
done

EXCLUDE_ARGS=()
for tbl in ${EXCLUDE_TABLE_DATA}; do
  EXCLUDE_ARGS+=(--exclude-table-data="${tbl}")
done

docker exec "${DB_CONTAINER}" pg_dump \
  -U "${DB_USER}" \
  -d "${DB_NAME}" \
  -Fc \
  -Z 6 \
  --no-owner \
  --no-acl \
  --blobs \
  "${SCHEMA_ARGS[@]}" \
  "${EXCLUDE_ARGS[@]}" \
  > "${WORK_DIR}/postgres.dump"

[[ -s "${WORK_DIR}/postgres.dump" ]] || { echo "postgres.dump is empty!" >&2; exit 1; }
log "Exported postgres.dump ($(stat -c%s "${WORK_DIR}/postgres.dump") bytes)"

# ---- 4. Dump lightweight reference schema (schema.sql) -----------------------
CURRENT_STEP="dump_schema"
docker exec "${DB_CONTAINER}" pg_dump \
  -U "${DB_USER}" \
  -d "${DB_NAME}" \
  --schema-only \
  --no-owner \
  --no-acl \
  "${SCHEMA_ARGS[@]}" \
  > "${WORK_DIR}/schema.sql"

[[ -s "${WORK_DIR}/schema.sql" ]] || { echo "schema.sql is empty!" >&2; exit 1; }
log "Exported schema.sql ($(stat -c%s "${WORK_DIR}/schema.sql") bytes)"

# ---- 5. Integrity verification of postgres.dump via pg_restore -l ------------
CURRENT_STEP="verify_dump"
TOC_FILE="${WORK_DIR}/postgres.toc"
docker exec -i "${DB_CONTAINER}" pg_restore -l < "${WORK_DIR}/postgres.dump" > "${TOC_FILE}"
[[ -s "${TOC_FILE}" ]] || { echo "pg_restore -l produced empty TOC! Dump is corrupted." >&2; exit 1; }

for req_tbl in "${REQUIRED_TABLES[@]}"; do
  if ! grep -Eq "TABLE DATA public ${req_tbl} " "${TOC_FILE}"; then
    echo "Integrity check failed: critical table 'public.${req_tbl}' missing from postgres.dump TOC!" >&2
    exit 1
  fi
done
rm -f "${TOC_FILE}"
log "Verified postgres.dump TOC (all ${#REQUIRED_TABLES[@]} critical tables present)."

# ---- 6. Backup Supabase Storage files ----------------------------------------
CURRENT_STEP="backup_storage"
STORAGE_INCLUDED="false"
case "${STORAGE_BACKUP_MODE}" in
  docker_volume)
    if docker inspect -f '{{.State.Running}}' "${STORAGE_CONTAINER}" 2>/dev/null | grep -q '^true$'; then
      docker exec "${STORAGE_CONTAINER}" tar -czf - -C "${STORAGE_CONTAINER_PATH}" . > "${WORK_DIR}/storage.tar.gz"
      gzip -t "${WORK_DIR}/storage.tar.gz"
      STORAGE_INCLUDED="true"
      log "Exported storage.tar.gz from container ${STORAGE_CONTAINER} ($(stat -c%s "${WORK_DIR}/storage.tar.gz") bytes)"
    else
      log "WARNING: Storage container '${STORAGE_CONTAINER}' not running; skipping storage.tar.gz"
    fi
    ;;
  host_path)
    if [[ -n "${STORAGE_HOST_PATH}" && -d "${STORAGE_HOST_PATH}" ]]; then
      tar -czf "${WORK_DIR}/storage.tar.gz" -C "${STORAGE_HOST_PATH}" .
      gzip -t "${WORK_DIR}/storage.tar.gz"
      STORAGE_INCLUDED="true"
      log "Exported storage.tar.gz from host path ${STORAGE_HOST_PATH} ($(stat -c%s "${WORK_DIR}/storage.tar.gz") bytes)"
    else
      log "WARNING: STORAGE_HOST_PATH '${STORAGE_HOST_PATH}' not found; skipping storage.tar.gz"
    fi
    ;;
  s3_rclone)
    if [[ -n "${STORAGE_RCLONE_SOURCE}" ]]; then
      mkdir -p "${WORK_DIR}/storage_s3"
      rclone --config "${RCLONE_CONFIG}" sync "${STORAGE_RCLONE_SOURCE}" "${WORK_DIR}/storage_s3" --fast-list
      tar -czf "${WORK_DIR}/storage.tar.gz" -C "${WORK_DIR}/storage_s3" .
      rm -rf "${WORK_DIR}/storage_s3"
      gzip -t "${WORK_DIR}/storage.tar.gz"
      STORAGE_INCLUDED="true"
      log "Exported storage.tar.gz via rclone S3 ($(stat -c%s "${WORK_DIR}/storage.tar.gz") bytes)"
    fi
    ;;
  none)
    log "Storage backup disabled (STORAGE_BACKUP_MODE=none)."
    ;;
  *)
    echo "Unknown STORAGE_BACKUP_MODE: ${STORAGE_BACKUP_MODE}" >&2
    exit 1
    ;;
esac

# ---- 7. Generate SHA-256 checksums & manifest.json ---------------------------
CURRENT_STEP="generate_manifest"
(cd "${WORK_DIR}" && sha256sum roles.sql postgres.dump schema.sql $( [[ "${STORAGE_INCLUDED}" == "true" ]] && echo "storage.tar.gz" ) > SHA256SUMS)

ROLES_SIZE="$(stat -c%s "${WORK_DIR}/roles.sql")"
ROLES_SHA="$(sha256sum "${WORK_DIR}/roles.sql" | awk '{print $1}')"
DUMP_SIZE="$(stat -c%s "${WORK_DIR}/postgres.dump")"
DUMP_SHA="$(sha256sum "${WORK_DIR}/postgres.dump" | awk '{print $1}')"
SCHEMA_SIZE="$(stat -c%s "${WORK_DIR}/schema.sql")"
SCHEMA_SHA="$(sha256sum "${WORK_DIR}/schema.sql" | awk '{print $1}')"
STORAGE_SIZE="0"
STORAGE_SHA=""
if [[ "${STORAGE_INCLUDED}" == "true" ]]; then
  STORAGE_SIZE="$(stat -c%s "${WORK_DIR}/storage.tar.gz")"
  STORAGE_SHA="$(sha256sum "${WORK_DIR}/storage.tar.gz" | awk '{print $1}')"
fi

cat > "${WORK_DIR}/manifest.json" <<EOF
{
  "backup_name": "${BACKUP_NAME}",
  "created_at_utc": "$(date -u +"%Y-%m-%dT%H:%M:%SZ")",
  "server": "${SERVER_LABEL}",
  "db_container": "${DB_CONTAINER}",
  "postgres_version": "${PG_VERSION}",
  "schemas": "${BACKUP_SCHEMAS}",
  "exclude_table_data": "${EXCLUDE_TABLE_DATA}",
  "include_role_passwords": ${BACKUP_INCLUDE_ROLE_PASSWORDS},
  "encryption": "${BACKUP_ENCRYPTION}",
  "storage_included": ${STORAGE_INCLUDED},
  "files": {
    "roles.sql": { "bytes": ${ROLES_SIZE}, "sha256": "${ROLES_SHA}" },
    "postgres.dump": { "bytes": ${DUMP_SIZE}, "sha256": "${DUMP_SHA}" },
    "schema.sql": { "bytes": ${SCHEMA_SIZE}, "sha256": "${SCHEMA_SHA}" },
    "storage.tar.gz": { "bytes": ${STORAGE_SIZE}, "sha256": "${STORAGE_SHA}" }
  }
}
EOF

# ---- 8. Bundle & Optional Encryption -----------------------------------------
CURRENT_STEP="bundle_and_encrypt"
RAW_TAR="${BACKUP_ROOT}/${BACKUP_NAME}.tar"
tar -cf "${RAW_TAR}" -C "${WORK_DIR}" .
[[ -s "${RAW_TAR}" ]] || { echo "Failed to create bundle ${RAW_TAR}" >&2; exit 1; }

case "${BACKUP_ENCRYPTION}" in
  none)
    FINAL_ARCHIVE="${RAW_TAR}"
    ;;
  age)
    command -v age >/dev/null 2>&1 || { echo "age is not installed!" >&2; exit 1; }
    [[ -n "${AGE_RECIPIENT}" ]] || { echo "AGE_RECIPIENT must be set when BACKUP_ENCRYPTION=age" >&2; exit 1; }
    FINAL_ARCHIVE="${RAW_TAR}.age"
    if [[ -f "${AGE_RECIPIENT}" ]]; then
      age -R "${AGE_RECIPIENT}" -o "${FINAL_ARCHIVE}" "${RAW_TAR}"
    else
      age -r "${AGE_RECIPIENT}" -o "${FINAL_ARCHIVE}" "${RAW_TAR}"
    fi
    rm -f "${RAW_TAR}"
    ;;
  gpg)
    command -v gpg >/dev/null 2>&1 || { echo "gpg is not installed!" >&2; exit 1; }
    FINAL_ARCHIVE="${RAW_TAR}.gpg"
    if [[ -n "${GPG_RECIPIENT}" ]]; then
      gpg --batch --yes --trust-model always -e -r "${GPG_RECIPIENT}" -o "${FINAL_ARCHIVE}" "${RAW_TAR}"
    elif [[ -n "${GPG_PASSPHRASE_FILE}" && -f "${GPG_PASSPHRASE_FILE}" ]]; then
      gpg --batch --yes --symmetric --cipher-algo AES256 --passphrase-file "${GPG_PASSPHRASE_FILE}" -o "${FINAL_ARCHIVE}" "${RAW_TAR}"
    else
      echo "Set GPG_RECIPIENT or GPG_PASSPHRASE_FILE when BACKUP_ENCRYPTION=gpg" >&2
      exit 1
    fi
    rm -f "${RAW_TAR}"
    ;;
  *)
    echo "Unsupported BACKUP_ENCRYPTION value: ${BACKUP_ENCRYPTION}" >&2
    exit 1
    ;;
esac

[[ -s "${FINAL_ARCHIVE}" ]] || { echo "Final archive ${FINAL_ARCHIVE} is empty!" >&2; exit 1; }
log "Created verified archive: ${FINAL_ARCHIVE} ($(stat -c%s "${FINAL_ARCHIVE}") bytes)"

# ---- 9. Upload to Google Drive via rclone ------------------------------------
CURRENT_STEP="upload_gdrive"
RCLONE_DEST="${RCLONE_REMOTE},root_folder_id=${GDRIVE_FOLDER_ID}:"
rclone --config "${RCLONE_CONFIG}" copy "${FINAL_ARCHIVE}" "${RCLONE_DEST}" \
  --drive-chunk-size 64M \
  --transfers 1 \
  --retries 3 \
  --low-level-retries 10 \
  --checksum

# Confirm uploaded file exists on Drive before pruning anything
REMOTE_FILENAME="$(basename "${FINAL_ARCHIVE}")"
if ! rclone --config "${RCLONE_CONFIG}" lsf "${RCLONE_DEST}" --include "${REMOTE_FILENAME}" | grep -Fxq "${REMOTE_FILENAME}"; then
  echo "Remote verification failed: ${REMOTE_FILENAME} not found on Google Drive!" >&2
  exit 1
fi
log "Uploaded and verified ${REMOTE_FILENAME} on Google Drive folder ${GDRIVE_FOLDER_ID}."

# ---- 10. Local Retention (keep last LOCAL_KEEP_COUNT healthy archives) -------
CURRENT_STEP="prune_local"
mapfile -t LOCAL_ARCHIVES < <(ls -1t "${BACKUP_ROOT}"/supabase_backup_*.tar* 2>/dev/null || true)
if (( ${#LOCAL_ARCHIVES[@]} > LOCAL_KEEP_COUNT )); then
  for old_file in "${LOCAL_ARCHIVES[@]:${LOCAL_KEEP_COUNT}}"; do
    log "Pruning old local backup: ${old_file}"
    rm -f "${old_file}"
  done
fi

# ---- 11. Safe Google Drive Rotation (NEVER deletes newest GDRIVE_MIN_KEEP) ---
CURRENT_STEP="prune_gdrive"
mapfile -t REMOTE_ARCHIVES < <(
  rclone --config "${RCLONE_CONFIG}" lsf "${RCLONE_DEST}" \
    --files-only \
    --include "supabase_backup_*.tar*" \
    | sort -r
)

if (( ${#REMOTE_ARCHIVES[@]} > GDRIVE_MIN_KEEP )); then
  CUTOFF_EPOCH="$(date -u -d "${GDRIVE_KEEP_DAYS} days ago" +%s)"
  for old_remote in "${REMOTE_ARCHIVES[@]:${GDRIVE_MIN_KEEP}}"; do
    # Extract YYYYMMDD from supabase_backup_YYYYMMDD_HHMMSS...
    if [[ "${old_remote}" =~ supabase_backup_([0-9]{8})_([0-9]{6}) ]]; then
      file_date="${BASH_REMATCH[1]}"
      file_epoch="$(date -u -d "${file_date:0:4}-${file_date:4:2}-${file_date:6:2}" +%s 2>/dev/null || echo 0)"
      if (( file_epoch > 0 && file_epoch < CUTOFF_EPOCH )); then
        log "Pruning expired Google Drive backup (> ${GDRIVE_KEEP_DAYS}d): ${old_remote}"
        rclone --config "${RCLONE_CONFIG}" deletefile "${RCLONE_DEST}${old_remote}" || true
      fi
    fi
  done
fi

CURRENT_STEP="done"
log "Backup ${BACKUP_NAME} completed successfully!"
