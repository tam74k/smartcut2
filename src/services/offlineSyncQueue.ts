/**
 * Persistent Offline Sync Queue
 * Automatically queues DB write operations in localStorage when offline or on transient network errors,
 * and replays them strictly in FIFO order as soon as internet connectivity is restored.
 */

export type OfflineOpName =
  | 'saveInvoice'
  | 'saveTransaction'
  | 'saveTransactions'
  | 'saveBooking'
  | 'saveClient'
  | 'saveEmployee'
  | 'saveService'
  | 'saveProduct'
  | 'saveTip'
  | 'saveSettings'
  | 'saveSalesReturn'
  | 'savePurchase'
  | 'saveExpense'
  | 'patch';

export interface OfflineQueueItem {
  id: string;
  op: OfflineOpName;
  args: any[];
  dedupeKey?: string;
  createdAt: string;
  attempts: number;
  lastError?: string;
}

export interface OfflineSyncState {
  isOnline: boolean;
  pendingCount: number;
  isSyncing: boolean;
  lastSyncedAt: string | null;
  lastSyncedCount: number;
  lastError: string | null;
}

const STORAGE_KEY = 'smartcut_offline_sync_queue_v1';

type ExecutorFn = (op: OfflineOpName, args: any[]) => Promise<any>;
type ListenerFn = (state: OfflineSyncState) => void;

class OfflineSyncQueueManager {
  private queue: OfflineQueueItem[] = [];
  private executor: ExecutorFn | null = null;
  private listeners: Set<ListenerFn> = new Set();
  private flushing = false;
  private isOnlineState = typeof navigator !== 'undefined' ? navigator.onLine !== false : true;
  private lastSyncedAt: string | null = null;
  private lastSyncedCount = 0;
  private lastError: string | null = null;
  private lastNetworkFailureAt = 0;
  private autoSyncStarted = false;
  private intervalId: any = null;

  constructor() {
    this.loadFromStorage();
  }

