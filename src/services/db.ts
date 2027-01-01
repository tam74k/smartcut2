import { SupabaseService } from './supabase';
import { OfflineSyncQueue, OfflineOpName } from './offlineSyncQueue';
import { dataUrlToBlob } from '../utils/imageUpload';
import { HeldInvoice, MakeupArtist, Booking, Transaction } from '../types';
import { sealUserRecord, hashPassword } from '../utils/securityCrypto';
import { localSalonTimeToUtcIso, utcToSalonLocal, getSalonTimezone, ensureLocalDateTimeStr, getNowLocalDateTimeStr } from '../utils/timezone';
import { getActiveShiftDate } from '../utils/shiftDate';

// ============================================================
// SmartCut DB Service — طبقة البيانات الموحدة
// تحوّل بين camelCase (TypeScript) وsnake_case (PostgreSQL)
// ============================================================

const sb = () => SupabaseService.getClient();

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function toSalonUUID(id?: string | null): string {
  if (id && UUID_REGEX.test(id)) return id;
  try {
    // 1. Authenticated session / user ALWAYS takes top priority for tenant isolation
    const session = localStorage.getItem('smartcut_session');
    if (session) {
      const parsedSession = JSON.parse(session);
      const user = parsedSession?.user || parsedSession;
      if (user?.salonId && UUID_REGEX.test(user.salonId)) return user.salonId;
      if (user?.salon_id && UUID_REGEX.test(user.salon_id)) return user.salon_id;
      if (parsedSession?.salonId && UUID_REGEX.test(parsedSession.salonId)) return parsedSession.salonId;
    }

    const currentUser = localStorage.getItem('smartcut_current_user');
    if (currentUser) {
      const parsedUser = JSON.parse(currentUser);
      if (parsedUser?.salonId && UUID_REGEX.test(parsedUser.salonId)) return parsedUser.salonId;
      if (parsedUser?.salon_id && UUID_REGEX.test(parsedUser.salon_id)) return parsedUser.salon_id;
    }

    const active = localStorage.getItem('smartcut_active_salon_id');
    if (active && UUID_REGEX.test(active)) return active;

    const s = localStorage.getItem('smartcut_app_settings');
    const parsed = s ? JSON.parse(s) : null;
    if (parsed?.salonId && UUID_REGEX.test(parsed.salonId)) return parsed.salonId;
    if (parsed?.salon_id && UUID_REGEX.test(parsed.salon_id)) return parsed.salon_id;

    if (id) {
      const storedSalons = localStorage.getItem('smartcut_salons');
      if (storedSalons) {
        const salonsList = JSON.parse(storedSalons);
        if (Array.isArray(salonsList) && salonsList.length > 0) {
          const match = salonsList.find((sl: any) => sl.id === id || sl.code?.toLowerCase() === id.toLowerCase() || sl.salonCode?.toLowerCase() === id.toLowerCase());
          if (match && UUID_REGEX.test(match.id)) return match.id;
        }
      }
    }
  } catch (e) {}
  return (id && UUID_REGEX.test(id)) ? id : '11111111-1111-4111-8111-111111111111';
}

export function toBranchUUID(id?: string | null): string | null {
  if (!id) return null;
  if (UUID_REGEX.test(id)) return id;
  return null;
}

export function getActiveAppUser(): any | null {
  try {
    const session = localStorage.getItem('smartcut_session');
    if (session) {
      const parsedSession = JSON.parse(session);
      const user = parsedSession?.user || parsedSession;
      if (user && (user.id || user.username || user.name)) return user;
    }
    const currentUser = localStorage.getItem('smartcut_current_user');
    if (currentUser) {
      const parsedUser = JSON.parse(currentUser);
      if (parsedUser && (parsedUser.id || parsedUser.username || parsedUser.name)) return parsedUser;
    }
  } catch {}
  return null;
}

export function toBool(val: any): boolean {
  if (val === true || val === 1 || val === '1' || val === '1.0' || val === 'true' || val === 'TRUE') return true;
  if (val === false || val === 0 || val === '0' || val === '0.0' || val === 'false' || val === 'FALSE' || val === null || val === undefined) return false;
  const num = Number(val);
  if (!isNaN(num)) return num > 0;
  return false;
}

export function toDateOrNull(val: any): string | null {
  if (!val) return null;
  const str = String(val).trim();
  if (!str || str === 'undefined' || str === 'null') return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) return str.substring(0, 10);
  return null;
}

