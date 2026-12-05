import { useState, useMemo, useEffect } from 'react';
import { AppSettings, Transaction, Treasury, Branch, AppUser, Invoice, Booking } from '../types';
import { Wallet, ArrowDownRight, ArrowUpRight, ArrowRightLeft, XCircle, Download, Building2, Trash2, Loader2, CalendarCheck, Printer, Banknote, CreditCard, Landmark, Coins, User, X, AlertCircle, Search, ChevronRight, ChevronLeft, ChevronsRight, ChevronsLeft, RotateCcw } from 'lucide-react';
import { exportToExcel } from '../utils/exportExcel';
import { AuthService } from '../services/auth';
import { DB, dbTransactionToApp } from '../services/db';
import { getBookingAdvances } from './BookingsScreen';
import { printThermalFinancialVoucher } from './ThermalFinancialVoucher';
import { resolveMainTreasury, isMatchingTreasury, getTransactionTargetTreasuryId, getTreasuryLabel } from '../utils/treasury';
import { formatInvoiceDateTimeDisplay, parseDbDateTime, getTodayLocalDateStr, getCurrentLocalTimeStr } from '../utils/timezone';
import { isLegacyCorruptZeroingTrx } from './ClosingReportReceipt';

const isStaffAdvance = (t: any): boolean => {
  if (!t) return false;
  const desc = String(t.description || '').toLowerCase();
  const cat = String(t.category || '').toLowerCase();
  return cat === 'advance' || cat === 'سلفة' || cat.includes('سلف') || desc.includes('سلفة') || desc.includes('سلف');
};