  private loadFromStorage() {
    if (typeof window === 'undefined') return;
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          this.queue = parsed;
        }
      }
    } catch (err) {
      console.warn('OfflineSyncQueue: failed to load queue from storage:', err);
      this.queue = [];
    }
  }

  private persistToStorage() {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.queue));
    } catch (err) {
      console.error('OfflineSyncQueue: failed to persist queue to localStorage:', err);
    }
  }

  private notify() {
    const snapshot = this.getState();
    this.listeners.forEach(fn => {
      try {
        fn(snapshot);
      } catch (e) {
        console.warn('OfflineSyncQueue listener error:', e);
      }
    });
  }

  public getState(): OfflineSyncState {
    return {
      isOnline: this.isOnlineState,
      pendingCount: this.queue.length,
      isSyncing: this.flushing,
      lastSyncedAt: this.lastSyncedAt,
      lastSyncedCount: this.lastSyncedCount,
      lastError: this.lastError
    };
  }

  public subscribe(listener: ListenerFn): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public recordNetworkFailure() {
    this.lastNetworkFailureAt = Date.now();
    if (this.isOnlineState) {
      this.isOnlineState = false;
      this.notify();
    }
  }

  public recordNetworkSuccess() {
    this.lastNetworkFailureAt = 0;
    if (!this.isOnlineState) {
      this.isOnlineState = true;
      this.lastError = null;
      this.notify();
      if (this.queue.length > 0 && !this.flushing) {
        setTimeout(() => this.flush(), 300);
      }
    }
  }

  public hadRecentNetworkFailure(withinMs: number = 6000): boolean {
    return this.lastNetworkFailureAt > 0 && (Date.now() - this.lastNetworkFailureAt) <= withinMs;
  }

  public isOffline(): boolean {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      if (this.isOnlineState) {
        this.isOnlineState = false;
        this.notify();
      }
      return true;
    }
    return false;
  }

  public isFlushing(): boolean {
    return this.flushing;
  }

  public isNetworkError(err: any): boolean {
    if (this.isOffline()) return true;
    if (!err) return false;
    const msg = String(err?.message || err?.error || err || '').toLowerCase();
    return (
      msg.includes('failed to fetch') ||
      msg.includes('networkerror') ||
      msg.includes('network request failed') ||
      msg.includes('load failed') ||
      msg.includes('err_internet_disconnected') ||
      msg.includes('err_network') ||
      msg.includes('err_name_not_resolved') ||
      msg.includes('fetch failed') ||
      msg.includes('timeout') ||
      msg.includes('aborted') ||
      msg.includes('502') ||
      msg.includes('503') ||
      msg.includes('504') ||
      err?.isNetwork === true
    );
  }

  public registerExecutor(fn: ExecutorFn) {
    this.executor = fn;
    this.startAutoSync();
  }

  public startAutoSync() {
    if (this.autoSyncStarted || typeof window === 'undefined') return;
    this.autoSyncStarted = true;

    window.addEventListener('offline', () => {
      this.isOnlineState = false;
      this.notify();
    });

    window.addEventListener('online', () => {
      this.isOnlineState = true;
      this.lastError = null;
      this.notify();
      setTimeout(() => {
        this.flush();
      }, 600);
    });

    // Periodic safety flush every 15s when items are pending and browser reports online
    this.intervalId = setInterval(() => {
      if (this.queue.length > 0 && !this.flushing && !this.isOffline()) {
        this.flush();
      }
    }, 15000);

    // Flush any leftover items from a previous offline session right after startup
    if (this.queue.length > 0 && !this.isOffline()) {
      setTimeout(() => {
        this.flush();
      }, 2500);
    }
  }

  public enqueue(op: OfflineOpName, args: any[], dedupeKey?: string): OfflineQueueItem {
    // Deep-clone args safely so later in-memory mutations don't corrupt queued payloads
    let safeArgs = args;
    try {
      safeArgs = JSON.parse(JSON.stringify(args));
    } catch {
      safeArgs = args;
    }

    const item: OfflineQueueItem = {
      id: `OFF-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      op,
      args: safeArgs,
      dedupeKey,
      createdAt: new Date().toISOString(),
      attempts: 0
    };

    // If a dedupeKey is provided for the same op (e.g. editing the same entity twice while offline),
    // update it in place while preserving FIFO order for dependent ops (invoices -> transactions -> bookings)
    if (dedupeKey) {
      const existingIdx = this.queue.findIndex(q => q.op === op && q.dedupeKey === dedupeKey);
      if (existingIdx !== -1) {
        this.queue[existingIdx] = {
          ...this.queue[existingIdx],
          args: safeArgs,
          createdAt: item.createdAt
        };
        this.persistToStorage();
        this.notify();
        return this.queue[existingIdx];
      }
    }

    this.queue.push(item);
    this.persistToStorage();
    this.notify();
    return item;
  }

  public async flush(): Promise<{ synced: number; remaining: number }> {
    if (this.flushing || !this.executor || this.queue.length === 0 || this.isOffline()) {
      return { synced: 0, remaining: this.queue.length };
    }

    this.flushing = true;
    this.lastError = null;
    this.notify();

    let syncedCount = 0;

    try {
      while (this.queue.length > 0) {
        if (this.isOffline()) {
          break;
        }

        const current = this.queue[0];
        current.attempts = (current.attempts || 0) + 1;

        try {
          const result = await this.executor(current.op, current.args);
          // Treat null/false return as a failure ONLY if we detect offline/network issue or unexpected failure
          if (result === null || result === false) {
            if (this.isOffline()) {
              break;
            }
            // Retry up to 5 times across flushes; after that keep or report
            current.lastError = 'فشل الحفظ في قاعدة البيانات';
            this.lastError = current.lastError;
            this.persistToStorage();
            break;
          }

          // Success! Remove from head of queue and persist immediately
          this.queue.shift();
          syncedCount++;
          this.persistToStorage();
          this.notify();
        } catch (err: any) {
          current.lastError = err?.message || String(err);
          this.lastError = current.lastError;
          this.persistToStorage();
          if (this.isNetworkError(err)) {
            // Stop flushing on network error to preserve strict FIFO order
            break;
          }
          // Non-network error: pause flush so dependent items aren't executed out of order
          break;
        }
      }

      if (syncedCount > 0 && this.queue.length === 0) {
        this.lastSyncedAt = new Date().toISOString();
        this.lastSyncedCount = syncedCount;
        this.lastError = null;
      }
    } finally {
      this.flushing = false;
      this.notify();
    }

    return { synced: syncedCount, remaining: this.queue.length };
  }
}

export const OfflineSyncQueue = new OfflineSyncQueueManager();
