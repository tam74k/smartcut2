import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Scissors, Calendar, Clock, DollarSign, Award, CheckCircle2,
  User, Check, X, RefreshCw, LogOut, Sparkles, Wallet,
  Activity, ArrowUpRight, ArrowDownRight, EyeOff, UserCheck,
  UserX, Briefcase, Coffee, Building2, Target, Lock,
  Banknote, Shield, Plus, Search, AlertTriangle, ZoomIn,
  Bell, Ticket, Image as ImageIcon, FileText
} from 'lucide-react';
import {
  Booking, Invoice, Employee, AppSettings, Branch, AppUser,
  EmployeeFinancialRecord, Client, ServiceItem, FingerprintLog,
  TipRecord, BookingService
} from '../types';
import { calculateEmployeeCommission, getCommissionModelLabel } from '../utils/commissionHelper';
import { calculateEmployeeTargetCommission } from '../utils/targetCalculationHelper';
import { getFingerprintProcessedDate } from '../services/db';
import { getTodayLocalDateStr } from '../utils/timezone';

export interface BarberExtraServiceInput {
  serviceId: string;
  serviceName: string;
  price: number;
  durationMinutes?: number;
}

interface BarberPortalScreenProps {
  settings: AppSettings;
  currentUser: AppUser;
  employees: Employee[];
  bookings: Booking[];
  invoices: Invoice[];
  branches: Branch[];
  activeBranchId: string;
  clients?: Client[];
  services?: ServiceItem[];
  fingerprintLogs?: FingerprintLog[];
  tips?: TipRecord[];
  onCompleteBooking?: (bookingId: string, extraServices?: BarberExtraServiceInput[]) => Promise<void> | void;
  onRefreshData?: () => Promise<void> | void;
  onLogout?: () => void;
}

type BarberTab = 'bookings' | 'earnings' | 'attendance';
type BookingTimeScope = 'today' | 'upcoming' | 'past';
type DatePreset = 'this_month' | 'today' | 'last_month' | 'custom';

function getMonthBounds(offsetMonths = 0): { start: string; end: string } {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth() + offsetMonths;
  const first = new Date(y, m, 1);
  const last = new Date(y, m + 1, 0);
  const fmt = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return { start: fmt(first), end: fmt(last) };
}

function extractTimeHHMM(ts?: string): string | null {
  if (!ts) return null;
  if (ts.includes('T')) {
    const part = ts.split('T')[1];
    return part ? part.slice(0, 5) : null;
  }
  if (ts.includes(' ')) {
    const part = ts.split(' ')[1];
    return part ? part.slice(0, 5) : null;
  }
  if (/^\d{2}:\d{2}/.test(ts)) return ts.slice(0, 5);
  return null;
}

function hhmmToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  if (isNaN(h) || isNaN(m)) return 0;
  return h * 60 + m;
}

function formatShavingMethod(method?: string): string {
  switch (method) {
    case 'machine': return 'ماكينة فقط (بدون موس)';
    case 'blade': return 'موس / شفرة';
    case 'scissors_only': return 'مقص فقط (بدون ماكينة)';
    case 'both': return 'ماكينة وموس معاً';
    default: return '';
  }
}

function formatSugarLevel(level?: string): string {
  switch (level) {
    case 'none': return 'سادة (بدون سكر)';
    case 'half': return 'سكر خفيف';
    case 'one_spoon': return 'سكر مظبوط';
    case 'two_spoons': return 'سكر وسط';
    case 'extra': return 'سكر زيادة';
    default: return '';
  }
}

function formatWaterTemp(temp?: string): string {
  switch (temp) {
    case 'cold': return 'ماء بارد';
    case 'room': return 'ماء بدرجة الغرفة';
    case 'none': return 'بدون ماء';
    default: return '';
  }
}