export function TreasuryScreen({ 
  settings, 
  shiftData, 
  transactions, 
  setTransactions,
  activeBranchId,
  branches = [],
  currentUser,
  invoices = [],
  bookings = []
}: { 
  settings: AppSettings, 
  shiftData: { isOpen: boolean, date: string, initialCash: number },
  transactions: Transaction[],
  setTransactions: (t: any) => void,
  activeBranchId?: string,
  branches?: Branch[],
  currentUser?: AppUser | null,
  invoices?: Invoice[],
  bookings?: Booking[]
}) {
  const [modalType, setModalType] = useState<'deposit' | 'withdraw' | 'transfer' | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  
  const [amount, setAmount] = useState<number>(0);
  const [treasuryId, setTreasuryId] = useState<string>(settings.treasuries[0]?.id || '');
  const [toTreasuryId, setToTreasuryId] = useState<string>('');
  const [note, setNote] = useState<string>('');
  const [category, setCategory] = useState<string>('deposit');
  const [transactionDate, setTransactionDate] = useState<string>('');
  
  // Date filters
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');

  // حالة التحديث اللحظي المباشر
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<string>('');

  const activeBranch = branches.find(b => b.id === activeBranchId);

  // دالة التحديث الفوري المباشر لجلب كافة حركات الخزينة والفواتير من السيرفر دون أي تأخير
  const refreshTreasuryData = async (silent: boolean = false) => {
    if (!settings?.salonId) return;
    if (!silent) setIsRefreshing(true);
    try {
      const [dbTrxs, dbInvs] = await Promise.all([
        DB.fetchTransactions(settings.salonId),
        DB.fetchInvoices(settings.salonId)
      ]);
      if (dbTrxs && Array.isArray(dbTrxs) && setTransactions) {
        setTransactions(dbTrxs.map(dbTransactionToApp));
      }
      setLastRefreshedAt(new Date().toLocaleTimeString('ar-SA'));
    } catch (err) {
      console.error('Error refreshing treasury transactions:', err);
    } finally {
      if (!silent) setIsRefreshing(false);
    }
  };

  // المزامنة اللحظية الفورية عند فتح الشاشة واستقبال أي حركة جديدة دون انتظار
  useEffect(() => {
    refreshTreasuryData(false);

    // فحص دوري سريع كل 6 ثوانٍ أثناء التواجد في الشاشة
    const interval = setInterval(() => {
      if (!document.hidden) {
        refreshTreasuryData(true);
      }
    }, 6000);

    // الاستماع الفوري للحركات الجديدة المنشأة محلياً أو من أي تبويب
    const handleTrxSaved = (e: any) => {
      const newTrx = e.detail;
      if (newTrx && setTransactions) {
        setTransactions((prev: Transaction[]) => [
          dbTransactionToApp(newTrx),
          ...(prev || []).filter(t => t.id !== newTrx.id)
        ]);
      }
    };

    const handleBatchSaved = (e: any) => {
      const list = e.detail;
      if (Array.isArray(list) && list.length > 0 && setTransactions) {
        const newIds = new Set(list.map((t: any) => t.id));
        setTransactions((prev: Transaction[]) => [
          ...list.map(dbTransactionToApp),
          ...(prev || []).filter(t => !newIds.has(t.id))
        ]);
      }
    };

    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        bc = new BroadcastChannel('smartcut_transactions_bus');
        bc.onmessage = (msg) => {
          if (msg.data?.type === 'TRANSACTION_SAVED' && msg.data.transaction && setTransactions) {
            const t = dbTransactionToApp(msg.data.transaction);
            setTransactions((prev: Transaction[]) => [t, ...(prev || []).filter(x => x.id !== t.id)]);
          } else if (msg.data?.type === 'TRANSACTIONS_BATCH' && Array.isArray(msg.data.transactions) && setTransactions) {
            const list = msg.data.transactions.map(dbTransactionToApp);
            const newIds = new Set(list.map((t: any) => t.id));
            setTransactions((prev: Transaction[]) => [...list, ...(prev || []).filter(x => !newIds.has(x.id))]);
          }
        };
      } catch (e) {}
    }

    window.addEventListener('smartcut:transaction_saved', handleTrxSaved);
    window.addEventListener('smartcut:transactions_saved_batch', handleBatchSaved);

    return () => {
      clearInterval(interval);
      window.removeEventListener('smartcut:transaction_saved', handleTrxSaved);
      window.removeEventListener('smartcut:transactions_saved_batch', handleBatchSaved);
      if (bc) bc.close();
    };
  }, [settings.salonId, activeBranchId]);

  const getTransactionActorName = (trx: any): string => {
    if (!trx) return '-';

    // 1. الاسم المسجل مباشرة في حركة الخزينة
    const directName = trx.userName || trx.user_name || trx.createdByName || trx.createdBy || trx.cashierName || trx.cashier_name;
    if (directName && typeof directName === 'string' && directName.trim() && directName.trim() !== '-') {
      return directName.trim();
    }

    // 2. إذا كانت الحركة مرتبطة بفاتورة مبيعات، استخراج اسم الكاشير / منشئ الفاتورة
    const invId = trx.invoiceId || trx.invoice_id || (typeof trx.id === 'string' ? trx.id.match(/INV-[A-Z0-9-]+/i)?.[0] : undefined) || (typeof trx.description === 'string' ? trx.description.match(/INV-[A-Z0-9-]+/i)?.[0] : undefined);
    if (invId && invoices && invoices.length > 0) {
      const matchedInv = invoices.find(i => i.id === invId || (i as any).invoiceNumber === invId);
      if (matchedInv) {
        const invUser = (matchedInv as any).cashierName || matchedInv.createdBy || (matchedInv as any).cashier || (matchedInv as any).userName;
        if (invUser && typeof invUser === 'string' && invUser.trim()) {
          return invUser.trim();
        }
      }
    }

    // 3. إذا كانت الحركة مرتبطة بحجز أو دفعة مقدمة
    const bId = trx.bookingId || trx.booking_id || (typeof trx.id === 'string' ? trx.id.match(/BOK-[A-Z0-9-]+/i)?.[0] : undefined) || (typeof trx.description === 'string' ? (trx.description.match(/BOK-[A-Z0-9-]+/i)?.[0] || trx.description.match(/#([A-Za-z0-9-]+)/)?.[1]) : undefined);
    if (bId && bookings && bookings.length > 0) {
      const matchedBooking = bookings.find(b => b.id === bId);
      if (matchedBooking) {
        const bUser = (matchedBooking as any).createdByName || (matchedBooking as any).createdBy || matchedBooking.stylistName;
        if (bUser && typeof bUser === 'string' && bUser.trim()) {
          return bUser.trim();
        }
      }
    }

    return '-';
  };

  const handleOpenModal = (type: 'deposit' | 'withdraw' | 'transfer', specificTreasuryId?: string) => {
    setModalType(type);
    setAmount(0);
    setNote('');
    setCategory(type === 'deposit' ? 'deposit' : type === 'withdraw' ? 'expense' : 'transfer');
    setTransactionDate(shiftData.isOpen ? shiftData.date : new Date().toISOString().split('T')[0]);

    const mainTreasury = resolveMainTreasury(settings.treasuries);
    const firstNonMain = settings.treasuries.find(t => t.id !== mainTreasury.id) || settings.treasuries[0];

    if (type === 'transfer') {
      if (specificTreasuryId) {
        if (specificTreasuryId === mainTreasury.id) {
          setTreasuryId(mainTreasury.id);
          setToTreasuryId(firstNonMain?.id || '');
        } else {
          // التحويل من الخزينة الرئيسية إلى الخزينة المحددة (مثلاً: أورانج)
          setTreasuryId(mainTreasury.id);
          setToTreasuryId(specificTreasuryId);
        }
      } else {
        setTreasuryId(mainTreasury.id);
        setToTreasuryId(firstNonMain?.id || '');
      }
    } else {
      setTreasuryId(specificTreasuryId || settings.treasuries[0]?.id || '');
    }
  };

  const handleSubmit = async () => {
    if (isSubmitting) return;
    if ((modalType === 'withdraw' || modalType === 'transfer') && !shiftData?.isOpen) {
      alert('⛔ لا يمكن صرف نقدية أو تحويل أرصدة أو خروج أي مبالغ والوردية مغلقة! يرجى فتح الوردية أولاً.');
      return;
    }
    if (amount <= 0) {
      alert('المبلغ غير صحيح');
      return;
    }
    if (!treasuryId) {
      alert('الرجاء تحديد الخزينة');
      return;
    }
    if (!transactionDate) {
      alert('الرجاء إدخال التاريخ');
      return;
    }

    const effectiveDay = transactionDate || (shiftData && shiftData.isOpen && shiftData.date ? shiftData.date : getTodayLocalDateStr());
    const date = `${effectiveDay}T${getCurrentLocalTimeStr()}`;
    const nowIso = new Date().toISOString();
    const isMatchingCurrentShift = Boolean(shiftData && shiftData.isOpen && shiftData.date === effectiveDay);
    const sDate = isMatchingCurrentShift ? shiftData.date : effectiveDay;
    const sId = isMatchingCurrentShift ? ((shiftData as any).shiftId || (shiftData as any).id) : undefined;
    const sCode = isMatchingCurrentShift ? ((shiftData as any).shiftCode || (shiftData as any).shift_code || sId) : undefined;
    
    setIsSubmitting(true);
    try {
      if (modalType === 'transfer') {
        if (treasuryId === toTreasuryId) {
          alert('لا يمكن التحويل لنفس الخزينة');
          setIsSubmitting(false);
          return;
        }
        
        const sourceTreasuryObj = settings.treasuries.find(t => t.id === treasuryId);
        const targetTreasuryObj = settings.treasuries.find(t => t.id === toTreasuryId);

        const trxOut: Transaction = {
          id: 'TRX-TRF-OUT-' + Date.now() + '-' + Math.random().toString(36).substring(2,7),
          salonId: settings.salonId,
          date,
          createdAt: nowIso,
          type: 'out',
          amount,
          category: 'transfer',
          description: note || `تحويل إلى ${targetTreasuryObj?.name || toTreasuryId}`,
          treasury: treasuryId,
          treasuryId: treasuryId,
          treasuryName: sourceTreasuryObj?.name,
          branchId: activeBranchId,
          branchCode: activeBranch?.code,
          createdBy: currentUser?.name || 'الكاشير',
          userId: currentUser?.id,
          userName: currentUser?.name || 'الكاشير',
          shiftDate: sDate,
          shiftId: sId,
          shiftCode: sCode
        } as any;

        const trxIn: Transaction = {
          id: 'TRX-TRF-IN-' + Date.now() + '-' + Math.random().toString(36).substring(2,7),
          salonId: settings.salonId,
          date,
          createdAt: nowIso,
          type: 'in',
          amount,
          category: 'transfer',
          description: note || `تحويل من ${sourceTreasuryObj?.name || treasuryId}`,
          treasury: toTreasuryId,
          treasuryId: toTreasuryId,
          treasuryName: targetTreasuryObj?.name,
          branchId: activeBranchId,
          branchCode: activeBranch?.code,
          createdBy: currentUser?.name || 'الكاشير',
          userId: currentUser?.id,
          userName: currentUser?.name || 'الكاشير',
          shiftDate: sDate,
          shiftId: sId,
          shiftCode: sCode
        } as any;
        
        // حفظ فوري ومؤكد في قاعدة بيانات Supabase
        await DB.saveTransaction(trxOut, settings.salonId);
        await DB.saveTransaction(trxIn, settings.salonId);

        setTransactions((prev: Transaction[]) => [trxOut, trxIn, ...(prev || []).filter(t => t.id !== trxOut.id && t.id !== trxIn.id)]);
      } else {
        const selectedTreasuryObj = settings.treasuries.find(t => t.id === treasuryId);
        const trx: Transaction = {
          id: `TRX-${modalType.toUpperCase()}-` + Date.now() + '-' + Math.random().toString(36).substring(2,7),
          salonId: settings.salonId,
          date,
          createdAt: nowIso,
          type: modalType === 'deposit' ? 'in' : 'out',
          amount,
          category,
          description: note,
          treasury: treasuryId,
          treasuryId: treasuryId,
          treasuryName: selectedTreasuryObj?.name,
          branchId: activeBranchId,
          branchCode: activeBranch?.code,
          createdBy: currentUser?.name || 'الكاشير',
          userId: currentUser?.id,
          userName: currentUser?.name || 'الكاشير',
          shiftDate: sDate,
          shiftId: sId,
          shiftCode: sCode
        } as any;

        await DB.saveTransaction(trx, settings.salonId);
        setTransactions((prev: Transaction[]) => [trx, ...(prev || []).filter(t => t.id !== trx.id)]);
      }
      
      setModalType(null);
    } catch (err) {
      console.error('Error saving transaction in TreasuryScreen:', err);
      alert('حدث خطأ أثناء حفظ الحركة المالية. يرجى المحاولة مرة أخرى.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const [deletingId, setDeletingId] = useState<string | null>(null);

  const handlePrintTransactionVoucher = (trx: Transaction) => {
    const isAdv = isStaffAdvance(trx);
    const treasuryName = settings.treasuries.find(t => t.id === trx.treasury)?.name || trx.treasury || 'الخزينة الرئيسية';
    const dateStr = trx.date 
      ? (trx.date.includes('T') ? trx.date.replace('T', ' ').substring(0, 19) : trx.date) 
      : new Date().toISOString().replace('T', ' ').substring(0, 19);

    if (isAdv) {
      printThermalFinancialVoucher(settings, {
        voucherType: 'advance',
        voucherNumber: trx.id,
        date: dateStr,
        employeeName: trx.description || 'موظف',
        amount: Number(trx.amount),
        treasuryName: treasuryName,
        note: trx.description || 'سلفة نقدية',
        issuedBy: getTransactionActorName(trx) !== '-' ? getTransactionActorName(trx) : (currentUser?.name || 'مدير النظام'),
        shiftDate: trx.shiftDate
      });
    } else {
      printThermalFinancialVoucher(settings, {
        voucherType: 'expense',
        voucherNumber: trx.id,
        date: dateStr,
        expenseCategory: trx.expenseCategory || translateCategory(trx.category),
        amount: Number(trx.amount),
        treasuryName: treasuryName,
        note: trx.description || 'سند صرف مصروف',
        issuedBy: getTransactionActorName(trx) !== '-' ? getTransactionActorName(trx) : (currentUser?.name || 'مدير النظام'),
        shiftDate: trx.shiftDate
      });
    }
  };

  const canDeleteTransaction = useMemo(() => {
    if (!currentUser) return true;
    return (
      currentUser.role === 'admin' || 
      currentUser.role === 'owner' || 
      currentUser.role === 'programmer' || 
      currentUser.actions?.includes('manage_treasury_delete') || 
      currentUser.actions?.includes('delete_transactions') ||
      currentUser.actions?.includes('*') ||
      AuthService.canDo('pos_void', currentUser)
    );
  }, [currentUser]);

  const handleDeleteTransaction = async (trx: Transaction) => {
    // 1. فحص الصلاحيات
    const isAuthorized = canDeleteTransaction;

    if (!isAuthorized) {
      alert('عذراً، حذف الحركات المالية يتطلب صلاحية الإدارة (الأدمن أو المالك).');
      return;
    }

    if (trx.id.startsWith('TRX-INV-')) {
      alert('هذه الحركة مسجلة تلقائياً من فاتورة مبيعات. لحذفها، يرجى حذف الفاتورة أو إلغاؤها من شاشة الفواتير.');
      return;
    }

    if (isShiftClosingTransferTrx(trx)) {
      alert('⛔ لا يمكن حذف حركة ترحيل إغلاق الوردية (تصفير الخزائن) يدوياً لمنع اختلال أرصدة الخزائن وفقدان الترحيل.');
      return;
    }

    // 2. فحص نوع الحركة وتقديم إيضاح للمستخدم
    const isSales = trx.category === 'sales' || trx.category === 'مبيعات' || (trx as any).invoiceId;
    const isCustody = trx.category === 'عهدة افتتاحية' || trx.category === 'initial_cash';
    const isTransfer = trx.category === 'transfer' || trx.id.includes('TRF');

    let warningMsg = '';
    if (isSales) {
      warningMsg = '\n\nملاحظة: هذه الحركة ناتجة عن فاتورة مبيعات. لحذف الفاتورة بالكامل وإلغاء خدماتها وتعديل المخزون وعمولات الموظفين، يرجى حذفها من شاشة الفواتير.';
    } else if (isCustody) {
      warningMsg = '\n\nتحذير: هذه الحركة تمثل عهدة افتتاحية للوردية، وحذفها سيؤثر على مطابقة رصيد الوردية والخزينة.';
    }

    // فحص ما إذا كان هناك طرف مقابل لعملية التحويل بين الخزائن
    let pairedTrx: Transaction | undefined;
    if (isTransfer) {
      pairedTrx = transactions.find(t => 
        t.id !== trx.id && 
        (t.category === 'transfer' || t.id.includes('TRF')) && 
        t.amount === trx.amount && 
        t.date === trx.date &&
        t.type !== trx.type
      );
    }

    let confirmText = `هل أنت متأكد من حذف هذه الحركة المالية نهائياً؟\n` +
      `----------------------------------------\n` +
      `• رقم الحركة: ${trx.id}\n` +
      `• التاريخ: ${formatInvoiceDateTimeDisplay(trx.date, 'ar-SA')}\n` +
      `• الخزينة: ${settings.treasuries.find(t => t.id === trx.treasury)?.name || trx.treasury}\n` +
      `• المبلغ: ${trx.type === 'in' ? '+' : '-'}${trx.amount.toFixed(2)} ${settings.currency}\n` +
      `• البيان: ${trx.description || '-'}` +
      warningMsg;

    let deletePairToo = false;
    if (pairedTrx) {
      confirmText += `\n\nتم العثور على الطرف المقابل لعملية التحويل (الخزينة الأخرى: ${settings.treasuries.find(t => t.id === pairedTrx?.treasury)?.name || pairedTrx.treasury}).\nهل تريد حذف طرفي التحويل معاً لإبقاء الخزينتين متوازنتين؟`;
    }

    if (!window.confirm(confirmText)) return;

    if (pairedTrx) {
      deletePairToo = window.confirm(`هل نؤكد حذف طرفي التحويل معاً (${trx.id} و ${pairedTrx.id})؟\n• انقر "موافق" لحذف الطرفين معاً.\n• انقر "إلغاء" لحذف هذا الطرف فقط.`);
    }

    try {
      setDeletingId(trx.id);

      // 1. حذف من قاعدة البيانات Supabase
      await DB.deleteTransaction(trx.id);
      await DB.remove('transactions', trx.id);

      if (deletePairToo && pairedTrx) {
        await DB.deleteTransaction(pairedTrx.id);
        await DB.remove('transactions', pairedTrx.id);
      }

      // 2. تحديث الحالة في الواجهة المحلية
      const idsToDelete = new Set([trx.id, ...(deletePairToo && pairedTrx ? [pairedTrx.id] : [])]);
      setTransactions(transactions.filter(t => !idsToDelete.has(t.id)));

      alert(deletePairToo ? 'تم حذف طرفي عملية التحويل بنجاح.' : 'تم حذف الحركة المالية بنجاح.');
    } catch (err: any) {
      console.error('Error deleting transaction:', err);
      alert('حدث خطأ أثناء الحذف: ' + (err?.message || 'يرجى المحاولة مجدداً'));
    } finally {
      setDeletingId(null);
    }
  };
  const [categoryFilter, setCategoryFilter] = useState<
    'all' | 'sales' | 'expense' | 'purchases' | 'payroll' | 'transfer' | 'custody' | 'deposit_withdraw'
  >('all');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(20);
  const [searchTerm, setSearchTerm] = useState<string>('');

  useEffect(() => {
    setCurrentPage(1);
  }, [fromDate, toDate, categoryFilter, searchTerm, pageSize]);

  // دمج الحركات المسجلة مع أي فواتير مكتملة لم يُسجل لها حركة في جدول transactions مع منع التكرار بشكل قطعي
  const unifiedTransactions = useMemo(() => {
    // دالة استخراج الكود النظيف لرقم الفاتورة لإزالة أي بادئات أو زوائد (-0, INV-, TRX-)
    const getCleanInvoiceId = (id?: string | null) => {
      if (!id || typeof id !== 'string') return '';
      return id.replace(/^TRX-+/i, '').replace(/^INV-+/i, '').replace(/-\d+$/, '').trim().toUpperCase();
    };

    // 1. التحقق الشامل من تغطية أي فاتورة بحركة حقيقية مسجلة مسبقاً
    const isInvoiceCovered = (invId: string, invAmount?: number, invDate?: string, invTreasury?: string) => {
      if (!invId) return false;
      const cleanInvId = getCleanInvoiceId(invId);
      return (transactions || []).some(t => {
        if (!t) return false;
        const tInvId = (t as any).invoiceId || (t as any).invoice_id;
        if (tInvId && (tInvId === invId || (cleanInvId && getCleanInvoiceId(tInvId) === cleanInvId))) return true;
        if (typeof t.id === 'string') {
          if (t.id.includes(invId) || (cleanInvId && t.id.toUpperCase().includes(cleanInvId))) return true;
        }
        if (typeof t.description === 'string') {
          if (t.description.includes(invId) || (cleanInvId && t.description.toUpperCase().includes(cleanInvId))) return true;
        }
        // فحص إضافي: نفس المبلغ ونفس التاريخ بالدقيقة ونفس الخزينة والمبيعات
        if (invAmount !== undefined && Math.abs(Number(t.amount) - invAmount) < 0.01 && (t.category === 'sales' || t.category === 'مبيعات')) {
          const tDate = (t.date || '').slice(0, 16);
          const iDate = (invDate || '').slice(0, 16);
          if (tDate && iDate && tDate === iDate) {
            const tTreas = t.treasury || (t as any).treasuryId;
            if (!invTreasury || !tTreas || tTreas === invTreasury) return true;
          }
        }
        return false;
      });
    };

    // 2. تنقية الحركات المسجلة وحذف أي حركات مصطنعة مكررة أو حركات عربون مكررة
    const cleanedRealTrxs: Transaction[] = [];
    const seenTrxKeys = new Set<string>();

    (transactions || []).forEach(t => {
      if (!t || !t.id) return;
      if (isLegacyCorruptZeroingTrx(t)) return;

      if (seenTrxKeys.has(t.id)) return;

      // استبعاد أي حركة تنتمي لفاتورة محذوفة نهائياً أو ملغاة
      const rawInvId = (t as any).invoiceId || (t as any).invoice_id || (typeof t.id === 'string' ? t.id.match(/INV-[A-Z0-9-]+/i)?.[0] : null) || (typeof t.description === 'string' ? t.description.match(/INV-[A-Z0-9-]+/i)?.[0] : null);
      const cleanInvId = getCleanInvoiceId(rawInvId);
      if (rawInvId) {
        if (DB.deletedInvoiceIds.has(rawInvId) || (cleanInvId && DB.deletedInvoiceIds.has(cleanInvId))) {
          return;
        }
        if ((t.category === 'sales' || t.category === 'مبيعات') && Array.isArray(invoices)) {
          const matchedInv = invoices.find(i => i.id === rawInvId || (cleanInvId && getCleanInvoiceId(i.id) === cleanInvId) || i.invoiceNumber === rawInvId);
          if (matchedInv && (matchedInv.status === 'cancelled' || (matchedInv as any).is_cancelled)) {
            return;
          }
          // استبعاد أي حركة مبيعات قديمة متبقية من خزينة خاطئة بعد تعديل طريقة الدفع في الفاتورة
          if (matchedInv && matchedInv.status !== 'deferred') {
            const invMethods = (matchedInv.paymentMethods && matchedInv.paymentMethods.length > 0)
              ? matchedInv.paymentMethods.filter((pm: any) => pm.treasuryId && pm.treasuryId !== 'cashback' && pm.treasuryId !== 'remedy_free' && Number(pm.amount) > 0)
              : (matchedInv.treasuryId || matchedInv.paymentMethod ? [{ treasuryId: matchedInv.treasuryId || matchedInv.paymentMethod, amount: Number(matchedInv.paid ?? matchedInv.total) || 0 }] : []);
            if (invMethods.length > 0) {
              const trxTreasuryId = getTransactionTargetTreasuryId(t, settings.treasuries);
              const belongsToCurrentPayment = invMethods.some((pm: any) => {
                const pmTreasuryId = getTransactionTargetTreasuryId({ treasury: pm.treasuryId }, settings.treasuries);
                return pmTreasuryId === trxTreasuryId;
              });
              if (!belongsToCurrentPayment) {
                return;
              }
            }
          }
        }
      }

      // إذا كانت هناك حركة مصطنعة بادئة بـ TRX-INV-INV- وتوجد حركة أصلية مسجلة لنفس الفاتورة، نتجاهل المصطنعة تماماً
      if (typeof t.id === 'string' && t.id.startsWith('TRX-INV-INV-')) {
        const invMatch = t.id.match(/INV-[A-Z0-9-]+/i)?.[0];
        if (invMatch) {
          const hasOtherTrx = (transactions || []).some(o => o.id !== t.id && (
            (o as any).invoiceId === invMatch ||
            (o as any).invoice_id === invMatch ||
            (typeof o.id === 'string' && o.id.includes(invMatch) && !o.id.startsWith('TRX-INV-INV-')) ||
            (typeof o.description === 'string' && o.description.includes(invMatch))
          ));
          if (hasOtherTrx) return;
        }
      }

      // منع تكرار نفس الحركة (بنفس الـ ID أو نفس الفاتورة/الحجز وطريقة الدفع والمبلغ والتاريخ)
      const bId = (t as any).bookingId || (t as any).booking_id || (typeof t.id === 'string' ? t.id.match(/BOK-[A-Z0-9-]+/i)?.[0] : null);

      let dedupKey = t.id;
      if (cleanInvId && (t.category === 'sales' || t.category === 'مبيعات')) {
        dedupKey = `INV_${cleanInvId}_${t.treasury || (t as any).treasuryId}_${t.amount}_${(t.date || '').slice(0, 16)}`;
      } else if (bId && (t.category === 'مقدم حجز' || t.category === 'booking_advance' || t.category === 'advance')) {
        dedupKey = `BOK_${bId}_${t.treasury || (t as any).treasuryId}_${t.amount}_${(t.date || '').slice(0, 16)}`;
      }

      if (seenTrxKeys.has(dedupKey)) {
        return; // حركة مكررة
      }
      seenTrxKeys.add(t.id);
      seenTrxKeys.add(dedupKey);
      if (cleanInvId) {
        seenTrxKeys.add(`INV_CLEAN_${cleanInvId}`);
      }
      cleanedRealTrxs.push(t);
    });

    // 3. إنشاء حركات افتراضية فقط للفواتير التي لا تملك أي حركة مالية على الإطلاق
    const syntheticTrxs: Transaction[] = [];
    (invoices || []).forEach(inv => {
      if (inv.status === 'cancelled' || (inv as any).is_cancelled || (inv as any).isCancelled) return;
      const cleanInvId = getCleanInvoiceId(inv.id);
      if (cleanInvId && seenTrxKeys.has(`INV_CLEAN_${cleanInvId}`)) return;
      if (isInvoiceCovered(inv.id, Number(inv.total) || 0, inv.date, inv.treasuryId || inv.paymentMethod)) return;

      const methods = (inv.paymentMethods && inv.paymentMethods.length > 0)
        ? inv.paymentMethods
        : [{ amount: Number(inv.total) || 0, treasuryId: inv.treasuryId || inv.paymentMethod || 'cash' }];

      methods.forEach((split: any, idx: number) => {
        if (split.treasuryId === 'cashback' || split.treasuryId === 'remedy_free') return;
        const amt = Number(split.amount) || 0;
        if (amt <= 0) return;

        const synthDedupKey = `INV_${cleanInvId || inv.id}_${split.treasuryId || inv.treasuryId || 'cash'}_${amt}_${(inv.date || '').slice(0, 16)}`;
        if (seenTrxKeys.has(synthDedupKey)) return;

        // صياغة المعرف بدون تكرار بادئة INV
        const baseId = inv.id.startsWith('INV-') ? `TRX-${inv.id}` : `TRX-INV-${inv.id}`;
        const synthId = `${baseId}${methods.length > 1 ? `-${idx + 1}` : ''}`;
        if (seenTrxKeys.has(synthId)) return;

        seenTrxKeys.add(synthId);
        seenTrxKeys.add(synthDedupKey);
        if (cleanInvId) {
          seenTrxKeys.add(`INV_CLEAN_${cleanInvId}`);
        }

        syntheticTrxs.push({
          id: synthId,
          salonId: (inv as any).salonId || (inv as any).salon_id || settings.salonId,
          date: inv.date,
          type: 'in',
          amount: amt,
          category: 'sales',
          description: `مبيعات - فاتورة ${inv.id}${inv.clientName ? ` (${inv.clientName})` : ''}`,
          treasury: split.treasuryId || inv.treasuryId || inv.paymentMethod || 'cash',
          branchId: (inv as any).branchId || (inv as any).branch_id || activeBranchId,
          branchCode: (inv as any).branchCode || (inv as any).branch_code || activeBranch?.code,
          invoiceId: inv.id,
          userName: (inv as any).cashierName || (inv as any).cashier_name || (inv as any).created_by || inv.createdBy || undefined
        } as any);
      });
    });

    return [...cleanedRealTrxs, ...syntheticTrxs];
  }, [transactions, invoices, settings.salonId, activeBranchId, activeBranch]);

  // ---- مقدمات الحجوزات المحصلة في تاريخ الوردية حسب طريقة الدفع ----
  const bookingAdvancesSummary = useMemo(() => {
    const shiftDate = shiftData?.date || '';
    if (!shiftDate) return { total: 0, byTreasury: [] as { treasuryId: string; treasuryName: string; amount: number; count: number }[], totalCount: 0 };

    const treasuryMap: Record<string, { treasuryId: string; treasuryName: string; amount: number; count: number }> = {};

    (bookings || []).forEach(b => {
      if (b.status === 'cancelled') return;
      const advances = getBookingAdvances(b);
      advances.forEach(adv => {
        const advDate = adv.date ? adv.date.split('T')[0].trim() : '';
        if (advDate !== shiftDate) return;
        const amt = Number(adv.amount) || 0;
        if (amt <= 0) return;

        const tId = adv.treasuryId || adv.paymentMethod || 'cash';
        // Determine treasury name
        let tName = adv.treasuryName || '';
        if (!tName) {
          const found = settings.treasuries?.find(t => t.id === tId);
          tName = found ? found.name : (tId === 'cash' ? 'كاش (الدرج)' : tId === 'card' ? 'شبكة / مدى' : tId === 'transfer' ? 'تحويل بنكي' : tId);
        }

        if (!treasuryMap[tId]) {
          treasuryMap[tId] = { treasuryId: tId, treasuryName: tName, amount: 0, count: 0 };
        }
        treasuryMap[tId].amount += amt;
        treasuryMap[tId].count += 1;
      });
    });

    const byTreasury = Object.values(treasuryMap).sort((a, b) => b.amount - a.amount);
    const total = byTreasury.reduce((s, r) => s + r.amount, 0);
    const totalCount = byTreasury.reduce((s, r) => s + r.count, 0);
    return { total, byTreasury, totalCount };
  }, [bookings, shiftData?.date, settings.treasuries]);

  const mainTreasuryId = useMemo(() => {
    return resolveMainTreasury(settings.treasuries).id;
  }, [settings.treasuries]);

  const isShiftClosingTransferTrx = (t: any): boolean => {
    if (!t) return false;
    if (
      t.isZeroing ||
      t.isShiftZeroing ||
      t.isShiftSweep ||
      t.isClosing ||
      t.subCategory === 'shift_zeroing' ||
      t.subCategory === 'shift_sweep'
    ) {
      return true;
    }
    const id = String(t.id || '').toUpperCase();
    const desc = String(t.description || '').toLowerCase();
    const cat = String(t.category || '').toLowerCase();

    if (
      id.startsWith('TRX-SWP-OUT-') ||
      id.startsWith('TRX-SWP-IN-') ||
      id.startsWith('TRX-CLOSE-')
    ) {
      return true;
    }
    if (
      (id.startsWith('TRX-OUT-') || id.startsWith('TRX-IN-')) &&
      (desc.includes('تصفير') || desc.includes('إغلاق') || desc.includes('اغلاق') || desc.includes('توريد'))
    ) {
      return true;
    }
    return (
      desc.includes('تحويل إغلاق وردية') ||
      desc.includes('تحويل اغلاق وردية') ||
      desc.includes('تصفير') ||
      desc.includes('نقل الرصيد') ||
      desc.includes('نقل رصيد') ||
      desc.includes('ترحيل رصيد') ||
      desc.includes('تحويل تصفير') ||
      desc.includes('إغلاق وردية') ||
      desc.includes('اغلاق وردية') ||
      desc.includes('إغلاق الخزائن') ||
      desc.includes('اغلاق الخزائن') ||
      desc.includes('توريد رصيد') ||
      cat === 'shift_zeroing' ||
      cat === 'zeroing' ||
      cat === 'shift_sweep' ||
      cat.includes('تصفير')
    );
  };

  const isAnyTransferTrx = (t: any): boolean => {
    if (!t) return false;
    if (isShiftClosingTransferTrx(t)) return true;
    const id = String(t.id || '').toUpperCase();
    const cat = String(t.category || '').toLowerCase();
    const expCat = String(t.expenseCategory || t.expense_category || '').toLowerCase();
    const desc = String(t.description || '').toLowerCase();
    return (
      cat === 'transfer' ||
      cat.includes('transfer') ||
      cat.includes('تحويل') ||
      expCat === 'transfer' ||
      expCat.includes('transfer') ||
      expCat.includes('تحويل') ||
      id.includes('TRF') ||
      desc.includes('تحويل إلى') ||
      desc.includes('تحويل الى') ||
      desc.includes('تحويل من') ||
      desc.includes('تحويل بين الخزن')
    );
  };

  // الحركات المفلترة حسب الفترة الزمنية المحددة (إن وجدت) لتنعكس على بطاقات الخزائن والرصيد
  const dateFilteredTransactions = useMemo(() => {
    let list = unifiedTransactions;
    if (fromDate) {
      const from = parseDbDateTime(fromDate);
      list = list.filter(t => parseDbDateTime(t.date) >= from);
    }
    if (toDate) {
      const to = parseDbDateTime(toDate);
      to.setHours(23, 59, 59, 999);
      list = list.filter(t => parseDbDateTime(t.date) <= to);
    }
    return list;
  }, [unifiedTransactions, fromDate, toDate]);

  const getTreasuryTotals = (tId: string) => {
    const isMain = tId === mainTreasuryId;

    // كل حركة مالية تنتمي بشكل قطعي وحصري لخزينة واحدة فقط - فصل صارم يمنع أي تسرب مالي نهائياً
    const trxs = dateFilteredTransactions.filter(t => {
      const assignedId = getTransactionTargetTreasuryId(t, settings.treasuries);
      return assignedId === tId;
    });

    // للخزينة الرئيسية: يدخلها جميع تحويلات إغلاق الوردية من الخزائن الأخرى + أي إيداعات
    // لباقي الخزائن (كاش الدرج، فيزا، انستاباي، فودافون كاش...): استبعاد تحويلات الإغلاق/التصفير من المقبوضات والمدفوعات
    // حتى يعكس الصافي إجمالي الدخل الفعلي مطروحاً منه المصروفات والمدفوعات الفعلية الصادرة منها فقط عن الفترة المحددة
    const inTrxs = trxs.filter(t => {
      if (t.type !== 'in') return false;
      if (!isMain && isShiftClosingTransferTrx(t)) return false;
      return true;
    });

    const outTrxs = trxs.filter(t => {
      const isOut = t.type === 'out' || (t.type as string) === 'expense';
      if (!isOut) return false;
      // استبعاد تحويلات إغلاق الوردية (التصفير/التوريد للخزينة الرئيسية) من المدفوعات حتى لا تضخم المصروفات أو تعطي عجزاً وهمياً
      if (isShiftClosingTransferTrx(t)) return false;
      return true;
    });

    // Inflows (المقبوضات والإيرادات)
    const totalCustody = inTrxs
      .filter(t => t.category === 'عهدة افتتاحية' || t.category === 'initial_cash')
      .reduce((sum, t) => sum + t.amount, 0);

    const totalSales = inTrxs
      .filter(t => t.category === 'sales' || t.category === 'مبيعات')
      .reduce((sum, t) => sum + t.amount, 0);

    // مقدمات الحجز (العربون) - بند مستقل واضح لأنها أموال دخلت فعلياً للمحل
    const totalBookingAdvances = inTrxs
      .filter(t => t.category === 'مقدم حجز' || t.category === 'booking_advance' || t.category === 'advance')
      .reduce((sum, t) => sum + t.amount, 0);

    const totalDeposits = inTrxs
      .filter(t => t.category === 'deposit' || t.category === 'partner_deposit')
      .reduce((sum, t) => sum + t.amount, 0);

    const totalTransfersIn = inTrxs
      .filter(t => t.category === 'transfer' || isAnyTransferTrx(t))
      .reduce((sum, t) => sum + t.amount, 0);

    const isStaffAdvanceLocal = (t: Transaction) => {
      const isOut = t.type === 'out' || (t.type as string) === 'expense';
      if (!isOut) return false;
      const cat = (t.category || '').toLowerCase();
      const desc = (t.description || '').toLowerCase();
      const expCat = ((t as any).expenseCategory || (t as any).expense_category || '').toLowerCase();
      return (
        cat === 'hr_advance' ||
        cat === 'staff_advance' ||
        cat === 'advance' ||
        cat.includes('سلف') ||
        expCat.includes('سلف') ||
        desc.includes('سلفة') ||
        desc.includes('سلف')
      );
    };

    // Outflows (المدفوعات والمصروفات الفعلية فقط بدون تحويلات الإغلاق)
    const totalExpenses = outTrxs
      .filter(t => {
        if (isStaffAdvanceLocal(t)) return false;
        if (isAnyTransferTrx(t)) return false;
        const cat = (t.category || '').toLowerCase();
        const expCat = ((t as any).expenseCategory || (t as any).expense_category || '').toLowerCase();
        if (cat === 'sales' || cat === 'مبيعات' || expCat === 'sales' || expCat === 'مبيعات') return false;
        if (cat === 'booking_advance' || cat === 'مقدم حجز' || expCat === 'booking_advance' || expCat === 'مقدم حجز') return false;
        if (cat === 'purchase' || cat === 'مشتريات' || cat === 'supplier_payment' || cat === 'supplier' || cat === 'سداد مورد' || expCat === 'purchase' || expCat === 'supplier_payment' || expCat === 'supplier') return false;
        if (cat === 'salary' || cat === 'salaries' || cat === 'رواتب' || cat === 'راتب' || expCat === 'salary' || expCat === 'salaries') return false;
        if (cat === 'commission' || cat === 'commission_payout' || cat === 'عمولة' || expCat === 'commission' || expCat === 'commission_payout') return false;
        if (cat === 'withdrawal' || cat === 'partner_withdrawal' || cat === 'deposit' || cat === 'partner_deposit' || cat === 'partner_profit' || expCat === 'withdrawal' || expCat === 'partner_withdrawal') return false;
        return cat === 'expense' || cat === 'مصروفات' || cat.includes('مصروف') || Boolean(expCat);
      })
      .reduce((sum, t) => sum + t.amount, 0);

    const totalPurchases = outTrxs
      .filter(t => t.category === 'purchase' || t.category === 'مشتريات')
      .reduce((sum, t) => sum + t.amount, 0);

    const totalSupplierPayments = outTrxs
      .filter(t => t.category === 'supplier_payment' || t.category === 'supplier' || t.category === 'سداد مورد')
      .reduce((sum, t) => sum + t.amount, 0);

    const totalSalaries = outTrxs
      .filter(t => t.category === 'salary' || t.category === 'salaries' || t.category === 'رواتب' || t.category === 'راتب')
      .reduce((sum, t) => sum + t.amount, 0);

    const totalAdvances = outTrxs
      .filter(isStaffAdvanceLocal)
      .reduce((sum, t) => sum + t.amount, 0);

    const totalCommissions = outTrxs
      .filter(t => t.category === 'commission' || t.category === 'commission_payout' || t.category === 'عمولة')
      .reduce((sum, t) => sum + t.amount, 0);

    const totalTransfersOut = outTrxs
      .filter(t => isAnyTransferTrx(t))
      .reduce((sum, t) => sum + t.amount, 0);

    const totalWithdrawals = outTrxs
      .filter(t => t.category === 'withdrawal' || t.category === 'partner_withdrawal')
      .reduce((sum, t) => sum + t.amount, 0);

    const totalIn = inTrxs.reduce((sum, t) => sum + t.amount, 0);
    const totalOut = outTrxs.reduce((sum, t) => sum + t.amount, 0);

    return { 
      totalIn, 
      totalOut, 
      totalCustody, 
      totalSales, 
      totalBookingAdvances,
      totalDeposits, 
      totalTransfersIn, 
      totalExpenses, 
      totalPurchases, 
      totalSupplierPayments, 
      totalSalaries, 
      totalAdvances, 
      totalCommissions, 
      totalTransfersOut, 
      totalWithdrawals, 
      balance: totalIn - totalOut 
    };
  };

  const translateCategory = (cat: string) => {
    const dict: Record<string, string> = {
      sales: 'مبيعات',
      مبيعات: 'مبيعات',
      'عهدة افتتاحية': 'عهدة افتتاحية',
      initial_cash: 'عهدة افتتاحية',
      advance: 'سلفة موظف',
      hr_advance: 'سلفة موظف',
      staff_advance: 'سلفة موظف',
      سلف: 'سلفة موظف',
      سلفة: 'سلفة موظف',
      'سلفة موظف': 'سلفة موظف',
      booking_advance: 'مقدمات حجز',
      'مقدم حجز': 'مقدمات حجز',
      expense: 'مصروفات',
      مصروفات: 'مصروفات',
      purchase: 'مشتريات',
      مشتريات: 'مشتريات',
      supplier_payment: 'سداد مورد',
      supplier: 'سداد مورد',
      salary: 'صرف راتب',
      رواتب: 'صرف راتب',
      commission: 'عمولة موظف',
      commission_payout: 'صرف عمولة',
      transfer: 'تحويل بين الخزن',
      deposit: 'إيداع نقدي',
      withdrawal: 'سحب نقدي',
      partner_deposit: 'إيداع شريك',
      partner_withdrawal: 'مسحوبات شريك',
      partner_profit: 'أرباح شريك'
    };
    return dict[cat] || cat;
  };

  const filteredTransactions = useMemo(() => {
    const isStaffAdvance = (t: Transaction) => {
      const isOut = t.type === 'out' || (t.type as string) === 'expense';
      if (!isOut) return false;
      const cat = (t.category || '').toLowerCase();
      const desc = (t.description || '').toLowerCase();
      const expCat = ((t as any).expenseCategory || '').toLowerCase();
      return (
        cat === 'hr_advance' ||
        cat === 'staff_advance' ||
        cat === 'advance' ||
        cat.includes('سلف') ||
        expCat.includes('سلف') ||
        desc.includes('سلفة') ||
        desc.includes('سلف')
      );
    };

    let filtered = [...unifiedTransactions];
    if (fromDate) {
      filtered = filtered.filter(t => parseDbDateTime(t.date) >= parseDbDateTime(fromDate));
    }
    if (toDate) {
      const to = parseDbDateTime(toDate);
      to.setHours(23, 59, 59, 999);
      filtered = filtered.filter(t => parseDbDateTime(t.date) <= to);
    }
    if (categoryFilter === 'custody') {
      filtered = filtered.filter(t => t.category === 'عهدة افتتاحية' || t.category === 'initial_cash');
    } else if (categoryFilter === 'sales') {
      filtered = filtered.filter(t => t.category === 'sales' || t.category === 'مبيعات' || t.category === 'booking_advance' || t.category === 'مقدم حجز');
    } else if (categoryFilter === 'expense') {
      filtered = filtered.filter(t => {
        const isOut = t.type === 'out' || (t.type as string) === 'expense';
        if (!isOut || isStaffAdvance(t) || isAnyTransferTrx(t)) return false;
        const cat = (t.category || '').toLowerCase();
        const expCat = ((t as any).expenseCategory || (t as any).expense_category || '').toLowerCase();
        if (cat === 'sales' || cat === 'مبيعات' || expCat === 'sales' || expCat === 'مبيعات') return false;
        if (cat === 'booking_advance' || cat === 'مقدم حجز' || expCat === 'booking_advance' || expCat === 'مقدم حجز') return false;
        if (cat === 'purchase' || cat === 'مشتريات' || cat === 'supplier_payment' || cat === 'supplier' || cat === 'سداد مورد' || expCat === 'purchase' || expCat === 'supplier_payment' || expCat === 'supplier') return false;
        if (cat === 'salary' || cat === 'salaries' || cat === 'رواتب' || cat === 'راتب' || expCat === 'salary' || expCat === 'salaries') return false;
        if (cat === 'commission' || cat === 'commission_payout' || cat === 'عمولة' || expCat === 'commission' || expCat === 'commission_payout') return false;
        if (cat === 'withdrawal' || cat === 'partner_withdrawal' || cat === 'deposit' || cat === 'partner_deposit' || cat === 'partner_profit' || expCat === 'withdrawal' || expCat === 'partner_withdrawal') return false;
        return cat === 'expense' || cat === 'مصروفات' || cat.includes('مصروف') || Boolean(expCat);
      });
    } else if (categoryFilter === 'purchases') {
      filtered = filtered.filter(t => t.category === 'purchase' || t.category === 'مشتريات' || t.category === 'supplier_payment' || t.category === 'supplier');
    } else if (categoryFilter === 'payroll') {
      filtered = filtered.filter(t => t.category === 'salary' || t.category === 'salaries' || t.category === 'رواتب' || isStaffAdvance(t) || t.category === 'commission_payout' || t.category === 'commission');
    } else if (categoryFilter === 'transfer') {
      filtered = filtered.filter(t => isAnyTransferTrx(t));
    } else if (categoryFilter === 'deposit_withdraw') {
      filtered = filtered.filter(t => t.category === 'deposit' || t.category === 'withdrawal' || t.category === 'partner_deposit' || t.category === 'partner_withdrawal');
    }

    if (searchTerm.trim()) {
      const term = searchTerm.trim().toLowerCase();
      filtered = filtered.filter(t => {
        const id = String(t.id || '').toLowerCase();
        const desc = String(t.description || '').toLowerCase();
        const cat = String(t.category || '').toLowerCase();
        const actor = String(getTransactionActorName(t) || '').toLowerCase();
        const tLabel = String(getTreasuryLabel(getTransactionTargetTreasuryId(t, settings.treasuries), settings.treasuries) || '').toLowerCase();
        return id.includes(term) || desc.includes(term) || cat.includes(term) || actor.includes(term) || tLabel.includes(term);
      });
    }

    return filtered.sort((a, b) => parseDbDateTime(b.date).getTime() - parseDbDateTime(a.date).getTime());
  }, [unifiedTransactions, fromDate, toDate, categoryFilter, searchTerm, settings.treasuries]);

  const totalTransactionsCount = filteredTransactions.length;
  const effectivePageSize = pageSize === 0 ? (totalTransactionsCount || 1) : pageSize;
  const totalPages = Math.max(1, Math.ceil(totalTransactionsCount / effectivePageSize));
  const safeCurrentPage = Math.min(Math.max(1, currentPage), totalPages);

  const paginatedTransactions = useMemo(() => {
    if (pageSize === 0) return filteredTransactions;
    const start = (safeCurrentPage - 1) * pageSize;
    return filteredTransactions.slice(start, start + pageSize);
  }, [filteredTransactions, safeCurrentPage, pageSize]);

  const getPageNumbers = () => {
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    const pages: (number | string)[] = [1];
    const start = Math.max(2, safeCurrentPage - 1);
    const end = Math.min(totalPages - 1, safeCurrentPage + 1);

    if (safeCurrentPage > 3) pages.push('...');
    for (let i = start; i <= end; i++) {
      pages.push(i);
    }
    if (safeCurrentPage < totalPages - 2) pages.push('...');
    pages.push(totalPages);
    return pages;
  };

  const totalBranchBalance = useMemo(() => {
    // حساب الرصيد الحقيقي الصافي للفرع من الحركات المفلترة (تلغي تحويلات إغلاق الوردية بعضها البعض تلقائياً دون ازدواجية)
    const totalInAll = dateFilteredTransactions
      .filter(t => t.type === 'in')
      .reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
    const totalOutAll = dateFilteredTransactions
      .filter(t => t.type === 'out' || (t.type as string) === 'expense')
      .reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
    return totalInAll - totalOutAll;
  }, [dateFilteredTransactions]);

  const handleExportExcel = () => {
    const headers = ['رقم الحركة', 'التاريخ والوقت', 'الخزينة', 'المستخدم / الكاشير', 'نوع الحركة', 'التصنيف', 'البيان والتفاصيل', 'المبلغ (SAR)'];
    const rows = filteredTransactions.map(t => [
      t.id,
      t.date ? formatInvoiceDateTimeDisplay(t.date, 'ar-SA') : '-',
      getTreasuryLabel(getTransactionTargetTreasuryId(t, settings.treasuries), settings.treasuries),
      getTransactionActorName(t),
      t.type === 'in' ? 'إيداع / وارد' : 'صرف / صادر',
      translateCategory(t.category),
      t.description || '-',
      t.amount
    ]);
    exportToExcel(`سجل_حركات_الخزائن_${new Date().toISOString().split('T')[0]}`, 'حركات الخزائن', headers, rows);
  };

  return (
    <div className="p-4 sm:p-8 w-full h-full overflow-y-auto bg-slate-100/60 font-sans relative">
      {/* Active Branch Notice Banner */}
      {activeBranchId && (
        <div className="mb-6 p-4 rounded-2xl bg-indigo-50/90 border border-indigo-200/80 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-2xs">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center font-black text-sm shadow-xs">
              <Building2 size={20} />
            </div>
            <div>
              <h3 className="text-sm font-black text-indigo-950 flex items-center gap-2">
                <span>الخزائن والمعاملات المالية لفرع:</span>
                <span className="text-indigo-600 font-extrabold">{settings.salonName || activeBranch?.name || 'الفرع النشط'}</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {settings.country} • العملة: <strong className="text-slate-700">{settings.currency}</strong> • حالة الوردية: {shiftData.isOpen ? <span className="text-emerald-700 font-bold">مفتوحة ({shiftData.date})</span> : <span className="text-slate-500 font-bold">مغلقة</span>}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-slate-700 bg-white border border-indigo-100 px-3.5 py-1.5 rounded-xl shadow-2xs">
              إجمالي رصيد الفرع: <strong className="text-emerald-600 font-mono font-black">{totalBranchBalance.toFixed(2)} {settings.currency}</strong>
            </span>
          </div>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
        <div>
          <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900">الخزائن والمعاملات والعهد</h2>
          <p className="text-slate-500 text-xs sm:text-sm mt-0.5">مراقبة الأرصدة الإجمالية، تتبع العهد الافتتاحية للكاشير، وتسجيل المصروفات</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {AuthService.canDo('treasury_transfer') && (
            <button 
              onClick={() => handleOpenModal('transfer')}
              className="bg-amber-500 hover:bg-amber-600 text-white px-3.5 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 shadow-sm transition-all cursor-pointer">
              <ArrowRightLeft size={16} />
              <span>تحويل أرصدة</span>
            </button>
          )}
          {AuthService.canDo('treasury_withdraw') && (
            <button 
              onClick={() => handleOpenModal('withdraw')}
              className="bg-rose-600 hover:bg-rose-700 text-white px-3.5 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 shadow-sm transition-all cursor-pointer">
              <ArrowUpRight size={16} />
              <span>صرف نقدية</span>
            </button>
          )}
          {AuthService.canDo('treasury_deposit') && (
            <button 
              onClick={() => handleOpenModal('deposit')}
              className="bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 shadow-sm transition-all cursor-pointer">
              <ArrowDownRight size={16} />
              <span>إيداع نقدية</span>
            </button>
          )}
        </div>
      </div>

      {/* Treasury Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6 mb-8">
        {settings.treasuries.map((treasury, idx) => {
          const { 
            totalIn, totalOut, totalCustody, totalSales, totalBookingAdvances,
            totalExpenses, totalPurchases, totalSupplierPayments, 
            totalSalaries, totalAdvances, balance 
          } = getTreasuryTotals(treasury.id);
          const isPrimary = idx === 0;
          const isCashDrawer = treasury.id === 'cash' || treasury.name.includes('كاش') || treasury.name.includes('الدرج');
          const totalPurchasesAndSuppliers = totalPurchases + totalSupplierPayments;
          const totalSalariesAndAdvances = totalSalaries + totalAdvances;

          return (
            <div 
              key={treasury.id} 
              className={`rounded-3xl p-6 shadow-md relative overflow-hidden transition-all hover:shadow-lg ${
                isPrimary 
                  ? 'bg-gradient-to-br from-emerald-600 via-teal-600 to-emerald-800 text-white' 
                  : isCashDrawer
                  ? 'bg-gradient-to-br from-indigo-900 via-slate-900 to-slate-950 text-white border border-indigo-500/30'
                  : 'bg-slate-900 text-white border border-slate-800'
              }`}
            >
              <Wallet className="absolute -left-6 -bottom-6 opacity-10 text-white w-36 h-36 pointer-events-none" />
              <div className="relative z-10">
                <div className="flex justify-between items-center mb-2">
                  <span className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${
                    isPrimary ? 'bg-emerald-400/20 text-emerald-100 border border-emerald-300/30' : 'bg-slate-800 text-slate-300'
                  }`}>
                    {treasury.name} {treasury.isMain && '• الرئيسية'}
                  </span>
                  <Wallet size={18} className={isPrimary ? 'text-emerald-200' : 'text-slate-400'} />
                </div>
                
                <div className="my-2">
                  <h3 className={`text-3xl sm:text-4xl font-black tracking-tight flex items-baseline gap-2 ${
                    balance < 0 ? 'text-rose-300' : 'text-white'
                  }`}>
                    <span dir="ltr" className="font-mono">
                      {balance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                    <span className="text-base sm:text-lg font-bold opacity-80">{settings.currency}</span>
                  </h3>
                  {balance < 0 && (
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-rose-500/30 text-rose-200 border border-rose-400/40 text-[11px] font-black mt-1">
                      <span>⚠️ رصيد بالسالب (عجز / مديونية)</span>
                    </div>
                  )}
                </div>

                {/* Custody Breakdown Tag */}
                {totalCustody > 0 && (
                  <div className="mb-2 inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-amber-400/20 text-amber-200 border border-amber-300/30 text-xs font-black">
                    <Wallet size={12} className="text-amber-300" />
                    <span>العهدة الافتتاحية:</span>
                    <span className="text-amber-100 font-mono">+{totalCustody.toFixed(2)} {settings.currency}</span>
                    <span className="text-[10px] text-amber-300/80 font-normal">(مضمنة بالرصيد)</span>
                  </div>
                )}

                {/* Linked Accounts Quick Summary */}
                <div className="flex flex-wrap gap-1.5 mb-3 text-[10px] font-bold">
                  {totalSales > 0 && (
                    <span className="bg-emerald-500/25 text-emerald-100 px-2 py-0.5 rounded-md border border-emerald-400/30">
                      مبيعات: {totalSales.toFixed(0)}
                    </span>
                  )}
                  {totalBookingAdvances > 0 && (
                    <span className="bg-teal-400/25 text-teal-100 px-2 py-0.5 rounded-md border border-teal-400/30 flex items-center gap-1">
                      <CalendarCheck size={11} />
                      <span>مقدمات حجز: {totalBookingAdvances.toFixed(0)}</span>
                    </span>
                  )}
                  {totalExpenses > 0 && (
                    <span className="bg-rose-500/25 text-rose-200 px-2 py-0.5 rounded-md border border-rose-400/30">
                      مصروفات: {totalExpenses.toFixed(0)}
                    </span>
                  )}
                  {totalPurchasesAndSuppliers > 0 && (
                    <span className="bg-purple-500/25 text-purple-200 px-2 py-0.5 rounded-md border border-purple-400/30">
                      مشتريات/موردين: {totalPurchasesAndSuppliers.toFixed(0)}
                    </span>
                  )}
                  {totalSalariesAndAdvances > 0 && (
                    <span className="bg-blue-500/25 text-blue-200 px-2 py-0.5 rounded-md border border-blue-400/30">
                      رواتب/سلف: {totalSalariesAndAdvances.toFixed(0)}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2 pt-3 border-t border-white/10 text-xs font-bold">
                  <div className="flex items-center gap-1.5 text-emerald-300">
                    <ArrowDownRight size={15} />
                    <span>مقبوضات: {totalIn.toFixed(2)}</span>
                  </div>
                  <div className="flex items-center gap-1.5 text-rose-300">
                    <ArrowUpRight size={15} />
                    <span>مدفوعات: {totalOut.toFixed(2)}</span>
                  </div>
                </div>
              </div>

              {/* Actions */}
              <div className="flex gap-2 mt-4 pt-4 border-t border-white/10">
                <button
                  onClick={() => handleOpenModal('deposit', treasury.id)}
                  className="flex-1 bg-white/10 hover:bg-white/20 text-white font-bold py-2 rounded-xl text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <ArrowDownRight size={14} />
                  <span>إيداع</span>
                </button>
                <button
                  onClick={() => handleOpenModal('withdraw', treasury.id)}
                  className="flex-1 bg-white/10 hover:bg-white/20 text-white font-bold py-2 rounded-xl text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <ArrowUpRight size={14} />
                  <span>صرف</span>
                </button>
                <button
                  onClick={() => handleOpenModal('transfer', treasury.id)}
                  className="flex-1 bg-white/10 hover:bg-white/20 text-white font-bold py-2 rounded-xl text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <ArrowRightLeft size={14} />
                  <span>تحويل</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* ===== مقدمات الحجوزات المحصلة في الوردية الحالية ===== */}
      {shiftData?.isOpen && shiftData?.date && (
        <div className="mb-6 bg-white rounded-2xl border border-emerald-200 shadow-sm overflow-hidden">
          {/* Header */}
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 px-5 py-4 bg-gradient-to-l from-emerald-50 to-teal-50 border-b border-emerald-100">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shadow-sm">
                <CalendarCheck size={20} />
              </div>
              <div>
                <h3 className="font-black text-slate-800 text-sm flex items-center gap-2">
                  مقدمات الحجوزات (العربونات) المحصلة
                  <span className="bg-emerald-100 text-emerald-800 border border-emerald-200 text-[10px] font-black px-2 py-0.5 rounded-full">
                    {shiftData.date}
                  </span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  إجمالي العربونات المستلمة في تاريخ الوردية الحالية مصنفةً حسب طريقة الدفع
                </p>
              </div>
            </div>
            <div className="flex flex-col items-end gap-1">
              <span className="text-2xl font-black text-emerald-700 font-mono">
                {bookingAdvancesSummary.total.toFixed(2)}
                <span className="text-base font-bold text-slate-500 mr-1">{settings.currency}</span>
              </span>
              <span className="text-[11px] text-slate-500 font-semibold">
                {bookingAdvancesSummary.totalCount} دفعة مقدمة من {(bookings || []).filter(b => b.status !== 'cancelled').length} حجز
              </span>
            </div>
          </div>

          {/* Content */}
          <div className="p-4">
            {bookingAdvancesSummary.byTreasury.length === 0 ? (
              <div className="text-center py-6 text-slate-400">
                <CalendarCheck size={32} className="mx-auto mb-2 opacity-40" />
                <p className="text-sm font-bold">لا توجد مقدمات حجوزات مسجلة في تاريخ هذه الوردية ({shiftData.date})</p>
                <p className="text-xs mt-1">سيظهر هنا إجمالي العربونات المحصلة فور تسجيلها</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
                {bookingAdvancesSummary.byTreasury.map(entry => {
                  const treasury = settings.treasuries.find(t => t.id === entry.treasuryId);
                  const isCash = entry.treasuryId === 'cash' || entry.treasuryName.includes('كاش') || entry.treasuryName.includes('نقد');
                  const isCard = entry.treasuryId === 'card' || entry.treasuryName.includes('شبكة') || entry.treasuryName.includes('مدى') || entry.treasuryName.includes('فيزا');
                  const isTransfer = entry.treasuryId === 'transfer' || entry.treasuryName.includes('تحويل') || entry.treasuryName.includes('بنكي');
                  
                  const colorClass = isCash
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : isCard
                    ? 'bg-blue-50 border-blue-200 text-blue-800'
                    : isTransfer
                    ? 'bg-purple-50 border-purple-200 text-purple-800'
                    : 'bg-slate-50 border-slate-200 text-slate-800';
                  
                  return (
                    <div key={entry.treasuryId} className={`p-4 rounded-xl border ${colorClass} flex flex-col gap-2`}>
                      <div className="flex items-center gap-2">
                        <span className="p-1 rounded-md bg-white/60 shadow-2xs">
                          {isCash ? (
                            <Banknote size={16} />
                          ) : isCard ? (
                            <CreditCard size={16} />
                          ) : isTransfer ? (
                            <Landmark size={16} />
                          ) : (
                            <Coins size={16} />
                          )}
                        </span>
                        <span className="font-bold text-sm truncate">{entry.treasuryName}</span>
                      </div>
                      <div className="font-black text-xl font-mono">
                        {entry.amount.toFixed(2)}
                        <span className="text-xs font-normal text-slate-500 mr-1">{settings.currency}</span>
                      </div>
                      <div className="text-[11px] font-semibold opacity-70">
                        {entry.count} دفعة مقدمة
                      </div>
                      {/* Progress bar relative to total */}
                      {bookingAdvancesSummary.total > 0 && (
                        <div className="w-full h-1.5 bg-black/10 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-current rounded-full"
                            style={{ width: `${Math.min(100, (entry.amount / bookingAdvancesSummary.total) * 100)}%` }}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Transactions History */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
        {/* Header & Filter Bar */}
        <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-slate-50/50">
          <div>
            <h3 className="font-black text-slate-800 text-base">سجل العمليات والخزينة الموحد</h3>
            <p className="text-xs text-slate-400 mt-0.5">سجل كامل بجميع الحركات النقدية، المبيعات، المشتريات، سداد الموردين، الرواتب، السلف، والمصروفات</p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
            {/* Quick Instant Server Refresh Button */}
            <button
              type="button"
              onClick={() => refreshTreasuryData(false)}
              disabled={isRefreshing}
              className="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl text-xs font-black flex items-center gap-1.5 shadow-2xs transition-all cursor-pointer disabled:opacity-50"
              title="تحديث فوري مباشر لحركات الخزينة من السيرفر"
            >
              <RotateCcw size={13} className={isRefreshing ? 'animate-spin text-indigo-600' : 'text-indigo-600'} />
              <span>{isRefreshing ? 'جاري التحديث...' : 'تحديث فوري'}</span>
              {lastRefreshedAt && <span className="text-[10px] text-indigo-500 font-normal font-mono">({lastRefreshedAt})</span>}
            </button>

            {/* Search Input */}
            <div className="relative flex items-center min-w-[180px] max-w-xs">
              <Search size={14} className="absolute right-3 text-slate-400 pointer-events-none" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="بحث برقم الحركة، البيان، الشخص..."
                className="w-full pr-8 pl-7 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none focus:border-indigo-500 shadow-2xs"
              />
              {searchTerm && (
                <button
                  onClick={() => setSearchTerm('')}
                  className="absolute left-2.5 text-slate-400 hover:text-red-500 cursor-pointer"
                  title="مسح البحث"
                >
                  <X size={12} />
                </button>
              )}
            </div>

            {/* Category Filter */}
            <div className="flex flex-wrap bg-slate-200/60 p-1 rounded-xl text-xs font-bold gap-1">
              <button 
                onClick={() => setCategoryFilter('all')}
                className={`px-2.5 py-1 rounded-lg transition-all ${categoryFilter === 'all' ? 'bg-white text-slate-900 shadow-2xs font-black' : 'text-slate-600 hover:text-slate-900'}`}
              >
                الكل
              </button>
              <button 
                onClick={() => setCategoryFilter('sales')}
                className={`px-2.5 py-1 rounded-lg transition-all ${categoryFilter === 'sales' ? 'bg-emerald-600 text-white shadow-2xs font-black' : 'text-slate-600 hover:text-slate-900'}`}
              >
                مبيعات وعربونات
              </button>
              <button 
                onClick={() => setCategoryFilter('expense')}
                className={`px-2.5 py-1 rounded-lg transition-all ${categoryFilter === 'expense' ? 'bg-rose-600 text-white shadow-2xs font-black' : 'text-slate-600 hover:text-slate-900'}`}
              >
                مصروفات
              </button>
              <button 
                onClick={() => setCategoryFilter('purchases')}
                className={`px-2.5 py-1 rounded-lg transition-all ${categoryFilter === 'purchases' ? 'bg-purple-600 text-white shadow-2xs font-black' : 'text-slate-600 hover:text-slate-900'}`}
              >
                مشتريات وسداد موردين
              </button>
              <button 
                onClick={() => setCategoryFilter('payroll')}
                className={`px-2.5 py-1 rounded-lg transition-all ${categoryFilter === 'payroll' ? 'bg-blue-600 text-white shadow-2xs font-black' : 'text-slate-600 hover:text-slate-900'}`}
              >
                رواتب وسلف
              </button>
              <button 
                onClick={() => setCategoryFilter('transfer')}
                className={`px-2.5 py-1 rounded-lg transition-all ${categoryFilter === 'transfer' ? 'bg-indigo-600 text-white shadow-2xs font-black' : 'text-slate-600 hover:text-slate-900'}`}
              >
                تحويلات
              </button>
              <button 
                onClick={() => setCategoryFilter('custody')}
                className={`px-2.5 py-1 rounded-lg transition-all ${categoryFilter === 'custody' ? 'bg-amber-500 text-white shadow-2xs font-black' : 'text-slate-600 hover:text-slate-900'}`}
              >
                عهدة
              </button>
              <button 
                onClick={() => setCategoryFilter('deposit_withdraw')}
                className={`px-2.5 py-1 rounded-lg transition-all ${categoryFilter === 'deposit_withdraw' ? 'bg-teal-600 text-white shadow-2xs font-black' : 'text-slate-600 hover:text-slate-900'}`}
              >
                سحب وإيداع
              </button>
            </div>

            {/* Date Range Inputs */}
            <div className="flex items-center gap-1.5 bg-white border border-slate-200 px-2.5 py-1.5 rounded-xl text-xs">
              <span className="text-slate-400 text-[11px] font-bold">من:</span>
              <input 
                type="date" 
                value={fromDate} 
                onChange={(e) => setFromDate(e.target.value)}
                className="bg-transparent border-none outline-none font-sans font-bold text-slate-700 text-xs"
              />
              <span className="text-slate-400 text-[11px] font-bold mr-1">إلى:</span>
              <input 
                type="date" 
                value={toDate} 
                onChange={(e) => setToDate(e.target.value)}
                className="bg-transparent border-none outline-none font-sans font-bold text-slate-700 text-xs"
              />
              {(fromDate || toDate) && (
                <button 
                  onClick={() => { setFromDate(''); setToDate(''); }}
                  className="text-slate-400 hover:text-red-500 p-0.5 rounded transition-colors"
                  title="مسح التاريخ"
                >
                  <X size={12} />
                </button>
              )}
            </div>

            {/* Excel Export */}
            {filteredTransactions.length > 0 && (
              <button
                onClick={handleExportExcel}
                className="bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-2xs transition-colors cursor-pointer mr-auto md:mr-0"
              >
                <Download size={14} />
                <span>تصدير Excel</span>
              </button>
            )}
          </div>
        </div>

        {/* Full Operations Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead>
              <tr className="bg-slate-100/70 text-slate-600 font-extrabold border-b border-slate-200">
                <th className="py-3 px-4">رقم الحركة</th>
                <th className="py-3 px-4">التاريخ والوقت</th>
                <th className="py-3 px-4">الخزينة</th>
                <th className="py-3 px-4">المستخدم / الكاشير</th>
                <th className="py-3 px-4">نوع الحركة</th>
                <th className="py-3 px-4">المبلغ</th>
                <th className="py-3 px-4">التصنيف</th>
                <th className="py-3 px-4">البيان / ملاحظات</th>
                <th className="py-3 px-4 text-center">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {paginatedTransactions.map((trx) => {
                const isCustody = trx.category === 'عهدة افتتاحية' || trx.category === 'initial_cash';

                return (
                  <tr key={trx.id} className={`hover:bg-slate-50/80 transition-colors ${isCustody ? 'bg-amber-50/30' : ''}`}>
                    <td className="py-3.5 px-4 font-mono font-bold text-slate-700">{trx.id}</td>
                    <td className="py-3.5 px-4 text-slate-500 font-semibold">{formatInvoiceDateTimeDisplay(trx.date, 'ar-SA')}</td>
                    <td className="py-3.5 px-4">
                      <span className="bg-slate-100 text-slate-800 font-bold px-2 py-0.5 rounded-lg border border-slate-200">
                        {getTreasuryLabel(getTransactionTargetTreasuryId(trx, settings.treasuries), settings.treasuries)}
                      </span>
                    </td>
                    <td className="py-3.5 px-4">
                      {(() => {
                        const actor = getTransactionActorName(trx);
                        return actor && actor !== '-' ? (
                          <span className="inline-flex items-center gap-1 text-slate-700 bg-slate-100 px-2 py-0.5 rounded-md font-bold text-[11px]">
                            <User size={11} className="text-slate-500" />
                            <span>{actor}</span>
                          </span>
                        ) : (
                          <span className="text-slate-400">-</span>
                        );
                      })()}
                    </td>
                    <td className="py-3.5 px-4">
                      {isCustody ? (
                        <span className="inline-flex items-center gap-1 text-amber-800 bg-amber-100/80 px-2.5 py-1 rounded-full font-black border border-amber-300">
                          <Wallet size={12} className="text-amber-700" />
                          <span>عهدة افتتاحية</span>
                        </span>
                      ) : trx.type === 'in' ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full font-bold border border-emerald-200">
                          <ArrowDownRight size={13} /> إيداع / وارد
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-rose-700 bg-rose-50 px-2.5 py-1 rounded-full font-bold border border-rose-200">
                          <ArrowUpRight size={13} /> صرف / منصرف
                        </span>
                      )}
                    </td>
                    <td className={`py-3.5 px-4 font-black text-sm ${isCustody ? 'text-amber-700' : trx.type === 'in' ? 'text-emerald-600' : 'text-rose-600'}`}>
                      {trx.type === 'in' ? '+' : '-'}{trx.amount.toFixed(2)} <span className="text-[10px] font-bold text-slate-500">{settings.currency}</span>
                    </td>
                    <td className="py-3.5 px-4">
                      <span className={`font-bold px-2 py-0.5 rounded border ${
                        isCustody ? 'bg-amber-100 text-amber-900 border-amber-300 font-extrabold' : 'bg-slate-50 text-slate-700 border-slate-200'
                      }`}>
                        {translateCategory(trx.category)}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-slate-600 font-medium max-w-xs truncate">{trx.description || '-'}</td>
                    <td className="py-3.5 px-4 text-center">
                      <div className="flex items-center justify-center gap-1">
                        {(trx.type === 'out' || (trx.type as string) === 'expense') && (
                          <button
                            onClick={() => handlePrintTransactionVoucher(trx)}
                            className="text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 p-1.5 rounded-lg transition-all cursor-pointer"
                            title="طباعة إيصال السند المالي الحراري (80mm / 58mm)"
                          >
                            <Printer size={15} />
                          </button>
                        )}
                        {canDeleteTransaction && (
                          <button
                            onClick={() => handleDeleteTransaction(trx)}
                            disabled={deletingId === trx.id}
                            className={`text-slate-400 hover:text-red-600 hover:bg-red-50 p-1.5 rounded-lg transition-all cursor-pointer ${
                              deletingId === trx.id ? 'opacity-50 pointer-events-none' : ''
                            }`}
                            title="حذف الحركة المالية"
                          >
                            {deletingId === trx.id ? (
                              <Loader2 size={15} className="animate-spin text-red-600" />
                            ) : (
                              <Trash2 size={15} />
                            )}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filteredTransactions.length === 0 && (
                <tr>
                  <td colSpan={9} className="py-16 text-center text-slate-400 font-bold">
                    لا توجد حركات مطابقة للبحث أو التصفية الحالية
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Full Pagination Controls Bar */}
        {totalTransactionsCount > 0 && (
          <div className="border-t border-slate-200 bg-slate-50/90 px-4 sm:px-6 py-3.5 flex flex-col sm:flex-row justify-between items-center gap-3 text-xs font-bold text-slate-700">
            {/* Page Size Selector & Count */}
            <div className="flex flex-wrap items-center gap-2">
              <span>عرض</span>
              <select
                value={pageSize}
                onChange={e => {
                  setPageSize(Number(e.target.value));
                  setCurrentPage(1);
                }}
                className="bg-white border border-slate-300 rounded-lg px-2.5 py-1 outline-none font-bold text-slate-800 shadow-2xs cursor-pointer focus:border-indigo-600"
              >
                <option value={10}>10</option>
                <option value={20}>20</option>
                <option value={30}>30</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
                <option value={0}>عرض الكل</option>
              </select>
              <span>حركة لكل صفحة</span>
              <span className="text-slate-300 mx-1">|</span>
              <span className="font-extrabold text-slate-900">
                {pageSize === 0 
                  ? `عرض جميع العمليات (${totalTransactionsCount})` 
                  : `عرض ${((safeCurrentPage - 1) * (pageSize || totalTransactionsCount)) + 1} - ${Math.min(safeCurrentPage * (pageSize || totalTransactionsCount), totalTransactionsCount)} من إجمالي ${totalTransactionsCount} حركة`}
              </span>
            </div>

            {/* Pagination Buttons & Page Numbers */}
            {totalPages > 1 && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={safeCurrentPage <= 1}
                  onClick={() => setCurrentPage(1)}
                  className="p-1.5 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer transition-colors shadow-2xs"
                  title="الصفحة الأولى"
                >
                  <ChevronsRight size={15} />
                </button>
                <button
                  type="button"
                  disabled={safeCurrentPage <= 1}
                  onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
                  className="px-2.5 py-1 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer transition-colors shadow-2xs flex items-center gap-1"
                  title="الصفحة السابقة"
                >
                  <ChevronRight size={15} />
                  <span className="hidden sm:inline text-xs">السابق</span>
                </button>

                {/* Page numbers */}
                <div className="flex items-center gap-1 mx-1">
                  {getPageNumbers().map((p, idx) => {
                    if (p === '...') {
                      return (
                        <span key={`ellipsis-${idx}`} className="px-1.5 text-slate-400 font-bold">
                          ...
                        </span>
                      );
                    }
                    const isCurrent = p === safeCurrentPage;
                    return (
                      <button
                        key={`page-${p}`}
                        type="button"
                        onClick={() => setCurrentPage(Number(p))}
                        className={`min-w-[30px] h-7 px-1.5 rounded-lg text-xs font-mono font-black transition-all cursor-pointer ${
                          isCurrent
                            ? 'bg-indigo-600 text-white shadow-xs'
                            : 'bg-white text-slate-800 hover:bg-slate-100 border border-slate-300'
                        }`}
                      >
                        {p}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  disabled={safeCurrentPage >= totalPages}
                  onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
                  className="px-2.5 py-1 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer transition-colors shadow-2xs flex items-center gap-1"
                  title="الصفحة التالية"
                >
                  <span className="hidden sm:inline text-xs">التالي</span>
                  <ChevronLeft size={15} />
                </button>
                <button
                  type="button"
                  disabled={safeCurrentPage >= totalPages}
                  onClick={() => setCurrentPage(totalPages)}
                  className="p-1.5 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer transition-colors shadow-2xs"
                  title="الصفحة الأخيرة"
                >
                  <ChevronsLeft size={15} />
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Modals */}
      {modalType && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden">
            <div className="p-4 border-b border-slate-100 flex justify-between items-center bg-slate-50">
              <h3 className="font-bold text-lg text-slate-800">
                {modalType === 'deposit' ? 'إيداع نقدية' : modalType === 'withdraw' ? 'صرف نقدية' : 'تحويل أرصدة'}
              </h3>
              <button onClick={() => setModalType(null)} className="text-slate-400 hover:text-red-500"><XCircle size={20}/></button>
            </div>
            <div className="p-6 space-y-4">
              {!shiftData.isOpen && (
                <div className="p-3 bg-amber-50 text-amber-700 text-sm rounded-lg border border-amber-200 font-bold mb-4">
                  تنبيه: لا توجد وردية مفتوحة حالياً. سيتم تسجيل الحركة بتاريخ اليوم الافتراضي.
                </div>
              )}
              {modalType === 'withdraw' && (() => {
                const targetBalance = getTreasuryTotals(treasuryId).balance;
                if (targetBalance <= 0) {
                  return (
                    <div className="p-3 bg-rose-50 text-rose-800 text-xs rounded-xl border border-rose-200 font-bold space-y-1">
                      <div className="flex items-center gap-1.5 font-black text-rose-900">
                        <AlertCircle size={15} />
                        <span>تنبيه: رصيد هذه الخزينة حالياً ({targetBalance.toFixed(2)} {settings.currency})</span>
                      </div>
                      <p className="text-[11px] text-rose-700 font-normal">
                        الرصيد بالفعل صفر أو بالسالب. إجراء عملية صرف جديدة سيزيد العجز بالسالب! لتصفير أي رصيد سالب يتم عمل إيداع تسوية وليس صرف.
                      </p>
                    </div>
                  );
                }
                return null;
              })()}
              {modalType === 'deposit' && (() => {
                const targetBalance = getTreasuryTotals(treasuryId).balance;
                if (targetBalance < 0) {
                  return (
                    <div className="p-3 bg-emerald-50 text-emerald-800 text-xs rounded-xl border border-emerald-200 font-bold">
                      <span>💡 الخزينة بها عجز بالسالب ({targetBalance.toFixed(2)} {settings.currency}). يمكنك إيداع {Math.abs(targetBalance).toFixed(2)} لتصفيرها تماماً للوصول إلى 0.00.</span>
                    </div>
                  );
                }
                return null;
              })()}
              <div>
                <label className="block text-sm font-bold text-slate-700 mb-1">التاريخ (الوردية المفتوحة)</label>
                <input type="date" value={transactionDate} onChange={e => setTransactionDate(e.target.value)} className="w-full border border-slate-200 rounded-lg px-3 py-2 outline-none focus:border-primary" />
              </div>
              <div>
                <label className="block text-sm font-bold text-slate-700 mb-1">المبلغ</label>
                <input type="number" value={amount || ''} onChange={e => setAmount(Number(e.target.value))} className="w-full border border-slate-200 rounded-lg px-3 py-2 outline-none focus:border-primary" />
              </div>

              {modalType === 'transfer' ? (
                <>
                  <div>
                    <label className="block text-sm font-bold text-slate-700 mb-1">من خزينة</label>
                    <select value={treasuryId} onChange={e => setTreasuryId(e.target.value)} className="w-full border border-slate-200 rounded-lg px-3 py-2 outline-none focus:border-primary bg-white">
                      {settings.treasuries.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-bold text-slate-700 mb-1">إلى خزينة</label>
                    <select value={toTreasuryId} onChange={e => setToTreasuryId(e.target.value)} className="w-full border border-slate-200 rounded-lg px-3 py-2 outline-none focus:border-primary bg-white">
                      {settings.treasuries.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                    </select>
                  </div>
                </>
              ) : (
                <div>
                  <label className="block text-sm font-bold text-slate-700 mb-1">الخزينة</label>
                  <select value={treasuryId} onChange={e => setTreasuryId(e.target.value)} className="w-full border border-slate-200 rounded-lg px-3 py-2 outline-none focus:border-primary bg-white">
                    {settings.treasuries.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                </div>
              )}

              {modalType !== 'transfer' && (
                <div>
                  <label className="block text-sm font-bold text-slate-700 mb-1">التصنيف</label>
                  <select value={category} onChange={e => setCategory(e.target.value)} className="w-full border border-slate-200 rounded-lg px-3 py-2 outline-none focus:border-primary bg-white">
                    {modalType === 'deposit' ? (
                      <>
                        <option value="deposit">إيداع عام</option>
                        <option value="sales">مبيعات</option>
                      </>
                    ) : (
                      <>
                        <option value="expense">مصروفات</option>
                        <option value="hr_advance">سلفة موظف</option>
                        <option value="salary">صرف راتب</option>
                        <option value="withdrawal">سحب عام</option>
                      </>
                    )}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-sm font-bold text-slate-700 mb-1">البيان / ملاحظات</label>
                <input type="text" value={note} onChange={e => setNote(e.target.value)} className="w-full border border-slate-200 rounded-lg px-3 py-2 outline-none focus:border-primary" />
              </div>
            </div>
            <div className="p-4 bg-slate-50 border-t border-slate-100">
              <button 
                onClick={handleSubmit}
                disabled={isSubmitting}
                className="w-full bg-primary hover:bg-primary-dark disabled:opacity-50 text-white font-bold py-3 rounded-xl transition-colors cursor-pointer flex items-center justify-center gap-2"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 size={18} className="animate-spin" />
                    <span>جاري الحفظ والتسجيل...</span>
                  </>
                ) : (
                  <span>تأكيد وتسجيل</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