// ---- تحويل snake_case → camelCase ----
export function toCamel(obj: any): any {
  if (!obj || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(toCamel);
  return Object.fromEntries(
    Object.entries(obj).map(([k, v]) => [
      k.replace(/_([a-zA-Z0-9])/g, (_, c) => c.toUpperCase()),
      toCamel(v)
    ])
  );
}

// ---- تحويل camelCase → snake_case ----
export function toSnake(obj: any): any {
  if (!obj || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(toSnake);
  return Object.fromEntries(
    Object.entries(obj).map(([k, v]) => [
      k.replace(/([A-Z])/g, '_$1').toLowerCase(),
      v instanceof Object && !Array.isArray(v) && !(v instanceof Date) ? toSnake(v) : v
    ])
  );
}

// ---- تحديد معرف الصالون ----
function getSalonId(): string {
  try {
    // 1. Authenticated session / user ALWAYS takes top priority for tenant isolation
    const session = localStorage.getItem('smartcut_session');
    if (session) {
      const parsedSession = JSON.parse(session);
      const user = parsedSession?.user || parsedSession;
      if (user?.salonId && UUID_REGEX.test(user.salonId)) return user.salonId;
      if (user?.salon_id && UUID_REGEX.test(user.salon_id)) return user.salon_id;
      if (parsedSession?.salonId && UUID_REGEX.test(parsedSession.salonId)) return parsedSession.salonId;
    }

    const currentUser = localStorage.getItem('smartcut_current_user');
    if (currentUser) {
      const parsedUser = JSON.parse(currentUser);
      if (parsedUser?.salonId && UUID_REGEX.test(parsedUser.salonId)) return parsedUser.salonId;
      if (parsedUser?.salon_id && UUID_REGEX.test(parsedUser.salon_id)) return parsedUser.salon_id;
    }

    const active = localStorage.getItem('smartcut_active_salon_id');
    if (active && UUID_REGEX.test(active)) return active;

    const s = localStorage.getItem('smartcut_app_settings');
    const parsed = s ? JSON.parse(s) : null;
    if (parsed?.salonId && UUID_REGEX.test(parsed.salonId)) return parsed.salonId;
    if (parsed?.salon_id && UUID_REGEX.test(parsed.salon_id)) return parsed.salon_id;

    return '11111111-1111-4111-8111-111111111111';
  } catch { return '11111111-1111-4111-8111-111111111111'; }
}

// ============================================================
// نظام الفحص والإنشاء التلقائي للأعمدة (Self-Healing Schema Engine) - Hardened Against SQLi
// ============================================================
const verifiedColumns = new Set<string>();
const SAFE_IDENTIFIER_REGEX = /^[a-zA-Z0-9_]+$/;
const SAFE_TYPE_REGEX = /^(?:TEXT|VARCHAR\(\d+\)|BOOLEAN|INT|INTEGER|BIGINT|NUMERIC\(\d+(?:,\s*\d+)?\)|TIMESTAMPTZ|DATE|JSONB|UUID)$/i;

export async function ensureColumn(_table: string, _column: string, _type: string = 'TEXT'): Promise<boolean> {
  // تم إيقاف استدعاء add_column_if_not_exists في سوبابيز لتوفير الموارد ومنع إجهاد السيرفر
  return true;
}

// فحص واستخدام Bucket في Supabase Storage
export async function ensureStorageBucket(bucketName: string = 'services'): Promise<boolean> {
  const client = sb();
  if (!client) return false;
  try {
    const { data: buckets } = await client.storage.listBuckets();
    const exists = buckets?.some(b => b.name === bucketName || b.id === bucketName);
    if (!exists) {
      try {
        await client.storage.createBucket(bucketName, {
          public: true,
          fileSizeLimit: 2097152 // 2MB max per service image
        });
      } catch {}
    }
    return true;
  } catch {
    return true;
  }
}

// فحص واستباق إنشاء الأعمدة الأساسية (تم إيقافه نهائياً لتوفير موارد السيرفر ومنع إجهاد Supabase)
export async function ensureCoreSchema(): Promise<void> {
  return;
}

// تم إلغاء تشغيل الفحص التلقائي لتوفير الموارد
// setTimeout(() => { ensureCoreSchema(); }, 1000);

// ============================================================
// Generic CRUD
// ============================================================
export const DB = {
  deletedInvoiceIds: new Set<string>(),

  // توليد UUID متوافق
  generateUUID(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  },

  // فحص وإنشاء عمود يدوياً
  async ensureColumn(table: string, column: string, type: string = 'TEXT'): Promise<boolean> {
    return ensureColumn(table, column, type);
  },

  // --- وحدة النسخ الاحتياطي المتقدم (Advanced Backup Module API) ---
  async fetchBackupSettings(): Promise<any> {
    try {
      const res = await fetch('/api/backup/settings');
      if (!res.ok) throw new Error(`HTTP error ${res.status}`);
      return await res.json();
    } catch (e: any) {
      console.warn('DB.fetchBackupSettings error:', e.message);
      return {
        enabled: true,
        days: ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"],
        frequencyPreset: 'every_6_hours',
        customTimes: ["02:00","14:00","23:00"],
        lastBackupAt: null
      };
    }
  },

  async saveBackupSettings(settings: any): Promise<boolean> {
    try {
      const res = await fetch('/api/backup/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings)
      });
      return res.ok;
    } catch (e: any) {
      console.error('DB.saveBackupSettings error:', e.message);
      return false;
    }
  },

  async triggerBackupNow(backupDir?: string): Promise<{ success: boolean; message?: string; backup?: any; error?: string }> {
    try {
      const res = await fetch('/api/backup/run-now', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ backupDir })
      });
      return await res.json();
    } catch (e: any) {
      return { success: false, error: e.message };
    }
  },

  async fetchBackupList(): Promise<{ logs: any[]; files: any[] }> {
    try {
      const res = await fetch('/api/backup/list');
      if (!res.ok) throw new Error(`HTTP error ${res.status}`);
      return await res.json();
    } catch (e: any) {
      console.warn('DB.fetchBackupList error:', e.message);
      return { logs: [], files: [] };
    }
  },

  // --- جلب سجلات جدول مع دعم التحديد المخصص للأعمدة والترقيم Pagination (.range) ----
  async fetchPaginated<T>(table: string, options?: {
    columns?: string;
    from?: number;
    to?: number;
    extraFilters?: Record<string, string>;
    overrideSalonId?: string;
  }): Promise<T[]> {
    const client = sb();
    if (!client) return [];
    try {
      const rawSalonId = options?.overrideSalonId || getSalonId();
      const validSalonId = rawSalonId ? toSalonUUID(rawSalonId) : '';
      let q = client.from(table).select(options?.columns || '*');
      if (validSalonId && table !== 'platform_settings' && table !== 'arab_countries' && table !== 'salons') {
        q = q.eq('salon_id', validSalonId);
      }
      if (options?.extraFilters) {
        Object.entries(options.extraFilters).forEach(([k, v]) => { q = q.eq(k, v); });
      }
      if (typeof options?.from === 'number' && typeof options?.to === 'number') {
        q = q.range(options.from, options.to);
      }

      const { data, error } = await q;
      if (error) {
        console.error(`DB.fetchPaginated[${table}]:`, error.message);
        return [];
      }
      if (!Array.isArray(data)) return [];

      data.sort((a: any, b: any) => {
        const timeA = a.created_at || a.date || a.used_at || a.id || '';
        const timeB = b.created_at || b.date || b.used_at || b.id || '';
        if (timeA > timeB) return -1;
        if (timeA < timeB) return 1;
        return 0;
      });

      return data.map(row => toCamel(row)) as T[];
    } catch (e) { console.error(`DB.fetchPaginated[${table}] exception:`, e); return []; }
  },

  // --- جلب جميع سجلات جدول مع استعادة الحقول المحفوظة محلياً إن وجدت ----
  async fetchAll<T>(table: string, extraFilters?: Record<string, string>, overrideSalonId?: string, columns: string = '*'): Promise<T[]> {
    const client = sb();
    if (!client) return [];
    try {
      const rawSalonId = overrideSalonId || getSalonId();
      const validSalonId = rawSalonId ? toSalonUUID(rawSalonId) : '';
      let allData: any[] = [];
      let page = 0;
      const pageSize = 1000;
      let hasMore = true;

      while (hasMore) {
        let q = client.from(table).select(columns);
        if (validSalonId && table !== 'platform_settings' && table !== 'arab_countries' && table !== 'salons') {
          q = q.eq('salon_id', validSalonId);
        }
        if (extraFilters) {
          Object.entries(extraFilters).forEach(([k, v]) => { q = q.eq(k, v); });
        }
        // Deterministic ordering to prevent rows shifting across range pages during pagination
        if (table === 'invoices' || table === 'transactions' || table === 'bookings' || table === 'work_shifts') {
          q = q.order('created_at', { ascending: false });
        }
        q = q.range(page * pageSize, (page + 1) * pageSize - 1);

        const { data, error } = await q;
        if (error) {
          console.error(`DB.fetchAll[${table}]:`, error.message);
          break;
        }
        if (!Array.isArray(data) || data.length === 0) {
          break;
        }

        allData = allData.concat(data);
        if (data.length < pageSize) {
          hasMore = false;
        } else {
          page++;
        }
      }

      const data = allData;

      // Fast in-memory sort by created_at / date / timestamp
      data.sort((a: any, b: any) => {
        const timeA = a.created_at || a.date || a.used_at || a.id || '';
        const timeB = b.created_at || b.date || b.used_at || b.id || '';
        if (timeA > timeB) return -1;
        if (timeA < timeB) return 1;
        return 0;
      });

      let resultData = data;
      if (table === 'invoices') {
        resultData = resultData.filter(row => !DB.deletedInvoiceIds.has(row.id));
      }
      
      return resultData.map(row => {
        const camel = toCamel(row);

        // Normalize fingerprint_logs timestamps to strict local wall-clock strings (strip Postgres +00:00 / Z so +2h shift never occurs)
        if (table === 'fingerprint_logs' && camel) {
          const rawTs = camel.timestamp || camel.logTime || camel.log_time || camel.createdAt || camel.created_at;
          if (rawTs) {
            const cleanTs = ensureLocalDateTimeStr(rawTs);
            camel.timestamp = cleanTs;
            camel.logTime = cleanTs;
            camel.log_time = cleanTs;
          }
        }

        // Normalize transactions: recover invoiceId and bookingId if column was null
        if (table === 'transactions' && camel) {
          if (!camel.invoiceId && !camel.invoice_id) {
            const fromId = typeof camel.id === 'string' ? camel.id.match(/INV-[A-Z0-9-]+/i)?.[0] : null;
            const fromDesc = typeof camel.description === 'string' ? camel.description.match(/INV-[A-Z0-9-]+/i)?.[0] : null;
            const recovered = fromId || fromDesc;
            if (recovered) {
              camel.invoiceId = recovered;
              camel.invoice_id = recovered;
            }
          } else {
            camel.invoiceId = camel.invoiceId || camel.invoice_id;
            camel.invoice_id = camel.invoice_id || camel.invoiceId;
          }

          if (!camel.bookingId && !camel.booking_id) {
            const fromId = typeof camel.id === 'string' ? camel.id.match(/BOK-[A-Z0-9-]+/i)?.[0] : null;
            const fromDesc = typeof camel.description === 'string' ? (camel.description.match(/BOK-[A-Z0-9-]+/i)?.[0] || camel.description.match(/#([A-Za-z0-9-]+)/)?.[1]) : null;
            const recovered = fromId || fromDesc;
            if (recovered) {
              camel.bookingId = recovered;
              camel.booking_id = recovered;
            }
          } else {
            camel.bookingId = camel.bookingId || camel.booking_id;
            camel.booking_id = camel.booking_id || camel.bookingId;
          }
        }

        // Hydrate any local fallback properties if needed
        if (camel && camel.id) {
          try {
            const keys = Object.keys(localStorage);
            const prefix = `smartcut_extra_${table}_${camel.id}_`;
            keys.filter(k => k.startsWith(prefix)).forEach(k => {
              const colName = k.replace(prefix, '');
              const val = JSON.parse(localStorage.getItem(k) || 'null');
              if (val !== null && camel[colName] === undefined) {
                camel[colName] = val;
              }
            });
          } catch {}
        }
        return camel;
      }) as T[];
    } catch (e) { console.error(`DB.fetchAll[${table}] exception:`, e); return []; }
  },

  // --- حفظ أو تحديث سجل مع المعالجة التلقائية للحقول غير الموجودة ---
  async upsert<T>(table: string, record: Partial<T>): Promise<T | null> {
    const client = sb();
    if (!client) return null;
    try {
      const salonId = getSalonId();
      let snakeRecord: any = toSnake(record);
      if (salonId && !snakeRecord.salon_id && table !== 'platform_settings' && table !== 'arab_countries' && table !== 'salons') {
        snakeRecord.salon_id = salonId;
      }

      let attempts = 0;
      while (attempts < 5) {
        attempts++;
        const { data, error } = await client.from(table).upsert(snakeRecord, { onConflict: 'id' }).select().single();
        
        if (!error) {
          return toCamel(data) as T;
        }

        // Check if error is due to missing column (PGRST204 or PostgreSQL 42703)
        const errMsg = error.message || '';
        const missingColMatch = errMsg.match(/Could not find the '([^']+)' column of '([^']+)'/i) 
          || errMsg.match(/column "([^"]+)" of relation "([^"]+)" does not exist/i);

        if (missingColMatch) {
          const missingCol = missingColMatch[1];
          const targetTable = missingColMatch[2] || table;
          console.warn(`[Auto-Schema] Missing column '${missingCol}' in '${targetTable}'. Attempting auto-creation...`);

          // 1. Attempt to create missing column in database via RPC
          const created = await ensureColumn(targetTable, missingCol, 'TEXT');
          if (created) {
            await new Promise(r => setTimeout(r, 200));
            continue; // Retry with column in place
          }

          // 2. If creation not possible on remote DB, strip missing column and store locally (small values only)
          if (snakeRecord.id && snakeRecord[missingCol] !== undefined) {
            try {
              const valStr = JSON.stringify(snakeRecord[missingCol]);
              if (valStr && valStr.length < 2048) {
                localStorage.setItem(`smartcut_extra_${targetTable}_${snakeRecord.id}_${missingCol}`, valStr);
              }
            } catch (_) {}
          }
          delete snakeRecord[missingCol];
          continue; // Retry without missing column
        }

        console.error(`DB.upsert[${table}]:`, error.message);
        return null;
      }
      return null;
    } catch (e) { console.error(`DB.upsert[${table}] exception:`, e); return null; }
  },

  // --- حفظ مجموعة سجلات دفعة واحدة ----
  async upsertMany<T>(table: string, records: Partial<T>[]): Promise<boolean> {
    const client = sb();
    if (!client || !records.length) return false;
    try {
      const salonId = getSalonId();
      const snakeRecords = records.map(r => {
        const s: any = toSnake(r);
        if (salonId && !s.salon_id && table !== 'platform_settings' && table !== 'arab_countries' && table !== 'salons') {
          s.salon_id = salonId;
        }
        return s;
      });
      const { error } = await client.from(table).upsert(snakeRecords, { onConflict: 'id' });
      if (error) {
        // Fallback row-by-row with self-healing upsert
        for (const rec of records) {
          await this.upsert(table, rec);
        }
      }
      return true;
    } catch (e) { console.error(`DB.upsertMany[${table}] exception:`, e); return false; }
  },

  // --- حذف سجل ----
  async remove(table: string, id: string): Promise<boolean> {
    const client = sb();
    if (!client) return false;
    try {
      const { error } = await client.from(table).delete().eq('id', id);
      if (error) { console.error(`DB.remove[${table}]:`, error.message); return false; }
      return true;
    } catch (e) { console.error(`DB.remove[${table}] exception:`, e); return false; }
  },

  // --- تحديث حقل واحد أو أكثر مع المعالجة التلقائية ---
  async patch(table: string, id: string, updates: Record<string, any>): Promise<boolean> {
    const client = sb();
    if (!client) return false;
    try {
      let snakeUpdates: any = toSnake(updates);
      let attempts = 0;
      while (attempts < 4) {
        attempts++;
        const { error } = await client.from(table).update(snakeUpdates).eq('id', id);
        if (!error) return true;

        const errMsg = error.message || '';
        const missingColMatch = errMsg.match(/Could not find the '([^']+)' column of '([^']+)'/i) 
          || errMsg.match(/column "([^"]+)" of relation "([^"]+)" does not exist/i);

        if (missingColMatch) {
          const missingCol = missingColMatch[1];
          const targetTable = missingColMatch[2] || table;
          const created = await ensureColumn(targetTable, missingCol, 'TEXT');
          if (created) {
            await new Promise(r => setTimeout(r, 200));
            continue;
          }
          if (snakeUpdates[missingCol] !== undefined) {
            try {
              const valStr = JSON.stringify(snakeUpdates[missingCol]);
              if (valStr && valStr.length < 2048) {
                localStorage.setItem(`smartcut_extra_${targetTable}_${id}_${missingCol}`, valStr);
              }
            } catch (_) {}
          }
          delete snakeUpdates[missingCol];
          continue;
        }

        console.error(`DB.patch[${table}]:`, error.message);
        return false;
      }
      return false;
    } catch (e) { console.error(`DB.patch[${table}] exception:`, e); return false; }
  },

  // ============================================================
  // وظائف مخصصة لكل كيان
  // ============================================================

  // ---- إعدادات إدارة المنظومة العامة (Platform Settings) ----
  async fetchPlatformSettings() {
    const client = sb();
    const localLogo = localStorage.getItem('smartcut_platform_logo_url') || '';
    if (!client) {
      return localLogo ? {
        platformName: 'منظومة سمارت كت برو لإدارة الصالونات',
        platformPhone: '0500000000',
        platformEmail: 'admin@smartcut.app',
        logoUrl: localLogo,
        platformLogoUrl: localLogo
      } : null;
    }
    try {
      const { data, error } = await client.from('platform_settings').select('*').limit(1).maybeSingle();
      if (error) { console.error('DB.fetchPlatformSettings:', error.message); }
      if (data) {
        const camel = toCamel(data);
        const resolvedLogo = camel.logoUrl || camel.platformLogoUrl || localLogo || '';
        return {
          ...camel,
          logoUrl: resolvedLogo,
          platformLogoUrl: resolvedLogo,
          requireTrialOtp: camel.requireTrialOtp !== undefined ? Boolean(camel.requireTrialOtp) : true,
          trialOtpMinutes: Number(camel.trialOtpMinutes) || 2,
          trialOtpTemplate: camel.trialOtpTemplate || 'رمز التحقق الخاص بك لتفعيل حساب صالونك التجريبي في {platformName} هو:\n🔐 {otp}\n\nصلاحية الرمز دقيقتين فقط (120 ثانية).'
        };
      }
      if (localLogo) {
        return {
          platformName: 'منظومة سمارت كت برو لإدارة الصالونات',
          platformPhone: '0500000000',
          platformEmail: 'admin@smartcut.app',
          logoUrl: localLogo,
          platformLogoUrl: localLogo,
          requireTrialOtp: true,
          trialOtpMinutes: 2,
          trialOtpTemplate: 'رمز التحقق الخاص بك لتفعيل حساب صالونك التجريبي في {platformName} هو:\n🔐 {otp}\n\nصلاحية الرمز دقيقتين فقط (120 ثانية).'
        };
      }
      return null;
    } catch (e) { return null; }
  },

  async savePlatformSettings(settings: any) {
    const client = sb();
    const logoVal = settings.logoUrl || settings.platformLogoUrl || '';
    if (logoVal) {
      localStorage.setItem('smartcut_platform_logo_url', logoVal);
      // فحص وإنشاء الحقل أولاً في قاعدة البيانات قبل التعامل معه
      await ensureColumn('platform_settings', 'logo_url', 'TEXT');
    }
    if (!client) return false;
    try {
      const snap: any = {
        id: '00000000-0000-0000-0000-000000000000',
        platform_name: settings.platformName || 'منظومة سمارت كت برو لإدارة الصالونات',
        platform_phone: settings.platformPhone || '0500000000',
        platform_email: settings.platformEmail || 'admin@smartcut.app',
        evolution_api_url: settings.evolutionApiUrl || null,
        evolution_api_key: settings.evolutionApiKey || null,
        evolution_instance_name: settings.evolutionInstanceName || 'smartcut_platform_main',
        require_trial_otp: settings.requireTrialOtp !== undefined ? Boolean(settings.requireTrialOtp) : true,
        trial_otp_minutes: Number(settings.trialOtpMinutes) || 2,
        trial_otp_template: settings.trialOtpTemplate || 'رمز التحقق الخاص بك لتفعيل حساب صالونك التجريبي في {platformName} هو:\n🔐 {otp}\n\nصلاحية الرمز دقيقتين فقط (120 ثانية).',
        default_trial_days: settings.defaultTrialDays ?? 7,
        master_programmer_key: settings.masterProgrammerKey || 'dev@smartcut2026',
        ai_provider: settings.aiProvider || 'builtin',
        ai_api_key: settings.aiApiKey || null,
        ai_model: settings.aiModel || 'gemini-3.8-flash',
        updated_at: new Date().toISOString()
      };
      if (logoVal) {
        snap.logo_url = logoVal;
      }
      const { error } = await client.from('platform_settings').upsert(snap, { onConflict: 'id' });
      if (error) {
        // If logo_url column isn't in PostgreSQL schema cache yet, fallback without it
        delete snap.logo_url;
        delete snap.platform_logo_url;
        const { error: fallbackErr } = await client.from('platform_settings').upsert(snap, { onConflict: 'id' });
        if (fallbackErr) {
          console.error('DB.savePlatformSettings:', fallbackErr.message);
          return false;
        }
      }
      return true;
    } catch (e) { return false; }
  },

  // ---- الفواتير المعلقة والمفتوحة (Held / Suspended Invoices) ----
  async fetchHeldInvoices(salonId?: string, branchId?: string): Promise<HeldInvoice[]> {
    const client = sb();
    if (!client) return [];
    try {
      const validSalonId = toSalonUUID(salonId || getSalonId());
      let q = client.from('held_invoices').select('*');
      if (validSalonId) {
        q = q.eq('salon_id', validSalonId);
      }
      if (branchId) {
        q = q.eq('branch_id', branchId);
      }
      q = q.order('held_at', { ascending: false });
      const { data, error } = await q;
      if (error) {
        console.error('DB.fetchHeldInvoices:', error.message);
        return [];
      }
      return (data || []).map(row => {
        const camel = toCamel(row);
        if (!camel.discount && (camel.discountType || camel.discountValue !== undefined)) {
          camel.discount = {
            type: camel.discountType || 'fixed',
            value: Number(camel.discountValue) || 0
          };
        }
        if (!camel.cart && Array.isArray(camel.items)) {
          camel.cart = camel.items;
        }
        if (!Array.isArray(camel.cart)) {
          camel.cart = [];
        } else {
          camel.cart = camel.cart.map((c: any) => {
            const p = Number(c?.item?.displayPrice ?? c?.item?.display_price ?? c?.item?.price ?? c?.price ?? 0);
            const safePrice = isNaN(p) ? 0 : p;
            return {
              ...c,
              price: safePrice,
              item: {
                ...(c?.item || {}),
                id: c?.item?.id || c?.id || c?.cartId,
                name: c?.item?.name || c?.name || 'خدمة',
                price: safePrice,
                displayPrice: safePrice
              }
            };
          });
        }
        if (!camel.advancePayments && camel.advance_payments) {
          camel.advancePayments = camel.advance_payments;
        }
        if (!camel.bookingId && camel.booking_id) {
          camel.bookingId = camel.booking_id;
        }
        if (!camel.client && (camel.clientName || camel.clientPhone || camel.clientId)) {
          camel.client = {
            id: camel.clientId || 'client-walkin',
            name: camel.clientName || '',
            phone: camel.clientPhone || '',
            gender: 'men'
          };
        }
        if (!camel.timeStr && camel.heldAt) {
          try {
            camel.timeStr = new Date(camel.heldAt).toLocaleTimeString('ar-SA', { hour: '2-digit', minute: '2-digit' });
          } catch {}
        }
        camel.isOpen = camel.isOpen !== undefined ? camel.isOpen : !!camel.is_open;
        camel.openedBy = camel.openedBy || camel.opened_by || undefined;
        camel.isWaselInvoice = Boolean(camel.isWaselInvoice ?? camel.is_wasel_invoice);
        camel.waselReason = camel.waselReason || camel.wasel_reason || '';
        camel.waselRecipientName = camel.waselRecipientName || camel.wasel_recipient_name || '';
        return camel;
      });
    } catch (e) {
      console.error('DB.fetchHeldInvoices exception:', e);
      return [];
    }
  },

  async saveHeldInvoice(held: HeldInvoice): Promise<boolean> {
    const client = sb();
    if (!client) return false;
    try {
      const validSalonId = toSalonUUID(held.salonId || getSalonId());
      if (!validSalonId) return false;

      const normalizedCart = (held.cart || []).map((c: any) => {
        const p = Number(c?.item?.displayPrice ?? c?.item?.price ?? c?.price ?? 0);
        const safePrice = isNaN(p) ? 0 : p;
        return {
          ...c,
          price: safePrice,
          item: {
            ...(c?.item || {}),
            id: c?.item?.id || c?.id || c?.cartId,
            name: c?.item?.name || c?.name || 'خدمة',
            price: safePrice,
            displayPrice: safePrice
          }
        };
      });

      const snake: any = {
        id: held.id,
        salon_id: validSalonId,
        branch_id: toBranchUUID(held.branchId) || held.branchId || null,
        client_id: held.client?.id || null,
        client_name: held.client?.name || held.clientSearch || 'عميل',
        client_phone: held.client?.phone || '',
        client_search: held.clientSearch || held.client?.name || '',
        cart: normalizedCart,
        items: normalizedCart,
        discount_type: held.discount?.type || 'fixed',
        discount_value: held.discount?.value || 0,
        advance_deduction: Number(held.advanceDeduction) || 0,
        advance_payments: held.advancePayments || [],
        booking_id: held.bookingId || null,
        is_remedy_invoice: !!held.isRemedyInvoice,
        remedy_reason: held.remedyReason || null,
        is_wasel_invoice: !!held.isWaselInvoice,
        wasel_reason: held.waselReason || null,
        wasel_recipient_name: held.waselRecipientName || null,
        before_photo_url: held.beforePhotoUrl || null,
        after_photo_url: held.afterPhotoUrl || null,
        note: held.note || (held as any).notes || null,
        notes: held.note || (held as any).notes || null,
        held_at: held.heldAt || new Date().toISOString(),
        queue_number: held.queueNumber || null,
        queue_ticket_id: held.queueTicketId || null,
        is_open: held.isOpen !== undefined ? !!held.isOpen : false,
        opened_by: held.openedBy || null,
        total: normalizedCart.reduce((sum, c) => sum + ((Number(c?.item?.displayPrice ?? c?.price) || 0) * (c?.quantity || 1)), 0)
      };

      const { error } = await client.from('held_invoices').upsert(snake, { onConflict: 'id' });
      if (error) {
        console.error('DB.saveHeldInvoice error:', error.message);
        return false;
      }

      // إشعار فوري للشاشات والتبويبات المفتوحة عبر BroadcastChannel
      if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
        try {
          const bc = new BroadcastChannel(`smartcut_held_${held.salonId || 'default'}`);
          bc.postMessage({ type: 'HELD_INVOICES_UPDATED', id: held.id });
          bc.close();
        } catch {}
      }

      return true;
    } catch (e) {
      console.error('DB.saveHeldInvoice exception:', e);
      return false;
    }
  },

  async removeHeldInvoice(id: string): Promise<boolean> {
    const client = sb();
    if (!client) return false;
    try {
      const { error } = await client.from('held_invoices').delete().eq('id', id);
      if (error) {
        console.error('DB.removeHeldInvoice error:', error.message);
        return false;
      }
      if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
        try {
          const bc = new BroadcastChannel('smartcut_held_default');
          bc.postMessage({ type: 'HELD_INVOICES_UPDATED', id });
          bc.close();
        } catch {}
      }
      return true;
    } catch (e) {
      return false;
    }
  },

  async removeHeldInvoiceByTicket(queueTicketId: string): Promise<boolean> {
    const client = sb();
    if (!client) return false;
    try {
      const { error } = await client.from('held_invoices').delete().or(`id.eq.${queueTicketId},queue_ticket_id.eq.${queueTicketId}`);
      if (error) {
        console.error('DB.removeHeldInvoiceByTicket error:', error.message);
        return false;
      }
      return true;
    } catch (e) {
      return false;
    }
  },

  // ---- الصالونات والمستأجرين (Salons / Tenants) ----
  async fetchSalons() {
    const client = sb();
    if (!client) return [];
    try {
      const { data, error } = await client.from('salons').select('*').order('created_at', { ascending: true });
      if (error) { console.error('DB.fetchSalons:', error.message); return []; }
      return (data || []).map(toCamel);
    } catch (e) { return []; }
  },

  async fetchSalonById(salonId: string) {
    const client = sb();
    if (!client || !salonId) return null;
    try {
      const validId = toSalonUUID(salonId);
      const { data, error } = await client.from('salons').select('*').eq('id', validId).maybeSingle();
      if (error || !data) return null;
      return toCamel(data);
    } catch { return null; }
  },

  async saveSalon(s: any) {
    const client = sb();
    if (!client) return false;
    try {
      const validSalonId = toSalonUUID(s.id);
      
      // Fetch existing salon to merge and protect actual salon name and credentials from being overwritten by defaults
      const { data: existingSalon } = await client
        .from('salons')
        .select('*')
        .eq('id', validSalonId)
        .maybeSingle();

      const safeName = (s.name && s.name !== 'صالون سمارت كت' && s.name !== 'الصالون')
        ? s.name
        : (existingSalon?.name || s.name || 'صالون سمارت كت');

      const safePhone = (s.phone && s.phone !== '0500000000')
        ? s.phone
        : (existingSalon?.phone || s.phone || '');

      const safeTaxNumber = (s.taxNumber || s.tax_number) && (s.taxNumber !== '300000000000003' && s.tax_number !== '300000000000003')
        ? (s.taxNumber || s.tax_number)
        : (existingSalon?.tax_number || s.taxNumber || s.tax_number || '300000000000003');

      const safeCommercialReg = (s.commercialReg || s.commercial_reg) && (s.commercialReg !== '1010000000' && s.commercial_reg !== '1010000000')
        ? (s.commercialReg || s.commercial_reg)
        : (existingSalon?.commercial_reg || s.commercialReg || s.commercial_reg || '1010000000');

      const normalizePlan = (p?: string): string => {
        const lower = (p || '').toLowerCase();
        if (lower === 'starter' || lower === 'basic') return 'starter';
        if (lower === 'enterprise' || lower === 'vip') return 'enterprise';
        return 'pro';
      };

      const snap: any = {
        id: validSalonId,
        code: s.code || existingSalon?.code,
        name: safeName,
        salon_type: s.salonType || existingSalon?.salon_type || 'men',
        tax_number: safeTaxNumber,
        commercial_reg: safeCommercialReg,
        phone: safePhone,
        email: s.email || existingSalon?.email,
        owner_name: (s.ownerName && s.ownerName !== 'صالون سمارت كت') ? s.ownerName : (existingSalon?.owner_name || s.ownerName || safeName),
        owner_email: s.ownerEmail || s.email || existingSalon?.owner_email,
        country: s.country || existingSalon?.country || 'المملكة العربية السعودية',
        currency: s.currency || existingSalon?.currency || 'SAR',
        timezone: s.timezone || existingSalon?.timezone || getSalonTimezone(s) || 'Asia/Riyadh',
        address: s.address || existingSalon?.address || s.country,
        logo_url: s.logoUrl !== undefined ? s.logoUrl : (existingSalon?.logo_url || null),
        is_active: s.isActive !== undefined ? s.isActive : (existingSalon?.is_active ?? true),
        subscription_status: s.subscriptionStatus || existingSalon?.subscription_status || 'trial',
        subscription_plan: normalizePlan(s.subscriptionPlan || existingSalon?.subscription_plan || 'pro'),
        subscription_start_date: toDateOrNull(s.subscriptionStartDate) || existingSalon?.subscription_start_date || new Date().toISOString().split('T')[0],
        subscription_end_date: toDateOrNull(s.subscriptionEndDate) || existingSalon?.subscription_end_date || new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0],
        trial_days: s.trialDays || existingSalon?.trial_days || 7,
        max_branches: s.maxBranches || existingSalon?.max_branches || 3,
        max_users: s.maxUsers || existingSalon?.max_users || 10,
        evolution_instance_name: s.evolutionInstanceName ?? s.waInstantName ?? existingSalon?.evolution_instance_name ?? null,
        evolution_api_key: s.evolutionApiKey ?? s.waApiKey ?? existingSalon?.evolution_api_key ?? null,
        evolution_api_url: s.evolutionApiUrl ?? existingSalon?.evolution_api_url ?? null,
        updated_at: new Date().toISOString()
      };
      let { error } = await client.from('salons').upsert(snap, { onConflict: 'id' });
      let salonAttempts = 0;
      while (error && salonAttempts < 5) {
        salonAttempts++;
        const colMatch = error.message.match(/Could not find the '([^']+)' column/i);
        if (colMatch && colMatch[1] && snap[colMatch[1]] !== undefined) {
          delete snap[colMatch[1]];
          const retry = await client.from('salons').upsert(snap, { onConflict: 'id' });
          error = retry.error;
          continue;
        }
        break;
      }
      if (error) { console.error('DB.saveSalon error:', error.message); return false; }
      return true;
    } catch (e) { console.error('DB.saveSalon exception:', e); return false; }
  },

  // ---- الفروع (Branches) ----
  async fetchBranches(salonId?: string) {
    const client = sb();
    if (!client) return [];
    try {
      let q = client.from('branches').select('*');
      if (salonId) {
        q = q.eq('salon_id', toSalonUUID(salonId));
      }
      const { data, error } = await q.order('created_at', { ascending: true });
      if (error) { console.error('DB.fetchBranches:', error.message); return []; }
      return (data || []).map(row => {
        const c = toCamel(row);
        let st: any = {};
        if (typeof row.settings === 'object' && row.settings) {
          st = row.settings;
        } else if (typeof row.settings === 'string' && row.settings) {
          try { st = JSON.parse(row.settings); } catch {}
        }
        return {
          ...c,
          storageLimitMb: Number(c.storageLimitMb ?? st.storageLimitMb ?? 50),
          usedStorageBytes: Number(c.usedStorageBytes ?? st.usedStorageBytes ?? 0),
          isMain: toBool(c.isMain),
          isActive: toBool(c.isActive),
          vatEnabled: c.vatEnabled !== undefined ? toBool(c.vatEnabled) : true,
          vatRate: Number(c.vatRate ?? 15)
        };
      });
    } catch (e) { return []; }
  },

  async saveBranch(b: any) {
    const client = sb();
    if (!client) return false;
    try {
      const validSalonId = toSalonUUID(b.salonId);
      const branchCode = b.code || 'BR-01';
      let validBranchId: string | undefined;
      
      // If branch exists by salon_id and code, adopt its id to avoid duplicate key violation
      if (validSalonId && branchCode) {
        try {
          const { data: existing } = await client.from('branches')
            .select('id, settings')
            .eq('salon_id', validSalonId)
            .eq('code', branchCode)
            .maybeSingle();
          if (existing?.id) {
            validBranchId = existing.id;
          }
        } catch {}
      }

      const currentSettings = (typeof b.settings === 'object' && b.settings) ? b.settings : {};
      const storageLimitMb = Number(b.storageLimitMb ?? currentSettings.storageLimitMb ?? 50);
      const usedStorageBytes = Number(b.usedStorageBytes ?? currentSettings.usedStorageBytes ?? 0);

      const snap: any = {
        ...(validBranchId ? { id: validBranchId } : (b.id ? { id: b.id } : {})),
        salon_id: validSalonId,
        salon_code: b.salonCode || 'SC-01',
        code: branchCode,
        name: b.name,
        phone: b.phone || null,
        address: b.address || null,
        city: b.city || null,
        country: b.country || 'المملكة العربية السعودية',
        currency: b.currency || 'SAR',
        timezone: b.timezone || null,
        vat_rate: b.vatRate ?? 15,
        vat_enabled: b.vatEnabled !== false,
        tax_number: b.taxNumber || null,
        commercial_reg: b.commercialReg || null,
        is_main: b.isMain || false,
        is_active: b.isActive !== false,
        status: b.status || 'active',
        evolution_instance_name: b.evolutionInstanceName || null,
        settings: {
          ...currentSettings,
          storageLimitMb,
          usedStorageBytes
        },
        updated_at: new Date().toISOString()
      };

      const { error } = await client.from('branches').upsert(snap, { onConflict: 'id' });
      if (error) {
        if (error.message?.includes('branches_salon_id_code_key')) {
          // If code conflict occurs, update the existing branch record directly
          const { id: _ignoreId, ...updateFields } = snap;
          const { error: updateErr } = await client.from('branches')
            .update(updateFields)
            .eq('salon_id', validSalonId)
            .eq('code', snap.code);
          if (!updateErr) return true;
        }
        console.error('DB.saveBranch error:', error.message);
        return false;
      }
      return true;
    } catch (e) { console.error('DB.saveBranch exception:', e); return false; }
  },

  async deleteBranch(branchId: string) {
    const client = sb();
    if (!client) return false;
    try {
      const { error } = await client.from('branches').delete().eq('id', branchId);
      if (error) {
        console.error('DB.deleteBranch error:', error.message);
        return false;
      }
      return true;
    } catch (e) {
      console.error('DB.deleteBranch exception:', e);
      return false;
    }
  },

  // ---- المستخدمون (Users) ----
  async fetchUsers(salonId?: string) {
    const client = sb();
    if (!client) return [];
    try {
      let q = client.from('users').select('*');
      if (salonId) {
        q = q.eq('salon_id', toSalonUUID(salonId));
      }
      const { data, error } = await q.order('created_at', { ascending: true });
      if (error) { console.error('DB.fetchUsers:', error.message); return []; }
      return (data || []).map(dbUserToApp);
    } catch (e) { return []; }
  },

  async saveUser(u: any, salonIdOverride?: string) {
    const client = sb();
    if (!client) return false;
    try {
      const validSalonId = toSalonUUID(salonIdOverride || u.salonId || getSalonId());
      let validBranchId = toBranchUUID(u.branchId);
      let branchCode = u.branchCode || null;

      // Auto resolve branch UUID and code from branches if branch is provided as code, name (e.g. Dana-Zayed), or id
      if (validSalonId && (u.branchId || u.branchCode)) {
        try {
          const rawBranch = String(u.branchId || u.branchCode).trim();
          const { data: bList } = await client.from('branches').select('id, code, name').eq('salon_id', validSalonId);
          if (bList && bList.length > 0) {
            const matched = bList.find((b: any) => 
              b.id === u.branchId || 
              (b.code && b.code.toLowerCase() === rawBranch.toLowerCase()) || 
              (b.name && b.name.toLowerCase() === rawBranch.toLowerCase()) ||
              (b.name && rawBranch.toLowerCase().includes(b.name.toLowerCase())) ||
              (b.code && rawBranch.toLowerCase().includes(b.code.toLowerCase()))
            );
            if (matched) {
              validBranchId = matched.id;
              branchCode = matched.code || branchCode;
            }
          }
        } catch (e) {
          console.warn('DB.saveUser branch resolve warning:', e);
        }
      }

      const cleanUsername = (u.username || '').trim().toLowerCase();
      const userUuid = u.id && u.id.includes('-') && u.id.length === 36 ? u.id : DB.generateUUID();
      
      const normalizedRole = u.role === 'kiosk' ? 'custom' : (u.role || 'cashier');
      const normalizedScreens = (u.role === 'admin' || u.role === 'owner' || u.role === 'programmer')
        ? ['*']
        : (Array.isArray(u.screens) ? u.screens.filter((s: string) => s !== '*') : []);
      const normalizedActions = (u.role === 'admin' || u.role === 'owner' || u.role === 'programmer')
        ? ['*']
        : (Array.isArray(u.actions) ? u.actions.filter((a: string) => a !== '*') : []);

      // Securely hash password if not already hashed with sc26$ salt
      const rawPassword = String(u.password || (u as any).passwordHash || (u as any).password_hash || '123456').trim();
      const securePassword = rawPassword.startsWith('sc26$') ? rawPassword : hashPassword(rawPassword);

      // Cryptographically seal user record to prevent external tampering
      const sealed = sealUserRecord({
        ...u,
        id: userUuid,
        salonId: validSalonId,
        branchId: validBranchId,
        branchCode: branchCode || u.branchCode,
        username: cleanUsername,
        password: securePassword,
        role: normalizedRole,
        screens: normalizedScreens,
        actions: normalizedActions,
        active: u.active !== false
      });

      const snap: any = {
        id: userUuid,
        salon_id: validSalonId,
        branch_id: validBranchId,
        salon_code: u.salonCode || 'SC-01',
        branch_code: branchCode || u.branchCode || 'BR-01',
        username: cleanUsername,
        email: u.email || null,
        employee_id: u.employeeId || null,
        password_hash: securePassword,
        name: u.name || cleanUsername,
        role: normalizedRole,
        custom_role_id: u.customRoleId || null,
        phone: u.phone || null,
        active: u.active !== false,
        screens: normalizedScreens,
        actions: normalizedActions,
        avatar: u.avatar || null,
        security_hash: sealed.integritySignature,
        integrity_signature: sealed.integritySignature,
        updated_at: new Date().toISOString()
      };
      let { error } = await client.from('users').upsert(snap, { onConflict: 'username' });
      let userAttempts = 0;
      while (error && userAttempts < 5) {
        userAttempts++;
        const colMatch = error.message.match(/Could not find the '([^']+)' column/i);
        if (colMatch && colMatch[1] && snap[colMatch[1]] !== undefined) {
          delete snap[colMatch[1]];
          const retry = await client.from('users').upsert(snap, { onConflict: 'username' });
          error = retry.error;
          continue;
        }
        if (error.message.includes('employee_id') && snap.employee_id !== undefined) {
          delete snap.employee_id;
          const retry = await client.from('users').upsert(snap, { onConflict: 'username' });
          error = retry.error;
          continue;
        }
        if (error.message && (error.message.includes('role') || error.message.includes('check constraint') || error.message.includes('users_role_check')) && snap.role === 'makeup_artist') {
          snap.role = 'custom';
          const retry = await client.from('users').upsert(snap, { onConflict: 'username' });
          error = retry.error;
          continue;
        }
        break;
      }
      if (error) { 
        console.error('DB.saveUser error:', error.message); 
        return false; 
      }
      return true;
    } catch (e) { 
      console.error('DB.saveUser exception:', e); 
      return false; 
    }
  },

  async deleteUser(userId: string) {
    const client = sb();
    if (!client) return false;
    try {
      const { error } = await client.from('users').delete().eq('id', userId);
      if (error) { console.error('DB.deleteUser error:', error.message); return false; }
      return true;
    } catch (e) { return false; }
  },

  // ---- الأدوار والصلاحيات المخصصة (Custom Roles) ----
  async fetchCustomRoles(salonId?: string) {
    const client = sb();
    if (!client) return [];
    try {
      const validSalonId = toSalonUUID(salonId || getSalonId());
      let q = client.from('custom_roles').select('*');
      if (validSalonId) {
        q = q.eq('salon_id', validSalonId);
      }
      const { data, error } = await q.order('created_at', { ascending: false });
      if (error) { console.error('DB.fetchCustomRoles error:', error.message); return []; }

      const dummyIds = new Set([
        'role-owner', 'role-admin', 'role-supervisor', 'role-accountant',
        'role-warehouse-manager', 'role-cashier', 'role-receptionist', 'role-barber'
      ]);

      return (data || [])
        .filter((r: any) => !dummyIds.has(r.id) && !r.is_system)
        .map((r: any) => ({
          id: r.id,
          salonId: r.salon_id,
          name: r.name,
          description: r.description || '',
          screens: Array.isArray(r.screens) ? r.screens : (typeof r.screens === 'string' ? JSON.parse(r.screens) : ['*']),
          actions: Array.isArray(r.actions) ? r.actions : (typeof r.actions === 'string' ? JSON.parse(r.actions) : ['*']),
          isSystem: r.is_system || false,
          createdAt: r.created_at ? r.created_at.split('T')[0] : new Date().toISOString().split('T')[0]
        }));
    } catch (e) { console.error('DB.fetchCustomRoles exception:', e); return []; }
  },

  async saveCustomRole(r: any, salonId?: string) {
    const client = sb();
    if (!client || !r) return null;
    const validSalonId = toSalonUUID(salonId || r.salonId || getSalonId());
    try {
      const snap = {
        id: r.id,
        salon_id: validSalonId,
        name: r.name,
        description: r.description || null,
        screens: r.screens || ['*'],
        actions: r.actions || ['*'],
        is_system: false,
        created_at: r.createdAt ? new Date(r.createdAt).toISOString() : new Date().toISOString()
      };
      const { error } = await client.from('custom_roles').upsert(snap, { onConflict: 'id' });
      if (error) { console.error('DB.saveCustomRole error:', error.message); return null; }
      return r;
    } catch (e) { console.error('DB.saveCustomRole exception:', e); return null; }
  },

  async deleteCustomRole(roleId: string) {
    return DB.remove('custom_roles', roleId);
  },

  async clearDemoCustomRoles(salonId?: string) {
    const client = sb();
    if (!client) return;
    try {
      const validSalonId = toSalonUUID(salonId || getSalonId());
      const dummyIds = [
        'role-owner', 'role-admin', 'role-supervisor', 'role-accountant',
        'role-warehouse-manager', 'role-cashier', 'role-receptionist', 'role-barber'
      ];
      for (const id of dummyIds) {
        await client.from('custom_roles').delete().eq('id', id);
      }
      if (validSalonId) {
        await client.from('custom_roles').delete().eq('salon_id', validSalonId).eq('is_system', true);
      }
    } catch (e) { console.error('DB.clearDemoCustomRoles exception:', e); }
  },

  // ---- إعدادات الصالون (App Settings) ----
  async fetchSettings(salonId: string) {
    const client = sb();
    if (!client) return null;
    try {
      const validSalonId = toSalonUUID(salonId);
      const { data, error } = await client.from('app_settings').select('*').eq('salon_id', validSalonId).maybeSingle();
      if (error) { console.error('DB.fetchSettings:', error.message); return null; }
      
      // Auto-heal: If salon exists in salons table but has no app_settings row yet, create it automatically!
      if (!data) {
        const { data: salonRow } = await client.from('salons').select('*').eq('id', validSalonId).maybeSingle();
        if (salonRow) {
          const { data: mainBranch } = await client.from('branches').select('id, code, phone, address').eq('salon_id', validSalonId).eq('is_main', true).maybeSingle();
          const initialSet: any = {
            salonId: salonRow.id,
            salonCode: salonRow.code,
            branchId: mainBranch?.id || null,
            branchCode: mainBranch?.code || 'BR-01',
            salonName: salonRow.name || 'الصالون',
            salonType: salonRow.salon_type || 'men',
            taxNumber: salonRow.tax_number || '300000000000003',
            commercialReg: salonRow.commercial_reg || '1010000000',
            vatEnabled: true,
            vatRate: (salonRow.currency === 'SAR' || (salonRow.country && /السعودية|saudi/i.test(salonRow.country))) ? 15 : 14,
            currency: salonRow.currency || 'EGP',
            country: salonRow.country || 'جمهورية مصر العربية',
            phone: salonRow.phone || mainBranch?.phone || '',
            address: salonRow.address || mainBranch?.address || '',
            logoUrl: salonRow.logo_url || null,
            printerName: 'طابعة الكاشير',
            paperSize: '80mm',
            printAutomatically: false,
            zatcaEnabled: !!(salonRow.country && /السعودية|saudi/i.test(salonRow.country)),
            receiptHeaderNote: `أهلاً بكم في ${salonRow.name || 'صالونكم المميز'}`,
            receiptFooterNote: 'شكراً لزيارتكم ونسعد بخدمتكم دائماً',
            bookingNotes: 'يرجى الحضور قبل الموعد بـ 10 دقائق',
            treasuries: [
              { id: 'main', name: 'الخزنة الرئيسية', isMain: true },
              { id: 'cash', name: 'كاش الدرج', isMain: false },
              { id: 'card', name: 'فيزا', isMain: false },
              { id: 'instapay', name: 'انستاباي', isMain: false },
              { id: 'vodafone_cash', name: 'فودافون كاش', isMain: false }
            ],
            expenseCategories: ['إيجار', 'كهرباء ومياه', 'صيانة ومطبوعات', 'أدوات ومستهلكات', 'ضيافة ونظافة', 'أخرى']
          };
          await this.saveSettings(validSalonId, initialSet);
          return initialSet;
        }
        return null;
      }

      const res = toCamel(data);
      if (data.vat_enabled !== undefined && data.vat_enabled !== null) {
        res.vatEnabled = toBool(data.vat_enabled);
      }
      if (data.zatca_enabled !== undefined && data.zatca_enabled !== null) {
        res.zatcaEnabled = toBool(data.zatca_enabled);
      }
      if (data.print_automatically !== undefined && data.print_automatically !== null) {
        res.printAutomatically = toBool(data.print_automatically);
      }
      if (data.show_dashboard_analytics !== undefined && data.show_dashboard_analytics !== null) {
        res.showDashboardAnalytics = toBool(data.show_dashboard_analytics);
      }
      if (data.show_employee_analytics !== undefined && data.show_employee_analytics !== null) {
        res.showEmployeeAnalytics = toBool(data.show_employee_analytics);
      }

      const bRules = typeof data.booking_rules === 'object' && data.booking_rules ? data.booking_rules : {};
      const uiSet = typeof data.ui_settings === 'object' && data.ui_settings ? data.ui_settings : {};

      res.depositRefundAllowedDays = bRules.depositRefundAllowedDays ?? uiSet.depositRefundAllowedDays ?? (Number(data.deposit_refund_allowed_days) || 0);
      res.deposit_refund_allowed_days = res.depositRefundAllowedDays;
      res.openrouterApiKey = uiSet.openrouterApiKey || null;
      res.openrouterModel = uiSet.openrouterModel || null;
      res.instantCommissionFromDrawer = data.instant_commission_from_drawer !== undefined 
        ? toBool(data.instant_commission_from_drawer) 
        : (uiSet.instantCommissionFromDrawer !== undefined ? toBool(uiSet.instantCommissionFromDrawer) : false);

      const directDeductionRaw = data.tips_direct_cash_deduction !== undefined ? toBool(data.tips_direct_cash_deduction) : undefined;
      const isPooledMethod = data.tip_payout_method === 'pooled_deferred' || uiSet.tipPayoutMethod === 'pooled_deferred' || directDeductionRaw === false;
      const resolvedTipMethod = isPooledMethod ? 'pooled_deferred' : (data.tip_payout_method || uiSet.tipPayoutMethod || 'instant_cash');
      res.tipPayoutMethod = resolvedTipMethod;
      res.tip_payout_method = resolvedTipMethod;
      res.tipsDirectCashDeduction = resolvedTipMethod === 'instant_cash';
      res.tips_direct_cash_deduction = resolvedTipMethod === 'instant_cash';

      res.allowNonCashTips = data.allow_non_cash_tips !== undefined ? toBool(data.allow_non_cash_tips) : (uiSet.allowNonCashTips !== undefined ? toBool(uiSet.allowNonCashTips) : true);
      res.enableDualPricing = data.enable_dual_pricing !== undefined ? toBool(data.enable_dual_pricing) : (uiSet.enableDualPricing !== undefined ? toBool(uiSet.enableDualPricing) : false);
      res.requireEmployeeForServices = data.require_employee_for_services !== undefined ? toBool(data.require_employee_for_services) : (uiSet.requireEmployeeForServices !== undefined ? toBool(uiSet.requireEmployeeForServices) : false);
      res.whatsappEnabled = data.whatsapp_enabled !== undefined ? toBool(data.whatsapp_enabled) : (uiSet.whatsappEnabled !== undefined ? toBool(uiSet.whatsappEnabled) : true);
      res.whatsappSettings = (typeof data.whatsapp_settings === 'object' && data.whatsapp_settings) ? data.whatsapp_settings : (uiSet.whatsappSettings || {});
      res.invoiceLanguage = (uiSet.invoiceLanguage === 'en' || data.invoice_language === 'en') ? 'en' : 'ar';
      res.showTechnicianOnInvoice = uiSet.showTechnicianOnInvoice !== undefined ? toBool(uiSet.showTechnicianOnInvoice) : false;
      res.idleLogoutMinutes = Number(uiSet.idleLogoutMinutes ?? 0) || 0;
      res.posItemOrderByBranch = (uiSet.posItemOrderByBranch && typeof uiSet.posItemOrderByBranch === 'object') ? uiSet.posItemOrderByBranch : {};
      res.salonGallery = Array.isArray(uiSet.salonGallery)
        ? uiSet.salonGallery.filter((g: any) => !g?.salonId || g.salonId === validSalonId)
        : [];
      res.visitEvaluations = Array.isArray(uiSet.visitEvaluations)
        ? uiSet.visitEvaluations.filter((v: any) => !v?.salonId || v.salonId === validSalonId)
        : [];

      // ربط حقل evolution_api_url في جدول app_settings بشكل مباشر وصريح
      res.evolutionApiUrl = data.evolution_api_url || res.evolutionApiUrl || (data as any)?.evolutionApiUrl || null;
      res.evolution_api_url = res.evolutionApiUrl;
      res.evolutionApiKey = data.evolution_api_key || data.wa_api_key || res.evolutionApiKey || null;
      res.evolutionInstanceName = data.evolution_instance_name || data.wa_instant_name || res.evolutionInstanceName || null;

      // في حال عدم وجود الرابط في app_settings، يتم البحث الاحتياطي في salons
      if (!res.evolutionApiUrl) {
        try {
          const { data: salonRow } = await client.from('salons').select('evolution_api_url').eq('id', validSalonId).maybeSingle();
          if (salonRow?.evolution_api_url) {
            res.evolutionApiUrl = salonRow.evolution_api_url;
            res.evolution_api_url = salonRow.evolution_api_url;
          }
        } catch (e) {}
      }

      if (res.evolutionApiUrl) {
        try {
          localStorage.setItem('smartcut_evolution_api_url', res.evolutionApiUrl);
        } catch (e) {}
      }

      // استعادة وحماية إعدادات الموارد البشرية والعمل الإضافي وقواعد التأخير من أي مصدر متاح
      const hrFromRoot = data.hr_settings || (data as any).hrSettings;
      const hrFromUi = uiSet.hrSettings || uiSet.hr_settings;
      if (hrFromRoot && typeof hrFromRoot === 'object' && Object.keys(hrFromRoot).length > 0) {
        res.hrSettings = hrFromRoot;
      } else if (hrFromUi && typeof hrFromUi === 'object' && Object.keys(hrFromUi).length > 0) {
        res.hrSettings = hrFromUi;
      }
      res.hr_settings = res.hrSettings;

      return res;
    } catch (e) { return null; }
  },

  async saveVisitEvaluation(salonId: string, record: any): Promise<boolean> {
    const client = sb();
    if (!client || !salonId || !record) return false;
    try {
      const validSalonId = toSalonUUID(salonId);
      const { data: existing } = await client
        .from('app_settings')
        .select('id, ui_settings')
        .eq('salon_id', validSalonId)
        .limit(1)
        .maybeSingle();
      if (!existing?.id) return false;
      const uiSet = (existing.ui_settings && typeof existing.ui_settings === 'object') ? existing.ui_settings : {};
      const currentList = Array.isArray(uiSet.visitEvaluations) ? uiSet.visitEvaluations : [];
      const cleanRecord = { ...record, salonId: validSalonId };
      const nextList = [cleanRecord, ...currentList.filter((r: any) => r?.id !== cleanRecord.id)].slice(0, 500);
      const { error } = await client
        .from('app_settings')
        .update({ ui_settings: { ...uiSet, visitEvaluations: nextList }, updated_at: new Date().toISOString() })
        .eq('id', existing.id);
      return !error;
    } catch (e) {
      console.warn('DB.saveVisitEvaluation error:', e);
      return false;
    }
  },

  async updateVisitEvaluationFields(salonId: string, evaluationId: string, patch: Record<string, any>): Promise<boolean> {
    const client = sb();
    if (!client || !salonId || !evaluationId) return false;
    try {
      const validSalonId = toSalonUUID(salonId);
      const { data: existing } = await client
        .from('app_settings')
        .select('id, ui_settings')
        .eq('salon_id', validSalonId)
        .limit(1)
        .maybeSingle();
      if (!existing?.id) return false;
      const uiSet = (existing.ui_settings && typeof existing.ui_settings === 'object') ? existing.ui_settings : {};
      const currentList = Array.isArray(uiSet.visitEvaluations) ? uiSet.visitEvaluations : [];
      const nextList = currentList.map((r: any) => r?.id === evaluationId ? { ...r, ...patch } : r);
      const { error } = await client
        .from('app_settings')
        .update({ ui_settings: { ...uiSet, visitEvaluations: nextList }, updated_at: new Date().toISOString() })
        .eq('id', existing.id);
      return !error;
    } catch (e) {
      console.warn('DB.updateVisitEvaluationFields error:', e);
      return false;
    }
  },

  async saveSettings(salonId: string, settings: any) {
    const client = sb();
    if (!client) return false;
    try {
      const validSalonId = toSalonUUID(salonId);
      const validBranchId = toBranchUUID(settings.branchId);

      // Check if existing record exists for this salon - Fetch full record to merge and prevent overwriting!
      const { data: existing } = await client
        .from('app_settings')
        .select('*')
        .eq('salon_id', validSalonId)
        .limit(1)
        .maybeSingle();

      const existingBRules = typeof settings.bookingRules === 'object' && settings.bookingRules 
        ? settings.bookingRules 
        : (typeof existing?.booking_rules === 'object' && existing?.booking_rules ? existing.booking_rules : {});
      const existingUiSettings = typeof settings.uiSettings === 'object' && settings.uiSettings 
        ? settings.uiSettings 
        : (typeof existing?.ui_settings === 'object' && existing?.ui_settings ? existing.ui_settings : {});

      const depositRefundDays = Number(settings.depositRefundAllowedDays ?? settings.deposit_refund_allowed_days ?? existing?.deposit_refund_allowed_days ?? 0);

      const bookingRulesMerged = {
        ...existingBRules,
        depositRefundAllowedDays: depositRefundDays
      };

      const directDeductionExplicitlyDisabled = settings.tipsDirectCashDeduction === false || settings.tips_direct_cash_deduction === false;
      const isPooledSave = settings.tipPayoutMethod === 'pooled_deferred' || settings.tip_payout_method === 'pooled_deferred' || existingUiSettings.tipPayoutMethod === 'pooled_deferred' || existing?.tip_payout_method === 'pooled_deferred' || directDeductionExplicitlyDisabled;
      const tipPayoutMethodValue = isPooledSave
        ? 'pooled_deferred'
        : (settings.tipPayoutMethod || settings.tip_payout_method || existingUiSettings.tipPayoutMethod || existing?.tip_payout_method || 'instant_cash');
      const allowNonCashTipsValue = settings.allowNonCashTips !== undefined 
        ? Boolean(settings.allowNonCashTips) 
        : (settings.allow_non_cash_tips !== undefined 
            ? Boolean(settings.allow_non_cash_tips) 
            : (existingUiSettings.allowNonCashTips ?? (existing?.allow_non_cash_tips !== undefined ? Boolean(existing.allow_non_cash_tips) : true)));

      const uiSettingsMerged = {
        ...existingUiSettings,
        depositRefundAllowedDays: depositRefundDays,
        openrouterApiKey: settings.openrouterApiKey || existingUiSettings.openrouterApiKey || null,
        openrouterModel: settings.openrouterModel || existingUiSettings.openrouterModel || null,
        instantCommissionFromDrawer: settings.instantCommissionFromDrawer !== undefined ? Boolean(settings.instantCommissionFromDrawer) : (existingUiSettings.instantCommissionFromDrawer ?? false),
        tipPayoutMethod: tipPayoutMethodValue,
        allowNonCashTips: allowNonCashTipsValue,
        enableDualPricing: settings.enableDualPricing !== undefined ? Boolean(settings.enableDualPricing) : (existingUiSettings.enableDualPricing ?? false),
        requireEmployeeForServices: settings.requireEmployeeForServices !== undefined ? Boolean(settings.requireEmployeeForServices) : (existingUiSettings.requireEmployeeForServices ?? false),
        whatsappEnabled: settings.whatsappEnabled !== undefined ? Boolean(settings.whatsappEnabled) : (existingUiSettings.whatsappEnabled ?? (existing?.whatsapp_enabled !== undefined ? toBool(existing.whatsapp_enabled) : true)),
        whatsappSettings: settings.whatsappSettings || existingUiSettings.whatsappSettings || null,
        invoiceLanguage: (settings.invoiceLanguage || existingUiSettings.invoiceLanguage || 'ar') === 'en' ? 'en' : 'ar',
        showTechnicianOnInvoice: settings.showTechnicianOnInvoice !== undefined ? Boolean(settings.showTechnicianOnInvoice) : (existingUiSettings.showTechnicianOnInvoice ?? false),
        idleLogoutMinutes: settings.idleLogoutMinutes !== undefined ? Number(settings.idleLogoutMinutes) || 0 : (Number(existingUiSettings.idleLogoutMinutes) || 0),
        posItemOrderByBranch: (settings.posItemOrderByBranch && typeof settings.posItemOrderByBranch === 'object')
          ? { ...(existingUiSettings.posItemOrderByBranch || {}), ...settings.posItemOrderByBranch }
          : (existingUiSettings.posItemOrderByBranch || {}),
        salonGallery: Array.isArray(settings.salonGallery)
          ? settings.salonGallery.map((g: any) => ({ ...g, salonId: validSalonId }))
          : (Array.isArray(existingUiSettings.salonGallery) ? existingUiSettings.salonGallery : []),
        visitEvaluations: Array.isArray(settings.visitEvaluations)
          ? settings.visitEvaluations.map((v: any) => ({ ...v, salonId: validSalonId }))
          : (Array.isArray(existingUiSettings.visitEvaluations) ? existingUiSettings.visitEvaluations : []),
        hrSettings: settings.hrSettings || settings.hr_settings || existingUiSettings.hrSettings || existingUiSettings.hr_settings || existing?.hr_settings || null,
        hr_settings: settings.hrSettings || settings.hr_settings || existingUiSettings.hrSettings || existingUiSettings.hr_settings || existing?.hr_settings || null
      };

      const safeSalonName = (settings.salonName && settings.salonName !== 'صالون سمارت كت')
        ? settings.salonName
        : (existing?.salon_name || settings.salonName || 'صالون سمارت كت');

      const safePhone = (settings.phone && settings.phone !== '0500000000')
        ? settings.phone
        : (existing?.phone || settings.phone || '0500000000');

      const safeAddress = settings.address !== undefined
        ? settings.address
        : (existing?.address || '');

      const safeTaxNumber = (settings.taxNumber && settings.taxNumber !== '300000000000003')
        ? settings.taxNumber
        : (existing?.tax_number || settings.taxNumber || '300000000000003');

      const safeCommercialReg = (settings.commercialReg && settings.commercialReg !== '1010000000')
        ? settings.commercialReg
        : (existing?.commercial_reg || settings.commercialReg || '1010000000');

      let safeTreasuries = (Array.isArray(settings.treasuries) && settings.treasuries.length > 0)
        ? [...settings.treasuries]
        : (Array.isArray(existing?.treasuries) ? [...existing.treasuries] : []);

      // Safeguard: Never lose existing treasuries due to partial presets or stale local caches
      if (Array.isArray(existing?.treasuries) && existing.treasuries.length > 0) {
        for (const ex of existing.treasuries) {
          if (!safeTreasuries.some(t => t.id === ex.id)) {
            safeTreasuries.push(ex);
          }
        }
      }

      const safeExpenseCategories = (Array.isArray(settings.expenseCategories) && settings.expenseCategories.length > 0)
        ? settings.expenseCategories
        : (existing?.expense_categories || []);

      // Allowed columns strictly corresponding to public.app_settings in Supabase
      const snap: any = {
        salon_id: validSalonId,
        branch_id: validBranchId || existing?.branch_id || null,
        salon_name: safeSalonName,
        salon_type: settings.salonType || settings.salon_type || existing?.salon_type || 'men',
        logo_url: settings.logoUrl !== undefined ? settings.logoUrl : (existing?.logo_url || null),
        phone: safePhone,
        address: safeAddress,
        currency: settings.currency || existing?.currency || 'EGP',
        country: settings.country || existing?.country || 'جمهورية مصر العربية',
        tax_number: safeTaxNumber,
        commercial_reg: safeCommercialReg,
        vat_enabled: settings.vatEnabled !== undefined ? toBool(settings.vatEnabled) : (existing?.vat_enabled !== undefined ? toBool(existing.vat_enabled) : true),
        vat_rate: settings.vatRate ?? settings.vatPercentage ?? existing?.vat_rate ?? 15,
        zatca_enabled: settings.zatcaEnabled ?? existing?.zatca_enabled ?? false,
        enable_dual_pricing: settings.enableDualPricing !== undefined ? Boolean(settings.enableDualPricing) : (existing?.enable_dual_pricing ?? false),
        tip_payout_method: tipPayoutMethodValue,
        allow_non_cash_tips: allowNonCashTipsValue,
        tips_enabled: allowNonCashTipsValue,
        tips_direct_cash_deduction: tipPayoutMethodValue === 'instant_cash',
        deposit_refund_allowed_days: depositRefundDays,
        instant_commission_from_drawer: settings.instantCommissionFromDrawer !== undefined ? Boolean(settings.instantCommissionFromDrawer) : (uiSettingsMerged.instantCommissionFromDrawer ?? false),
        zatca_settings: settings.zatcaSettings || existing?.zatca_settings || null,
        eta_egypt_settings: settings.etaEgyptSettings || existing?.eta_egypt_settings || null,
        receipt_header_note: settings.receiptHeaderNote !== undefined ? settings.receiptHeaderNote : (existing?.receipt_header_note || ''),
        receipt_footer_note: settings.receiptFooterNote !== undefined ? settings.receiptFooterNote : (existing?.receipt_footer_note || ''),
        booking_notes: settings.bookingNotes !== undefined ? settings.bookingNotes : (existing?.booking_notes || ''),
        treasuries: safeTreasuries,
        expense_categories: safeExpenseCategories,
        printer_name: settings.printerName || existing?.printer_name || 'طابعة الكاشير',
        paper_size: settings.paperSize || existing?.paper_size || '80mm',
        print_automatically: settings.printAutomatically !== undefined ? settings.printAutomatically : (existing?.print_automatically ?? false),
        thermal_printer_ip: settings.thermalPrinterIp || existing?.thermal_printer_ip || null,
        thermal_printer_port: settings.thermalPrinterPort ? Number(settings.thermalPrinterPort) : (existing?.thermal_printer_port || 9100),
        evolution_api_url: settings.evolutionApiUrl || existing?.evolution_api_url || null,
        evolution_api_key: settings.evolutionApiKey || settings.waApiKey || existing?.evolution_api_key || null,
        evolution_instance_name: settings.evolutionInstanceName || settings.waInstantName || existing?.evolution_instance_name || null,
        wa_instant_name: settings.evolutionInstanceName || settings.waInstantName || existing?.wa_instant_name || null,
        wa_api_key: settings.evolutionApiKey || settings.waApiKey || existing?.wa_api_key || null,
        whatsapp_enabled: settings.whatsappEnabled !== undefined ? Boolean(settings.whatsappEnabled) : (existing?.whatsapp_enabled !== undefined ? toBool(existing.whatsapp_enabled) : true),
        whatsapp_settings: settings.whatsappSettings || existing?.whatsapp_settings || null,
        evolution_branch_instances: settings.evolutionBranchInstances || existing?.evolution_branch_instances || {},
        supabase_url: settings.supabaseUrl || existing?.supabase_url || null,
        supabase_anon_key: settings.supabaseAnonKey || existing?.supabase_anon_key || null,
        supabase_enabled: settings.supabaseEnabled ?? existing?.supabase_enabled ?? false,
        hr_settings: settings.hrSettings || settings.hr_settings || existingUiSettings.hrSettings || existing?.hr_settings || null,
        booking_rules: bookingRulesMerged,
        vip_settings: settings.vipSettings || existing?.vip_settings || null,
        tier_settings: settings.tierSettings || existing?.tier_settings || null,
        ui_settings: uiSettingsMerged,
        show_dashboard_analytics: settings.showDashboardAnalytics !== undefined ? settings.showDashboardAnalytics : (existing?.show_dashboard_analytics ?? true),
        show_employee_analytics: settings.showEmployeeAnalytics !== undefined ? settings.showEmployeeAnalytics : (existing?.show_employee_analytics ?? true),
        ai_provider: settings.aiProvider || existing?.ai_provider || 'builtin',
        ai_api_key: settings.aiApiKey || existing?.ai_api_key || null,
        ai_model: settings.aiModel || existing?.ai_model || null,
        updated_at: new Date().toISOString()
      };

      let error: any = null;
      let attempts = 0;
      while (attempts < 6) {
        attempts++;
        const res = (existing && existing.id)
          ? await client.from('app_settings').update(snap).eq('id', existing.id)
          : await client.from('app_settings').insert(snap);

        if (!res.error) {
          error = null;
          break;
        }

        error = res.error;
        const errMsg = res.error.message || '';

        // Check for missing column in schema cache
        const missingColMatch = errMsg.match(/Could not find the '([^']+)' column of '([^']+)'/i)
          || errMsg.match(/column "([^"]+)" of relation "([^"]+)" does not exist/i);

        if (missingColMatch) {
          const missingCol = missingColMatch[1];
          console.warn(`DB.saveSettings stripping unknown column '${missingCol}' and retrying...`);
          delete snap[missingCol];
          continue;
        }

        // Specific optional columns that might not exist in older app_settings table schemas
        const optionalCols = [
          'hr_settings', 'vip_settings', 'tier_settings', 'evolution_branch_instances',
          'ai_provider', 'ai_api_key', 'ai_model', 'show_dashboard_analytics',
          'show_employee_analytics', 'tips_direct_cash_deduction', 'deposit_refund_allowed_days',
          'instant_commission_from_drawer'
        ];
        let pruned = false;
        for (const col of optionalCols) {
          if (errMsg.includes(col) && snap[col] !== undefined) {
            delete snap[col];
            pruned = true;
          }
        }
        if (pruned) continue;

        break;
      }

      if (error) { 
        console.error('DB.saveSettings error:', error.message); 
        return false; 
      }
      
      // Keep salons table synchronized as well - ONLY with non-default real values
      const salonUpdate: any = { updated_at: new Date().toISOString() };
      if (settings.salonType) salonUpdate.salon_type = settings.salonType;
      if (settings.salonName && settings.salonName !== 'صالون سمارت كت') salonUpdate.name = settings.salonName;
      if (settings.phone && settings.phone !== '0500000000') salonUpdate.phone = settings.phone;
      if (settings.address) salonUpdate.address = settings.address;
      if (settings.taxNumber && settings.taxNumber !== '300000000000003') salonUpdate.tax_number = settings.taxNumber;
      if (settings.commercialReg && settings.commercialReg !== '1010000000') salonUpdate.commercial_reg = settings.commercialReg;
      if (settings.country) salonUpdate.country = settings.country;
      if (settings.currency) salonUpdate.currency = settings.currency;
      if (settings.logoUrl !== undefined && settings.logoUrl) salonUpdate.logo_url = settings.logoUrl;
      if (Object.keys(salonUpdate).length > 1) {
        await client.from('salons').update(salonUpdate).eq('id', validSalonId);
      }

      return true;
    } catch (e) { 
      console.error('DB.saveSettings exception:', e);
      return false; 
    }
  },

  // --- التحديث المباشر للاشتراكات بدون المساس بإعدادات الصالون نهائياً ---
  async updateSalonSubscription(salonId: string, updates: {
    subscriptionStatus?: string;
    subscriptionPlan?: string;
    subscriptionStartDate?: string;
    subscriptionEndDate?: string;
    isSalonActive?: boolean;
    maxBranches?: number;
    maxUsers?: number;
  }): Promise<boolean> {
    const client = sb();
    if (!client || !salonId) return false;
    const validSalonId = toSalonUUID(salonId);
    try {
      const salonPatch: any = { updated_at: new Date().toISOString() };
      if (updates.subscriptionStatus) salonPatch.subscription_status = updates.subscriptionStatus;
      if (updates.subscriptionPlan) salonPatch.subscription_plan = updates.subscriptionPlan;
      if (updates.subscriptionStartDate) salonPatch.subscription_start_date = toDateOrNull(updates.subscriptionStartDate);
      if (updates.subscriptionEndDate) salonPatch.subscription_end_date = toDateOrNull(updates.subscriptionEndDate);
      if (updates.isSalonActive !== undefined) salonPatch.is_active = updates.isSalonActive;
      if (updates.maxBranches) salonPatch.max_branches = updates.maxBranches;
      if (updates.maxUsers) salonPatch.max_users = updates.maxUsers;

      await client.from('salons').update(salonPatch).eq('id', validSalonId);

      const settingsPatch: any = { updated_at: new Date().toISOString() };
      if (updates.subscriptionStatus) settingsPatch.subscription_status = updates.subscriptionStatus;
      if (updates.subscriptionEndDate) settingsPatch.subscription_end_date = toDateOrNull(updates.subscriptionEndDate);
      if (updates.isSalonActive !== undefined) settingsPatch.is_salon_active = updates.isSalonActive;

      await client.from('app_settings').update(settingsPatch).eq('salon_id', validSalonId);
      return true;
    } catch (e) {
      console.error('DB.updateSalonSubscription error:', e);
      return false;
    }
  },

  // ---- العملاء (Shared Across all Branches of the Same Salon) ----
  async fetchClients(salonId?: string) { return DB.fetchAll<any>('clients', undefined, salonId); },
  
  async saveClient(c: any, salonId?: string) {
    const client = sb();
    if (!client || !c) return null;
    const validSalonId = toSalonUUID(salonId || c.salonId || getSalonId());
    const validBranchId = toBranchUUID(c.branchId);
    try {
      const snap: any = {
        id: c.id,
        salon_id: validSalonId,
        branch_id: validBranchId,
        name: c.name?.trim() || '',
        phone: c.phone?.trim() || '',
        email: c.email?.trim() || null,
        dob: c.dob || null,
        birth_date: toDateOrNull(c.dob || c.birthDate),
        dob_day: c.dobDay || null,
        dob_month: c.dobMonth || null,
        client_type: c.clientType || 'citizen',
        last_birthday_greeting_at: toDateOrNull(c.lastBirthdayGreetingAt || c.last_birthday_greeting_at),
        last_reactivation_message_at: toDateOrNull(c.lastReactivationMessageAt || c.last_reactivation_message_at),
        cashback_balance: Number(c.cashback ?? c.cashbackBalance ?? 0),
        loyalty_points: Number(c.loyaltyPoints ?? 0),
        tier_level: c.tierLevel || 'standard',
        is_vip: c.isVip || false,
        vip_since: toDateOrNull(c.vipSince),
        vip_notes: c.vipNotes || null,
        referred_by_phone: c.referredByPhone?.trim() || null,
        has_used_referral_reward: c.hasUsedReferralReward || false,
        referral_count: Number(c.referralCount ?? 0),
        referral_total_cashback_earned: Number(c.referralTotalCashbackEarned ?? 0),
        notes: c.notes || null,
        is_blacklisted: c.isBlacklisted || false,
        blacklist_reason: c.blacklistReason || null,
        last_visit: toDateOrNull(c.lastVisit),
        preferences: {
          ...(c.preferences || {}),
          visitedBranchIds: Array.isArray(c.branchIds) ? c.branchIds : (c.preferences?.visitedBranchIds || (c.branchId ? [c.branchId] : []))
        },
        updated_at: new Date().toISOString()
      };
      const { data, error } = await client.from('clients').upsert(snap, { onConflict: 'id' }).select().single();
      if (error) {
        console.error('DB.saveClient error:', error.message);
        return null;
      }
      return toCamel(data);
    } catch (e) {
      console.error('DB.saveClient exception:', e);
      return null;
    }
  },

  mapClientToRow(c: any, salonId?: string) {
    const validSalonId = toSalonUUID(salonId || c.salonId || getSalonId());
    const validBranchId = toBranchUUID(c.branchId);
    return {
      id: c.id,
      salon_id: validSalonId,
      branch_id: validBranchId,
      name: c.name?.trim() || '',
      phone: c.phone?.trim() || '',
      email: c.email?.trim() || null,
      dob: c.dob || null,
      birth_date: toDateOrNull(c.dob || c.birthDate),
      dob_day: c.dobDay || null,
      dob_month: c.dobMonth || null,
      client_type: c.clientType || 'citizen',
      last_birthday_greeting_at: toDateOrNull(c.lastBirthdayGreetingAt || c.last_birthday_greeting_at),
      last_reactivation_message_at: toDateOrNull(c.lastReactivationMessageAt || c.last_reactivation_message_at),
      cashback_balance: Number(c.cashback ?? c.cashbackBalance ?? 0),
      loyalty_points: Number(c.loyaltyPoints ?? 0),
      tier_level: c.tierLevel || 'standard',
      is_vip: c.isVip || false,
      vip_since: toDateOrNull(c.vipSince),
      vip_notes: c.vipNotes || null,
      referred_by_phone: c.referredByPhone?.trim() || null,
      has_used_referral_reward: c.hasUsedReferralReward || false,
      referral_count: Number(c.referralCount ?? 0),
      referral_total_cashback_earned: Number(c.referralTotalCashbackEarned ?? 0),
      notes: c.notes || null,
      is_blacklisted: c.isBlacklisted || false,
      blacklist_reason: c.blacklistReason || null,
      last_visit: toDateOrNull(c.lastVisit),
      preferences: {
        ...(c.preferences || {}),
        visitedBranchIds: Array.isArray(c.branchIds) ? c.branchIds : (c.preferences?.visitedBranchIds || (c.branchId ? [c.branchId] : []))
      },
      updated_at: new Date().toISOString()
    };
  },

  async saveClients(list: any[], salonId?: string) {
    if (!list || !list.length) return true;
    const client = sb();
    if (!client) return false;

    const chunkSize = 50;
    for (let i = 0; i < list.length; i += chunkSize) {
      const chunk = list.slice(i, i + chunkSize);
      const rows = chunk.map(c => this.mapClientToRow(c, salonId));
      try {
        const { error } = await client.from('clients').upsert(rows, { onConflict: 'id' });
        if (error) {
          console.warn('Batch saveClients chunk error, falling back to item-by-item:', error.message);
          for (const item of chunk) {
            await this.saveClient(item, salonId);
          }
        }
      } catch (err) {
        console.warn('Batch saveClients exception, falling back to item-by-item:', err);
        for (const item of chunk) {
          await this.saveClient(item, salonId);
        }
      }
    }
    return true;
  },

  async deleteClient(clientId: string): Promise<boolean> {
    return DB.remove('clients', clientId);
  },

  // ---- حسابات بوابة حجز العملاء (Client Portal Accounts) ----
  async fetchClientPortalAccountByPhone(phone: string) {
    const cleanDigits = (phone || '').trim().replace(/\D/g, '');
    if (!cleanDigits) return null;

    const client = sb();
    try {
      if (client) {
        const { data, error } = await client
          .from('client_portal_accounts')
          .select('*')
          .or(`phone.eq.${cleanDigits},username.eq.${cleanDigits}`)
          .limit(5);

        if (!error && Array.isArray(data) && data.length > 0) {
          const matched = data.find((row: any) =>
            (row.phone || '').replace(/\D/g, '') === cleanDigits ||
            (row.username || '').replace(/\D/g, '') === cleanDigits
          ) || data[0];
          const acc = toCamel(matched);
          if (matched.password_hash) acc.password = matched.password_hash;
          return acc;
        }
      }
    } catch (e) {
      console.warn('DB.fetchClientPortalAccountByPhone error:', e);
    }

    try {
      const saved = localStorage.getItem('smartcut_client_accounts');
      if (saved) {
        const list = JSON.parse(saved);
        if (Array.isArray(list)) {
          const found = list.find((a: any) =>
            (a.phone || '').replace(/\D/g, '') === cleanDigits ||
            (a.username || '').replace(/\D/g, '') === cleanDigits
          );
          if (found) return found;
        }
      }
    } catch (e) {}

    return null;
  },

  async checkClientPhoneAvailable(phone: string): Promise<boolean> {
    const existing = await this.fetchClientPortalAccountByPhone(phone);
    return !existing;
  },

  async findSalonClientByPhone(phone: string, salonId?: string): Promise<{ id: string; name: string; phone: string; email?: string } | null> {
    const cleanDigits = (phone || '').trim().replace(/\D/g, '');
    if (!cleanDigits || cleanDigits.length < 8) return null;
    const client = sb();
    if (!client) return null;
    try {
      const validSalonId = salonId ? toSalonUUID(salonId) : '';
      const tail9 = cleanDigits.slice(-9);
      let q = client.from('clients').select('id,name,phone,email').ilike('phone', `%${tail9}%`).limit(5);
      if (validSalonId) {
        q = q.eq('salon_id', validSalonId);
      }
      const { data, error } = await q;
      if (error || !Array.isArray(data) || data.length === 0) return null;
      const exact = data.find((r: any) => (r.phone || '').replace(/\D/g, '') === cleanDigits)
        || data.find((r: any) => (r.phone || '').replace(/\D/g, '').endsWith(tail9))
        || data[0];
      if (!exact?.name) return null;
      return { id: exact.id, name: exact.name, phone: exact.phone || cleanDigits, email: exact.email || undefined };
    } catch {
      return null;
    }
  },

  async fetchClientPortalAccountByUsername(username: string) {
    const cleanUsername = (username || '').trim().toLowerCase();
    if (!cleanUsername) return null;

    const client = sb();
    try {
      if (client) {
        const { data, error } = await client
          .from('client_portal_accounts')
          .select('*')
          .ilike('username', cleanUsername)
          .maybeSingle();

        if (!error && data) {
          const acc = toCamel(data);
          if (data.password_hash) acc.password = data.password_hash;
          return acc;
        }
      }
    } catch (e) {
      console.warn('DB.fetchClientPortalAccountByUsername error:', e);
    }

    // Fallback to local storage
    try {
      const saved = localStorage.getItem('smartcut_client_accounts');
      if (saved) {
        const list = JSON.parse(saved);
        if (Array.isArray(list)) {
          const found = list.find((a: any) => (a.username || '').trim().toLowerCase() === cleanUsername);
          if (found) return found;
        }
      }
    } catch (e) {}

    return null;
  },

  async checkClientUsernameAvailable(username: string): Promise<boolean> {
    const cleanUsername = (username || '').trim().toLowerCase();
    if (!cleanUsername || cleanUsername.length < 3) return false;

    try {
      const client = sb();
      if (client) {
        // 1. Check in client_portal_accounts
        const { data: portalUser } = await client
          .from('client_portal_accounts')
          .select('id')
          .ilike('username', cleanUsername)
          .maybeSingle();

        if (portalUser) return false;

        // 2. Also ensure no system staff user uses this username
        const { data: staffUser } = await client
          .from('users')
          .select('id')
          .ilike('username', cleanUsername)
          .maybeSingle();

        if (staffUser) return false;
      }
    } catch (e) {}

    // Check local storage accounts
    try {
      const saved = localStorage.getItem('smartcut_client_accounts');
      if (saved) {
        const list = JSON.parse(saved);
        if (Array.isArray(list)) {
          const exists = list.some((a: any) => (a.username || '').trim().toLowerCase() === cleanUsername);
          if (exists) return false;
        }
      }
    } catch (e) {}

    return true;
  },

  async saveClientPortalAccount(account: any) {
    const cleanUsername = (account.username || '').trim().toLowerCase();
    if (!cleanUsername) return null;

    const validSalonId = account.salonId ? toSalonUUID(account.salonId) : null;
    const client = sb();

    const snap: any = {
      id: account.id || ('cli-' + Date.now()),
      username: cleanUsername,
      password_hash: account.password || account.passwordHash || '',
      name: account.name?.trim() || cleanUsername,
      phone: account.phone?.trim() || null,
      email: account.email?.trim() || null,
      country: account.country || 'المملكة العربية السعودية',
      referred_by_phone: account.referredByPhone?.trim() || null,
      salon_id: validSalonId,
      salon_code: account.salonCode || null,
      linked_salon_codes: account.linkedSalonCodes || (account.salonCode ? [account.salonCode] : []),
      avatar_url: account.avatarUrl || null,
      is_verified: true,
      active: true,
      created_at: account.createdAt || new Date().toISOString()
    };

    let result = { ...account, username: cleanUsername };

    if (client) {
      try {
        const { data, error } = await client
          .from('client_portal_accounts')
          .upsert(snap, { onConflict: 'id' })
          .select()
          .single();

        if (!error && data) {
          result = toCamel(data);
          if (data.password_hash) result.password = data.password_hash;
        } else if (error) {
          console.warn('DB.saveClientPortalAccount Supabase error:', error.message);
        }
      } catch (e) {
        console.warn('DB.saveClientPortalAccount exception:', e);
      }
    }

    // Always keep localStorage updated as well
    try {
      const saved = localStorage.getItem('smartcut_client_accounts');
      const list: any[] = saved ? JSON.parse(saved) : [];
      const idx = list.findIndex((a: any) => (a.username || '').trim().toLowerCase() === cleanUsername || a.id === snap.id);
      if (idx >= 0) {
        list[idx] = { ...list[idx], ...result };
      } else {
        list.push(result);
      }
      localStorage.setItem('smartcut_client_accounts', JSON.stringify(list));
    } catch (e) {}

    return result;
  },

  // ---- الفواتير ----
  async fetchInvoices(salonId?: string, branchId?: string) {
    const validSalonId = salonId ? toSalonUUID(salonId) : undefined;
    const filter = (branchId && branchId !== 'all') ? { branch_id: toBranchUUID(branchId) || branchId } : undefined;
    const list = await DB.fetchAll<any>('invoices', filter, validSalonId);
    if (list && list.length > 0) return list.map(dbInvoiceToApp).filter(i => !DB.deletedInvoiceIds.has(i.id));
    try {
      const cached = localStorage.getItem('smartcut_invoices_cache');
      return cached ? JSON.parse(cached).map(dbInvoiceToApp).filter((i: any) => !DB.deletedInvoiceIds.has(i.id)) : [];
    } catch {
      return [];
    }
  },
  async saveInvoice(inv: any, salonId?: string) {
    if (!inv) return null;
    const client = sb();
    const validSalonId = toSalonUUID(salonId || inv.salonId || getSalonId());
    const validBranchId = toBranchUUID(inv.branchId);

    const activeUser = getActiveAppUser();

    // 1. تحديد بيانات المستخدم الذي أنشأ الفاتورة (cashier_id, cashier_name, created_by)
    const effectiveCashierId = inv.cashierId || inv.cashier_id || inv.userId || activeUser?.id || activeUser?.username || null;
    const effectiveCashierName = inv.cashierName || inv.cashier_name || activeUser?.name || activeUser?.username || null;
    const effectiveCreatedBy = inv.createdBy || inv.created_by || activeUser?.username || activeUser?.name || effectiveCashierName || null;
    const effectiveCreatedById = inv.createdById || inv.created_by_id || activeUser?.id || effectiveCashierId || null;

    // 2. تحديد بيانات المستخدم الذي قام بتعديل الفاتورة (updated_by, updated_by_name, updated_by_id, updated_at)
    const isUpdate = Boolean(inv.updatedBy || inv.updated_by || inv.updatedAt || inv.updated_at);
    const effectiveUpdatedBy = isUpdate 
      ? (inv.updatedBy || inv.updated_by || activeUser?.username || activeUser?.name || null) 
      : (inv.updatedBy || inv.updated_by || null);
    const effectiveUpdatedByName = isUpdate 
      ? (inv.updatedByName || inv.updated_by_name || activeUser?.name || activeUser?.username || null) 
      : (inv.updatedByName || inv.updated_by_name || null);
    const effectiveUpdatedById = isUpdate 
      ? (inv.updatedById || inv.updated_by_id || activeUser?.id || null) 
      : (inv.updatedById || inv.updated_by_id || null);
    const effectiveUpdatedAt = isUpdate 
      ? (inv.updatedAt || inv.updated_at || new Date().toISOString()) 
      : (inv.updatedAt || inv.updated_at || null);

    // تحديث كائن الفاتورة في الذاكرة والكاش المحلي ليبقى متزامناً بالكامل
    inv.createdAt = ensureLocalDateTimeStr(inv.createdAt || inv.created_at);
    inv.date = ensureLocalDateTimeStr(inv.date);
    inv.cashierId = effectiveCashierId || inv.cashierId;
    inv.cashierName = effectiveCashierName || inv.cashierName;
    inv.createdBy = effectiveCreatedBy || inv.createdBy;
    if (effectiveCreatedById) inv.createdById = effectiveCreatedById;
    if (isUpdate) {
      inv.updatedBy = effectiveUpdatedBy;
      inv.updatedByName = effectiveUpdatedByName;
      inv.updatedById = effectiveUpdatedById;
      inv.updatedAt = effectiveUpdatedAt;
    }

    // 1. Always cache in localStorage for instant offline & screen reactivity
    try {
      const saved = localStorage.getItem('smartcut_invoices_cache');
      const list = saved ? JSON.parse(saved) : [];
      const filtered = list.filter((i: any) => i.id !== inv.id);
      localStorage.setItem('smartcut_invoices_cache', JSON.stringify([inv, ...filtered].slice(0, 500)));
    } catch (e) {
      console.warn('LocalStorage saveInvoice warning:', e);
    }

    if (!client) return inv;

    try {
      const safeClientId = (inv.clientId && typeof inv.clientId === 'string' && inv.clientId.trim()) ? inv.clientId.trim() : null;
      const isDeferred = inv.status === 'deferred';
      const isPartiallyPaid = inv.status === 'partially_paid';
      const calculatedPaid = isDeferred 
        ? 0 
        : (isPartiallyPaid ? Number(inv.paid ?? inv.paidAmount ?? 0) : Number(inv.paid ?? inv.paidAmount ?? inv.total ?? 0));
      const calculatedRemaining = isDeferred 
        ? Number(inv.total ?? 0) 
        : (isPartiallyPaid 
            ? Number(inv.remaining ?? inv.remainingAmount ?? Math.max(0, Number(inv.total ?? 0) - calculatedPaid))
            : Number(inv.remaining ?? inv.remainingAmount ?? 0));

      const snap: any = {
        id: inv.id,
        salon_id: validSalonId,
        branch_id: validBranchId,
        branch_code: inv.branchCode || null,
        invoice_number: inv.invoiceNumber || inv.invoice_number || inv.id || ('INV-' + Date.now()),
        client_id: safeClientId,
        client_name: inv.clientName || inv.client_name || 'عميل نقدي',
        client_phone: inv.clientPhone || inv.client_phone || '0000000000',
        cashier_id: effectiveCashierId,
        cashier_name: effectiveCashierName,
        date: ensureLocalDateTimeStr(inv.date),
        subtotal: Number(inv.subtotal ?? inv.total ?? 0),
        discount: Number(inv.discount ?? 0),
        discount_type: inv.discountType || 'fixed',
        tax: Number(inv.vatAmount ?? inv.tax ?? inv.vat ?? 0),
        vat: Number(inv.vatAmount ?? inv.vat ?? inv.tax ?? 0),
        cashback_used: Number(inv.cashbackUsed ?? 0),
        total: Number(inv.total ?? 0),
        paid: calculatedPaid,
        paid_amount: calculatedPaid,
        remaining: calculatedRemaining,
        remaining_amount: calculatedRemaining,
        advance_deduction: Number(inv.advanceDeduction ?? 0),
        booking_id: inv.bookingId || null,
        payment_method: isDeferred ? 'deferred' : (inv.paymentMethods?.[0]?.treasuryId || inv.paymentMethod || 'cash'),
        treasury_id: isDeferred ? 'deferred' : (inv.paymentMethods?.[0]?.treasuryId || inv.treasuryId || 'main'),
        items: inv.items || [], 
        payment_methods: isDeferred ? [] : (inv.paymentMethods || (inv.paymentMethod ? [{ amount: calculatedPaid || inv.total || 0, treasuryId: inv.paymentMethod }] : [])),
        status: inv.status || 'completed',
        is_cancelled: Boolean(inv.status === 'cancelled' || inv.isCancelled),
        cancel_reason: inv.cancelReason || null,
        cancelled_at: inv.cancelledAt || null,
        is_remedy: Boolean(inv.isRemedyInvoice || inv.isRemedy || false),
        remedy_notes: inv.remedyReason || inv.remedyNotes || null,
        is_wasel: Boolean(inv.isWaselInvoice || inv.isWasel || false),
        wasel_reason: inv.waselReason || null,
        wasel_recipient_name: inv.waselRecipientName || null,
        related_complaint_id: inv.relatedComplaintId || null,
        original_invoice_id: inv.originalInvoiceId || null,
        before_photo_url: inv.beforePhotoUrl || null,
        after_photo_url: inv.afterPhotoUrl || null,
        zatca_qr: inv.zatcaQr || null,
        zatca_hash: inv.zatcaHash || null,
        zatca_reporting_status: inv.zatcaReportingStatus || 'not_submitted',
        eta_submission_uuid: inv.etaSubmissionUuid || null,
        eta_status: inv.etaStatus || 'not_submitted',
        shift_id: inv.shiftId || null,
        shift_date: inv.shiftDate || (inv.date ? inv.date.split('T')[0] : null),
        shift_code: inv.shiftCode || null,
        tips: Number(inv.tipAmount ?? inv.tips ?? 0),
        notes: inv.notes || inv.note || null,
        due_date: inv.dueDate || inv.due_date || null,
        bad_debt_reason: inv.badDebtReason || inv.bad_debt_reason || null,
        bad_debt_at: inv.badDebtAt || inv.bad_debt_at || null,
        bad_debt_by: inv.badDebtBy || inv.bad_debt_by || null,
        settled_at: inv.settledAt || inv.settled_at || null,
        original_deferred_date: inv.originalDeferredDate || inv.original_deferred_date || null,
        payments_history: inv.paymentsHistory || inv.payments_history || [],
        created_by: effectiveCreatedBy,
        updated_by: effectiveUpdatedBy,
        updated_by_name: effectiveUpdatedByName,
        updated_by_id: effectiveUpdatedById,
        updated_at: effectiveUpdatedAt
      };

      let retries = 0;
      let networkRetries = 0;
      let lastError: any = null;
      while (retries < 12) {
        let { error } = await client.from('invoices').upsert(snap, { onConflict: 'id' });
        if (!error) {
          lastError = null;
          break;
        }

        lastError = error;
        const errMsg = error.message || '';

        // إذا كان العمود غير موجود في هيكل جدول الفواتير في سوبابيز يتم حذفه من الكائن وإعادة المحاولة بسلاسة
        const missingColMatch = errMsg.match(/Could not find the '([^']+)' column of '([^']+)'/i)
          || errMsg.match(/column "([^"]+)" of relation "([^"]+)" does not exist/i);
        if (missingColMatch) {
          const missingCol = missingColMatch[1];
          console.warn(`DB.saveInvoice: removing missing column "${missingCol}" from snap and retrying...`);
          delete snap[missingCol];
          retries++;
          continue;
        }

        // معالجة قيود المفاتيح الأجنبية الاختيارية (client_id, branch_id, booking_id, shift_id, إلخ)
        if (error.code === '23503') {
          let clearedAnyFk = false;
          const details = error.details || '';
          if (snap.client_id && (errMsg.includes('client_id') || details.includes('clients'))) {
            console.warn('DB.saveInvoice FK warning on client_id, retrying with client_id = null');
            snap.client_id = null;
            clearedAnyFk = true;
          }
          if (snap.branch_id && (errMsg.includes('branch_id') || details.includes('branches'))) {
            console.warn('DB.saveInvoice FK warning on branch_id, retrying with branch_id = null');
            snap.branch_id = null;
            clearedAnyFk = true;
          }
          if (snap.booking_id && (errMsg.includes('booking_id') || details.includes('bookings'))) {
            console.warn('DB.saveInvoice FK warning on booking_id, retrying with booking_id = null');
            snap.booking_id = null;
            clearedAnyFk = true;
          }
          if (snap.shift_id && (errMsg.includes('shift_id') || details.includes('shifts'))) {
            console.warn('DB.saveInvoice FK warning on shift_id, retrying with shift_id = null');
            snap.shift_id = null;
            clearedAnyFk = true;
          }
          if (snap.original_invoice_id && (errMsg.includes('original_invoice_id') || details.includes('invoices'))) {
            snap.original_invoice_id = null;
            clearedAnyFk = true;
          }
          if (snap.related_complaint_id && errMsg.includes('related_complaint_id')) {
            snap.related_complaint_id = null;
            clearedAnyFk = true;
          }
          if (snap.cashier_id && (errMsg.includes('cashier_id') || details.includes('users'))) {
            snap.cashier_id = null;
            clearedAnyFk = true;
          }
          if (snap.updated_by_id && (errMsg.includes('updated_by_id') || details.includes('users'))) {
            snap.updated_by_id = null;
            clearedAnyFk = true;
          }
          if (!clearedAnyFk) {
            // Fallback: clear all nullable optional FKs if constraint name didn't match above
            snap.client_id = null;
            snap.booking_id = null;
            snap.original_invoice_id = null;
            snap.related_complaint_id = null;
          }
          retries++;
          continue;
        }

        // معالجة خطأ نوع UUID غير الصحيح (22P02)
        if (error.code === '22P02') {
          console.warn('DB.saveInvoice 22P02 warning on UUID, sanitizing optional UUID fields');
          if (snap.client_id && !UUID_REGEX.test(String(snap.client_id))) snap.client_id = null;
          if (snap.branch_id && !UUID_REGEX.test(String(snap.branch_id))) snap.branch_id = null;
          if (snap.cashier_id && !UUID_REGEX.test(String(snap.cashier_id))) snap.cashier_id = null;
          if (snap.updated_by_id && !UUID_REGEX.test(String(snap.updated_by_id))) snap.updated_by_id = null;
          if (snap.booking_id && !UUID_REGEX.test(String(snap.booking_id))) snap.booking_id = null;
          retries++;
          continue;
        }

        // معالجة قيد التحقق القديم من الحالة في قاعدة البيانات (23514 check constraint)
        if (error.code === '23514' || errMsg.includes('check constraint') || errMsg.includes('invoices_status_check') || errMsg.includes('status')) {
          console.warn('DB.saveInvoice status check constraint violation on DB, falling back status to completed while preserving deferred debt data...');
          snap.status = 'completed';
          retries++;
          continue;
        }

        // إعادة محاولة تلقائية في حالة أخطاء الشبكة المؤقتة أو بطء الاتصال
        if (networkRetries < 3) {
          networkRetries++;
          const waitMs = networkRetries * 700;
          console.warn(`DB.saveInvoice transient error (${errMsg}), retrying attempt ${networkRetries}/3 after ${waitMs}ms...`);
          await new Promise(resolve => setTimeout(resolve, waitMs));
          retries++;
          continue;
        }

        console.error('DB.saveInvoice error:', error.message);
        break;
      }

      if (lastError) {
        console.error('DB.saveInvoice final error:', lastError.message);
        return null;
      }
      return inv;
    } catch (e) { 
      console.error('DB.saveInvoice exception:', e); 
      return null; 
    }
  },

  // ---- مرتجعات المبيعات (Sales Returns) ----
  async fetchSalesReturns(salonId?: string) {
    const list = await DB.fetchAll<any>('sales_returns', undefined, salonId);
    if (list && list.length > 0) return list;
    try {
      const cached = localStorage.getItem('smartcut_sales_returns');
      return cached ? JSON.parse(cached) : [];
    } catch {
      return [];
    }
  },
  async saveSalesReturn(ret: any, salonId?: string) {
    if (!ret) return null;
    const validSalonId = toSalonUUID(salonId || ret.salonId || getSalonId());
    const validBranchId = toBranchUUID(ret.branchId);

    // 1. Always ensure cached in localStorage immediately for instant offline reactivity
    try {
      const saved = localStorage.getItem('smartcut_sales_returns');
      const list = saved ? JSON.parse(saved) : [];
      const filtered = list.filter((r: any) => r.id !== ret.id);
      localStorage.setItem('smartcut_sales_returns', JSON.stringify([ret, ...filtered]));
    } catch (e) {
      console.warn('LocalStorage saveSalesReturn warning:', e);
    }

    // 2. Persist to DB / Supabase if connected
    const client = sb();
    if (client) {
      try {
        const snap: any = {
          id: ret.id,
          salon_id: validSalonId,
          branch_id: validBranchId,
          return_number: ret.returnNumber || ret.id,
          original_invoice_id: ret.originalInvoiceId || null,
          original_invoice_number: ret.originalInvoiceNumber || null,
          is_general_return: ret.isGeneralReturn ? 1 : 0,
          date: ret.date,
          time: ret.time,
          client_id: ret.clientId || null,
          client_name: ret.clientName,
          client_phone: ret.clientPhone || '',
          total_refund_amount: ret.totalRefundAmount || 0,
          refund_method: ret.refundMethod || 'cash',
          treasury_id: ret.treasuryId || 'main',
          treasury_name: ret.treasuryName || 'الخزينة الرئيسية',
          reason: ret.reason || 'customer_request',
          reason_text: ret.reasonText || null,
          notes: ret.notes || null,
          created_by_name: ret.createdByName || null,
          created_by_id: ret.createdById || null,
          status: ret.status || 'completed',
          items: ret.items || [],
          created_at: ret.createdAt || new Date().toISOString()
        };
        let { error } = await client.from('sales_returns').upsert(snap, { onConflict: 'id' });
        if (error && error.code === '23503' && snap.client_id) {
          snap.client_id = null;
          const retry = await client.from('sales_returns').upsert(snap, { onConflict: 'id' });
          error = retry.error;
        }
        if (error) {
          console.warn('DB.saveSalesReturn upsert error (saved locally):', error.message);
        }
      } catch (e) {
        console.warn('DB.saveSalesReturn exception (saved locally):', e);
      }
    }
    return ret;
  },
  async deleteSalesReturn(returnId: string) {
    try {
      const saved = localStorage.getItem('smartcut_sales_returns');
      if (saved) {
        const list = JSON.parse(saved);
        localStorage.setItem('smartcut_sales_returns', JSON.stringify(list.filter((r: any) => r.id !== returnId)));
      }
      const client = sb();
      if (client) {
        await client.from('sales_returns').delete().eq('id', returnId);
      }
      return true;
    } catch {
      return false;
    }
  },

  // ---- المعاملات المالية ----
  async fetchTransactions(salonId?: string, branchId?: string) { return DB.fetchAll<any>('transactions', undefined, salonId); },
  async saveTransaction(t: any, salonId?: string) {
    const client = sb(); if (!client || !t) return null;
    const validSalonId = toSalonUUID(salonId || t.salonId || getSalonId());
    const validBranchId = toBranchUUID((t as any).branchId);

    // Idempotency Deduplication Guard: Prevent double-click duplicates from creating duplicate entries within 2000ms
    const dedupeSig = `${validSalonId}_${t.type || 'in'}_${Number(t.amount || 0)}_${t.treasuryId || t.treasury}_${t.category}_${(t.description || '').trim()}`;
    const nowMs = Date.now();
    const existingDedupe = (globalThis as any).__smartcut_trx_dedupe || new Map<string, { time: number; result: any }>();
    (globalThis as any).__smartcut_trx_dedupe = existingDedupe;

    if (existingDedupe.has(dedupeSig)) {
      const prev = existingDedupe.get(dedupeSig)!;
      if (nowMs - prev.time < 2000) {
        console.warn(`[DB.saveTransaction] Duplicate transaction prevented by idempotency guard: "${dedupeSig}"`);
        return prev.result || t;
      }
    }

    try {
      const snap: any = {
        id: t.id || ('TRX-' + Math.random().toString(36).substring(2, 9)), 
        salon_id: validSalonId, 
        branch_id: validBranchId,
        branch_code: (t as any).branchCode || null,
        date: ensureLocalDateTimeStr(t.date), 
        type: t.type || 'in', 
        amount: Number(t.amount || 0), 
        category: t.category || 'sales',
        expense_category: t.expenseCategory || t.category || null, 
        description: t.description || '',
        treasury: t.treasury || t.treasuryId || 'الخزينة الرئيسية',
        treasury_id: t.treasuryId || t.treasury || 'main',
        payment_method: t.paymentMethod || 'cash',
        invoice_id: (t as any).invoiceId || (t as any).invoice_id || (typeof t.id === 'string' ? t.id.match(/INV-[A-Z0-9-]+/i)?.[0] : null) || (typeof t.description === 'string' ? t.description.match(/INV-[A-Z0-9-]+/i)?.[0] : null) || null,
        booking_id: (t as any).bookingId || (t as any).booking_id || (typeof t.id === 'string' ? t.id.match(/BOK-[A-Z0-9-]+/i)?.[0] : null) || (typeof t.description === 'string' ? (t.description.match(/BOK-[A-Z0-9-]+/i)?.[0] || t.description.match(/#([A-Za-z0-9-]+)/)?.[1]) : null) || null,
        shift_id: (t as any).shiftId || (t as any).shift_id || null,
        shift_code: (t as any).shiftCode || (t as any).shift_code || null,
        shift_date: t.shiftDate || null,
        created_by: t.userName || t.user_name || t.createdBy || t.created_by || t.createdByName || (typeof (t as any).cashierName === 'string' ? (t as any).cashierName : null) || null, 
        user_id: t.userId || t.user_id || (t as any).createdById || (t as any).created_by_id || null,
        user_name: t.userName || t.user_name || t.createdBy || t.created_by || t.createdByName || (typeof (t as any).cashierName === 'string' ? (t as any).cashierName : null) || null
      };

      let attempts = 0;
      let networkRetries = 0;
      let lastError: any = null;

      while (attempts < 8) {
        attempts++;
        let error: any = null;
        try {
          const res = await client.from('transactions').upsert(snap, { onConflict: 'id' });
          error = res.error;
        } catch (fetchErr: any) {
          error = { message: fetchErr?.message || 'Network error', isNetwork: true };
        }
        if (!error) {
          lastError = null;
          break;
        }

        lastError = error;
        const errMsg = String(error.message || '');

        // 0. Transient network / 5xx / timeout errors -> retry with backoff before failing
        if (
          error.isNetwork ||
          errMsg.includes('Failed to fetch') ||
          errMsg.includes('NetworkError') ||
          errMsg.includes('timeout') ||
          errMsg.includes('502') ||
          errMsg.includes('503') ||
          errMsg.includes('504')
        ) {
          if (networkRetries < 3) {
            networkRetries++;
            await new Promise(res => setTimeout(res, 400 * networkRetries));
            continue;
          }
          break;
        }

        // 1. Foreign Key constraints - allow 1 quick pause retry before stripping foreign keys
        if (error.code === '23503' || errMsg.includes('foreign key')) {
          if (attempts === 1) {
            await new Promise(res => setTimeout(res, 250));
            continue;
          }
          if (snap.invoice_id && (errMsg.includes('invoice_id') || error.details?.includes('invoices'))) {
            snap.invoice_id = null;
            continue;
          }
          if (snap.booking_id && (errMsg.includes('booking_id') || error.details?.includes('bookings'))) {
            snap.booking_id = null;
            continue;
          }
          if (snap.branch_id && (errMsg.includes('branch_id') || error.details?.includes('branches'))) {
            snap.branch_id = null;
            continue;
          }
          if (snap.shift_id && (errMsg.includes('shift_id') || error.details?.includes('shifts') || error.details?.includes('daily_shifts') || error.details?.includes('work_shifts'))) {
            snap.shift_id = null;
            continue;
          }
        }

        // 2. Missing Column in Schema Cache (PGRST204 or PostgreSQL 42703)
        const missingColMatch = errMsg.match(/Could not find the '([^']+)' column of '([^']+)'/i)
          || errMsg.match(/column "([^"]+)" of relation "([^"]+)" does not exist/i);

        if (missingColMatch) {
          const missingCol = missingColMatch[1];
          console.warn(`DB.saveTransaction stripping unknown column '${missingCol}' and retrying...`);
          delete snap[missingCol];
          continue;
        }

        // 3. Fallback for specific optional columns that might not exist in older tables
        let pruned = false;
        const optionalCols = [
          'treasury_id', 'payment_method', 'booking_id', 'shift_id', 'shift_code',
          'expense_category', 'branch_code', 'user_id', 'user_name', 'created_by'
        ];
        for (const col of optionalCols) {
          if (errMsg.includes(col) && snap[col] !== undefined) {
            delete snap[col];
            pruned = true;
          }
        }
        if (pruned) continue;

        break;
      }

      if (lastError) {
        console.error('DB.saveTransaction final error:', lastError.message);
        return null;
      }

      existingDedupe.set(dedupeSig, { time: nowMs, result: t });

      // بث فوري لحظي للحركة المالية لكافة التبويبات والشاشات المفتوحة
      try {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('smartcut:transaction_saved', { detail: t }));
          if (typeof BroadcastChannel !== 'undefined') {
            const bc = new BroadcastChannel('smartcut_transactions_bus');
            bc.postMessage({ type: 'TRANSACTION_SAVED', transaction: t });
            bc.close();
          }
        }
      } catch (bcErr) {}

      return t;
    } catch (e) {
      console.error('DB.saveTransaction exception:', e);
      return null;
    }
  },
  mapTransactionToRow(t: any, salonId?: string) {
    const validSalonId = toSalonUUID(salonId || t.salonId || getSalonId());
    const validBranchId = toBranchUUID((t as any).branchId);
    return {
      id: t.id || ('TRX-' + Math.random().toString(36).substring(2, 9)), 
      salon_id: validSalonId, 
      branch_id: validBranchId,
      branch_code: (t as any).branchCode || null,
      date: ensureLocalDateTimeStr(t.date), 
      type: t.type || 'in', 
      amount: Number(t.amount || 0), 
      category: t.category || 'sales',
      expense_category: t.expenseCategory || t.category || null, 
      description: t.description || '',
      treasury: t.treasury || t.treasuryId || 'الخزينة الرئيسية',
      treasury_id: t.treasuryId || t.treasury || 'main',
      payment_method: t.paymentMethod || 'cash',
      invoice_id: (t as any).invoiceId || (t as any).invoice_id || (typeof t.id === 'string' ? t.id.match(/INV-[A-Z0-9-]+/i)?.[0] : null) || (typeof t.description === 'string' ? t.description.match(/INV-[A-Z0-9-]+/i)?.[0] : null) || null,
      booking_id: (t as any).bookingId || (t as any).booking_id || (typeof t.id === 'string' ? t.id.match(/BOK-[A-Z0-9-]+/i)?.[0] : null) || (typeof t.description === 'string' ? (t.description.match(/BOK-[A-Z0-9-]+/i)?.[0] || t.description.match(/#([A-Za-z0-9-]+)/)?.[1]) : null) || null,
      shift_id: (t as any).shiftId || (t as any).shift_id || null,
      shift_code: (t as any).shiftCode || (t as any).shift_code || null,
      shift_date: t.shiftDate || null,
      created_by: t.userName || t.user_name || t.createdBy || t.created_by || t.createdByName || (typeof (t as any).cashierName === 'string' ? (t as any).cashierName : null) || null, 
      user_id: t.userId || t.user_id || (t as any).createdById || (t as any).created_by_id || null,
      user_name: t.userName || t.user_name || t.createdBy || t.created_by || t.createdByName || (typeof (t as any).cashierName === 'string' ? (t as any).cashierName : null) || null
    };
  },

  async saveTransactions(list: any[], salonId?: string) {
    if (!list || !list.length) return true;
    const client = sb();
    if (!client) return false;

    const chunkSize = 50;
    for (let i = 0; i < list.length; i += chunkSize) {
      const chunk = list.slice(i, i + chunkSize);
      const rows = chunk.map(t => this.mapTransactionToRow(t, salonId));
      try {
        const { error } = await client.from('transactions').upsert(rows, { onConflict: 'id' });
        if (error) {
          console.warn('Batch saveTransactions chunk error, falling back to sequential save:', error.message);
          for (const item of chunk) {
            await this.saveTransaction(item, salonId);
          }
        }
      } catch (err) {
        console.warn('Batch saveTransactions exception, falling back to sequential save:', err);
        for (const item of chunk) {
          await this.saveTransaction(item, salonId);
        }
      }
    }

    // بث الحركات المالية المجمعة لحظياً
    try {
      if (typeof window !== 'undefined' && list.length > 0) {
        window.dispatchEvent(new CustomEvent('smartcut:transactions_saved_batch', { detail: list }));
        if (typeof BroadcastChannel !== 'undefined') {
          const bc = new BroadcastChannel('smartcut_transactions_bus');
          bc.postMessage({ type: 'TRANSACTIONS_BATCH', transactions: list });
          bc.close();
        }
      }
    } catch (bcErr) {}

    return true;
  },

  // ---- الحجوزات ----
  async fetchBookings(salonId?: string, branchId?: string) { 
    const list = await DB.fetchAll<any>('bookings', undefined, salonId);
    return (list || []).map(dbBookingToApp);
  },
  async saveBooking(b: any, salonId?: string) {
    const client = sb(); if (!client || !b) return null;
    const validSalonId = toSalonUUID(salonId || b.salonId || getSalonId());
    const validBranchId = toBranchUUID((b as any).branchId);
    try {
      const allowedSources = ['pos', 'online', 'phone'];
      const safeSource = allowedSources.includes(b.source) ? b.source : 'pos';
      const safePhone = b.phone || b.clientPhone || b.customerPhone || '0000000000';
      const safeName = b.clientName || b.customerName || 'عميل حجز';
      const firstSrv = (b.services && Array.isArray(b.services) && b.services[0]) ? b.services[0] : null;
      const safeEmpId = b.employeeId || b.barberId || firstSrv?.technicianId || firstSrv?.employeeId || null;
      const safeEmpName = b.employeeName || b.barberName || firstSrv?.technicianName || firstSrv?.employeeName || null;
      const safeSrvId = b.serviceId || firstSrv?.serviceId || firstSrv?.id || null;
      const safeSrvName = b.serviceName || firstSrv?.serviceName || firstSrv?.name || null;

      const rawClientId = b.clientId || b.customerId || (b as any).client_id;
      const safeClientId = (rawClientId && UUID_REGEX.test(rawClientId)) ? rawClientId : null;

      // Safe date: PostgreSQL bookings.date is DATE NOT NULL.
      // For postponed bookings or bookings without an explicit date, fall back to creation date or today's date in DB.
      const fallbackDate = (b.createdAt && typeof b.createdAt === 'string') 
        ? b.createdAt.slice(0, 10) 
        : new Date().toISOString().split('T')[0];

      const safeDate = (b.date && typeof b.date === 'string' && b.date.trim()) 
        ? b.date.split('T')[0].trim() 
        : fallbackDate;
      const rawTime = b.time || b.startTime || '10:00';
      const safeTime = String(rawTime).includes('T')
        ? (String(rawTime).split('T')[1]?.slice(0, 5) || '10:00')
        : (String(rawTime).slice(0, 8) || '10:00');

      const isPostponed = b.status === 'postponed' || 
        (typeof b.internalNotes === 'string' && b.internalNotes.includes('[STATUS:POSTPONED]')) ||
        (typeof b.notes === 'string' && b.notes.includes('[STATUS:POSTPONED]'));

      const allowedStatuses = ['pending', 'confirmed', 'completed', 'cancelled', 'no_show', 'postponed'];
      const safeStatus = isPostponed ? 'postponed' : (allowedStatuses.includes(b.status) ? b.status : 'confirmed');

      let cleanAdvances = b.advancePayments || b.advance_payments || [];
      if (typeof cleanAdvances === 'string') {
        try { cleanAdvances = JSON.parse(cleanAdvances); } catch { cleanAdvances = []; }
      }
      if (!Array.isArray(cleanAdvances)) cleanAdvances = [];

      let cleanServices = b.services || [];
      if (typeof cleanServices === 'string') {
        try { cleanServices = JSON.parse(cleanServices); } catch { cleanServices = []; }
      }
      if (!Array.isArray(cleanServices)) cleanServices = [];

      let safeInternalNotes = b.internalNotes || (b as any).internal_notes || '';
      let safeNotes = b.notes || '';
      if (isPostponed) {
        if (!safeInternalNotes.includes('[STATUS:POSTPONED]')) {
          safeInternalNotes = `${safeInternalNotes} [STATUS:POSTPONED]`.trim();
        }
        if (!safeNotes.includes('[STATUS:POSTPONED]')) {
          safeNotes = `${safeNotes} [STATUS:POSTPONED]`.trim();
        }
      } else {
        safeInternalNotes = safeInternalNotes.replace(/\[STATUS:POSTPONED\]/g, '').trim();
        safeNotes = safeNotes.replace(/\[STATUS:POSTPONED\]/g, '').trim();
      }

      const snap: any = {
        id: b.id || ('B-' + Math.random().toString(36).substring(2, 9).toUpperCase()),
        salon_id: validSalonId,
        branch_id: validBranchId,
        branch_code: (b as any).branchCode || null,
        client_id: safeClientId,
        client_name: safeName,
        client_phone: safePhone,
        customer_email: b.customerEmail || b.customer_email || null,
        booking_code: b.bookingCode || b.booking_code || null,
        source: safeSource,
        services: cleanServices,
        total_amount: Number(b.totalAmount ?? b.total_amount ?? b.totalPrice ?? b.total_price ?? 0),
        date: safeDate,
        time: safeTime,
        status: safeStatus,
        advance_payments: cleanAdvances,
        notes: safeNotes || null,
        created_at: b.createdAt || b.created_at || new Date().toISOString()
      };

      // Add optional fields supported by schema migrations
      if (safeEmpId) snap.employee_id = safeEmpId;
      if (safeEmpName) snap.employee_name = safeEmpName;
      if (safeSrvId) snap.service_id = safeSrvId;
      if (safeSrvName) snap.service_name = safeSrvName;
      if (b.queueNumber !== undefined && b.queueNumber !== null) snap.queue_number = b.queueNumber;
      if (b.location) snap.location = b.location;
      if (b.artistId || b.artistName || b.depositStatus) {
        const muaTag = `[MUA:${b.artistId || ''}|${b.artistName || ''}|${b.depositStatus || 'in_artist_custody'}|${b.depositTransferMethod || ''}|${b.depositTransferNotes || ''}|${b.depositReceivedAt || ''}|${b.depositReceivedTreasuryId || ''}]`;
        if (!safeInternalNotes.includes('[MUA:')) {
          safeInternalNotes = `${safeInternalNotes} ${muaTag}`.trim();
        } else {
          safeInternalNotes = safeInternalNotes.replace(/\[MUA:[^\]]+\]/, muaTag).trim();
        }
      }
      if (safeInternalNotes) snap.internal_notes = safeInternalNotes;
      if (b.isPaid !== undefined) snap.is_paid = Boolean(b.isPaid);
      if (b.invoiceId) snap.invoice_id = b.invoiceId;
      if (b.discountType) snap.discount_type = b.discountType;
      if (b.discountValue !== undefined && b.discountValue !== null) snap.discount_value = Number(b.discountValue);
      if (b.discountAmount !== undefined && b.discountAmount !== null) snap.discount_amount = Number(b.discountAmount);
      if (b.createdBy || b.createdByName) snap.created_by = b.createdBy || b.createdByName;
      if (b.createdByName || b.createdBy) snap.created_by_name = b.createdByName || b.createdBy;
      if (b.updatedAt) snap.updated_at = b.updatedAt;
      if (b.updatedBy || b.updatedByName) snap.updated_by = b.updatedBy || b.updatedByName;
      if (b.updatedByName || b.updatedBy) snap.updated_by_name = b.updatedByName || b.updatedBy;
      if (b.postponedAt || b.postponed_at) snap.postponed_at = b.postponedAt || b.postponed_at;
      if (b.postponedBy || b.postponed_by) snap.postponed_by = b.postponedBy || b.postponed_by;
      if (b.postponedReason || b.postponed_reason) snap.postponed_reason = b.postponedReason || b.postponed_reason;

      // Timezone-aware UTC start_time & end_time
      try {
        const salonTz = b.timezone || (b as any).timeZone || getSalonTimezone();
        let startTimeUtc = b.startTime || b.start_time;
        if (startTimeUtc && !String(startTimeUtc).endsWith('Z')) {
          const timePart = String(startTimeUtc).includes('T') ? String(startTimeUtc).split('T')[1].slice(0, 5) : String(startTimeUtc).slice(0, 5);
          startTimeUtc = localSalonTimeToUtcIso(safeDate, timePart, salonTz);
        } else if (!startTimeUtc) {
          startTimeUtc = localSalonTimeToUtcIso(safeDate, safeTime, salonTz);
        }
        if (startTimeUtc) snap.start_time = startTimeUtc;

        let endTimeUtc = b.endTime || b.end_time;
        if (endTimeUtc && !String(endTimeUtc).endsWith('Z')) {
          const timePart = String(endTimeUtc).includes('T') ? String(endTimeUtc).split('T')[1].slice(0, 5) : String(endTimeUtc).slice(0, 5);
          endTimeUtc = localSalonTimeToUtcIso(safeDate, timePart, salonTz);
        } else if (!endTimeUtc && (b.duration || b.durationMinutes)) {
          const durMin = Number(b.duration || b.durationMinutes || 30);
          if (startTimeUtc) {
            const sMs = new Date(startTimeUtc).getTime();
            if (!isNaN(sMs)) {
              endTimeUtc = new Date(sMs + durMin * 60 * 1000).toISOString();
            }
          }
        }
        if (endTimeUtc) snap.end_time = endTimeUtc;
        if (b.timezone) snap.timezone = b.timezone;
      } catch (tzErr) {
        console.warn('DB.saveBooking timezone conversion warning:', tzErr);
      }

      // Resilient local storage update
      try {
        const stored = localStorage.getItem('smartcut_bookings');
        const list = stored ? JSON.parse(stored) : [];
        const idx = list.findIndex((item: any) => item.id === snap.id);
        if (idx >= 0) {
          list[idx] = { ...list[idx], ...b };
        } else {
          list.unshift(b);
        }
        localStorage.setItem('smartcut_bookings', JSON.stringify(list));
      } catch (e) {}

      let attempts = 0;
      let lastError: any = null;

      while (attempts < 8) {
        attempts++;
        const { error } = await client.from('bookings').upsert(snap, { onConflict: 'id' });
        if (!error) {
          lastError = null;
          break;
        }

        lastError = error;
        const errMsg = error.message || '';

        // 1. Foreign Key constraint on client_id or branch_id
        if (error.code === '23503' || errMsg.includes('foreign key') || errMsg.includes('client_id')) {
          if (snap.client_id) {
            console.warn('DB.saveBooking client_id foreign key retry with null');
            snap.client_id = null;
            continue;
          }
        }
        if (error.code === '23503' || errMsg.includes('foreign key') || errMsg.includes('branch_id')) {
          if (snap.branch_id) {
            console.warn('DB.saveBooking branch_id foreign key retry with null');
            snap.branch_id = null;
            continue;
          }
        }

        // 2. Missing Column in Schema Cache (PGRST204 or PostgreSQL 42703)
        const missingColMatch = errMsg.match(/Could not find the '([^']+)' column of '([^']+)'/i)
          || errMsg.match(/column "([^"]+)" of relation "([^"]+)" does not exist/i);

        if (missingColMatch) {
          const missingCol = missingColMatch[1];
          console.warn(`DB.saveBooking stripping unknown column '${missingCol}' and retrying...`);
          delete snap[missingCol];
          continue;
        }

        // 3. Fallback for specific optional columns that might not exist in older tables
        let pruned = false;
        const optionalCols = [
          'created_by', 'created_by_name', 'updated_at', 'updated_by', 'updated_by_name',
          'internal_notes', 'location', 'queue_number', 'is_paid', 'invoice_id',
          'discount_type', 'discount_value', 'discount_amount',
          'employee_id', 'employee_name', 'service_id', 'service_name', 'branch_code',
          'start_time', 'end_time', 'timezone',
          'postponed_at', 'postponed_by', 'postponed_reason'
        ];
        for (const col of optionalCols) {
          if (errMsg.includes(col) && snap[col] !== undefined) {
            delete snap[col];
            pruned = true;
          }
        }
        if (pruned) continue;

        // 4. Check constraint violation on source or status
        if (errMsg.includes('source') || errMsg.includes('check constraint') || errMsg.includes('bookings_status_check') || error.code === '23514') {
          if (snap.source && !['pos', 'online', 'phone'].includes(snap.source)) {
            snap.source = 'pos';
          }
          if (snap.status === 'postponed') {
            // Postgres has a check constraint restricting status to ('pending', 'confirmed', 'completed', 'cancelled', 'no_show')
            // Fall back to 'pending' in column while [STATUS:POSTPONED] marker is retained in notes & internal_notes
            snap.status = 'pending';
          } else {
            snap.status = 'confirmed';
          }
          continue;
        }

        break;
      }

      if (lastError) {
        console.warn('DB.saveBooking trying guaranteed minimal payload:', lastError.message);
        const minimalSnap = {
          id: snap.id,
          salon_id: snap.salon_id,
          branch_id: snap.branch_id,
          client_name: snap.client_name || 'عميل نقدي',
          client_phone: snap.client_phone || '0000000000',
          source: 'pos',
          services: snap.services || [],
          total_amount: snap.total_amount || 0,
          date: snap.date || new Date().toISOString().split('T')[0],
          time: snap.time || '10:00',
          status: snap.status === 'postponed' ? 'pending' : (snap.status || 'confirmed'),
          notes: snap.notes || null,
          advance_payments: snap.advance_payments || []
        };
        const minRetry = await client.from('bookings').upsert(minimalSnap, { onConflict: 'id' });
        if (minRetry.error) {
          console.error('DB.saveBooking failed completely:', minRetry.error.message);
          return null;
        }
      }

      return b;
    } catch (e) {
      console.error('DB.saveBooking exception:', e);
      return null;
    }
  },

  // ---- الميكب ارتست (Makeup Artists Collaboration) ----
  async fetchMakeupArtists(salonId?: string): Promise<MakeupArtist[]> {
    const validSalonId = toSalonUUID(salonId || getSalonId());
    const cacheKey = `smartcut_makeup_artists_${validSalonId}`;
    let list: MakeupArtist[] = [];

    // 1. Try fetching from Supabase app_settings.settings_json
    try {
      const client = sb();
      if (client && validSalonId) {
        const { data, error } = await client
          .from('app_settings')
          .select('settings_json')
          .eq('salon_id', validSalonId)
          .maybeSingle();

        if (!error && data && data.settings_json) {
          const raw = typeof data.settings_json === 'string' ? JSON.parse(data.settings_json) : data.settings_json;
          if (Array.isArray(raw?.makeupArtists)) {
            list = raw.makeupArtists;
          }
        }
      }
    } catch (e) {
      console.warn('DB.fetchMakeupArtists error:', e);
    }

    // 2. Fallback to localStorage cache
    if (!list || list.length === 0) {
      try {
        const cached = localStorage.getItem(cacheKey);
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0) {
            list = parsed;
          }
        }
      } catch (e) {}
    }

    return list || [];
  },

  async saveMakeupArtists(artists: MakeupArtist[], salonId?: string): Promise<boolean> {
    const validSalonId = toSalonUUID(salonId || getSalonId());
    const cacheKey = `smartcut_makeup_artists_${validSalonId}`;
    try {
      localStorage.setItem(cacheKey, JSON.stringify(artists));
    } catch (e) {}

    try {
      const client = sb();
      if (client && validSalonId) {
        const { data } = await client
          .from('app_settings')
          .select('id, settings_json')
          .eq('salon_id', validSalonId)
          .maybeSingle();

        let currentJson = (data && data.settings_json) 
          ? (typeof data.settings_json === 'string' ? JSON.parse(data.settings_json) : data.settings_json) 
          : {};
        
        currentJson.makeupArtists = artists;

        await client
          .from('app_settings')
          .update({ settings_json: currentJson, updated_at: new Date().toISOString() })
          .eq('salon_id', validSalonId);
        return true;
      }
    } catch (e) {
      console.error('DB.saveMakeupArtists error:', e);
    }
    return true;
  },

  async saveMakeupArtist(artist: MakeupArtist, salonId?: string): Promise<boolean> {
    const validSalonId = toSalonUUID(salonId || artist.salonId || getSalonId());
    const current = await this.fetchMakeupArtists(validSalonId);
    const idx = current.findIndex(a => a.id === artist.id);
    let updated: MakeupArtist[];
    if (idx >= 0) {
      updated = current.map(a => a.id === artist.id ? { ...a, ...artist, updatedAt: new Date().toISOString() } : a);
    } else {
      updated = [{ ...artist, createdAt: artist.createdAt || new Date().toISOString() }, ...current];
    }
    return await this.saveMakeupArtists(updated, validSalonId);
  },

  async deleteMakeupArtist(artistId: string, salonId?: string): Promise<boolean> {
    const validSalonId = toSalonUUID(salonId || getSalonId());
    const current = await this.fetchMakeupArtists(validSalonId);
    const updated = current.filter(a => a.id !== artistId);
    return await this.saveMakeupArtists(updated, validSalonId);
  },

  /**
   * تأكيد واعتماد استلام عربون الميكب ارتست بالموافقة المزدوجة وإدخاله في خزينة الصالون فوراً
   */
  async confirmArtistDepositReceipt(
    booking: Booking,
    treasuryId: string,
    receivedBy: string,
    salonId?: string
  ): Promise<{ success: boolean; error?: string }> {
    const validSalonId = toSalonUUID(salonId || booking.salonId || getSalonId());
    try {
      const depositAmount = (booking.advancePayments || []).reduce((s, a) => s + (Number(a.amount) || 0), 0) || Number(booking.paidDeposit || 0);
      if (depositAmount <= 0) {
        return { success: false, error: 'قيمة العربون صفر أو غير محددة.' };
      }

      const nowIso = new Date().toISOString();
      const updatedBooking: Booking = {
        ...booking,
        depositStatus: 'salon_received',
        depositReceivedAt: nowIso,
        depositReceivedBy: receivedBy,
        depositReceivedTreasuryId: treasuryId,
        advancePayments: (booking.advancePayments && booking.advancePayments.length > 0)
          ? booking.advancePayments.map(a => ({ ...a, treasuryId, isPaid: true }))
          : [{
              id: 'ADV-' + Date.now(),
              amount: depositAmount,
              date: nowIso,
              treasuryId,
              paymentMethod: booking.depositTransferMethod || 'cash',
              notes: `عربون معتمد من الميكب ارتست (${booking.artistName || 'غير محدد'})`
            }]
      };

      // Clean up any old duplicate transactions for this booking in DB first
      await DB.deleteTransactionsByBookingId(booking.id, booking.bookingCode);

      const activeShift = getActiveShiftDate(undefined, booking.branchId);
      const effectiveShiftDate = activeShift || nowIso.split('T')[0];

      // Create official transaction in salon treasury
      const advTrx: Transaction = {
        id: `TRX-ADV-MUA-${booking.id}-${Date.now()}`,
        date: nowIso,
        type: 'in',
        amount: depositAmount,
        category: 'مقدم حجز',
        description: `عربون حجز عروسة (#${booking.bookingCode || booking.id} - العميل: ${booking.clientName}) مستلم من الميكب ارتست: ${booking.artistName || 'غير محدد'}`,
        treasury: treasuryId,
        bookingId: booking.id,
        branchId: booking.branchId || undefined,
        shiftDate: effectiveShiftDate,
        createdBy: receivedBy,
        userName: receivedBy,
        salonId: validSalonId
      };

      await DB.saveTransaction(advTrx);
      await DB.saveBooking(updatedBooking, validSalonId);

      return { success: true, transaction: advTrx };
    } catch (e: any) {
      console.error('DB.confirmArtistDepositReceipt error:', e);
      return { success: false, error: e?.message || 'فشل اعتماد استلام العربون' };
    }
  },

  // ---- الموظفون ----
  async fetchEmployees(salonId?: string) { 
    const list = await DB.fetchAll<any>('employees', undefined, salonId);
    return (list || []).map(dbEmployeeToApp);
  },
  async saveEmployee(e: any, salonId?: string) {
    const client = sb(); if (!client || !e) return null;
    let validSalonId = toSalonUUID(salonId || e.salonId || (e as any).salon_id || getSalonId());
    const validBranchId = toBranchUUID(e.branchId);
    const validUserId = (e.userId && UUID_REGEX.test(e.userId)) ? e.userId : null;

    // Ensure valid DB enum values so Postgres check constraints always pass
    const dbCommissionModel = (e.commissionModel === 'target_based' || e.commissionModel === 'tiered_brackets')
      ? e.commissionModel
      : 'fixed_rate';

    const validTargetType = (e.targetType === 'daily') ? 'daily' : 'monthly';
    const validSalaryType = (e.salaryType === 'commission_only' || e.salaryType === 'salary_plus_commission')
      ? e.salaryType
      : 'salary';

    const validWeeklyDaysOff = Array.isArray(e.weeklyDaysOff)
      ? e.weeklyDaysOff
      : (Array.isArray((e as any).weeklyOffDays) ? (e as any).weeklyOffDays : ['Friday']);

    let rawNotesText = e.notes || '';
    if (typeof rawNotesText === 'string' && rawNotesText.trim().startsWith('{')) {
      try {
        const parsedExisting = JSON.parse(rawNotesText);
        if (typeof parsedExisting.notes === 'string') {
          rawNotesText = parsedExisting.notes;
        }
      } catch (_) {}
    }

    try {
      const snap: any = {
        id: e.id, 
        salon_id: validSalonId || null, 
        branch_id: validBranchId,
        salon_code: e.salonCode || null, 
        branch_code: e.branchCode || null,
        name: e.name, 
        email: e.email || null, 
        avatar_url: e.avatarUrl || null,
        national_id: e.nationalId || (e as any).national_id || null,
        notes: JSON.stringify({
          notes: rawNotesText,
          idCardImageUrl: e.idCardImageUrl || (e as any).id_card_image_url || '',
          salaryType: e.salaryType || 'salary'
        }),
        public_bio: e.publicBio || null, 
        has_online_account: e.hasOnlineAccount || false,
        user_id: validUserId, 
        role: e.role, 
        phone: e.phone || '',
        basic_salary: Number(e.basicSalary ?? e.baseSalary ?? 0) || 0,
        base_salary: Number(e.baseSalary ?? e.basicSalary ?? 0) || 0,
        fingerprint_code: e.fingerprintCode || null, 
        commission_rate: e.commissionRate !== undefined && e.commissionRate !== null ? Number(e.commissionRate) : 0,
        commission_model: dbCommissionModel,
        commission_tiers: e.commissionTiers || [],
        target: e.target ?? e.targetAmount ?? 5000, 
        target_amount: e.targetAmount ?? e.target ?? 5000, 
        target_type: validTargetType,
        daily_target_amount: Number(e.dailyTargetAmount ?? e.daily_target_amount ?? 0),
        daily_target_method: e.dailyTargetMethod || 'excess_only',
        daily_target_multiplier: Number(e.dailyTargetMultiplier ?? e.targetSalaryMultiplier ?? 1) || 1,
        monthly_target_amount: Number(e.monthlyTargetAmount ?? e.monthly_target_amount ?? e.target ?? 5000),
        monthly_target_method: e.monthlyTargetMethod || 'deduct_salary',
        monthly_target_multiplier: Number(e.monthlyTargetMultiplier ?? e.targetSalaryMultiplier ?? 1) || 1,
        target_salary_multiplier: Number(e.targetSalaryMultiplier ?? e.monthlyTargetMultiplier ?? e.dailyTargetMultiplier ?? 1) || 1,
        target_commission_rate: Number(e.targetCommissionRate ?? e.target_commission_rate ?? 0),
        available_vacations: e.availableVacations ?? 21,
        salary_type: validSalaryType,
        allow_dual_commission: e.allowDualCommission || false,
        check_in_time: e.checkInTime || '09:00', 
        check_out_time: e.checkOutTime || '18:00',
        weekly_days_off: validWeeklyDaysOff,
        is_active: e.isActive !== false ? 1 : 0, 
        is_blacklisted: toBool(e.isBlacklisted) ? 1 : 0,
        blacklist_reason: e.blacklistReason || null,
        financial_records: e.financialRecords || [],
        leave_records: e.leaveRecords || [],
        salary_history: e.salaryHistory || [],
        shift_schedule_history: e.shiftScheduleHistory || [],
        permission_records: e.permissionRecords || [],
        end_of_service: e.endOfService || null,
        updated_at: new Date().toISOString()
      };

      let { error } = await client.from('employees').upsert(snap, { onConflict: 'id' });
      let retries = 0;
      while (error && retries < 8) {
        retries++;
        console.warn(`DB.saveEmployee: retry #${retries} after error:`, error.message);
        
        // 1. Missing column in schema cache or table
        const missingColMatch = error.message?.match(/column "([^"]+)" of relation "employees" does not exist/)
          || error.message?.match(/Could not find the '([^']+)' column of 'employees' in the schema cache/);
        if (missingColMatch && missingColMatch[1]) {
          const col = missingColMatch[1];
          console.warn(`DB.saveEmployee: removing missing column "${col}" from snap and retrying...`);
          delete snap[col];
          const res = await client.from('employees').upsert(snap, { onConflict: 'id' });
          error = res.error;
          continue;
        }

        // 2. User ID foreign key or invalid UUID
        if (error.message?.includes('user_id') || error.message?.includes('employees_user_id_fkey')) {
          console.warn('DB.saveEmployee: user_id foreign key failed, resetting user_id to null and retrying...');
          snap.user_id = null;
          const res = await client.from('employees').upsert(snap, { onConflict: 'id' });
          error = res.error;
          continue;
        }

        // 3. Branch ID foreign key or invalid UUID
        if (error.message?.includes('branch_id') || error.message?.includes('employees_branch_id_fkey')) {
          console.warn('DB.saveEmployee: branch_id foreign key failed, resetting branch_id to null and retrying...');
          snap.branch_id = null;
          const res = await client.from('employees').upsert(snap, { onConflict: 'id' });
          error = res.error;
          continue;
        }

        // 4. Multipliers
        if (error.message?.includes('multiplier')) {
          delete snap.daily_target_multiplier;
          delete snap.monthly_target_multiplier;
          delete snap.target_salary_multiplier;
          const res = await client.from('employees').upsert(snap, { onConflict: 'id' });
          error = res.error;
          continue;
        }

        // 5. Target methods/amounts
        if (error.message?.includes('daily_target') || error.message?.includes('monthly_target') || error.message?.includes('target_commission')) {
          delete snap.daily_target_amount;
          delete snap.daily_target_method;
          delete snap.monthly_target_amount;
          delete snap.monthly_target_method;
          delete snap.target_commission_rate;
          delete snap.target_amount;
          const res = await client.from('employees').upsert(snap, { onConflict: 'id' });
          error = res.error;
          continue;
        }

        break;
      }

      if (error) { 
        console.error('DB.saveEmployee final error:', error.message); 
        return null; 
      }

      // Sync into local storage backup immediately
      try {
        const stored = localStorage.getItem('smartcut_employees');
        const list = stored ? JSON.parse(stored) : [];
        const idx = list.findIndex((emp: any) => emp.id === e.id);
        if (idx >= 0) {
          list[idx] = { ...list[idx], ...e };
        } else {
          list.push(e);
        }
        localStorage.setItem('smartcut_employees', JSON.stringify(list));
      } catch (lsErr) {}

      return e;
    } catch (e2) { console.error('DB.saveEmployee exception:', e2); return null; }
  },
  async saveEmployees(list: any[], salonId?: string) { for (const e of list) await DB.saveEmployee(e, salonId); return true; },
  async deleteEmployee(employeeId: string): Promise<boolean> {
    return DB.remove('employees', employeeId);
  },

  // ---- الخدمات ----
  async fetchServices(salonId?: string) { return DB.fetchAll<any>('services', undefined, salonId); },
  buildServiceRow(s: any, salonId?: string) {
    const validSalonId = toSalonUUID(salonId || s.salonId || getSalonId());
    const estType = s.estimatedCostType || (s as any).estimated_cost_type || 'fixed';
    const estVal = Number(s.estimatedCostValue ?? (s as any).estimated_cost_value ?? 0) || 0;
    const rawDesc = String(s.description || '').replace(/\s*\[EST_COST:(fixed|percentage):[0-9.]+\]/g, '').trim();
    const descWithCost = estVal > 0 ? `${rawDesc ? rawDesc + ' ' : ''}[EST_COST:${estType}:${estVal}]` : (rawDesc || null);

    return {
      id: s.id,
      salon_id: validSalonId,
      branch_id: toBranchUUID(s.branchId) || s.branchId || null,
      category_id: s.categoryId || null,
      name: s.name,
      description: descWithCost,
      price: Number(s.price ?? 0) || 0,
      price2: (s.price2 !== undefined && s.price2 !== null && s.price2 !== '') ? Number(s.price2) : null,
      price3: (s.price3 !== undefined && s.price3 !== null && s.price3 !== '') ? Number(s.price3) : null,
      foreigner_price: (s.foreignerPrice !== undefined && s.foreignerPrice !== null && s.foreignerPrice !== '') ? Number(s.foreignerPrice) : null,
      discount_price: Number(s.discountPrice ?? 0) || 0,
      commission_rate: Number(s.employeeCommissionPercentage ?? s.commissionRate ?? 0) || 0,
      commission_amount: Number(s.employeeCommissionAmount ?? s.commissionAmount ?? 0) || 0,
      employee_commission_percentage: Number(s.employeeCommissionPercentage ?? s.commissionRate ?? 0) || 0,
      employee_commission_amount: Number(s.employeeCommissionAmount ?? s.commissionAmount ?? 0) || 0,
      commissionable_amount: (s.commissionableAmount !== undefined && s.commissionableAmount !== null && s.commissionableAmount !== '') ? Number(s.commissionableAmount) : null,
      is_target_exempt: s.isTargetExempt ? 1 : 0,
      referral_commission_type: s.referralCommissionType || 'percentage',
      referral_commission_amount: Number(s.referralCommissionAmount ?? 0) || 0,
      cashback_percentage: Number(s.cashbackPercentage ?? s.cashbackPercent ?? 0) || 0,
      client_referral_cashback_type: s.clientReferralCashbackType || 'percentage',
      client_referral_cashback_amount: Number(s.clientReferralCashbackAmount ?? 0) || 0,
      duration: Number(s.durationMinutes ?? s.duration ?? 30) || 30,
      duration_minutes: Number(s.durationMinutes ?? s.duration ?? 30) || 30,
      barcode: s.barcode || null,
      image_url: s.imageUrl || s.image_url || null,
      is_priority: Boolean(s.isPriority ?? s.is_priority ?? false),
      card_color: s.cardColor || s.card_color || null,
      priority_order: Number(s.priorityOrder ?? s.priority_order ?? 0) || 0,
      is_active: s.isActive !== false,
      type: s.type || 'service'
    } as Record<string, any>;
  },
  async saveService(s: any, salonId?: string) {
    const client = sb(); if (!client || !s) return null;
    try {
      const snap: Record<string, any> = this.buildServiceRow(s, salonId);

      let attempts = 0;
      let networkRetries = 0;
      let lastError: any = null;

      while (attempts < 10) {
        attempts++;
        let error: any = null;
        try {
          const res = await client.from('services').upsert(snap, { onConflict: 'id' });
          error = res.error;
        } catch (fetchErr: any) {
          error = { message: fetchErr?.message || 'Network error', isNetwork: true };
        }
        if (!error) {
          lastError = null;
          break;
        }

        lastError = error;
        const errMsg = String(error.message || '');

        if (
          error.isNetwork ||
          errMsg.includes('Failed to fetch') ||
          errMsg.includes('NetworkError') ||
          errMsg.includes('timeout') ||
          errMsg.includes('502') ||
          errMsg.includes('503') ||
          errMsg.includes('504')
        ) {
          if (networkRetries < 3) {
            networkRetries++;
            await new Promise(res => setTimeout(res, 400 * networkRetries));
            continue;
          }
          break;
        }

        // Foreign key fallback for branch_id / category_id
        if (error.code === '23503' || errMsg.includes('foreign key')) {
          if (snap.branch_id && (errMsg.includes('branch_id') || error.details?.includes('branches'))) {
            snap.branch_id = null;
            continue;
          }
          if (snap.category_id && (errMsg.includes('category_id') || error.details?.includes('categories'))) {
            snap.category_id = null;
            continue;
          }
        }

        // Automatically strip any unknown schema column and retry
        const missingColMatch = errMsg.match(/Could not find the '([^']+)' column of '([^']+)'/i)
          || errMsg.match(/column "([^"]+)" of relation "([^"]+)" does not exist/i);
        if (missingColMatch && snap[missingColMatch[1]] !== undefined) {
          delete snap[missingColMatch[1]];
          continue;
        }

        break;
      }

      if (lastError) {
        console.error('DB.saveService final error:', lastError.message);
        return null;
      }
      return s;
    } catch (e) { console.error('DB.saveService exception:', e); return null; }
  },
  async saveServices(list: any[], salonId?: string) {
    if (!list || !list.length) return true;
    const client = sb();
    if (!client) return false;
    let allOk = true;
    const chunkSize = 50;
    for (let i = 0; i < list.length; i += chunkSize) {
      const chunk = list.slice(i, i + chunkSize);
      const rows = chunk.map(s => this.buildServiceRow(s, salonId));
      try {
        const { error } = await client.from('services').upsert(rows, { onConflict: 'id' });
        if (error) {
          console.warn('Batch saveServices error, falling back to sequential:', error.message);
          for (const s of chunk) {
            const res = await this.saveService(s, salonId);
            if (!res) allOk = false;
          }
        }
      } catch (err) {
        console.warn('Batch saveServices exception, falling back to sequential:', err);
        for (const s of chunk) {
          const res = await this.saveService(s, salonId);
          if (!res) allOk = false;
        }
      }
    }
    return allOk;
  },

  // ---- نظام إدارة ومراقبة المساحات التخزينية للفروع في Supabase Storage ----

  /**
   * فحص كوتة التخزين المخصصة للفرع
   */
  async checkBranchStorageQuota(
    salonId?: string, 
    branchId?: string, 
    newFileSizeBytes: number = 0
  ): Promise<{ allowed: boolean; currentUsedBytes: number; limitMb: number; message?: string }> {
    const defaultLimitMb = 50;
    try {
      const client = sb();
      if (!client) {
        return { allowed: true, currentUsedBytes: 0, limitMb: defaultLimitMb };
      }

      let targetBranch: any = null;
      if (branchId) {
        const { data } = await client.from('branches').select('id, settings').eq('id', branchId).maybeSingle();
        targetBranch = data;
      }
      if (!targetBranch && salonId) {
        const validSalonId = toSalonUUID(salonId);
        const { data } = await client.from('branches').select('id, settings').eq('salon_id', validSalonId).limit(1).maybeSingle();
        targetBranch = data;
      }

      const st = (typeof targetBranch?.settings === 'object' && targetBranch?.settings) ? targetBranch.settings : {};
      const limitMb = Number(st.storageLimitMb ?? defaultLimitMb);
      const currentUsedBytes = Number(st.usedStorageBytes ?? 0);
      const limitBytes = limitMb * 1024 * 1024;

      if ((currentUsedBytes + newFileSizeBytes) > limitBytes) {
        const usedMb = (currentUsedBytes / (1024 * 1024)).toFixed(2);
        return {
          allowed: false,
          currentUsedBytes,
          limitMb,
          message: `تم استنفاذ المساحة التخزينية المخصصة لهذا الفرع (${limitMb} MB). المساحة الحالية المستخدمة: ${usedMb} MB. تم إيقاف رفع الصور لهذا الفرع لتجنب تجاوز الحد المسموح. يمكنك زيادة المساحة التخزينية للفرع من شاشة الإعدادات.`
        };
      }

      return { allowed: true, currentUsedBytes, limitMb };
    } catch (e) {
      console.warn('DB.checkBranchStorageQuota exception:', e);
      return { allowed: true, currentUsedBytes: 0, limitMb: defaultLimitMb };
    }
  },

  /**
   * تحديث المساحة المستخدمة للفرع في Supabase وقائمة التخزين المحلي
   */
  async updateBranchStorageUsage(salonId?: string, branchId?: string, deltaBytes: number = 0): Promise<void> {
    if (!deltaBytes) return;
    try {
      const client = sb();
      if (!client) return;

      let targetBranchId = branchId;
      if (!targetBranchId && salonId) {
        const validSalonId = toSalonUUID(salonId);
        const { data } = await client.from('branches').select('id').eq('salon_id', validSalonId).limit(1).maybeSingle();
        targetBranchId = data?.id;
      }
      if (!targetBranchId) return;

      const { data: bData } = await client.from('branches').select('id, settings').eq('id', targetBranchId).maybeSingle();
      if (!bData) return;

      const currentSettings = (typeof bData.settings === 'object' && bData.settings) ? bData.settings : {};
      const currentBytes = Number(currentSettings.usedStorageBytes ?? 0);
      const newBytes = Math.max(0, currentBytes + deltaBytes);

      const updatedSettings = {
        ...currentSettings,
        usedStorageBytes: newBytes
      };

      await client.from('branches').update({ settings: updatedSettings, updated_at: new Date().toISOString() }).eq('id', targetBranchId);

      // تحديث فروع التخزين المحلي فورياً لتحديث الواجهة تلقائياً
      try {
        const stored = localStorage.getItem('smartcut_saas_branches');
        if (stored) {
          const list: any[] = JSON.parse(stored);
          const updated = list.map(b => b.id === targetBranchId ? { ...b, usedStorageBytes: newBytes, settings: updatedSettings } : b);
          localStorage.setItem('smartcut_saas_branches', JSON.stringify(updated));
        }
      } catch {}
    } catch (e) {
      console.warn('DB.updateBranchStorageUsage error:', e);
    }
  },

  /**
   * مزامنة وإعادة احتساب المساحة التخزينية الفعلية للفرع بمطابقة مجلدات Supabase Storage
   */
  async syncBranchStorageUsage(salonId: string, branchId: string): Promise<number> {
    try {
      const client = sb();
      if (!client || !salonId || !branchId) return 0;

      const cleanSalonId = salonId.replace(/[^a-zA-Z0-9_-]/g, '_');
      const cleanBranchId = branchId.replace(/[^a-zA-Z0-9_-]/g, '_');
      const categories = ['services', 'employees', 'clients'];
      let totalBytes = 0;

      for (const cat of categories) {
        const prefix = `salons/${cleanSalonId}/branches/${cleanBranchId}/${cat}`;
        try {
          const { data: files } = await client.storage.from('services').list(prefix, { limit: 1000 });
          if (files && Array.isArray(files)) {
            for (const f of files) {
              if (f.metadata?.size) {
                totalBytes += Number(f.metadata.size);
              }
            }
          }
        } catch {}
      }

      // حفظ الإجمالي الدقيق في الفرع
      const { data: bData } = await client.from('branches').select('id, settings').eq('id', branchId).maybeSingle();
      if (bData) {
        const currentSettings = (typeof bData.settings === 'object' && bData.settings) ? bData.settings : {};
        const updatedSettings = { ...currentSettings, usedStorageBytes: totalBytes };
        await client.from('branches').update({ settings: updatedSettings, updated_at: new Date().toISOString() }).eq('id', branchId);
      }

      return totalBytes;
    } catch (e) {
      console.warn('DB.syncBranchStorageUsage error:', e);
      return 0;
    }
  },

  /**
   * رفع صورة مخصصة لفرع وصالون محددين مع العزل التام للمجلدات والتحقق من الكوتة
   */
  async uploadBranchImage(options: {
    fileOrBlob: File | Blob | string;
    salonId?: string;
    branchId?: string;
    category: 'services' | 'employees' | 'clients';
    identifier?: string;
    subType?: string;
    oldImageUrl?: string;
  }): Promise<{ url: string; error?: string }> {
    const { fileOrBlob, category, identifier, subType, oldImageUrl } = options;
    const client = sb();
    if (!client) {
      return { url: typeof fileOrBlob === 'string' ? fileOrBlob : '' };
    }

    const salonId = options.salonId || localStorage.getItem('smartcut_active_salon_id') || 'default_salon';
    const branchId = options.branchId || localStorage.getItem('smartcut_active_branch_id') || 'main_branch';

    try {
      await ensureStorageBucket('services');

      let blob: Blob;
      let fileExt = 'webp';

      if (typeof fileOrBlob === 'string') {
        if (!fileOrBlob.startsWith('data:')) {
          return { url: fileOrBlob };
        }
        blob = dataUrlToBlob(fileOrBlob);
        fileExt = fileOrBlob.includes('image/webp') ? 'webp' : 'jpg';
      } else {
        blob = fileOrBlob;
        if (fileOrBlob.type.includes('webp')) fileExt = 'webp';
        else if (fileOrBlob.type.includes('png')) fileExt = 'png';
        else fileExt = 'jpg';
      }

      // 1. فحص كوتة التخزين المخصصة للفرع
      const quota = await DB.checkBranchStorageQuota(salonId, branchId, blob.size);
      if (!quota.allowed) {
        return { url: '', error: quota.message };
      }

      // 2. حذف الصورة القديمة وتخفيض حجمها من المساحة المستهلكة
      if (oldImageUrl) {
        await DB.deleteBranchImage(oldImageUrl, salonId, branchId);
      }

      // 3. مسار المجلد المنعزل بدقة: salons/{salon_id}/branches/{branch_id}/{category}/{filename}
      const cleanSalonId = salonId.replace(/[^a-zA-Z0-9_-]/g, '_');
      const cleanBranchId = branchId.replace(/[^a-zA-Z0-9_-]/g, '_');
      const cleanId = (identifier || 'img').replace(/[^a-zA-Z0-9_-]/g, '_');
      const subTypePrefix = subType ? `${subType}_` : '';
      const fileName = `${cleanId}_${subTypePrefix}${Date.now()}.${fileExt}`;
      const filePath = `salons/${cleanSalonId}/branches/${cleanBranchId}/${category}/${fileName}`;

      // 4. رفع الملف إلى Supabase Storage
      const { error: uploadErr } = await client.storage.from('services').upload(filePath, blob, {
        contentType: blob.type || `image/${fileExt}`,
        cacheControl: '3600',
        upsert: true
      });

      if (uploadErr) {
        console.error('DB.uploadBranchImage error:', uploadErr.message);
        return { url: typeof fileOrBlob === 'string' ? fileOrBlob : '', error: uploadErr.message };
      }

      // 5. استخراج الرابط العام
      const { data: publicUrlData } = client.storage.from('services').getPublicUrl(filePath);
      const publicUrl = publicUrlData?.publicUrl || '';

      // 6. زيادة المساحة المستهلكة للفرع
      await DB.updateBranchStorageUsage(salonId, branchId, blob.size);

      return { url: publicUrl };
    } catch (err: any) {
      console.error('DB.uploadBranchImage exception:', err);
      return { url: typeof fileOrBlob === 'string' ? fileOrBlob : '', error: err?.message || 'خطأ أثناء رفع الصورة' };
    }
  },

  /**
   * حذف صورة فرع من Storage وتحديث المساحة المستهلكة
   */
  async deleteBranchImage(imageUrl?: string, salonId?: string, branchId?: string): Promise<boolean> {
    if (!imageUrl || typeof imageUrl !== 'string') return true;
    const client = sb();
    if (!client) return false;

    try {
      let filePath = imageUrl;
      if (imageUrl.includes('/storage/v1/object/public/services/')) {
        filePath = imageUrl.split('/storage/v1/object/public/services/')[1];
      } else if (imageUrl.includes('/services/')) {
        filePath = imageUrl.split('/services/')[1];
      } else if (imageUrl.startsWith('http')) {
        const parts = imageUrl.split('/');
        filePath = parts.slice(-5).join('/');
      }

      if (filePath && !filePath.startsWith('data:')) {
        const cleanPath = filePath.split('?')[0];
        await client.storage.from('services').remove([cleanPath]);
        // تخفيض متوسط الحجم المقدر في حالة عدم معرفة الحجم الفعلي
        await DB.updateBranchStorageUsage(salonId, branchId, -40000);
        return true;
      }
      return true;
    } catch (e) {
      console.warn('DB.deleteBranchImage exception:', e);
      return false;
    }
  },

  // ---- دوال استدعاء مخصصة لكل نوع صورة ----

  async uploadServiceImage(
    fileOrBlob: File | Blob | string, 
    serviceId: string, 
    oldImageUrl?: string,
    salonId?: string,
    branchId?: string
  ): Promise<string> {
    const res = await DB.uploadBranchImage({
      fileOrBlob,
      salonId,
      branchId,
      category: 'services',
      identifier: serviceId,
      oldImageUrl
    });
    if (res.error) {
      alert(res.error);
      return typeof fileOrBlob === 'string' ? fileOrBlob : '';
    }
    return res.url;
  },

  async uploadEmployeeImage(
    fileOrBlob: File | Blob | string,
    employeeId: string,
    oldImageUrl?: string,
    salonId?: string,
    branchId?: string
  ): Promise<{ url: string; error?: string }> {
    return await DB.uploadBranchImage({
      fileOrBlob,
      salonId,
      branchId,
      category: 'employees',
      identifier: employeeId,
      oldImageUrl
    });
  },

  async uploadEmployeeIdCardImage(
    fileOrBlob: File | Blob | string,
    employeeId: string,
    oldImageUrl?: string,
    salonId?: string,
    branchId?: string
  ): Promise<{ url: string; error?: string }> {
    return await DB.uploadBranchImage({
      fileOrBlob,
      salonId,
      branchId,
      category: 'employees',
      identifier: `${employeeId}_id_card`,
      oldImageUrl
    });
  },

  async uploadClientPhoto(
    fileOrBlob: File | Blob | string,
    clientOrInvoiceId: string,
    type: 'before' | 'after',
    salonId?: string,
    branchId?: string,
    oldImageUrl?: string
  ): Promise<{ url: string; error?: string }> {
    return await DB.uploadBranchImage({
      fileOrBlob,
      salonId,
      branchId,
      category: 'clients',
      identifier: clientOrInvoiceId,
      subType: type,
      oldImageUrl
    });
  },

  /**
   * رفع صورة مرجعية من العميل أثناء الحجز الأونلاين إلى باكت مخصص (booking-photos)
   * مع التحقق من نوع الملف وحجمه الأصلي (≤ 5MB) وضغطه تلقائياً إلى ≤ 500KB (أبعاد قصوى 1200x1200)
   */
  async uploadClientBookingPhoto(params: {
    file: File;
    salonId?: string;
    branchId?: string;
    oldImageUrl?: string;
  }): Promise<{ url: string; sizeBytes?: number; bucket?: string; error?: string }> {
    const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    const MAX_RAW_BYTES = 5 * 1024 * 1024; // 5 MB max raw input
    const MAX_UPLOAD_BYTES = 512 * 1024; // 500 KB max compressed upload
    const DEDICATED_BUCKET = 'booking-photos';

    const { file, oldImageUrl } = params;
    const salonId = params.salonId || activeSalonId() || 'default';
    const branchId = params.branchId || 'main';

    if (!file) {
      return { url: '', error: 'لم يتم اختيار أي ملف' };
    }
    if (!ALLOWED_MIME_TYPES.includes(file.type.toLowerCase())) {
      return { url: '', error: 'نوع الملف غير مدعوم. يُسمح فقط بصور JPG أو PNG أو WebP.' };
    }
    if (file.size > MAX_RAW_BYTES) {
      return { url: '', error: 'حجم الصورة كبير جداً. الحد الأقصى المسموح به هو 5 ميجابايت.' };
    }

    const client = sb();
    if (!client) {
      return { url: '', error: 'تعذر الاتصال بخدمة التخزين السحابي حالياً.' };
    }

    try {
      // 1. Compress & resize image client-side to guarantee <= 500 KB
      const compressedBlob: Blob = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('فشل قراءة ملف الصورة'));
        reader.onload = (e) => {
          const img = new Image();
          img.onerror = () => reject(new Error('الملف المختار ليس صورة صالحة'));
          img.onload = () => {
            const maxDim = 1200;
            let width = img.width;
            let height = img.height;
            if (width > maxDim || height > maxDim) {
              if (width > height) {
                height = Math.round((height * maxDim) / width);
                width = maxDim;
              } else {
                width = Math.round((width * maxDim) / height);
                height = maxDim;
              }
            }
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, width);
            canvas.height = Math.max(1, height);
            const ctx = canvas.getContext('2d');
            if (!ctx) {
              reject(new Error('تعذر معالجة الصورة في المتصفح'));
              return;
            }
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(img, 0, 0, width, height);

            const tryEncode = (quality: number) => {
              canvas.toBlob(
                (blob) => {
                  if (!blob) {
                    reject(new Error('فشل ضغط الصورة'));
                    return;
                  }
                  if (blob.size > MAX_UPLOAD_BYTES && quality > 0.45) {
                    tryEncode(Number((quality - 0.12).toFixed(2)));
                  } else {
                    resolve(blob);
                  }
                },
                'image/jpeg',
                quality
              );
            };
            tryEncode(0.82);
          };
          img.src = e.target?.result as string;
        };
        reader.readAsDataURL(file);
      });

      if (compressedBlob.size > 1024 * 1024) {
        return { url: '', error: 'تعذر ضغط الصورة للحد المسموح به (1 ميجابايت). يرجى اختيار صورة أصغر.' };
      }

      // 2. Delete previous custom upload if replacing
      if (oldImageUrl) {
        await DB.deleteClientBookingPhoto(oldImageUrl);
      }

      const cleanSalonId = salonId.replace(/[^a-zA-Z0-9_-]/g, '_');
      const cleanBranchId = branchId.replace(/[^a-zA-Z0-9_-]/g, '_');
      const rand = Math.random().toString(36).slice(2, 8);
      const fileName = `client_${Date.now()}_${rand}.jpg`;
      const filePath = `salons/${cleanSalonId}/branches/${cleanBranchId}/${fileName}`;

      // 3. Upload to dedicated 'booking-photos' bucket
      let targetBucket = DEDICATED_BUCKET;
      let targetPath = filePath;
      let { error: uploadErr } = await client.storage.from(targetBucket).upload(targetPath, compressedBlob, {
        contentType: 'image/jpeg',
        cacheControl: '3600',
        upsert: false
      });

      // If bucket wasn't provisioned yet, try creating it once, then fallback to services/booking-photos
      if (uploadErr && /bucket.*not.*found|not found|404/i.test(uploadErr.message || '')) {
        await ensureStorageBucket(DEDICATED_BUCKET);
        const retry = await client.storage.from(targetBucket).upload(targetPath, compressedBlob, {
          contentType: 'image/jpeg',
          cacheControl: '3600',
          upsert: false
        });
        uploadErr = retry.error;
        if (uploadErr) {
          targetBucket = 'services';
          targetPath = `salons/${cleanSalonId}/branches/${cleanBranchId}/booking-photos/${fileName}`;
          const fb = await client.storage.from(targetBucket).upload(targetPath, compressedBlob, {
            contentType: 'image/jpeg',
            cacheControl: '3600',
            upsert: false
          });
          uploadErr = fb.error;
        }
      }

      if (uploadErr) {
        console.error('DB.uploadClientBookingPhoto error:', uploadErr.message);
        return { url: '', error: `تعذر رفع الصورة: ${uploadErr.message}` };
      }

      const { data: publicUrlData } = client.storage.from(targetBucket).getPublicUrl(targetPath);
      return {
        url: publicUrlData?.publicUrl || '',
        sizeBytes: compressedBlob.size,
        bucket: targetBucket
      };
    } catch (err: any) {
      console.error('DB.uploadClientBookingPhoto exception:', err);
      return { url: '', error: err?.message || 'حدث خطأ أثناء معالجة أو رفع الصورة' };
    }
  },

  /**
   * حذف صورة حجز عميل من باكت booking-photos (أو services fallback) عند الإلغاء أو الاستبدال
   */
  async deleteClientBookingPhoto(imageUrl?: string): Promise<boolean> {
    if (!imageUrl || typeof imageUrl !== 'string' || imageUrl.startsWith('data:')) return true;
    const client = sb();
    if (!client) return false;
    try {
      const markerDedicated = '/storage/v1/object/public/booking-photos/';
      const markerFallback = '/storage/v1/object/public/services/';
      if (imageUrl.includes(markerDedicated)) {
        const cleanPath = imageUrl.split(markerDedicated)[1].split('?')[0];
        if (cleanPath) await client.storage.from('booking-photos').remove([cleanPath]);
      } else if (imageUrl.includes(markerFallback) && imageUrl.includes('/booking-photos/')) {
        const cleanPath = imageUrl.split(markerFallback)[1].split('?')[0];
        if (cleanPath) await client.storage.from('services').remove([cleanPath]);
      }
      return true;
    } catch {
      return false;
    }
  },

  async deleteServiceImage(imageUrl?: string, salonId?: string, branchId?: string): Promise<boolean> {
    return await DB.deleteBranchImage(imageUrl, salonId, branchId);
  },

  async deleteService(serviceId: string, imageUrl?: string): Promise<boolean> {
    if (imageUrl) {
      await DB.deleteServiceImage(imageUrl);
    }
    return DB.remove('services', serviceId);
  },

  // ---- التصنيفات ----
  async fetchCategories(salonId?: string) { return DB.fetchAll<any>('categories', undefined, salonId); },
  async saveCategory(c: any, salonId?: string) {
    const client = sb(); if (!client || !c) return null;
    const validSalonId = toSalonUUID(salonId || c.salonId || getSalonId());
    const { error } = await client.from('categories').upsert(
      { id: c.id, salon_id: validSalonId, name: c.name, icon: c.icon || 'Scissors', type: c.type || 'service' },
      { onConflict: 'id' }
    );
    if (error) console.error('DB.saveCategory error:', error.message);
    return error ? null : c;
  },
  async deleteCategory(id: string) { return DB.remove('categories', id); },
  async saveCategories(list: any[], salonId?: string) {
    if (!list || !list.length) return true;
    const client = sb();
    if (!client) return false;
    const validSalonId = toSalonUUID(salonId || getSalonId());
    const chunkSize = 50;
    for (let i = 0; i < list.length; i += chunkSize) {
      const chunk = list.slice(i, i + chunkSize);
      const rows = chunk.map(c => ({
        id: c.id,
        salon_id: toSalonUUID(c.salonId || validSalonId),
        name: c.name,
        icon: c.icon || 'Scissors',
        type: c.type || 'service'
      }));
      try {
        const { error } = await client.from('categories').upsert(rows, { onConflict: 'id' });
        if (error) {
          console.warn('Batch saveCategories error, falling back to sequential:', error.message);
          for (const c of chunk) await this.saveCategory(c, salonId);
        }
      } catch (err) {
        console.warn('Batch saveCategories exception, falling back to sequential:', err);
        for (const c of chunk) await this.saveCategory(c, salonId);
      }
    }
    return true;
  },

  // ---- المنتجات ----
  async fetchProducts(salonId?: string) { return DB.fetchAll<any>('products', undefined, salonId); },
  async saveProduct(p: any, salonId?: string) {
    const client = sb(); if (!client || !p) return null;
    const validSalonId = toSalonUUID(salonId || p.salonId || getSalonId());
    const validBranchId = toBranchUUID(p.branchId);
    const catId = (p.categoryId && p.categoryId !== 'all') 
      ? p.categoryId 
      : (p.category_id && p.category_id !== 'all') 
        ? p.category_id 
        : null;
    const snap: any = {
      id: p.id, salon_id: validSalonId, branch_id: validBranchId,
      category_id: catId, name: p.name,
      supplier_id: p.supplierId || p.supplier_id || null,
      retail_price: p.retailPrice ?? p.sellPrice ?? p.price ?? 0,
      sell_price: p.sellPrice ?? p.retailPrice ?? p.price ?? 0, cost_price: p.costPrice ?? 0,
      min_stock_alert: p.minStockAlert ?? p.reorderLimit ?? 5,
      reorder_limit: p.reorderLimit ?? p.minStockAlert ?? 5, opening_stock: p.openingStock ?? 0,
      current_stock: p.currentStock ?? 0, commission: p.commission ?? 0,
      barcode: p.barcode || null, is_active: p.isActive !== false,
      product_type: p.productType || 'for_sale'
    };
    if (p.branchStocks && Object.keys(p.branchStocks).length > 0) {
      snap.branch_stocks = p.branchStocks;
    }
    if (p.branchReorderLimits && Object.keys(p.branchReorderLimits).length > 0) {
      snap.branch_reorder_limits = p.branchReorderLimits;
    }
    let { error } = await client.from('products').upsert(snap, { onConflict: 'id' });
    if (error && (error.message?.includes('branch_stocks') || error.message?.includes('branch_reorder_limits'))) {
      delete snap.branch_stocks;
      delete snap.branch_reorder_limits;
      const retry = await client.from('products').upsert(snap, { onConflict: 'id' });
      error = retry.error;
    }
    if (error && (error.code === '23503' || error.message?.includes('category_id') || error.details?.includes('categories'))) {
      snap.category_id = null;
      const retry = await client.from('products').upsert(snap, { onConflict: 'id' });
      error = retry.error;
    }
    if (error && (error.code === '23503' || error.message?.includes('supplier_id') || error.details?.includes('suppliers'))) {
      snap.supplier_id = null;
      const retry = await client.from('products').upsert(snap, { onConflict: 'id' });
      error = retry.error;
    }
    if (error) { console.error('DB.saveProduct error:', error.message); return null; }
    return p;
  },
  async deleteProduct(id: string) { return DB.remove('products', id); },
  async saveProducts(list: any[], salonId?: string) {
    if (!list || !list.length) return true;
    const client = sb();
    if (!client) return false;
    const validSalonId = toSalonUUID(salonId || getSalonId());
    const chunkSize = 50;
    for (let i = 0; i < list.length; i += chunkSize) {
      const chunk = list.slice(i, i + chunkSize);
      const rows = chunk.map(p => {
        const catId = (p.categoryId && p.categoryId !== 'all') 
          ? p.categoryId 
          : (p.category_id && p.category_id !== 'all') 
            ? p.category_id 
            : null;
        const snap: any = {
          id: p.id,
          salon_id: toSalonUUID(p.salonId || validSalonId),
          branch_id: toBranchUUID(p.branchId),
          category_id: catId,
          name: p.name,
          supplier_id: p.supplierId || p.supplier_id || null,
          retail_price: p.retailPrice ?? p.sellPrice ?? p.price ?? 0,
          sell_price: p.sellPrice ?? p.retailPrice ?? p.price ?? 0,
          cost_price: p.costPrice ?? 0,
          min_stock_alert: p.minStockAlert ?? p.reorderLimit ?? 5,
          reorder_limit: p.reorderLimit ?? p.minStockAlert ?? 5,
          opening_stock: p.openingStock ?? 0,
          current_stock: p.currentStock ?? 0,
          commission: p.commission ?? 0,
          barcode: p.barcode || null,
          is_active: p.isActive !== false,
          product_type: p.productType || 'for_sale'
        };
        if (p.branchStocks && Object.keys(p.branchStocks).length > 0) {
          snap.branch_stocks = p.branchStocks;
        }
        if (p.branchReorderLimits && Object.keys(p.branchReorderLimits).length > 0) {
          snap.branch_reorder_limits = p.branchReorderLimits;
        }
        return snap;
      });
      try {
        const { error } = await client.from('products').upsert(rows, { onConflict: 'id' });
        if (error) {
          console.warn('Batch saveProducts error, falling back to sequential:', error.message);
          for (const p of chunk) await this.saveProduct(p, salonId);
        }
      } catch (err) {
        console.warn('Batch saveProducts exception, falling back to sequential:', err);
        for (const p of chunk) await this.saveProduct(p, salonId);
      }
    }
    return true;
  },

  // ---- الموردون ----
  async fetchSuppliers(salonId?: string) { return DB.fetchAll<any>('suppliers', undefined, salonId); },
  async saveSupplier(s: any, salonId?: string) {
    const client = sb(); if (!client || !s) return null;
    const validSalonId = toSalonUUID(salonId || s.salonId || getSalonId());
    const { error } = await client.from('suppliers').upsert({
      id: s.id, salon_id: validSalonId, name: s.name, phone: s.phone,
      email: s.email || null, address: s.address || null, current_balance: s.currentBalance ?? 0
    }, { onConflict: 'id' });
    if (error) { console.error('DB.saveSupplier error:', error.message); return null; }
    return s;
  },
  async deleteSupplier(id: string) { return DB.remove('suppliers', id); },

  // ---- فواتير الشراء ----
  async fetchPurchaseInvoices(salonId?: string) {
    const list = await DB.fetchAll<any>('purchase_invoices', undefined, salonId);
    return (list || []).map(p => ({ ...p, date: ensureLocalDateTimeStr(p.date || p.created_at) }));
  },
  async savePurchaseInvoice(p: any, salonId?: string) {
    const client = sb(); if (!client || !p) return null;
    const validSalonId = toSalonUUID(salonId || p.salonId || getSalonId());
    const validBranchId = toBranchUUID(p.branchId);
    const snap: any = {
      id: p.id,
      salon_id: validSalonId,
      branch_id: validBranchId,
      supplier_id: p.supplierId || null,
      date: ensureLocalDateTimeStr(p.date),
      subtotal: p.subtotal ?? 0,
      discount: p.discount ?? 0,
      total: p.total ?? 0,
      paid: p.paid ?? 0,
      remaining: p.remaining ?? 0,
      treasury_id: p.treasuryId || null,
      payment_method: p.paymentMethod || p.payment_method || 'cash',
      status: p.status || (p.isDraft ? 'draft' : 'completed'),
      notes: p.notes || null,
      items: p.items || []
    };
    let { error } = await client.from('purchase_invoices').upsert(snap, { onConflict: 'id' });
    if (error && (error.message?.includes('payment_method') || error.message?.includes('schema cache'))) {
      delete snap.payment_method;
      const retry = await client.from('purchase_invoices').upsert(snap, { onConflict: 'id' });
      error = retry.error;
    }
    if (error && (error.message?.includes('status') || error.message?.includes('column'))) {
      delete snap.status;
      const retry = await client.from('purchase_invoices').upsert(snap, { onConflict: 'id' });
      error = retry.error;
    }
    if (error) { console.error('DB.savePurchaseInvoice error:', error.message); return null; }
    return p;
  },
  async deletePurchaseInvoice(id: string) { return DB.remove('purchase_invoices', id); },

  // ---- مدفوعات الموردين ----
  async fetchSupplierPayments(salonId?: string) {
    const list = await DB.fetchAll<any>('supplier_payments', undefined, salonId);
    return (list || []).map(sp => ({ ...sp, date: ensureLocalDateTimeStr(sp.date || sp.created_at) }));
  },
  async saveSupplierPayment(sp: any, salonId?: string) {
    const client = sb(); if (!client || !sp) return null;
    const validSalonId = toSalonUUID(salonId || sp.salonId || getSalonId());
    const validBranchId = toBranchUUID(sp.branchId);
    const { error } = await client.from('supplier_payments').upsert({
      id: sp.id, salon_id: validSalonId, branch_id: validBranchId,
      supplier_id: sp.supplierId, date: ensureLocalDateTimeStr(sp.date), amount: sp.amount ?? 0,
      treasury_id: sp.treasuryId, notes: sp.notes || null
    }, { onConflict: 'id' });
    if (error) { console.error('DB.saveSupplierPayment error:', error.message); return null; }
    return sp;
  },
  async deleteSupplierPayment(id: string) { return DB.remove('supplier_payments', id); },

  // ---- الجرد ----
  async fetchInventoryCounts(salonId?: string) { return DB.fetchAll<any>('inventory_counts', undefined, salonId); },
  async saveInventoryCount(ic: any, salonId?: string) {
    const client = sb(); if (!client || !ic) return null;
    const validSalonId = toSalonUUID(salonId || ic.salonId || getSalonId());
    const validBranchId = toBranchUUID(ic.branchId);
    const { error } = await client.from('inventory_counts').upsert({
      id: ic.id, salon_id: validSalonId, branch_id: validBranchId,
      date: ic.date, notes: ic.notes || null, items: ic.items || []
    }, { onConflict: 'id' });
    if (error) { console.error('DB.saveInventoryCount error:', error.message); return null; }
    return ic;
  },

  // ---- حركات المخزون ----
  async fetchItemMovements(salonId?: string) { return DB.fetchAll<any>('item_movements', undefined, salonId); },
  async deleteItemMovementsByReferenceId(referenceId: string) {
    const client = sb(); if (!client || !referenceId) return false;
    try {
      const { error } = await client.from('item_movements').delete().eq('reference_id', referenceId);
      if (error) { console.error('DB.deleteItemMovementsByReferenceId:', error.message); return false; }
      return true;
    } catch (e) { console.error('DB.deleteItemMovementsByReferenceId exception:', e); return false; }
  },
  async saveItemMovement(im: any, salonId?: string) {
    const client = sb(); if (!client || !im) return null;
    const validSalonId = toSalonUUID(salonId || im.salonId || getSalonId());
    const validBranchId = toBranchUUID(im.branchId);
    const { error } = await client.from('item_movements').upsert({
      id: im.id, salon_id: validSalonId, branch_id: validBranchId,
      product_id: im.productId, date: im.date, type: im.type,
      reference_id: im.referenceId || null, quantity_in: im.quantityIn ?? 0,
      quantity_out: im.quantityOut ?? 0, balance_after: im.balanceAfter ?? 0,
      notes: im.notes || null
    }, { onConflict: 'id' });
    if (error) { console.error('DB.saveItemMovement:', error.message); return null; }
    return im;
  },

  // ---- الشكاوى ----
  async fetchComplaints(salonId?: string) { return DB.fetchAll<any>('customer_complaints', undefined, salonId); },
  async saveComplaint(c: any, salonId?: string) {
    const client = sb(); if (!client) return null;
    const validSalonId = toSalonUUID(salonId || c.salonId || getSalonId());
    const { error } = await client.from('customer_complaints').upsert({
      id: c.id, salon_id: validSalonId, branch_id: c.branchId || null,
      client_phone: c.clientPhone, client_name: c.clientName, client_id: c.clientId || null,
      invoice_id: c.invoiceId || null, invoice_date: c.invoiceDate || null,
      invoice_total: c.invoiceTotal || null, employee_id: c.employeeId || null,
      employee_name: c.employeeName || null, category: c.category || 'service_quality',
      subject: c.subject || c.category || 'شكوى عميل',
      description: c.description, before_photo_url: c.beforePhotoUrl || null,
      after_photo_url: c.afterPhotoUrl || null, status: c.status || 'open',
      priority: c.priority || 'medium', actions: c.actions || [],
      resolution: c.resolution || null, resolved_at: c.resolvedAt || null,
      resolved_by: c.resolvedBy || null, is_remedy_provided: c.isRemedyProvided || false,
      remedy_invoice_id: c.remedyInvoiceId || null,
      updated_at: new Date().toISOString()
    }, { onConflict: 'id' });
    if (error) { console.error('DB.saveComplaint error:', error.message); return null; }
    return c;
  },

  // ---- حذف فاتورة ومعاملاتها المالية المرتبطة نهائياً من قاعدة البيانات ----
  async deleteInvoice(invoiceId: string, invoiceNumber?: string, salonId?: string) {
    if (!invoiceId) return false;
    this.deletedInvoiceIds.add(invoiceId);
    const cleanId = invoiceId.replace(/^TRX-+/i, '').replace(/^INV-+/i, '').replace(/-\d+$/, '').trim();
    if (cleanId) this.deletedInvoiceIds.add(cleanId);
    if (invoiceNumber) this.deletedInvoiceIds.add(invoiceNumber);

    // Notify any active listener/component immediately
    if (typeof window !== 'undefined') {
      try {
        window.dispatchEvent(new CustomEvent('smartcut:invoice-deleted', { detail: { invoiceId, invoiceNumber } }));
      } catch (e) {}
    }

    // 1. Immediately clean up all linked transactions in localStorage and DB
    await this.deleteTransactionsByInvoiceId(invoiceId, invoiceNumber, salonId);

    const client = sb();

    // 1. Immediately clean up all local caches so offline / startup will never resurrect it
    try {
      const cached = localStorage.getItem('smartcut_invoices_cache');
      if (cached) {
        const list = JSON.parse(cached);
        if (Array.isArray(list)) {
          localStorage.setItem('smartcut_invoices_cache', JSON.stringify(list.filter((i: any) => i.id !== invoiceId)));
        }
      }
    } catch (e) {}

    try {
      const cached = localStorage.getItem('smartcut_invoices');
      if (cached) {
        const list = JSON.parse(cached);
        if (Array.isArray(list)) {
          localStorage.setItem('smartcut_invoices', JSON.stringify(list.filter((i: any) => i.id !== invoiceId)));
        }
      }
    } catch (e) {}

    try {
      const held = localStorage.getItem('smartcut_held_invoices');
      if (held) {
        const list = JSON.parse(held);
        if (Array.isArray(list)) {
          localStorage.setItem('smartcut_held_invoices', JSON.stringify(list.filter((h: any) => h.id !== invoiceId && h.invoiceId !== invoiceId)));
        }
      }
    } catch (e) {}

    if (!client) return true;

    try {
      // 2. Delete all transactions linked to this invoice from DB (by invoice_id, description, or id)
      await client.from('transactions').delete().eq('invoice_id', invoiceId);
      await client.from('transactions').delete().ilike('description', `%${invoiceId}%`);
      await client.from('transactions').delete().ilike('id', `%${invoiceId}%`);

      // 3. Cascade delete tips, promo usages, item movements, held invoices
      try { await client.from('tips').delete().eq('invoice_id', invoiceId); } catch (e) {}
      try { await client.from('promo_code_usages').delete().eq('invoice_id', invoiceId); } catch (e) {}
      try { await client.from('item_movements').delete().eq('reference_id', invoiceId); } catch (e) {}
      try { await client.from('held_invoices').delete().eq('id', invoiceId); } catch (e) {}

      // 4. Safely unlink any bookings connected to this invoice and revert to confirmed/unpaid
      try {
        await client.from('bookings').update({ invoice_id: null, is_paid: false, status: 'confirmed' }).eq('invoice_id', invoiceId);
      } catch (e) {}

      // 5. Safely unlink any complaints connected to this invoice
      try {
        await client.from('client_complaints').update({ related_invoice_id: null }).eq('related_invoice_id', invoiceId);
      } catch (e) {}

      // 6. Delete the invoice itself from DB
      const { error } = await client.from('invoices').delete().eq('id', invoiceId);
      if (error) {
        console.error('DB.deleteInvoice error from Supabase:', error.message);
        throw new Error(error.message);
      }

      // 7. Re-verify removal from local cache
      try {
        const cached = localStorage.getItem('smartcut_invoices_cache');
        if (cached) {
          const list = JSON.parse(cached);
          if (Array.isArray(list)) {
            localStorage.setItem('smartcut_invoices_cache', JSON.stringify(list.filter((i: any) => i.id !== invoiceId)));
          }
        }
      } catch (e) {}

      return true;
    } catch (e: any) {
      console.error('DB.deleteInvoice exception:', e);
      throw e;
    }
  },

  // ---- حذف معاملة مالية من قاعدة البيانات ----
  async deleteTransaction(transactionId: string) {
    const client = sb();
    if (!client) return false;
    try {
      const { error } = await client.from('transactions').delete().eq('id', transactionId);
      if (error) { console.error('DB.deleteTransaction error:', error.message); return false; }
      try {
        const stored = localStorage.getItem('smartcut_transactions');
        if (stored) {
          const list = JSON.parse(stored);
          const next = (list || []).filter((t: any) => t.id !== transactionId);
          localStorage.setItem('smartcut_transactions', JSON.stringify(next));
        }
      } catch (e) {}
      return true;
    } catch (e) { console.error('DB.deleteTransaction exception:', e); return false; }
  },

  async deleteTransactionsByIds(ids: string[]) {
    const client = sb();
    if (!client || !ids || ids.length === 0) return false;
    try {
      const validIds = ids.filter(Boolean);
      if (validIds.length === 0) return true;
      const { error } = await client.from('transactions').delete().in('id', validIds);
      if (error) console.warn('DB.deleteTransactionsByIds error:', error.message);
      try {
        const idSet = new Set(validIds);
        const stored = localStorage.getItem('smartcut_transactions');
        if (stored) {
          const list = JSON.parse(stored);
          const next = (list || []).filter((t: any) => !idSet.has(t.id));
          localStorage.setItem('smartcut_transactions', JSON.stringify(next));
        }
      } catch (e) {}
      return !error;
    } catch (e) {
      console.warn('DB.deleteTransactionsByIds exception:', e);
      return false;
    }
  },

  async deleteTransactionsByInvoiceId(
    invoiceId: string,
    invoiceNumber?: string,
    salonId?: string,
    options?: { markAsDeleted?: boolean }
  ) {
    if (!invoiceId) return false;
    const client = sb();
    const markAsDeleted = options?.markAsDeleted !== false;
    const cleanId = invoiceId.replace(/^TRX-+/i, '').replace(/^INV-+/i, '').replace(/-\d+$/, '').trim();
    const cleanNum = invoiceNumber ? invoiceNumber.replace(/^TRX-+/i, '').replace(/^INV-+/i, '').replace(/-\d+$/, '').trim() : '';

    // Register in deleted IDs ONLY when actually deleting/cancelling an invoice (NOT when editing!)
    if (markAsDeleted) {
      this.deletedInvoiceIds.add(invoiceId);
      if (cleanId) this.deletedInvoiceIds.add(cleanId);
      if (invoiceNumber) this.deletedInvoiceIds.add(invoiceNumber);
      if (cleanNum) this.deletedInvoiceIds.add(cleanNum);
    } else {
      this.deletedInvoiceIds.delete(invoiceId);
      if (cleanId) this.deletedInvoiceIds.delete(cleanId);
      if (invoiceNumber) this.deletedInvoiceIds.delete(invoiceNumber);
      if (cleanNum) this.deletedInvoiceIds.delete(cleanNum);
    }

    const removedIds: string[] = [];

    // 1. Immediately clean up local cache of transactions in localStorage
    try {
      const stored = localStorage.getItem('smartcut_transactions');
      if (stored) {
        const list = JSON.parse(stored);
        if (Array.isArray(list)) {
          const next = list.filter((t: any) => {
            const rawInv = t.invoiceId || t.invoice_id;
            const tDesc = t.description || '';
            const tId = t.id || '';
            const matches =
              (rawInv && (rawInv === invoiceId || rawInv === invoiceNumber || (cleanId && rawInv.includes(cleanId)))) ||
              (tId.includes(invoiceId) || (invoiceNumber && tId.includes(invoiceNumber)) || (cleanId && cleanId.length >= 4 && tId.includes(cleanId))) ||
              (tDesc.includes(invoiceId) || (invoiceNumber && tDesc.includes(invoiceNumber)) || (cleanId && cleanId.length >= 4 && tDesc.includes(cleanId)));
            if (matches) {
              if (t.id) removedIds.push(t.id);
              return false;
            }
            return true;
          });
          localStorage.setItem('smartcut_transactions', JSON.stringify(next));
        }
      }
    } catch (e) {}

    if (!client) return true;

    try {
      const validSalonId = salonId ? toSalonUUID(salonId) : null;
      const applySalon = (q: any) => (validSalonId ? q.eq('salon_id', validSalonId) : q);

      // Direct delete by invoice_id
      await applySalon(client.from('transactions').delete().eq('invoice_id', invoiceId));
      if (invoiceNumber && invoiceNumber !== invoiceId) {
        await applySalon(client.from('transactions').delete().eq('invoice_id', invoiceNumber));
      }
      if (cleanId && cleanId !== invoiceId) {
        await applySalon(client.from('transactions').delete().eq('invoice_id', cleanId));
      }

      // Delete by description
      await applySalon(client.from('transactions').delete().ilike('description', `%${invoiceId}%`));
      if (invoiceNumber && invoiceNumber !== invoiceId) {
        await applySalon(client.from('transactions').delete().ilike('description', `%${invoiceNumber}%`));
      }
      if (cleanId && cleanId.length >= 4) {
        await applySalon(client.from('transactions').delete().ilike('description', `%${cleanId}%`));
      }

      // Delete by id
      await applySalon(client.from('transactions').delete().ilike('id', `%${invoiceId}%`));
      if (invoiceNumber && invoiceNumber !== invoiceId) {
        await applySalon(client.from('transactions').delete().ilike('id', `%${invoiceNumber}%`));
      }
      if (cleanId && cleanId.length >= 4) {
        await applySalon(client.from('transactions').delete().ilike('id', `%${cleanId}%`));
      }

      // بث إشعار فوري لحذف حركات الفاتورة القديمة من كافة الشاشات والتبويبات المفتوحة
      try {
        if (typeof window !== 'undefined') {
          const detail = { invoiceId, cleanId, removedIds };
          window.dispatchEvent(new CustomEvent('smartcut:invoice_transactions_deleted', { detail }));
          if (typeof BroadcastChannel !== 'undefined') {
            const bc = new BroadcastChannel('smartcut_transactions_bus');
            bc.postMessage({ type: 'INVOICE_TRANSACTIONS_DELETED', ...detail });
            bc.close();
          }
        }
      } catch (bcErr) {}

      return true;
    } catch (e) {
      console.warn('deleteTransactionsByInvoiceId exception:', e);
      return false;
    }
  },

  // ---- حذف حجز نهائياً من قاعدة البيانات مع تصفير كامل أثره المالي (Cascade / Financial Voiding) ----
  async deleteBooking(bookingId: string, bookingCode?: string) {
    const client = sb();
    if (!client || !bookingId) return false;
    try {
      // 1. حذف تذاكر الطابور والانتظار المرتبطة
      try {
        await client.from('queue_tickets').delete().eq('booking_id', bookingId);
        await client.from('queue_tickets').delete().eq('id', 'QT-B-' + bookingId);
      } catch (e) {}
      // 2. حذف الفواتير المعلقة المرتبطة
      try {
        await client.from('held_invoices').delete().or(`id.eq.HOLD-B-${bookingId},booking_id.eq.${bookingId}`);
        await client.from('held_invoices').delete().eq('id', bookingId);
      } catch (e) {}
      // 3. تصفير وإلغاء جميع الحركات المالية المرتبطة بالحجز (عربونات ومسترجعات)
      try {
        await client.from('transactions').delete().eq('booking_id', bookingId);
        await client.from('transactions').delete().ilike('description', `%${bookingId}%`);
        if (bookingCode) {
          await client.from('transactions').delete().ilike('description', `%${bookingCode}%`);
        }
      } catch (e) {}
      // 4. تحديث الكاش المحلي في localStorage إذا وجد
      try {
        const storedTrxs = localStorage.getItem('smartcut_transactions');
        if (storedTrxs) {
          const list = JSON.parse(storedTrxs);
          if (Array.isArray(list)) {
            const filtered = list.filter((t: any) => 
              t.bookingId !== bookingId && 
              t.booking_id !== bookingId &&
              !t.description?.includes(bookingId) &&
              !(bookingCode && t.description?.includes(bookingCode))
            );
            localStorage.setItem('smartcut_transactions', JSON.stringify(filtered));
          }
        }
      } catch (e) {}
      // 5. حذف الحجز نفسه
      const { error } = await client.from('bookings').delete().eq('id', bookingId);
      if (error) { console.error('DB.deleteBooking error:', error.message); return false; }
      return true;
    } catch (e) { console.error('DB.deleteBooking exception:', e); return false; }
  },

  async deleteTransactionsByBookingId(bookingId: string, bookingCode?: string) {
    const client = sb();
    if (!client || !bookingId) return false;
    try {
      await client.from('transactions').delete().eq('booking_id', bookingId);
      await client.from('transactions').delete().ilike('description', `%${bookingId}%`);
      if (bookingCode) {
        await client.from('transactions').delete().ilike('description', `%${bookingCode}%`);
      }
      return true;
    } catch (e) { return false; }
  },

  // ---- الورديات ومتابعة العهدة (Work Shifts & Custody) ----
  async fetchWorkShifts(salonId?: string, branchId?: string) {
    const client = sb();
    if (!client) return [];
    try {
      const sId = salonId || getSalonId();
      if (!sId) return [];
      const validSalonId = toSalonUUID(sId);
      if (!validSalonId) return [];

      let q = client.from('work_shifts').select('*').eq('salon_id', validSalonId);
      
      if (branchId && branchId !== 'all') {
        const bId = toBranchUUID(branchId) || branchId;
        let isMain = bId === 'b-main';
        try {
          const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('smartcut_branches') : null;
          if (raw) {
            const branches = JSON.parse(raw);
            const b = branches.find((x: any) => x.id === branchId || x.code === branchId);
            if (b && b.isMain) isMain = true;
          }
        } catch (e) {}

        if (isMain) {
          q = q.or(toBranchUUID(branchId) ? `branch_id.eq.${toBranchUUID(branchId)},branch_id.is.null,branch_id.eq.b-main` : `branch_id.is.null,branch_id.eq.b-main`);
        } else {
          q = q.eq('branch_id', bId);
        }
      }

      const { data, error } = await q.order('opened_at', { ascending: false });
      if (error) { console.error('DB.fetchWorkShifts:', error.message); return []; }
      return (data || []).map(toCamel);
    } catch (e) { return []; }
  },

  async getActiveWorkShift(salonId?: string, branchId?: string) {
    const client = sb();
    if (!client) return null;
    try {
      const sId = salonId || getSalonId();
      if (!sId) return null;
      const validSalonId = toSalonUUID(sId);
      if (!validSalonId) return null;

      const targetBranchUUID = branchId && branchId !== 'all' ? (toBranchUUID(branchId) || branchId) : null;
      let isMain = !branchId || branchId === 'all' || branchId === 'b-main';
      try {
        const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('smartcut_branches') : null;
        if (raw) {
          const branches = JSON.parse(raw);
          const b = branches.find((x: any) => x.id === branchId || x.code === branchId);
          if (b && b.isMain) isMain = true;
        }
      } catch (e) {}

      // 1. استعلام محدد وقاطع للوردية المفتوحة التابعة لهذا الفرع فقط
      let openQuery = client
        .from('work_shifts')
        .select('*')
        .eq('salon_id', validSalonId)
        .eq('status', 'open')
        .is('closed_at', null)
        .order('opened_at', { ascending: false });

      if (targetBranchUUID && !isMain) {
        openQuery = openQuery.eq('branch_id', targetBranchUUID);
      } else if (isMain) {
        openQuery = targetBranchUUID
          ? openQuery.or(`branch_id.eq.${targetBranchUUID},branch_id.is.null,branch_id.eq.b-main`)
          : openQuery.or(`branch_id.is.null,branch_id.eq.b-main`);
      }

      const { data: openRows, error: openError } = await openQuery.limit(1);

      if (openError) {
        console.error('DB.getActiveWorkShift open query error:', openError.message);
        return { error: true, message: openError.message };
      }

      if (openRows && openRows.length > 0) {
        const matchedShift = openRows[0];
        const sDate = matchedShift.shift_date || new Date().toISOString().split('T')[0];
        const sCode = matchedShift.shift_code || matchedShift.shiftCode || `SH-${sDate.replace(/-/g, '')}-01`;
        return {
          ...toCamel(matchedShift),
          shiftCode: sCode,
          isOpen: true,
          status: 'open',
          hasDefinitiveProof: true
        };
      }

      // 2. إذا لم تكن هناك أي وردية مفتوحة لهذا الفرع، نبحث عن آخر وردية مغلقة لهذا الفرع حصراً
      let closedQuery = client
        .from('work_shifts')
        .select('*')
        .eq('salon_id', validSalonId)
        .order('opened_at', { ascending: false });

      if (targetBranchUUID && !isMain) {
        closedQuery = closedQuery.eq('branch_id', targetBranchUUID);
      } else if (isMain) {
        closedQuery = targetBranchUUID
          ? closedQuery.or(`branch_id.eq.${targetBranchUUID},branch_id.is.null,branch_id.eq.b-main`)
          : closedQuery.or(`branch_id.is.null,branch_id.eq.b-main`);
      }

      const { data: closedRows } = await closedQuery.limit(1);
      if (closedRows && closedRows.length > 0) {
        const latestClosed = closedRows[0];
        const sDate = latestClosed.shift_date || new Date().toISOString().split('T')[0];
        const sCode = latestClosed.shift_code || latestClosed.shiftCode || `SH-${sDate.replace(/-/g, '')}-01`;
        return {
          ...toCamel(latestClosed),
          shiftCode: sCode,
          isOpen: false,
          isClosed: true,
          status: 'closed',
          hasDefinitiveProof: true
        };
      }

      // 3. لا توجد أي ورديات سابقة لهذا الفرع
      return { isOpen: false, isClosed: true, hasDefinitiveProof: true, noShifts: true };
    } catch (e: any) {
      console.error('DB.getActiveWorkShift exception:', e);
      return { error: true, message: e?.message };
    }
  },

  async saveWorkShift(ws: any): Promise<boolean> {
    const client = sb();
    if (!client || !ws) return false;
    try {
      const validSalonId = toSalonUUID(ws.salonId || getSalonId());
      const validBranchId = ws.branchId ? (toBranchUUID(ws.branchId) || ws.branchId) : null;
      let finalShiftCode = ws.shiftCode || ws.shift_code || null;
      if (!finalShiftCode) {
        const dStr = ws.shiftDate || ws.shift_date || new Date().toISOString().split('T')[0];
        const cD = dStr.replace(/-/g, '');
        finalShiftCode = `SH-${cD}-01`;
      }
      const snap: any = {
        id: ws.id,
        shift_code: finalShiftCode,
        salon_id: validSalonId,
        branch_id: validBranchId,
        shift_date: ws.shiftDate || ws.shift_date || new Date().toISOString().split('T')[0],
        ...(ws.openedAt ? { opened_at: ws.openedAt } : (ws.status === 'open' ? { opened_at: new Date().toISOString() } : {})),
        closed_at: ws.closedAt || ws.closed_at || null,
        opened_by_user_id: ws.openedByUserId || ws.opened_by_user_id || null,
        opened_by_user_name: ws.openedByUserName || ws.opened_by_user_name || ws.openedByName || ws.opened_by_name || null,
        opened_by_name: ws.openedByName || ws.opened_by_name || ws.openedByUserName || ws.opened_by_user_name || null,
        opened_by_role: ws.openedByRole || ws.opened_by_role || null,
        closed_by_user_id: ws.closedByUserId || ws.closed_by_user_id || null,
        closed_by_user_name: ws.closedByUserName || ws.closed_by_user_name || ws.closedByName || ws.closed_by_name || null,
        closed_by_name: ws.closedByName || ws.closed_by_name || ws.closedByUserName || ws.closed_by_user_name || null,
        closed_by_role: ws.closedByRole || ws.closed_by_role || null,
        initial_cash: Number(ws.initialCash ?? ws.initial_cash ?? 0) || 0,
        expected_cash: ws.expectedCash !== undefined ? Number(ws.expectedCash) : (ws.expected_cash !== undefined ? Number(ws.expected_cash) : null),
        actual_cash: ws.actualCash !== undefined ? Number(ws.actualCash) : (ws.actual_cash !== undefined ? Number(ws.actual_cash) : null),
        cash_difference: ws.cashDifference !== undefined ? Number(ws.cashDifference) : (ws.cash_difference !== undefined ? Number(ws.cash_difference) : null),
        total_sales: ws.totalSales !== undefined ? Number(ws.totalSales) : (ws.total_sales !== undefined ? Number(ws.total_sales) : null),
        total_cash_sales: ws.totalCashSales !== undefined ? Number(ws.totalCashSales) : (ws.total_cash_sales !== undefined ? Number(ws.total_cash_sales) : null),
        total_card_sales: ws.totalCardSales !== undefined ? Number(ws.totalCardSales) : (ws.total_card_sales !== undefined ? Number(ws.total_card_sales) : null),
        total_expenses: ws.totalExpenses !== undefined ? Number(ws.totalExpenses) : (ws.total_expenses !== undefined ? Number(ws.total_expenses) : null),
        transferred_to_treasury: ws.transferredToTreasury || ws.transferred_to_treasury || null,
        transferred_amount: ws.transferredAmount !== undefined ? Number(ws.transferredAmount) : (ws.transferred_amount !== undefined ? Number(ws.transferred_amount) : null),
        total_advances: ws.totalAdvances !== undefined ? Number(ws.totalAdvances) : (ws.total_advances !== undefined ? Number(ws.total_advances) : null),
        status: ws.status || (ws.closedAt || ws.closed_at ? 'closed' : 'open'),
        notes: ws.notes || null,
        created_at: ws.createdAt || ws.created_at || new Date().toISOString()
      };
      const { error } = await client.from('work_shifts').upsert(snap, { onConflict: 'id' });
      if (error) { console.error('DB.saveWorkShift error:', error.message); return false; }
      return true;
    } catch (e) { console.error('DB.saveWorkShift exception:', e); return false; }
  },

  // ---- الشركاء ورأس المال (Partners & Equity) ----
  async fetchPartners(salonId?: string) {
    return DB.fetchAll<any>('partners', undefined, salonId);
  },
  async savePartner(p: any) {
    const client = sb(); if (!client || !p) return null;
    const validSalonId = toSalonUUID(p.salonId || getSalonId());
    try {
      const snap: any = {
        id: p.id,
        salon_id: validSalonId,
        tenant_id: validSalonId,
        name: p.name,
        phone: p.phone,
        id_number: p.idNumber || null,
        status: p.status || (p.isActive !== false ? 'active' : 'suspended'),
        capital_share: p.capitalShare ?? 0,
        share_percentage: p.sharePercentage ?? 0,
        max_drawings_cap: p.maxDrawingsCap ?? 0,
        debit_balance: p.debitBalance ?? 0,
        total_withdrawn: p.totalWithdrawn ?? 0,
        total_profit_received: p.totalProfitReceived ?? 0,
        opening_balance: p.openingBalance ?? 0,
        join_date: toDateOrNull(p.joinDate) || new Date().toISOString().split('T')[0],
        exit_date: toDateOrNull(p.exitDate) || null,
        notes: p.notes || null,
        is_active: p.status !== 'exited' && p.status !== 'suspended' && p.isActive !== false,
        updated_at: new Date().toISOString()
      };
      const { error } = await client.from('partners').upsert(snap, { onConflict: 'id' });
      if (error) { console.error('DB.savePartner error:', error.message); return null; }
      return p;
    } catch (e) { console.error('DB.savePartner exception:', e); return null; }
  },
  async deletePartner(partnerId: string) {
    return DB.remove('partners', partnerId);
  },

  // ---- معاملات الشركاء (Partner Transactions) ----
  async fetchPartnerTransactions(salonId?: string) {
    return DB.fetchAll<any>('partner_transactions', undefined, salonId);
  },
  async savePartnerTransaction(pt: any) {
    const client = sb(); if (!client || !pt) return null;
    const validSalonId = toSalonUUID(pt.salonId || getSalonId());
    try {
      const snap: any = {
        id: pt.id,
        salon_id: validSalonId,
        tenant_id: validSalonId,
        partner_id: pt.partnerId,
        partner_name: pt.partnerName,
        type: pt.type,
        amount: pt.amount ?? 0,
        date: pt.date,
        treasury_id: pt.treasuryId,
        description: pt.description,
        created_by: pt.createdBy || null
      };
      const { error } = await client.from('partner_transactions').upsert(snap, { onConflict: 'id' });
      if (error) { console.error('DB.savePartnerTransaction error:', error.message); return null; }
      return pt;
    } catch (e) { console.error('DB.savePartnerTransaction exception:', e); return null; }
  },

  // ---- سحوبات الشركاء (Partner Drawings) ----
  async fetchPartnerDrawings(salonId?: string) {
    return DB.fetchAll<any>('partner_drawings', undefined, salonId);
  },
  async savePartnerDrawing(d: any) {
    const client = sb(); if (!client || !d) return null;
    const validSalonId = toSalonUUID(d.salonId || getSalonId());
    try {
      const snap: any = {
        id: d.id,
        tenant_id: validSalonId,
        salon_id: validSalonId,
        partner_id: d.partnerId,
        amount: d.amount ?? 0,
        drawing_date: d.drawingDate || new Date().toISOString(),
        drawing_type: d.drawingType || 'profit_advance',
        treasury_id: d.treasuryId || null,
        treasury_name: d.treasuryName || null,
        notes: d.notes || null,
        created_by: d.createdBy || null,
        is_settled: d.isSettled || false,
        settlement_id: d.settlementId || null
      };
      const { error } = await client.from('partner_drawings').upsert(snap, { onConflict: 'id' });
      if (error) { console.error('DB.savePartnerDrawing error:', error.message); return null; }
      return d;
    } catch (e) { console.error('DB.savePartnerDrawing exception:', e); return null; }
  },

  // ---- توزيعات الأرباح والتسويات السنوية (Profit Distributions) ----
  async fetchProfitDistributions(salonId?: string) {
    return DB.fetchAll<any>('profit_distributions', undefined, salonId);
  },
  async saveProfitDistribution(pd: any) {
    const client = sb(); if (!client || !pd) return null;
    const validSalonId = toSalonUUID(pd.salonId || getSalonId());
    try {
      const snap: any = {
        id: pd.id,
        tenant_id: validSalonId,
        salon_id: validSalonId,
        partner_id: pd.partnerId,
        period_start: pd.periodStart,
        period_end: pd.periodEnd,
        period_label: pd.periodLabel,
        distributable_profit_pool: pd.distributableProfitPool ?? 0,
        partner_share_percentage: pd.partnerSharePercentage ?? 0,
        gross_profit_share: pd.grossProfitShare ?? 0,
        capital_addition_amount: pd.capitalAdditionAmount ?? 0,
        new_capital_share: pd.newCapitalShare ?? 0,
        drawings_deducted: pd.drawingsDeducted ?? 0,
        prior_debit_deducted: pd.priorDebitDeducted ?? 0,
        net_payable_amount: pd.netPayableAmount ?? 0,
        carried_debit_balance: pd.carriedDebitBalance ?? 0,
        status: pd.status || 'approved',
        distribution_date: pd.distributionDate || new Date().toISOString().split('T')[0],
        approved_by: pd.approvedBy || null,
        notes: pd.notes || null
      };
      const { error } = await client.from('profit_distributions').upsert(snap, { onConflict: 'id' });
      if (error) { console.error('DB.saveProfitDistribution error:', error.message); return null; }
      return pd;
    } catch (e) { console.error('DB.saveProfitDistribution exception:', e); return null; }
  },

  // ---- أقساط التخارج (Partner Exit Installments) ----
  async fetchPartnerExitInstallments(salonId?: string) {
    return DB.fetchAll<any>('partner_exit_installments', undefined, salonId);
  },
  async savePartnerExitInstallment(inst: any) {
    const client = sb(); if (!client || !inst) return null;
    const validSalonId = toSalonUUID(inst.salonId || getSalonId());
    try {
      const snap: any = {
        id: inst.id,
        tenant_id: validSalonId,
        salon_id: validSalonId,
        partner_id: inst.partnerId,
        installment_number: inst.installmentNumber,
        due_date: inst.dueDate,
        amount: inst.amount ?? 0,
        status: inst.status || 'pending',
        paid_at: inst.paidAt || null,
        treasury_id: inst.treasuryId || null,
        payment_reference: inst.paymentReference || null,
        notes: inst.notes || null
      };
      const { error } = await client.from('partner_exit_installments').upsert(snap, { onConflict: 'id' });
      if (error) { console.error('DB.savePartnerExitInstallment error:', error.message); return null; }
      return inst;
    } catch (e) { console.error('DB.savePartnerExitInstallment exception:', e); return null; }
  },

  // استدعاء دالة الإقفال والتسوية السنوية في Supabase RPC
  async executeAnnualSettlementRPC(params: {
    tenantId: string;
    periodStart: string;
    periodEnd: string;
    periodLabel: string;
    distributableProfit: number;
    approvedBy: string;
  }) {
    const client = sb(); if (!client) return null;
    try {
      const { data, error } = await client.rpc('rpc_execute_annual_profit_settlement', {
        p_tenant_id: toSalonUUID(params.tenantId),
        p_period_start: params.periodStart,
        p_period_end: params.periodEnd,
        p_period_label: params.periodLabel,
        p_distributable_profit: params.distributableProfit,
        p_approved_by: params.approvedBy
      });
      if (error) { console.error('DB.executeAnnualSettlementRPC error:', error.message); return null; }
      return data;
    } catch (e) { console.error('DB.executeAnnualSettlementRPC exception:', e); return null; }
  },

  // استدعاء دالة جدولة التخارج في Supabase RPC
  async schedulePartnerExitRPC(params: {
    tenantId: string;
    partnerId: string;
    exitValuation: number;
    installmentsCount: number;
    firstDueDate: string;
    notes?: string;
  }) {
    const client = sb(); if (!client) return null;
    try {
      const { data, error } = await client.rpc('rpc_schedule_partner_exit', {
        p_tenant_id: toSalonUUID(params.tenantId),
        p_partner_id: params.partnerId,
        p_exit_valuation: params.exitValuation,
        p_installments_count: params.installmentsCount,
        p_first_due_date: params.firstDueDate,
        p_notes: params.notes || 'تخارج شريك مجدول'
      });
      if (error) { console.error('DB.schedulePartnerExitRPC error:', error.message); return null; }
      return data;
    } catch (e) { console.error('DB.schedulePartnerExitRPC exception:', e); return null; }
  },

  // ---- البرومو كود (Promo Codes) ----
  async fetchPromoCodes(salonId?: string) {
    return DB.fetchAll<any>('promo_codes', undefined, salonId);
  },
  async savePromoCode(pc: any) {
    const client = sb(); if (!client || !pc) return null;
    const validSalonId = toSalonUUID(pc.salonId || getSalonId());
    try {
      const snap: any = {
        id: pc.id, salon_id: validSalonId, code: pc.code?.trim().toUpperCase(),
        discount_type: pc.discountType || 'percentage', discount_value: pc.discountValue ?? 0,
        max_discount_amount: pc.maxDiscountAmount || null,
        start_date: toDateOrNull(pc.startDate) || new Date().toISOString().split('T')[0],
        end_date: toDateOrNull(pc.endDate) || new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0],
        max_uses_total: pc.maxUsesTotal || pc.usageLimit || null,
        usage_limit: pc.usageLimit || pc.maxUsesTotal || null,
        uses_count: pc.usesCount ?? pc.usedCount ?? 0,
        used_count: pc.usedCount ?? pc.usesCount ?? 0,
        is_active: pc.isActive !== false, notes: pc.notes || null,
        created_by: pc.createdBy || null, updated_at: new Date().toISOString()
      };
      const { error } = await client.from('promo_codes').upsert(snap, { onConflict: 'id' });
      if (error) { 
        console.error('DB.savePromoCode error:', error.message); 
        return null; 
      }
      try {
        const bc = new BroadcastChannel(`smartcut_promos_${validSalonId}`);
        bc.postMessage({ type: 'PROMO_SAVED', promoCodeId: pc.id });
        bc.close();
      } catch {}
      return pc;
    } catch (e) { 
      console.error('DB.savePromoCode exception:', e); 
      return null; 
    }
  },
  async deletePromoCode(promoCodeId: string) {
    const validSalonId = toSalonUUID(getSalonId());
    const res = await DB.remove('promo_codes', promoCodeId);
    try {
      const bc = new BroadcastChannel(`smartcut_promos_${validSalonId}`);
      bc.postMessage({ type: 'PROMO_DELETED', promoCodeId });
      bc.close();
    } catch {}
    return res;
  },

  // ---- استخدامات البرومو كود (Promo Code Usages) ----
  async fetchPromoCodeUsages(salonId?: string) {
    return DB.fetchAll<any>('promo_code_usages', undefined, salonId);
  },
  async savePromoCodeUsage(u: any) {
    const client = sb(); if (!client || !u) return null;
    const validSalonId = toSalonUUID(u.salonId || getSalonId());
    try {
      const snap: any = {
        id: u.id, salon_id: validSalonId, promo_code_id: u.promoCodeId,
        code: u.code, client_id: u.clientId || null, client_phone: u.clientPhone, client_name: u.clientName || null,
        invoice_id: u.invoiceId || null, 
        discount_applied: u.discountApplied ?? 0,
        discount_amount: u.discountApplied ?? 0,
        used_at: u.usedAt || new Date().toISOString()
      };
      const { error } = await client.from('promo_code_usages').upsert(snap, { onConflict: 'id' });
      if (error) { 
        console.error('DB.savePromoCodeUsage error:', error.message); 
        return null; 
      }
      try {
        const bc = new BroadcastChannel(`smartcut_promos_${validSalonId}`);
        bc.postMessage({ type: 'USAGE_SAVED', usageId: u.id });
        bc.close();
      } catch {}
      return u;
    } catch (e) { 
      console.error('DB.savePromoCodeUsage exception:', e); 
      return null; 
    }
  },

  // ---- البقشيش (Tips) ----
  async fetchTips(salonId?: string) {
    return DB.fetchAll<any>('tips', undefined, salonId);
  },
  async saveTip(t: any) {
    const client = sb(); if (!client || !t) return null;
    const validSalonId = toSalonUUID(t.salonId || getSalonId());
    const validBranchId = toBranchUUID(t.branchId);
    try {
      const snap: any = {
        id: t.id, salon_id: validSalonId, branch_id: validBranchId,
        invoice_id: t.invoiceId, employee_id: t.employeeId,
        employee_name: t.employeeName, amount: t.amount ?? 0,
        payment_method: t.paymentMethod || 'card', date: t.date || new Date().toISOString(),
        status: t.status || 'pending_payout', paid_out_at: t.paidOutAt || null,
        paid_out_treasury_id: t.paidOutTreasuryId || null, notes: t.notes || null
      };

      const { error } = await client.from('tips').upsert(snap, { onConflict: 'id' });
      if (error) { console.error('DB.saveTip error:', error.message); return null; }
      return t;
    } catch (e) { console.error('DB.saveTip exception:', e); return null; }
  },
  async deleteTip(id: string) {
    const client = sb(); if (!client || !id) return false;
    try {
      const { error } = await client.from('tips').delete().eq('id', id);
      if (error) { console.error('DB.deleteTip error:', error.message); return false; }
      return true;
    } catch (e) { console.error('DB.deleteTip exception:', e); return false; }
  },
  async deleteTipsByInvoiceId(invoiceId: string) {
    const client = sb(); if (!client || !invoiceId) return false;
    try {
      const { error } = await client.from('tips').delete().eq('invoice_id', invoiceId);
      if (error) { console.error('DB.deleteTipsByInvoiceId error:', error.message); return false; }
      return true;
    } catch (e) { console.error('DB.deleteTipsByInvoiceId exception:', e); return false; }
  },

  // ---- عهد الموظفين (Employee Custodies) ----
  async fetchCustodies(salonId?: string) {
    return DB.fetchAll<any>('employee_custodies', undefined, salonId);
  },
  async saveCustody(c: any) {
    const client = sb(); if (!client || !c) return null;
    const validSalonId = toSalonUUID(c.salonId || getSalonId());
    const validBranchId = toBranchUUID(c.branchId);
    try {
      const snap: any = {
        id: c.id, salon_id: validSalonId, branch_id: validBranchId,
        employee_id: c.employeeId, employee_name: c.employeeName,
        item_name: c.itemName, serial_number: c.serialNumber || null,
        quantity: c.quantity ?? 1, given_date: toDateOrNull(c.givenDate) || new Date().toISOString().split('T')[0],
        status: c.status || 'in_custody', returned_date: toDateOrNull(c.returnedDate),
        notes: c.notes || null, created_by: c.createdBy || null,
        updated_at: new Date().toISOString()
      };
      const { error } = await client.from('employee_custodies').upsert(snap, { onConflict: 'id' });
      if (error) { console.error('DB.saveCustody error:', error.message); return null; }
      return c;
    } catch (e) { console.error('DB.saveCustody exception:', e); return null; }
  },

  // ---- سجلات البصمة (Fingerprint Logs) ----
  async fetchFingerprintLogs(salonId?: string) {
    const list = await DB.fetchAll<any>('fingerprint_logs', undefined, salonId);
    return (list || []).map(fl => {
      const rawTs = fl.timestamp || fl.logTime || fl.log_time || fl.createdAt || fl.created_at;
      const ts = rawTs ? ensureLocalDateTimeStr(rawTs) : '';
      const type = fl.type || 'check_in';
      const processedDate = fl.processedDate || fl.processed_date || calculateFingerprintProcessedDate(ts, type);
      return {
        ...fl,
        timestamp: ts,
        logTime: ts,
        type: type,
        status: fl.status || (fl.source === 'manual' ? 'manual' : 'synced'),
        fingerprintCode: fl.fingerprintCode || fl.fingerprint_code || '',
        employeeId: fl.employeeId || fl.employee_id || '',
        employeeName: fl.employeeName || fl.employee_name || '',
        processedDate: processedDate,
        processed_date: processedDate
      };
    });
  },
  async saveFingerprintLog(fl: any) {
    const client = sb(); if (!client || !fl) return null;
    const validSalonId = toSalonUUID(fl.salonId || getSalonId());
    const validBranchId = toBranchUUID(fl.branchId);
    const validTimestamp = ensureLocalDateTimeStr(fl.timestamp || fl.logTime || fl.log_time || getNowLocalDateTimeStr());
    const type = fl.type || 'check_in';
    const computedProcessedDate = fl.processedDate || fl.processed_date || calculateFingerprintProcessedDate(validTimestamp, type);
    const fpCode = fl.fingerprintCode || fl.fingerprint_code || (fl.employeeId ? `FP-${fl.employeeId.slice(0, 4)}` : '101');
    
    let resolvedEmployeeId = fl.employeeId || fl.employee_id || null;
    let resolvedEmployeeName = fl.employeeName || fl.employee_name || null;

    // Auto-resolve employee by fingerprint_code if not supplied
    if ((!resolvedEmployeeId || !resolvedEmployeeName) && fpCode) {
      try {
        const emps = await DB.fetchAll<any>('employees', undefined, validSalonId);
        const matched = (emps || []).find(e => 
          (e.fingerprintCode && String(e.fingerprintCode).trim() === String(fpCode).trim()) ||
          (e.fingerprint_code && String(e.fingerprint_code).trim() === String(fpCode).trim()) ||
          (e.id && String(e.id).trim() === String(fpCode).trim())
        );
        if (matched) {
          if (!resolvedEmployeeId) resolvedEmployeeId = matched.id;
          if (!resolvedEmployeeName) resolvedEmployeeName = matched.name;
        }
      } catch (err) {
        console.warn('Error auto-resolving employee for fingerprint log:', err);
      }
    }

    try {
      const snap: any = {
        id: fl.id || ('fp_' + Math.random().toString(36).substring(2, 9) + Date.now().toString(36)),
        salon_id: validSalonId,
        branch_id: validBranchId,
        employee_id: resolvedEmployeeId,
        employee_name: resolvedEmployeeName,
        fingerprint_code: fpCode,
        timestamp: validTimestamp,
        type: type,
        log_type: type,
        device_ip: fl.deviceIp || fl.device_ip || null,
        status: fl.status || (fl.source === 'manual' ? 'manual' : 'synced'),
        notes: fl.notes || null,
        processed_date: computedProcessedDate
      };
      let { error } = await client.from('fingerprint_logs').upsert(snap, { onConflict: 'id' });
      if (error && error.message && (error.message.includes('schema cache') || error.message.includes('column'))) {
        console.warn('DB.saveFingerprintLog retrying with minimal fields due to schema notice:', error.message);
        const minimalSnap: any = {
          id: snap.id,
          salon_id: snap.salon_id,
          fingerprint_code: snap.fingerprint_code,
          timestamp: snap.timestamp,
          type: snap.type,
          log_type: snap.type,
          status: snap.status
        };
        if (snap.branch_id) minimalSnap.branch_id = snap.branch_id;
        if (snap.employee_id) minimalSnap.employee_id = snap.employee_id;
        if (snap.employee_name) minimalSnap.employee_name = snap.employee_name;
        const retry = await client.from('fingerprint_logs').upsert(minimalSnap, { onConflict: 'id' });
        if (!retry.error) {
          error = null;
        }
      }
      if (error) { 
        console.error('DB.saveFingerprintLog error:', error.message); 
        throw error; 
      }
      return {
        ...fl,
        ...snap,
        fingerprintCode: fpCode,
        employeeId: resolvedEmployeeId,
        employeeName: resolvedEmployeeName,
        processedDate: computedProcessedDate,
        processed_date: computedProcessedDate,
        logTime: validTimestamp,
        timestamp: validTimestamp
      };
    } catch (e) { 
      console.error('DB.saveFingerprintLog exception:', e); 
      throw e; 
    }
  },
  async saveFingerprintLogs(list: any[], salonId?: string): Promise<boolean> {
    if (!list || !list.length) return true;
    const client = sb();
    if (!client) return false;

    const validSalonId = toSalonUUID(salonId || getSalonId());
    
    // Pre-resolve employees once if any log in the batch is missing employee info
    let employeesMap: Map<string, { id: string; name: string }> | null = null;
    const needsResolution = list.some(fl => (!fl.employeeId && !fl.employee_id) && (fl.fingerprintCode || fl.fingerprint_code));
    if (needsResolution) {
      try {
        const emps = await DB.fetchAll<any>('employees', undefined, validSalonId);
        employeesMap = new Map();
        for (const e of (emps || [])) {
          if (e.fingerprintCode) employeesMap.set(String(e.fingerprintCode).trim(), { id: e.id, name: e.name });
          if (e.fingerprint_code) employeesMap.set(String(e.fingerprint_code).trim(), { id: e.id, name: e.name });
          if (e.id) employeesMap.set(String(e.id).trim(), { id: e.id, name: e.name });
        }
      } catch (err) {
        console.warn('Error fetching employees for batch fingerprint logs:', err);
      }
    }

    const mapLogToRow = (fl: any) => {
      const validBranchId = toBranchUUID(fl.branchId);
      const validTimestamp = ensureLocalDateTimeStr(fl.timestamp || fl.logTime || fl.log_time || getNowLocalDateTimeStr());
      const type = fl.type || 'check_in';
      const computedProcessedDate = fl.processedDate || fl.processed_date || calculateFingerprintProcessedDate(validTimestamp, type);
      const fpCode = fl.fingerprintCode || fl.fingerprint_code || (fl.employeeId ? `FP-${fl.employeeId.slice(0, 4)}` : '101');
      
      let resolvedEmployeeId = fl.employeeId || fl.employee_id || null;
      let resolvedEmployeeName = fl.employeeName || fl.employee_name || null;

      if ((!resolvedEmployeeId || !resolvedEmployeeName) && fpCode && employeesMap) {
        const matched = employeesMap.get(String(fpCode).trim());
        if (matched) {
          if (!resolvedEmployeeId) resolvedEmployeeId = matched.id;
          if (!resolvedEmployeeName) resolvedEmployeeName = matched.name;
        }
      }

      return {
        id: fl.id || ('fp_' + Math.random().toString(36).substring(2, 9) + Date.now().toString(36)),
        salon_id: validSalonId,
        branch_id: validBranchId,
        employee_id: resolvedEmployeeId,
        employee_name: resolvedEmployeeName,
        fingerprint_code: fpCode,
        timestamp: validTimestamp,
        type: type,
        device_ip: fl.deviceIp || fl.device_ip || null,
        status: fl.status || (fl.source === 'manual' ? 'manual' : 'synced'),
        notes: fl.notes || null,
        processed_date: computedProcessedDate
      };
    };

    const chunkSize = 100;
    for (let i = 0; i < list.length; i += chunkSize) {
      const chunk = list.slice(i, i + chunkSize);
      const rows = chunk.map(mapLogToRow);
      try {
        const { error } = await client.from('fingerprint_logs').upsert(rows, { onConflict: 'id' });
        if (error) {
          console.warn('Batch saveFingerprintLogs chunk error, falling back to item-by-item:', error.message);
          for (const item of chunk) {
            try { await this.saveFingerprintLog(item); } catch (e) {}
          }
        }
      } catch (err) {
        console.warn('Batch saveFingerprintLogs exception, falling back to item-by-item:', err);
        for (const item of chunk) {
          try { await this.saveFingerprintLog(item); } catch (e) {}
        }
      }
    }
    return true;
  },
  async deleteFingerprintLog(id: string) {
    const client = sb(); if (!client || !id) return false;
    try {
      const { error } = await client.from('fingerprint_logs').delete().eq('id', id);
      if (error) { console.error('DB.deleteFingerprintLog error:', error.message); return false; }
      return true;
    } catch (e) { console.error('DB.deleteFingerprintLog exception:', e); return false; }
  },

  // ---- الباقات والفوترة والاشتراكات (Subscription & Billing Module) ----
  async fetchSubscriptionPlans(): Promise<any[]> {
    const client = sb();
    if (client) {
      try {
        const { data, error } = await client.from('subscription_plans').select('*').eq('is_active', true).order('display_order', { ascending: true });
        if (!error && data && data.length > 0) {
          return data.map((row: any) => {
            const camel = toCamel(row);
            return {
              id: camel.id || row.id,
              planNameAr: camel.planNameAr || row.plan_name_ar || '',
              planNameEn: camel.planNameEn || row.plan_name_en || '',
              descriptionAr: camel.descriptionAr || row.description_ar || '',
              minEmployees: Number(camel.minEmployees ?? row.min_employees ?? 1),
              maxEmployees: Number(camel.maxEmployees ?? row.max_employees ?? 9999),
              priceEgp1m: Number(camel.priceEgp1m ?? camel.priceEgp_1m ?? row.price_egp_1m ?? 0),
              priceEgp3m: Number(camel.priceEgp3m ?? camel.priceEgp_3m ?? row.price_egp_3m ?? 0),
              priceEgp6m: Number(camel.priceEgp6m ?? camel.priceEgp_6m ?? row.price_egp_6m ?? 0),
              priceEgp12m: Number(camel.priceEgp12m ?? camel.priceEgp_12m ?? row.price_egp_12m ?? 0),
              priceUsd1m: Number(camel.priceUsd1m ?? camel.priceUsd_1m ?? row.price_usd_1m ?? 0),
              priceUsd3m: Number(camel.priceUsd3m ?? camel.priceUsd_3m ?? row.price_usd_3m ?? 0),
              priceUsd6m: Number(camel.priceUsd6m ?? camel.priceUsd_6m ?? row.price_usd_6m ?? 0),
              priceUsd12m: Number(camel.priceUsd12m ?? camel.priceUsd_12m ?? row.price_usd_12m ?? 0),
              // أسعار الفروع الإضافية المخصصة لكل باقة (افتراضياً 2/3 سعر الباقة إذا لم تحدد)
              branchPriceEgp1m: Number(camel.branchPriceEgp1m ?? camel.branchPriceEgp_1m ?? row.branch_price_egp_1m ?? Math.round(((camel.priceEgp1m ?? camel.priceEgp_1m ?? row.price_egp_1m ?? 0) * 2) / 3)),
              branchPriceEgp3m: Number(camel.branchPriceEgp3m ?? camel.branchPriceEgp_3m ?? row.branch_price_egp_3m ?? Math.round(((camel.priceEgp3m ?? camel.priceEgp_3m ?? row.price_egp_3m ?? 0) * 2) / 3)),
              branchPriceEgp6m: Number(camel.branchPriceEgp6m ?? camel.branchPriceEgp_6m ?? row.branch_price_egp_6m ?? Math.round(((camel.priceEgp6m ?? camel.priceEgp_6m ?? row.price_egp_6m ?? 0) * 2) / 3)),
              branchPriceEgp12m: Number(camel.branchPriceEgp12m ?? camel.branchPriceEgp_12m ?? row.branch_price_egp_12m ?? Math.round(((camel.priceEgp12m ?? camel.priceEgp_12m ?? row.price_egp_12m ?? 0) * 2) / 3)),
              branchPriceUsd1m: Number(camel.branchPriceUsd1m ?? camel.branchPriceUsd_1m ?? row.branch_price_usd_1m ?? Math.round(((camel.priceUsd1m ?? camel.priceUsd_1m ?? row.price_usd_1m ?? 0) * 2) / 3)),
              branchPriceUsd3m: Number(camel.branchPriceUsd3m ?? camel.branchPriceUsd_3m ?? row.branch_price_usd_3m ?? Math.round(((camel.priceUsd3m ?? camel.priceUsd_3m ?? row.price_usd_3m ?? 0) * 2) / 3)),
              branchPriceUsd6m: Number(camel.branchPriceUsd6m ?? camel.branchPriceUsd_6m ?? row.branch_price_usd_6m ?? Math.round(((camel.priceUsd6m ?? camel.priceUsd_6m ?? row.price_usd_6m ?? 0) * 2) / 3)),
              branchPriceUsd12m: Number(camel.branchPriceUsd12m ?? camel.branchPriceUsd_12m ?? row.branch_price_usd_12m ?? Math.round(((camel.priceUsd12m ?? camel.priceUsd_12m ?? row.price_usd_12m ?? 0) * 2) / 3)),
              features: Array.isArray(camel.features) ? camel.features : (typeof camel.features === 'string' ? JSON.parse(camel.features) : []),
              isPopular: Boolean(camel.isPopular ?? row.is_popular),
              isActive: Boolean(camel.isActive ?? row.is_active ?? true),
              displayOrder: Number(camel.displayOrder ?? row.display_order ?? 0)
            };
          });
        }
      } catch (e) {
        console.warn('Could not fetch subscription_plans from DB, using fallback defaults');
      }
    }
    // Fallback default plans
    return [
      {
        id: 'starter',
        planNameAr: 'باقة البداية (1–5 موظفين)',
        planNameEn: 'Starter Plan',
        descriptionAr: 'مثالية للصالونات الناشئة والصغيرة بفريق عمل حتى 5 موظفين',
        minEmployees: 1,
        maxEmployees: 5,
        priceEgp1m: 350,
        priceEgp3m: 950,
        priceEgp6m: 1750,
        priceEgp12m: 3000,
        priceUsd1m: 10,
        priceUsd3m: 28,
        priceUsd6m: 53,
        priceUsd12m: 100,
        branchPriceEgp1m: 230,
        branchPriceEgp3m: 630,
        branchPriceEgp6m: 1170,
        branchPriceEgp12m: 2000,
        branchPriceUsd1m: 7,
        branchPriceUsd3m: 19,
        branchPriceUsd6m: 35,
        branchPriceUsd12m: 67,
        features: [
          'من 1 إلى 5 موظفين',
          'نقطة بيع سريعة POS وفواتير غير محدودة',
          'إدارة الحجوزات والمواعيد والعملاء',
          'سندات المصروفات والخزائن النقدية',
          'تقارير مالية تفصيلية وإغلاق الوردية Z-Report',
          'دعم فني وتحديثات مستمرة'
        ],
        isPopular: false,
        isActive: true,
        displayOrder: 1
      },
      {
        id: 'growth',
        planNameAr: 'باقة التوسع (6–10 موظفين)',
        planNameEn: 'Growth Plan',
        descriptionAr: 'الخيار الممتاز للصالونات المتوسطة والمتنامية حتى 10 موظفين',
        minEmployees: 6,
        maxEmployees: 10,
        priceEgp1m: 450,
        priceEgp3m: 1220,
        priceEgp6m: 2250,
        priceEgp12m: 3850,
        priceUsd1m: 17,
        priceUsd3m: 47,
        priceUsd6m: 87,
        priceUsd12m: 160,
        branchPriceEgp1m: 300,
        branchPriceEgp3m: 810,
        branchPriceEgp6m: 1500,
        branchPriceEgp12m: 2570,
        branchPriceUsd1m: 11,
        branchPriceUsd3m: 31,
        branchPriceUsd6m: 58,
        branchPriceUsd12m: 107,
        features: [
          'من 6 إلى 10 موظفين',
          'كافة ميزات باقة البداية',
          'إدارة المخازن والمستودع الشامل وحركة الأصناف',
          'حساب عمولات الموظفين والسلف والمسير الذكي',
          'برنامج ولاء ونقاط العملاء وكوبونات الخصم',
          'ربط واتساب وإشعارات تذكير المواعيد'
        ],
        isPopular: true,
        isActive: true,
        displayOrder: 2
      },
      {
        id: 'enterprise',
        planNameAr: 'باقة الأعمال الكبرى (أكثر من 10 موظفين)',
        planNameEn: 'Enterprise Plan',
        descriptionAr: 'حل متكامل للمنشآت والمراكز الكبرى مع قدرات غير محدودة وتوسع كامل',
        minEmployees: 11,
        maxEmployees: 9999,
        priceEgp1m: 550,
        priceEgp3m: 1500,
        priceEgp6m: 2750,
        priceEgp12m: 4700,
        priceUsd1m: 27,
        priceUsd3m: 75,
        priceUsd6m: 140,
        priceUsd12m: 264,
        branchPriceEgp1m: 370,
        branchPriceEgp3m: 1000,
        branchPriceEgp6m: 1830,
        branchPriceEgp12m: 3130,
        branchPriceUsd1m: 18,
        branchPriceUsd3m: 50,
        branchPriceUsd6m: 93,
        branchPriceUsd12m: 176,
        features: [
          '11 موظفاً فأكثر (سعة غير محدودة)',
          'كافة ميزات باقة التوسع',
          'إدارة الشركاء والمستثمرين والتسويات السنوية',
          'الذكاء الاصطناعي والمساعد المتقدم لتحليل العمليات',
          'دعم أجهزة الحضور والانصراف والبصمة المتعددة',
          'أولوية قصوى في الدعم الفني وتخصيص الصلاحيات'
        ],
        isPopular: false,
        isActive: true,
        displayOrder: 3
      }
    ];
  },

  async saveSubscriptionPlan(plan: any): Promise<boolean> {
    const client = sb();
    if (!client) return false;
    try {
      const payload: any = {
        id: plan.id,
        plan_name_ar: plan.planNameAr || plan.plan_name_ar,
        plan_name_en: plan.planNameEn || plan.plan_name_en,
        description_ar: plan.descriptionAr || plan.description_ar,
        min_employees: Number(plan.minEmployees ?? plan.min_employees ?? 1),
        max_employees: Number(plan.maxEmployees ?? plan.max_employees ?? 9999),
        price_egp_1m: Number(plan.priceEgp1m ?? plan.price_egp_1m ?? 0),
        price_egp_3m: Number(plan.priceEgp3m ?? plan.price_egp_3m ?? 0),
        price_egp_6m: Number(plan.priceEgp6m ?? plan.price_egp_6m ?? 0),
        price_egp_12m: Number(plan.priceEgp12m ?? plan.price_egp_12m ?? 0),
        price_usd_1m: Number(plan.priceUsd1m ?? plan.price_usd_1m ?? 0),
        price_usd_3m: Number(plan.priceUsd3m ?? plan.price_usd_3m ?? 0),
        price_usd_6m: Number(plan.priceUsd6m ?? plan.price_usd_6m ?? 0),
        price_usd_12m: Number(plan.priceUsd12m ?? plan.price_usd_12m ?? 0),
        branch_price_egp_1m: Number(plan.branchPriceEgp1m ?? plan.branch_price_egp_1m ?? 0),
        branch_price_egp_3m: Number(plan.branchPriceEgp3m ?? plan.branch_price_egp_3m ?? 0),
        branch_price_egp_6m: Number(plan.branchPriceEgp6m ?? plan.branch_price_egp_6m ?? 0),
        branch_price_egp_12m: Number(plan.branchPriceEgp12m ?? plan.branch_price_egp_12m ?? 0),
        branch_price_usd_1m: Number(plan.branchPriceUsd1m ?? plan.branch_price_usd_1m ?? 0),
        branch_price_usd_3m: Number(plan.branchPriceUsd3m ?? plan.branch_price_usd_3m ?? 0),
        branch_price_usd_6m: Number(plan.branchPriceUsd6m ?? plan.branch_price_usd_6m ?? 0),
        branch_price_usd_12m: Number(plan.branchPriceUsd12m ?? plan.branch_price_usd_12m ?? 0),
        features: typeof plan.features === 'string' ? plan.features : JSON.stringify(plan.features || []),
        is_popular: plan.isPopular ? 1 : 0,
        is_active: plan.isActive !== false ? 1 : 0,
        display_order: Number(plan.displayOrder ?? plan.display_order ?? 0),
        updated_at: new Date().toISOString()
      };
      const { error } = await client.from('subscription_plans').upsert(payload, { onConflict: 'id' });
      return !error;
    } catch (e) {
      console.error('DB.saveSubscriptionPlan error:', e);
      return false;
    }
  },

  async saveSubscriptionPlans(plans: any[]): Promise<boolean> {
    if (!Array.isArray(plans)) return false;
    let ok = true;
    for (const plan of plans) {
      const res = await this.saveSubscriptionPlan(plan);
      if (!res) ok = false;
    }
    return ok;
  },

  // ---- شعارات صالونات العملاء للشريط المتحرك (Partner Salons Showcase) ----
  async fetchPartnerSalons(): Promise<{ id: string; name: string; logoUrl: string; displayOrder?: number }[]> {
    const client = sb();
    if (!client) return [];
    try {
      const { data, error } = await client
        .from('partner_salons')
        .select('*')
        .eq('is_active', true)
        .order('display_order', { ascending: true });

      if (error) {
        console.warn('DB.fetchPartnerSalons notice:', error.message);
        return [];
      }
      return (data || [])
        .map((row: any) => ({
          id: row.id,
          name: row.name || 'صالون شريك',
          logoUrl: row.logo_url || row.logoUrl || '',
          displayOrder: row.display_order ?? 0
        }))
        .filter((s: any) => Boolean(s.logoUrl));
    } catch (e) {
      console.warn('DB.fetchPartnerSalons exception:', e);
      return [];
    }
  },

  async fetchSubscriptionAddons(): Promise<any[]> {
    const client = sb();
    if (client) {
      try {
        const { data, error } = await client.from('subscription_addons').select('*').eq('is_active', true);
        if (!error && data && data.length > 0) {
          return data.map((row: any) => {
            const camel = toCamel(row);
            return {
              id: camel.id || row.id,
              addonName: camel.addonName || row.addon_name || '',
              addonNameAr: camel.addonNameAr || row.addon_name_ar || '',
              addonType: camel.addonType || row.addon_type || 'branch_license',
              maxEmployeesPerBranch: Number(camel.maxEmployeesPerBranch ?? row.max_employees_per_branch ?? 5),
              priceEgp1m: Number(camel.priceEgp1m ?? camel.priceEgp_1m ?? row.price_egp_1m ?? 0),
              priceEgp3m: Number(camel.priceEgp3m ?? camel.priceEgp_3m ?? row.price_egp_3m ?? 0),
              priceEgp6m: Number(camel.priceEgp6m ?? camel.priceEgp_6m ?? row.price_egp_6m ?? 0),
              priceEgp12m: Number(camel.priceEgp12m ?? camel.priceEgp_12m ?? row.price_egp_12m ?? 0),
              priceUsd1m: Number(camel.priceUsd1m ?? camel.priceUsd_1m ?? row.price_usd_1m ?? 0),
              priceUsd3m: Number(camel.priceUsd3m ?? camel.priceUsd_3m ?? row.price_usd_3m ?? 0),
              priceUsd6m: Number(camel.priceUsd6m ?? camel.priceUsd_6m ?? row.price_usd_6m ?? 0),
              priceUsd12m: Number(camel.priceUsd12m ?? camel.priceUsd_12m ?? row.price_usd_12m ?? 0),
              descriptionAr: camel.descriptionAr || row.description_ar || ''
            };
          });
        }
      } catch (e) {
        console.warn('Could not fetch subscription_addons from DB, using fallback defaults');
      }
    }
    return [
      {
        id: 'branch_license',
        addonName: 'Additional Branch License',
        addonNameAr: 'رخصة فرع إضافي',
        addonType: 'branch_license',
        maxEmployeesPerBranch: 5,
        priceEgp1m: 300,
        priceEgp3m: 800,
        priceEgp6m: 1500,
        priceEgp12m: 2700,
        priceUsd1m: 10,
        priceUsd3m: 27,
        priceUsd6m: 50,
        priceUsd12m: 90,
        descriptionAr: 'رخصة لربط وتشغيل فرع إضافي جديد تحت نفس المنشأة بحد أقصى 5 موظفين للفرع'
      }
    ];
  },

  async fetchTenantSubscription(salonId?: string): Promise<any | null> {
    const client = sb(); if (!client) return null;
    const validSalonId = toSalonUUID(salonId || getSalonId());
    try {
      const { data, error } = await client
        .from('tenant_subscriptions')
        .select('*')
        .or(`salon_id.eq.${validSalonId},tenant_id.eq.${validSalonId}`)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) return null;
      return data ? toCamel(data) : null;
    } catch (e) {
      return null;
    }
  },

  async recordTenantSubscription(record: {
    id?: string;
    salonId: string;
    planId?: string;
    status: 'active' | 'trial' | 'expired' | 'pending_payment' | 'suspended';
    startDate: string;
    endDate: string;
    totalBranches?: number;
    totalEmployees?: number;
    billingCycle?: string;
    currency?: string;
    paidAmount?: number;
    paymentMethod?: string;
    notes?: string;
  }): Promise<boolean> {
    const client = sb();
    if (!client) return false;
    try {
      const validSalonId = toSalonUUID(record.salonId);
      if (!validSalonId) return false;
      const subId = record.id || ('SUB-' + Math.random().toString(36).substring(2, 9).toUpperCase());
      const nowIso = new Date().toISOString();
      const validPlans = ['starter', 'growth', 'enterprise'];
      let targetPlan = (record.planId || 'growth').toLowerCase();
      if (!validPlans.includes(targetPlan)) {
        targetPlan = 'growth';
      }

      const snap = {
        id: subId,
        salon_id: validSalonId,
        tenant_id: validSalonId,
        plan_id: targetPlan,
        status: record.status,
        start_date: record.startDate,
        end_date: record.endDate,
        total_branches: record.totalBranches || 1,
        total_employees: record.totalEmployees || 10,
        billing_cycle: record.billingCycle || '1m',
        currency: record.currency || 'SAR',
        paid_amount: record.paidAmount !== undefined ? Number(record.paidAmount) : 0,
        payment_method: record.paymentMethod || 'cash',
        notes: record.notes || null,
        created_at: nowIso,
        updated_at: nowIso
      };
      const { error } = await client.from('tenant_subscriptions').insert(snap);
      if (error) {
        console.warn('DB.recordTenantSubscription error:', error.message);
        return false;
      }
      return true;
    } catch (e) {
      console.warn('DB.recordTenantSubscription exception:', e);
      return false;
    }
  },

  async fetchTenantSubscriptions(salonId?: string): Promise<any[]> {
    const client = sb();
    if (!client) return [];
    try {
      let query = client.from('tenant_subscriptions').select('*').order('created_at', { ascending: false });
      if (salonId) {
        const validSalonId = toSalonUUID(salonId);
        if (validSalonId) {
          query = query.or(`salon_id.eq.${validSalonId},tenant_id.eq.${validSalonId}`);
        }
      }
      const { data, error } = await query;
      if (!error && data) {
        return data.map(toCamel);
      }
    } catch (e) {}
    return [];
  },

  async extendSalonTrialDB(salonId: string, days: number = 7, targetPlan?: string): Promise<any> {
    const { SubscriptionService } = await import('./subscriptionService');
    const client = sb();
    const validSalonId = toSalonUUID(salonId);
    const salons = SubscriptionService.getSalons();
    const salon = salons.find(s => s.id === salonId);

    const currentEnd = new Date(salon?.subscriptionEndDate || Date.now());
    const baseDate = currentEnd > new Date() ? currentEnd : new Date();
    const newEnd = new Date(baseDate.getTime() + days * 24 * 3600 * 1000);
    const newEndStr = newEnd.toISOString().split('T')[0];
    const effectivePlan = targetPlan || salon?.subscriptionPlan || 'pro';
    const trialDays = (Number(salon?.trialDays) || 7) + days;

    const updates = {
      subscription_status: 'trial',
      subscription_plan: effectivePlan,
      subscription_end_date: newEndStr,
      trial_days: trialDays,
      is_active: true,
      updated_at: new Date().toISOString()
    };

    if (client && validSalonId) {
      try {
        await client.from('salons').update(updates).eq('id', validSalonId);
        await this.recordTenantSubscription({
          salonId: validSalonId,
          planId: effectivePlan,
          status: 'trial',
          startDate: baseDate.toISOString().split('T')[0],
          endDate: newEndStr,
          totalBranches: salon?.maxBranches || 1,
          totalEmployees: salon?.maxUsers || 10,
          billingCycle: 'trial',
          currency: salon?.currency || 'SAR',
          paidAmount: 0,
          paymentMethod: 'free_trial',
          notes: `تمديد الفترة التجريبية بواسطة المبرمج (+${days} أيام) - الباقة: ${effectivePlan}`
        });
      } catch (e) {
        console.warn('DB.extendSalonTrialDB error:', e);
      }
    }

    await this.updateSalonSubscription(validSalonId || salonId, {
      subscriptionStatus: 'trial',
      subscriptionEndDate: newEndStr,
      isSalonActive: true
    });

    return SubscriptionService.updateSalon(salonId, {
      subscriptionStatus: 'trial',
      subscriptionPlan: effectivePlan as any,
      subscriptionEndDate: newEndStr,
      trialDays,
      isActive: true
    });
  },

  async calculateBranchProrationRPC(tenantId: string, additionalBranches: number, currency: string = 'EGP') {
    const client = sb();
    if (client) {
      try {
        const { data, error } = await client.rpc('rpc_calculate_branch_addon_proration', {
          p_tenant_id: toSalonUUID(tenantId),
          p_additional_branches: additionalBranches,
          p_currency: currency
        });
        if (!error && data && data.success) {
          return data;
        }
      } catch (e) {}
    }
    // Frontend fallback proration calculation
    const monthlyRate = currency.toUpperCase() === 'USD' ? 10 : 300;
    const dailyRate = monthlyRate / 30;
    const daysRemaining = 30;
    const proratedAmount = Math.round(dailyRate * daysRemaining * additionalBranches * 100) / 100;
    return {
      success: true,
      daysRemaining,
      monthlyRatePerBranch: monthlyRate,
      proratedAmount,
      currency
    };
  },

  async activateOrRenewSubscriptionRPC(params: {
    tenantId: string;
    planId: string;
    billingCycle: string;
    additionalBranches?: number;
    currency?: string;
    paidAmount?: number;
    paymentMethod?: string;
    notes?: string;
    status?: 'active' | 'pending_payment';
  }) {
    const client = sb();
    const validSalonId = toSalonUUID(params.tenantId || getSalonId());
    const reqStatus = params.status || 'pending_payment';

    if (client) {
      try {
        const { data, error } = await client.rpc('rpc_activate_or_renew_subscription', {
          p_tenant_id: validSalonId,
          p_plan_id: params.planId,
          p_billing_cycle: params.billingCycle,
          p_additional_branches: params.additionalBranches || 0,
          p_currency: params.currency || 'EGP',
          p_paid_amount: params.paidAmount || 0,
          p_payment_method: params.paymentMethod || 'bank_transfer',
          p_notes: params.notes || null,
          p_status: reqStatus
        });
        if (!error && data) return data;
      } catch (e) {
        console.warn('RPC rpc_activate_or_renew_subscription failed, using client fallback', e);
      }
    }
    // Fallback:
    try {
      const months = params.billingCycle === '1m' ? 1 : params.billingCycle === '3m' ? 3 : params.billingCycle === '12m' ? 12 : 6;
      const end = new Date(Date.now() + months * 30 * 86400000).toISOString().split('T')[0];
      const subId = 'SUB-' + Math.random().toString(36).substring(2, 8).toUpperCase();

      // CRITICAL SECURITY: ONLY update salons table if status is strictly 'active' (programmer authorized)
      // Normal tenant renewal requests MUST NEVER activate or extend the salons table directly!
      if (reqStatus === 'active' && client) {
        await client.from('salons').update({
          subscription_status: 'active',
          subscription_plan: params.planId,
          subscription_start_date: new Date().toISOString().split('T')[0],
          subscription_end_date: end,
          is_active: true
        }).eq('id', validSalonId);
      }
      return { 
        success: true, 
        subscriptionId: subId, 
        status: reqStatus, 
        endDate: end,
        message: reqStatus === 'active'
          ? 'تم تفعيل وتنشيط الاشتراك رسمياً بنجاح'
          : 'تم تسجيل طلب الاشتراك وبانتظار تأكيد السداد واعتماده من إدارة المنظومة'
      };
    } catch (e) {
      return { success: false, error: e };
    }
  },

  // ---- دوال المبرمج لإدارة الاشتراكات والطلبات وتصحيح الحالات ----

  async fetchPendingSubscriptions(): Promise<any[]> {
    const client = sb(); if (!client) return [];
    try {
      const { data, error } = await client
        .from('tenant_subscriptions')
        .select('*')
        .eq('status', 'pending_payment')
        .order('created_at', { ascending: false });
      if (!error && data) {
        return data.map(toCamel);
      }
    } catch (e) {}
    return [];
  },

  async approvePendingSubscription(subscriptionId: string, salonId: string): Promise<boolean> {
    const client = sb(); if (!client) return false;
    const validSalonId = toSalonUUID(salonId);
    try {
      // 1. Get subscription details
      const { data: sub } = await client
        .from('tenant_subscriptions')
        .select('*')
        .eq('id', subscriptionId)
        .maybeSingle();

      const subPlan = sub?.plan_id || 'growth';
      const subEnd = sub?.end_date || new Date(Date.now() + 180 * 86400000).toISOString().split('T')[0];
      const maxBranches = sub?.total_branches || 1;
      const maxUsers = sub?.total_employees || 10;

      // 2. Mark subscription as active
      await client
        .from('tenant_subscriptions')
        .update({ status: 'active', updated_at: new Date().toISOString() })
        .eq('id', subscriptionId);

      // 3. Update salon table
      await client
        .from('salons')
        .update({
          subscription_status: 'active',
          subscription_plan: subPlan,
          subscription_end_date: subEnd,
          max_branches: maxBranches,
          max_users: maxUsers,
          is_active: true,
          updated_at: new Date().toISOString()
        })
        .eq('id', validSalonId);

      // 4. Update app_settings
      await this.updateSalonSubscription(validSalonId, {
        subscriptionStatus: 'active',
        subscriptionEndDate: subEnd,
        isSalonActive: true
      });

      return true;
    } catch (e) {
      console.error('Error approving pending subscription:', e);
      return false;
    }
  },

  async cancelPendingSubscription(subscriptionId: string): Promise<boolean> {
    const client = sb(); if (!client) return false;
    try {
      await client
        .from('tenant_subscriptions')
        .update({ status: 'cancelled', updated_at: new Date().toISOString() })
        .eq('id', subscriptionId);
      return true;
    } catch (e) {
      return false;
    }
  },

  async resetSalonToTrialDB(salonId: string, trialDays: number = 7, plan?: string): Promise<any> {
    const { SubscriptionService } = await import('./subscriptionService');
    const client = sb();
    const validSalonId = toSalonUUID(salonId);
    const salons = SubscriptionService.getSalons();
    const existingSalon = salons.find(s => s.id === salonId);
    const targetPlan = plan || existingSalon?.subscriptionPlan || 'pro';
    const startDate = new Date().toISOString().split('T')[0];
    const endDate = new Date(Date.now() + trialDays * 86400000).toISOString().split('T')[0];

    const updates = {
      subscription_status: 'trial',
      subscription_plan: targetPlan,
      subscription_start_date: startDate,
      subscription_end_date: endDate,
      trial_days: trialDays,
      is_active: true,
      updated_at: new Date().toISOString()
    };

    if (client) {
      try {
        await client.from('salons').update(updates).eq('id', validSalonId);
        const subId = 'SUB-TR-' + Math.random().toString(36).substring(2, 7).toUpperCase();
        await client.from('tenant_subscriptions').insert({
          id: subId,
          salon_id: validSalonId,
          tenant_id: validSalonId,
          plan_id: targetPlan,
          status: 'trial',
          start_date: startDate,
          end_date: endDate,
          total_branches: 1,
          total_employees: 5,
          billing_cycle: 'trial',
          currency: 'SAR',
          paid_amount: 0,
          payment_method: 'free_trial',
          notes: `إعادة إلى الفترة التجريبية بواسطة المبرمج (${trialDays} أيام) - الباقة: ${targetPlan}`
        });
      } catch (e) {
        console.warn('DB update failed during reset to trial:', e);
      }
    }

    await this.updateSalonSubscription(validSalonId, {
      subscriptionStatus: 'trial',
      subscriptionEndDate: endDate,
      isSalonActive: true
    });

    return SubscriptionService.updateSalon(salonId, {
      subscriptionStatus: 'trial',
      subscriptionPlan: plan as any,
      subscriptionStartDate: startDate,
      subscriptionEndDate: endDate,
      trialDays,
      isActive: true
    });
  },

  async expireSalonSubscriptionDB(salonId: string, reason: string = 'إلغاء الاشتراك من لوحة المبرمج'): Promise<any> {
    const { SubscriptionService } = await import('./subscriptionService');
    const client = sb();
    const validSalonId = toSalonUUID(salonId);
    const yesterday = new Date(Date.now() - 86400000).toISOString().split('T')[0];

    const updates = {
      subscription_status: 'expired',
      subscription_end_date: yesterday,
      is_active: false,
      updated_at: new Date().toISOString()
    };

    if (client) {
      try {
        await client.from('salons').update(updates).eq('id', validSalonId);
        await client.from('tenant_subscriptions')
          .update({ status: 'expired', notes: reason, updated_at: new Date().toISOString() })
          .or(`salon_id.eq.${validSalonId},tenant_id.eq.${validSalonId}`)
          .in('status', ['active', 'trial', 'pending_payment']);
      } catch (e) {
        console.warn('DB update failed during cancel subscription:', e);
      }
    }

    await this.updateSalonSubscription(validSalonId, {
      subscriptionStatus: 'expired',
      subscriptionEndDate: yesterday,
      isSalonActive: false
    });

    return SubscriptionService.updateSalon(salonId, {
      subscriptionStatus: 'expired',
      subscriptionEndDate: yesterday,
      isActive: false
    });
  },

  // ============================================================
  // تحميل البيانات الأساسية فقط (Auth, Settings, POS Catalog) بسرعة خارقة
  // ============================================================
  async loadEssentialData(salonId: string) {
    const client = sb();
    if (!client) return null;

    const validSalonId = toSalonUUID(salonId);
    console.log('[Fast Startup] تحميل البيانات الأساسية للصالون:', validSalonId);
    
    // Fetch ONLY core catalog needed for instant POS & startup concurrently (suppliers/purchases load lazily)
    const [categories, services, employees, clients, products] = await Promise.all([
      DB.fetchAll<any>('categories', undefined, validSalonId),
      DB.fetchAll<any>('services', undefined, validSalonId),
      DB.fetchAll<any>('employees', undefined, validSalonId),
      DB.fetchAll<any>('clients', undefined, validSalonId),
      DB.fetchAll<any>('products', undefined, validSalonId),
    ]);

    return {
      categories,
      services,
      employees,
      clients,
      products
    };
  },

  // ============================================================
  // تحميل بيانات قسم معين عند فتحه (Lazy Load per Tab)
  // ============================================================
  async loadSectionData(section: string, salonId: string) {
    const client = sb();
    if (!client) return {};
    const validSalonId = toSalonUUID(salonId);

    switch (section) {
      case 'invoices': {
        const invoices = await DB.fetchAll<any>('invoices', undefined, validSalonId);
        return { invoices };
      }
      case 'transactions':
      case 'treasury':
      case 'expenses': {
        const [transactions, custodies] = await Promise.all([
          DB.fetchAll<any>('transactions', undefined, validSalonId),
          DB.fetchAll<any>('employee_custodies', undefined, validSalonId)
        ]);
        return { transactions, custodies };
      }
      case 'barber_portal': {
        const [bookings, invoices, clients, fingerprintLogs, tips] = await Promise.all([
          DB.fetchAll<any>('bookings', undefined, validSalonId),
          DB.fetchAll<any>('invoices', undefined, validSalonId),
          DB.fetchAll<any>('clients', undefined, validSalonId),
          DB.fetchAll<any>('fingerprint_logs', undefined, validSalonId),
          DB.fetchAll<any>('tips', undefined, validSalonId)
        ]);
        return { bookings, invoices, clients, fingerprintLogs, tips };
      }
      case 'bookings': {
        const bookings = await DB.fetchAll<any>('bookings', undefined, validSalonId);
        return { bookings };
      }
      case 'clients': {
        const clients = await DB.fetchAll<any>('clients', undefined, validSalonId);
        return { clients };
      }
      case 'dashboard':
      case 'reports': {
        const [invoices, transactions, bookings, purchaseInvoices, supplierPayments, suppliers, fingerprintLogs] = await Promise.all([
          DB.fetchAll<any>('invoices', undefined, validSalonId),
          DB.fetchAll<any>('transactions', undefined, validSalonId),
          DB.fetchAll<any>('bookings', undefined, validSalonId),
          DB.fetchAll<any>('purchase_invoices', undefined, validSalonId),
          DB.fetchAll<any>('supplier_payments', undefined, validSalonId),
          DB.fetchAll<any>('suppliers', undefined, validSalonId),
          DB.fetchAll<any>('fingerprint_logs', undefined, validSalonId)
        ]);
        return { invoices, transactions, bookings, purchaseInvoices, supplierPayments, suppliers, fingerprintLogs };
      }
      case 'hr':
      case 'employees': {
        const [fingerprintLogs, custodies, tips, emps] = await Promise.all([
          DB.fetchAll<any>('fingerprint_logs', undefined, validSalonId),
          DB.fetchAll<any>('employee_custodies', undefined, validSalonId),
          DB.fetchAll<any>('tips', undefined, validSalonId),
          DB.fetchAll<any>('employees', undefined, validSalonId)
        ]);
        return { fingerprintLogs, custodies, tips, employees: emps ? emps.map(dbEmployeeToApp) : [] };
      }
      case 'warehouse':
      case 'suppliers':
      case 'purchases':
      case 'inventory':
      case 'products': {
        const [suppliers, purchaseInvoices, supplierPayments, inventoryCounts, itemMovements, products, categories] = await Promise.all([
          DB.fetchAll<any>('suppliers', undefined, validSalonId),
          DB.fetchAll<any>('purchase_invoices', undefined, validSalonId),
          DB.fetchAll<any>('supplier_payments', undefined, validSalonId),
          DB.fetchAll<any>('inventory_counts', undefined, validSalonId),
          DB.fetchAll<any>('item_movements', undefined, validSalonId),
          DB.fetchAll<any>('products', undefined, validSalonId),
          DB.fetchAll<any>('categories', undefined, validSalonId)
        ]);
        return { suppliers, purchaseInvoices, supplierPayments, inventoryCounts, itemMovements, products, categories };
      }
      case 'partners': {
        const [partners, partnerTransactions] = await Promise.all([
          DB.fetchAll<any>('partners', undefined, validSalonId),
          DB.fetchAll<any>('partner_transactions', undefined, validSalonId)
        ]);
        return { partners, partnerTransactions };
      }
      case 'owner_portal':
      case 'owner': {
        const [
          invoices, 
          transactions, 
          bookings, 
          purchaseInvoices, 
          supplierPayments, 
          suppliers, 
          partners, 
          partnerTransactions, 
          employees, 
          clients,
          fingerprintLogs,
          users,
          settings
        ] = await Promise.all([
          DB.fetchAll<any>('invoices', undefined, validSalonId),
          DB.fetchAll<any>('transactions', undefined, validSalonId),
          DB.fetchAll<any>('bookings', undefined, validSalonId),
          DB.fetchAll<any>('purchase_invoices', undefined, validSalonId),
          DB.fetchAll<any>('supplier_payments', undefined, validSalonId),
          DB.fetchAll<any>('suppliers', undefined, validSalonId),
          DB.fetchPartners(validSalonId),
          DB.fetchPartnerTransactions(validSalonId),
          DB.fetchEmployees(validSalonId),
          DB.fetchAll<any>('clients', undefined, validSalonId),
          DB.fetchAll<any>('fingerprint_logs', undefined, validSalonId),
          DB.fetchUsers(validSalonId),
          DB.fetchSettings(validSalonId)
        ]);
        return { 
          invoices, 
          transactions, 
          bookings, 
          purchaseInvoices, 
          supplierPayments, 
          suppliers, 
          partners, 
          partnerTransactions, 
          employees, 
          clients,
          fingerprintLogs,
          users,
          settings
        };
      }
      case 'promotions':
      case 'promo_codes':
      case 'promo-codes': {
        const [promoCodes, promoCodeUsages] = await Promise.all([
          DB.fetchAll<any>('promo_codes', undefined, validSalonId),
          DB.fetchAll<any>('promo_code_usages', undefined, validSalonId)
        ]);
        return { promoCodes, promoCodeUsages };
      }
      case 'tips': {
        const tips = await DB.fetchAll<any>('tips', undefined, validSalonId);
        return { tips };
      }
      case 'fingerprint':
      case 'fingerprint_logs':
      case 'fingerprint-logs': {
        const fingerprintLogs = await DB.fetchAll<any>('fingerprint_logs', undefined, validSalonId);
        return { fingerprintLogs };
      }
      default:
        return {};
    }
  },

  // ============================================================
  // تحميل كل بيانات الصالون دفعة واحدة عند بدء التشغيل أو الطلب
  // ============================================================
  async loadAllData(salonId: string) {
    const client = sb();
    if (!client) return null;

    const validSalonId = toSalonUUID(salonId);
    console.log('جاري تحميل البيانات من Supabase للصالون:', validSalonId);
    const [
      categories, services, employees, clients,
      products, suppliers, invoices, transactions,
      bookings, purchaseInvoices, supplierPayments,
      inventoryCounts, itemMovements, partners,
      partnerTransactions, promoCodes, promoCodeUsages,
      tips, custodies, fingerprintLogs
    ] = await Promise.all([
      DB.fetchAll<any>('categories', undefined, validSalonId),
      DB.fetchAll<any>('services', undefined, validSalonId),
      DB.fetchAll<any>('employees', undefined, validSalonId),
      DB.fetchAll<any>('clients', undefined, validSalonId),
      DB.fetchAll<any>('products', undefined, validSalonId),
      DB.fetchAll<any>('suppliers', undefined, validSalonId),
      DB.fetchAll<any>('invoices', undefined, validSalonId),
      DB.fetchAll<any>('transactions', undefined, validSalonId),
      DB.fetchAll<any>('bookings', undefined, validSalonId),
      DB.fetchAll<any>('purchase_invoices', undefined, validSalonId),
      DB.fetchAll<any>('supplier_payments', undefined, validSalonId),
      DB.fetchAll<any>('inventory_counts', undefined, validSalonId),
      DB.fetchAll<any>('item_movements', undefined, validSalonId),
      DB.fetchAll<any>('partners', undefined, validSalonId),
      DB.fetchAll<any>('partner_transactions', undefined, validSalonId),
      DB.fetchAll<any>('promo_codes', undefined, validSalonId),
      DB.fetchAll<any>('promo_code_usages', undefined, validSalonId),
      DB.fetchAll<any>('tips', undefined, validSalonId),
      DB.fetchAll<any>('employee_custodies', undefined, validSalonId),
      DB.fetchAll<any>('fingerprint_logs', undefined, validSalonId),
    ]);

    console.log('تم تحميل جميع بيانات الصالون من Supabase بنجاح');
    return {
      categories, services, employees, clients,
      products, suppliers, invoices, transactions,
      bookings, purchaseInvoices, supplierPayments,
      inventoryCounts, itemMovements, partners,
      partnerTransactions, promoCodes, promoCodeUsages,
      tips, custodies, fingerprintLogs
    };
  }
};

