#!/usr/bin/env bash
# ==============================================================================
# Smart Cut V2 — Non-Destructive Backup Restore Verification Script
# Target Path on VPS: /root/supabase_restore_test.sh
# Usage:
#   /root/supabase_restore_test.sh                           # tests latest local backup
#   /root/supabase_restore_test.sh /path/to/backup.tar[.age] # tests specific backup file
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
BACKUP_ROOT="${BACKUP_ROOT:-/root/backups/supabase}"
AGE_IDENTITY_FILE="${AGE_IDENTITY_FILE:-/root/.keys/backup_age.key}"
GPG_PASSPHRASE_FILE="${GPG_PASSPHRASE_FILE:-}"

ARCHIVE_PATH="${1:-}"
if [[ -z "${ARCHIVE_PATH}" ]]; then
  ARCHIVE_PATH="$(ls -1t "${BACKUP_ROOT}"/supabase_backup_*.tar* 2>/dev/null | head -n 1 || true)"
fi

if [[ -z "${ARCHIVE_PATH}" || ! -f "${ARCHIVE_PATH}" ]]; then
  echo "ERROR: No backup archive found to test." >&2
  exit 1
fi

TEMP_DB="restore_verify_$(date -u +%Y%m%d_%H%M%S)"
WORK_DIR="$(mktemp -d "/tmp/supabase_restore_test.XXXXXX")"

cleanup() {
  echo "[cleanup] Dropping temporary database ${TEMP_DB} (production 'postgres' untouched)..."
  docker exec "${DB_CONTAINER}" psql -U "${DB_USER}" -d postgres -v ON_ERROR_STOP=0 -c \
    "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${TEMP_DB}';" >/dev/null 2>&1 || true
  docker exec "${DB_CONTAINER}" psql -U "${DB_USER}" -d postgres -v ON_ERROR_STOP=0 -c \
    "DROP DATABASE IF EXISTS \"${TEMP_DB}\";" >/dev/null 2>&1 || true
  rm -rf "${WORK_DIR}"
}
trap cleanup EXIT

echo "=================================================================="
echo "Testing Backup Archive: ${ARCHIVE_PATH}"
echo "Isolated Test Database: ${TEMP_DB}"
echo "=================================================================="

# 1. Decrypt if encrypted
TAR_FILE="${ARCHIVE_PATH}"
if [[ "${ARCHIVE_PATH}" == *.age ]]; then
  echo "[1/5] Decrypting age archive..."
  TAR_FILE="${WORK_DIR}/decrypted.tar"
  age -d -i "${AGE_IDENTITY_FILE}" -o "${TAR_FILE}" "${ARCHIVE_PATH}"
elif [[ "${ARCHIVE_PATH}" == *.gpg ]]; then
  echo "[1/5] Decrypting gpg archive..."
  TAR_FILE="${WORK_DIR}/decrypted.tar"
  if [[ -n "${GPG_PASSPHRASE_FILE}" && -f "${GPG_PASSPHRASE_FILE}" ]]; then
    gpg --batch --yes --decrypt --passphrase-file "${GPG_PASSPHRASE_FILE}" -o "${TAR_FILE}" "${ARCHIVE_PATH}"
  else
    gpg --batch --yes --decrypt -o "${TAR_FILE}" "${ARCHIVE_PATH}"
  fi
else
  echo "[1/5] Archive is unencrypted."
fi

# 2. Extract and verify SHA-256 checksums
echo "[2/5] Extracting bundle & verifying SHA256SUMS..."
tar -xf "${TAR_FILE}" -C "${WORK_DIR}"
(cd "${WORK_DIR}" && sha256sum -c SHA256SUMS)

echo "--- manifest.json ---"
cat "${WORK_DIR}/manifest.json"
echo ""

# 3. Create isolated temporary database (NEVER touches production 'postgres')
echo "[3/5] Creating isolated temporary database ${TEMP_DB}..."
docker exec "${DB_CONTAINER}" psql -U "${DB_USER}" -d postgres -v ON_ERROR_STOP=1 -c \
  "CREATE DATABASE \"${TEMP_DB}\";"

# Prepare standard Supabase schemas & extensions in isolated DB
docker exec "${DB_CONTAINER}" psql -U "${DB_USER}" -d "${TEMP_DB}" -v ON_ERROR_STOP=0 -c \
  "CREATE EXTENSION IF NOT EXISTS pgcrypto; CREATE EXTENSION IF NOT EXISTS \"uuid-ossp\";" >/dev/null

# 4. Restore postgres.dump into isolated database
echo "[4/5] Restoring postgres.dump into ${TEMP_DB}..."
docker exec -i "${DB_CONTAINER}" pg_restore \
  -U "${DB_USER}" \
  -d "${TEMP_DB}" \
  --no-owner \
  --no-acl \
  --exit-on-error \
  < "${WORK_DIR}/postgres.dump"

# 5. Verify critical Smart Cut V2 tables and row counts
echo "[5/5] Verifying critical Smart Cut V2 tables & row counts..."
docker exec "${DB_CONTAINER}" psql -U "${DB_USER}" -d "${TEMP_DB}" -v ON_ERROR_STOP=1 <<'SQL'
SELECT
  t.table_name,
  (xpath('/row/cnt/text()', query_to_xml(format('SELECT count(*) AS cnt FROM public.%I', t.table_name), false, true, '')))[1]::text::int AS row_count
FROM (VALUES
  ('salons'),
  ('branches'),
  ('app_settings'),
  ('users'),
  ('employees'),
  ('clients'),
  ('services'),
  ('products'),
  ('invoices'),
  ('transactions'),
  ('work_shifts'),
  ('bookings'),
  ('fingerprint_logs'),
  ('tips'),
  ('sales_returns')
) AS t(table_name)
WHERE EXISTS (
  SELECT 1 FROM information_schema.tables
  WHERE table_schema = 'public' AND table_name = t.table_name
)
ORDER BY t.table_name;
SQL

echo "=================================================================="
echo "SUCCESS: Backup verified end-to-end in isolated DB ${TEMP_DB}!"
echo "=================================================================="