export function BarberPortalScreen({
  settings,
  currentUser,
  employees,
  bookings,
  invoices,
  branches,
  activeBranchId,
  clients = [],
  services = [],
  fingerprintLogs = [],
  tips = [],
  onCompleteBooking,
  onRefreshData,
  onLogout
}: BarberPortalScreenProps) {
  const todayStr = getTodayLocalDateStr();
  const initialMonth = useMemo(() => getMonthBounds(0), []);

  // 3 Clean Mobile Bottom Tabs (Bookings is priority #1 default)
  const [activeTab, setActiveTab] = useState<BarberTab>('bookings');
  const [bookingScope, setBookingScope] = useState<BookingTimeScope>('today');

  // Shared Date Range for Earnings, Advances, Tips & Attendance (defaults to 1st..last day of current month)
  const [datePreset, setDatePreset] = useState<DatePreset>('this_month');
  const [startDate, setStartDate] = useState<string>(initialMonth.start);
  const [endDate, setEndDate] = useState<string>(initialMonth.end);

  // Interactive sheets/modals
  const [selectedBookingDetail, setSelectedBookingDetail] = useState<Booking | null>(null);
  const [zoomedPhotoUrl, setZoomedPhotoUrl] = useState<string | null>(null);
  const [completingBooking, setCompletingBooking] = useState<Booking | null>(null);
  const [extraServicesToAdd, setExtraServicesToAdd] = useState<BarberExtraServiceInput[]>([]);
  const [extraServiceSearch, setExtraServiceSearch] = useState('');
  const [isSubmittingComplete, setIsSubmittingComplete] = useState(false);
  const [selectedAdvance, setSelectedAdvance] = useState<EmployeeFinancialRecord | null>(null);

  // Auto-refresh & New Booking Visual Alert
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [newBookingToast, setNewBookingToast] = useState<string>('');
  const prevTodayBookingIdsRef = useRef<Set<string> | null>(null);

  const currency = settings.currency || 'EGP';
  const activeBranch = branches.find(b => b.id === (currentUser.branchId || activeBranchId)) || branches[0];

  // 1. STRICT EMPLOYEE ISOLATION (Match ONLY logged-in barber)
  const currentEmployee = useMemo(() => {
    if (currentUser.employeeId) {
      const found = employees.find(e => e.id === currentUser.employeeId);
      if (found) return found;
    }
    if (currentUser.id) {
      const foundByUserId = employees.find(e => e.userId === currentUser.id);
      if (foundByUserId) return foundByUserId;
    }
    if (currentUser.username) {
      const cleanU = currentUser.username.trim().toLowerCase();
      const foundByUser = employees.find(e =>
        (e as any).username && String((e as any).username).trim().toLowerCase() === cleanU
      );
      if (foundByUser) return foundByUser;
    }
    if (currentUser.name && currentUser.name.trim()) {
      const cleanName = currentUser.name.trim().toLowerCase();
      const matchName = employees.find(e => e.name && e.name.trim().toLowerCase() === cleanName);
      if (matchName) return matchName;
    }
    return {
      id: currentUser.employeeId || `isolated-${currentUser.id || 'unlinked'}`,
      name: currentUser.name || 'فني الصالون',
      role: 'فني / كوافير',
      baseSalary: 0,
      commissionRate: 0,
      commissionModel: 'none',
      target: 0,
      targetType: 'none' as const,
      availableVacations: 0,
      fingerprintCode: '',
      financialRecords: [],
      leaveRecords: [],
      salaryHistory: [],
      shiftScheduleHistory: [],
      permissionRecords: []
    } as Employee;
  }, [currentUser, employees]);

  const isIsolatedEmpty = !currentEmployee?.id || currentEmployee.id.startsWith('isolated-');

  // Apply Date Preset helper
  const applyDatePreset = (preset: DatePreset) => {
    setDatePreset(preset);
    if (preset === 'this_month') {
      const b = getMonthBounds(0);
      setStartDate(b.start);
      setEndDate(b.end);
    } else if (preset === 'last_month') {
      const b = getMonthBounds(-1);
      setStartDate(b.start);
      setEndDate(b.end);
    } else if (preset === 'today') {
      setStartDate(todayStr);
      setEndDate(todayStr);
    }
  };

  // Manual Refresh
  const handleManualRefresh = async () => {
    if (!onRefreshData || isRefreshing) return;
    setIsRefreshing(true);
    try {
      await onRefreshData();
    } finally {
      setTimeout(() => setIsRefreshing(false), 350);
    }
  };

  // Auto-Refresh every 30 seconds
  useEffect(() => {
    if (!onRefreshData) return;
    const interval = setInterval(() => {
      onRefreshData();
    }, 30000);
    return () => clearInterval(interval);
  }, [onRefreshData]);

  // 2. MY BOOKINGS (Scoped to this technician & branch)
  const myBookings = useMemo(() => {
    if (isIsolatedEmpty) return [];
    const empNameLower = (currentEmployee.name || '').trim().toLowerCase();
    return bookings.filter(b => {
      if (activeBranch?.id && b.branchId && b.branchId !== activeBranch.id) return false;
      const byService = b.services?.some(s =>
        (s.technicianId && s.technicianId === currentEmployee.id) ||
        (!s.technicianId && s.technicianName && s.technicianName.trim().toLowerCase() === empNameLower)
      );
      const byBookingEmp = (b as any).employeeId === currentEmployee.id;
      return Boolean(byService || byBookingEmp);
    });
  }, [bookings, currentEmployee, isIsolatedEmpty, activeBranch?.id]);

  const todayBookings = useMemo(() => {
    return myBookings
      .filter(b => b.date === todayStr)
      .sort((a, b) => (a.time || '').localeCompare(b.time || ''));
  }, [myBookings, todayStr]);

  const upcomingBookings = useMemo(() => {
    return myBookings
      .filter(b => b.date > todayStr)
      .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
  }, [myBookings, todayStr]);

  const pastBookings = useMemo(() => {
    return myBookings
      .filter(b => b.date < todayStr)
      .sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`));
  }, [myBookings, todayStr]);

  const visibleBookings = bookingScope === 'today'
    ? todayBookings
    : bookingScope === 'upcoming'
    ? upcomingBookings
    : pastBookings;

  // Detect new booking arrival for today and show visual banner
  useEffect(() => {
    const currentIds = new Set(todayBookings.map(b => b.id));
    if (prevTodayBookingIdsRef.current !== null) {
      let addedCount = 0;
      currentIds.forEach(id => {
        if (!prevTodayBookingIdsRef.current!.has(id)) addedCount += 1;
      });
      if (addedCount > 0) {
        setNewBookingToast(addedCount === 1 ? 'وصل حجز جديد لك اليوم!' : `وصلت ${addedCount} حجوزات جديدة لك اليوم!`);
        const timer = setTimeout(() => setNewBookingToast(''), 6000);
        prevTodayBookingIdsRef.current = currentIds;
        return () => clearTimeout(timer);
      }
    }
    prevTodayBookingIdsRef.current = currentIds;
  }, [todayBookings]);

  // Match client record for a booking (to read preferences WITHOUT exposing phone)
  const findClientForBooking = (b: Booking): Client | null => {
    if (!clients || clients.length === 0) return null;
    if ((b as any).clientId) {
      const byId = clients.find(c => c.id === (b as any).clientId);
      if (byId) return byId;
    }
    if (b.phone) {
      const cleanPhone = b.phone.replace(/\D/g, '');
      if (cleanPhone.length >= 6) {
        const byPhone = clients.find(c => (c.phone || '').replace(/\D/g, '') === cleanPhone);
        if (byPhone) return byPhone;
      }
    }
    if (b.clientName) {
      const cleanName = b.clientName.trim().toLowerCase();
      return clients.find(c => (c.name || '').trim().toLowerCase() === cleanName) || null;
    }
    return null;
  };

  // Branch active services (for adding extra services when completing today's booking — prices strictly hidden!)
  const branchSelectableServices = useMemo(() => {
    return (services || []).filter(s => {
      if (s.isActive === false) return false;
      if (activeBranch?.id && s.branchId && s.branchId !== activeBranch.id) return false;
      return true;
    });
  }, [services, activeBranch?.id]);

  const filteredExtraServices = useMemo(() => {
    const q = extraServiceSearch.trim().toLowerCase();
    if (!q) return branchSelectableServices.slice(0, 20);
    return branchSelectableServices.filter(s => (s.name || '').toLowerCase().includes(q)).slice(0, 25);
  }, [branchSelectableServices, extraServiceSearch]);

  // 3. REAL COMMISSIONS & TARGET (100% aligned with HRScreen.tsx & salon settings!)
  const validNonCancelledInvoices = useMemo(() => {
    return (invoices || []).filter(inv => {
      const st = (inv.status || '').toLowerCase();
      return st !== 'cancelled' && st !== 'canceled' && st !== 'refunded';
    });
  }, [invoices]);

  // Real Target Calculation using exact HRScreen engine
  const targetCalc = useMemo(() => {
    if (isIsolatedEmpty) return null;
    const isDailyTarget = currentEmployee.targetType === 'daily';
    const targetRange = isDailyTarget
      ? { start: todayStr, end: todayStr }
      : { start: startDate, end: endDate };

    return calculateEmployeeTargetCommission({
      employee: currentEmployee,
      settings,
      invoices: validNonCancelledInvoices,
      dateRange: targetRange,
      isDaily: isDailyTarget
    });
  }, [currentEmployee, settings, validNonCancelledInvoices, startDate, endDate, todayStr, isIsolatedEmpty]);

  // Real Commission Calculation (Exact HRScreen logic: per-day revenue for tiered_brackets + execution + referral + target)
  const commissionSummary = useMemo(() => {
    if (isIsolatedEmpty) {
      return {
        periodEarned: 0,
        periodItemsCount: 0,
        periodItems: [] as { id: string; date: string; time: string; serviceName: string; clientName: string; commissionAmount: number; isReferral?: boolean }[],
        periodPaidOut: 0,
        allTimeEarned: 0,
        allTimePaidOut: 0,
        remainingBalance: 0,
        payoutHistory: [] as EmployeeFinancialRecord[]
      };
    }

    const empNameLower = (currentEmployee.name || '').trim().toLowerCase();
    const isFixedRateModel = !currentEmployee.commissionModel || currentEmployee.commissionModel === 'fixed_rate';

    const computeForInvoices = (invList: Invoice[], collectItems: boolean) => {
      // Group by date for accurate tiered_brackets & daily rules matching HRScreen
      const byDate = new Map<string, Invoice[]>();
      invList.forEach(inv => {
        const d = (inv.date || inv.createdAt || '').split('T')[0];
        if (!d) return;
        const arr = byDate.get(d) || [];
        arr.push(inv);
        byDate.set(d, arr);
      });

      let grandTotalCommission = 0;
      const itemsList: { id: string; date: string; time: string; serviceName: string; clientName: string; commissionAmount: number; isReferral?: boolean }[] = [];

      byDate.forEach((dayInvs, dateKey) => {
        let dayWorkRevenue = 0;
        let dayExecComm = 0;
        let dayExemptComm = 0;
        let dayRefComm = 0;

        dayInvs.forEach(inv => {
          const invTime = inv.createdAt
            ? new Date(inv.createdAt).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })
            : '';

          (inv.items || []).forEach((item: any, idx: number) => {
            const isPerformer =
              (item.employeeId && item.employeeId === currentEmployee.id) ||
              (!item.employeeId && item.technicianName && item.technicianName.trim().toLowerCase() === empNameLower) ||
              (!item.employeeId && item.employeeName && item.employeeName.trim().toLowerCase() === empNameLower);

            if (isPerformer) {
              const qty = Number(item.quantity) || 1;
              const price = Number(item.price) || 0;
              const itemTotal = price * qty;
              dayWorkRevenue += itemTotal;

              const srv = (services || []).find(s => s.id === item.itemId || s.id === item.id || s.name === item.serviceName);
              const isExempt = Boolean(item.isTargetExempt ?? srv?.isTargetExempt);

              let itemComm = Number(item.employeeCommission ?? item.commissionAmount ?? item.commission ?? 0);
              if (itemComm <= 0 && srv) {
                const srvAmt = Number(srv.employeeCommissionAmount ?? srv.commissionAmount ?? 0);
                const srvPct = Number(srv.employeeCommissionPercentage ?? srv.commissionRate ?? 0);
                const rawBase = Number(srv.commissionableAmount ?? item.commissionableAmount ?? 0);
                const commBase = rawBase > 0 ? (rawBase * qty) : itemTotal;
                if (srvAmt > 0) itemComm = srvAmt * qty;
                else if (srvPct > 0) itemComm = (srvPct / 100) * commBase;
              }
              if (itemComm <= 0 && isFixedRateModel && currentEmployee.commissionRate && Number(currentEmployee.commissionRate) > 0) {
                const rawBase = Number(item.commissionableAmount ?? 0);
                const commBase = rawBase > 0 ? (rawBase * qty) : itemTotal;
                itemComm = (Number(currentEmployee.commissionRate) / 100) * commBase;
              }

              if (isExempt) dayExemptComm += itemComm;
              else dayExecComm += itemComm;

              if (collectItems) {
                itemsList.push({
                  id: `${inv.id}-${idx}`,
                  date: dateKey,
                  time: invTime,
                  serviceName: item.serviceName || item.name || 'خدمة صالون',
                  clientName: inv.clientName || 'عميل',
                  commissionAmount: Math.round(itemComm * 100) / 100
                });
              }
            }

            const isReferral =
              (item.referralEmployeeId && item.referralEmployeeId === currentEmployee.id) ||
              (!item.referralEmployeeId && item.referralEmployeeName && item.referralEmployeeName.trim().toLowerCase() === empNameLower);

            if (isReferral) {
              const qty = Number(item.quantity) || 1;
              let refComm = (item.referralCommissionAmount !== undefined && Number(item.referralCommissionAmount) > 0)
                ? Number(item.referralCommissionAmount) * qty
                : 0;
              if (refComm <= 0) {
                const srv = (services || []).find(s => s.id === item.itemId || s.id === item.id || s.name === item.serviceName);
                if (srv && srv.referralCommissionAmount && Number(srv.referralCommissionAmount) > 0) {
                  refComm = srv.referralCommissionType === 'percentage'
                    ? (Number(srv.referralCommissionAmount) / 100) * (Number(item.price) || 0) * qty
                    : Number(srv.referralCommissionAmount) * qty;
                }
              }
              dayRefComm += refComm;
              if (collectItems && refComm > 0) {
                itemsList.push({
                  id: `${inv.id}-ref-${idx}`,
                  date: dateKey,
                  time: invTime,
                  serviceName: `إحالة: ${item.serviceName || item.name || 'خدمة'}`,
                  clientName: inv.clientName || 'عميل',
                  commissionAmount: Math.round(refComm * 100) / 100,
                  isReferral: true
                });
              }
            }
          });
        });

        let modelCommission = 0;
        if (dayWorkRevenue > 0) {
          if (currentEmployee.commissionModel === 'none') {
            modelCommission = 0;
          } else if (currentEmployee.commissionModel === 'tiered_brackets' && currentEmployee.commissionTiers && currentEmployee.commissionTiers.length > 0) {
            modelCommission = calculateEmployeeCommission(currentEmployee, dayWorkRevenue);
          } else if (currentEmployee.commissionModel === 'target_based' || (currentEmployee as any).commissionModel === 'target') {
            modelCommission = 0;
          } else if (currentEmployee.commissionRate && Number(currentEmployee.commissionRate) > 0) {
            modelCommission = dayWorkRevenue * (Number(currentEmployee.commissionRate) / 100);
          }
        }

        const totalExec = dayExecComm + dayExemptComm;
        let dayTotal = currentEmployee.allowDualCommission
          ? (totalExec + modelCommission + dayRefComm)
          : Math.max(totalExec + dayRefComm, modelCommission + dayRefComm);

        // Add direct manual commission records for this day if any
        const directRecs = (currentEmployee.financialRecords || []).filter(
          r => r.date?.startsWith(dateKey) && (r.type === 'commission' || r.type === 'referral_commission')
        );
        directRecs.forEach(r => {
          dayTotal += Number(r.amount) || 0;
        });

        grandTotalCommission += dayTotal;
      });

      return { total: Math.round(grandTotalCommission * 100) / 100, items: itemsList.sort((a, b) => b.date.localeCompare(a.date)) };
    };

    const periodInvoices = validNonCancelledInvoices.filter(inv => {
      const d = (inv.date || inv.createdAt || '').split('T')[0];
      return d >= startDate && d <= endDate;
    });

    const periodRes = computeForInvoices(periodInvoices, true);
    const allTimeRes = computeForInvoices(validNonCancelledInvoices, false);

    // Add target commission if employee is target-based (matching HRScreen)
    const periodTargetBonus = (targetCalc && currentEmployee.commissionModel !== 'tiered_brackets' && targetCalc.targetType !== 'none')
      ? (Number(targetCalc.commissionAmount) || 0)
      : 0;

    const allPayouts = (currentEmployee.financialRecords || [])
      .filter(r => r.type === 'commission_payout' || r.type === 'commission')
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));

    const payoutHistory = allPayouts.filter(r => r.type === 'commission_payout' && r.date >= startDate && r.date <= endDate);
    const periodPaidOut = payoutHistory.reduce((s, r) => s + (Number(r.amount) || 0), 0);
    const allTimePaidOut = allPayouts
      .filter(r => r.type === 'commission_payout')
      .reduce((s, r) => s + (Number(r.amount) || 0), 0);

    const periodEarned = Math.round((periodRes.total + periodTargetBonus) * 100) / 100;
    const allTimeEarned = Math.round((allTimeRes.total + periodTargetBonus) * 100) / 100;

    return {
      periodEarned,
      periodItemsCount: periodRes.items.length,
      periodItems: periodRes.items,
      periodPaidOut: Math.round(periodPaidOut * 100) / 100,
      allTimeEarned,
      allTimePaidOut: Math.round(allTimePaidOut * 100) / 100,
      remainingBalance: Math.max(0, Math.round((allTimeEarned - allTimePaidOut) * 100) / 100),
      payoutHistory
    };
  }, [isIsolatedEmpty, currentEmployee, validNonCancelledInvoices, services, startDate, endDate, targetCalc]);

  // 4. ADVANCES, BONUSES, DEDUCTIONS (Default 1st..last day of current month, excluding salary payouts from advances)
  const financialPeriodData = useMemo(() => {
    const records = (currentEmployee.financialRecords || []).filter(
      r => r.date && r.date >= startDate && r.date <= endDate
    ).sort((a, b) => b.date.localeCompare(a.date));

    const advances = records.filter(r => {
      if (r.type !== 'advance') return false;
      const isSalary = r.id?.startsWith('FIN-SAL-') || r.note?.includes('مسير رواتب') || r.note?.includes('تم استلام صافي الراتب');
      return !isSalary;
    });
    const bonuses = records.filter(r => r.type === 'bonus');
    const deductions = records.filter(r => r.type === 'penalty_cash' || r.type === 'penalty_days');

    const baseDailyRate = currentEmployee.salaryPeriod === 'daily'
      ? (Number(currentEmployee.baseSalary) || 0)
      : ((Number(currentEmployee.baseSalary) || 0) / 30);

    return {
      advances,
      totalAdvances: Math.round(advances.reduce((s, r) => s + (Number(r.amount) || 0), 0) * 100) / 100,
      bonuses,
      totalBonuses: Math.round(bonuses.reduce((s, r) => s + (Number(r.amount) || 0), 0) * 100) / 100,
      deductions,
      totalDeductions: Math.round(deductions.reduce((s, r) => s + (Number(r.amount) || ((Number(r.days) || 0) * baseDailyRate)), 0) * 100) / 100
    };
  }, [currentEmployee, startDate, endDate]);

  // 5. PAID-OUT TIPS ONLY (Requirement #4: NEVER mention or show pending/unpaid tips!)
  const paidOutTipsList = useMemo(() => {
    if (isIsolatedEmpty || !tips || tips.length === 0) return [];
    const empNameLower = (currentEmployee.name || '').trim().toLowerCase();
    return tips
      .filter(t => {
        if (t.status !== 'paid_out') return false;
        const matchEmp =
          (t.employeeId && t.employeeId === currentEmployee.id) ||
          (!t.employeeId && t.employeeName && t.employeeName.trim().toLowerCase() === empNameLower);
        if (!matchEmp) return false;
        const tipDate = (t.paidOutAt || t.date || '').split('T')[0];
        return tipDate >= startDate && tipDate <= endDate;
      })
      .sort((a, b) => (b.paidOutAt || b.date || '').localeCompare(a.paidOutAt || a.date || ''));
  }, [tips, currentEmployee, isIsolatedEmpty, startDate, endDate]);

  const totalPaidOutTips = useMemo(() => {
    return Math.round(paidOutTipsList.reduce((s, t) => s + (Number(t.amount) || 0), 0) * 100) / 100;
  }, [paidOutTipsList]);

  // 6. REAL ATTENDANCE & TIMESHEET (from actual fingerprintLogs + leaveRecords + weeklyOffDays)
  const attendanceData = useMemo(() => {
    if (isIsolatedEmpty) {
      return {
        rows: [] as { date: string; checkIn: string | null; checkOut: string | null; status: 'present' | 'late' | 'leave' | 'off' | 'absent'; statusLabel: string; delayMinutes: number }[],
        presentDays: 0,
        lateDays: 0,
        totalDelayMinutes: 0,
        leaveDays: 0,
        absentDays: 0
      };
    }

    const empNameLower = (currentEmployee.name || '').trim().toLowerCase();
    const empFpCode = (currentEmployee.fingerprintCode || '').trim().toLowerCase();
    const shiftStartMin = hhmmToMinutes(currentEmployee.checkInTime || '09:00');
    const graceMin = Number(settings.hrSettings?.gracePeriodMinutes ?? 15);
    const weeklyOffs = currentEmployee.weeklyOffDays || [];

    const isMyLog = (l: FingerprintLog) => {
      if (l.employeeId && l.employeeId === currentEmployee.id) return true;
      if (empFpCode && l.fingerprintCode && l.fingerprintCode.trim().toLowerCase() === empFpCode) return true;
      if (l.employeeName && l.employeeName.trim().toLowerCase() === empNameLower) return true;
      return false;
    };

    const myLogs = (fingerprintLogs || []).filter(isMyLog);
    const rows: { date: string; checkIn: string | null; checkOut: string | null; status: 'present' | 'late' | 'leave' | 'off' | 'absent'; statusLabel: string; delayMinutes: number }[] = [];

    // Iterate from startDate up to min(endDate, todayStr)
    const effectiveEnd = endDate > todayStr ? todayStr : endDate;
    const startObj = new Date(`${startDate}T00:00:00`);
    const endObj = new Date(`${effectiveEnd}T00:00:00`);

    let presentDays = 0;
    let lateDays = 0;
    let totalDelayMinutes = 0;
    let leaveDays = 0;
    let absentDays = 0;

    if (!isNaN(startObj.getTime()) && !isNaN(endObj.getTime()) && startObj <= endObj) {
      const cursor = new Date(startObj);
      let safety = 0;
      while (cursor <= endObj && safety < 95) {
        safety++;
        const dStr = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}-${String(cursor.getDate()).padStart(2, '0')}`;
        const dayOfWeek = cursor.getDay();

        const dayLogs = myLogs
          .filter(l => {
            const pDate = getFingerprintProcessedDate(l);
            return pDate === dStr || (l.timestamp && l.timestamp.startsWith(dStr));
          })
          .sort((a, b) => (a.timestamp || '').localeCompare(b.timestamp || ''));

        const leaveRec = (currentEmployee.leaveRecords || []).find(lv => {
          const from = lv.startDate || lv.date;
          const to = lv.endDate || lv.date;
          return from && to && dStr >= from && dStr <= to;
        });

        let checkIn: string | null = null;
        let checkOut: string | null = null;
        if (dayLogs.length > 0) {
          const inLog = dayLogs.find(l => (l.type || '').toLowerCase().includes('in')) || dayLogs[0];
          const outLog = [...dayLogs].reverse().find(l => (l.type || '').toLowerCase().includes('out')) || (dayLogs.length > 1 ? dayLogs[dayLogs.length - 1] : null);
          checkIn = extractTimeHHMM(inLog?.timestamp);
          checkOut = outLog && outLog !== inLog ? extractTimeHHMM(outLog.timestamp) : null;
        }

        let status: 'present' | 'late' | 'leave' | 'off' | 'absent' = 'absent';
        let statusLabel = 'غياب';
        let delayMinutes = 0;

        if (checkIn) {
          const inMin = hhmmToMinutes(checkIn);
          const rawDelay = Math.max(0, inMin - shiftStartMin);
          if (rawDelay > graceMin) {
            status = 'late';
            delayMinutes = rawDelay;
            statusLabel = `تأخير ${rawDelay} د`;
            lateDays++;
            presentDays++;
            totalDelayMinutes += rawDelay;
          } else {
            status = 'present';
            statusLabel = 'حضور منتظم';
            presentDays++;
          }
          if (leaveRec) {
            if (leaveRec.type === 'quarter_day') statusLabel = 'إجازة ربع يوم';
            else if (leaveRec.type === 'half_day') statusLabel = 'إجازة نصف يوم';
          }
        } else if (leaveRec) {
          status = 'leave';
          leaveDays++;
          statusLabel =
            leaveRec.type === 'quarter_day' ? 'إجازة ربع يوم' :
            leaveRec.type === 'half_day' ? 'إجازة نصف يوم' :
            leaveRec.type === 'paid' ? 'إجازة براتب' : 'إجازة بدون راتب';
        } else if (weeklyOffs.includes(dayOfWeek)) {
          status = 'off';
          statusLabel = 'إجازة أسبوعية';
        } else {
          status = 'absent';
          statusLabel = 'غياب';
          absentDays++;
        }

        rows.push({ date: dStr, checkIn, checkOut, status, statusLabel, delayMinutes });
        cursor.setDate(cursor.getDate() + 1);
      }
    }

    return {
      rows: rows.reverse(), // Latest day on top
      presentDays,
      lateDays,
      totalDelayMinutes,
      leaveDays,
      absentDays
    };
  }, [isIsolatedEmpty, currentEmployee, fingerprintLogs, settings.hrSettings?.gracePeriodMinutes, startDate, endDate, todayStr]);

  // Complete Today's Booking + Open Held Invoice
  const handleConfirmCompleteBooking = async () => {
    if (!completingBooking || !onCompleteBooking || isSubmittingComplete) return;
    setIsSubmittingComplete(true);
    try {
      await onCompleteBooking(completingBooking.id, extraServicesToAdd);
      setCompletingBooking(null);
      setExtraServicesToAdd([]);
      setExtraServiceSearch('');
      setSelectedBookingDetail(null);
    } finally {
      setIsSubmittingComplete(false);
    }
  };

  const toggleExtraService = (srv: ServiceItem) => {
    setExtraServicesToAdd(prev => {
      const exists = prev.some(x => x.serviceId === srv.id);
      if (exists) return prev.filter(x => x.serviceId !== srv.id);
      return [...prev, { serviceId: srv.id, serviceName: srv.name, price: srv.price, durationMinutes: srv.durationMinutes || 30 }];
    });
  };

  // Helper to render Booking Status Badge
  const renderBookingStatusBadge = (status: Booking['status']) => {
    if (status === 'completed') {
      return (
        <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 flex items-center gap-1">
          <CheckCircle2 size={10} />
          <span>منفذ</span>
        </span>
      );
    }
    if (status === 'confirmed') {
      return (
        <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-300 border border-sky-500/30 flex items-center gap-1">
          <span className="w-1.5 h-1.5 rounded-full bg-sky-400" />
          <span>مؤكد</span>
        </span>
      );
    }
    if (status === 'cancelled') {
      return (
        <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/30">
          ملغي
        </span>
      );
    }
    return (
      <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 flex items-center gap-1">
        <Clock size={10} />
        <span>انتظار</span>
      </span>
    );
  };

  const detailClient = selectedBookingDetail ? findClientForBooking(selectedBookingDetail) : null;

  return (
    /* Outer Mobile-Only Viewport Shell (always renders like a native mobile app even on Desktop/Tablet) */
    <div className="min-h-screen bg-slate-950 text-slate-100 font-sans flex justify-center select-none" dir="rtl">
      <div className="w-full max-w-[430px] min-h-screen bg-slate-950 sm:border-x sm:border-slate-800/80 sm:shadow-2xl flex flex-col relative pb-20">

        {/* 1. COMPACT MOBILE APP HEADER */}
        <header className="sticky top-0 z-30 bg-slate-900/95 backdrop-blur-md border-b border-slate-800 px-3.5 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-indigo-600 via-indigo-500 to-emerald-500 flex items-center justify-center text-white font-black text-base shadow-lg shadow-indigo-600/30 shrink-0">
                {currentEmployee.name ? currentEmployee.name.charAt(0) : <Scissors size={18} />}
              </div>
              <div className="min-w-0">
                <h1 className="text-sm font-black text-white truncate leading-tight">
                  {currentEmployee.name}
                </h1>
                <div className="flex items-center gap-1.5 text-[10px] text-slate-400 font-bold mt-0.5 truncate">
                  <span className="truncate">{settings.salonName || 'الصالون'}</span>
                  <span>•</span>
                  <span className="text-emerald-400 flex items-center gap-0.5 shrink-0">
                    <Building2 size={10} />
                    <span>{activeBranch?.name || 'الفرع'}</span>
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {onRefreshData && (
                <button
                  type="button"
                  onClick={handleManualRefresh}
                  disabled={isRefreshing}
                  className="bg-slate-800 hover:bg-slate-700 text-indigo-300 border border-slate-700 p-2 rounded-xl transition-colors cursor-pointer"
                  title="تحديث البيانات"
                >
                  <RefreshCw size={15} className={isRefreshing ? 'animate-spin' : ''} />
                </button>
              )}
              {onLogout && (
                <button
                  type="button"
                  onClick={onLogout}
                  className="bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/30 p-2 rounded-xl transition-colors cursor-pointer"
                  title="تسجيل الخروج"
                >
                  <LogOut size={15} />
                </button>
              )}
            </div>
          </div>

          {/* New Booking Arrival Visual Toast */}
          {newBookingToast && (
            <div className="mt-2 bg-emerald-500/20 border border-emerald-500/40 text-emerald-200 px-3 py-1.5 rounded-xl text-[11px] font-black flex items-center justify-between animate-pulse">
              <span className="flex items-center gap-1.5">
                <Bell size={13} className="text-emerald-400" />
                <span>{newBookingToast}</span>
              </span>
              <button type="button" onClick={() => setNewBookingToast('')} className="text-emerald-300">
                <X size={13} />
              </button>
            </div>
          )}
        </header>

        {/* 2. SHARED DATE FILTER BAR (Only on Earnings & Attendance tabs — default 1st to last day of current month) */}
        {(activeTab === 'earnings' || activeTab === 'attendance') && (
          <div className="bg-slate-900/80 border-b border-slate-800 px-3.5 py-2 space-y-2">
            <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none">
              {[
                { id: 'this_month', label: 'الشهر الحالي' },
                { id: 'today', label: 'اليوم' },
                { id: 'last_month', label: 'الشهر الماضي' },
                { id: 'custom', label: 'فترة مخصصة' }
              ].map(p => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => applyDatePreset(p.id as DatePreset)}
                  className={`px-2.5 py-1 rounded-xl text-[11px] font-bold shrink-0 cursor-pointer transition-all ${
                    datePreset === p.id
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'bg-slate-800 text-slate-400 hover:text-white'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <div className="flex items-center gap-1.5 bg-slate-950 border border-slate-800 rounded-xl px-2 py-1">
                <span className="text-slate-500 font-bold shrink-0">من</span>
                <input
                  type="date"
                  value={startDate}
                  onChange={e => {
                    setDatePreset('custom');
                    setStartDate(e.target.value);
                  }}
                  className="bg-transparent text-white font-mono text-[11px] outline-none w-full"
                />
              </div>
              <div className="flex items-center gap-1.5 bg-slate-950 border border-slate-800 rounded-xl px-2 py-1">
                <span className="text-slate-500 font-bold shrink-0">إلى</span>
                <input
                  type="date"
                  value={endDate}
                  onChange={e => {
                    setDatePreset('custom');
                    setEndDate(e.target.value);
                  }}
                  className="bg-transparent text-white font-mono text-[11px] outline-none w-full"
                />
              </div>
            </div>
          </div>
        )}

        {/* 3. MAIN SCROLLABLE BODY */}
        <main className="flex-1 px-3.5 pt-3 space-y-3">

          {/* ================= TAB 1: BOOKINGS (PRIORITY #1) ================= */}
          {activeTab === 'bookings' && (
            <div className="space-y-3">
              {/* Today / Upcoming / Past Switcher */}
              <div className="grid grid-cols-3 gap-1.5 bg-slate-900 p-1 rounded-2xl border border-slate-800">
                {[
                  { id: 'today', label: 'اليوم', count: todayBookings.length },
                  { id: 'upcoming', label: 'القادمة', count: upcomingBookings.length },
                  { id: 'past', label: 'السابقة', count: pastBookings.length }
                ].map(sc => (
                  <button
                    key={sc.id}
                    type="button"
                    onClick={() => setBookingScope(sc.id as BookingTimeScope)}
                    className={`py-2 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                      bookingScope === sc.id
                        ? 'bg-gradient-to-r from-indigo-600 to-emerald-600 text-white shadow-md'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <span>{sc.label}</span>
                    <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                      bookingScope === sc.id ? 'bg-white/20 text-white' : 'bg-slate-800 text-slate-400'
                    }`}>
                      {sc.count}
                    </span>
                  </button>
                ))}
              </div>

              {/* Bookings List */}
              {visibleBookings.length === 0 ? (
                <div className="bg-slate-900 border border-slate-800 rounded-3xl p-8 text-center text-slate-400">
                  <Calendar size={34} className="mx-auto mb-2 text-slate-600 opacity-70" />
                  <p className="font-black text-sm text-slate-300">
                    {bookingScope === 'today'
                      ? 'لا توجد حجوزات مجدولة لك اليوم'
                      : bookingScope === 'upcoming'
                      ? 'لا توجد حجوزات قادمة'
                      : 'لا توجد حجوزات سابقة'}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-1">
                    يتم تحديث القائمة تلقائياً كل 30 ثانية
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {visibleBookings.map(b => {
                    const isToday = b.date === todayStr;
                    const isCompleted = b.status === 'completed';
                    const isCancelled = b.status === 'cancelled';
                    const canFinish = isToday && !isCompleted && !isCancelled;
                    const matchedClient = findClientForBooking(b);
                    const hasPrefs = Boolean(
                      matchedClient?.preferences?.hairStyleNotes ||
                      matchedClient?.preferences?.beardStyleNotes ||
                      matchedClient?.preferences?.shavingMethod ||
                      matchedClient?.preferences?.skinSensitivities ||
                      matchedClient?.preferences?.favoriteBeverage ||
                      matchedClient?.preferences?.generalNotes ||
                      matchedClient?.notes
                    );

                    return (
                      <div
                        key={b.id}
                        onClick={() => setSelectedBookingDetail(b)}
                        className={`bg-slate-900 border rounded-3xl p-3.5 shadow-lg transition-all cursor-pointer active:scale-[0.99] ${
                          isCompleted
                            ? 'border-slate-800/80 opacity-80'
                            : isToday
                            ? 'border-indigo-500/40 hover:border-indigo-400'
                            : 'border-slate-800 hover:border-slate-700'
                        }`}
                      >
                        {/* Top Row: Client Name (NO PHONE!) + Status */}
                        <div className="flex items-start justify-between gap-2 mb-2.5">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <User size={14} className="text-indigo-400 shrink-0" />
                              <h3 className="font-black text-sm text-white truncate">{b.clientName || 'عميل'}</h3>
                            </div>
                            <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                              {b.queueNumber && (
                                <span className="text-[10px] font-black px-2 py-0.5 rounded-lg bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 font-mono flex items-center gap-1">
                                  <Ticket size={10} />
                                  <span>دور B-{b.queueNumber}</span>
                                </span>
                              )}
                              {hasPrefs && (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-lg bg-amber-500/15 text-amber-300 border border-amber-500/30">
                                  تفضيلات مسجلة
                                </span>
                              )}
                              {b.referencePhotoUrl && (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-lg bg-purple-500/15 text-purple-300 border border-purple-500/30 flex items-center gap-1">
                                  <ImageIcon size={10} />
                                  <span>صورة مرفقة</span>
                                </span>
                              )}
                            </div>
                          </div>

                          {renderBookingStatusBadge(b.status)}
                        </div>

                        {/* Clear Date & Time Strip */}
                        <div className="flex items-center justify-between bg-slate-950/80 border border-slate-800 rounded-2xl px-3 py-2 mb-2.5 text-xs">
                          <span className="flex items-center gap-1.5 font-mono font-bold text-slate-200">
                            <Calendar size={13} className="text-indigo-400" />
                            <span>{b.date}</span>
                          </span>
                          <span className="flex items-center gap-1.5 font-mono font-black text-amber-400">
                            <Clock size={13} />
                            <span>{b.time}</span>
                          </span>
                        </div>

                        {/* Services Badges (NO PRICES!) */}
                        <div className="flex flex-wrap gap-1.5 mb-2.5">
                          {(b.services || []).map((s, idx) => (
                            <span
                              key={idx}
                              className="bg-indigo-950/70 border border-indigo-800/50 text-indigo-200 text-[11px] px-2.5 py-1 rounded-xl font-bold flex items-center gap-1"
                            >
                              <Scissors size={10} className="text-indigo-400" />
                              <span>{s.serviceName}</span>
                            </span>
                          ))}
                        </div>

                        {/* Footer: Tap hint or Finish button (TODAY ONLY, non-completed) */}
                        {canFinish ? (
                          <div className="flex items-center gap-2 pt-1">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setExtraServicesToAdd([]);
                                setExtraServiceSearch('');
                                setCompletingBooking(b);
                              }}
                              className="flex-1 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-black py-2.5 px-3 rounded-2xl text-xs shadow-lg shadow-emerald-600/25 flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <CheckCircle2 size={15} />
                              <span>إنهاء الخدمة وفتح فاتورة</span>
                            </button>
                          </div>
                        ) : isCompleted ? (
                          <div className="text-center py-1.5 text-[11px] text-emerald-400 font-bold bg-emerald-950/30 border border-emerald-800/40 rounded-2xl flex items-center justify-center gap-1.5">
                            <Lock size={11} />
                            <span>حجز منفذ (مغلق غير قابل للتعديل)</span>
                          </div>
                        ) : (
                          <div className="text-center text-[10px] text-slate-500 font-bold pt-0.5">
                            اضغط لعرض طلبات وتفضيلات العميل
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ================= TAB 2: COMMISSIONS, TARGET & FINANCIALS ================= */}
          {activeTab === 'earnings' && (
            <div className="space-y-3">
              {/* Privacy Badge */}
              <div className="bg-indigo-950/40 border border-indigo-800/40 rounded-2xl px-3 py-2 flex items-center justify-between text-[11px] text-indigo-300 font-bold">
                <span className="flex items-center gap-1.5">
                  <EyeOff size={13} className="text-indigo-400 shrink-0" />
                  <span>عرض العمولات والتارجت فقط (أسعار الفواتير محجوبة)</span>
                </span>
                <Shield size={13} className="text-indigo-400 shrink-0" />
              </div>

              {/* Real Target Progress Gauge (Matches HRScreen Target Engine 100%, hides raw invoice sales) */}
              {targetCalc && targetCalc.targetType !== 'none' && (
                <section className="bg-gradient-to-br from-slate-900 via-indigo-950/60 to-slate-900 border border-indigo-500/35 rounded-3xl p-4 shadow-xl space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded-xl bg-indigo-500/20 text-indigo-400 flex items-center justify-center">
                        <Target size={16} />
                      </div>
                      <div>
                        <h3 className="text-xs font-black text-white">
                          {targetCalc.isDaily ? 'التارجت اليومي' : 'التارجت الشهري'}
                        </h3>
                        <p className="text-[10px] text-slate-400 font-semibold">{targetCalc.targetMethodLabel}</p>
                      </div>
                    </div>
                    <span className={`text-base font-black font-mono px-2.5 py-1 rounded-xl border ${
                      targetCalc.isTargetAchieved
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                        : 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40'
                    }`}>
                      {Math.min(100, Math.round(targetCalc.achievementPercentage))}%
                    </span>
                  </div>

                  <div className="w-full bg-slate-950 rounded-full h-3 p-0.5 border border-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-700 ${
                        targetCalc.isTargetAchieved
                          ? 'bg-gradient-to-r from-emerald-500 to-teal-400'
                          : 'bg-gradient-to-r from-amber-500 via-indigo-500 to-emerald-500'
                      }`}
                      style={{ width: `${Math.min(100, Math.round(targetCalc.achievementPercentage))}%` }}
                    />
                  </div>

                  <div className="flex items-center justify-between text-[11px] font-bold">
                    <span className="text-slate-400">
                      {targetCalc.isTargetAchieved ? (
                        <span className="text-emerald-400 flex items-center gap-1">
                          <Sparkles size={12} />
                          <span>تم تحقيق التارجت بنجاح!</span>
                        </span>
                      ) : (
                        <span>الحالة: قيد التحقيق ({targetCalc.validItemsCount} خدمة محتسبة)</span>
                      )}
                    </span>
                    {targetCalc.commissionAmount > 0 && (
                      <span className="text-emerald-400 font-mono font-black">
                        +{Math.round(targetCalc.commissionAmount)} {currency}
                      </span>
                    )}
                  </div>
                </section>
              )}

              {/* Commission KPIs (2x2 Grid for Mobile) */}
              <div className="grid grid-cols-2 gap-2.5">
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3">
                  <span className="text-[10px] font-bold text-slate-400 block">عمولة الفترة</span>
                  <span className="text-lg font-black text-emerald-400 font-mono block mt-0.5">
                    {commissionSummary.periodEarned} <span className="text-[10px] font-normal text-slate-400">{currency}</span>
                  </span>
                  <span className="text-[10px] text-slate-500 block mt-0.5 truncate">
                    {getCommissionModelLabel(currentEmployee)}
                  </span>
                </div>

                <div className="bg-slate-900 border border-indigo-500/30 rounded-2xl p-3">
                  <span className="text-[10px] font-bold text-indigo-300 block">الرصيد المتبقي للصرف</span>
                  <span className="text-lg font-black text-indigo-400 font-mono block mt-0.5">
                    {commissionSummary.remainingBalance} <span className="text-[10px] font-normal text-slate-400">{currency}</span>
                  </span>
                  <span className="text-[10px] text-slate-500 block mt-0.5">
                    مصروف: {commissionSummary.allTimePaidOut} {currency}
                  </span>
                </div>

                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3">
                  <span className="text-[10px] font-bold text-slate-400 block">إجمالي السلف</span>
                  <span className="text-lg font-black text-amber-400 font-mono block mt-0.5">
                    {financialPeriodData.totalAdvances} <span className="text-[10px] font-normal text-slate-400">{currency}</span>
                  </span>
                  <span className="text-[10px] text-slate-500 block mt-0.5">
                    {financialPeriodData.advances.length} حركة بالفترة
                  </span>
                </div>

                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3">
                  <span className="text-[10px] font-bold text-slate-400 block">المكافآت / الخصومات</span>
                  <div className="flex items-center gap-2 mt-1 font-mono text-xs font-black">
                    <span className="text-emerald-400">+{financialPeriodData.totalBonuses}</span>
                    <span className="text-slate-600">/</span>
                    <span className="text-rose-400">-{financialPeriodData.totalDeductions}</span>
                  </div>
                  <span className="text-[10px] text-slate-500 block mt-0.5">{currency}</span>
                </div>
              </div>

              {/* Advances Section (سجل السلف بين تاريخين) */}
              <div className="bg-slate-900 border border-slate-800 rounded-3xl p-3.5 space-y-2.5">
                <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                  <h4 className="text-xs font-black text-white flex items-center gap-1.5">
                    <Wallet size={14} className="text-amber-400" />
                    <span>سجل السلف ({financialPeriodData.advances.length})</span>
                  </h4>
                  <span className="text-xs font-mono font-black text-amber-400">
                    {financialPeriodData.totalAdvances} {currency}
                  </span>
                </div>

                {financialPeriodData.advances.length === 0 ? (
                  <p className="text-center text-[11px] text-slate-500 py-3">لا توجد سلف مسجلة خلال الفترة المحددة</p>
                ) : (
                  <div className="space-y-1.5">
                    {financialPeriodData.advances.map(adv => (
                      <div
                        key={adv.id}
                        onClick={() => setSelectedAdvance(adv)}
                        className="bg-slate-950/70 border border-slate-800 rounded-2xl p-2.5 flex items-center justify-between cursor-pointer active:scale-[0.99]"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-white truncate">{adv.note || 'سلفة نقدية'}</p>
                          <p className="text-[10px] text-slate-400 font-mono">{adv.date}</p>
                        </div>
                        <span className="font-mono font-black text-amber-400 text-xs shrink-0">
                          {adv.amount} {currency}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Paid-Out Tips Log ONLY (Requirement #4: NEVER shows unpaid/pending tips!) */}
              {paidOutTipsList.length > 0 && (
                <div className="bg-slate-900 border border-emerald-500/30 rounded-3xl p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                    <h4 className="text-xs font-black text-white flex items-center gap-1.5">
                      <Banknote size={14} className="text-emerald-400" />
                      <span>سجل البقشيش المصروف من الإدارة ({paidOutTipsList.length})</span>
                    </h4>
                    <span className="text-xs font-mono font-black text-emerald-400">
                      {totalPaidOutTips} {currency}
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    {paidOutTipsList.map(t => (
                      <div key={t.id} className="bg-slate-950/70 border border-slate-800 rounded-2xl p-2.5 flex items-center justify-between text-xs">
                        <div className="min-w-0">
                          <p className="font-bold text-emerald-300">تم الصرف من الإدارة</p>
                          <p className="text-[10px] text-slate-400 font-mono">
                            {(t.paidOutAt || t.date || '').split('T')[0]}
                            {t.notes ? ` • ${t.notes}` : ''}
                          </p>
                        </div>
                        <span className="font-mono font-black text-emerald-400 shrink-0">
                          +{t.amount} {currency}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Performed Services & Commissions Log (NO PRICES!) */}
              <div className="bg-slate-900 border border-slate-800 rounded-3xl p-3.5 space-y-2.5">
                <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                  <h4 className="text-xs font-black text-white flex items-center gap-1.5">
                    <Scissors size={14} className="text-indigo-400" />
                    <span>الخدمات المنفذة ({commissionSummary.periodItemsCount})</span>
                  </h4>
                  <span className="text-[11px] font-bold text-emerald-400 font-mono">
                    {commissionSummary.periodEarned} {currency}
                  </span>
                </div>

                {commissionSummary.periodItems.length === 0 ? (
                  <p className="text-center text-[11px] text-slate-500 py-4">لا توجد خدمات منفذة خلال هذه الفترة</p>
                ) : (
                  <div className="space-y-1.5 max-h-72 overflow-y-auto pr-0.5">
                    {commissionSummary.periodItems.map(item => (
                      <div key={item.id} className="bg-slate-950/70 border border-slate-800/80 rounded-2xl p-2.5 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <p className="font-bold text-white truncate">{item.serviceName}</p>
                          <p className="text-[10px] text-slate-400 mt-0.5">
                            {item.date} {item.time ? `• ${item.time}` : ''} • {item.clientName}
                          </p>
                        </div>
                        {item.commissionAmount > 0 && (
                          <span className="bg-emerald-950/60 border border-emerald-800/50 text-emerald-400 font-mono font-black text-[11px] px-2 py-1 rounded-xl shrink-0">
                            +{item.commissionAmount} {currency}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Bonuses & Deductions */}
              {(financialPeriodData.bonuses.length > 0 || financialPeriodData.deductions.length > 0) && (
                <div className="bg-slate-900 border border-slate-800 rounded-3xl p-3.5 space-y-2.5">
                  <h4 className="text-xs font-black text-white flex items-center gap-1.5 border-b border-slate-800 pb-2">
                    <Briefcase size={14} className="text-indigo-400" />
                    <span>المكافآت والخصومات</span>
                  </h4>
                  <div className="space-y-1.5">
                    {financialPeriodData.bonuses.map(b => (
                      <div key={b.id} className="bg-slate-950/70 border border-slate-800 rounded-2xl p-2.5 flex items-center justify-between text-xs">
                        <div>
                          <p className="font-bold text-emerald-300 flex items-center gap-1">
                            <ArrowUpRight size={12} />
                            <span>{b.note || 'مكافأة'}</span>
                          </p>
                          <p className="text-[10px] text-slate-500 font-mono">{b.date}</p>
                        </div>
                        <span className="font-mono font-black text-emerald-400">+{b.amount} {currency}</span>
                      </div>
                    ))}
                    {financialPeriodData.deductions.map(d => (
                      <div key={d.id} className="bg-slate-950/70 border border-slate-800 rounded-2xl p-2.5 flex items-center justify-between text-xs">
                        <div>
                          <p className="font-bold text-rose-300 flex items-center gap-1">
                            <ArrowDownRight size={12} />
                            <span>{d.note || 'خصم إداري'}</span>
                          </p>
                          <p className="text-[10px] text-slate-500 font-mono">{d.date}</p>
                        </div>
                        <span className="font-mono font-black text-rose-400">
                          -{d.amount ? `${d.amount} ${currency}` : `${d.days || 0} يوم`}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ================= TAB 3: REAL ATTENDANCE & TIMESHEET ================= */}
          {activeTab === 'attendance' && (
            <div className="space-y-3">
              {/* Attendance Counters */}
              <div className="grid grid-cols-2 gap-2.5">
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold text-slate-400">أيام الحضور</span>
                    <UserCheck size={14} className="text-emerald-400" />
                  </div>
                  <p className="text-xl font-black text-emerald-400 font-mono mt-1">{attendanceData.presentDays}</p>
                </div>

                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold text-slate-400">أيام التأخير</span>
                    <Clock size={14} className="text-amber-400" />
                  </div>
                  <p className="text-xl font-black text-amber-400 font-mono mt-1">
                    {attendanceData.lateDays}
                    <span className="text-[10px] font-normal text-slate-400 mr-1">({attendanceData.totalDelayMinutes} د)</span>
                  </p>
                </div>

                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold text-slate-400">أيام الغياب</span>
                    <UserX size={14} className="text-rose-400" />
                  </div>
                  <p className="text-xl font-black text-rose-400 font-mono mt-1">{attendanceData.absentDays}</p>
                </div>

                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold text-slate-400">الإجازات</span>
                    <Coffee size={14} className="text-sky-400" />
                  </div>
                  <p className="text-xl font-black text-sky-400 font-mono mt-1">{attendanceData.leaveDays}</p>
                </div>
              </div>

              {/* Shift Schedule Info */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl px-3.5 py-2.5 flex items-center justify-between text-xs">
                <span className="text-slate-400 font-bold">مواعيد الدوام المقررة:</span>
                <span className="font-mono font-bold text-white">
                  {currentEmployee.checkInTime || '09:00'} — {currentEmployee.checkOutTime || '21:00'}
                </span>
              </div>

              {/* Daily Real Check-In / Check-Out Log */}
              <div className="bg-slate-900 border border-slate-800 rounded-3xl p-3.5 space-y-2">
                <h4 className="text-xs font-black text-white flex items-center gap-1.5 border-b border-slate-800 pb-2">
                  <Activity size={14} className="text-indigo-400" />
                  <span>سجل الحضور والانصراف اليومي ({attendanceData.rows.length} يوم)</span>
                </h4>

                {attendanceData.rows.length === 0 ? (
                  <p className="text-center text-[11px] text-slate-500 py-5">لا توجد سجلات حضور في هذه الفترة</p>
                ) : (
                  <div className="space-y-1.5 max-h-[52vh] overflow-y-auto pr-0.5">
                    {attendanceData.rows.map(row => (
                      <div
                        key={row.date}
                        className="bg-slate-950/75 border border-slate-800/80 rounded-2xl p-2.5 flex items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <p className="font-mono font-bold text-white">{row.date}</p>
                          <div className="flex items-center gap-2 text-[10px] font-mono text-slate-400 mt-0.5">
                            <span>دخول: <strong className="text-emerald-400">{row.checkIn || '--:--'}</strong></span>
                            <span>•</span>
                            <span>انصراف: <strong className="text-amber-400">{row.checkOut || '--:--'}</strong></span>
                          </div>
                        </div>

                        <span className={`text-[10px] font-black px-2 py-0.5 rounded-full shrink-0 ${
                          row.status === 'present'
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                            : row.status === 'late'
                            ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                            : row.status === 'leave'
                            ? 'bg-sky-500/20 text-sky-300 border border-sky-500/30'
                            : row.status === 'off'
                            ? 'bg-slate-800 text-slate-400 border border-slate-700'
                            : 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                        }`}>
                          {row.statusLabel}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </main>

        {/* 4. FIXED MOBILE BOTTOM NAVIGATION (3 TABS) */}
        <nav className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[430px] z-30 bg-slate-900/95 backdrop-blur-md border-t border-slate-800 px-2 py-2">
          <div className="grid grid-cols-3 gap-1">
            {[
              { id: 'bookings', label: 'حجوزاتي', icon: Calendar, badge: todayBookings.filter(b => b.status !== 'completed' && b.status !== 'cancelled').length },
              { id: 'earnings', label: 'عمولاتي وحساباتي', icon: Award, badge: 0 },
              { id: 'attendance', label: 'الحضور والانصراف', icon: Clock, badge: 0 }
            ].map(tab => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id as BarberTab)}
                  className={`py-2 px-1 rounded-2xl flex flex-col items-center justify-center gap-1 transition-all cursor-pointer relative ${
                    isActive
                      ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/40'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <div className="relative">
                    <Icon size={18} className={isActive ? 'text-indigo-400' : 'text-slate-400'} />
                    {tab.badge > 0 && (
                      <span className="absolute -top-1.5 -left-2.5 bg-emerald-500 text-slate-950 text-[9px] font-black min-w-[16px] h-4 px-1 rounded-full flex items-center justify-center">
                        {tab.badge}
                      </span>
                    )}
                  </div>
                  <span className="text-[10px] font-black leading-none">{tab.label}</span>
                </button>
              );
            })}
          </div>
        </nav>

        {/* 5. CLIENT ARRIVAL & PREFERENCES BOTTOM SHEET (Requirement #6 & #7 — ZERO PHONE NUMBERS!) */}
        {selectedBookingDetail && (
          <div
            className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-end sm:items-center justify-center p-2"
            onClick={() => setSelectedBookingDetail(null)}
          >
            <div
              className="w-full max-w-[420px] max-h-[88vh] overflow-y-auto bg-slate-900 border border-slate-700 rounded-3xl p-4 shadow-2xl space-y-3.5"
              onClick={e => e.stopPropagation()}
            >
              {/* Header */}
              <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                <div className="min-w-0">
                  <h3 className="font-black text-base text-white flex items-center gap-1.5 truncate">
                    <User size={16} className="text-indigo-400 shrink-0" />
                    <span>{selectedBookingDetail.clientName || 'عميل'}</span>
                  </h3>
                  <p className="text-[11px] font-mono text-amber-400 font-bold mt-0.5">
                    {selectedBookingDetail.date} • {selectedBookingDetail.time}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedBookingDetail(null)}
                  className="bg-slate-800 text-slate-300 p-1.5 rounded-xl cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>

              {/* Requested Services */}
              <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-3 space-y-1.5">
                <p className="text-[11px] font-black text-indigo-300">طلبات العميل في هذا الحجز:</p>
                <div className="flex flex-wrap gap-1.5">
                  {(selectedBookingDetail.services || []).map((s, idx) => (
                    <span key={idx} className="bg-indigo-950/80 border border-indigo-800/60 text-indigo-200 text-xs px-2.5 py-1 rounded-xl font-bold">
                      {s.serviceName}
                    </span>
                  ))}
                </div>
                {selectedBookingDetail.notes && (
                  <p className="text-xs text-slate-300 pt-1.5 border-t border-slate-800/80 leading-relaxed">
                    <strong className="text-slate-400">ملاحظة الحجز: </strong>
                    {selectedBookingDetail.notes}
                  </p>
                )}
              </div>

              {/* Reference Photo (Zoom only — NO download/share) */}
              {selectedBookingDetail.referencePhotoUrl && (
                <div className="bg-slate-950/70 border border-purple-500/30 rounded-2xl p-3 space-y-2">
                  <p className="text-[11px] font-black text-purple-300 flex items-center gap-1.5">
                    <ImageIcon size={13} />
                    <span>الصورة المرجعية المطلوبة ({selectedBookingDetail.referenceStyleTitle || 'صورة القصة'})</span>
                  </p>
                  <div
                    onClick={() => setZoomedPhotoUrl(selectedBookingDetail.referencePhotoUrl || null)}
                    onContextMenu={e => e.preventDefault()}
                    className="relative rounded-2xl overflow-hidden border border-slate-800 cursor-zoom-in group"
                  >
                    <img
                      src={selectedBookingDetail.referencePhotoUrl}
                      alt="Reference"
                      draggable={false}
                      className="w-full max-h-48 object-cover pointer-events-none"
                    />
                    <div className="absolute bottom-2 left-2 bg-black/70 text-white text-[10px] font-bold px-2.5 py-1 rounded-xl flex items-center gap-1">
                      <ZoomIn size={12} />
                      <span>اضغط للتكبير</span>
                    </div>
                  </div>
                </div>
              )}

              {/* Concise Client Preferences Card (Exact 5 requested items ONLY) */}
              <div className="bg-slate-950/80 border border-amber-500/30 rounded-2xl p-3 space-y-2">
                <p className="text-[11px] font-black text-amber-300 flex items-center gap-1.5">
                  <Sparkles size={13} />
                  <span>تفضيلات العميل المسجلة</span>
                </p>

                {(() => {
                  const p = detailClient?.preferences;
                  const favStyle = [p?.hairStyleNotes, p?.beardStyleNotes].filter(Boolean).join(' — ');
                  const toolsPref = formatShavingMethod(p?.shavingMethod);
                  const drinkPref = [p?.favoriteBeverage, formatSugarLevel(p?.sugarLevel), formatWaterTemp(p?.waterTemperature)].filter(Boolean).join(' • ');
                  const allergy = p?.skinSensitivities || '';
                  const clientNotes = [p?.generalNotes, detailClient?.notes].filter(Boolean).join(' | ');

                  const hasAny = Boolean(favStyle || toolsPref || drinkPref || allergy || clientNotes);
                  if (!hasAny) {
                    return <p className="text-[11px] text-slate-500 text-center py-2">لا توجد تفضيلات مسجلة لهذا العميل بعد</p>;
                  }

                  return (
                    <div className="space-y-2 text-xs">
                      {favStyle && (
                        <div className="bg-slate-900 border border-slate-800 rounded-xl p-2">
                          <span className="text-[10px] text-slate-400 font-bold block">القصة المفضلة:</span>
                          <span className="text-white font-bold">{favStyle}</span>
                        </div>
                      )}
                      {toolsPref && (
                        <div className="bg-slate-900 border border-slate-800 rounded-xl p-2">
                          <span className="text-[10px] text-slate-400 font-bold block">الأدوات / طريقة الحلاقة:</span>
                          <span className="text-white font-bold">{toolsPref}</span>
                        </div>
                      )}
                      {drinkPref && (
                        <div className="bg-slate-900 border border-slate-800 rounded-xl p-2">
                          <span className="text-[10px] text-slate-400 font-bold block">القهوة والمشروبات المفضلة:</span>
                          <span className="text-amber-300 font-bold">{drinkPref}</span>
                        </div>
                      )}
                      {allergy && (
                        <div className="bg-rose-950/50 border border-rose-500/40 rounded-xl p-2">
                          <span className="text-[10px] text-rose-300 font-black flex items-center gap-1">
                            <AlertTriangle size={11} />
                            <span>حساسية / تحذير مهم:</span>
                          </span>
                          <span className="text-rose-200 font-bold block mt-0.5">{allergy}</span>
                        </div>
                      )}
                      {clientNotes && (
                        <div className="bg-slate-900 border border-slate-800 rounded-xl p-2">
                          <span className="text-[10px] text-slate-400 font-bold flex items-center gap-1">
                            <FileText size={10} />
                            <span>ملاحظات العميل:</span>
                          </span>
                          <span className="text-slate-200 font-medium block mt-0.5">{clientNotes}</span>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>

              {/* Action Button inside Detail Sheet (TODAY ONLY & non-completed) */}
              {selectedBookingDetail.date === todayStr &&
                selectedBookingDetail.status !== 'completed' &&
                selectedBookingDetail.status !== 'cancelled' && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = selectedBookingDetail;
                      setSelectedBookingDetail(null);
                      setExtraServicesToAdd([]);
                      setExtraServiceSearch('');
                      setCompletingBooking(target);
                    }}
                    className="w-full bg-gradient-to-r from-emerald-600 to-teal-600 text-white font-black py-3 rounded-2xl text-xs shadow-lg flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <CheckCircle2 size={16} />
                    <span>إنهاء الخدمة وفتح فاتورة للعميل</span>
                  </button>
                )}
            </div>
          </div>
        )}

        {/* 6. ZOOM-ONLY IMAGE LIGHTBOX (No download / share) */}
        {zoomedPhotoUrl && (
          <div
            className="fixed inset-0 z-[60] bg-black/95 flex items-center justify-center p-4"
            onClick={() => setZoomedPhotoUrl(null)}
            onContextMenu={e => e.preventDefault()}
          >
            <button
              type="button"
              onClick={() => setZoomedPhotoUrl(null)}
              className="absolute top-4 left-4 bg-white/15 text-white p-2 rounded-full cursor-pointer"
            >
              <X size={20} />
            </button>
            <img
              src={zoomedPhotoUrl}
              alt="Zoomed Reference"
              draggable={false}
              className="max-w-full max-h-[85vh] object-contain rounded-2xl pointer-events-none"
            />
          </div>
        )}

        {/* 7. COMPLETE BOOKING + OPTIONAL EXTRA SERVICES MODAL (TODAY ONLY, NO PRICES SHOWN!) */}
        {completingBooking && (
          <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-end sm:items-center justify-center p-2">
            <div className="w-full max-w-[420px] max-h-[88vh] overflow-y-auto bg-slate-900 border border-emerald-500/40 rounded-3xl p-4 shadow-2xl space-y-3.5">
              <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                <h3 className="text-sm font-black text-white flex items-center gap-1.5">
                  <CheckCircle2 size={16} className="text-emerald-400" />
                  <span>إنهاء الخدمة وفتح فاتورة</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setCompletingBooking(null)}
                  className="text-slate-400 hover:text-white p-1"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-3 text-xs space-y-1.5">
                <p className="text-slate-400 font-bold">العميل: <strong className="text-white">{completingBooking.clientName}</strong></p>
                <p className="text-[11px] text-slate-400 font-bold">الخدمات المسجلة بالحجز:</p>
                <div className="flex flex-wrap gap-1">
                  {(completingBooking.services || []).map((s, i) => (
                    <span key={i} className="bg-indigo-950/80 text-indigo-200 px-2 py-0.5 rounded-lg text-[11px] font-bold">
                      {s.serviceName}
                    </span>
                  ))}
                </div>
              </div>

              {/* Optional Extra Services Added by Barber (Prices hidden!) */}
              {branchSelectableServices.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-black text-emerald-300 flex items-center gap-1">
                    <Plus size={13} />
                    <span>إضافة خدمات إضافية تم تنفيذها (اختياري):</span>
                  </p>

                  {extraServicesToAdd.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {extraServicesToAdd.map(ex => (
                        <span
                          key={ex.serviceId}
                          onClick={() => setExtraServicesToAdd(prev => prev.filter(x => x.serviceId !== ex.serviceId))}
                          className="bg-emerald-500/20 border border-emerald-500/40 text-emerald-200 text-[11px] font-bold px-2.5 py-1 rounded-xl flex items-center gap-1 cursor-pointer"
                        >
                          <span>{ex.serviceName}</span>
                          <X size={11} />
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="relative">
                    <Search size={13} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500" />
                    <input
                      type="text"
                      value={extraServiceSearch}
                      onChange={e => setExtraServiceSearch(e.target.value)}
                      placeholder="ابحث لإضافة خدمة إضافية..."
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl pr-8 pl-3 py-2 text-xs text-white outline-none focus:border-emerald-500"
                    />
                  </div>

                  <div className="max-h-36 overflow-y-auto space-y-1 pr-0.5">
                    {filteredExtraServices.map(srv => {
                      const picked = extraServicesToAdd.some(x => x.serviceId === srv.id);
                      return (
                        <button
                          key={srv.id}
                          type="button"
                          onClick={() => toggleExtraService(srv)}
                          className={`w-full text-right px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-between transition-all cursor-pointer ${
                            picked
                              ? 'bg-emerald-600/25 border border-emerald-500/50 text-emerald-200'
                              : 'bg-slate-950/70 border border-slate-800 text-slate-300 hover:border-slate-700'
                          }`}
                        >
                          <span className="truncate">{srv.name}</span>
                          {picked ? <Check size={14} className="text-emerald-400 shrink-0" /> : <Plus size={14} className="text-slate-500 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  disabled={isSubmittingComplete}
                  onClick={handleConfirmCompleteBooking}
                  className="flex-1 bg-gradient-to-r from-emerald-600 to-teal-600 text-white font-black py-3 rounded-2xl text-xs shadow-lg flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isSubmittingComplete ? (
                    <RefreshCw size={14} className="animate-spin" />
                  ) : (
                    <Check size={15} />
                  )}
                  <span>تأكيد الإنهاء وإرسال للكاشير</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCompletingBooking(null)}
                  className="bg-slate-800 text-slate-300 font-bold px-4 py-3 rounded-2xl text-xs cursor-pointer"
                >
                  إلغاء
                </button>
              </div>
            </div>
          </div>
        )}

        {/* 8. ADVANCE DETAILS MODAL */}
        {selectedAdvance && (
          <div
            className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => setSelectedAdvance(null)}
          >
            <div
              className="w-full max-w-[360px] bg-slate-900 border border-slate-800 rounded-3xl p-5 shadow-2xl space-y-3"
              onClick={e => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                <h3 className="font-black text-sm text-white flex items-center gap-1.5">
                  <Wallet size={15} className="text-amber-400" />
                  <span>تفاصيل السلفة</span>
                </h3>
                <button type="button" onClick={() => setSelectedAdvance(null)} className="text-slate-400">
                  <X size={16} />
                </button>
              </div>
              <div className="bg-slate-950 p-3 rounded-2xl border border-slate-800 text-center">
                <span className="text-[10px] text-slate-400 font-bold block">المبلغ</span>
                <span className="text-2xl font-black text-amber-400 font-mono">
                  {selectedAdvance.amount} {currency}
                </span>
              </div>
              <div className="bg-slate-950/60 p-3 rounded-2xl border border-slate-800 text-xs space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-slate-400">التاريخ:</span>
                  <span className="text-white font-mono font-bold">{selectedAdvance.date}</span>
                </div>
                {selectedAdvance.note && (
                  <div className="pt-1.5 border-t border-slate-800">
                    <span className="text-slate-400 block mb-0.5">البيان:</span>
                    <span className="text-slate-200 font-medium">{selectedAdvance.note}</span>
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedAdvance(null)}
                className="w-full bg-slate-800 text-white font-bold py-2.5 rounded-xl text-xs cursor-pointer"
              >
                إغلاق
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