// تحويل بيانات العميل من snake_case أو camelCase قاعدة البيانات إلى كيان Client في التطبيق
export function dbClientToApp(row: any) {
  if (!row) return {} as any;
  const pref = row.preferences || {};
  const branchIds = row.branchIds || row.branch_ids || pref.visitedBranchIds || pref.branchIds || (row.branch_id ? [row.branch_id] : (row.branchId ? [row.branchId] : []));
  return {
    id: row.id,
    salonId: row.salonId || row.salon_id,
    branchId: row.branchId || row.branch_id,
    branchIds: Array.isArray(branchIds) ? branchIds : [],
    name: row.name,
    phone: row.phone,
    email: row.email || '',
    dob: row.dob || '',
    dobDay: row.dobDay || row.dob_day || (row.dob ? String(new Date(row.dob).getDate()) : undefined),
    dobMonth: row.dobMonth || row.dob_month || (row.dob ? String(new Date(row.dob).getMonth() + 1) : undefined),
    clientType: (row.clientType || row.client_type) === 'foreigner' ? 'foreigner' : 'citizen',
    lastBirthdayGreetingAt: row.lastBirthdayGreetingAt || row.last_birthday_greeting_at || undefined,
    lastReactivationMessageAt: row.lastReactivationMessageAt || row.last_reactivation_message_at || undefined,
    loyaltyPoints: Number(row.loyaltyPoints ?? row.loyalty_points ?? 0),
    cashback: Number(row.cashbackBalance ?? row.cashback_balance ?? row.cashback ?? 0),
    tierLevel: row.tierLevel || row.tier_level || 'standard',
    isVip: toBool(row.isVip !== undefined ? row.isVip : row.is_vip),
    vipSince: row.vipSince || row.vip_since || '',
    vipNotes: row.vipNotes || row.vip_notes || '',
    referredByPhone: row.referredByPhone || row.referred_by_phone || '',
    hasUsedReferralReward: toBool(row.hasUsedReferralReward !== undefined ? row.hasUsedReferralReward : row.has_used_referral_reward),
    referralCount: Number(row.referralCount ?? row.referral_count ?? 0),
    referralTotalCashbackEarned: Number(row.referralTotalCashbackEarned ?? row.referral_total_cashback_earned ?? 0),
    notes: row.notes || '',
    isBlacklisted: toBool(row.isBlacklisted !== undefined ? row.isBlacklisted : row.is_blacklisted),
    blacklistReason: row.blacklistReason || row.blacklist_reason || '',
    lastVisit: row.lastVisit || row.last_visit || '',
    preferences: row.preferences || {},
    createdAt: row.createdAt || row.created_at || ''
  };
}

