import React, { useState, useMemo } from 'react';
import { AppSettings, TipRecord, Employee, Transaction } from '../types';
import { 
  DollarSign, CheckCircle2, Clock, Wallet, User, Calendar, 
  ArrowDownRight, Check, FileText, Filter, Search, UserCheck, Sparkles, X, Plus, Split
} from 'lucide-react';
import { DB } from '../services/db';
import { formatInvoiceDateTimeDisplay, getNowLocalDateTimeStr } from '../utils/timezone';

interface TipsScreenProps {
  settings: AppSettings;
  tips: TipRecord[];
  setTips: (updater: TipRecord[] | ((prev: TipRecord[]) => TipRecord[])) => void;
  employees: Employee[];
  transactions?: Transaction[];
  setTransactions: (updater: Transaction[] | ((prev: Transaction[]) => Transaction[])) => void;
  activeBranchId?: string;
  currentUser?: any;
}

export function TipsScreen({
  settings,
  tips = [],
  setTips,
  employees = [],
  transactions,
  setTransactions,
  activeBranchId,
  currentUser
}: TipsScreenProps) {
  const [selectedEmployee, setSelectedEmployee] = useState<string>('all');
  const [selectedStatus, setSelectedStatus] = useState<'all' | 'pending_payout' | 'paid_out'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  
  // Payout Modal
  const [showPayoutModal, setShowPayoutModal] = useState(false);
  const [payoutTargetTip, setPayoutTargetTip] = useState<TipRecord | null>(null);
  const [payoutTreasury, setPayoutTreasury] = useState<string>(settings.treasuries[0]?.id || 'cash');
  const [payoutNotes, setPayoutNotes] = useState('');

  // Create / Split Tip Modal
  const [showSplitModal, setShowSplitModal] = useState(false);
  const [splitModalMode, setSplitModalMode] = useState<'create' | 'split_existing'>('create');
  const [editingTipTarget, setEditingTipTarget] = useState<TipRecord | null>(null);
  const [splitTotalAmount, setSplitTotalAmount] = useState<string>('');
  const [splitTreasuryId, setSplitTreasuryId] = useState<string>(
    settings.treasuries.find(t => t.id === 'cash' || t.name.includes('كاش'))?.id || settings.treasuries[0]?.id || 'cash'
  );
  const [splitClientName, setSplitClientName] = useState<string>('');
  const [splitNotes, setSplitNotes] = useState<string>('');
  const [splitPayoutMode, setSplitPayoutMode] = useState<'pooled_deferred' | 'instant_cash'>(
    (settings.tipPayoutMethod === 'pooled_deferred' || (settings as any).tip_payout_method === 'pooled_deferred' || settings.tipsDirectCashDeduction === false || (settings as any).tips_direct_cash_deduction === false)
      ? 'pooled_deferred'
      : 'instant_cash'
  );
  const [splitRows, setSplitRows] = useState<Record<string, { selected: boolean; amount: string }>>({});
  const [isSavingSplit, setIsSavingSplit] = useState(false);

  const activeEmployeesList = useMemo(
    () => employees.filter(e => e.isActive !== false),
    [employees]
  );

  const splitCandidateRecipients = useMemo(() => [
    { id: 'unspecified', name: 'المحل (إيراد عام)', isSalon: true },
    ...activeEmployeesList.map(e => ({ id: e.id, name: e.name, isSalon: false }))
  ], [activeEmployeesList]);

  const splitTotalNum = Math.max(0, Number(splitTotalAmount) || 0);

  const splitAllocatedList = useMemo(() => {
    return splitCandidateRecipients
      .filter(r => splitRows[r.id]?.selected && (Number(splitRows[r.id]?.amount) || 0) > 0)
      .map(r => ({
        employeeId: r.id,
        employeeName: r.name,
        amount: Number((Number(splitRows[r.id]?.amount) || 0).toFixed(2))
      }));
  }, [splitCandidateRecipients, splitRows]);

  const splitAllocatedTotal = useMemo(
    () => Number(splitAllocatedList.reduce((s, a) => s + a.amount, 0).toFixed(2)),
    [splitAllocatedList]
  );

  const splitRemainingDiff = Number((splitTotalNum - splitAllocatedTotal).toFixed(2));

  const handleOpenCreateSplitModal = () => {
    setSplitModalMode('create');
    setEditingTipTarget(null);
    setSplitTotalAmount('');
    setSplitTreasuryId(
      settings.treasuries.find(t => t.id === 'cash' || t.name.includes('كاش'))?.id || settings.treasuries[0]?.id || 'cash'
    );
    setSplitClientName('');
    setSplitNotes('');
    setSplitRows({});
    setShowSplitModal(true);
  };

  const handleOpenSplitExistingModal = (tip: TipRecord) => {
    setSplitModalMode('split_existing');
    setEditingTipTarget(tip);
    setSplitTotalAmount(Number(tip.amount || 0).toFixed(2));
    setSplitClientName(tip.clientName || '');
    setSplitNotes(tip.notes || '');
    setSplitRows({
      [tip.employeeId || 'unspecified']: {
        selected: true,
        amount: Number(tip.amount || 0).toFixed(2)
      }
    });
    setShowSplitModal(true);
  };

  const handleDistributeSplitEvenly = () => {
    if (splitTotalNum <= 0) return;
    let selectedIds = splitCandidateRecipients
      .filter(r => splitRows[r.id]?.selected)
      .map(r => r.id);
    if (selectedIds.length === 0) {
      selectedIds = ['unspecified'];
    }
    const count = selectedIds.length;
    const baseShare = Math.floor((splitTotalNum / count) * 100) / 100;
    const remainder = Number((splitTotalNum - baseShare * count).toFixed(2));
    const next: Record<string, { selected: boolean; amount: string }> = {};
    selectedIds.forEach((id, idx) => {
      const share = idx === 0 ? Number((baseShare + remainder).toFixed(2)) : baseShare;
      next[id] = { selected: true, amount: share.toFixed(2) };
    });
    setSplitRows(next);
  };

  const handleSaveSplitTip = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingSplit) return;
    if (splitTotalNum <= 0) {
      alert('يرجى إدخال مبلغ البقشيش الإجمالي أكبر من صفر.');
      return;
    }
    if (splitAllocatedList.length === 0) {
      alert('يرجى اختيار مستحق واحد على الأقل (المحل أو أحد الموظفين) مع إدخال المبلغ.');
      return;
    }
    if (Math.abs(splitAllocatedTotal - splitTotalNum) > 0.01) {
      alert(`يجب أن يساوي مجموع التوزيع (${splitAllocatedTotal.toFixed(2)}) إجمالي مبلغ البقشيش (${splitTotalNum.toFixed(2)}) بالضبط.`);
      return;
    }

    setIsSavingSplit(true);
    try {
      const now = getNowLocalDateTimeStr();

      if (splitModalMode === 'split_existing' && editingTipTarget) {
        const newRecords: TipRecord[] = splitAllocatedList.map((alloc, idx) => {
          const isSalonShare = alloc.employeeId === 'unspecified';
          return {
            ...editingTipTarget,
            id: idx === 0 && splitAllocatedList.length === 1
              ? editingTipTarget.id
              : `TIP-${Math.random().toString(36).substring(2, 9).toUpperCase()}-${idx + 1}`,
            employeeId: isSalonShare ? 'unspecified' : alloc.employeeId,
            employeeName: isSalonShare ? 'المحل (إيراد عام)' : alloc.employeeName,
            amount: alloc.amount,
            status: isSalonShare ? 'paid_out' : (editingTipTarget.status === 'paid_out' && editingTipTarget.employeeId !== 'unspecified' ? 'paid_out' : 'pending_payout'),
            paidOutAt: isSalonShare ? (editingTipTarget.date || now) : (editingTipTarget.status === 'paid_out' && editingTipTarget.employeeId !== 'unspecified' ? editingTipTarget.paidOutAt : undefined),
            notes: splitNotes.trim() || (isSalonShare ? 'نصيب المحل من البقشيش (إيراد عام)' : `بقشيش مقسّم (${splitAllocatedList.length} مستحقين)`)
          };
        });

        if (splitAllocatedList.length > 1 || newRecords[0].id !== editingTipTarget.id) {
          await DB.deleteTip(editingTipTarget.id);
        }
        for (const rec of newRecords) {
          await DB.saveTip(rec);
        }
        setTips(prev => [...prev.filter(t => t.id !== editingTipTarget.id), ...newRecords]);
      } else {
        // Create new manual tip (with optional multi-recipient split)
        const refId = 'MANUAL-TIP-' + Math.random().toString(36).substring(2, 7).toUpperCase();
        const treasuryObj = settings.treasuries.find(t => t.id === splitTreasuryId);
        const paymentMethodName = treasuryObj?.name || 'نقدي (كاش)';
        const cashTreasuryId = settings.treasuries.find(t => t.id === 'cash' || t.name.includes('كاش') || t.name.includes('نقد'))?.id || splitTreasuryId || 'cash';

        const newRecords: TipRecord[] = splitAllocatedList.map((alloc, idx) => {
          const isSalonShare = alloc.employeeId === 'unspecified';
          const isInstant = !isSalonShare && splitPayoutMode === 'instant_cash';
          return {
            id: `TIP-${Math.random().toString(36).substring(2, 9).toUpperCase()}${splitAllocatedList.length > 1 ? `-${idx + 1}` : ''}`,
            salonId: settings.salonId,
            branchId: activeBranchId,
            invoiceId: refId,
            clientName: splitClientName.trim() || 'إكرامية مباشرة',
            employeeId: isSalonShare ? 'unspecified' : alloc.employeeId,
            employeeName: isSalonShare ? 'المحل (إيراد عام)' : alloc.employeeName,
            amount: alloc.amount,
            paymentMethod: paymentMethodName,
            date: now,
            status: isSalonShare || isInstant ? 'paid_out' : 'pending_payout',
            payoutMethod: isSalonShare ? undefined : splitPayoutMode,
            paidOutAt: isSalonShare || isInstant ? now : undefined,
            paidOutTreasuryId: isInstant ? cashTreasuryId : undefined,
            paidOutBy: isInstant ? (currentUser?.name || 'الكاشير') : undefined,
            notes: splitNotes.trim() || (isSalonShare ? 'نصيب المحل من البقشيش (إيراد عام)' : (splitAllocatedList.length > 1 ? `بقشيش مقسّم (${splitAllocatedList.length} مستحقين)` : undefined))
          };
        });

        for (const rec of newRecords) {
          await DB.saveTip(rec);
        }
        setTips(prev => [...newRecords, ...prev]);

        // Record incoming treasury transaction for the received tip
        const newTrxs: Transaction[] = [{
          id: 'TRX-TIP-IN-' + Math.random().toString(36).substring(2, 9),
          date: now,
          type: 'in',
          amount: splitTotalNum,
          category: 'بقشيش وإكراميات',
          description: `استلام بقشيش (${refId})${splitClientName.trim() ? ` - ${splitClientName.trim()}` : ''}`,
          treasury: splitTreasuryId,
          branchId: activeBranchId,
          createdBy: currentUser?.name || 'الكاشير',
          userId: currentUser?.id,
          userName: currentUser?.name || 'الكاشير'
        }];

        // If instant_cash mode, deduct employee shares immediately from cash drawer (salon share remains as revenue)
        if (splitPayoutMode === 'instant_cash') {
          splitAllocatedList
            .filter(a => a.employeeId !== 'unspecified' && a.amount > 0)
            .forEach((alloc, idx) => {
              newTrxs.push({
                id: `TRX-TIP-OUT-${Math.random().toString(36).substring(2, 8)}-${idx}`,
                date: now,
                type: 'out',
                amount: alloc.amount,
                category: 'صرف بقشيش فوري',
                description: `صرف بقشيش فوري (${refId}) للموظف ${alloc.employeeName}`,
                treasury: cashTreasuryId,
                branchId: activeBranchId,
                createdBy: currentUser?.name || 'الكاشير',
                userId: currentUser?.id,
                userName: currentUser?.name || 'الكاشير'
              });
            });
        }

        setTransactions(prev => [...prev, ...newTrxs]);
        await DB.saveTransactions(newTrxs);
      }

      setShowSplitModal(false);
    } finally {
      setIsSavingSplit(false);
    }
  };

  // Stats
  const totalTips = useMemo(() => {
    return tips.reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
  }, [tips]);

  const pendingTips = useMemo(() => {
    return tips
      .filter(t => t.status === 'pending_payout')
      .reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
  }, [tips]);

  const paidOutTips = useMemo(() => {
    return tips
      .filter(t => t.status === 'paid_out')
      .reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
  }, [tips]);

  // Filtered tips
  const filteredTips = useMemo(() => {
    return tips
      .filter(t => {
        if (selectedEmployee !== 'all' && t.employeeId !== selectedEmployee) return false;
        if (selectedStatus !== 'all' && t.status !== selectedStatus) return false;
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase();
          const empMatch = t.employeeName?.toLowerCase().includes(q);
          const invMatch = t.invoiceId?.toLowerCase().includes(q);
          const clientMatch = t.clientName?.toLowerCase().includes(q);
          if (!empMatch && !invMatch && !clientMatch) return false;
        }
        return true;
      })
      .sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime());
  }, [tips, selectedEmployee, selectedStatus, searchQuery]);

  // Handle single tip payout
  const handleOpenPayout = (tip: TipRecord) => {
    setPayoutTargetTip(tip);
    setPayoutTreasury(settings.treasuries.find(t => !t.isMain)?.id || settings.treasuries[0]?.id || 'cash');
    setPayoutNotes(`صرف إكرامية / بقشيش للموظف ${tip.employeeName}`);
    setShowPayoutModal(true);
  };

  const handleConfirmPayout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payoutTargetTip) return;

    const now = getNowLocalDateTimeStr();
    let updatedTipRecord: TipRecord | null = null;
    const updated = tips.map(t => {
      if (t.id === payoutTargetTip.id) {
        updatedTipRecord = {
          ...t,
          status: 'paid_out' as const,
          paidOutAt: now,
          paidOutTreasuryId: payoutTreasury,
          paidOutBy: currentUser?.name || 'المحاسب',
          notes: payoutNotes.trim() || undefined
        };
        return updatedTipRecord;
      }
      return t;
    });
    setTips(updated);

    if (updatedTipRecord) {
      await DB.saveTip(updatedTipRecord);
    }

    // Create transaction
    const newTrx: Transaction = {
      id: 'TRX-TIP-' + Math.random().toString(36).substring(2, 9),
      date: now,
      type: 'out',
      amount: payoutTargetTip.amount,
      category: 'صرف بقشيش موظفين',
      description: `صرف بقشيش فاتورة (${payoutTargetTip.invoiceId}) للموظف ${payoutTargetTip.employeeName}`,
      treasury: payoutTreasury,
      branchId: activeBranchId,
      createdBy: currentUser?.name || 'الكاشير',
      userId: currentUser?.id,
      userName: currentUser?.name || 'الكاشير'
    };
    setTransactions(prev => [...prev, newTrx]);
    await DB.saveTransactions([newTrx]);

    setShowPayoutModal(false);
  };


  return (
    <div className="w-full h-full min-h-0 p-4 sm:p-6 overflow-y-auto bg-slate-50 flex flex-col gap-6" dir="rtl">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-800 flex items-center gap-2.5">
            <DollarSign className="text-emerald-600" size={26} />
            <span>نظام وسجل البقشيش والإكراميات (Tips Management)</span>
          </h1>
          <p className="text-xs text-slate-500 mt-1">متابعة مبالغ البقشيش المحصلة نقدياً وإلكترونياً وتوزيعها على المحل والموظفين وصرفها بدقة مالية</p>
        </div>
        <button
          type="button"
          onClick={handleOpenCreateSplitModal}
          className="px-4 py-2.5 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-black flex items-center gap-2 shadow-sm cursor-pointer active:scale-95 transition-all shrink-0"
        >
          <Plus size={16} />
          <span>تسجيل بقشيش جديد (مع التقسيم)</span>
        </button>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
            <DollarSign size={24} />
          </div>
          <div>
            <div className="text-xs font-bold text-slate-400">إجمالي البقشيش المحصل</div>
            <div className="text-xl font-black text-slate-800 mt-0.5">
              {totalTips.toLocaleString()} <span className="text-xs font-normal text-slate-500">{settings.currency}</span>
            </div>
            <div className="text-[11px] text-slate-400 font-semibold mt-0.5">{tips.length} عمليات بقشيش</div>
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
            <Clock size={24} />
          </div>
          <div>
            <div className="text-xs font-bold text-slate-400">بقشيش معلق (بانتظار الصرف)</div>
            <div className="text-xl font-black text-amber-600 mt-0.5">
              {pendingTips.toLocaleString()} <span className="text-xs font-normal text-slate-500">{settings.currency}</span>
            </div>
            <div className="text-[11px] text-amber-700 font-semibold mt-0.5">مستحق الصرف للموظفين</div>
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
            <CheckCircle2 size={24} />
          </div>
          <div>
            <div className="text-xs font-bold text-slate-400">إجمالي البقشيش المصروف</div>
            <div className="text-xl font-black text-emerald-600 mt-0.5">
              {paidOutTips.toLocaleString()} <span className="text-xs font-normal text-slate-500">{settings.currency}</span>
            </div>
            <div className="text-[11px] text-slate-400 font-semibold mt-0.5">تم تسليمه للموظفين نقدياً</div>
          </div>
        </div>
      </div>

      {/* Filters Bar */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="بحث بالموظف أو رقم الفاتورة..."
              className="pr-9 pl-3 py-2 border border-slate-200 rounded-xl text-xs w-56 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
            />
          </div>

          <select
            value={selectedEmployee}
            onChange={e => setSelectedEmployee(e.target.value)}
            className="px-3 py-2 border border-slate-200 rounded-xl text-xs font-semibold focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
          >
            <option value="all">جميع الموظفين ({employees.length})</option>
            <option value="unspecified">المحل (إيراد عام للصالون)</option>
            {employees.map(e => (
              <option key={e.id} value={e.id}>{e.name}</option>
            ))}
          </select>

          <select
            value={selectedStatus}
            onChange={e => setSelectedStatus(e.target.value as any)}
            className="px-3 py-2 border border-slate-200 rounded-xl text-xs font-semibold focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
          >
            <option value="all">كافة الحالات</option>
            <option value="pending_payout">معلق (بانتظار الصرف)</option>
            <option value="paid_out">تم الصرف</option>
          </select>
        </div>

        <div className="text-xs text-slate-400 font-bold">
          عدد السجلات المعروضة: {filteredTips.length}
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden flex flex-col min-h-0">
        {filteredTips.length === 0 ? (
          <div className="p-12 text-center text-slate-400 flex flex-col items-center gap-3">
            <DollarSign size={48} className="text-slate-200 stroke-1" />
            <p className="text-sm font-semibold">لا توجد سجلات بقشيش مطابقة لمعايير البحث</p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto overflow-y-auto max-h-[550px] min-h-[300px]">
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 font-bold sticky top-0 z-10 shadow-xs">
                  <tr>
                    <th className="p-3.5 bg-slate-50">التاريخ والوقت</th>
                    <th className="p-3.5 bg-slate-50">الموظف المستحق</th>
                    <th className="p-3.5 bg-slate-50">العميل</th>
                    <th className="p-3.5 bg-slate-50">رقم الفاتورة</th>
                    <th className="p-3.5 bg-slate-50">طريقة دفع الفاتورة</th>
                    <th className="p-3.5 bg-slate-50">مبلغ البقشيش</th>
                    <th className="p-3.5 bg-slate-50 text-center">حالة الصرف</th>
                    <th className="p-3.5 bg-slate-50 text-left">إجراء الصرف</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredTips.map(tip => (
                    <tr key={tip.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="p-3.5 text-slate-500 font-mono text-[11px]">{formatInvoiceDateTimeDisplay(tip.date, 'ar-EG')}</td>
                      <td className="p-3.5 font-bold text-slate-800 flex items-center gap-2">
                        <div className={`w-7 h-7 rounded-full flex items-center justify-center font-bold text-xs ${
                          tip.employeeId === 'unspecified' ? 'bg-purple-100 text-purple-700' : 'bg-emerald-50 text-emerald-700'
                        }`}>
                          {tip.employeeId === 'unspecified' ? <Sparkles size={13} /> : (tip.employeeName?.charAt(0) || 'م')}
                        </div>
                        <span>{tip.employeeName}</span>
                      </td>
                      <td className="p-3.5 font-semibold text-slate-700">{tip.clientName || 'عميل نقدي'}</td>
                      <td className="p-3.5 font-mono text-slate-600">{tip.invoiceId}</td>
                      <td className="p-3.5 text-slate-600">
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px]">
                          {tip.paymentMethod === 'card' ? 'شبكة / بطاقة' : tip.paymentMethod === 'transfer' ? 'تحويل بنكي' : tip.paymentMethod}
                        </span>
                      </td>
                      <td className="p-3.5 font-black text-emerald-600 text-sm">
                        {tip.amount.toLocaleString()} <span className="text-[10px] text-slate-400 font-normal">{settings.currency}</span>
                      </td>

                      <td className="p-3.5 text-center">
                        {tip.employeeId === 'unspecified' ? (
                          <span className="px-2.5 py-1 rounded-lg bg-purple-50 text-purple-700 font-bold text-[10px] border border-purple-200 inline-flex items-center gap-1">
                            <CheckCircle2 size={12} />
                            <span>إيراد عام للصالون</span>
                          </span>
                        ) : tip.status === 'paid_out' ? (
                          <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 font-bold text-[10px] border border-emerald-100 inline-flex items-center gap-1">
                            <CheckCircle2 size={12} />
                            <span>تم الصرف</span>
                          </span>
                        ) : (
                          <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-700 font-bold text-[10px] border border-amber-100 inline-flex items-center gap-1">
                            <Clock size={12} />
                            <span>معلق بالخزينة</span>
                          </span>
                        )}
                      </td>
                      <td className="p-3.5 text-left">
                        <div className="flex items-center justify-end gap-1.5 flex-wrap">
                          {(tip.status === 'pending_payout' || tip.employeeId === 'unspecified') && (
                            <button
                              type="button"
                              onClick={() => handleOpenSplitExistingModal(tip)}
                              className="px-2.5 py-1.5 bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 rounded-lg text-[11px] font-bold transition-all flex items-center gap-1 cursor-pointer"
                              title="تقسيم أو تعديل توزيع البقشيش على المحل والموظفين"
                            >
                              <Split size={12} />
                              <span>تقسيم / تعديل</span>
                            </button>
                          )}
                          {tip.employeeId === 'unspecified' ? (
                            <span className="text-[11px] text-purple-700 font-bold inline-flex items-center gap-1">
                              <Sparkles size={11} className="text-purple-600" />
                              <span>إيراد للمحل</span>
                            </span>
                          ) : tip.status === 'pending_payout' ? (
                            <button
                              onClick={() => handleOpenPayout(tip)}
                              className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-bold transition-all shadow-xs flex items-center gap-1 active:scale-95 cursor-pointer"
                            >
                              <Wallet size={13} />
                              <span>صرف نقدي للموظف</span>
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-400 font-mono">
                              صُرف في {tip.paidOutAt ? new Date(tip.paidOutAt).toLocaleDateString('ar-EG') : '-'}
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {filteredTips.length > 5 && (
              <div className="p-2.5 bg-slate-50 border-t border-slate-100 text-[11px] text-slate-400 font-semibold text-center flex items-center justify-center gap-2">
                <span>إجمالي {filteredTips.length} حركة بقشيش — مرر للأسفل والـ أعلى لاستعراض باقي الحركات</span>
              </div>
            )}
          </>
        )}
      </div>

      {/* Payout Modal */}
      {showPayoutModal && payoutTargetTip && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="p-5 border-b border-slate-100 flex justify-between items-center bg-slate-50">
              <h3 className="font-black text-base text-slate-800 flex items-center gap-2">
                <Wallet size={20} className="text-emerald-600" />
                <span>سند صرف بقشيش نقدي</span>
              </h3>
              <button 
                onClick={() => setShowPayoutModal(false)}
                className="text-slate-400 hover:text-red-500 font-bold p-1 rounded-lg hover:bg-slate-100 transition-colors"
                title="إغلاق"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleConfirmPayout} className="p-5 flex flex-col gap-4">
              <div className="bg-emerald-50 border border-emerald-100 rounded-2xl p-4 flex items-center justify-between">
                <div>
                  <div className="text-xs text-emerald-800 font-bold">الموظف المستحق:</div>
                  <div className="text-base font-black text-emerald-950 mt-0.5">{payoutTargetTip.employeeName}</div>
                  <div className="text-[11px] text-emerald-700 mt-1 font-mono">فاتورة رقم: {payoutTargetTip.invoiceId}</div>
                </div>
                <div className="text-left">
                  <div className="text-xs text-emerald-800 font-bold">مبلغ الإكرامية:</div>
                  <div className="text-2xl font-black text-emerald-700 mt-0.5">
                    {payoutTargetTip.amount} <span className="text-xs font-normal text-emerald-800">{settings.currency}</span>
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">الخزينة المخصوم منها المبلغ نقداً *</label>
                <select
                  value={payoutTreasury}
                  onChange={e => setPayoutTreasury(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-bold focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                >
                  {settings.treasuries.map(t => (
                    <option key={t.id} value={t.id}>{t.name} {t.isMain ? '(الرئيسية)' : ''}</option>
                  ))}
                </select>
                <span className="text-[11px] text-slate-400 mt-1 block">يتم قيد حركة صرف نقدية تلقائياً على الخزينة المختارة.</span>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">ملاحظات السند</label>
                <input 
                  type="text"
                  value={payoutNotes}
                  onChange={e => setPayoutNotes(e.target.value)}
                  placeholder="ملاحظات..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                />
              </div>

              <div className="flex gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowPayoutModal(false)}
                  className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs transition-colors"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-black rounded-xl text-xs transition-colors shadow-xs"
                >
                  تأكيد صرف البقشيش
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create / Split Tip Modal */}
      {showSplitModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-lg w-full max-h-[92vh] overflow-hidden flex flex-col animate-in fade-in zoom-in-95 duration-150">
            <div className="p-5 border-b border-slate-100 flex justify-between items-center bg-purple-50/70">
              <h3 className="font-black text-base text-purple-950 flex items-center gap-2">
                <Split size={20} className="text-purple-600" />
                <span>
                  {splitModalMode === 'split_existing'
                    ? 'تقسيم / تعديل توزيع البقشيش'
                    : 'تسجيل وتقسيم بقشيش جديد'}
                </span>
              </h3>
              <button
                type="button"
                onClick={() => setShowSplitModal(false)}
                className="text-slate-400 hover:text-red-500 font-bold p-1 rounded-lg hover:bg-white transition-colors cursor-pointer"
                title="إغلاق"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveSplitTip} className="p-5 flex flex-col gap-4 overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    إجمالي مبلغ البقشيش ({settings.currency}) *
                  </label>
                  <input
                    type="number"
                    min={0.01}
                    step="any"
                    required
                    disabled={splitModalMode === 'split_existing'}
                    value={splitTotalAmount}
                    onChange={e => setSplitTotalAmount(e.target.value)}
                    placeholder="0.00"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 disabled:bg-slate-100 font-mono font-black text-sm text-purple-900 focus:border-purple-600 outline-none"
                  />
                </div>

                {splitModalMode === 'create' ? (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">خزينة استلام البقشيش *</label>
                    <select
                      value={splitTreasuryId}
                      onChange={e => setSplitTreasuryId(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold focus:border-purple-600 outline-none"
                    >
                      {settings.treasuries.map(t => (
                        <option key={t.id} value={t.id}>{t.name} {t.isMain ? '(الرئيسية)' : ''}</option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">مرجع الفاتورة</label>
                    <div className="px-3 py-2 rounded-xl bg-slate-100 border border-slate-200 font-mono text-xs font-bold text-slate-700">
                      {editingTipTarget?.invoiceId || '-'}
                    </div>
                  </div>
                )}
              </div>

              {splitModalMode === 'create' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">اسم العميل (اختياري)</label>
                    <input
                      type="text"
                      value={splitClientName}
                      onChange={e => setSplitClientName(e.target.value)}
                      placeholder="إكرامية مباشرة..."
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs focus:border-purple-600 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">طريقة صرف حصص الموظفين</label>
                    <select
                      value={splitPayoutMode}
                      onChange={e => setSplitPayoutMode(e.target.value as any)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold focus:border-purple-600 outline-none"
                    >
                      <option value="pooled_deferred">معلق بالخزينة (صرف لاحقاً)</option>
                      <option value="instant_cash">صرف فوري نقداً من الدرج</option>
                    </select>
                  </div>
                </div>
              )}

              {/* Multi-Recipient Distribution Box */}
              <div className="bg-purple-50/70 border border-purple-200 rounded-2xl p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2 border-b border-purple-200/70 pb-2">
                  <span className="text-xs font-black text-purple-950">توزيع البقشيش على المحل والموظفين:</span>
                  <button
                    type="button"
                    onClick={handleDistributeSplitEvenly}
                    disabled={splitTotalNum <= 0}
                    className="px-2.5 py-1 bg-purple-600 hover:bg-purple-700 disabled:bg-slate-300 text-white rounded-lg text-[10px] font-bold cursor-pointer transition-colors"
                  >
                    تقسيم بالتساوي
                  </button>
                </div>

                <div className="space-y-1.5 max-h-56 overflow-y-auto pr-0.5">
                  {splitCandidateRecipients.map(rec => {
                    const entry = splitRows[rec.id] || { selected: false, amount: '' };
                    return (
                      <div
                        key={rec.id}
                        className={`flex items-center justify-between gap-2 p-2 rounded-xl border transition-colors ${
                          entry.selected
                            ? 'bg-white border-purple-300 shadow-2xs'
                            : 'bg-white/60 border-slate-200/80'
                        }`}
                      >
                        <label className="flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer flex-1 min-w-0">
                          <input
                            type="checkbox"
                            checked={entry.selected}
                            onChange={e => {
                              const isChecked = e.target.checked;
                              setSplitRows(prev => {
                                const otherSum = Object.entries(prev)
                                  .filter(([k, v]) => k !== rec.id && v.selected)
                                  .reduce((s, [_, v]) => s + (Number(v.amount) || 0), 0);
                                const rem = Math.max(0, Number((splitTotalNum - otherSum).toFixed(2)));
                                return {
                                  ...prev,
                                  [rec.id]: {
                                    selected: isChecked,
                                    amount: isChecked ? (rem > 0 ? rem.toFixed(2) : '') : ''
                                  }
                                };
                              });
                            }}
                            className="w-3.5 h-3.5 rounded accent-purple-600 cursor-pointer shrink-0"
                          />
                          <span className="truncate">{rec.name}</span>
                          {rec.isSalon && (
                            <span className="text-[9px] px-1.5 py-0.5 rounded bg-purple-100 text-purple-800 font-bold shrink-0">
                              للمحل
                            </span>
                          )}
                        </label>
                        <div className="flex items-center gap-1 shrink-0">
                          <input
                            type="number"
                            min={0}
                            step="any"
                            disabled={!entry.selected}
                            value={entry.selected ? entry.amount : ''}
                            onChange={e => {
                              const val = e.target.value;
                              setSplitRows(prev => ({
                                ...prev,
                                [rec.id]: { selected: true, amount: val }
                              }));
                            }}
                            placeholder="0.00"
                            className="w-24 px-2 py-1 bg-slate-50 disabled:bg-slate-100 disabled:text-slate-400 border border-purple-200 rounded-lg text-left font-mono font-bold text-xs text-purple-950 focus:border-purple-600 focus:bg-white outline-none"
                          />
                          <span className="text-[10px] text-slate-500 font-bold">{settings.currency}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Sum check bar */}
                <div className={`flex items-center justify-between text-[11px] font-bold px-2.5 py-1.5 rounded-xl border ${
                  splitTotalNum > 0 && Math.abs(splitRemainingDiff) <= 0.01
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-amber-50 border-amber-300 text-amber-900'
                }`}>
                  <span>الموزع: <span className="font-mono">{splitAllocatedTotal.toFixed(2)}</span> / <span className="font-mono">{splitTotalNum.toFixed(2)}</span> {settings.currency}</span>
                  {splitTotalNum > 0 && Math.abs(splitRemainingDiff) <= 0.01 ? (
                    <span className="flex items-center gap-1 text-emerald-700">
                      <CheckCircle2 size={13} />
                      <span>مطابق تماماً</span>
                    </span>
                  ) : splitRemainingDiff > 0 ? (
                    <span>متبقي للتوزيع: {splitRemainingDiff.toFixed(2)}</span>
                  ) : (
                    <span className="text-red-700">زيادة: {Math.abs(splitRemainingDiff).toFixed(2)}</span>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">ملاحظات (اختياري)</label>
                <input
                  type="text"
                  value={splitNotes}
                  onChange={e => setSplitNotes(e.target.value)}
                  placeholder="ملاحظات..."
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs focus:border-purple-600 outline-none"
                />
              </div>

              <div className="flex gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setShowSplitModal(false)}
                  className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs transition-colors cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={isSavingSplit || splitTotalNum <= 0 || Math.abs(splitRemainingDiff) > 0.01 || splitAllocatedList.length === 0}
                  className="flex-1 py-2.5 bg-purple-600 hover:bg-purple-700 disabled:bg-slate-300 text-white font-black rounded-xl text-xs transition-colors shadow-xs cursor-pointer"
                >
                  {isSavingSplit ? 'جاري الحفظ...' : (splitModalMode === 'split_existing' ? 'حفظ التقسيم' : 'تسجيل وتوزيع البقشيش')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