function parseJsonArray(val: any): any[] {
  if (!val) return [];
  if (Array.isArray(val)) return val;
  if (typeof val === 'string' && val.trim().length > 0) {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

// تحويل بيانات الموظف من قاعدة البيانات إلى كيان Employee في التطبيق
export function dbEmployeeToApp(row: any) {
  if (!row) return {} as any;
  const rawWeeklyOff = row.weeklyDaysOff ?? row.weekly_days_off;
  const hasExplicitWeeklyOff = rawWeeklyOff !== undefined && rawWeeklyOff !== null && rawWeeklyOff !== '';
  const parsedWeeklyOff = parseJsonArray(rawWeeklyOff);

  // Extract ID Card Image, Notes, and exact SalaryType from direct columns or fallback JSON in notes
  let idCardImg = row.idCardImageUrl || row.id_card_image_url || '';
  let parsedSalaryType: string | undefined = undefined;
  if (typeof row.notes === 'string' && row.notes.trim().startsWith('{')) {
    try {
      const parsedNotes = JSON.parse(row.notes);
      if (!idCardImg && parsedNotes.idCardImageUrl) {
        idCardImg = parsedNotes.idCardImageUrl;
      }
      if (parsedNotes.salaryType && typeof parsedNotes.salaryType === 'string') {
        parsedSalaryType = parsedNotes.salaryType;
      }
    } catch (_) {}
  }

  return {
    id: row.id,
    salonId: row.salonId || row.salon_id,
    branchId: row.branchId || row.branch_id,
    name: row.name,
    phone: row.phone || '',
    email: row.email || '',
    avatarUrl: row.avatarUrl || row.avatar_url || '',
    nationalId: row.nationalId || row.national_id || '',
    idCardImageUrl: idCardImg,
    publicBio: row.publicBio || row.public_bio || '',
    hasOnlineAccount: toBool(row.hasOnlineAccount !== undefined ? row.hasOnlineAccount : row.has_online_account),
    username: row.username || '',
    userId: row.userId || row.user_id || '',
    role: row.role || 'حلاق / كوافير',
    basicSalary: Number(row.basicSalary ?? row.basic_salary ?? row.baseSalary ?? row.base_salary ?? 0) || 0,
    baseSalary: Number(row.baseSalary ?? row.base_salary ?? row.basicSalary ?? row.basic_salary ?? 0) || 0,
    fingerprintCode: row.fingerprintCode || row.fingerprint_code || '',
    commissionRate: Number(row.commissionRate ?? row.commission_rate ?? 0),
    commissionModel: row.commissionModel || row.commission_model || (Number(row.commissionRate ?? row.commission_rate ?? 0) === 0 ? 'none' : 'fixed_rate'),
    commissionTiers: parseJsonArray(row.commissionTiers ?? row.commission_tiers),
    target: Number(row.target ?? row.target_amount ?? row.targetAmount ?? 5000),
    targetAmount: Number(row.targetAmount ?? row.target_amount ?? row.target ?? 5000),
    targetType: row.targetType || row.target_type || 'monthly',
    dailyTargetAmount: Number(row.dailyTargetAmount ?? row.daily_target_amount ?? (row.target_type === 'daily' ? (row.target ?? row.target_amount ?? 300) : 0)),
    dailyTargetMethod: (row.dailyTargetMethod || row.daily_target_method || 'excess_only') as 'excess_only' | 'full_amount' | 'salary_multiplier',
    dailyTargetMultiplier: Number(row.dailyTargetMultiplier ?? row.daily_target_multiplier ?? row.targetSalaryMultiplier ?? row.target_salary_multiplier ?? 1),
    monthlyTargetAmount: Number(row.monthlyTargetAmount ?? row.monthly_target_amount ?? (row.target_type !== 'daily' ? (row.target ?? row.target_amount ?? 5000) : 5000)),
    monthlyTargetMethod: (row.monthlyTargetMethod || row.monthly_target_method || 'deduct_salary') as 'deduct_salary' | 'gross_sales' | 'salary_multiplier',
    monthlyTargetMultiplier: Number(row.monthlyTargetMultiplier ?? row.monthly_target_multiplier ?? row.targetSalaryMultiplier ?? row.target_salary_multiplier ?? 1),
    targetSalaryMultiplier: Number(row.targetSalaryMultiplier ?? row.target_salary_multiplier ?? row.monthlyTargetMultiplier ?? row.monthly_target_multiplier ?? row.dailyTargetMultiplier ?? row.daily_target_multiplier ?? 1),
    targetCommissionRate: Number(row.targetCommissionRate ?? row.target_commission_rate ?? row.commissionRate ?? row.commission_rate ?? 0),
    availableVacations: Number(row.availableVacations ?? row.available_vacations ?? 21),
    salaryType: parsedSalaryType || row.salaryType || row.salary_type || 'salary',
    allowDualCommission: toBool(row.allowDualCommission !== undefined ? row.allowDualCommission : row.allow_dual_commission),
    checkInTime: row.checkInTime || row.check_in_time || '09:00',
    checkOutTime: row.checkOutTime || row.check_out_time || '23:00',
    weeklyDaysOff: hasExplicitWeeklyOff ? parsedWeeklyOff : ['Friday'],
    isActive: row.isActive !== false && row.is_active !== false && row.is_active !== '0' && row.is_active !== 0,
    isBlacklisted: toBool(row.isBlacklisted !== undefined ? row.isBlacklisted : row.is_blacklisted),
    blacklistReason: row.blacklistReason || row.blacklist_reason || '',
    financialRecords: parseJsonArray(row.financialRecords ?? row.financial_records),
    leaveRecords: parseJsonArray(row.leaveRecords ?? row.leave_records),
    salaryHistory: parseJsonArray(row.salaryHistory ?? row.salary_history),
    shiftScheduleHistory: parseJsonArray(row.shiftScheduleHistory ?? row.shift_schedule_history),
    permissionRecords: parseJsonArray(row.permissionRecords ?? row.permission_records),
    endOfService: row.endOfService || row.end_of_service || null
  };
}

// تحويل بيانات الخدمة من قاعدة البيانات إلى كيان ServiceItem في التطبيق
export function dbServiceToApp(row: any) {
  const price = Number(row.price) || 0;
  const rawDiscount = Number(row.discountPrice ?? row.discount_price);
  const validDiscount = (!isNaN(rawDiscount) && rawDiscount > 0 && rawDiscount < price) ? rawDiscount : undefined;
  const rawDesc = String(row.description || '');
  const estMatch = rawDesc.match(/\[EST_COST:(fixed|percentage):([0-9.]+)\]/);
  const parsedEstType = estMatch ? (estMatch[1] as 'fixed' | 'percentage') : undefined;
  const parsedEstVal = estMatch ? Number(estMatch[2]) : undefined;

  return {
    id: row.id, 
    salonId: row.salonId || row.salon_id, 
    branchId: row.branchId || row.branch_id,
    branchCode: row.branchCode || row.branch_code || undefined,
    categoryId: row.categoryId || row.category_id || row.category || '',
    name: row.name, 
    price: price, 
    price2: (row.price2 !== undefined && row.price2 !== null && row.price2 !== '') 
      ? Number(row.price2) 
      : ((row.price_2 !== undefined && row.price_2 !== null && row.price_2 !== '') ? Number(row.price_2) : undefined),
    price3: (row.price3 !== undefined && row.price3 !== null && row.price3 !== '') 
      ? Number(row.price3) 
      : ((row.price_3 !== undefined && row.price_3 !== null && row.price_3 !== '') ? Number(row.price_3) : undefined),
    foreignerPrice: (row.foreignerPrice !== undefined && row.foreignerPrice !== null && row.foreignerPrice !== '') 
      ? Number(row.foreignerPrice) 
      : ((row.foreigner_price !== undefined && row.foreigner_price !== null && row.foreigner_price !== '') ? Number(row.foreigner_price) : undefined),
    discountPrice: validDiscount,
    employeeCommissionPercentage: Number(row.employeeCommissionPercentage ?? row.employee_commission_percentage ?? row.commissionRate ?? row.commission_rate ?? 0),
    employeeCommissionAmount: Number(row.employeeCommissionAmount ?? row.employee_commission_amount ?? row.commissionAmount ?? row.commission_amount ?? 0),
    commissionableAmount: (row.commissionableAmount !== undefined && row.commissionableAmount !== null && row.commissionableAmount !== '') 
      ? Number(row.commissionableAmount) 
      : ((row.commissionable_amount !== undefined && row.commissionable_amount !== null && row.commissionable_amount !== '') ? Number(row.commissionable_amount) : undefined),
    estimatedCostType: ((row.estimatedCostType || row.estimated_cost_type || parsedEstType) === 'percentage' ? 'percentage' : 'fixed') as 'fixed' | 'percentage',
    estimatedCostValue: Number(row.estimatedCostValue ?? row.estimated_cost_value ?? parsedEstVal ?? 0) || 0,
    isTargetExempt: Boolean(row.isTargetExempt ?? row.is_target_exempt),
    referralCommissionType: row.referralCommissionType || row.referral_commission_type || 'percentage',
    referralCommissionAmount: Number(row.referralCommissionAmount ?? row.referral_commission_amount ?? 0),
    cashbackPercentage: Number(row.cashbackPercentage ?? row.cashback_percentage ?? 0),
    clientReferralCashbackType: row.clientReferralCashbackType || row.client_referral_cashback_type || 'percentage',
    clientReferralCashbackAmount: Number(row.clientReferralCashbackAmount ?? row.client_referral_cashback_amount ?? 0),
    durationMinutes: row.durationMinutes ?? 30, 
    barcode: row.barcode || '',
    imageUrl: row.imageUrl || row.image_url || '',
    isActive: row.isActive !== false, 
    type: row.type || 'service',
    isPriority: row.isPriority ?? row.is_priority ?? false,
    cardColor: row.cardColor || row.card_color || '',
    priorityOrder: row.priorityOrder ?? row.priority_order ?? 0,
    branchPrices: row.branchPrices || row.branch_prices || {},
    branchForeignerPrices: row.branchForeignerPrices || row.branch_foreigner_prices || {}
  };
}

// تحويل بيانات المستخدم من قاعدة البيانات إلى كيان AppUser في التطبيق
export function dbUserToApp(row: any): any {
  if (!row) return {} as any;
  const c = toCamel(row);
  const isMakeupArtist = c.role === 'makeup_artist' || (Array.isArray(c.screens) && c.screens.includes('makeup_artist_portal') && c.screens.length === 1);
  const role = isMakeupArtist 
    ? 'makeup_artist' 
    : ((c.role === 'kiosk' || (Array.isArray(c.screens) && c.screens.includes('kiosk') && c.screens.length === 1)) ? 'kiosk' : (c.role || 'cashier'));
  
  // Parse screens
  let screens = c.screens;
  if (typeof screens === 'string') {
    try { screens = JSON.parse(screens); } catch { screens = null; }
  }
  if (!Array.isArray(screens)) {
    screens = (role === 'programmer' || role === 'admin' || role === 'owner') ? ['*'] : null;
  } else if (role !== 'programmer' && role !== 'admin' && role !== 'owner') {
    screens = screens.filter((s: string) => s !== '*');
  }

  // Parse actions / permissions
  let actions = c.actions || c.permissions;
  if (typeof actions === 'string') {
    try { actions = JSON.parse(actions); } catch { actions = null; }
  }
  if (!Array.isArray(actions)) {
    actions = (role === 'programmer' || role === 'admin' || role === 'owner') ? ['*'] : null;
  } else if (role !== 'programmer' && role !== 'admin' && role !== 'owner') {
    actions = actions.filter((a: string) => a !== '*');
  }

  return {
    ...c,
    id: c.id,
    salonId: c.salonId,
    branchId: c.branchId,
    salonCode: c.salonCode,
    branchCode: c.branchCode,
    username: (c.username || '').trim().toLowerCase(),
    password: c.password || c.passwordHash || row.password_hash || '',
    name: c.name || c.username || 'مستخدم',
    email: c.email || '',
    phone: c.phone || '',
    role,
    customRoleId: c.customRoleId,
    employeeId: c.employeeId || row.employee_id || '',
    active: c.active !== false,
    screens,
    actions,
    avatar: c.avatar,
    integritySignature: c.integritySignature || c.securityHash || row.security_hash || row.integrity_signature || '',
    securityHash: c.securityHash || c.integritySignature || row.security_hash || row.integrity_signature || ''
  };
}

// تحويل بيانات المنتج من قاعدة البيانات إلى كيان Product في التطبيق
export function dbProductToApp(row: any): any {
  if (!row) return {} as any;
  const c = toCamel(row);
  return {
    id: c.id || row.id || '',
    name: c.name || row.name || '',
    categoryId: c.categoryId || row.category_id || '',
    sellPrice: Number(c.sellPrice ?? row.sell_price ?? row.retail_price ?? 0),
    price: Number(c.sellPrice ?? row.sell_price ?? row.retail_price ?? 0),
    costPrice: Number(c.costPrice ?? row.cost_price ?? 0),
    reorderLimit: Number(c.reorderLimit ?? row.reorder_limit ?? 5),
    openingStock: Number(c.openingStock ?? row.opening_stock ?? 0),
    currentStock: Number(c.currentStock ?? row.current_stock ?? 0),
    commission: Number(c.commission ?? 0),
    barcode: c.barcode || row.barcode || '',
    productType: (c.productType || row.product_type || 'for_sale') as 'for_sale' | 'raw_material',
    salonId: c.salonId || row.salon_id || undefined,
    branchId: c.branchId || row.branch_id || undefined,
    branchCode: c.branchCode || row.branch_code || undefined,
    branchStocks: c.branchStocks || row.branch_stocks || {},
    branchReorderLimits: c.branchReorderLimits || row.branch_reorder_limits || {},
    isActive: c.isActive !== false && row.is_active !== false
  };
}

// تحويل بيانات الحجز من قاعدة البيانات إلى كيان Booking موحد ومكتمل في التطبيق
export function dbBookingToApp(row: any): any {
  if (!row) return {} as any;
  const c = toCamel(row);

  let services = c.services || row.services || [];
  if (typeof services === 'string') {
    try { services = JSON.parse(services); } catch { services = []; }
  }
  if (!Array.isArray(services)) services = [];
  services = services.map((s: any) => ({
    ...s,
    quantity: Math.max(1, Number(s.quantity) || 1)
  }));

  let advancePayments = c.advancePayments || row.advance_payments || [];
  if (typeof advancePayments === 'string') {
    try { advancePayments = JSON.parse(advancePayments); } catch { advancePayments = []; }
  }
  if (!Array.isArray(advancePayments)) advancePayments = [];

  // Date & Time formatting with Timezone support
  let date = c.date || row.date || '';
  if (typeof date === 'string' && date.includes('T')) {
    date = date.split('T')[0];
  }

  let time = c.time || row.time || '';
  const rawStartTime = c.startTime || row.start_time;
  const rawEndTime = c.endTime || row.end_time;
  const tz = c.timezone || row.timezone || getSalonTimezone();

  if (rawStartTime && typeof rawStartTime === 'string' && (rawStartTime.endsWith('Z') || rawStartTime.includes('+'))) {
    try {
      const local = utcToSalonLocal(rawStartTime, tz);
      if (!date) date = (local as any).date || local.dateStr;
      if (!time) time = (local as any).time || local.timeStr;
    } catch {}
  } else if (!time) {
    if (typeof rawStartTime === 'string' && rawStartTime.includes('T')) {
      time = rawStartTime.split('T')[1]?.slice(0, 5) || '10:00';
    } else if (typeof rawStartTime === 'string') {
      time = rawStartTime.slice(0, 5);
    } else {
      time = '10:00';
    }
  }

  const rawStatus = (c.status || row.status || 'pending').toString().toLowerCase();
  const rawNotes = (c.notes || row.notes || '').toString();
  const rawInternalNotes = (c.internalNotes || row.internal_notes || row.internalNotes || '').toString();
  const combinedNotes = `${rawNotes} ${rawInternalNotes}`;
  const isPostponedTagged = combinedNotes.includes('[STATUS:POSTPONED]');
  const isPostponed = rawStatus === 'postponed' || isPostponedTagged;
  const effectiveStatus = isPostponed ? 'postponed' : (rawStatus || 'pending');

    // Makeup Artist Collaboration metadata
    let artistId = c.artistId || row.artist_id || undefined;
    let artistName = c.artistName || row.artist_name || undefined;
    let depositStatus = c.depositStatus || row.deposit_status || undefined;
    let depositTransferMethod = c.depositTransferMethod || row.deposit_transfer_method || undefined;
    let depositTransferNotes = c.depositTransferNotes || row.deposit_transfer_notes || undefined;
    let depositTransferRequestedAt = c.depositTransferRequestedAt || row.deposit_transfer_requested_at || undefined;
    let depositReceivedAt = c.depositReceivedAt || row.deposit_received_at || undefined;
    let depositReceivedBy = c.depositReceivedBy || row.deposit_received_by || undefined;
    let depositReceivedTreasuryId = c.depositReceivedTreasuryId || row.deposit_received_treasury_id || undefined;

    if (rawInternalNotes && rawInternalNotes.includes('[MUA:')) {
      const match = rawInternalNotes.match(/\[MUA:([^\]]+)\]/);
      if (match && match[1]) {
        const parts = match[1].split('|');
        if (!artistId) artistId = parts[0] || undefined;
        if (!artistName) artistName = parts[1] || undefined;
        if (!depositStatus) depositStatus = (parts[2] as any) || undefined;
        if (!depositTransferMethod) depositTransferMethod = parts[3] || undefined;
        if (!depositTransferNotes) depositTransferNotes = parts[4] || undefined;
        if (!depositReceivedAt) depositReceivedAt = parts[5] || undefined;
        if (!depositReceivedTreasuryId) depositReceivedTreasuryId = parts[6] || undefined;
      }
    }

    return {
      ...c,
      id: c.id || row.id,
      salonId: c.salonId || row.salon_id,
      branchId: c.branchId || row.branch_id,
      clientName: c.clientName || row.client_name || c.customerName || row.customer_name || 'عميل نقدي',
      phone: c.phone || row.phone || c.clientPhone || row.client_phone || c.customerPhone || row.customer_phone || '',
      customerId: c.customerId || c.clientId || row.client_id || undefined,
      customerEmail: c.customerEmail || row.customer_email || '',
      date,
      time,
      status: effectiveStatus,
      advancePayments,
      services,
      totalAmount: Number(c.totalAmount ?? row.total_amount ?? c.totalPrice ?? row.total_price ?? 0),
      notes: rawNotes,
      internalNotes: rawInternalNotes,
      artistId,
      artistName,
      depositStatus: depositStatus || (artistId ? 'in_artist_custody' : undefined),
      depositTransferMethod,
      depositTransferNotes,
      depositTransferRequestedAt,
      depositReceivedAt,
      depositReceivedBy,
      depositReceivedTreasuryId,
    postponedAt: c.postponedAt || row.postponed_at || (effectiveStatus === 'postponed' ? (c.updatedAt || row.updated_at || c.createdAt || row.created_at) : undefined),
    postponedBy: c.postponedBy || row.postponed_by || undefined,
    postponedReason: c.postponedReason || row.postponed_reason || undefined,
    source: c.source || row.source || 'pos',
    bookingCode: c.bookingCode || row.booking_code || '',
    queueNumber: c.queueNumber || row.queue_number || undefined,
    location: c.location || row.location || '',
    isPaid: Boolean(c.isPaid ?? row.is_paid),
    invoiceId: c.invoiceId || row.invoice_id || undefined,
    createdAt: c.createdAt || row.created_at || (row.created_at ? new Date(row.created_at).toISOString() : undefined),
    createdBy: c.createdBy || row.created_by_name || row.created_by || c.createdByName || undefined,
    createdById: c.createdById || row.created_by_id || undefined,
    updatedAt: c.updatedAt || row.updated_at || (row.updated_at ? new Date(row.updated_at).toISOString() : undefined),
    isModified: Boolean(c.isModified || row.is_modified || (c.updatedAt && c.createdAt && c.updatedAt !== c.createdAt)),
    updatedBy: c.updatedBy || row.updated_by_name || row.updated_by || c.updatedByName || undefined,
    updatedById: c.updatedById || row.updated_by_id || undefined,
    discountType: c.discountType || row.discount_type || undefined,
    discountValue: c.discountValue !== undefined ? Number(c.discountValue) : (row.discount_value !== null && row.discount_value !== undefined ? Number(row.discount_value) : undefined),
    discountAmount: c.discountAmount !== undefined ? Number(c.discountAmount) : (row.discount_amount !== null && row.discount_amount !== undefined ? Number(row.discount_amount) : undefined),
    paidDeposit: c.paidDeposit !== undefined ? Number(c.paidDeposit) : (row.paid_deposit !== null && row.paid_deposit !== undefined ? Number(row.paid_deposit) : (Array.isArray(advancePayments) ? advancePayments.reduce((s: number, p: any) => s + (Number(p.amount) || 0), 0) : 0)),
    isDepositRefunded: Boolean(c.isDepositRefunded ?? row.is_deposit_refunded),
    depositRefundedAt: c.depositRefundedAt || row.deposit_refunded_at || (row.deposit_refunded_at ? new Date(row.deposit_refunded_at).toISOString() : undefined),
    depositRefundedBy: c.depositRefundedBy || row.deposit_refunded_by || undefined,
    depositRefundAmount: c.depositRefundAmount !== undefined ? Number(c.depositRefundAmount) : (row.deposit_refund_amount !== null && row.deposit_refund_amount !== undefined ? Number(row.deposit_refund_amount) : undefined),
    refundExpenseId: c.refundExpenseId || row.refund_expense_id || undefined,
    cancelledAt: c.cancelledAt || row.cancelled_at || (row.cancelled_at ? new Date(row.cancelled_at).toISOString() : undefined),
    cancelledBy: c.cancelledBy || row.cancelled_by || undefined,
    startTime: rawStartTime,
    endTime: rawEndTime,
    timezone: tz
  };
}

/**
 * حساب تاريخ معالجة البصمة (Processed Date):
 * إذا كان نوع الحركة انصراف (check_out) ووقت البصمة بين منتصف الليل (00:00) وحتى السادسة صباحاً (06:00)،
 * يُعتبر تاريخ الانصراف تابعاً للوردية السابقة (تاريخ أمس / اليوم السابق).
 * خلاف ذلك، يُعتبر تاريخ البصمة هو نفس تاريخ اليوم العادي.
 */
export function calculateFingerprintProcessedDate(timestampStr?: string, type?: string): string {
  if (!timestampStr) return new Date().toISOString().split('T')[0];
  const str = String(timestampStr).trim();
  const normalizedType = String(type || '').toLowerCase().replace('-', '_');
  const isCheckOut = normalizedType === 'check_out' || normalizedType === 'checkout';

  // 1. Try timezone-agnostic Regex extraction
  const match = str.match(/(\d{4})-(\d{2})-(\d{2})[T ](\d{1,2}):(\d{2})/);
  if (match) {
    const year = parseInt(match[1], 10);
    const month = parseInt(match[2], 10);
    const day = parseInt(match[3], 10);
    const hour = parseInt(match[4], 10);
    const minute = parseInt(match[5], 10);

    const isNightCheckout = isCheckOut && (hour >= 0 && (hour < 6 || (hour === 6 && minute === 0)));
    if (isNightCheckout) {
      const d = new Date(Date.UTC(year, month - 1, day));
      d.setUTCDate(d.getUTCDate() - 1);
      const y = d.getUTCFullYear();
      const m = String(d.getUTCMonth() + 1).padStart(2, '0');
      const dt = String(d.getUTCDate()).padStart(2, '0');
      return `${y}-${m}-${dt}`;
    }
    return `${match[1]}-${match[2]}-${match[3]}`;
  }

  // 2. Fallback to JS Date
  try {
    const d = new Date(str);
    if (!isNaN(d.getTime())) {
      const hours = d.getHours();
      const minutes = d.getMinutes();
      const isNightCheckout = isCheckOut && (hours >= 0 && (hours < 6 || (hours === 6 && minutes === 0)));
      if (isNightCheckout) {
        d.setDate(d.getDate() - 1);
      }
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const dt = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${dt}`;
    }
  } catch (e) {}

  return str.split('T')[0].split(' ')[0] || new Date().toISOString().split('T')[0];
}

export function getFingerprintProcessedDate(log: any): string {
  if (!log) return '';
  if (log.processedDate) return log.processedDate;
  if (log.processed_date) return log.processed_date;
  const ts = log.timestamp || log.logTime || log.log_time;
  return calculateFingerprintProcessedDate(ts, log.type);
}

export function dbCategoryToApp(row: any): any {
  if (!row) return {} as any;
  const c = toCamel(row);
  return {
    id: c.id || row.id || '',
    salonId: c.salonId || row.salon_id || undefined,
    branchId: c.branchId || row.branch_id || undefined,
    name: c.name || row.name || '',
    icon: c.icon || row.icon || 'Scissors',
    type: (c.type || row.type || 'service') as 'service' | 'product',
    isActive: c.isActive !== false && row.is_active !== false,
  };
}

// تحويل بيانات الفاتورة من قاعدة البيانات إلى كيان Invoice موحد ومكتمل في التطبيق
export function dbInvoiceToApp(row: any): any {
  if (!row) return {} as any;
  let items = row.items || [];
  if (typeof items === 'string') {
    try { items = JSON.parse(items); } catch { items = []; }
  }
  if (!Array.isArray(items)) items = [];

  let paymentMethods = row.paymentMethods || row.payment_methods || [];
  if (typeof paymentMethods === 'string') {
    try { paymentMethods = JSON.parse(paymentMethods); } catch { paymentMethods = []; }
  }
  if (!Array.isArray(paymentMethods)) paymentMethods = [];

  let rawStatus = row.status || 'completed';
  const hasRemainingDebt = Number(row.remaining ?? row.remaining_amount ?? row.remainingAmount ?? 0) > 0.01;
  const isMarkedDeferred = row.paymentMethod === 'deferred' || row.payment_method === 'deferred' || row.treasuryId === 'deferred' || row.treasury_id === 'deferred';
  if (rawStatus === 'completed' && hasRemainingDebt && isMarkedDeferred) {
    rawStatus = 'deferred';
  } else if (rawStatus === 'completed' && hasRemainingDebt && Number(row.paid ?? row.paid_amount ?? row.paidAmount ?? 0) > 0) {
    rawStatus = 'partially_paid';
  }

  const isDeferred = rawStatus === 'deferred';
  const isPartiallyPaid = rawStatus === 'partially_paid';

  let appPaid = 0;
  if (isDeferred) {
    appPaid = Number(row.paid ?? row.paid_amount ?? row.paidAmount ?? 0);
  } else if (isPartiallyPaid) {
    appPaid = Number(row.paid ?? row.paid_amount ?? row.paidAmount ?? 0);
  } else {
    appPaid = Number(row.paid ?? row.paid_amount ?? row.paidAmount ?? row.total ?? 0);
  }

  let appRemaining = 0;
  if (isDeferred) {
    const rawRem = row.remaining ?? row.remaining_amount ?? row.remainingAmount;
    appRemaining = (rawRem !== undefined && rawRem !== null && !isNaN(Number(rawRem)))
      ? Number(rawRem)
      : Math.max(0, Number(row.total || 0) - appPaid);
    if (appRemaining <= 0 && Number(row.total || 0) > 0 && appPaid <= 0) {
      appRemaining = Number(row.total || 0);
    }
  } else if (isPartiallyPaid) {
    appRemaining = Number(row.remaining ?? row.remaining_amount ?? row.remainingAmount ?? Math.max(0, Number(row.total || 0) - appPaid));
  } else {
    appRemaining = Number(row.remaining ?? row.remaining_amount ?? row.remainingAmount ?? 0);
  }

  const appPaymentMethod = isDeferred
    ? (row.paymentMethod || row.payment_method || 'deferred')
    : (row.paymentMethod || row.payment_method || (paymentMethods[0]?.treasuryId) || 'cash');

  const appTreasuryId = isDeferred
    ? (row.treasuryId || row.treasury_id || 'deferred')
    : (row.treasuryId || row.treasury_id || (paymentMethods[0]?.treasuryId) || 'main');

  return {
    id: row.id,
    salonId: row.salonId || row.salon_id,
    branchId: row.branchId || row.branch_id,
    branchCode: row.branchCode || row.branch_code,
    invoiceNumber: row.invoiceNumber || row.invoice_number || row.id,
    clientId: row.clientId || row.client_id || undefined,
    clientName: row.clientName || row.client_name || 'عميل نقدي',
    clientPhone: row.clientPhone || row.client_phone || '',
    date: ensureLocalDateTimeStr(row.date || row.created_at || row.createdAt),
    subtotal: Number(row.subtotal ?? row.total ?? 0),
    discount: Number(row.discount ?? 0),
    discountType: row.discountType || row.discount_type || 'fixed',
    tax: Number(row.tax ?? row.vat ?? row.vatAmount ?? 0),
    vatAmount: Number(row.vatAmount ?? row.vat ?? row.tax ?? 0),
    cashbackUsed: Number(row.cashbackUsed ?? row.cashback_used ?? 0),
    total: Number(row.total ?? 0),
    paid: appPaid,
    paidAmount: appPaid,
    remaining: appRemaining,
    remainingAmount: appRemaining,
    advanceDeduction: Number(row.advanceDeduction ?? row.advance_deduction ?? 0),
    paymentMethod: appPaymentMethod,
    treasuryId: appTreasuryId,
    paymentMethods,
    items,
    status: rawStatus,
    isCancelled: Boolean(row.isCancelled ?? row.is_cancelled),
    cancelReason: row.cancelReason || row.cancel_reason || '',
    cancelledAt: row.cancelledAt || row.cancelled_at || undefined,
    isRemedyInvoice: Boolean(row.isRemedyInvoice ?? row.isRemedy ?? row.is_remedy),
    remedyReason: row.remedyReason || row.remedyNotes || row.remedy_notes || '',
    isWaselInvoice: Boolean(row.isWaselInvoice ?? row.isWasel ?? row.is_wasel),
    waselReason: row.waselReason || row.wasel_reason || '',
    waselRecipientName: row.waselRecipientName || row.wasel_recipient_name || '',
    relatedComplaintId: row.relatedComplaintId || row.related_complaint_id || '',
    originalInvoiceId: row.originalInvoiceId || row.original_invoice_id || '',
    beforePhotoUrl: row.beforePhotoUrl || row.before_photo_url || undefined,
    afterPhotoUrl: row.afterPhotoUrl || row.after_photo_url || undefined,
    zatcaQr: row.zatcaQr || row.zatca_qr || '',
    zatcaHash: row.zatcaHash || row.zatca_hash || '',
    zatcaReportingStatus: row.zatcaReportingStatus || row.zatca_reporting_status || 'not_submitted',
    zatcaWarning: row.zatcaWarning || row.zatca_warning || '',
    etaSubmissionUuid: row.etaSubmissionUuid || row.eta_submission_uuid || '',
    etaStatus: row.etaStatus || row.eta_status || 'not_submitted',
    createdBy: row.createdBy || row.created_by || '',
    createdById: row.createdById || row.created_by_id || undefined,
    cashierId: row.cashierId || row.cashier_id || undefined,
    cashierName: row.cashierName || row.cashier_name || undefined,
    updatedBy: row.updatedBy || row.updated_by || undefined,
    updatedByName: row.updatedByName || row.updated_by_name || undefined,
    updatedById: row.updatedById || row.updated_by_id || undefined,
    updatedAt: row.updatedAt || row.updated_at || undefined,
    notes: row.notes || '',
    dueDate: row.dueDate || row.due_date || undefined,
    badDebtReason: row.badDebtReason || row.bad_debt_reason || undefined,
    badDebtAt: row.badDebtAt || row.bad_debt_at || undefined,
    badDebtBy: row.badDebtBy || row.bad_debt_by || undefined,
    paymentsHistory: Array.isArray(row.paymentsHistory || row.payments_history)
      ? (row.paymentsHistory || row.payments_history)
      : (typeof (row.paymentsHistory || row.payments_history) === 'string'
          ? (function() { try { return JSON.parse(row.paymentsHistory || row.payments_history); } catch { return []; } })()
          : []),
    tipAmount: Number(row.tipAmount ?? row.tips ?? 0),
    bookingId: row.bookingId || row.booking_id || undefined,
    shiftId: row.shiftId || row.shift_id || undefined,
    shiftDate: row.shiftDate || row.shift_date || undefined,
    shiftCode: row.shiftCode || row.shift_code || undefined,
    settledAt: row.settledAt || row.settled_at || undefined,
    originalDeferredDate: row.originalDeferredDate || row.original_deferred_date || undefined,
    createdAt: row.createdAt || row.created_at ? ensureLocalDateTimeStr(row.createdAt || row.created_at) : undefined,
  };
}

// تحويل بيانات الحركة المالية من قاعدة البيانات إلى كيان Transaction موحد ومكتمل مع استخراج أرقام الفواتير والحجوزات بدقة
export function dbTransactionToApp(row: any): any {
  if (!row) return {} as any;
  const invId = row.invoiceId || row.invoice_id || (typeof row.id === 'string' ? row.id.match(/INV-[A-Z0-9-]+/i)?.[0] : null) || (typeof row.description === 'string' ? row.description.match(/INV-[A-Z0-9-]+/i)?.[0] : undefined);
  const bokId = row.bookingId || row.booking_id || (typeof row.id === 'string' ? row.id.match(/BOK-[A-Z0-9-]+/i)?.[0] : null) || (typeof row.description === 'string' ? (row.description.match(/BOK-[A-Z0-9-]+/i)?.[0] || row.description.match(/#([A-Za-z0-9-]+)/)?.[1]) : undefined);

  return {
    ...row,
    id: row.id,
    salonId: row.salonId || row.salon_id,
    branchId: row.branchId || row.branch_id || undefined,
    branchCode: row.branchCode || row.branch_code || undefined,
    date: ensureLocalDateTimeStr(row.date || row.created_at || row.createdAt || row.shift_date || row.shiftDate),
    type: row.type || 'in',
    amount: Number(row.amount || 0),
    category: row.category || 'sales',
    expenseCategory: row.expenseCategory || row.expense_category || '',
    description: row.description || '',
    treasury: row.treasury || row.treasuryId || 'cash',
    treasuryId: row.treasuryId || row.treasury_id || row.treasury || 'cash',
    paymentMethod: row.paymentMethod || row.payment_method || 'cash',
    invoiceId: invId || undefined,
    invoice_id: invId || undefined,
    bookingId: bokId || undefined,
    booking_id: bokId || undefined,
    shiftId: row.shiftId || row.shift_id || undefined,
    shiftCode: row.shiftCode || row.shift_code || undefined,
    shiftDate: row.shiftDate || row.shift_date || '',
    createdBy: row.createdBy || row.created_by || row.userName || row.user_name || '',
    userName: row.userName || row.user_name || row.createdBy || row.created_by || '',
    userId: row.userId || row.user_id || undefined
  };
}

// ============================================================
// Offline-First Auto-Queue Wrapper for all critical DB writes
// ============================================================
(() => {
  const OFFLINE_OPS: OfflineOpName[] = [
    'saveInvoice',
    'saveTransaction',
    'saveTransactions',
    'saveBooking',
    'saveClient',
    'saveEmployee',
    'saveService',
    'saveProduct',
    'saveTip',
    'saveSettings',
    'saveSalesReturn',
    'savePurchase',
    'saveExpense',
    'patch'
  ];

  const rawOps: Partial<Record<OfflineOpName, (...args: any[]) => Promise<any>>> = {};

  const getFallbackValue = (op: OfflineOpName, args: any[]) => {
    if (op === 'patch' || op === 'saveTransactions') return true;
    if (op === 'saveSettings') return args[1] ?? true;
    return args[0] ?? true;
  };

  const getDedupeKey = (op: OfflineOpName, args: any[]): string | undefined => {
    if (op === 'saveTransactions') {
      const list = Array.isArray(args[0]) ? args[0] : [];
      const firstId = list[0]?.id;
      return firstId ? `batch:${firstId}:${list.length}` : undefined;
    }
    if (op === 'patch') {
      return args[0] && args[1] ? `${args[0]}:${args[1]}` : undefined;
    }
    if (op === 'saveSettings') {
      return args[0] ? `settings:${args[0]}` : 'settings:default';
    }
    const entity = args[0];
    return entity?.id ? String(entity.id) : undefined;
  };

  OFFLINE_OPS.forEach((op) => {
    const originalFn = (DB as any)[op];
    if (typeof originalFn !== 'function') return;

    const boundOriginal = originalFn.bind(DB);
    rawOps[op] = boundOriginal;

    (DB as any)[op] = async (...args: any[]) => {
      // When the queue itself is replaying, execute directly against Supabase
      if (OfflineSyncQueue.isFlushing()) {
        return boundOriginal(...args);
      }

      const fallbackVal = getFallbackValue(op, args);
      const dedupeKey = getDedupeKey(op, args);

      // 1. Fast path when browser is already offline
      if (OfflineSyncQueue.isOffline()) {
        OfflineSyncQueue.enqueue(op, args, dedupeKey);
        return fallbackVal;
      }

      // 2. Online path with automatic offline fallback on network/ISP failure
      try {
        const res = await boundOriginal(...args);
        if ((res === null || res === false) && (OfflineSyncQueue.isOffline() || OfflineSyncQueue.hadRecentNetworkFailure(8000))) {
          OfflineSyncQueue.enqueue(op, args, dedupeKey);
          return fallbackVal;
        }
        return res;
      } catch (err) {
        if (OfflineSyncQueue.isNetworkError(err)) {
          OfflineSyncQueue.enqueue(op, args, dedupeKey);
          return fallbackVal;
        }
        throw err;
      }
    };
  });

  OfflineSyncQueue.registerExecutor(async (op, args) => {
    const fn = rawOps[op];
    if (!fn) return true;
    return fn(...args);
  });
})();

