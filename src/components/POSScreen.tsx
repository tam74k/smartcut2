import { useState, useMemo, useEffect, useRef } from 'react';
import { 
  Search, Plus, Minus, Trash2, User, CreditCard, Banknote, Scissors, 
  Tag, X, Package, Clock, UserCog, Calendar, CheckCircle2, Image as ImageIcon,
  Wrench, ShieldAlert, Camera, Crown, Sparkles, PauseCircle, PlayCircle,
  FilePlus2, Layers, Zap, AlertCircle, DollarSign, Coffee, Sliders, Save, AlertTriangle, Loader2,
  Printer, Eye, FileText, RotateCcw, Barcode, Hourglass, CheckCircle, Check,
  Wallet, Ticket, Edit3, Gift, Lock, Info, Star, UserCheck, TableProperties, MessageSquare,
  ChevronDown, SlidersHorizontal, CalendarCheck, Award, MinusCircle,
  ArrowUpDown, ChevronLeft, ChevronRight, GripVertical
} from 'lucide-react';
import { EvolutionApiService } from '../services/evolutionApiService';
import { 
  AppSettings, CartItem, ServiceItem, Booking, Invoice, Client, Category, Employee,
  getClientTier, getNextClientTier, calculateClientTotalSpend, ClientTierConfig, HeldInvoice, PromoCode, PromoCodeUsage, TipRecord, AdvancePayment, ClientPreferences, Transaction, FingerprintLog, SalesReturn, Branch,
  getServicePrice, EmployeeFinancialRecord, EmployeeLeaveRecord, isClientInBranch
} from '../types';
import { processImageFile, MAX_IMAGE_SIZE_KB, compressClientBeforeAfterPhoto } from '../utils/imageUpload';
import { ComplaintsService } from '../services/complaintsService';
import { ZatcaService } from '../services/zatcaService';
import { EtaEgyptService } from '../services/etaEgyptService';
import { DB } from '../services/db';
import { SupabaseService } from '../services/supabase';
import { AuthService } from '../services/auth';
import { RealtimeSync } from '../services/realtimeSync';
import { isBarberEmployee, isReferralEligibleEmployee } from '../utils/employeeHelper';
import { ClosingReportReceipt, isZeroingOrClosingTrx } from './ClosingReportReceipt';
import { DailySheetScreen } from './DailySheetScreen';
import { printThermalFinancialVoucher } from './ThermalFinancialVoucher';
import { directPrintHtml, isMobileOrTablet, printHtmlToMainServer, handlePrintReceipt } from '../utils/print';
import { InvoiceReceiptCard, executePrintInvoiceReceipt, isSaudiSalon } from './InvoiceReceiptCard';
import { SalesReturnModal } from './SalesReturnModal';
import { SalesReturnVoucherModal } from './SalesReturnVoucherModal';
import { generateBarcodeSvgString } from '../utils/barcodeGenerator';
import { POSAttendanceModal } from './POSAttendanceModal';
import { formatInvoiceDateTimeDisplay, getTodayLocalDateStr, getCurrentLocalTimeStr, getNowLocalDateTimeStr } from '../utils/timezone';

const getCartItemPrice = (c: CartItem | any): number => {
  if (!c) return 0;
  const p = c?.item?.displayPrice ?? c?.item?.price ?? c?.price ?? 0;
  const num = Number(p);
  return isNaN(num) ? 0 : num;
};

const normalizeCartItem = (c: any): CartItem => {
  const price = getCartItemPrice(c);
  const rawItem = c?.item || {};
  const origPrice = Number(c?.originalPrice || rawItem?.originalPrice || (c?.discount ? price + Number(c.discount) : price));
  const disc = Number(c?.discount || rawItem?.discount || 0);

  return {
    cartId: c?.cartId || Math.random().toString(36).substring(2, 9),
    quantity: Math.max(1, Number(c?.quantity) || 1),
    employeeId: c?.employeeId && c?.employeeId !== 'any' ? c?.employeeId : '',
    referralEmployeeId: c?.referralEmployeeId || '',
    type: c?.type || rawItem?.type || (rawItem?._isProduct ? 'product' : 'service'),
    price,
    discount: disc > 0 ? disc : undefined,
    originalPrice: origPrice > price ? origPrice : undefined,
    item: {
      ...rawItem,
      id: rawItem?.id || c?.id || c?.serviceId || c?.productId || 'item',
      name: rawItem?.name || c?.name || c?.serviceName || 'خدمة',
      price,
      displayPrice: price,
      type: rawItem?.type || c?.type || 'service',
      originalPrice: origPrice > price ? origPrice : undefined,
      discount: disc > 0 ? disc : undefined
    }
  };
};

const isLightColor = (hex?: string): boolean => {
  if (!hex || !hex.startsWith('#')) return false;
  const c = hex.substring(1);
  const rgb = parseInt(c.length === 3 ? c.split('').map(x => x + x).join('') : c, 16);
  if (isNaN(rgb)) return false;
  const r = (rgb >> 16) & 0xff;
  const g = (rgb >> 8) & 0xff;
  const b = (rgb >> 0) & 0xff;
  return (0.299 * r + 0.587 * g + 0.114 * b) > 165;
};

function buildReceiptHtml(completedInvoice: Invoice, settings: AppSettings): string {
  const items = completedInvoice.items || [];
  const invoiceSubtotal = items.reduce((sum, item) => sum + (Number(item.price || 0) * (Number(item.quantity) || 1)), 0);
  const discountVal = Number(completedInvoice.discount) || 0;
  const totalInclusive = Math.max(0, invoiceSubtotal - discountVal);
  const vatRate = Number(settings.vatRate) || 15;
  const baseTotal = totalInclusive / (1 + vatRate / 100);
  const vatAmt = totalInclusive - baseTotal;
  const advAmt = Number(completedInvoice.advanceDeduction) || 0;
  const advList = completedInvoice.advancePayments || [];

  return `
    <div style="width: 100%; max-width: 72mm; padding: 5mm; font-family: 'Cairo', sans-serif; color: #000; margin: 0 auto; box-sizing: border-box; direction: rtl; text-align: right;">
      <div style="text-align: center; margin-bottom: 15px;">
        ${settings.logoUrl ? `<img src="${settings.logoUrl}" alt="Logo" style="max-width: 80px; max-height: 80px; margin: 0 auto 10px auto; display: block;" />` : ''}
        <h2 style="font-size: 18px; font-weight: bold; margin: 0 0 5px 0;">${settings.salonName || 'صالون العناية'}</h2>
        ${completedInvoice.id ? `
          <div style="margin: 6px auto 10px auto; text-align: center;">
            ${generateBarcodeSvgString(completedInvoice.id, { height: 32, width: 1.3, fontSize: 10 })}
          </div>
        ` : ''}
        <div style="border-bottom: 1px solid #000; margin: 12px 0;"></div>
        <p style="font-size: 13px; margin: 0;">رقم الفاتورة: ${completedInvoice.id}</p>
        <p style="font-size: 13px; margin: 0;">التاريخ: ${formatInvoiceDateTimeDisplay(completedInvoice.date, 'ar-SA')}</p>
        ${completedInvoice.clientName ? `<p style="font-size: 13px; margin: 5px 0 0 0;">العميل: ${completedInvoice.clientName}</p>` : ''}
      </div>
      
      <div style="border-bottom: 1px solid #000; margin: 10px 0;"></div>
      
      <table style="width: 100%; font-size: 13px; text-align: right; border-collapse: collapse;">
        <thead>
          <tr style="border-bottom: 1px solid #000;">
            <th style="padding: 8px 0; width: 50%;">الصنف</th>
            <th style="padding: 8px 0; text-align: center; width: 20%;">الكمية</th>
            <th style="padding: 8px 0; text-align: left; width: 30%;">السعر</th>
          </tr>
        </thead>
        <tbody>
          ${items.map(item => `
            <tr style="border-bottom: 1px solid #000;">
              <td style="padding: 8px 0;">
                <div style="font-weight: bold;">${item.serviceName}</div>
                ${(item as any).discount > 0 ? `<div style="font-size: 10px; color: #b91c1c; font-weight: bold;">(خصم: -${Number((item as any).discount).toFixed(2)})</div>` : ''}
                <div style="font-size: 11px; color: #555;">بواسطة: ${item.technicianName || '-'}</div>
              </td>
              <td style="padding: 8px 0; text-align: center;">${item.quantity || 1}</td>
              <td style="padding: 8px 0; text-align: left;">${Number(item.price).toFixed(2)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
      
      <div style="border-bottom: 1px solid #000; margin: 10px 0;"></div>
      
      <div style="font-size: 14px; line-height: 1.8;">
        <div style="display: flex; justify-content: space-between;">
          <span>المجموع:</span>
          <span>${invoiceSubtotal.toFixed(2)}</span>
        </div>
        ${discountVal > 0 ? `
          <div style="display: flex; justify-content: space-between;">
            <span>الخصم:</span>
            <span>- ${discountVal.toFixed(2)}</span>
          </div>
        ` : ''}
        ${settings.vatEnabled ? `
          <div style="display: flex; justify-content: space-between; font-size: 12px;">
            <span>المبلغ قبل الضريبة:</span>
            <span>${baseTotal.toFixed(2)}</span>
          </div>
          <div style="display: flex; justify-content: space-between; font-size: 12px;">
            <span>الضريبة (${vatRate}%):</span>
            <span>${vatAmt.toFixed(2)} شامل</span>
          </div>
        ` : ''}
        ${advAmt > 0 ? `
          <div style="margin: 4px 0; padding: 4px 0; border-top: 1px solid #000; border-bottom: 1px solid #000;">
            <div style="display: flex; justify-content: space-between; color: #059669; font-weight: bold;">
              <span>المدفوع مقدماً (عربون الحجز):</span>
              <span>- ${advAmt.toFixed(2)}</span>
            </div>
            ${advList.length > 0 ? `
              <div style="font-size: 10px; color: #047857; margin-top: 2px;">
                ${advList.map(adv => `
                  <div style="display: flex; justify-content: space-between; padding-left: 8px;">
                    <span>• ${adv.treasuryName || adv.paymentMethod || 'دفعة'} (${adv.date?.split('T')[0] || ''}):</span>
                    <span>${Number(adv.amount).toFixed(2)}</span>
                  </div>
                `).join('')}
              </div>
            ` : ''}
          </div>
        ` : ''}
        <div style="display: flex; justify-content: space-between; font-weight: bold; font-size: 15px; margin-top: 5px; padding-top: 5px; border-top: 1px solid #000;">
          <span>الصافي المدفوع اليوم:</span>
          <span>${Number(completedInvoice.total).toFixed(2)} ${settings.currency}</span>
        </div>
        ${completedInvoice.paymentMethods && completedInvoice.paymentMethods.length > 0 ? `
          <div style="margin-top: 10px; padding-top: 10px; border-top: 1px solid #000; font-size: 12px;">
            <div style="font-weight: bold; margin-bottom: 5px;">طرق الدفع:</div>
            ${completedInvoice.paymentMethods.map(pm => `
              <div style="display: flex; justify-content: space-between;">
                <span>${pm.treasuryId === 'cashback' ? 'كاش باك' : (settings.treasuries?.find(t => t.id === pm.treasuryId)?.name || 'غير محدد')}</span>
                <span>${Number(pm.amount).toFixed(2)}</span>
              </div>
            `).join('')}
          </div>
        ` : ''}
      </div>

      <div style="text-align: center; margin-top: 25px; font-size: 13px; font-weight: bold;">
        <p style="margin: 0 0 10px 0;">شكراً لزيارتكم!</p>
        ${settings.phone ? `<p style="font-size: 12px; font-weight: normal; margin: 2px 0;">جوال: ${settings.phone}</p>` : ''}
        ${settings.address ? `<p style="font-size: 12px; font-weight: normal; margin: 2px 0;">العنوان: ${settings.address}</p>` : ''}
      </div>
    </div>
  `;
}

export function POSScreen({ 
  settings, 
  onUpdateSettings,
  isShiftOpen, 
  shiftDate, 
  initialBooking, 
  initialHeldInvoice,
  initialEditingInvoice,
  onClearInitial, 
  onCheckoutComplete, 
  clients, 
  allSalonClients = [],
  setClients, 
  services: items, 
  categories, 
  employees, 
  products,
  invoices = [],
  setEmployees,
  isSubscriptionBlocked,
  promoCodes = [],
  setPromoCodes,
  promoCodeUsages = [],
  setPromoCodeUsages,
  tips = [],
  setTips,
  currentUser,
  activeBranchId,
  branches = [],
  transactions = [],
  shiftData,
  fingerprintLogs = [],
  setFingerprintLogs,
  setInvoices,
  salesReturns = [],
  setSalesReturns,
  setProducts,
  setTransactions,
  setItemMovements,
  onNavigateTab,
}: { 
  settings: AppSettings, 
  onUpdateSettings?: (updater: AppSettings | ((prev: AppSettings) => AppSettings)) => void,
  branches?: Branch[],
  activeBranchId?: string,
  isShiftOpen: boolean,
  shiftDate: string,
  onNavigateTab?: (tab: string) => void,
  initialBooking?: Booking | null, 
  initialHeldInvoice?: HeldInvoice | null,
  initialEditingInvoice?: Invoice | null,
  onClearInitial?: () => void,
  onCheckoutComplete?: (invoice: Invoice, paymentSplits: { amount: number, treasuryId: string }[], bookingId?: string) => Promise<{ ok: boolean; error?: string } | void> | void,
  clients: Client[],
  allSalonClients?: Client[],
  setClients: (c: Client[]) => void,
  services: ServiceItem[],
  categories: Category[],
  employees: Employee[], 
  products: any[],
  invoices?: Invoice[],
  setInvoices?: (i: Invoice[]) => void,
  setEmployees?: (e: Employee[]) => void,
  isSubscriptionBlocked?: boolean,
  promoCodes?: PromoCode[],
  setPromoCodes?: (updater: PromoCode[] | ((prev: PromoCode[]) => PromoCode[])) => void,
  promoCodeUsages?: PromoCodeUsage[],
  setPromoCodeUsages?: (updater: PromoCodeUsage[] | ((prev: PromoCodeUsage[]) => PromoCodeUsage[])) => void,
  tips?: TipRecord[],
  setTips?: (updater: TipRecord[] | ((prev: TipRecord[]) => TipRecord[])) => void,
  currentUser?: any,
  transactions?: Transaction[],
  shiftData?: { isOpen: boolean; date: string; initialCash?: number },
  fingerprintLogs?: FingerprintLog[],
  setFingerprintLogs?: (updater: FingerprintLog[] | ((prev: FingerprintLog[]) => FingerprintLog[])) => void,
  salesReturns?: SalesReturn[],
  setSalesReturns?: (returns: SalesReturn[] | ((prev: SalesReturn[]) => SalesReturn[])) => void,
  setProducts?: (p: any[] | ((prev: any[]) => any[])) => void,
  setTransactions?: (t: any[] | ((prev: any[]) => any[])) => void,
  setItemMovements?: (m: any[] | ((prev: any[]) => any[])) => void,
}) {
  const [showPOSReturnInvoicePicker, setShowPOSReturnInvoicePicker] = useState(false);
  const [posReturnSearch, setPosReturnSearch] = useState('');
  const [posSelectedInvoiceForReturn, setPosSelectedInvoiceForReturn] = useState<Invoice | null>(null);
  const [isPOSReturnModalOpen, setIsPOSReturnModalOpen] = useState(false);
  const [posReturnModalInitialMode, setPosReturnModalInitialMode] = useState<'by_invoice' | 'general'>('by_invoice');
  const [posVoucherReturn, setPosVoucherReturn] = useState<SalesReturn | null>(null);
  const canMakeSalesReturn = AuthService.canDo('sales_return', currentUser);

  // وضع تعديل ترتيب الخدمات والمنتجات في نقطة البيع (مستقل لكل فرع)
  const [isSortMode, setIsSortMode] = useState(false);
  const [draftSortOrder, setDraftSortOrder] = useState<string[]>([]);
  const [draggedSortItemId, setDraggedSortItemId] = useState<string | null>(null);
  const [dragOverSortItemId, setDragOverSortItemId] = useState<string | null>(null);

  const canReorderPosItems = !isSubscriptionBlocked && (
    !currentUser ||
    ['owner', 'admin', 'programmer', 'manager'].includes(String(currentUser?.role || '').toLowerCase()) ||
    AuthService.canDo('manage_settings', currentUser) ||
    AuthService.canDo('manage_services', currentUser)
  );

  const branchOrderKey = activeBranchId || settings.branchId || 'default';
  const savedBranchItemOrder = useMemo(() => {
    const map = settings.posItemOrderByBranch;
    if (!map || typeof map !== 'object') return [] as string[];
    const arr = map[branchOrderKey];
    return Array.isArray(arr) ? arr : [];
  }, [settings.posItemOrderByBranch, branchOrderKey]);

  const activeItemOrderMap = useMemo(() => {
    const list = isSortMode ? draftSortOrder : savedBranchItemOrder;
    const m = new Map<string, number>();
    list.forEach((id, idx) => {
      if (id && !m.has(id)) m.set(id, idx);
    });
    return m;
  }, [isSortMode, draftSortOrder, savedBranchItemOrder]);

  // عند تبديل الفرع يتم إغلاق وضع الترتيب تلقائياً لحماية ترتيب كل فرع على حدة
  useEffect(() => {
    setIsSortMode(false);
    setDraftSortOrder([]);
    setDraggedSortItemId(null);
    setDragOverSortItemId(null);
  }, [activeBranchId]);

  const effectiveIsShiftOpen = Boolean(
    isShiftOpen || 
    shiftData?.isOpen || 
    (() => {
      try {
        const raw = localStorage.getItem('smartcut_work_shifts_state');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (activeBranchId && parsed[activeBranchId]?.isOpen) return true;
          if (parsed['b-main']?.isOpen) return true;
          return Object.values(parsed).some((s: any) => s?.isOpen);
        }
      } catch (e) {}
      return false;
    })()
  );

  const effectiveShiftDate = (isShiftOpen && shiftDate) || (shiftData?.isOpen && shiftData?.date) || (() => {
    try {
      const raw = localStorage.getItem('smartcut_work_shifts_state');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (activeBranchId && parsed[activeBranchId]?.date) return parsed[activeBranchId].date;
        if (parsed['b-main']?.date) return parsed['b-main'].date;
        const anyS: any = Object.values(parsed).find((s: any) => s?.isOpen && s?.date);
        if (anyS?.date) return anyS.date;
      }
    } catch (e) {}
    return shiftDate || new Date().toISOString().split('T')[0];
  })();

  const effectiveShiftCode = (shiftData as any)?.shiftCode || (() => {
    try {
      const raw = localStorage.getItem('smartcut_work_shifts_state');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (activeBranchId && parsed[activeBranchId]?.shiftCode) return parsed[activeBranchId].shiftCode;
        if (parsed['b-main']?.shiftCode) return parsed['b-main'].shiftCode;
        const anyS: any = Object.values(parsed).find((s: any) => s?.isOpen && s?.shiftCode);
        if (anyS?.shiftCode) return anyS.shiftCode;
      }
    } catch (e) {}
    return undefined;
  })();

  const effectiveShiftId = (shiftData as any)?.shiftId || (() => {
    try {
      const raw = localStorage.getItem('smartcut_work_shifts_state');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (activeBranchId && parsed[activeBranchId]?.shiftId) return parsed[activeBranchId].shiftId;
        if (parsed['b-main']?.shiftId) return parsed['b-main'].shiftId;
        const anyS: any = Object.values(parsed).find((s: any) => s?.isOpen && s?.shiftId);
        if (anyS?.shiftId) return anyS.shiftId;
      }
    } catch (e) {}
    return undefined;
  })();

  // فواتير اليوم بالكامل لتاريخ الوردية (لكافة أعمال وورديات هذا اليوم)
  const fullDayInvoices = useMemo(() => {
    return (invoices || []).filter(inv => {
      if (inv.status === 'cancelled') return false;
      const invShiftDate = (inv.shiftDate || (inv as any).shift_date || '').trim();
      const invDate = (inv.date ? inv.date.split('T')[0] : '').trim();
      return invShiftDate === effectiveShiftDate || invDate === effectiveShiftDate;
    });
  }, [invoices, effectiveShiftDate]);

  // حركات الخزائن لليوم بالكامل لتاريخ الوردية (بدون حركات الإغلاق والتصفير نهائياً)
  const fullDayTransactions = useMemo(() => {
    return (transactions || []).filter(t => {
      if (isZeroingOrClosingTrx(t)) return false;
      const tShiftDate = (t.shiftDate || (t as any).shift_date || '').trim();
      const tDate = (t.date ? t.date.split('T')[0] : '').trim();
      return tShiftDate === effectiveShiftDate || tDate === effectiveShiftDate;
    });
  }, [transactions, effectiveShiftDate]);

  const [cart, setCart] = useState<CartItem[]>([]);
  const [bulkBarberId, setBulkBarberId] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [itemTypeFilter, setItemTypeFilter] = useState<'service' | 'product'>('service');
  const [selectedPriceTier, setSelectedPriceTier] = useState<1 | 2 | 3>(1);
  const [clientSearch, setClientSearch] = useState('');
  const [selectedClient, setSelectedClient] = useState<Client | null>(null);
  // حالات تنظيم وتكبير مساحة السلة (خصم الخدمة القابل للطي + البرومو كود)
  const [expandedDiscountCartIds, setExpandedDiscountCartIds] = useState<Record<string, boolean>>({});
  const [showPromoCodeInput, setShowPromoCodeInput] = useState(false);

  // صلاحية ونافذة تعديل اسم ورقم هاتف العميل المحدد في الفاتورة فقط (دون كشف باقي العملاء)
  const canEditSelectedClientBasic = !isSubscriptionBlocked && (
    AuthService.canDo('pos_edit_client_basic', currentUser) ||
    AuthService.canDo('manage_clients', currentUser)
  );
  const [showEditClientBasicModal, setShowEditClientBasicModal] = useState(false);
  const [editClientBasicForm, setEditClientBasicForm] = useState<{ name: string; phone: string }>({ name: '', phone: '' });
  const [editClientBasicError, setEditClientBasicError] = useState('');
  const [isSavingEditClientBasic, setIsSavingEditClientBasic] = useState(false);

  const handleOpenEditClientBasic = () => {
    if (!selectedClient || !canEditSelectedClientBasic) return;
    setEditClientBasicForm({
      name: selectedClient.name || '',
      phone: selectedClient.phone || ''
    });
    setEditClientBasicError('');
    setShowEditClientBasicModal(true);
  };

  const handleSaveEditClientBasic = async () => {
    if (!selectedClient || !canEditSelectedClientBasic) return;
    const cleanName = editClientBasicForm.name.trim();
    const cleanPhone = editClientBasicForm.phone.trim();
    if (!cleanName) {
      setEditClientBasicError('يرجى إدخال اسم العميل');
      return;
    }
    if (!cleanPhone || cleanPhone.replace(/\D/g, '').length < 7) {
      setEditClientBasicError('يرجى إدخال رقم هاتف صحيح');
      return;
    }
    const normalizedPhone = cleanPhone.replace(/\D/g, '');
    const pool = (allSalonClients && allSalonClients.length > 0) ? allSalonClients : clients;
    const duplicate = (pool || []).find(
      c => c.id !== selectedClient.id && (c.phone || '').replace(/\D/g, '') === normalizedPhone
    );
    if (duplicate) {
      setEditClientBasicError('رقم الهاتف مسجّل بالفعل لعميل آخر في الصالون');
      return;
    }

    setIsSavingEditClientBasic(true);
    setEditClientBasicError('');
    try {
      const updatedClient: Client = {
        ...selectedClient,
        name: cleanName,
        phone: cleanPhone
      };
      setSelectedClient(updatedClient);
      setClients((clients || []).map(cl => cl.id === updatedClient.id ? updatedClient : cl));
      await DB.saveClient(updatedClient, settings.salonId);
      setShowEditClientBasicModal(false);
    } catch (err: any) {
      console.error('Error saving client basic info from POS:', err);
      setEditClientBasicError('تعذر حفظ التعديل، يرجى المحاولة مرة أخرى');
    } finally {
      setIsSavingEditClientBasic(false);
    }
  };
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const [showAddClientModal, setShowAddClientModal] = useState(false);

  const [showDailyReportModal, setShowDailyReportModal] = useState(false);
  const [newClientForm, setNewClientForm] = useState<{
    name: string;
    phone: string;
    referredByPhone: string;
    dobDay: string;
    dobMonth: string;
    clientType: 'citizen' | 'foreigner';
  }>({ name: '', phone: '', referredByPhone: '', dobDay: '', dobMonth: '', clientType: 'citizen' });

  const matchedSalonClientInPOS = useMemo(() => {
    const clean = (newClientForm.phone || '').trim().replace(/\D/g, '');
    if (!clean || clean.length < 7) return null;
    const pool = (allSalonClients && allSalonClients.length > 0) ? allSalonClients : clients;
    return pool.find(c => (c.phone || '').trim().replace(/\D/g, '') === clean) || null;
  }, [newClientForm.phone, allSalonClients, clients]);

  useEffect(() => {
    if (matchedSalonClientInPOS && (!newClientForm.name || newClientForm.name.trim() === '')) {
      const dobParts = (matchedSalonClientInPOS.dob || '').split('-');
      setNewClientForm(prev => ({
        ...prev,
        name: matchedSalonClientInPOS.name || prev.name,
        clientType: matchedSalonClientInPOS.clientType || prev.clientType,
        referredByPhone: matchedSalonClientInPOS.referredByPhone || prev.referredByPhone,
        dobMonth: dobParts[0] || prev.dobMonth,
        dobDay: dobParts[1] || prev.dobDay
      }));
    }
  }, [matchedSalonClientInPOS]);


  // نافذة استعلام أسعار الخدمات (معاينة فقط دون إضافة للفاتورة)
  const [showPriceCheckModal, setShowPriceCheckModal] = useState(false);
  const [priceCheckSearch, setPriceCheckSearch] = useState('');
  const [priceCheckCategory, setPriceCheckCategory] = useState('all');
  const [priceCheckType, setPriceCheckType] = useState<'service' | 'product' | 'all'>('service');
  const priceCheckInputRef = useRef<HTMLInputElement>(null);
  const itemsGridRef = useRef<HTMLDivElement>(null);

  // نافذة تفضيلات العميل (الحلاقة والضيافة)
  const [showPreferencesModal, setShowPreferencesModal] = useState(false);
  const [prefForm, setPrefForm] = useState<ClientPreferences>({
    shavingMethod: 'machine',
    sugarLevel: 'one_spoon',
    waterTemperature: 'cold'
  });
  const [savePrefSuccess, setSavePrefSuccess] = useState(false);

  // Core Cart & Pricing State
  const [discount, setDiscount] = useState<{type: 'percentage'|'fixed', value: number}>({ type: 'fixed', value: 0 });
  const [advanceDeduction, setAdvanceDeduction] = useState(0);
  const [activeAdvancePayments, setActiveAdvancePayments] = useState<AdvancePayment[]>([]);
  const [activeBookingId, setActiveBookingId] = useState<string | undefined>(undefined);
  const [activeQueueNumber, setActiveQueueNumber] = useState<number | null>(null);
  const [isSendingInvoiceWhatsApp, setIsSendingInvoiceWhatsApp] = useState(false);

  // Promo Code State
  const [promoCodeInput, setPromoCodeInput] = useState('');
  const [appliedPromo, setAppliedPromo] = useState<PromoCode | null>(null);
  const [promoDiscountAmount, setPromoDiscountAmount] = useState(0);
  const [promoError, setPromoError] = useState<string | null>(null);

  // In-cart custom price editing state
  const [editingCartId, setEditingCartId] = useState<string | null>(null);
  const [customPriceInput, setCustomPriceInput] = useState<number | ''>('');

  // Tips and Received Amount in Payment Modal
  const [receivedAmount, setReceivedAmount] = useState<number | ''>('');
  const [tipEmployeeId, setTipEmployeeId] = useState<string>('');
  const [hasCashTip, setHasCashTip] = useState<boolean>(false);
  const [cashTipAmount, setCashTipAmount] = useState<number | ''>('');
  const [tipSplits, setTipSplits] = useState<Record<string, { selected: boolean; amount: string }>>({});
  const [extraTipEmployeeIds, setExtraTipEmployeeIds] = useState<string[]>([]);
  const [isSubmittingPayment, setIsSubmittingPayment] = useState(false);
  const isSubmittingPaymentRef = useRef(false);
  const lastCheckoutTimestampRef = useRef(0);
  const currentCheckoutInvoiceIdRef = useRef<string | null>(null);

  // Payment & Receipt Modals State
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [paymentType, setPaymentType] = useState<'single' | 'split'>('single');
  const [singleTreasury, setSingleTreasury] = useState(settings.treasuries.find(t => !t.isMain)?.id || settings.treasuries[0]?.id || '');
  const [splitAmounts, setSplitAmounts] = useState<Record<string, number>>({});
  const [showReceiptModal, setShowReceiptModal] = useState(false);
  const [receiptLangOverride, setReceiptLangOverride] = useState<'ar' | 'en' | null>(null);
  const effectiveReceiptLang: 'ar' | 'en' = receiptLangOverride || settings.invoiceLanguage || 'ar';
  const [completedInvoice, setCompletedInvoice] = useState<Invoice | null>(null);
  const [editingInvoice, setEditingInvoice] = useState<Invoice | null>(null);
  const [mobilePrintNotice, setMobilePrintNotice] = useState<string | null>(null);

  // Deferred & Partial Payment State (الفواتير الآجلة والسداد الجزئي)
  const [paymentMode, setPaymentMode] = useState<'full' | 'partial' | 'deferred'>('full');
  const [partialPaidAmount, setPartialPaidAmount] = useState<number | ''>('');
  const [deferredDueDate, setDeferredDueDate] = useState<string>('');
  const [deferredNotes, setDeferredNotes] = useState<string>('');

  // Before & After Photos for Invoice (Max 500 KB)
  const [beforePhotoUrl, setBeforePhotoUrl] = useState('');
  const [afterPhotoUrl, setAfterPhotoUrl] = useState('');

  // Remedy / Warranty Fix on Salon Expense (0.00 SAR)
  const [isRemedyInvoice, setIsRemedyInvoice] = useState(false);
  const [remedyReason, setRemedyReason] = useState('إصلاح مجاني بناءً على ضمان الصالون');

  // Wasel / Complimentary Free Services (0.00 SAR)
  const [isWaselInvoice, setIsWaselInvoice] = useState(false);
  const [waselReason, setWaselReason] = useState('');
  const [waselRecipientName, setWaselRecipientName] = useState('');
  const [showWaselModal, setShowWaselModal] = useState(false);

  // Fast Quick Expense Modal State (تسجيل مصروف سريع من نقطة البيع)
  const [showQuickExpenseModal, setShowQuickExpenseModal] = useState(false);
  const [quickExpenseAmount, setQuickExpenseAmount] = useState<number | ''>('');
  const [quickExpenseCategory, setQuickExpenseCategory] = useState<string>('');
  const [quickExpenseDescription, setQuickExpenseDescription] = useState<string>('');
  const [quickExpenseTreasury, setQuickExpenseTreasury] = useState<string>('');
  const [quickExpenseDate, setQuickExpenseDate] = useState<string>('');
  const [quickExpensePrint, setQuickExpensePrint] = useState<boolean>(true);
  const [quickExpenseError, setQuickExpenseError] = useState<string>('');
  const [isSubmittingQuickExpense, setIsSubmittingQuickExpense] = useState<boolean>(false);

  const availableExpenseCategories = useMemo(() => {
    const list = settings.expenseCategories && settings.expenseCategories.length > 0
      ? settings.expenseCategories
      : ['نثريات وضيافة', 'مشتريات وبوفيه', 'صيانة ومعدات', 'أدوات ومستهلكات', 'إيجار وفواتير', 'رواتب ومكافآت', 'أخرى'];
    return Array.from(new Set(list));
  }, [settings.expenseCategories]);

  const availableExpenseTreasuries = useMemo(() => {
    if (settings.treasuries && settings.treasuries.length > 0) {
      return settings.treasuries;
    }
    return [
      { id: 'cash', name: 'درج الكاش (الخزينة النقدية)', isMain: false },
      { id: 'main', name: 'الخزينة الرئيسية', isMain: true }
    ];
  }, [settings.treasuries]);

  const handleOpenQuickExpenseModal = () => {
    const initialDay = shiftData?.isOpen && shiftData.date 
      ? shiftData.date 
      : (shiftDate || new Date().toISOString().split('T')[0]);
    const defaultTreasury = settings.treasuries?.find(t => !t.isMain)?.id 
      || settings.treasuries?.[0]?.id 
      || 'cash';
    
    setQuickExpenseAmount('');
    setQuickExpenseDescription('');
    setQuickExpenseCategory(availableExpenseCategories[0] || 'نثريات وضيافة');
    setQuickExpenseTreasury(defaultTreasury);
    setQuickExpenseDate(initialDay);
    setQuickExpensePrint(true);
    setQuickExpenseError('');
    setShowQuickExpenseModal(true);
  };

  const handleSaveQuickExpense = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const amt = Number(quickExpenseAmount);
    if (isNaN(amt) || amt <= 0) {
      setQuickExpenseError('الرجاء إدخال مبلغ صحيح أكبر من الصفر');
      return;
    }
    if (!quickExpenseDescription.trim()) {
      setQuickExpenseError('الرجاء إدخال بيان وتفاصيل المصروف');
      return;
    }
    if (!quickExpenseCategory) {
      setQuickExpenseError('الرجاء اختيار بند المصروف');
      return;
    }
    if (!quickExpenseTreasury) {
      setQuickExpenseError('الرجاء اختيار الخزينة المسحوب منها');
      return;
    }
    if (!shiftData?.isOpen) {
      setQuickExpenseError('⛔ لا يمكن تسجيل مصروفات والوردية مغلقة! يرجى فتح الوردية أولاً.');
      return;
    }

    setIsSubmittingQuickExpense(true);
    setQuickExpenseError('');

    try {
      const effectiveDay = quickExpenseDate || (shiftData?.isOpen && shiftData.date ? shiftData.date : getTodayLocalDateStr());
      const tDate = `${effectiveDay}T${getCurrentLocalTimeStr()}`;
      const nowIso = new Date().toISOString();
      const isMatchingCurrentShift = Boolean(shiftData?.isOpen && shiftData.date === effectiveDay);
      const assignedShiftDate = isMatchingCurrentShift ? shiftData.date : effectiveDay;
      const assignedShiftId = isMatchingCurrentShift ? ((shiftData as any)?.shiftId || (shiftData as any)?.id) : undefined;
      const assignedShiftCode = isMatchingCurrentShift ? (shiftData as any)?.shiftCode : undefined;

      const newTrx: Transaction = {
        id: 'EXP-' + Math.random().toString(36).substr(2, 9).toUpperCase(),
        salonId: settings.salonId,
        branchId: activeBranchId,
        branchCode: branches?.find(b => b.id === activeBranchId)?.code,
        date: tDate,
        createdAt: nowIso,
        type: 'out',
        amount: amt,
        category: 'expense',
        expenseCategory: quickExpenseCategory,
        description: quickExpenseDescription.trim(),
        treasury: quickExpenseTreasury,
        treasuryId: quickExpenseTreasury,
        shiftDate: assignedShiftDate,
        shiftId: assignedShiftId,
        shiftCode: assignedShiftCode,
        createdBy: currentUser?.name || currentUser?.username || 'الكاشير',
        createdByName: currentUser?.name || currentUser?.username || 'الكاشير',
        userName: currentUser?.name || currentUser?.username || 'الكاشير',
        createdById: currentUser?.id,
        userId: currentUser?.id
      } as any;

      // حفظ المصروف في قاعدة البيانات مع التحقق الصارم من نجاح الحفظ قبل الطباعة
      const saved = await DB.saveTransaction(newTrx, settings.salonId);
      if (!saved) {
        setQuickExpenseError('⛔ تعذر حفظ المصروف على السيرفر (تحقق من اتصال الإنترنت). لم يتم تسجيل المصروف أو طباعة الإيصال، يرجى المحاولة مرة أخرى.');
        return;
      }

      // تحديث مصفوفة المعاملات محلياً بعد تأكيد الحفظ الفعلي
      if (setTransactions) {
        setTransactions((prev: any) => [newTrx, ...(prev || []).filter((t: any) => t.id !== newTrx.id)]);
      }

      // طباعة إيصال الصرف الحراري عند تفعيل خيار الطباعة
      if (quickExpensePrint) {
        const treasuryName = availableExpenseTreasuries.find(t => t.id === quickExpenseTreasury)?.name || quickExpenseTreasury;
        const expDateStr = tDate.includes('T') ? tDate.replace('T', ' ').substring(0, 19) : tDate;
        try {
          printThermalFinancialVoucher(settings, {
            voucherType: 'expense',
            voucherNumber: newTrx.id,
            date: expDateStr,
            expenseCategory: quickExpenseCategory,
            amount: amt,
            treasuryName: treasuryName,
            note: quickExpenseDescription.trim(),
            issuedBy: currentUser?.name || currentUser?.username || 'الكاشير',
            shiftDate: assignedShiftDate
          });
        } catch (printErr) {
          console.warn('Thermal expense voucher print error:', printErr);
        }
      }

      setShowQuickExpenseModal(false);
      setQuickExpenseAmount('');
      setQuickExpenseDescription('');
    } catch (err: any) {
      console.error('Error saving quick expense:', err);
      setQuickExpenseError('حدث خطأ أثناء حفظ المصروف: ' + (err?.message || err));
    } finally {
      setIsSubmittingQuickExpense(false);
    }
  };

  // Fast Attendance & Timesheet Modal State
  const [showAttendanceModal, setShowAttendanceModal] = useState(false);

  // Fast Shift Schedule Modal State
  const [showScheduleModal, setShowScheduleModal] = useState(false);
  const [scheduleEffectiveDate, setScheduleEffectiveDate] = useState(effectiveIsShiftOpen ? effectiveShiftDate : new Date().toISOString().split('T')[0]);
  const [employeeSchedules, setEmployeeSchedules] = useState<Record<string, { checkIn: string, checkOut: string }>>({});
  const [bulkCheckIn, setBulkCheckIn] = useState('09:00');
  const [bulkCheckOut, setBulkCheckOut] = useState('18:00');

  const activeEmployees = useMemo(() => {
    return (employees || []).filter(e => !e.isBlacklisted);
  }, [employees]);

  const treasuryBalances = useMemo(() => {
    const map: Record<string, number> = {};
    (transactions || []).forEach(t => {
      if (!t.treasury) return;
      if (t.type === 'in') {
        map[t.treasury] = (map[t.treasury] || 0) + Number(t.amount || 0);
      } else if (t.type === 'out') {
        map[t.treasury] = (map[t.treasury] || 0) - Number(t.amount || 0);
      }
    });
    return map;
  }, [transactions]);

  // Actions Menu State (زر قائمة إجراءات على يمين صندوق البحث)
  const [isActionsMenuOpen, setIsActionsMenuOpen] = useState(false);
  const actionsMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (actionsMenuRef.current && !actionsMenuRef.current.contains(event.target as Node)) {
        setIsActionsMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // 1. Advance Modal State & Handlers (شاشة إضافة السلفة العادية)
  const [showAdvanceModal, setShowAdvanceModal] = useState(false);
  const [advanceEmpId, setAdvanceEmpId] = useState('');
  const [advanceAmount, setAdvanceAmount] = useState<number | ''>('');
  const [advanceDate, setAdvanceDate] = useState('');
  const [advanceTreasuryId, setAdvanceTreasuryId] = useState('');
  const [advanceNote, setAdvanceNote] = useState('');
  const [isSavingAdvance, setIsSavingAdvance] = useState(false);

  const handleOpenAdvanceModal = (targetEmpId?: string) => {
    if (!AuthService.canDo('hr_manage_advances', currentUser)) {
      alert('عذراً، ليس لديك صلاحية صرف وإدارة السلف النقدية (hr_manage_advances).');
      return;
    }
    const defaultEmp = targetEmpId || activeEmployees[0]?.id || '';
    const initialDay = shiftData?.isOpen && shiftData.date 
      ? shiftData.date 
      : (shiftDate || new Date().toISOString().split('T')[0]);
    const defaultTreasury = settings.treasuries?.find(t => !t.isMain)?.id 
      || settings.treasuries?.[0]?.id 
      || 'cash';

    setAdvanceEmpId(defaultEmp);
    setAdvanceAmount('');
    setAdvanceDate(initialDay);
    setAdvanceTreasuryId(defaultTreasury);
    setAdvanceNote('سلفة نقدية على حساب الراتب');
    setIsSavingAdvance(false);
    setShowAdvanceModal(true);
  };

  const handleSaveAdvance = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!AuthService.canDo('hr_manage_advances', currentUser)) {
      alert('عذراً، ليس لديك صلاحية صرف وإدارة السلف النقدية (hr_manage_advances).');
      return;
    }
    if (!advanceEmpId) {
      alert('الرجاء اختيار الموظف المستفيد');
      return;
    }
    const amt = Number(advanceAmount);
    if (isNaN(amt) || amt <= 0) {
      alert('الرجاء إدخال مبلغ صحيح للسلفة');
      return;
    }
    if (!advanceTreasuryId) {
      alert('الرجاء اختيار الخزينة المنصرف منها المبلغ');
      return;
    }

    const targetEmp = employees.find(emp => emp.id === advanceEmpId);
    if (!targetEmp) {
      alert('الموظف غير موجود');
      return;
    }

    if (!shiftData?.isOpen) {
      alert('⛔ لا يمكن إصدار سلفة أو خروج أي مبالغ والوردية مغلقة! يرجى فتح الوردية أولاً.');
      return;
    }

    try {
      setIsSavingAdvance(true);
      const treasuryName = settings.treasuries?.find(t => t.id === advanceTreasuryId)?.name || 'الخزينة الرئيسية';
      const branchCodeToUse = settings.branches?.find(b => b.id === activeBranchId)?.code || (targetEmp as any).branchCode || 'BR-01';
      const formattedTime = new Date().toLocaleTimeString('ar-SA', { hour: '2-digit', minute: '2-digit' });
      const fullDateTime = `${advanceDate} ${formattedTime}`;

      const now = new Date();
      const hours = String(now.getHours()).padStart(2, '0');
      const minutes = String(now.getMinutes()).padStart(2, '0');
      const seconds = String(now.getSeconds()).padStart(2, '0');
      const currentTimeStr = `${hours}:${minutes}:${seconds}`;

      const todayDateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const effectiveAdvDate = advanceDate || todayDateStr;

      // 1. إنشاء قيد مالي في الخزينة
      const trxId = 'TRX-ADV-' + Math.random().toString(36).substring(2, 9);
      const newTrx: Transaction = {
        id: trxId,
        date: `${effectiveAdvDate}T${currentTimeStr}`,
        shiftDate: shiftData?.isOpen ? shiftData.date : undefined,
        shiftId: shiftData?.isOpen ? ((shiftData as any).shiftId || (shiftData as any).id) : undefined,
        shiftCode: shiftData?.isOpen ? ((shiftData as any).shiftCode || (shiftData as any).shift_code) : undefined,
        type: 'out',
        amount: amt,
        category: 'hr_advance',
        description: `سلفة نقدية للموظف (${targetEmp.name}) - ${advanceNote || 'سلفة على حساب الراتب'}`,
        treasury: advanceTreasuryId,
        salonId: (targetEmp as any).salonId || settings.salonId,
        branchId: targetEmp.branchId || activeBranchId,
        branchCode: branchCodeToUse,
        createdBy: currentUser?.name || currentUser?.username || 'الكاشير',
        userName: currentUser?.name || currentUser?.username || 'الكاشير',
        userId: currentUser?.id,
        employeeId: targetEmp.id,
        employeeName: targetEmp.name
      } as any;

      if (setTransactions) {
        setTransactions(prev => [newTrx, ...(prev || [])]);
      }
      await DB.saveTransaction(newTrx, settings.salonId);

      // 2. تسجيل السلفة في السجل المالي للموظف
      const newRecord: EmployeeFinancialRecord = {
        id: 'FIN-' + Math.random().toString(36).substring(2, 9),
        date: advanceDate,
        type: 'advance',
        amount: amt,
        treasuryId: advanceTreasuryId,
        note: advanceNote || 'سلفة نقدية على حساب الراتب'
      };

      const updatedEmp: Employee = {
        ...targetEmp,
        financialRecords: [...(targetEmp.financialRecords || []), newRecord]
      };

      if (setEmployees) {
        setEmployees(employees.map(emp => emp.id === targetEmp.id ? updatedEmp : emp));
      }
      await DB.saveEmployee(updatedEmp, settings.salonId);

      // 3. طباعة إيصال السلفة 80mm
      const voucherNumber = `ADV-${Math.floor(100000 + Math.random() * 900000)}`;
      printThermalFinancialVoucher(settings, {
        voucherType: 'advance',
        voucherNumber,
        date: fullDateTime,
        employeeName: targetEmp.name,
        employeeCode: targetEmp.fingerprintCode || targetEmp.id,
        employeeRole: targetEmp.role,
        amount: amt,
        treasuryName,
        note: advanceNote || 'سلفة نقدية على حساب الراتب',
        issuedBy: currentUser?.name || currentUser?.username || 'الكاشير'
      });

      // 4. إرسال واتساب إن وجد
      if (settings.whatsappEnabled !== false && settings.whatsappSettings?.sendAdvanceToEmployee) {
        EvolutionApiService.sendAdvanceWhatsApp(settings, targetEmp, {
          amount: amt,
          date: advanceDate,
          treasuryName,
          note: advanceNote
        }, targetEmp.branchId || activeBranchId).catch(err => console.error('Advance WhatsApp send error:', err));
      }

      setShowAdvanceModal(false);
      alert(`تم تسجيل وصرف السلفة للموظف (${targetEmp.name}) بمبلغ ${amt.toFixed(2)} ${settings.currency} بنجاح وطباعة السند.`);
    } catch (err: any) {
      console.error('Error saving advance:', err);
      alert('حدث خطأ أثناء تسجيل السلفة: ' + (err?.message || err));
    } finally {
      setIsSavingAdvance(false);
    }
  };

  // 2. Leave Modal State & Handlers (إضافة إجازة)
  const [showLeaveModal, setShowLeaveModal] = useState(false);
  const [leaveEmpId, setLeaveEmpId] = useState('');
  const [leaveStartDate, setLeaveStartDate] = useState('');
  const [leaveEndDate, setLeaveEndDate] = useState('');
  const [leaveType, setLeaveType] = useState<'paid' | 'unpaid' | 'quarter_day' | 'half_day'>('paid');
  const [leaveReason, setLeaveReason] = useState('إجازة اعتيادية سنوية');
  const [isSavingLeave, setIsSavingLeave] = useState(false);

  const leaveDaysCount = useMemo(() => {
    if (!leaveStartDate || !leaveEndDate) return 1;
    const s = new Date(leaveStartDate);
    const e = new Date(leaveEndDate);
    if (isNaN(s.getTime()) || isNaN(e.getTime())) return 1;
    const diff = Math.round((e.getTime() - s.getTime()) / (1000 * 3600 * 24));
    return Math.max(1, diff + 1);
  }, [leaveStartDate, leaveEndDate]);

  const handleOpenLeaveModal = (targetEmpId?: string) => {
    if (!AuthService.canDo('hr_manage_leaves', currentUser)) {
      alert('عذراً، ليس لديك صلاحية تسجيل الإجازات (hr_manage_leaves).');
      return;
    }
    const today = shiftData?.isOpen && shiftData.date ? shiftData.date : new Date().toISOString().split('T')[0];
    setLeaveEmpId(targetEmpId || activeEmployees[0]?.id || '');
    setLeaveStartDate(today);
    setLeaveEndDate(today);
    setLeaveType('paid');
    setLeaveReason('إجازة اعتيادية سنوية');
    setIsSavingLeave(false);
    setShowLeaveModal(true);
  };

  const handleSaveLeave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!AuthService.canDo('hr_manage_leaves', currentUser)) {
      alert('عذراً، ليس لديك صلاحية تسجيل الإجازات (hr_manage_leaves).');
      return;
    }
    if (!leaveEmpId) {
      alert('الرجاء اختيار الموظف');
      return;
    }
    if (!leaveStartDate || !leaveEndDate) {
      alert('الرجاء تحديد تاريخ بداية ونهاية الإجازة');
      return;
    }
    if (leaveStartDate > leaveEndDate) {
      alert('تاريخ نهاية الإجازة لا يمكن أن يكون قبل تاريخ البداية');
      return;
    }

    const targetEmp = employees.find(emp => emp.id === leaveEmpId);
    if (!targetEmp) {
      alert('الموظف غير موجود');
      return;
    }

    try {
      setIsSavingLeave(true);
      const defaultLeaveLabel = leaveType === 'paid'
        ? 'إجازة اعتيادية مدفوعة الأجر'
        : leaveType === 'quarter_day'
          ? 'إجازة ربع يوم'
          : leaveType === 'half_day'
            ? 'إجازة نصف يوم'
            : 'إجازة بدون أجر';
      const newLeaveRecord: EmployeeLeaveRecord = {
        id: 'LEV-' + Math.random().toString(36).substring(2, 9).toUpperCase(),
        startDate: leaveStartDate,
        endDate: leaveEndDate,
        type: leaveType,
        daysCount: leaveDaysCount,
        reason: leaveReason.trim() || defaultLeaveLabel,
        note: leaveReason.trim() || defaultLeaveLabel,
        createdAt: new Date().toISOString(),
        approvedBy: currentUser?.name || currentUser?.username || 'الكاشير'
      };

      const updatedEmp: Employee = {
        ...targetEmp,
        leaveRecords: [...(targetEmp.leaveRecords || []), newLeaveRecord]
      };

      if (setEmployees) {
        setEmployees(employees.map(emp => emp.id === targetEmp.id ? updatedEmp : emp));
      }
      await DB.saveEmployee(updatedEmp, settings.salonId);

      setShowLeaveModal(false);
      alert(`تم تسجيل إجازة الموظف (${targetEmp.name}) لمدة ${leaveDaysCount} يوم بنجاح.`);
    } catch (err: any) {
      console.error('Error saving leave:', err);
      alert('حدث خطأ أثناء تسجيل الإجازة: ' + (err?.message || err));
    } finally {
      setIsSavingLeave(false);
    }
  };

  // 3. Penalty / Deduction Modal State & Handlers (خصم / جزاء)
  const [showPenaltyModal, setShowPenaltyModal] = useState(false);
  const [penaltyEmpId, setPenaltyEmpId] = useState('');
  const [penaltyType, setPenaltyType] = useState<'penalty_cash' | 'penalty_days'>('penalty_cash');
  const [penaltyAmount, setPenaltyAmount] = useState<number | ''>('');
  const [penaltyDays, setPenaltyDays] = useState<number>(1);
  const [penaltyDate, setPenaltyDate] = useState('');
  const [penaltyNote, setPenaltyNote] = useState('خصم أو جزاء إداري');
  const [isSavingPenalty, setIsSavingPenalty] = useState(false);

  const handleOpenPenaltyModal = (targetEmpId?: string) => {
    if (!AuthService.canDo('hr_manage_penalties', currentUser)) {
      alert('عذراً، ليس لديك صلاحية تسجيل الخصومات والجزاءات (hr_manage_penalties).');
      return;
    }
    const today = shiftData?.isOpen && shiftData.date ? shiftData.date : new Date().toISOString().split('T')[0];
    setPenaltyEmpId(targetEmpId || activeEmployees[0]?.id || '');
    setPenaltyType('penalty_cash');
    setPenaltyAmount('');
    setPenaltyDays(1);
    setPenaltyDate(today);
    setPenaltyNote('خصم أو جزاء إداري');
    setIsSavingPenalty(false);
    setShowPenaltyModal(true);
  };

  const handleSavePenalty = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!AuthService.canDo('hr_manage_penalties', currentUser)) {
      alert('عذراً، ليس لديك صلاحية تسجيل الخصومات والجزاءات (hr_manage_penalties).');
      return;
    }
    if (!penaltyEmpId) {
      alert('الرجاء اختيار الموظف');
      return;
    }

    const amt = Number(penaltyAmount);
    if (penaltyType === 'penalty_cash' && (isNaN(amt) || amt <= 0)) {
      alert('الرجاء إدخال مبلغ الخصم بشكل صحيح');
      return;
    }
    if (penaltyType === 'penalty_days' && (isNaN(penaltyDays) || penaltyDays <= 0)) {
      alert('الرجاء إدخال عدد أيام الخصم');
      return;
    }

    const targetEmp = employees.find(emp => emp.id === penaltyEmpId);
    if (!targetEmp) {
      alert('الموظف غير موجود');
      return;
    }

    try {
      setIsSavingPenalty(true);
      const formattedTime = new Date().toLocaleTimeString('ar-SA', { hour: '2-digit', minute: '2-digit' });
      const fullDateTime = `${penaltyDate} ${formattedTime}`;

      const newRecord: EmployeeFinancialRecord = {
        id: 'FIN-' + Math.random().toString(36).substring(2, 9),
        date: penaltyDate,
        type: penaltyType,
        amount: penaltyType === 'penalty_cash' ? amt : undefined,
        days: penaltyType === 'penalty_days' ? penaltyDays : undefined,
        note: penaltyNote || 'خصم أو جزاء إداري'
      };

      const updatedEmp: Employee = {
        ...targetEmp,
        financialRecords: [...(targetEmp.financialRecords || []), newRecord]
      };

      if (setEmployees) {
        setEmployees(employees.map(emp => emp.id === targetEmp.id ? updatedEmp : emp));
      }
      await DB.saveEmployee(updatedEmp, settings.salonId);

      // Print 80mm thermal voucher
      const voucherNumber = `PEN-${Math.floor(100000 + Math.random() * 900000)}`;
      printThermalFinancialVoucher(settings, {
        voucherType: 'penalty',
        voucherNumber,
        date: fullDateTime,
        employeeName: targetEmp.name,
        employeeCode: targetEmp.fingerprintCode || targetEmp.id,
        employeeRole: targetEmp.role,
        amount: penaltyType === 'penalty_cash' ? amt : undefined,
        days: penaltyType === 'penalty_days' ? penaltyDays : undefined,
        note: penaltyNote || 'خصم وجزاء إداري مسجل على الموظف',
        issuedBy: currentUser?.name || currentUser?.username || 'الكاشير'
      });

      setShowPenaltyModal(false);
      alert(`تم تسجيل الخصم للموظف (${targetEmp.name}) بنجاح وطباعة السند.`);
    } catch (err: any) {
      console.error('Error saving penalty:', err);
      alert('حدث خطأ أثناء تسجيل الخصم: ' + (err?.message || err));
    } finally {
      setIsSavingPenalty(false);
    }
  };

  // 4. Bonus / Reward Modal State & Handlers (مكافأة)
  const [showBonusModal, setShowBonusModal] = useState(false);
  const [bonusEmpId, setBonusEmpId] = useState('');
  const [bonusAmount, setBonusAmount] = useState<number | ''>('');
  const [bonusDate, setBonusDate] = useState('');
  const [bonusNote, setBonusNote] = useState('مكافأة أداء وحافز تميز');
  const [isSavingBonus, setIsSavingBonus] = useState(false);

  const handleOpenBonusModal = (targetEmpId?: string) => {
    if (!AuthService.canDo('hr_manage_bonuses', currentUser)) {
      alert('عذراً، ليس لديك صلاحية تسجيل المكافآت والحوافز (hr_manage_bonuses).');
      return;
    }
    const today = shiftData?.isOpen && shiftData.date ? shiftData.date : new Date().toISOString().split('T')[0];
    setBonusEmpId(targetEmpId || activeEmployees[0]?.id || '');
    setBonusAmount('');
    setBonusDate(today);
    setBonusNote('مكافأة أداء وحافز تميز');
    setIsSavingBonus(false);
    setShowBonusModal(true);
  };

  const handleSaveBonus = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!AuthService.canDo('hr_manage_bonuses', currentUser)) {
      alert('عذراً، ليس لديك صلاحية تسجيل المكافآت والحوافز (hr_manage_bonuses).');
      return;
    }
    if (!bonusEmpId) {
      alert('الرجاء اختيار الموظف');
      return;
    }

    const amt = Number(bonusAmount);
    if (isNaN(amt) || amt <= 0) {
      alert('الرجاء إدخال مبلغ المكافأة بشكل صحيح');
      return;
    }

    const targetEmp = employees.find(emp => emp.id === bonusEmpId);
    if (!targetEmp) {
      alert('الموظف غير موجود');
      return;
    }

    try {
      setIsSavingBonus(true);
      const formattedTime = new Date().toLocaleTimeString('ar-SA', { hour: '2-digit', minute: '2-digit' });
      const fullDateTime = `${bonusDate} ${formattedTime}`;

      const newRecord: EmployeeFinancialRecord = {
        id: 'FIN-' + Math.random().toString(36).substring(2, 9),
        date: bonusDate,
        type: 'bonus',
        amount: amt,
        note: bonusNote || 'مكافأة أداء وحافز تميز'
      };

      const updatedEmp: Employee = {
        ...targetEmp,
        financialRecords: [...(targetEmp.financialRecords || []), newRecord]
      };

      if (setEmployees) {
        setEmployees(employees.map(emp => emp.id === targetEmp.id ? updatedEmp : emp));
      }
      await DB.saveEmployee(updatedEmp, settings.salonId);

      // Print 80mm thermal voucher
      const voucherNumber = `BON-${Math.floor(100000 + Math.random() * 900000)}`;
      printThermalFinancialVoucher(settings, {
        voucherType: 'bonus',
        voucherNumber,
        date: fullDateTime,
        employeeName: targetEmp.name,
        employeeCode: targetEmp.fingerprintCode || targetEmp.id,
        employeeRole: targetEmp.role,
        amount: amt,
        note: bonusNote || 'مكافأة أداء وحافز تميز',
        issuedBy: currentUser?.name || currentUser?.username || 'الكاشير'
      });

      setShowBonusModal(false);
      alert(`تم تسجيل المكافأة للموظف (${targetEmp.name}) بمبلغ ${amt.toFixed(2)} ${settings.currency} بنجاح وطباعة السند.`);
    } catch (err: any) {
      console.error('Error saving bonus:', err);
      alert('حدث خطأ أثناء تسجيل المكافأة: ' + (err?.message || err));
    } finally {
      setIsSavingBonus(false);
    }
  };

  // Held / Suspended Invoices Management (نظام الفواتير المعلقة والمفتوحة)
  const [heldInvoices, setHeldInvoices] = useState<HeldInvoice[]>(() => {
    try {
      const saved = localStorage.getItem('smartcut_held_invoices');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [showHeldInvoicesModal, setShowHeldInvoicesModal] = useState(false);
  const [activeHeldInvoiceId, setActiveHeldInvoiceId] = useState<string | null>(null);

  const handleOpenPreferencesModal = () => {
    if (!selectedClient) return;
    setPrefForm(selectedClient.preferences || {
      shavingMethod: 'machine',
      sugarLevel: 'one_spoon',
      waterTemperature: 'cold'
    });
    setSavePrefSuccess(false);
    setShowPreferencesModal(true);
  };

  const handleSavePreferencesInPOS = async () => {
    if (!selectedClient) return;

    const updatedClient: Client = {
      ...selectedClient,
      preferences: prefForm
    };

    setSelectedClient(updatedClient);
    if (setClients) {
      setClients(clients.map(c => c.id === updatedClient.id ? updatedClient : c));
    }

    try {
      await DB.saveClient(updatedClient);
      const saved = localStorage.getItem('smartcut_clients');
      if (saved) {
        const list: Client[] = JSON.parse(saved);
        const updatedList = list.map(c => c.id === updatedClient.id ? updatedClient : c);
        localStorage.setItem('smartcut_clients', JSON.stringify(updatedList));
      }
    } catch (e) {
      console.warn('Failed to save client preferences from POS:', e);
    }

    setSavePrefSuccess(true);
    setTimeout(() => {
      setSavePrefSuccess(false);
      setShowPreferencesModal(false);
    }, 900);
  };

  // العميل المرشِّح المستنتج من رقم الهاتف المدخل في نافذة إضافة عميل جديد
  const referrerClientInModal = useMemo(() => {
    const rawRef = (newClientForm.referredByPhone || '').trim();
    if (!rawRef) return null;
    const digitsRef = rawRef.replace(/\D/g, '');
    if (digitsRef.length < 3) return null;

    return (clients || []).find(c => {
      const p = (c.phone || '').replace(/\D/g, '');
      if (!p) return false;
      if (p === digitsRef) return true;
      if (digitsRef.length >= 7 && (p.endsWith(digitsRef) || digitsRef.endsWith(p))) return true;
      return false;
    }) || null;
  }, [newClientForm.referredByPhone, clients]);

  // تصفية عملاء الصالون الحالي فقط (بما يشمل كافة فروعه دون أي صالونات أخرى)
  const currentSalonId = settings?.salonId;
  const currentSalonClients = useMemo(() => {
    const pool = (allSalonClients && allSalonClients.length > 0) ? allSalonClients : (clients || []);
    return pool.filter(c => !c.salonId || !currentSalonId || c.salonId === currentSalonId);
  }, [allSalonClients, clients, currentSalonId]);

  // قائمة الاقتراحات والإكمال التلقائي لأرقام وأسماء العملاء مع كتابة كل رقم
  const phoneSuggestions = useMemo(() => {
    const rawQuery = clientSearch.trim();
    if (!rawQuery) return [];

    const digitsQuery = rawQuery.replace(/\D/g, '');
    const textQuery = rawQuery.toLowerCase();

    return currentSalonClients.filter(client => {
      const phoneDigits = (client.phone || '').replace(/\D/g, '');
      // البحث ببادئة الرقم (مثال: كتابة 0 تظهر كل ما يبدأ بـ 0، ثم 01 تظهر ما يبدأ بـ 01 وهكذا)
      const isPrefixMatch = digitsQuery.length > 0 && phoneDigits.startsWith(digitsQuery);
      // أو احتواء الرقم
      const isPhoneContains = digitsQuery.length >= 2 && phoneDigits.includes(digitsQuery);
      // أو البحث بالاسم
      const isNameMatch = client.name && client.name.toLowerCase().includes(textQuery);

      return isPrefixMatch || isPhoneContains || isNameMatch;
    }).sort((a, b) => {
      const phoneA = (a.phone || '').replace(/\D/g, '');
      const phoneB = (b.phone || '').replace(/\D/g, '');
      if (digitsQuery.length > 0) {
        const aStarts = phoneA.startsWith(digitsQuery);
        const bStarts = phoneB.startsWith(digitsQuery);
        if (aStarts && !bStarts) return -1;
        if (!aStarts && bStarts) return 1;
      }
      return (a.name || '').localeCompare(b.name || '', 'ar');
    }).slice(0, 10);
  }, [clientSearch, currentSalonClients]);

  // إغلاق قائمة الاقتراحات عند النقر خارج حقل البحث
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target as Node)) {
        setShowSuggestions(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // التركيز التلقائي وإغلاق نافذة استعلام الأسعار بزر Esc
  useEffect(() => {
    if (showPriceCheckModal) {
      const timer = setTimeout(() => {
        priceCheckInputRef.current?.focus();
      }, 50);
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          setShowPriceCheckModal(false);
        }
      };
      window.addEventListener('keydown', handleKeyDown);
      return () => {
        clearTimeout(timer);
        window.removeEventListener('keydown', handleKeyDown);
      };
    }
  }, [showPriceCheckModal]);

  // إغلاق نافذة إيصال الفاتورة بزر Esc وبدء فاتورة جديدة فوراً
  useEffect(() => {
    if (showReceiptModal) {
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          handleCloseReceiptModal();
        }
      };
      window.addEventListener('keydown', handleKeyDown);
      return () => window.removeEventListener('keydown', handleKeyDown);
    }
  }, [showReceiptModal]);

  const handleSelectClient = (client: Client) => {
    let clientToSelect = client;
    if (activeBranchId) {
      const isAlreadyIn = isClientInBranch(client, activeBranchId, branches);
      if (!isAlreadyIn) {
        const existingBranchIds = Array.isArray(client.branchIds)
          ? [...client.branchIds]
          : Array.isArray(client.preferences?.visitedBranchIds)
            ? [...client.preferences.visitedBranchIds]
            : [];
        const originalBranchId = client.branchId || client.branchCode;
        if (originalBranchId && !existingBranchIds.includes(originalBranchId)) {
          existingBranchIds.push(originalBranchId);
        }
        if (!existingBranchIds.includes(activeBranchId)) {
          existingBranchIds.push(activeBranchId);
        }
        clientToSelect = {
          ...client,
          branchIds: existingBranchIds,
          preferences: {
            ...(client.preferences || {}),
            visitedBranchIds: existingBranchIds,
          }
        };
        // حفظ التحديث فوراً في قاعدة البيانات دون تكرار أي سجل
        DB.saveClient(clientToSelect).catch(err => console.error('Error auto-linking client to branch:', err));
        if (setClients) {
          setClients((prev: Client[]) => {
            const exists = prev.some(c => c.id === clientToSelect.id);
            if (exists) {
              return prev.map(c => c.id === clientToSelect.id ? clientToSelect : c);
            } else {
              return [clientToSelect, ...prev];
            }
          });
        }
      }
    }
    setSelectedClient(clientToSelect);
    setClientSearch('');
    setShowSuggestions(false);
    setHighlightedIndex(-1);
  };

  // Permissions
  const canApplyDiscount = AuthService.canDo('pos_discount', currentUser);
  const canEditItemPrice = AuthService.canDo('pos_custom_price', currentUser);
  const canVoidCart = AuthService.canDo('pos_void', currentUser);
  const canViewClientFinancials = AuthService.canDo('view_reports', currentUser) || currentUser?.role === 'admin' || currentUser?.role === 'owner' || currentUser?.role === 'supervisor' || currentUser?.role === 'programmer';



  useEffect(() => {
    try {
      localStorage.setItem('smartcut_held_invoices', JSON.stringify(heldInvoices));
    } catch (e) {
      console.warn('Failed to persist held invoices:', e);
    }
  }, [heldInvoices]);

  // مزامنة لحظية للفواتير المعلقة مع السحابة وقاعدة البيانات عبر الشبكة المحلية (LAN SSE)
  useEffect(() => {
    let isMounted = true;
    let lastKnownCount = -1;

    const playHeldChime = () => {
      try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(587.33, ctx.currentTime); // D5
          osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.15); // A5
          gain.gain.setValueAtTime(0.15, ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.35);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start();
          osc.stop(ctx.currentTime + 0.35);
        }
      } catch {}
    };

    const fetchHeld = async () => {
      try {
        const cloudHeld = await DB.fetchHeldInvoices(settings.salonId);
        if (isMounted && Array.isArray(cloudHeld)) {
          setHeldInvoices(cloudHeld);
          try {
            localStorage.setItem('smartcut_held_invoices', JSON.stringify(cloudHeld));
          } catch {}
          if (lastKnownCount >= 0 && cloudHeld.length > lastKnownCount) {
            playHeldChime();
          }
          lastKnownCount = cloudHeld.length;
        }
      } catch (err) {
        console.warn('Held invoices sync error:', err);
      }
    };

    fetchHeld();

    // 1. استماع لحظي عبر WebSockets للشبكة المحلية (LAN) بين جميع الأجهزة المتصلة
    const unsubHeld = RealtimeSync.subscribe(['held_invoices'], (event) => {
      if (event.action === 'delete') {
        const deletedId = event.id || event.filters?.id || event.data?.id;
        const deletedIds: string[] = (event as any).ids || (deletedId ? [deletedId] : []);
        if (deletedIds.length > 0) {
          setHeldInvoices(prev => {
            const next = prev.filter(h => !deletedIds.includes(h.id) && (!h.queueTicketId || !deletedIds.includes(h.queueTicketId)));
            try {
              localStorage.setItem('smartcut_held_invoices', JSON.stringify(next));
            } catch {}
            return next;
          });
        }
        if (deletedId && (activeBookingId === deletedId || initialHeldInvoice?.id === deletedId || activeHeldInvoiceId === deletedId)) {
          alert('تنبيه: تم سداد أو إلغاء هذه الفاتورة المعلقة للتو من جهاز كاشير آخر لتفادي تكرار المحاسبة.');
          clearBooking();
        }
      }
      fetchHeld();
    });

    // 2. استماع لحظي عبر BroadcastChannel بين التبويبات لنفس المتصفح
    let bc: BroadcastChannel | null = null;
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      bc = new BroadcastChannel(`smartcut_held_${settings.salonId || 'default'}`);
      bc.onmessage = (event) => {
        if (event.data?.type === 'HELD_INVOICES_UPDATED') {
          fetchHeld();
        }
      };
    }

    // فحص دوري متزن كل 25 ثانية كشبكة أمان عند نشاط التبويب
    const interval = setInterval(() => {
      if (!document.hidden) {
        fetchHeld();
      }
    }, 25000);

    return () => {
      isMounted = false;
      unsubHeld();
      clearInterval(interval);
      if (bc) {
        try { bc.close(); } catch {}
      }
    };
  }, [settings.salonId, activeBookingId, initialHeldInvoice]);

  const handleOpenScheduleModal = () => {
    const initialMap: Record<string, { checkIn: string, checkOut: string }> = {};
    employees.forEach(emp => {
      initialMap[emp.id] = {
        checkIn: emp.checkInTime || '09:00',
        checkOut: emp.checkOutTime || '18:00'
      };
    });
    setEmployeeSchedules(initialMap);
    setScheduleEffectiveDate(effectiveIsShiftOpen ? effectiveShiftDate : new Date().toISOString().split('T')[0]);
    setShowScheduleModal(true);
  };

  const handleApplyBulkSchedule = () => {
    const updatedMap: Record<string, { checkIn: string, checkOut: string }> = {};
    employees.forEach(emp => {
      updatedMap[emp.id] = { checkIn: bulkCheckIn, checkOut: bulkCheckOut };
    });
    setEmployeeSchedules(updatedMap);
  };

  const handleSaveShiftSchedules = () => {
    if (!setEmployees) return;
    
    const updatedEmployees = employees.map(emp => {
      const schedule = employeeSchedules[emp.id];
      if (!schedule) return emp;

      const isChanged = schedule.checkIn !== emp.checkInTime || schedule.checkOut !== emp.checkOutTime;
      if (!isChanged) return emp;

      const entry = {
        id: 'SCH-' + Math.random().toString(36).substr(2, 9),
        date: scheduleEffectiveDate,
        previousCheckInTime: emp.checkInTime || '09:00',
        previousCheckOutTime: emp.checkOutTime || '18:00',
        checkInTime: schedule.checkIn,
        checkOutTime: schedule.checkOut,
        weeklyDaysOff: emp.weeklyDaysOff || ['Friday'],
        reason: 'تعديل سريع من نقطة البيع (POS)',
        updatedBy: 'نقطة البيع (POS)'
      };

      return {
        ...emp,
        checkInTime: schedule.checkIn,
        checkOutTime: schedule.checkOut,
        shiftScheduleHistory: [...(emp.shiftScheduleHistory || []), entry]
      };
    });

    setEmployees(updatedEmployees);
    setShowScheduleModal(false);
    alert(`تم تحديث وتوثيق مواعيد دوام الموظفين بنجاح وسريانها من تاريخ ${scheduleEffectiveDate}`);
  };



  // تعليق الفاتورة الحالية يدوياً (Hold Current Bill)
  const handleHoldCurrentInvoice = () => {
    if (cart.length === 0) {
      alert('لا توجد عناصر في الفاتورة الحالية لتعليقها.');
      return;
    }
    const heldId = activeHeldInvoiceId || ('HOLD-' + Math.random().toString(36).substr(2, 6).toUpperCase());
    const newHeld: HeldInvoice = {
      id: heldId,
      salonId: settings.salonId,
      heldAt: new Date().toISOString(),
      timeStr: new Date().toLocaleTimeString('ar-SA', { hour: '2-digit', minute: '2-digit' }),
      client: selectedClient,
      clientSearch,
      cart: cart.map(normalizeCartItem),
      discount,
      advanceDeduction: Number(advanceDeduction) || 0,
      advancePayments: activeAdvancePayments,
      bookingId: activeBookingId,
      isRemedyInvoice,
      remedyReason,
      isWaselInvoice,
      waselReason,
      waselRecipientName,
      beforePhotoUrl,
      afterPhotoUrl,
      queueNumber: activeQueueNumber || undefined,
      isOpen: false,
      openedBy: undefined
    };
    setHeldInvoices(prev => [newHeld, ...prev.filter(h => h.id !== heldId)]);
    DB.saveHeldInvoice(newHeld).catch(e => console.warn('Failed to save held invoice:', e));
    // تفريغ الفاتورة النشطة
    setCart([]);
    setSelectedClient(null);
    setClientSearch('');
    setDiscount({ type: 'fixed', value: 0 });
    setAdvanceDeduction(0);
    setActiveAdvancePayments([]);
    setActiveBookingId(undefined);
    setActiveQueueNumber(null);
    setIsRemedyInvoice(false);
    setIsWaselInvoice(false);
    setWaselReason('');
    setWaselRecipientName('');
    setBeforePhotoUrl('');
    setAfterPhotoUrl('');
    setActiveHeldInvoiceId(null);
    try {
      localStorage.removeItem('smartcut_pos_active_draft');
    } catch {}
    if (onClearInitial) onClearInitial();
  };

  // إعادة ضبط شاشة نقطة البيع وبدء فاتورة جديدة فوراً مع تحميل جميع الخدمات دون أي تأخير
  const resetToNewInvoice = (options?: { holdCurrentCart?: boolean }) => {
    // 1. إذا طلب تعليق الفاتورة الحالية وكانت السلة تحتوي عناصر (ولا نكون في وضع تعديل فاتورة قائمة)
    if (options?.holdCurrentCart && cart.length > 0 && !editingInvoice) {
      const heldId = activeHeldInvoiceId || ('HOLD-' + Math.random().toString(36).substr(2, 6).toUpperCase());
      const newHeld: HeldInvoice = {
        id: heldId,
        salonId: settings.salonId,
        heldAt: new Date().toISOString(),
        timeStr: new Date().toLocaleTimeString('ar-SA', { hour: '2-digit', minute: '2-digit' }),
        client: selectedClient,
        clientSearch,
        cart: cart.map(normalizeCartItem),
        discount,
        advanceDeduction: Number(advanceDeduction) || 0,
        advancePayments: activeAdvancePayments,
        bookingId: activeBookingId,
        isRemedyInvoice,
        remedyReason,
        isWaselInvoice,
        waselReason,
        waselRecipientName,
        beforePhotoUrl,
        afterPhotoUrl,
        queueNumber: activeQueueNumber || undefined,
        isOpen: false,
        openedBy: undefined
      };
      setHeldInvoices(prev => [newHeld, ...prev.filter(h => h.id !== heldId)]);
      // حفظ في الخلفية دون تعطيل الواجهة أو إيقاف استجابتها
      setTimeout(() => {
        DB.saveHeldInvoice(newHeld).catch(e => console.warn('Failed to save held invoice:', e));
      }, 0);
    }

    // 2. تصفير فوري لجميع حقول الفاتورة والعميل والسلة وإنهاء وضع التعديل
    setCart([]);
    setBulkBarberId('');
    setSelectedClient(null);
    setClientSearch('');
    setDiscount({ type: 'fixed', value: 0 });
    setAdvanceDeduction(0);
    setActiveAdvancePayments([]);
    setActiveBookingId(undefined);
    setActiveQueueNumber(null);
    setIsRemedyInvoice(false);
    setIsWaselInvoice(false);
    setWaselReason('');
    setWaselRecipientName('');
    setBeforePhotoUrl('');
    setAfterPhotoUrl('');
    setActiveHeldInvoiceId(null);
    setEditingInvoice(null);
    setSplitAmounts({});
    setAppliedPromo(null);
    setPromoDiscountAmount(0);
    setPromoError(null);
    setShowReceiptModal(false);
    setCompletedInvoice(null);
    setShowPaymentModal(false);

    // 3. إعادة ضبط فلاتر الخدمات فوراً على (الخدمات + الكل + بدون بحث) لنزول كافة الخدمات لحظياً
    setItemTypeFilter('service');
    setSelectedCategory('all');
    setSearchQuery('');
    setSelectedPriceTier(1);

    // 4. حذف المسودة المؤقتة فوراً
    try {
      localStorage.removeItem('smartcut_pos_active_draft');
    } catch {}

    if (onClearInitial) {
      onClearInitial();
    }

    // 5. التمرير للأعلى فوراً في شبكة الخدمات
    if (itemsGridRef.current) {
      itemsGridRef.current.scrollTop = 0;
    }
  };

  // بدء فاتورة جديدة (New Invoice) مع تعليق الفاتورة السابقة إن وجدت
  const handleNewInvoice = () => {
    resetToNewInvoice({ holdCurrentCart: true });
  };

  // استكمال الفاتورة المعلقة (Resume Held Bill)
  const handleResumeHeldInvoice = (held: HeldInvoice) => {
    if (cart.length > 0 && activeHeldInvoiceId !== held.id) {
      // تعليق الفاتورة الحالية أولاً وحفظها في قاعدة البيانات
      const curHeldId = activeHeldInvoiceId || ('HOLD-' + Math.random().toString(36).substr(2, 6).toUpperCase());
      const activeAsHeld: HeldInvoice = {
        id: curHeldId,
        salonId: settings.salonId,
        heldAt: new Date().toISOString(),
        timeStr: new Date().toLocaleTimeString('ar-SA', { hour: '2-digit', minute: '2-digit' }),
        client: selectedClient,
        clientSearch,
        cart: cart.map(normalizeCartItem),
        discount,
        advanceDeduction: Number(advanceDeduction) || 0,
        advancePayments: activeAdvancePayments,
        bookingId: activeBookingId,
        isRemedyInvoice,
        remedyReason,
        isWaselInvoice,
        waselReason,
        waselRecipientName,
        beforePhotoUrl,
        afterPhotoUrl,
        queueNumber: activeQueueNumber || undefined,
        isOpen: false,
        openedBy: undefined
      };
      setHeldInvoices(prev => [activeAsHeld, ...prev.filter(h => h.id !== curHeldId && h.id !== held.id)]);
      DB.saveHeldInvoice(activeAsHeld).catch(e => console.warn('Failed to save held invoice:', e));
    }

    // تعيين الفاتورة كنشطة دون حذفها من قاعدة البيانات
    setActiveHeldInvoiceId(held.id);
    const updatedHeld: HeldInvoice = {
      ...held,
      isOpen: true,
      openedBy: currentUser?.name || 'الكاشير'
    };
    setHeldInvoices(prev => prev.map(h => h.id === held.id ? updatedHeld : h));
    DB.saveHeldInvoice(updatedHeld).catch(e => console.warn('Failed to update held invoice status:', e));

    const normalizedCart = (held.cart || []).map(normalizeCartItem);
    setCart(normalizedCart);
    setSelectedClient(held.client || null);
    setClientSearch(held.clientSearch || (held.client ? held.client.name : ''));
    setDiscount(held.discount || { type: 'fixed', value: 0 });
    setAdvanceDeduction(Number(held.advanceDeduction) || 0);
    setActiveAdvancePayments(held.advancePayments || []);
    setActiveBookingId(held.bookingId || undefined);
    if (held.queueNumber) setActiveQueueNumber(held.queueNumber);
    setIsRemedyInvoice(held.isRemedyInvoice || false);
    setRemedyReason(held.remedyReason || '');
    setIsWaselInvoice(held.isWaselInvoice || false);
    setWaselReason(held.waselReason || '');
    setWaselRecipientName(held.waselRecipientName || '');
    setBeforePhotoUrl(held.beforePhotoUrl || '');
    setAfterPhotoUrl(held.afterPhotoUrl || '');
    setShowHeldInvoicesModal(false);
  };

  // حذف / إلغاء فاتورة معلقة
  const handleDeleteHeldInvoice = (heldId: string) => {
    if (window.confirm('هل أنت متأكد من رغبتك في حذف / إلغاء هذه الفاتورة المعلقة؟')) {
      setHeldInvoices(prev => {
        const next = prev.filter(h => h.id !== heldId);
        try {
          localStorage.setItem('smartcut_held_invoices', JSON.stringify(next));
        } catch {}
        return next;
      });
      DB.removeHeldInvoice(heldId).catch(e => console.warn('Failed to remove held invoice:', e));
    }
  };

  // Client Tier & Cross-Branch Total Spend Calculation
  const clientTotalSpend = useMemo(() => {
    if (!selectedClient) return 0;
    return calculateClientTotalSpend(selectedClient, invoices, settings.tierSettings?.periodMonths || 0);
  }, [selectedClient, invoices, settings.tierSettings]);

  const clientTier = useMemo(() => {
    if (!selectedClient) return null;
    return getClientTier(selectedClient, invoices, settings.tierSettings);
  }, [selectedClient, invoices, settings.tierSettings]);

  const clientTierProgression = useMemo(() => {
    if (!selectedClient || !clientTier) return null;
    return getNextClientTier(clientTier, clientTotalSpend, settings.tierSettings);
  }, [selectedClient, clientTier, clientTotalSpend, settings.tierSettings]);

  // Automatically apply Tier discount when client is identified, or reset unearned discount
  useEffect(() => {
    if (!appliedPromo) {
      if (selectedClient) {
        const tier = getClientTier(selectedClient, invoices, settings.tierSettings);
        if (tier && tier.discountPercentage > 0) {
          setDiscount({ type: 'percentage', value: tier.discountPercentage });
        } else {
          // Reset automatic percentage discount if current client's tier has 0% discount
          setDiscount(prev => (prev.type === 'percentage' ? { type: 'fixed', value: 0 } : prev));
        }
      } else {
        // Reset automatic percentage discount when client is cleared
        setDiscount(prev => (prev.type === 'percentage' ? { type: 'fixed', value: 0 } : prev));
      }
    }
  }, [selectedClient, invoices, settings.tierSettings, appliedPromo]);

  // Handle Apply Promo Code
  const handleApplyPromoCode = () => {
    setPromoError(null);
    const clean = promoCodeInput.trim().toUpperCase();
    if (!clean) return;

    // يجب اختيار عميل قبل تطبيق كود الخصم للتحقق من الاستخدام المسبق
    if (!selectedClient) {
      setPromoError('يرجى اختيار العميل أولاً قبل تطبيق كود الخصم');
      return;
    }

    const found = promoCodes.find(p => p.code?.toUpperCase() === clean);
    if (!found) {
      setPromoError('كود الخصم غير موجود');
      return;
    }

    if (!found.isActive) {
      setPromoError('هذا الكود غير فعال حالياً');
      return;
    }

    const today = new Date().toISOString().split('T')[0];
    if (found.endDate < today) {
      setPromoError('انتهت صلاحية هذا الكود');
      return;
    }
    if (found.startDate > today) {
      setPromoError('لم تبدأ فترة سريان هذا الكود بعد');
      return;
    }

    if (found.maxUsesTotal && found.usesCount >= found.maxUsesTotal) {
      setPromoError('تم استنفاذ الحد الأقصى لاستخدامات هذا الكود');
      return;
    }

    // التحقق من أن العميل لم يستخدم هذا الكود من قبل (بالـ clientId أولاً، ثم بالهاتف كاحتياط)
    const alreadyUsedById = promoCodeUsages?.some(u =>
      u.promoCodeId === found.id && u.clientId === selectedClient.id
    );
    const alreadyUsedByPhone = !alreadyUsedById && selectedClient.phone
      ? promoCodeUsages?.some(u =>
          u.code?.toUpperCase() === clean &&
          u.clientPhone?.replace(/\D/g, '') === selectedClient.phone?.replace(/\D/g, '')
        )
      : false;

    if (alreadyUsedById || alreadyUsedByPhone) {
      setPromoError('كود مستخدم من قبل');
      return;
    }

    // Calculate discount
    let promoDisc = 0;
    if (found.discountType === 'percentage') {
      promoDisc = subtotal * (found.discountValue / 100);
      if (found.maxDiscountAmount && promoDisc > found.maxDiscountAmount) {
        promoDisc = found.maxDiscountAmount;
      }
    } else {
      promoDisc = Math.min(subtotal, found.discountValue);
    }

    setAppliedPromo(found);
    setPromoDiscountAmount(promoDisc);
    setPromoCodeInput('');
    // إلغاء أي خصم يدوي مسبق نهائياً عند استخدام برومو كود
    setDiscount({ type: 'fixed', value: 0 });
  };

  const handleRemovePromo = () => {
    setAppliedPromo(null);
    setPromoDiscountAmount(0);
    setPromoError(null);
    if (selectedClient) {
      const tier = getClientTier(selectedClient, invoices, settings.tierSettings);
      if (tier && tier.discountPercentage > 0) {
        setDiscount({ type: 'percentage', value: tier.discountPercentage });
      } else {
        setDiscount({ type: 'fixed', value: 0 });
      }
    } else {
      setDiscount({ type: 'fixed', value: 0 });
    }
  };

  // In-cart custom price update
  const handleSaveCustomPrice = (cartId: string) => {
    if (customPriceInput === '' || Number(customPriceInput) < 0) {
      setEditingCartId(null);
      return;
    }
    const newPrice = Number(customPriceInput);
    setCart(cart.map(c => {
      if (c.cartId === cartId) {
        return {
          ...c,
          price: newPrice,
          item: {
            ...c.item,
            price: newPrice,
            displayPrice: newPrice
          }
        };
      }
      return c;
    }));
    setEditingCartId(null);
  };



  const hasLineDiscounts = cart.some(c => (Number(c.discount || c.item?.discount) || 0) > 0);
  const hasOverallDiscount = !hasLineDiscounts && (Number(discount.value) || 0) > 0;

  const subtotal = cart.reduce((sum, c) => sum + (getCartItemPrice(c) * (Number(c.quantity) || 1)), 0);
  const manualDiscountAmount = (appliedPromo || hasLineDiscounts)
    ? 0 
    : (discount.type === 'percentage' ? subtotal * ((Number(discount.value) || 0) / 100) : (Number(discount.value) || 0));
  const discountAmount = manualDiscountAmount + promoDiscountAmount;
  const totalInclusive = Math.max(0, subtotal - discountAmount);
  const baseTotal = settings.vatEnabled ? totalInclusive / (1 + settings.vatRate / 100) : totalInclusive;
  const vatAmount = settings.vatEnabled ? totalInclusive - baseTotal : 0;
  const totalBeforeAdvance = totalInclusive;
  const rawFinalTotal = Math.max(0, totalBeforeAdvance - (Number(advanceDeduction) || 0));
  const finalTotal = (isRemedyInvoice || isWaselInvoice) ? 0 : rawFinalTotal;

  // فحص إلزام تسجيل موظف لكل خدمة مضافة في الفاتورة في نقطة البيع
  const hasUnassignedServices = useMemo(() => {
    if (!settings.requireEmployeeForServices) return false;
    return cart.some(c => (c.type === 'service' || !c.type) && (!c.employeeId || c.employeeId === 'any' || c.employeeId.trim() === ''));
  }, [cart, settings.requireEmployeeForServices]);

  const unassignedServicesCount = useMemo(() => {
    if (!settings.requireEmployeeForServices) return 0;
    return cart.filter(c => (c.type === 'service' || !c.type) && (!c.employeeId || c.employeeId === 'any' || c.employeeId.trim() === '')).length;
  }, [cart, settings.requireEmployeeForServices]);

  // Tips & Change Calculation
  const isCashPayment = singleTreasury === 'cash' || singleTreasury.includes('cash');
  const receivedNum = Number(receivedAmount) || 0;
  const rawCashExcess = isCashPayment && receivedNum > finalTotal ? Math.max(0, Number((receivedNum - finalTotal).toFixed(2))) : 0;
  const effectiveCashTip = isCashPayment && hasCashTip && rawCashExcess > 0
    ? Math.min(rawCashExcess, Math.max(0, Number(cashTipAmount) || 0))
    : 0;
  const changeDue = isCashPayment ? Math.max(0, Number((rawCashExcess - effectiveCashTip).toFixed(2))) : 0;
  const calculatedTip = isCashPayment
    ? effectiveCashTip
    : (receivedNum > finalTotal ? Number((receivedNum - finalTotal).toFixed(2)) : 0);

  // Unique employees who performed services/items in the current cart
  const invoiceServiceEmployees = useMemo(() => {
    const seen = new Set<string>();
    const list: Employee[] = [];
    cart.forEach(c => {
      if (c.employeeId && c.employeeId !== 'any' && !seen.has(c.employeeId)) {
        const emp = employees.find(e => e.id === c.employeeId);
        if (emp) {
          seen.add(emp.id);
          list.push(emp);
        }
      }
    });
    return list;
  }, [cart, employees]);

  // All candidate tip recipients: Salon + Invoice Staff + any manually added extra staff
  const tipCandidateRecipients = useMemo(() => {
    const list: { id: string; name: string; isSalon?: boolean; isInvoiceStaff?: boolean }[] = [
      { id: 'unspecified', name: 'المحل (إيراد عام)', isSalon: true }
    ];
    const addedIds = new Set<string>(['unspecified']);
    invoiceServiceEmployees.forEach(emp => {
      if (!addedIds.has(emp.id)) {
        addedIds.add(emp.id);
        list.push({ id: emp.id, name: emp.name, isInvoiceStaff: true });
      }
    });
    extraTipEmployeeIds.forEach(empId => {
      if (!addedIds.has(empId)) {
        const emp = employees.find(e => e.id === empId);
        if (emp) {
          addedIds.add(emp.id);
          list.push({ id: emp.id, name: emp.name, isInvoiceStaff: false });
        }
      }
    });
    return list;
  }, [invoiceServiceEmployees, extraTipEmployeeIds, employees]);

  // Distribute tip evenly across selected recipients (handling rounding cents accurately)
  const distributeTipEvenly = (totalAmt: number, baseSplits?: Record<string, { selected: boolean; amount: string }>) => {
    const source = baseSplits || tipSplits;
    let selectedIds = tipCandidateRecipients
      .filter(r => source[r.id]?.selected)
      .map(r => r.id);

    if (selectedIds.length === 0) {
      selectedIds = invoiceServiceEmployees.length > 0
        ? invoiceServiceEmployees.map(e => e.id)
        : ['unspecified'];
    }

    const count = selectedIds.length;
    const baseShare = Math.floor((totalAmt / count) * 100) / 100;
    const remainder = Number((totalAmt - baseShare * count).toFixed(2));
    const next: Record<string, { selected: boolean; amount: string }> = { ...source };
    tipCandidateRecipients.forEach(r => {
      if (!selectedIds.includes(r.id)) {
        next[r.id] = { selected: false, amount: '' };
      }
    });
    selectedIds.forEach((id, idx) => {
      const share = idx === 0 ? Number((baseShare + remainder).toFixed(2)) : baseShare;
      next[id] = { selected: true, amount: share > 0 ? share.toFixed(2) : '' };
    });
    setTipSplits(next);
  };

  // Auto-initialize or sync single-recipient tip amount whenever calculatedTip changes
  useEffect(() => {
    if (calculatedTip <= 0) return;
    setTipSplits(prev => {
      const selectedIds = Object.keys(prev).filter(id => prev[id]?.selected);
      if (selectedIds.length === 0) {
        const defaultIds = invoiceServiceEmployees.length > 0
          ? invoiceServiceEmployees.map(e => e.id)
          : ['unspecified'];
        const count = defaultIds.length;
        const baseShare = Math.floor((calculatedTip / count) * 100) / 100;
        const remainder = Number((calculatedTip - baseShare * count).toFixed(2));
        const next: Record<string, { selected: boolean; amount: string }> = {};
        defaultIds.forEach((id, idx) => {
          const share = idx === 0 ? Number((baseShare + remainder).toFixed(2)) : baseShare;
          next[id] = { selected: true, amount: share.toFixed(2) };
        });
        return next;
      }
      if (selectedIds.length === 1) {
        const onlyId = selectedIds[0];
        const currentAmt = Number(prev[onlyId]?.amount) || 0;
        if (Math.abs(currentAmt - calculatedTip) > 0.005) {
          return {
            ...prev,
            [onlyId]: { selected: true, amount: calculatedTip.toFixed(2) }
          };
        }
      }
      return prev;
    });
  }, [calculatedTip, invoiceServiceEmployees]);

  // Compute finalized tip allocations list & totals
  const tipAllocatedList = useMemo(() => {
    if (calculatedTip <= 0) return [] as { employeeId: string; employeeName: string; amount: number }[];
    return tipCandidateRecipients
      .filter(r => tipSplits[r.id]?.selected && (Number(tipSplits[r.id]?.amount) || 0) > 0)
      .map(r => ({
        employeeId: r.id,
        employeeName: r.name,
        amount: Number((Number(tipSplits[r.id]?.amount) || 0).toFixed(2))
      }));
  }, [calculatedTip, tipCandidateRecipients, tipSplits]);

  const tipAllocatedTotal = useMemo(() => {
    return Number(tipAllocatedList.reduce((sum, a) => sum + a.amount, 0).toFixed(2));
  }, [tipAllocatedList]);

  const tipRemainingToAllocate = Number((calculatedTip - tipAllocatedTotal).toFixed(2));

  const handleInvoicePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>, type: 'before' | 'after') => {
    const file = e.target.files?.[0];
    if (!file) return;

    // ضغط صورة العميل قبل / بعد بجودة واضحة وحجم فائق الصغر (30-65 KB)
    const compressed = await compressClientBeforeAfterPhoto(file);
    if (compressed.error) {
      alert(compressed.error);
      return;
    }

    const branchIdToUse = activeBranchId || settings.branchId;
    const invTempId = 'pos_' + (selectedClient?.id || Math.random().toString(36).substr(2, 7));
    const oldUrl = type === 'before' ? beforePhotoUrl : afterPhotoUrl;

    const uploadRes = await DB.uploadClientPhoto(
      compressed.blob,
      invTempId,
      type,
      settings.salonId,
      branchIdToUse,
      oldUrl
    );

    if (uploadRes.error) {
      alert(uploadRes.error);
      return;
    }

    if (uploadRes.url) {
      if (type === 'before') {
        setBeforePhotoUrl(uploadRes.url);
      } else {
        setAfterPhotoUrl(uploadRes.url);
      }
    }
  };

  const handleConfirmPayment = async (shouldPrint: boolean = false) => {
    // 1. قفل متزامن فوري لمنع أي نقرات مزدوجة أو متزامنة مهما كانت السرعة أو بطء الجهاز
    const now = Date.now();
    if (isSubmittingPaymentRef.current || isSubmittingPayment || (now - lastCheckoutTimestampRef.current < 3500)) {
      console.warn('⚠️ محاولة سداد مكررة تم حجبها فورياً لحماية الفواتير والخزينة من الازدواجية');
      return;
    }

    if (isSubscriptionBlocked) {
      alert('الحساب موقوف أو انتهت فترة الاشتراك. النظام يعمل الآن بوضع الاطلاع فقط (Read-Only) ولا يمكن إنشاء أو سداد فواتير جديدة.');
      return;
    }
    if (hasUnassignedServices) {
      alert(`عذراً، تنص سياسة الصالون على إلزام تحديد الموظف المنفذ لجميع الخدمات المضافة قبل السداد (يوجد ${unassignedServicesCount} خدمة بدون موظف).`);
      setShowPaymentModal(false);
      return;
    }

    // فحص وقائي فوري لمنع سداد نفس الحجز أكثر من مرة
    const targetBookingId = activeBookingId || initialBooking?.id;
    if (targetBookingId) {
      const alreadyPaid = invoices.some(inv => inv.bookingId === targetBookingId);
      if (alreadyPaid) {
        alert('تنبيه: تم سداد هذا الحجز بالفعل عبر فاتورة أخرى لتفادي ازدواجية المحاسبة.');
        setShowPaymentModal(false);
        clearBooking();
        return;
      }
    }

    isSubmittingPaymentRef.current = true;
    lastCheckoutTimestampRef.current = now;
    setIsSubmittingPayment(true);
    try {
      if (isWaselInvoice) {
        if (!waselRecipientName.trim()) {
          alert('يرجى كتابة اسم الشخص الذي حصل على خدمات مجانية (واصل)');
          setShowWaselModal(true);
          setIsSubmittingPayment(false);
          return;
        }
        if (!waselReason.trim()) {
          alert('يرجى كتابة ملاحظة وسبب تقديم الفاتورة مجاناً (واصل)');
          setShowWaselModal(true);
          setIsSubmittingPayment(false);
          return;
        }
      }

      let splits: { amount: number, treasuryId: string }[] = [];
      const cashbackUsed = (isRemedyInvoice || isWaselInvoice) ? 0 : (splitAmounts['cashback'] || 0);
      const remainingTotal = finalTotal - cashbackUsed;
    
    // التحقق من متطلبات الفاتورة الآجلة أو السداد الجزئي
    if (paymentMode === 'deferred' || paymentMode === 'partial') {
      const clientName = selectedClient ? selectedClient.name : clientSearch?.trim();
      if (!clientName || clientName === 'عميل نقدي') {
        alert('تنبيه: الفواتير الآجلة والسداد الجزئي يتطلبان تحديد اسم العميل لمتابعة الذمة والمطالبات بدقة.');
        setIsSubmittingPayment(false);
        return;
      }
    }

    let actualPaid = finalTotal;
    let actualRemaining = 0;
    let invoiceStatus: Invoice['status'] = 'completed';

    if (paymentMode === 'deferred') {
      actualPaid = 0;
      actualRemaining = finalTotal;
      invoiceStatus = 'deferred';
      splits = [];
    } else if (paymentMode === 'partial') {
      const partialVal = Number(partialPaidAmount) || 0;
      if (partialVal <= 0 || partialVal >= finalTotal) {
        alert('المبلغ المسدد جزئياً يجب أن يكون أكبر من صفر وأقل من إجمالي الفاتورة!');
        setIsSubmittingPayment(false);
        return;
      }
      if (!singleTreasury) {
        alert('الرجاء اختيار طريقة وخزينة دفع الجزء المسدد حالياً');
        setIsSubmittingPayment(false);
        return;
      }
      actualPaid = partialVal;
      actualRemaining = Math.max(0, finalTotal - partialVal);
      invoiceStatus = 'partially_paid';
      splits = [{ amount: partialVal, treasuryId: singleTreasury }];
    } else if (isRemedyInvoice) {
      splits = [{ amount: 0, treasuryId: 'remedy_free' }];
    } else if (isWaselInvoice) {
      splits = [{ amount: 0, treasuryId: 'wasel_free' }];
    } else if (paymentType === 'single') {
      if (remainingTotal > 0 && !singleTreasury) {
        alert('الرجاء اختيار طريقة الدفع'); 
        setIsSubmittingPayment(false);
        return;
      }
      if (calculatedTip > 0) {
        if (tipAllocatedList.length === 0) {
          alert('يرجى تحديد مستحق واحد على الأقل (المحل أو أحد الموظفين) لتوزيع مبلغ البقشيش.');
          setIsSubmittingPayment(false);
          isSubmittingPaymentRef.current = false;
          return;
        }
        if (Math.abs(tipAllocatedTotal - calculatedTip) > 0.01) {
          alert(`يجب أن يساوي مجموع مبالغ توزيع البقشيش (${tipAllocatedTotal.toFixed(2)}) إجمالي مبلغ البقشيش (${calculatedTip.toFixed(2)}) بالضبط.`);
          setIsSubmittingPayment(false);
          isSubmittingPaymentRef.current = false;
          return;
        }
      }
      // Treasury receives invoice net + tip (for both cash and non-cash; instant employee payouts are deducted from cash drawer in App.tsx)
      const actualTreasuryCharged = remainingTotal + (calculatedTip > 0 ? calculatedTip : 0);
      if (actualTreasuryCharged > 0) splits.push({ amount: actualTreasuryCharged, treasuryId: singleTreasury });
      if (cashbackUsed > 0) splits.push({ amount: cashbackUsed, treasuryId: 'cashback' });
    } else {
      const totalSplit = Object.values(splitAmounts).reduce((a: number, b) => a + (Number(b) || 0), 0) as number;
      if (totalSplit < finalTotal) {
        alert('مجموع المبالغ الموزعة يجب أن يساوي أو يزيد عن المطلوب سداده!'); 
        setIsSubmittingPayment(false);
        return;
      }
      splits = Object.entries(splitAmounts).filter(([_, amt]) => Number(amt) > 0).map(([tId, amt]) => ({ amount: Number(amt), treasuryId: tId }));
    }

    const tipSummaryEmployeeId = tipAllocatedList.length === 1
      ? tipAllocatedList[0].employeeId
      : (tipAllocatedList.length > 1 ? 'split' : 'unspecified');
    const tipSummaryEmployeeName = tipAllocatedList.length === 1
      ? tipAllocatedList[0].employeeName
      : tipAllocatedList.map(a => `${a.employeeName} (${a.amount.toFixed(2)})`).join(' + ');
    const isPooledDeferredTip = (settings.tipPayoutMethod === 'pooled_deferred' || (settings as any).tip_payout_method === 'pooled_deferred' || settings.tipsDirectCashDeduction === false || (settings as any).tips_direct_cash_deduction === false);
    const tipPayoutMode = isPooledDeferredTip ? 'pooled_deferred' : 'instant_cash';

    // استخدام نفس معرف الفاتورة لعملية السداد الحالية لضمان عدم التكرار (Idempotency)
    let finalInvoiceId = editingInvoice ? editingInvoice.id : currentCheckoutInvoiceIdRef.current;
    if (!finalInvoiceId) {
      finalInvoiceId = 'INV-' + Math.random().toString(36).substr(2, 9).toUpperCase();
      currentCheckoutInvoiceIdRef.current = finalInvoiceId;
    }
    const checkoutNow = new Date();
    const chkHours = String(checkoutNow.getHours()).padStart(2, '0');
    const chkMinutes = String(checkoutNow.getMinutes()).padStart(2, '0');
    const chkSeconds = String(checkoutNow.getSeconds()).padStart(2, '0');
    const chkTimeStr = `${chkHours}:${chkMinutes}:${chkSeconds}`;
    const chkTodayStr = `${checkoutNow.getFullYear()}-${String(checkoutNow.getMonth() + 1).padStart(2, '0')}-${String(checkoutNow.getDate()).padStart(2, '0')}`;
    const effectiveBaseDate = (effectiveIsShiftOpen && effectiveShiftDate) ? effectiveShiftDate : chkTodayStr;
    const finalInvoiceDate = editingInvoice ? editingInvoice.date : `${effectiveBaseDate}T${chkTimeStr}`;

    const grossSubtotal = cart.reduce((sum, c) => {
      const p = getCartItemPrice(c);
      const rawItem = c?.item || {};
      const origPrice = Number(c?.originalPrice || rawItem?.originalPrice || (c?.discount ? p + Number(c.discount) : p));
      return sum + (origPrice * (Number(c.quantity) || 1));
    }, 0);

    const totalLineDiscounts = cart.reduce((sum, c) => {
      const p = getCartItemPrice(c);
      const rawItem = c?.item || {};
      const origPrice = Number(c?.originalPrice || rawItem?.originalPrice || (c?.discount ? p + Number(c.discount) : p));
      const explicitDisc = Number(c?.discount || rawItem?.discount || 0);
      const diff = origPrice > p ? origPrice - p : 0;
      return sum + (Math.max(explicitDisc, diff) * (Number(c.quantity) || 1));
    }, 0);

    const effectiveInvoiceDiscount = (isRemedyInvoice || isWaselInvoice)
      ? (grossSubtotal > 0 ? grossSubtotal : subtotal)
      : (discountAmount + totalLineDiscounts);
    const effectiveInvoiceSubtotal = (grossSubtotal > 0 && totalLineDiscounts > 0) ? grossSubtotal : subtotal;

    const initialInv: Invoice = {
      id: finalInvoiceId,
      salonId: settings.salonId,
      branchId: activeBranchId || (branches?.find(b => b.isMain)?.id) || settings.branchId,
      branchCode: (branches?.find(b => b.id === (activeBranchId || settings.branchId))?.code),
      cashierId: currentUser?.id || currentUser?.username || undefined,
      cashierName: currentUser?.name || currentUser?.username || undefined,
      createdBy: editingInvoice?.createdBy || currentUser?.username || currentUser?.name || undefined,
      createdById: editingInvoice?.createdById || currentUser?.id || undefined,
      updatedBy: currentUser?.username || currentUser?.name || undefined,
      updatedByName: currentUser?.name || currentUser?.username || undefined,
      updatedById: currentUser?.id || undefined,
      updatedAt: getNowLocalDateTimeStr(),
      createdAt: editingInvoice?.createdAt || (editingInvoice as any)?.created_at || getNowLocalDateTimeStr(effectiveBaseDate),
      date: finalInvoiceDate,
      clientName: isWaselInvoice && waselRecipientName.trim()
        ? (selectedClient ? `${selectedClient.name} (${waselRecipientName.trim()})` : waselRecipientName.trim())
        : (selectedClient ? selectedClient.name : (clientSearch || 'عميل نقدي')),
      clientId: selectedClient ? selectedClient.id : undefined,
      clientPhone: selectedClient ? selectedClient.phone : undefined,
      subtotal: effectiveInvoiceSubtotal,
      vatAmount: vatAmount,
      total: finalTotal, // net paid (0 if remedy or wasel)
      paid: actualPaid,
      remaining: actualRemaining,
      dueDate: (paymentMode === 'deferred' || paymentMode === 'partial') ? (deferredDueDate || undefined) : undefined,
      notes: isWaselInvoice
        ? `[فاتورة واصل - المستفيد: ${waselRecipientName.trim()} - السبب: ${waselReason.trim()}]${deferredNotes ? ' - ' + deferredNotes : ''}`
        : ((paymentMode === 'deferred' || paymentMode === 'partial') ? (deferredNotes || undefined) : undefined),
      paymentsHistory: paymentMode === 'partial' ? [{
        id: 'PMT-' + Date.now(),
        date: `${effectiveBaseDate}T${chkTimeStr}`,
        amount: actualPaid,
        paymentMethod: settings.treasuries.find(t => t.id === singleTreasury)?.name || singleTreasury || 'كاش',
        treasuryId: singleTreasury || 'cash',
        notes: 'الدفعة الأولى عند إصدار الفاتورة',
        createdBy: currentUser?.name || 'الكاشير'
      }] : [],
      discount: effectiveInvoiceDiscount,
      paymentMethod: paymentMode === 'deferred' ? 'deferred' : (splits[0]?.treasuryId || 'cash'),
      treasuryId: paymentMode === 'deferred' ? 'deferred' : (splits[0]?.treasuryId || 'main'),
      shiftId: effectiveShiftId,
      shiftCode: effectiveShiftCode,
      shiftDate: effectiveIsShiftOpen ? effectiveShiftDate : undefined,
      advanceDeduction: advanceDeduction > 0 ? advanceDeduction : undefined,
      advancePayments: activeAdvancePayments.length > 0 ? activeAdvancePayments : undefined,
      bookingId: activeBookingId || initialBooking?.id || undefined,
      cashbackUsed: cashbackUsed > 0 ? cashbackUsed : undefined,
      promoCode: appliedPromo ? appliedPromo.code : undefined,
      promoDiscount: promoDiscountAmount > 0 ? promoDiscountAmount : undefined,
      tipAmount: calculatedTip > 0 ? calculatedTip : undefined,
      tipEmployeeId: calculatedTip > 0 ? tipSummaryEmployeeId : undefined,
      tipEmployeeName: calculatedTip > 0 ? tipSummaryEmployeeName : undefined,
      tipAllocations: calculatedTip > 0 && tipAllocatedList.length > 0 ? tipAllocatedList : undefined,
      status: invoiceStatus,

      beforePhotoUrl: beforePhotoUrl || undefined,
      afterPhotoUrl: afterPhotoUrl || undefined,
      isRemedyInvoice: isRemedyInvoice || undefined,
      remedyReason: isRemedyInvoice ? remedyReason : undefined,
      isWaselInvoice: isWaselInvoice || undefined,
      waselReason: isWaselInvoice ? waselReason.trim() : undefined,
      waselRecipientName: isWaselInvoice ? waselRecipientName.trim() : undefined,

      items: cart.map(c => {
        const performer = employees.find(e => e.id === c.employeeId);
        const referrer = employees.find(e => e.id === c.referralEmployeeId);
        let refCommAmt = 0;
        const matchedService = items.find(s => s.id === c.item?.id || s.name === c.item?.name);
        const refCommType = c.item?.referralCommissionType || matchedService?.referralCommissionType || 'percentage';
        const refCommVal = c.item?.referralCommissionAmount !== undefined && c.item?.referralCommissionAmount > 0 
          ? c.item?.referralCommissionAmount 
          : (matchedService?.referralCommissionAmount || 0);

        const itemPrice = getCartItemPrice(c);
        if (refCommVal > 0 && c.referralEmployeeId) {
          if (refCommType === 'fixed') {
            refCommAmt = refCommVal;
          } else {
            refCommAmt = (refCommVal / 100) * itemPrice;
          }
        }

        // حساب عمولة التنفيذ المباشرة للموظف (سواء خدمة أو منتج)
        let execCommAmt = 0;
        const qty = c.quantity || 1;
        const isProduct = c.type === 'product' || c.item?.type === 'product' || Boolean(c.item?._isProduct);
        if (isProduct) {
          const matchedProd = products?.find((p: any) => p.id === c.item?.id || p.name === c.item?.name);
          const prodComm = Number(c.item?.commission ?? matchedProd?.commission ?? 0);
          if (prodComm > 0) {
            execCommAmt = prodComm * qty;
          }
        } else {
          const srvAmount = Number(c.item?.employeeCommissionAmount ?? matchedService?.employeeCommissionAmount ?? c.item?.commissionAmount ?? matchedService?.commissionAmount ?? 0);
          const srvPct = Number(c.item?.employeeCommissionPercentage ?? matchedService?.employeeCommissionPercentage ?? c.item?.commissionRate ?? matchedService?.commissionRate ?? 0);
          const rawCommBase = Number(c.item?.commissionableAmount ?? matchedService?.commissionableAmount ?? 0);
          const commBase = rawCommBase > 0 ? rawCommBase : itemPrice;
          if (srvAmount > 0) {
            execCommAmt = srvAmount * qty;
          } else if (srvPct > 0) {
            execCommAmt = (srvPct / 100) * commBase * qty;
          } else if (performer && (performer.commissionModel === 'fixed_rate' || !performer.commissionModel) && Number(performer.commissionRate) > 0) {
            execCommAmt = ((Number(performer.commissionRate) || 0) / 100) * commBase * qty;
          }
        }

        const commBaseVal = Number(c.item?.commissionableAmount ?? matchedService?.commissionableAmount ?? 0);
        const isExempt = Boolean(c.item?.isTargetExempt ?? matchedService?.isTargetExempt);

        return {
          id: c.cartId,
          itemId: c.item?.id || c.cartId,
          type: c.type || (isProduct ? 'product' : 'service'),
          employeeId: c.employeeId,
          referralEmployeeId: c.referralEmployeeId || undefined,
          serviceName: c.item?.name || 'خدمة',
          technicianName: performer?.name || 'غير محدد',
          referralEmployeeName: referrer?.name || undefined,
          referralCommissionAmount: refCommAmt > 0 ? refCommAmt : undefined,
          employeeCommission: execCommAmt > 0 ? execCommAmt : undefined,
          commissionAmount: execCommAmt > 0 ? execCommAmt : undefined,
          commission: execCommAmt > 0 ? execCommAmt : undefined,
          commissionableAmount: commBaseVal > 0 ? commBaseVal : undefined,
          isTargetExempt: isExempt || undefined,
          price: isRemedyInvoice ? 0 : itemPrice,
          discount: Number(c.discount || c.item?.discount) || undefined,
          originalPrice: Number(c.originalPrice || c.item?.originalPrice || itemPrice) || undefined,
          quantity: qty
        };
      }),
      paymentMethods: splits
    };

    // ZATCA Phase 1 & 2 QR Code Generation & Reporting (ONLY for Saudi Arabia)
    let zatcaQr = '';
    let zatcaReportingStatus: Invoice['zatcaReportingStatus'] = 'not_submitted';
    const isSaudi = isSaudiSalon(settings, branches, activeBranchId);
    if (isSaudi) {
      try {
        zatcaQr = await ZatcaService.generateZatcaQR(initialInv, settings, settings.zatcaSettings);
        if (settings.zatcaSettings?.enabled && settings.zatcaSettings.autoReportB2C) {
          const zatcaRes = await ZatcaService.reportSimplifiedInvoice(initialInv, settings, settings.zatcaSettings);
          zatcaReportingStatus = zatcaRes.reportingStatus;
        }
      } catch (err) {
        console.warn('ZATCA QR Generation warning:', err);
      }
    }

    // ETA Egypt e-Receipt Submission
    let etaSubmissionUuid: string | undefined = undefined;
    let etaStatus: Invoice['etaStatus'] = 'not_submitted';
    try {
      if (settings.etaEgyptSettings?.enabled && settings.etaEgyptSettings.autoSubmitReceipts) {
        const etaRes = await EtaEgyptService.submitReceipt(initialInv, settings, settings.etaEgyptSettings);
        etaSubmissionUuid = etaRes.submissionUuid;
        etaStatus = etaRes.status as any;
      }
    } catch (err) {
      console.warn('ETA Egypt submission warning:', err);
    }

    const isCurrentlyEditing = Boolean(editingInvoice);
    const editingInvId = editingInvoice?.id;

    const newInvoice: Invoice = {
      ...initialInv,
      zatcaQr: zatcaQr || undefined,
      zatcaReportingStatus,
      etaSubmissionUuid,
      etaStatus,
      isEditedInvoice: isCurrentlyEditing,
      editingInvoiceId: editingInvId
    } as any;

    if (selectedClient && !isRemedyInvoice && !isWaselInvoice) {
      // 1. كاش باك العميل المباشر: لا يُحتسب كاش باك إذا تم استخدام كاش باك في السداد أو عند استخدام برومو كود
      let earnedCashback = 0;
      if (cashbackUsed === 0 && !appliedPromo) {
        cart.forEach(c => {
          if (c.item?.cashbackPercentage) {
            earnedCashback += (getCartItemPrice(c) * Number(c.item.cashbackPercentage)) / 100;
          }
        });
      }

      // 2. كاش باك ترشيح وإحالة العميل (يُمنح للعميل المرشِح على أول فاتورة فقط للعميل الجديد بشرط عدم استخدام برومو كود)
      let referrerClientPhone = selectedClient.referredByPhone?.trim();
      if (referrerClientPhone === selectedClient.phone?.trim()) {
        referrerClientPhone = undefined; // منع الترشيح الذاتي
      }

      const isFirstInvoice = !selectedClient.hasUsedReferralReward && 
        invoices.filter(inv => (selectedClient.phone && inv.clientPhone === selectedClient.phone) || (selectedClient.id && inv.clientId === selectedClient.id)).length === 0;

      let referrerEarnedCashback = 0;
      let referrerClientId: string | undefined = undefined;

      if (referrerClientPhone && isFirstInvoice && !appliedPromo) {
        const foundReferrer = clients.find(cl => cl.phone && cl.phone.trim() === referrerClientPhone);
        if (foundReferrer && foundReferrer.id !== selectedClient.id) {
          referrerClientId = foundReferrer.id;
          cart.forEach(c => {
            if (c.type === 'service' && c.item?.clientReferralCashbackAmount && c.item.clientReferralCashbackAmount > 0) {
              if (c.item.clientReferralCashbackType === 'fixed') {
                referrerEarnedCashback += c.item.clientReferralCashbackAmount * (c.quantity || 1);
              } else {
                referrerEarnedCashback += ((getCartItemPrice(c) * c.item.clientReferralCashbackAmount) / 100) * (c.quantity || 1);
              }
            }
          });
        }
      }

      // تطبيق التحديثات على العملاء (العميل الحالي + العميل المرشِح)
      setClients(clients.map(cl => {
        if (cl.id === selectedClient.id) {
          return {
            ...cl,
            loyaltyPoints: Math.max(0, (cl.loyaltyPoints || 0) - cashbackUsed + earnedCashback),
            cashback: Math.max(0, (cl.cashback !== undefined ? cl.cashback : cl.loyaltyPoints || 0) - cashbackUsed + earnedCashback),
            hasUsedReferralReward: isFirstInvoice ? true : cl.hasUsedReferralReward,
            lastVisit: new Date().toISOString().split('T')[0]
          };
        }
        if (referrerClientId && cl.id === referrerClientId && referrerEarnedCashback > 0) {
          return {
            ...cl,
            loyaltyPoints: (cl.loyaltyPoints || 0) + referrerEarnedCashback,
            cashback: (cl.cashback !== undefined ? cl.cashback : cl.loyaltyPoints || 0) + referrerEarnedCashback,
            referralCount: (cl.referralCount || 0) + 1,
            referralTotalCashbackEarned: (cl.referralTotalCashbackEarned || 0) + referrerEarnedCashback
          };
        }
        return cl;
      }));
    }

    if (calculatedTip > 0 && tipAllocatedList.length > 0) {
      if (isCurrentlyEditing) {
        await DB.deleteTipsByInvoiceId(newInvoice.id);
      }
      const tipPaymentMethodName = isCashPayment ? 'نقدي (كاش)' : (settings.treasuries.find(t => t.id === singleTreasury)?.name || 'بطاقة / فيزا');
      const newTipRecords: TipRecord[] = tipAllocatedList.map((alloc, idx) => {
        const isSalonShare = alloc.employeeId === 'unspecified';
        return {
          id: 'TIP-' + Math.random().toString(36).substring(2, 9).toUpperCase() + (tipAllocatedList.length > 1 ? `-${idx + 1}` : ''),
          salonId: settings.salonId,
          branchId: (newInvoice as any)?.branchId,
          invoiceId: newInvoice.id,
          clientName: newInvoice.clientName,
          employeeId: isSalonShare ? 'unspecified' : alloc.employeeId,
          employeeName: isSalonShare ? 'المحل (إيراد عام)' : alloc.employeeName,
          amount: alloc.amount,
          paymentMethod: tipPaymentMethodName,
          date: newInvoice.date,
          status: isSalonShare ? 'paid_out' : (tipPayoutMode === 'instant_cash' ? 'paid_out' : 'pending_payout'),
          payoutMethod: isSalonShare ? undefined : tipPayoutMode,
          paidOutAt: isSalonShare ? newInvoice.date : (tipPayoutMode === 'instant_cash' ? newInvoice.date : undefined),
          paidOutTreasuryId: isSalonShare ? undefined : (tipPayoutMode === 'instant_cash' ? 'cash' : undefined),
          notes: isSalonShare
            ? 'نصيب المحل من البقشيش (إيراد عام)'
            : (tipAllocatedList.length > 1 ? `بقشيش مقسّم (${tipAllocatedList.length} مستحقين)` : undefined)
        };
      });
      if (setTips) {
        setTips(prev => [...prev.filter(t => t.invoiceId !== newInvoice.id), ...newTipRecords]);
      }
      for (const tipRec of newTipRecords) {
        DB.saveTip(tipRec);
      }
    } else if (isCurrentlyEditing) {
      if (setTips) {
        setTips(prev => prev.filter(t => t.invoiceId !== newInvoice.id));
      }
      DB.deleteTipsByInvoiceId(newInvoice.id);
    }

      if (onCheckoutComplete) {
        const checkoutResult = await onCheckoutComplete(newInvoice, splits, activeBookingId || initialBooking?.id);
        if (checkoutResult && checkoutResult.ok === false) {
          alert(checkoutResult.error || 'تعذر حفظ الفاتورة في قاعدة البيانات! لم يتم اعتماد السداد، يرجى المحاولة مرة أخرى.');
          setIsSubmittingPayment(false);
          isSubmittingPaymentRef.current = false;
          lastCheckoutTimestampRef.current = 0;
          return;
        }
      }
      setEditingInvoice(null);

      // حفظ استخدام البرومو كود للعميل المحدد منعاً من الاستخدام المتكرر
      if (appliedPromo && selectedClient) {
        const usage: any = {
          id: DB.generateUUID(),
          salonId: settings.salonId,
          promoCodeId: appliedPromo.id,
          code: appliedPromo.code,
          clientId: selectedClient.id,
          clientPhone: selectedClient.phone || '',
          clientName: selectedClient.name || '',
          invoiceId: newInvoice.id,
          discountApplied: promoDiscountAmount,
          usedAt: new Date().toISOString()
        };
        if (setPromoCodeUsages) {
          setPromoCodeUsages((prev: any[]) => [...prev, usage]);
        }
        DB.savePromoCodeUsage(usage);

        // تحديث عدد مرات استخدام الكود وحفظه مباشرة في قاعدة البيانات
        const updatedPromo = {
          ...appliedPromo,
          usesCount: (appliedPromo.usesCount || 0) + 1
        };
        DB.savePromoCode(updatedPromo);
        if (setPromoCodes) {
          setPromoCodes((prev: PromoCode[]) => prev.map(p => p.id === updatedPromo.id ? updatedPromo : p));
        }
      }

      // إزالة الفاتورة المعلقة من السيرفر والمحلي فوراً بعد تمام السداد الفعلي فقط
      if (activeHeldInvoiceId) {
        DB.removeHeldInvoice(activeHeldInvoiceId).catch(() => {});
        setHeldInvoices(prev => prev.filter(h => h.id !== activeHeldInvoiceId));
      }
      if (activeBookingId) {
        DB.removeHeldInvoice(activeBookingId).catch(() => {});
        DB.removeHeldInvoice('HOLD-B-' + activeBookingId).catch(() => {});
        setHeldInvoices(prev => prev.filter(h => h.bookingId !== activeBookingId && h.id !== 'HOLD-B-' + activeBookingId));
      }
      if (initialBooking?.id) {
        DB.removeHeldInvoice(initialBooking.id).catch(() => {});
        DB.removeHeldInvoice('HOLD-B-' + initialBooking.id).catch(() => {});
      }
      if (initialHeldInvoice?.id) {
        DB.removeHeldInvoice(initialHeldInvoice.id).catch(() => {});
      }
      setActiveHeldInvoiceId(null);
      
      // إعادة ضبط الكاشير وبدء فاتورة جديدة فوراً ونزول جميع الخدمات
      setCart([]);
      setSelectedClient(null);
      setClientSearch('');
      setDiscount({ type: 'fixed', value: 0 });
      setAdvanceDeduction(0);
      setActiveAdvancePayments([]);
      setActiveBookingId(undefined);
      setActiveQueueNumber(null);
      setIsRemedyInvoice(false);
      setIsWaselInvoice(false);
      setWaselReason('');
      setWaselRecipientName('');
      setBeforePhotoUrl('');
      setAfterPhotoUrl('');
      setSplitAmounts({});
      setReceivedAmount('');
      setTipEmployeeId('');
      setHasCashTip(false);
      setCashTipAmount('');
      setTipSplits({});
      setExtraTipEmployeeIds([]);
      setAppliedPromo(null);
      setPromoDiscountAmount(0);
      setPromoError(null);
      setPaymentMode('full');
      setPartialPaidAmount('');
      setDeferredDueDate('');
      setDeferredNotes('');
      setItemTypeFilter('service');
      setSelectedCategory('all');
      setSearchQuery('');
      setSelectedPriceTier(1);
      try { localStorage.removeItem('smartcut_pos_active_draft'); } catch {}
      if (onClearInitial) onClearInitial();
      currentCheckoutInvoiceIdRef.current = null;

      setCompletedInvoice(newInvoice);
      setShowPaymentModal(false);
      setShowReceiptModal(false);

      if (shouldPrint) {
        // إرسال أمر الطباعة فوراً على الطابعة الافتراضية دون فتح أي نافذة معاينة
        const triggerDirectPrint = (attempts = 0) => {
          const el = document.getElementById('direct-receipt-print-area');
          if (el) {
            executePrintInvoiceReceipt('direct-receipt-print-area', newInvoice.id);
          } else if (attempts < 15) {
            setTimeout(() => triggerDirectPrint(attempts + 1), 30);
          }
        };
        setTimeout(() => triggerDirectPrint(0), 30);
      }
    } catch (err: any) {
      console.error('Payment confirmation error:', err);
      currentCheckoutInvoiceIdRef.current = null;
      alert('حدث خطأ أثناء تأكيد الدفع: ' + (err?.message || ''));
    } finally {
      setTimeout(() => {
        isSubmittingPaymentRef.current = false;
      }, 2500);
      setIsSubmittingPayment(false);
    }
  };

  // إغلاق شاشة الفاتورة دون أي طباعة وبدء فاتورة جديدة فوراً
  const handleCloseReceiptModal = () => {
    setShowReceiptModal(false);
    setCompletedInvoice(null);
  };

  // طباعة الفاتورة مباشرة
  const printReceiptDirect = () => {
    if (!completedInvoice) return;
    executePrintInvoiceReceipt('receipt-content', completedInvoice.id);
  };

  // معاينة الفاتورة قبل الطباعة
  const printReceiptPreview = () => {
    if (!completedInvoice) return;
    executePrintInvoiceReceipt('receipt-content', completedInvoice.id);
  };

  const handleClientSearch = () => {
    if (!clientSearch.trim()) return;
    const term = clientSearch.trim().toLowerCase();
    const cleanDigits = term.replace(/\D/g, '');
    const found = currentSalonClients.find(c => {
      const p = (c.phone || '').replace(/\D/g, '');
      return (cleanDigits && (p === cleanDigits || (cleanDigits.length >= 7 && (p.endsWith(cleanDigits) || cleanDigits.endsWith(p))))) || 
             (c.name && c.name.toLowerCase() === term);
    });
    if (found) {
      handleSelectClient(found);
    } else {
      setNewClientForm(prev => ({ ...prev, phone: clientSearch.replace(/[^0-9]/g, '') }));
      setShowAddClientModal(true);
    }
  };

  const handleAddClient = () => {
    if (!newClientForm.name || !newClientForm.phone) {
      alert('الرجاء إدخال الاسم ورقم الجوال');
      return;
    }
    const cleanPhone = newClientForm.phone.trim();
    const cleanReferredBy = (newClientForm.referredByPhone && newClientForm.referredByPhone.trim() !== cleanPhone)
      ? newClientForm.referredByPhone.trim()
      : undefined;

    let savedClient: Client;
    if (matchedSalonClientInPOS) {
      const existingBranchIds = Array.isArray(matchedSalonClientInPOS.branchIds)
        ? [...matchedSalonClientInPOS.branchIds]
        : Array.isArray(matchedSalonClientInPOS.preferences?.visitedBranchIds)
          ? [...matchedSalonClientInPOS.preferences.visitedBranchIds]
          : [];
      const branchIdFallback = matchedSalonClientInPOS.branchId ? [matchedSalonClientInPOS.branchId] : [];
      const updatedBranchIds = Array.from(new Set([
        ...existingBranchIds,
        ...branchIdFallback,
        activeBranchId
      ].filter(Boolean) as string[]));

      savedClient = {
        ...matchedSalonClientInPOS,
        name: newClientForm.name.trim() || matchedSalonClientInPOS.name,
        phone: cleanPhone || matchedSalonClientInPOS.phone,
        clientType: newClientForm.clientType || matchedSalonClientInPOS.clientType || 'citizen',
        referredByPhone: cleanReferredBy || matchedSalonClientInPOS.referredByPhone,
        dob: (newClientForm.dobDay && newClientForm.dobMonth) ? `${newClientForm.dobMonth}-${newClientForm.dobDay}` : matchedSalonClientInPOS.dob,
        branchIds: updatedBranchIds,
        preferences: {
          ...(matchedSalonClientInPOS.preferences || {}),
          visitedBranchIds: updatedBranchIds
        },
        branchId: matchedSalonClientInPOS.branchId || activeBranchId,
        salonId: settings.salonId || matchedSalonClientInPOS.salonId
      };
      setClients([...clients.filter(c => c.id !== savedClient.id), savedClient]);
      DB.saveClient(savedClient);
    } else {
      savedClient = {
        id: 'C-' + Math.random().toString(36).substr(2, 9),
        salonId: settings.salonId,
        branchId: activeBranchId,
        branchIds: activeBranchId ? [activeBranchId] : [],
        name: newClientForm.name.trim(),
        phone: cleanPhone,
        clientType: newClientForm.clientType || 'citizen',
        referredByPhone: cleanReferredBy,
        loyaltyPoints: 0,
        cashback: 0,
        dob: (newClientForm.dobDay && newClientForm.dobMonth) ? `${newClientForm.dobMonth}-${newClientForm.dobDay}` : undefined
      };
      setClients([...clients, savedClient]);
      DB.saveClient(savedClient);
    }

    setSelectedClient(savedClient);
    setClientSearch(savedClient.name);
    setShowAddClientModal(false);
    setNewClientForm({ name: '', phone: '', referredByPhone: '', dobDay: '', dobMonth: '', clientType: 'citizen' });
  };

  useEffect(() => {
    if (initialBooking) {
      // Find client by phone
      let client = clients.find(c => c.phone === initialBooking.phone);
      if (!client && initialBooking.phone) {
        // Create new client
        client = {
          id: 'C-' + Math.random().toString(36).substr(2, 9),
          name: initialBooking.clientName || 'بدون اسم',
          phone: initialBooking.phone,
          loyaltyPoints: 0
        };
        setClients([...clients, client]);
      }
      setSelectedClient(client || null);
      setClientSearch(initialBooking.clientName);
      
      // 1. Process services and discounts with mutual exclusivity for initialBooking
      let rawBookingServices = initialBooking.services;
      if (typeof rawBookingServices === 'string') {
        try {
          rawBookingServices = JSON.parse(rawBookingServices);
        } catch {
          rawBookingServices = [];
        }
      }
      if (!Array.isArray(rawBookingServices)) rawBookingServices = [];

      const lineDiscountsTotal = rawBookingServices.reduce((sum: number, s: any) => sum + (Number(s.discount) || 0), 0);
      const hasLineDiscounts = lineDiscountsTotal > 0;
      const rawBookingDiscVal = Number(initialBooking.discountValue) || 0;
      const hasOverallDiscount = !hasLineDiscounts && rawBookingDiscVal > 0;

      const isFromArtist = Boolean(initialBooking.artistId || initialBooking.artistName);

      const cartItems: CartItem[] = rawBookingServices.map((s: any, idx: number) => {
        const isProduct = s.type === 'product';
        const foundProduct = isProduct ? products.find(p => p.id === (s.serviceId || s.productId)) : undefined;
        const foundService = !isProduct ? items.find(i => i.id === s.serviceId) : undefined;
        const foundItem = isProduct ? foundProduct : foundService;
        // Strictly honor custom price coming from booking (especially for makeup artist bookings)
        const parsedPrice = (s.price !== undefined && s.price !== null && !isNaN(Number(s.price)))
          ? Number(s.price)
          : (foundItem ? Number((foundItem as any).sellPrice ?? (foundItem as any).price) : 0);
        const safeOrigPrice = isNaN(parsedPrice) ? 0 : parsedPrice;
        
        const qty = Math.max(1, Number(s.quantity) || 1);
        // In case of line discounts, deduct directly from service/product unit price on the cart line
        const lineDiscount = hasLineDiscounts ? (Number(s.discount) || 0) : 0;
        const perUnitDiscount = lineDiscount > 0 ? lineDiscount / qty : 0;
        const effectiveLinePrice = Math.max(0, safeOrigPrice - perUnitDiscount);

        const cartItemObj: any = foundItem ? {
          ...foundItem,
          name: s.serviceName || s.productName || foundItem.name,
          price: effectiveLinePrice,
          displayPrice: effectiveLinePrice,
          originalPrice: safeOrigPrice,
          discount: lineDiscount > 0 ? lineDiscount : undefined,
          type: isProduct ? 'product' : 'service',
          isCustomPrice: true
        } : {
          id: s.serviceId || s.productId || `item-${idx}`,
          name: s.serviceName || s.productName || (isProduct ? 'منتج صالون' : 'خدمة صالون'),
          price: effectiveLinePrice,
          displayPrice: effectiveLinePrice,
          categoryId: isProduct ? 'products' : 'services',
          isActive: true,
          type: isProduct ? 'product' : 'service',
          originalPrice: safeOrigPrice,
          discount: lineDiscount > 0 ? lineDiscount : undefined,
          isCustomPrice: true
        };
        
        return {
          cartId: Math.random().toString(36).substring(2, 9),
          item: cartItemObj,
          quantity: qty,
          employeeId: s.technicianId && s.technicianId !== 'any' && s.technicianId !== '-' ? s.technicianId : '',
          type: isProduct ? 'product' : 'service',
          price: effectiveLinePrice,
          discount: lineDiscount > 0 ? lineDiscount : undefined,
          originalPrice: safeOrigPrice,
          isCustomPrice: true
        };
      });
      
      setCart(cartItems);

      // In case of line discounts, discount is already on each service line -> bottom discount = 0
      // In case of overall booking discount, service prices are original -> discount is in bottom discount section!
      if (hasOverallDiscount) {
        setDiscount({
          type: initialBooking.discountType || 'fixed',
          value: rawBookingDiscVal
        });
      } else {
        setDiscount({ type: 'fixed', value: 0 });
      }
      
      let rawAdvances = initialBooking.advancePayments;
      if (typeof rawAdvances === 'string') {
        try {
          rawAdvances = JSON.parse(rawAdvances);
        } catch {
          rawAdvances = [];
        }
      }
      if (!Array.isArray(rawAdvances)) rawAdvances = [];

      // In case of makeup artist booking: if deposit is not confirmed received by salon, do not deduct advance so full amount is billed
      const isUnconfirmedArtistDeposit = Boolean((initialBooking.artistId || initialBooking.artistName || initialBooking.depositStatus) && initialBooking.depositStatus !== 'salon_received');

      let advancesSum = isUnconfirmedArtistDeposit 
        ? 0 
        : rawAdvances.reduce((sum: number, p: any) => sum + (Number(p.amount) || 0), 0);

      if (!isUnconfirmedArtistDeposit && advancesSum === 0 && (initialBooking as any).advancePayment) {
        const legacyAdv = Number((initialBooking as any).advancePayment) || 0;
        if (legacyAdv > 0) {
          advancesSum = legacyAdv;
          rawAdvances = [{
            id: 'adv-' + initialBooking.id,
            amount: legacyAdv,
            treasuryId: (initialBooking as any).treasuryId || '',
            treasuryName: (initialBooking as any).treasuryName || 'الخزينة',
            date: initialBooking.date || new Date().toISOString().split('T')[0]
          }];
        }
      }

      setAdvanceDeduction(advancesSum);
      setActiveAdvancePayments(isUnconfirmedArtistDeposit ? [] : rawAdvances);
      setActiveBookingId(initialBooking.id);
      if (initialBooking.queueNumber) {
        setActiveQueueNumber(initialBooking.queueNumber);
      }

      if (onClearInitial) onClearInitial();
    }
  }, [initialBooking]);

  // استكمال وفتح الفاتورة المعلقة تلقائياً عند تمريرها من شاشة المناداة بعد اكتمال الخدمة
  useEffect(() => {
    if (initialHeldInvoice) {
      let client = initialHeldInvoice.client;
      if (!client && initialHeldInvoice.clientSearch) {
        client = clients.find(c => 
          initialHeldInvoice.clientSearch?.includes(c.phone) || 
          c.name === initialHeldInvoice.clientSearch
        );
      }
      if (!client && initialHeldInvoice.clientSearch) {
        const parts = initialHeldInvoice.clientSearch.split(' - ');
        client = {
          id: 'C-' + Math.random().toString(36).substr(2, 9),
          name: parts[0] || 'عميل',
          phone: parts[1] || '',
          loyaltyPoints: 0
        };
      }

      const normalizedCart = (initialHeldInvoice.cart || []).map(normalizeCartItem);
      setSelectedClient(client || null);
      setClientSearch(initialHeldInvoice.clientSearch || client?.name || '');
      setCart(normalizedCart);
      setDiscount(initialHeldInvoice.discount || { type: 'fixed', value: 0 });
      setAdvanceDeduction(Number(initialHeldInvoice.advanceDeduction) || 0);
      setActiveAdvancePayments(initialHeldInvoice.advancePayments || []);
      setActiveBookingId(initialHeldInvoice.bookingId || undefined);
      setIsRemedyInvoice(initialHeldInvoice.isRemedyInvoice || false);
      setRemedyReason(initialHeldInvoice.remedyReason || '');
      setIsWaselInvoice(initialHeldInvoice.isWaselInvoice || false);
      setWaselReason(initialHeldInvoice.waselReason || '');
      setWaselRecipientName(initialHeldInvoice.waselRecipientName || '');
      setBeforePhotoUrl(initialHeldInvoice.beforePhotoUrl || '');
      setAfterPhotoUrl(initialHeldInvoice.afterPhotoUrl || '');
      if (initialHeldInvoice.queueNumber) {
        setActiveQueueNumber(initialHeldInvoice.queueNumber);
      }

      // الاحتفاظ بالفاتورة المعلقة كنشطة في الـ POS دون حذفها من قاعدة البيانات حتى يتم السداد الفعلي
      setActiveHeldInvoiceId(initialHeldInvoice.id);
      const updatedHeld: HeldInvoice = {
        ...initialHeldInvoice,
        isOpen: true,
        openedBy: currentUser?.name || 'الكاشير'
      };
      setHeldInvoices(prev => {
        const exists = prev.some(h => h.id === initialHeldInvoice.id);
        return exists ? prev.map(h => h.id === initialHeldInvoice.id ? updatedHeld : h) : [updatedHeld, ...prev];
      });
      if (initialHeldInvoice.id) {
        DB.saveHeldInvoice(updatedHeld).catch(() => {});
      }

      if (onClearInitial) onClearInitial();
    }
  }, [initialHeldInvoice, clients]);

  // استرجاع وفتح الفاتورة بالكامل للتعديل في نقطة البيع
  useEffect(() => {
    if (initialEditingInvoice) {
      const canEdit = !currentUser || 
        currentUser.role === 'admin' || 
        currentUser.role === 'owner' || 
        currentUser.role === 'programmer' || 
        currentUser.actions?.includes('manage_invoices_edit') || 
        currentUser.actions?.includes('manage_invoices') || 
        currentUser.actions?.includes('*');

      if (!canEdit) {
        alert('عذراً، لا تملك صلاحية تعديل فواتير المبيعات.');
        setEditingInvoice(null);
        if (onClearInitial) onClearInitial();
        return;
      }

      // فحص صارم ومحكم لمنع فتح وتعديل أي فاتورة صادرة بتاريخ سابق
      const getInvDate = (inv: Invoice): string => {
        const raw = inv.shiftDate?.trim() || inv.date?.trim() || '';
        const clean = raw.replace(/\//g, '-').split('T')[0].split(' ')[0];
        const parts = clean.split('-');
        if (parts.length === 3) {
          if (parts[0].length === 4) return `${parts[0]}-${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}`;
          if (parts[2].length === 4) return `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
        }
        return clean;
      };
      const invDate = getInvDate(initialEditingInvoice);
      const now = new Date();
      const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

      const isAdminOrOwner = !currentUser || 
        currentUser.role === 'admin' || 
        currentUser.role === 'owner' || 
        currentUser.role === 'programmer' || 
        currentUser.actions?.includes('*');

      // التحقق الصارم من صلاحية التعديل للكاشير: مسموح فقط لفواتير الوردية الحالية المفتوحة المطابقة لكود الوردية المسجل في الفاتورة
      const currentShiftCode = (effectiveShiftCode || (shiftData as any)?.shiftCode || (shiftData as any)?.shift_code || '').toString().trim();
      const currentShiftId = (effectiveShiftId || (shiftData as any)?.shiftId || (shiftData as any)?.id || '').toString().trim();
      const invShiftCode = (initialEditingInvoice.shiftCode || (initialEditingInvoice as any).shift_code || '').toString().trim();
      const invShiftId = (initialEditingInvoice.shiftId || (initialEditingInvoice as any).shift_id || '').toString().trim();

      const isCurrentShiftInvoice = Boolean(
        shiftData?.isOpen && (
          (currentShiftCode && invShiftCode && invShiftCode.toLowerCase() === currentShiftCode.toLowerCase()) ||
          (currentShiftId && invShiftId && invShiftId.toLowerCase() === currentShiftId.toLowerCase()) ||
          (currentShiftCode && invShiftId && invShiftId.toLowerCase() === currentShiftCode.toLowerCase()) ||
          (currentShiftId && invShiftCode && invShiftCode.toLowerCase() === currentShiftId.toLowerCase())
        )
      );

      if (!isAdminOrOwner && !isCurrentShiftInvoice) {
        alert('عذراً، محظور تعديل الفواتير الصادرة في ورديات سابقة أو مغلقة حفاظاً على سلامة الحسابات. التعديل متاح فقط لفواتير الوردية الحالية المفتوحة.');
        setEditingInvoice(null);
        if (onClearInitial) onClearInitial();
        return;
      }

      try {
        localStorage.removeItem('smartcut_pos_active_draft');
      } catch {}

      setEditingInvoice(initialEditingInvoice);

      // 1. العميل
      let client = clients.find(c => 
        (initialEditingInvoice.clientId && c.id === initialEditingInvoice.clientId) ||
        (initialEditingInvoice.clientPhone && c.phone === initialEditingInvoice.clientPhone) ||
        c.name === initialEditingInvoice.clientName
      );
      if (!client && initialEditingInvoice.clientName) {
        client = {
          id: initialEditingInvoice.clientId || ('C-' + Math.random().toString(36).substr(2, 9)),
          name: initialEditingInvoice.clientName,
          phone: initialEditingInvoice.clientPhone || '',
          loyaltyPoints: 0
        };
      }
      setSelectedClient(client || null);
      setClientSearch(initialEditingInvoice.clientName || client?.name || '');

      // 2. بنود الفاتورة (خدمات ومنتجات)
      const loadedCart: CartItem[] = (initialEditingInvoice.items || []).map((it, idx) => {
        const isProd = it.type === 'product';
        const rawItem = isProd
          ? (products?.find((p: any) => p.id === it.itemId || p.name === it.serviceName) || {
              id: it.itemId || it.id,
              name: it.serviceName,
              price: Number(it.price || 0),
              originalPrice: Number(it.originalPrice || it.price || 0),
              type: 'product',
              _isProduct: true
            })
          : (items.find((s: any) => s.id === it.itemId || s.name === it.serviceName) || {
              id: it.itemId || it.id,
              name: it.serviceName,
              price: Number(it.price || 0),
              originalPrice: Number(it.originalPrice || it.price || 0),
              type: 'service'
            });

        return normalizeCartItem({
          cartId: it.id || ('CART-EDIT-' + idx + '-' + Math.random().toString(36).substr(2, 6)),
          quantity: Math.max(1, Number(it.quantity) || 1),
          employeeId: it.employeeId || employees[0]?.id || '',
          referralEmployeeId: it.referralEmployeeId || '',
          type: isProd ? 'product' : 'service',
          price: Number(it.price) || 0,
          discount: Number(it.discount) || 0,
          originalPrice: Number(it.originalPrice || it.price) || 0,
          item: rawItem
        });
      });
      setCart(loadedCart);

      // 3. الخصم
      setDiscount({ type: 'fixed', value: Number(initialEditingInvoice.discount) || 0 });

      // 4. العربون والحجز
      setAdvanceDeduction(Number(initialEditingInvoice.advanceDeduction) || 0);
      setActiveAdvancePayments(initialEditingInvoice.advancePayments || []);
      setActiveBookingId(initialEditingInvoice.bookingId || undefined);

      // 5. الحالات الخاصة
      setIsRemedyInvoice(Boolean(initialEditingInvoice.isRemedyInvoice));
      setRemedyReason(initialEditingInvoice.remedyReason || '');
      setIsWaselInvoice(Boolean(initialEditingInvoice.isWaselInvoice));
      setWaselReason(initialEditingInvoice.waselReason || '');
      setWaselRecipientName(initialEditingInvoice.waselRecipientName || '');
      setBeforePhotoUrl(initialEditingInvoice.beforePhotoUrl || '');
      setAfterPhotoUrl(initialEditingInvoice.afterPhotoUrl || '');

      if (initialEditingInvoice.queueNumber) {
        setActiveQueueNumber(initialEditingInvoice.queueNumber);
      }

      // 6. طرق الدفع المسبقة
      if (initialEditingInvoice.status === 'deferred') {
        setPaymentMode('deferred');
        setDeferredDueDate(initialEditingInvoice.dueDate || '');
        setDeferredNotes(initialEditingInvoice.notes || '');
      } else if (initialEditingInvoice.status === 'partially_paid') {
        setPaymentMode('partial');
        setPartialPaidAmount(Number(initialEditingInvoice.paid) || 0);
        setDeferredDueDate(initialEditingInvoice.dueDate || '');
        setDeferredNotes(initialEditingInvoice.notes || '');
      } else {
        setPaymentMode('full');
      }

      if (initialEditingInvoice.paymentMethods && initialEditingInvoice.paymentMethods.length > 1) {
        setPaymentType('split');
        const splitsObj: Record<string, number> = {};
        initialEditingInvoice.paymentMethods.forEach(pm => {
          splitsObj[pm.treasuryId] = pm.amount;
        });
        setSplitAmounts(splitsObj);
      } else {
        setPaymentType('single');
        setSplitAmounts({});
        const primaryTreasury = initialEditingInvoice.paymentMethods?.[0]?.treasuryId || initialEditingInvoice.treasuryId || initialEditingInvoice.paymentMethod || 'cash';
        setSingleTreasury(primaryTreasury);
      }

      if (onClearInitial) onClearInitial();
    }
  }, [initialEditingInvoice, clients, items, products, employees]);

  // حفظ الفاتورة النشطة كمسودة محلية تلقائياً لضمان عدم فقدانها عند التنقل بين الشاشات
  useEffect(() => {
    if (cart.length > 0 || activeBookingId || (selectedClient && selectedClient.name) || activeHeldInvoiceId) {
      const draft = {
        cart,
        selectedClient,
        clientSearch,
        discount,
        advanceDeduction: Number(advanceDeduction) || 0,
        activeAdvancePayments,
        activeBookingId,
        activeHeldInvoiceId,
        isRemedyInvoice,
        remedyReason,
        isWaselInvoice,
        waselReason,
        waselRecipientName,
        beforePhotoUrl,
        afterPhotoUrl,
        activeQueueNumber
      };
      try {
        localStorage.setItem('smartcut_pos_active_draft', JSON.stringify(draft));
      } catch (e) {
        console.warn('Failed to save POS draft:', e);
      }
    } else {
      try {
        localStorage.removeItem('smartcut_pos_active_draft');
      } catch {}
    }
  }, [cart, selectedClient, clientSearch, discount, advanceDeduction, activeAdvancePayments, activeBookingId, activeHeldInvoiceId, isRemedyInvoice, remedyReason, isWaselInvoice, waselReason, waselRecipientName, beforePhotoUrl, afterPhotoUrl, activeQueueNumber]);

  // استعادة المسودة النشطة عند فتح شاشة الكاشير (إذا لم يتم تمرير حجز جديد أو فاتورة معلقة أو فاتورة للتعديل)
  useEffect(() => {
    if (!initialBooking && !initialHeldInvoice && !initialEditingInvoice && !editingInvoice) {
      try {
        const savedDraft = localStorage.getItem('smartcut_pos_active_draft');
        if (savedDraft) {
          const draft = JSON.parse(savedDraft);
          if (draft && Array.isArray(draft.cart) && draft.cart.length > 0) {
            const normalized = draft.cart.map(normalizeCartItem);
            setCart(normalized);
            if (draft.selectedClient) setSelectedClient(draft.selectedClient);
            if (draft.clientSearch) setClientSearch(draft.clientSearch);
            if (draft.discount) setDiscount(draft.discount);
            if (draft.advanceDeduction !== undefined) setAdvanceDeduction(Number(draft.advanceDeduction) || 0);
            if (draft.activeAdvancePayments) setActiveAdvancePayments(draft.activeAdvancePayments);
            if (draft.activeBookingId) setActiveBookingId(draft.activeBookingId);
            if (draft.activeHeldInvoiceId) setActiveHeldInvoiceId(draft.activeHeldInvoiceId);
            if (draft.isRemedyInvoice) setIsRemedyInvoice(draft.isRemedyInvoice);
            if (draft.remedyReason) setRemedyReason(draft.remedyReason);
            if (draft.isWaselInvoice) setIsWaselInvoice(draft.isWaselInvoice);
            if (draft.waselReason) setWaselReason(draft.waselReason);
            if (draft.waselRecipientName) setWaselRecipientName(draft.waselRecipientName);
            if (draft.beforePhotoUrl) setBeforePhotoUrl(draft.beforePhotoUrl);
            if (draft.afterPhotoUrl) setAfterPhotoUrl(draft.afterPhotoUrl);
            if (draft.activeQueueNumber) setActiveQueueNumber(draft.activeQueueNumber);
          }
        }
      } catch (e) {
        console.warn('Failed to restore POS draft:', e);
      }
    }
  }, []);

  const clearBooking = () => {
    setCart([]);
    setClientSearch('');
    setSelectedClient(null);
    setAdvanceDeduction(0);
    setActiveAdvancePayments([]);
    setActiveBookingId(undefined);
    setActiveQueueNumber(null);
    setActiveHeldInvoiceId(null);
    setEditingInvoice(null);
    setIsRemedyInvoice(false);
    setIsWaselInvoice(false);
    setWaselReason('');
    setWaselRecipientName('');
    setBeforePhotoUrl('');
    setAfterPhotoUrl('');
    try {
      localStorage.removeItem('smartcut_pos_active_draft');
    } catch {}
    if (onClearInitial) onClearInitial();
  };

  // تصنيفات التبويب النشط (خدمات أو منتجات للبيع فقط) لضمان ظهور تصنيفات المنتجات التي تحتوي منتجات للبيع فقط
  const activeCategories = useMemo(() => {
    const cleanCategories = (categories || []).filter(c => c && c.id && c.id !== 'all');

    if (itemTypeFilter === 'product') {
      // 1. استخراج المنتجات المتاحة للبيع فقط (نشطة وليست مواد خام / مستهلكات)
      const forSaleProducts = (products || []).filter(p => 
        p && 
        p.isActive !== false && 
        (p as any).productType !== 'raw_material'
      );

      // 2. تجميع معرّفات وأسماء التصنيفات للمنتجات المعروضة للبيع
      const usedCategories = new Set<string>();
      forSaleProducts.forEach((p: any) => {
        const catId = String(p.categoryId || p.category_id || '').trim().toLowerCase();
        const catName = String((p as any).category || (p as any).categoryName || '').trim().toLowerCase();
        if (catId && catId !== 'all') usedCategories.add(catId);
        if (catName && catName !== 'all') usedCategories.add(catName);
      });

      // 3. إظهار التصنيفات التي تحتوي على منتجات للبيع فقط وليس كل التصنيفات
      return cleanCategories.filter(cat => {
        if (cat.type && cat.type === 'service') return false;

        const idLower = String(cat.id || '').trim().toLowerCase();
        const nameLower = String(cat.name || '').trim().toLowerCase();

        return usedCategories.has(idLower) || usedCategories.has(nameLower);
      });
    }

    // لتبويب الخدمات: إظهار تصنيفات الخدمات التابعة
    const activeServices = (items || []).filter(i => i && i.isActive !== false);
    const usedServiceCategories = new Set<string>();
    activeServices.forEach((s: any) => {
      const catId = String(s.categoryId || s.category_id || '').trim().toLowerCase();
      const catName = String((s as any).category || (s as any).categoryName || '').trim().toLowerCase();
      if (catId && catId !== 'all') usedServiceCategories.add(catId);
      if (catName && catName !== 'all') usedServiceCategories.add(catName);
    });

    return cleanCategories.filter(cat => {
      if (cat.type && cat.type === 'product') return false;
      const idLower = String(cat.id || '').trim().toLowerCase();
      const nameLower = String(cat.name || '').trim().toLowerCase();
      if (usedServiceCategories.has(idLower) || usedServiceCategories.has(nameLower)) return true;
      return cat.type === 'service';
    });
  }, [categories, itemTypeFilter, items, products]);

  // إعادة ضبط التصنيف إلى 'all' تلقائياً إذا لم يعد التصنيف المختار موجوداً ضمن التصنيفات النشطة
  useEffect(() => {
    if (selectedCategory !== 'all' && !activeCategories.some(c => c.id === selectedCategory || c.name === selectedCategory)) {
      setSelectedCategory('all');
    }
  }, [activeCategories, selectedCategory]);

  const isMultiPricingEnabled = Boolean(settings.enableMultiPricing ?? settings.enableDualPricing);
  const isForeignerClient = Boolean(!isMultiPricingEnabled && settings.enableDualPricing && selectedClient?.clientType === 'foreigner');

  const handleSelectPriceTier = (tier: 1 | 2 | 3) => {
    setSelectedPriceTier(tier);
    setCart(prevCart => {
      if (!prevCart || prevCart.length === 0) return prevCart;
      return prevCart.map(cartItem => {
        if (cartItem.type === 'product' || cartItem.item?._isProduct || (cartItem as any).isCustomPrice || (cartItem.item as any)?.isCustomPrice) return cartItem;
        const srvId = cartItem.item?.id;
        const srv = (items || []).find(s => s.id === srvId || s.name === cartItem.item?.name);
        if (!srv) return cartItem;

        const newOrigPrice = getServicePrice(srv, tier);
        const rawDisc = Number(srv.discountPrice);
        const hasDisc = !isNaN(rawDisc) && rawDisc > 0 && rawDisc < newOrigPrice;
        const newEffPrice = hasDisc ? rawDisc : newOrigPrice;

        return {
          ...cartItem,
          price: newEffPrice,
          originalPrice: newOrigPrice,
          item: {
            ...cartItem.item,
            displayPrice: newEffPrice,
            originalPrice: newOrigPrice,
            price: newEffPrice
          }
        };
      });
    });
  };

  // مزامنة وتحديث أسعار الخدمات داخل السلة تلقائياً عند تغيير نوع العميل (مواطن / أجنبي) إن لم يكن التسعير المتعدد نشطاً
  useEffect(() => {
    if (!settings.enableDualPricing || isMultiPricingEnabled) return;
    setCart(prevCart => {
      if (!prevCart || prevCart.length === 0) return prevCart;
      let changed = false;
      const updated = prevCart.map(cartItem => {
        if (cartItem.type === 'product' || cartItem.item?._isProduct || (cartItem as any).isCustomPrice || (cartItem.item as any)?.isCustomPrice) return cartItem;
        const srvId = cartItem.item?.id;
        const srv = (items || []).find(s => s.id === srvId);
        if (!srv) return cartItem;

        const isFore = Boolean(selectedClient?.clientType === 'foreigner');
        const hasForePrice = Boolean(isFore && srv.foreignerPrice && Number(srv.foreignerPrice) > 0);
        const rawDisc = Number(srv.discountPrice);
        const hasDisc = !hasForePrice && !isNaN(rawDisc) && rawDisc > 0 && rawDisc < Number(srv.price);
        const targetPrice = hasForePrice ? Number(srv.foreignerPrice) : (hasDisc ? rawDisc : Number(srv.price) || 0);
        const origPrice = hasForePrice ? Number(srv.foreignerPrice) : (Number(srv.price) || 0);

        if (cartItem.price !== targetPrice || cartItem.item?.isForeignerPrice !== hasForePrice) {
          changed = true;
          return {
            ...cartItem,
            price: targetPrice,
            originalPrice: origPrice,
            item: {
              ...cartItem.item,
              displayPrice: targetPrice,
              originalPrice: origPrice,
              isForeignerPrice: hasForePrice
            }
          };
        }
        return cartItem;
      });
      return changed ? updated : prevCart;
    });
  }, [selectedClient?.id, selectedClient?.clientType, settings.enableDualPricing, isMultiPricingEnabled, items]);

  // قائمة الخدمات الافتراضية النشطة المجهزة مسبقاً في الذاكرة (Ultra Fast-Path Cache) لنزول الخدمات فوراً دون أي تأخير
  const defaultActiveServices = useMemo(() => {
    const active = (items || []).filter(i => i.isActive !== false);
    return active.sort((a: any, b: any) => {
      if (activeItemOrderMap.size > 0) {
        const aCustom = activeItemOrderMap.get(a.id);
        const bCustom = activeItemOrderMap.get(b.id);
        if (aCustom !== undefined && bCustom !== undefined) return aCustom - bCustom;
        if (aCustom !== undefined) return -1;
        if (bCustom !== undefined) return 1;
      }
      const aPri = a.isPriority ? 1 : 0;
      const bPri = b.isPriority ? 1 : 0;
      if (aPri !== bPri) return bPri - aPri;
      const aOrder = a.priorityOrder ?? 0;
      const bOrder = b.priorityOrder ?? 0;
      return aOrder - bOrder;
    }).map(i => {
      const isForePrice = Boolean(isForeignerClient && ((i.foreignerPrice && Number(i.foreignerPrice) > 0) || (activeBranchId && i.branchForeignerPrices?.[activeBranchId])));
      const originalPrice = isMultiPricingEnabled
        ? getServicePrice(i, selectedPriceTier)
        : getServicePrice(i, activeBranchId, isForeignerClient);
      const rawDiscount = Number(i.discountPrice);
      const hasDiscount = !isForePrice && !isNaN(rawDiscount) && rawDiscount > 0 && rawDiscount < originalPrice;
      const effectivePrice = hasDiscount ? rawDiscount : originalPrice;
      return {
        ...i,
        _isProduct: false,
        isForeignerPrice: isForePrice,
        hasDiscount,
        discountPrice: hasDiscount ? rawDiscount : undefined,
        originalPrice,
        displayPrice: effectivePrice
      };
    });
  }, [items, isForeignerClient, activeBranchId, isMultiPricingEnabled, selectedPriceTier, activeItemOrderMap]);

  const filteredItems = useMemo(() => {
    const q = (searchQuery || '').trim().toLowerCase();

    // مسار فائق السرعة (Ultra Fast Path): استرجاع الخدمات فوراً بدون إعادة فرز أو معالجة عند بدء فاتورة جديدة
    if (itemTypeFilter === 'service' && (!selectedCategory || selectedCategory === 'all') && !q) {
      return defaultActiveServices;
    }

    let source = itemTypeFilter === 'service' 
      ? items.filter(i => i.isActive !== false) 
      : products.filter(p => (p as any).productType !== 'raw_material');
    let filtered = source;

    if (selectedCategory && selectedCategory !== 'all') {
      const selectedCat = categories.find(c => c.id === selectedCategory || c.name === selectedCategory);
      const targetId = (selectedCat?.id || selectedCategory).trim().toLowerCase();
      const targetName = (selectedCat?.name || selectedCategory).trim().toLowerCase();

      filtered = filtered.filter(i => {
        const itemCatId = String(i.categoryId || (i as any).category_id || '').trim().toLowerCase();
        const itemCatName = String((i as any).category || (i as any).categoryName || '').trim().toLowerCase();

        // 1. مطابقة بمعرف التصنيف
        if (itemCatId && (itemCatId === targetId || itemCatId === targetName)) return true;
        // 2. مطابقة باسم التصنيف
        if (itemCatName && (itemCatName === targetName || itemCatName === targetId)) return true;
        // 3. مطابقة إذا كانت الخدمة/المنتج مسجلة بمعرف كائن التصنيف
        if (selectedCat && (itemCatId === selectedCat.id.toLowerCase() || itemCatId === selectedCat.name.toLowerCase())) return true;

        return false;
      });
    }
    if (q) {
      // تطبيع الأرقام (تحويل الأرقام العربية إلى إنجليزية إن وُجدت)
      const normalizedQ = q.replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d).toString()).trim();
      const numQuery = parseFloat(normalizedQ);
      const isPureNumeric = !isNaN(numQuery) && /^\d+(\.\d+)?$/.test(normalizedQ);

      filtered = filtered.filter(i => {
        // 1. مطابقة الاسم
        const matchesName = Boolean(i.name && i.name.toLowerCase().includes(q));
        // 2. مطابقة الباركود
        const matchesBarcode = Boolean(i.barcode && i.barcode.toLowerCase().includes(q));
        
        // 3. مطابقة سعر الخدمة أو المنتج إذا كتب المستخدم رقماً (مثل 1500)
        let matchesPrice = false;
        if (isPureNumeric) {
          const itemPrice = Number(i.price);
          const itemSellPrice = Number((i as any).sellPrice);
          const itemDiscountPrice = Number(i.discountPrice);

          matchesPrice = (
            (!isNaN(itemPrice) && itemPrice === numQuery) ||
            (!isNaN(itemSellPrice) && itemSellPrice === numQuery) ||
            (!isNaN(itemDiscountPrice) && itemDiscountPrice > 0 && itemDiscountPrice === numQuery)
          );
        }

        return matchesName || matchesBarcode || matchesPrice;
      });

      // إذا كان المستخدم في تبويب الخدمات وقام بالبحث/مسح باركود أو سعر يطابق منتجات، نظهر المنتجات المطابقة
      if (itemTypeFilter === 'service') {
        const matchingBarcodeOrPriceProducts = products.filter(p => {
          if ((p as any).productType === 'raw_material') return false;
          const pBarcodeMatch = Boolean(p.barcode && p.barcode.toLowerCase().includes(q));
          let pPriceMatch = false;
          if (isPureNumeric) {
            const pSellPrice = Number(p.sellPrice);
            pPriceMatch = !isNaN(pSellPrice) && pSellPrice === numQuery;
          }
          return pBarcodeMatch || pPriceMatch;
        });
        if (matchingBarcodeOrPriceProducts.length > 0) {
          const existingIds = new Set(filtered.map(x => x.id));
          const newProducts = matchingBarcodeOrPriceProducts.filter(p => !existingIds.has(p.id));
          if (newProducts.length > 0) {
            filtered = [...filtered, ...newProducts];
          }
        }
      }
    }

    // ترتيب الخدمات والمنتجات حسب الترتيب المخصص للفرع (إن وجد) ثم الخدمات ذات الأولوية
    if (activeItemOrderMap.size > 0 || itemTypeFilter === 'service') {
      filtered = [...filtered].sort((a: any, b: any) => {
        if (activeItemOrderMap.size > 0) {
          const aCustom = activeItemOrderMap.get(a.id);
          const bCustom = activeItemOrderMap.get(b.id);
          if (aCustom !== undefined && bCustom !== undefined) return aCustom - bCustom;
          if (aCustom !== undefined) return -1;
          if (bCustom !== undefined) return 1;
        }
        if (itemTypeFilter === 'service') {
          const aPri = a.isPriority ? 1 : 0;
          const bPri = b.isPriority ? 1 : 0;
          if (aPri !== bPri) return bPri - aPri;
          const aOrder = a.priorityOrder ?? 0;
          const bOrder = b.priorityOrder ?? 0;
          return aOrder - bOrder;
        }
        return 0;
      });
    }

    return filtered.map(i => {
      const isProduct = (i as any)._isProduct !== undefined 
        ? Boolean((i as any)._isProduct) 
        : itemTypeFilter === 'product' || Boolean((i as any).sellPrice !== undefined && (i as any).price === undefined);
      const isForePrice = Boolean(!isProduct && isForeignerClient && i.foreignerPrice && Number(i.foreignerPrice) > 0);
      const originalPrice = isProduct 
        ? (Number(i.sellPrice) || 0) 
        : (isMultiPricingEnabled ? getServicePrice(i, selectedPriceTier) : (isForePrice ? Number(i.foreignerPrice) : (Number(i.price) || 0)));
      const rawDiscount = Number(i.discountPrice);
      const hasDiscount = !isProduct && !isForePrice && !isNaN(rawDiscount) && rawDiscount > 0 && rawDiscount < originalPrice;
      const effectivePrice = hasDiscount ? rawDiscount : originalPrice;

      return {
        ...i,
        _isProduct: isProduct,
        isForeignerPrice: isForePrice,
        hasDiscount,
        discountPrice: hasDiscount ? rawDiscount : undefined,
        originalPrice: originalPrice,
        displayPrice: effectivePrice
      };
    });
  }, [selectedCategory, searchQuery, items, products, itemTypeFilter, categories, isForeignerClient, defaultActiveServices, isMultiPricingEnabled, selectedPriceTier, activeItemOrderMap]);

  // دوال التحكم في وضع تعديل الترتيب (مستقل لكل فرع)
  const handleEnterSortMode = () => {
    if (!canReorderPosItems) return;
    const orderedIds: string[] = [];
    const seen = new Set<string>();
    const addId = (id?: string) => {
      if (id && !seen.has(id)) {
        seen.add(id);
        orderedIds.push(id);
      }
    };
    savedBranchItemOrder.forEach(addId);
    defaultActiveServices.forEach(s => addId(s.id));
    (products || [])
      .filter(p => (p as any).productType !== 'raw_material')
      .forEach(p => addId(p.id));
    setDraftSortOrder(orderedIds);
    setIsSortMode(true);
  };

  const moveSortItemToTarget = (sourceId: string, targetId: string) => {
    if (!sourceId || !targetId || sourceId === targetId) return;
    setDraftSortOrder(prev => {
      const next = [...prev];
      if (!next.includes(sourceId)) next.push(sourceId);
      if (!next.includes(targetId)) next.push(targetId);
      const fromIdx = next.indexOf(sourceId);
      const toIdx = next.indexOf(targetId);
      if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return prev;
      next.splice(fromIdx, 1);
      next.splice(toIdx, 0, sourceId);
      return next;
    });
  };

  const moveSortItemByOffset = (itemId: string, delta: -1 | 1) => {
    const visibleIdx = filteredItems.findIndex(x => x.id === itemId);
    if (visibleIdx === -1) return;
    const targetVisibleIdx = visibleIdx + delta;
    if (targetVisibleIdx < 0 || targetVisibleIdx >= filteredItems.length) return;
    const targetItem = filteredItems[targetVisibleIdx];
    if (!targetItem) return;
    moveSortItemToTarget(itemId, targetItem.id);
  };

  const handleSaveSortOrder = () => {
    const nextMap = {
      ...(settings.posItemOrderByBranch || {}),
      [branchOrderKey]: draftSortOrder
    };
    if (onUpdateSettings) {
      onUpdateSettings(prev => ({
        ...prev,
        posItemOrderByBranch: {
          ...(prev.posItemOrderByBranch || {}),
          [branchOrderKey]: draftSortOrder
        }
      }));
    } else if (settings.salonId) {
      DB.saveSettings(settings.salonId, { ...settings, posItemOrderByBranch: nextMap });
    }
    setIsSortMode(false);
    setDraggedSortItemId(null);
    setDragOverSortItemId(null);
  };

  const handleResetSortOrder = () => {
    const nextMap = {
      ...(settings.posItemOrderByBranch || {}),
      [branchOrderKey]: []
    };
    if (onUpdateSettings) {
      onUpdateSettings(prev => ({
        ...prev,
        posItemOrderByBranch: {
          ...(prev.posItemOrderByBranch || {}),
          [branchOrderKey]: []
        }
      }));
    } else if (settings.salonId) {
      DB.saveSettings(settings.salonId, { ...settings, posItemOrderByBranch: nextMap });
    }
    setDraftSortOrder([]);
    setIsSortMode(false);
    setDraggedSortItemId(null);
    setDragOverSortItemId(null);
  };

  // تصفية الخدمات والمنتجات لنافذة استعلام الأسعار (معاينة وقراءة فقط دون إضافة للفاتورة)
  const priceCheckFilteredItems = useMemo(() => {
    const q = (priceCheckSearch || '').trim().toLowerCase();
    let source: any[] = [];
    if (priceCheckType === 'service' || priceCheckType === 'all') {
      source.push(...(items || []).filter(i => i.isActive !== false).map(s => ({ ...s, _isProduct: false })));
    }
    if (priceCheckType === 'product' || priceCheckType === 'all') {
      source.push(...(products || []).filter(p => (p as any).productType !== 'raw_material').map(p => ({ ...p, _isProduct: true })));
    }

    let filtered = source;

    if (priceCheckCategory && priceCheckCategory !== 'all') {
      const selectedCat = categories.find(c => c.id === priceCheckCategory || c.name === priceCheckCategory);
      const targetId = (selectedCat?.id || priceCheckCategory).trim().toLowerCase();
      const targetName = (selectedCat?.name || priceCheckCategory).trim().toLowerCase();

      filtered = filtered.filter(i => {
        const itemCatId = String(i.categoryId || (i as any).category_id || '').trim().toLowerCase();
        const itemCatName = String((i as any).category || (i as any).categoryName || '').trim().toLowerCase();

        if (itemCatId && (itemCatId === targetId || itemCatId === targetName)) return true;
        if (itemCatName && (itemCatName === targetName || itemCatName === targetId)) return true;
        if (selectedCat && (itemCatId === selectedCat.id.toLowerCase() || itemCatId === selectedCat.name.toLowerCase())) return true;
        return false;
      });
    }

    if (q) {
      filtered = filtered.filter(i => 
        (i.name && i.name.toLowerCase().includes(q)) || 
        (i.barcode && i.barcode.toLowerCase().includes(q))
      );
    }

    // ترتيب بحيث تكون الخدمات ذات الأولوية أولاً
    filtered = [...filtered].sort((a: any, b: any) => {
      const aPri = a.isPriority ? 1 : 0;
      const bPri = b.isPriority ? 1 : 0;
      if (aPri !== bPri) return bPri - aPri;
      const aOrder = a.priorityOrder ?? 0;
      const bOrder = b.priorityOrder ?? 0;
      return aOrder - bOrder;
    });

    return filtered.map(i => {
      const isProduct = Boolean(i._isProduct);
      const originalPrice = isProduct ? (Number(i.sellPrice) || 0) : (Number(i.price) || 0);
      const rawDiscount = Number(i.discountPrice);
      const hasDiscount = !isProduct && !isNaN(rawDiscount) && rawDiscount > 0 && rawDiscount < originalPrice;
      const effectivePrice = hasDiscount ? rawDiscount : originalPrice;
      const catObj = categories.find(c => c.id === i.categoryId || c.name === i.categoryId);

      return {
        ...i,
        _isProduct: isProduct,
        categoryName: catObj?.name || (i as any).category || (i as any).categoryName || '',
        hasDiscount,
        discountPrice: hasDiscount ? rawDiscount : undefined,
        originalPrice,
        displayPrice: effectivePrice
      };
    });
  }, [items, products, priceCheckSearch, priceCheckCategory, priceCheckType, categories]);

  // تصفية الفنيين المنفذين المسموح لهم بتنفيذ الخدمات (حلاق / كوافير فقط)
  const performerEmployees = useMemo(() => {
    return (employees || []).filter(e => isBarberEmployee(e));
  }, [employees]);

  // تصفية موظفي الإحالة وفتح الشغل (حلاق / كوافير - مساعد فقط)
  const referralEmployees = useMemo(() => {
    return (employees || []).filter(e => isReferralEligibleEmployee(e));
  }, [employees]);

  // تطبيق الموظف المختار كمنفذ لجميع الخدمات في السلة دفعة واحدة
  const handleApplyBulkBarber = () => {
    if (!bulkBarberId) {
      alert('الرجاء اختيار اسم الموظف أولاً من القائمة المنسدلة.');
      return;
    }
    const serviceItems = cart.filter(c => c.type === 'service' || !c.type);
    if (serviceItems.length === 0) {
      alert('لا توجد أي خدمات مضافة في السلة حالياً لتعيين الموظف لها.');
      return;
    }
    setCart(prev => prev.map(c => {
      if (c.type === 'service' || !c.type) {
        return { ...c, employeeId: bulkBarberId };
      }
      return c;
    }));
  };

  const addToCart = (item: any) => {
    if (isSubscriptionBlocked) {
      alert('الحساب موقوف أو انتهت فترة الاشتراك. النظام يعمل الآن بوضع الاطلاع فقط (Read-Only) ولا يمكن إضافة عناصر للسلة.');
      return;
    }
    if (item.productType === 'raw_material' || (item._isProduct && products.find(p => p.id === item.id)?.productType === 'raw_material')) {
      alert('هذا الصنف مسجل كمادة خام داخلية وغير متاح للبيع المباشر في نقطة البيع.');
      return;
    }
    const finalPrice = item.displayPrice !== undefined ? item.displayPrice : (item.price ?? item.sellPrice ?? 0);
    const newItem: CartItem = {
      cartId: Math.random().toString(36).substring(2, 9),
      item: { ...item, displayPrice: finalPrice },
      quantity: 1,
      price: finalPrice,
      employeeId: (!item._isProduct && bulkBarberId) ? bulkBarberId : '',
      referralEmployeeId: '',
      type: item._isProduct ? 'product' : 'service'
    };
    setCart([...cart, newItem]);
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      const q = (searchQuery || '').trim().toLowerCase();
      if (!q) return;

      // 1. فحص باركود المنتج المباشر أولاً
      const matchedProduct = products.find(p => p.barcode && p.barcode.trim().toLowerCase() === q);
      if (matchedProduct) {
        if (matchedProduct.productType === 'raw_material') {
          alert('هذا الصنف مسجل كمادة خام (استهلاك صالون) وغير متاح للبيع المباشر.');
          return;
        }
        addToCart({
          ...matchedProduct,
          _isProduct: true,
          displayPrice: matchedProduct.sellPrice || 0,
          originalPrice: matchedProduct.sellPrice || 0
        });
        setSearchQuery('');
        return;
      }

      // 2. فحص باركود الخدمة
      const matchedService = items.find(s => s.barcode && s.barcode.trim().toLowerCase() === q);
      if (matchedService) {
        const isForePrice = Boolean(isForeignerClient && ((matchedService.foreignerPrice && Number(matchedService.foreignerPrice) > 0) || (activeBranchId && matchedService.branchForeignerPrices?.[activeBranchId])));
        const origPrice = isMultiPricingEnabled
          ? getServicePrice(matchedService, selectedPriceTier)
          : getServicePrice(matchedService, activeBranchId, isForeignerClient);
        const rawDisc = Number(matchedService.discountPrice);
        const hasDisc = !isForePrice && !isNaN(rawDisc) && rawDisc > 0 && rawDisc < origPrice;
        const effPrice = hasDisc ? rawDisc : origPrice;

        addToCart({
          ...matchedService,
          _isProduct: false,
          isForeignerPrice: isForePrice,
          displayPrice: effPrice,
          originalPrice: origPrice
        });
        setSearchQuery('');
        return;
      }

      // 3. إذا كان هناك عنصر وحيد مطابق في قائمة البحث الحالية، إضافته فوراً
      if (filteredItems.length === 1) {
        addToCart(filteredItems[0]);
        setSearchQuery('');
      }
    }
  };


  const setDirectQuantity = (cartId: string, val: string | number) => {
    setCart(prev => prev.map(c => {
      if (c.cartId === cartId) {
        if (val === '') {
          return { ...c, quantity: '' as any };
        }
        const parsed = parseInt(String(val), 10);
        const newQty = isNaN(parsed) || parsed < 1 ? 1 : parsed;
        return { ...c, quantity: newQty };
      }
      return c;
    }));
  };

  const updateQuantity = (cartId: string, delta: number) => {
    setCart(cart.map(c => {
      if (c.cartId === cartId) {
        const curQ = Number(c.quantity) || 1;
        const newQ = Math.max(1, curQ + delta);
        return { ...c, quantity: newQ };
      }
      return c;
    }));
  };

  const handleUpdateLineDiscount = (cartId: string, discValStr: string) => {
    setCart(prev => prev.map(c => {
      if (c.cartId !== cartId) return c;

      const qty = Math.max(1, Number(c.quantity) || 1);
      const curPrice = getCartItemPrice(c);
      const existingLineDisc = Number(c.discount || c.item?.discount) || 0;
      const origPrice = Number(c.originalPrice || c.item?.originalPrice || (curPrice + (existingLineDisc > 0 ? existingLineDisc / qty : 0)));

      if (discValStr === '') {
        return {
          ...c,
          discount: undefined,
          originalPrice: undefined,
          price: origPrice,
          item: {
            ...c.item,
            price: origPrice,
            displayPrice: origPrice,
            originalPrice: undefined,
            discount: undefined
          }
        };
      }

      const inputVal = parseFloat(discValStr);
      const lineDisc = isNaN(inputVal) || inputVal < 0 ? 0 : Math.min(origPrice * qty, inputVal);
      const perUnitDisc = lineDisc > 0 ? lineDisc / qty : 0;
      const effectivePrice = Math.max(0, origPrice - perUnitDisc);

      return {
        ...c,
        discount: lineDisc > 0 ? lineDisc : undefined,
        originalPrice: lineDisc > 0 ? origPrice : undefined,
        price: effectivePrice,
        item: {
          ...c.item,
          price: effectivePrice,
          displayPrice: effectivePrice,
          originalPrice: lineDisc > 0 ? origPrice : undefined,
          discount: lineDisc > 0 ? lineDisc : undefined
        }
      };
    }));

    // If a line discount was entered, clear overall invoice discount immediately
    if (parseFloat(discValStr) > 0) {
      setDiscount({ type: 'fixed', value: 0 });
    }
  };

  const updateEmployee = (cartId: string, employeeId: string) => {
    setCart(cart.map(c => c.cartId === cartId ? { ...c, employeeId } : c));
  };

  const updateReferralEmployee = (cartId: string, referralEmployeeId: string) => {
    setCart(cart.map(c => c.cartId === cartId ? { ...c, referralEmployeeId } : c));
  };

  const removeFromCart = (cartId: string) => {
    if (!canVoidCart) {
      alert('عذراً، حذف البنود من السلة أو إلغاء الفاتورة يتطلب صلاحية الإلغاء وحذف البنود.');
      return;
    }
    setCart(cart.filter(c => c.cartId !== cartId));
  };

  if (!effectiveIsShiftOpen) {
    return (
      <div className="flex flex-col h-full w-full bg-slate-50 items-center justify-center p-6 text-center">
        <div className="bg-white p-10 rounded-3xl shadow-sm border border-slate-200 max-w-md w-full">
          <div className="w-20 h-20 bg-red-50 text-red-500 rounded-full flex items-center justify-center mx-auto mb-6">
            <X size={40} />
          </div>
          <h2 className="text-2xl font-bold text-slate-800 mb-2">الوردية مغلقة</h2>
          <p className="text-slate-500 mb-8 leading-relaxed">
            الرجاء فتح وردية جديدة من لوحة التحكم لتتمكن من إضافة الفواتير والمبيعات.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col lg:flex-row w-full bg-slate-50 overflow-y-auto lg:overflow-hidden lg:h-full">
      {/* Right Section: Items Grid */}
      <div className="order-2 lg:order-none flex-none lg:flex-1 flex flex-col p-4 lg:p-6 lg:overflow-hidden">
        {/* Banner وضع تعديل الفاتورة */}
        {editingInvoice && (
          <div className="mb-3 bg-amber-50 border border-amber-200 text-amber-900 px-3.5 py-2.5 rounded-2xl flex items-center justify-between gap-3 text-xs shadow-xs animate-in fade-in">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-500 animate-pulse shrink-0" />
              <div className="min-w-0">
                <span className="font-black text-amber-800">أنت في وضع تعديل الفاتورة رقم: <span className="font-mono bg-amber-100 px-1.5 py-0.5 rounded text-amber-900 font-bold">{editingInvoice.id}</span></span>
                <span className="text-slate-600 mr-2 text-[11px] hidden sm:inline">
                  (تعديل الخدمات/المنتجات/الموظفين/الخصم/العميل - سيتم تحديث الخزائن بدقة ولن تُكرر المبالغ)
                </span>
              </div>
            </div>
            <button
              onClick={() => {
                if (window.confirm('هل تريد إلغاء وضع تعديل الفاتورة وتفريغ السلة؟')) {
                  setEditingInvoice(null);
                  clearBooking();
                }
              }}
              className="bg-white hover:bg-amber-100 text-rose-600 border border-amber-200 px-2.5 py-1 rounded-xl text-xs font-bold shrink-0 transition-colors cursor-pointer shadow-xs"
            >
              إلغاء التعديل
            </button>
          </div>
        )}

        {/* Search & Action Bar - زر قائمة إجراءات على يمين خانة البحث */}
        <div className="flex items-center gap-1.5 sm:gap-2 mb-3 lg:mb-4 w-full flex-nowrap overflow-x-visible">
          {/* زر فاتورة جديدة - يظهر قبل زر إجراءات */}
          <button
            type="button"
            onClick={handleNewInvoice}
            className="h-10 bg-emerald-600 hover:bg-emerald-500 text-white px-3 sm:px-3.5 rounded-xl text-xs font-black flex items-center gap-1.5 shadow-md shadow-emerald-700/25 border border-emerald-700 transition-all active:scale-95 cursor-pointer shrink-0 whitespace-nowrap"
            title="بدء فاتورة جديدة (سيتم تعليق الفاتورة الحالية تلقائياً إن وجدت)"
          >
            <FilePlus2 size={16} className="shrink-0 text-emerald-100" />
            <span>فاتورة جديدة</span>
          </button>

          {/* زر قائمة إجراءات - على يمين صندوق البحث */}
          <div className="relative shrink-0" ref={actionsMenuRef}>
            <button
              type="button"
              onClick={() => setIsActionsMenuOpen(prev => !prev)}
              className="h-10 bg-indigo-700 hover:bg-indigo-800 text-white px-3.5 sm:px-4 rounded-xl text-xs font-black flex items-center gap-2 shadow-md shadow-indigo-700/25 border border-indigo-800 transition-all cursor-pointer shrink-0 whitespace-nowrap active:scale-95"
              title="قائمة إجراءات سريعة (سلف، إجازات، خصومات، مكافآت، مصروفات، دوام)"
            >
              <SlidersHorizontal size={16} className="shrink-0 text-amber-300 stroke-[2.5]" />
              <span className="text-white font-black tracking-wide">إجراءات</span>
              <ChevronDown size={14} className={`text-indigo-200 transition-transform duration-200 ${isActionsMenuOpen ? 'rotate-180' : ''}`} />
            </button>

            {/* Dropdown Menu */}
            {isActionsMenuOpen && (
              <div 
                className="absolute right-0 top-full mt-1.5 w-60 sm:w-64 bg-white rounded-2xl shadow-2xl border border-slate-200 py-2 z-50 animate-in fade-in zoom-in-95 duration-150 divide-y divide-slate-100"
                dir="rtl"
              >
                {/* قسم الموظفين والرواتب */}
                <div className="px-1.5 py-1 space-y-0.5">
                  <div className="px-2.5 py-1 text-[10px] font-black text-slate-400 uppercase tracking-wider">
                    إجراءات الموظفين
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setIsActionsMenuOpen(false);
                      handleOpenAdvanceModal();
                    }}
                    className="w-full text-right px-2.5 py-2 hover:bg-amber-50/80 rounded-xl flex items-center gap-2.5 text-xs font-bold text-slate-700 hover:text-amber-900 transition-colors cursor-pointer group"
                  >
                    <div className="w-7 h-7 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                      <Banknote size={15} />
                    </div>
                    <div>
                      <div className="font-black text-slate-800 group-hover:text-amber-950">إضافة سلفة لموظف</div>
                      <div className="text-[10px] text-slate-400">صرف سلفة نقدية على الراتب وسند حراري</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsActionsMenuOpen(false);
                      handleOpenLeaveModal();
                    }}
                    className="w-full text-right px-2.5 py-2 hover:bg-blue-50/80 rounded-xl flex items-center gap-2.5 text-xs font-bold text-slate-700 hover:text-blue-900 transition-colors cursor-pointer group"
                  >
                    <div className="w-7 h-7 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                      <CalendarCheck size={15} />
                    </div>
                    <div>
                      <div className="font-black text-slate-800 group-hover:text-blue-950">إضافة إجازة</div>
                      <div className="text-[10px] text-slate-400">إجازة اعتيادية أو بدون أجر</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsActionsMenuOpen(false);
                      handleOpenPenaltyModal();
                    }}
                    className="w-full text-right px-2.5 py-2 hover:bg-rose-50/80 rounded-xl flex items-center gap-2.5 text-xs font-bold text-slate-700 hover:text-rose-900 transition-colors cursor-pointer group"
                  >
                    <div className="w-7 h-7 rounded-lg bg-rose-100 text-rose-700 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                      <MinusCircle size={15} />
                    </div>
                    <div>
                      <div className="font-black text-slate-800 group-hover:text-rose-950">خصم / جزاء</div>
                      <div className="text-[10px] text-slate-400">استقطاع مبلغ نقدي أو خصم أيام</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsActionsMenuOpen(false);
                      handleOpenBonusModal();
                    }}
                    className="w-full text-right px-2.5 py-2 hover:bg-emerald-50/80 rounded-xl flex items-center gap-2.5 text-xs font-bold text-slate-700 hover:text-emerald-900 transition-colors cursor-pointer group"
                  >
                    <div className="w-7 h-7 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                      <Award size={15} />
                    </div>
                    <div>
                      <div className="font-black text-slate-800 group-hover:text-emerald-950">مكافأة تميز</div>
                      <div className="text-[10px] text-slate-400">صرف حافز أداء وتقدير مالي للموظف</div>
                    </div>
                  </button>
                </div>

                {/* قسم العمليات والوردية */}
                <div className="px-1.5 py-1 space-y-0.5">
                  <div className="px-2.5 py-1 text-[10px] font-black text-slate-400 uppercase tracking-wider">
                    الوردية والعمليات
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setIsActionsMenuOpen(false);
                      handleOpenScheduleModal();
                    }}
                    className="w-full text-right px-2.5 py-2 hover:bg-amber-50/80 rounded-xl flex items-center gap-2.5 text-xs font-bold text-slate-700 hover:text-amber-900 transition-colors cursor-pointer group"
                  >
                    <div className="w-7 h-7 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                      <Clock size={15} />
                    </div>
                    <div>
                      <div className="font-black text-slate-800 group-hover:text-amber-950">مواعيد الدوام</div>
                      <div className="text-[10px] text-slate-400">تعديل مواعيد حضور وانصراف الموظفين</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsActionsMenuOpen(false);
                      handleOpenQuickExpenseModal();
                    }}
                    className="w-full text-right px-2.5 py-2 hover:bg-rose-50/80 rounded-xl flex items-center gap-2.5 text-xs font-bold text-slate-700 hover:text-rose-900 transition-colors cursor-pointer group"
                  >
                    <div className="w-7 h-7 rounded-lg bg-rose-100 text-rose-700 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                      <Wallet size={15} />
                    </div>
                    <div>
                      <div className="font-black text-slate-800 group-hover:text-rose-950">المصروفات</div>
                      <div className="text-[10px] text-slate-400">تسجيل مصروف وسند صرف سريع من الخزينة</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsActionsMenuOpen(false);
                      setShowAttendanceModal(true);
                    }}
                    className="w-full text-right px-2.5 py-2 hover:bg-emerald-50/80 rounded-xl flex items-center gap-2.5 text-xs font-bold text-slate-700 hover:text-emerald-900 transition-colors cursor-pointer group"
                  >
                    <div className="w-7 h-7 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                      <UserCheck size={15} />
                    </div>
                    <div>
                      <div className="font-black text-slate-800 group-hover:text-emerald-950">الحضور والانصراف</div>
                      <div className="text-[10px] text-slate-400">تسجيل حضور وانصراف وردية اليوم</div>
                    </div>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* خانة البحث المرنة بحيث تملأ المساحة المتاحة دون دفع الأزرار */}
          <div className="relative flex-1 min-w-[130px] sm:min-w-[160px] max-w-xs">
            <Search className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
            <input 
              type="text"
              placeholder="ابحث بالاسم، السعر، أو الباركود..."
              className="w-full h-10 bg-white border border-slate-200 rounded-xl pr-8 pl-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all shadow-xs text-slate-700 truncate"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={handleSearchKeyDown}
            />
          </div>

          {/* زر مرتجع - يظهر قبل زر تقرير اليومية */}
          {canMakeSalesReturn && (
            <button
              type="button"
              onClick={() => {
                setPosReturnSearch('');
                setShowPOSReturnInvoicePicker(true);
              }}
              className="h-10 bg-rose-700 hover:bg-rose-800 text-white px-3 sm:px-3.5 rounded-xl text-xs font-black flex items-center gap-1.5 shadow-md shadow-rose-700/25 border border-rose-800 transition-all active:scale-95 cursor-pointer shrink-0 whitespace-nowrap"
              title="مرتجع مبيعات - تسجيل مرتجع لفاتورة وطباعة إشعار دائن"
            >
              <RotateCcw size={15} className="shrink-0 text-rose-100" />
              <span>مرتجع</span>
            </button>
          )}

          {/* زر تقرير أعمال اليوم بالكامل */}
          <button
            type="button"
            onClick={() => setShowDailyReportModal(true)}
            className="h-10 bg-white hover:bg-slate-100 border border-black text-black px-2.5 sm:px-3 rounded-xl text-xs font-black flex items-center gap-1.5 shadow-xs transition-all cursor-pointer shrink-0 whitespace-nowrap active:scale-95"
            title="عرض وطباعة تقرير أعمال اليوم بالكامل"
          >
            <TableProperties size={15} className="text-black shrink-0" />
            <span>تقرير اليومية</span>
          </button>

          {/* ملاحظات العميل العامة لطاقم العمل والاستقبال (من تفضيلات العميل) بجانب تقرير اليومية على سطرين بدون زيادة ارتفاع الشريط */}
          {selectedClient && selectedClient.preferences?.generalNotes?.trim() && (
            <button
              type="button"
              onClick={handleOpenPreferencesModal}
              className="h-10 max-h-10 flex-1 min-w-[200px] max-w-md flex items-center gap-2 px-2.5 py-1 rounded-xl bg-amber-50/90 hover:bg-amber-100/80 border border-amber-300 text-amber-950 text-right shadow-2xs transition-colors cursor-pointer overflow-hidden"
              title={selectedClient.preferences.generalNotes.trim()}
            >
              <MessageSquare size={14} className="text-amber-600 shrink-0" />
              <p className="flex-1 min-w-0 text-[11px] leading-[14px] font-bold text-amber-950 line-clamp-2 overflow-hidden">
                {selectedClient.preferences.generalNotes.trim()}
              </p>
            </button>
          )}
        </div>

        
        {/* Type Toggle & Multi-Pricing Radio & Bulk Barber Assignment */}
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2 lg:mb-4 bg-white p-2 rounded-xl shadow-sm border border-slate-100">
          {/* تصغير زري الخدمات والمنتجات ومستوى السعر */}
          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center gap-1.5">
              <button 
                type="button"
                onClick={() => { setItemTypeFilter('service'); setSelectedCategory('all'); }} 
                className={`px-3 sm:px-4 py-1.5 sm:py-2 text-xs sm:text-sm rounded-lg font-bold transition-all flex justify-center items-center gap-1.5 cursor-pointer ${itemTypeFilter === 'service' ? 'bg-primary text-white shadow-md' : 'text-slate-600 bg-slate-50 hover:bg-slate-100'}`}
              >
                <Scissors size={isMultiPricingEnabled ? 15 : 18} /> الخدمات
              </button>
              <button 
                type="button"
                onClick={() => { setItemTypeFilter('product'); setSelectedCategory('all'); }} 
                className={`px-3 sm:px-4 py-1.5 sm:py-2 text-xs sm:text-sm rounded-lg font-bold transition-all flex justify-center items-center gap-1.5 cursor-pointer ${itemTypeFilter === 'product' ? 'bg-primary text-white shadow-md' : 'text-slate-600 bg-slate-50 hover:bg-slate-100'}`}
              >
                <Package size={isMultiPricingEnabled ? 15 : 18} /> المنتجات
              </button>
              {canReorderPosItems && (
                <button
                  type="button"
                  onClick={() => isSortMode ? setIsSortMode(false) : handleEnterSortMode()}
                  className={`px-2.5 sm:px-3 py-1.5 sm:py-2 text-xs rounded-lg font-bold transition-all flex items-center gap-1.5 cursor-pointer border ${
                    isSortMode
                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-md'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50 hover:text-indigo-700 hover:border-indigo-300'
                  }`}
                  title="تعديل ترتيب عرض الخدمات والمنتجات في هذا الفرع"
                >
                  <ArrowUpDown size={14} />
                  <span>{isSortMode ? 'إغلاق الترتيب' : 'تعديل الترتيب'}</span>
                </button>
              )}
            </div>

            {/* راديو بوتون لاختيار مستوى السعر (1، 2، 3) بجانبهم */}
            {isMultiPricingEnabled && (
              <div className="flex items-center gap-1.5 sm:gap-2 bg-slate-50 px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-lg border border-slate-200 shadow-2xs">
                <span className="text-[11px] sm:text-xs font-bold text-slate-500 whitespace-nowrap">السعر:</span>
                <div className="flex items-center gap-1 sm:gap-1.5">
                  {([1, 2, 3] as const).map(tier => {
                    const isChecked = selectedPriceTier === tier;
                    return (
                      <label
                        key={tier}
                        onClick={() => handleSelectPriceTier(tier)}
                        className={`flex items-center gap-1 px-2 py-0.5 sm:py-1 rounded-md text-xs font-bold cursor-pointer transition-all border select-none ${
                          isChecked 
                            ? 'bg-primary text-white border-primary shadow-xs' 
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                        title={`السعر ${tier}`}
                      >
                        <input
                          type="radio"
                          name="pos_price_tier"
                          value={tier}
                          checked={isChecked}
                          onChange={() => handleSelectPriceTier(tier)}
                          className="w-3.5 h-3.5 accent-primary cursor-pointer"
                        />
                        <span className="text-xs font-black">{tier}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* تعيين منفذ جميع خدمات السلة دفعة واحدة - تم نقله هنا لعدم التأثير على مساحة السلة */}
          <div className="flex items-center gap-1.5 bg-gradient-to-r from-indigo-50/90 to-purple-50/90 border border-indigo-200/80 px-2.5 py-1 rounded-xl shadow-2xs">
            <span className="text-xs font-black text-indigo-950 flex items-center gap-1 shrink-0 whitespace-nowrap">
              <Scissors size={13} className="text-indigo-600 stroke-[2.5]" />
              <span>منفذ الخدمات:</span>
            </span>
            <select
              value={bulkBarberId}
              onChange={(e) => setBulkBarberId(e.target.value)}
              className="text-xs bg-white border border-indigo-200 text-indigo-950 font-bold rounded-lg px-2.5 py-1 outline-none focus:border-indigo-600 focus:ring-1 focus:ring-indigo-600 shadow-2xs cursor-pointer transition-colors w-40 sm:w-48"
            >
              <option value="">اختر الموظف (حلاق / كوافير)...</option>
              {performerEmployees.map(emp => (
                <option key={emp.id} value={emp.id}>
                  {emp.name} {emp.role ? `(${emp.role})` : ''}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleApplyBulkBarber}
              disabled={!bulkBarberId}
              className="bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 disabled:hover:bg-indigo-600 text-white text-xs font-black px-3 py-1 rounded-lg shadow-xs transition-all active:scale-95 cursor-pointer shrink-0 flex items-center gap-1"
              title="تعبئة جميع الخدمات في السلة بنفس اسم الموظف كمنفذ للخدمة"
            >
              <UserCheck size={13} className="shrink-0" />
              <span>إضافة</span>
            </button>
          </div>
        </div>

        {/* Categories Bar */}
        <div className="flex items-center gap-2 overflow-x-auto pb-2 lg:pb-4 no-scrollbar">
          {/* زر الكل (All) دائماً في البداية */}
          <button
            onClick={() => setSelectedCategory('all')}
            className={`whitespace-nowrap px-6 py-2.5 rounded-full font-bold text-sm transition-all shadow-sm border cursor-pointer ${
              selectedCategory === 'all' 
                ? 'bg-primary border-primary text-white shadow-primary/20' 
                : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            الكل
          </button>

          {/* أزرار التصنيفات التابعة للتبويب النشط */}
          {activeCategories.map(cat => (
            <button
              key={cat.id}
              onClick={() => setSelectedCategory(cat.id)}
              className={`whitespace-nowrap px-6 py-2.5 rounded-full font-bold text-sm transition-all shadow-sm border cursor-pointer ${
                selectedCategory === cat.id 
                  ? 'bg-primary border-primary text-white shadow-primary/20' 
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              {cat.name}
            </button>
          ))}
        </div>

        {/* شريط وضع تعديل الترتيب (مستقل للفرع الحالي) */}
        {isSortMode && (
          <div className="mb-2.5 p-2.5 sm:px-3.5 rounded-xl bg-indigo-50 border border-indigo-200 flex flex-wrap items-center justify-between gap-2 shadow-2xs">
            <div className="flex items-center gap-2 text-xs font-bold text-indigo-950">
              <ArrowUpDown size={15} className="text-indigo-600 shrink-0" />
              <span>وضع تعديل الترتيب: اسحب البطاقات أو استخدم الأسهم (خاص بهذا الفرع فقط)</span>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={handleSaveSortOrder}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center gap-1 shadow-xs transition-all cursor-pointer"
              >
                <Save size={13} />
                <span>حفظ الترتيب</span>
              </button>
              <button
                type="button"
                onClick={handleResetSortOrder}
                className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-amber-50 text-amber-800 border border-amber-300 text-xs font-bold flex items-center gap-1 transition-all cursor-pointer"
                title="إعادة الترتيب الافتراضي لهذا الفرع فقط"
              >
                <RotateCcw size={13} />
                <span>الترتيب الافتراضي</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsSortMode(false);
                  setDraggedSortItemId(null);
                  setDragOverSortItemId(null);
                }}
                className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-xs font-bold flex items-center gap-1 transition-all cursor-pointer"
              >
                <X size={13} />
                <span>إلغاء</span>
              </button>
            </div>
          </div>
        )}

        {/* Items Grid */}
        <div ref={itemsGridRef} className="lg:flex-1 lg:overflow-y-auto pr-2 custom-scrollbar">
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 lg:gap-4 pb-4 lg:pb-0">
            {filteredItems.map((item, visibleIdx) => {
              const isPriority = !item._isProduct && Boolean(item.isPriority);
              const customColor = item.cardColor || '#10b981';
              const isLight = isLightColor(customColor);
              const isBeingDragged = isSortMode && draggedSortItemId === item.id;
              const isDropTarget = isSortMode && dragOverSortItemId === item.id && draggedSortItemId !== item.id;

              return (
                <div 
                  key={item.id}
                  role="button"
                  tabIndex={0}
                  draggable={isSortMode}
                  onDragStart={(e) => {
                    if (!isSortMode) return;
                    setDraggedSortItemId(item.id);
                    try { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', item.id); } catch {}
                  }}
                  onDragOver={(e) => {
                    if (!isSortMode) return;
                    e.preventDefault();
                    if (dragOverSortItemId !== item.id) setDragOverSortItemId(item.id);
                  }}
                  onDragLeave={() => {
                    if (!isSortMode) return;
                    if (dragOverSortItemId === item.id) setDragOverSortItemId(null);
                  }}
                  onDrop={(e) => {
                    if (!isSortMode) return;
                    e.preventDefault();
                    const sourceId = draggedSortItemId || e.dataTransfer.getData('text/plain');
                    if (sourceId && sourceId !== item.id) {
                      moveSortItemToTarget(sourceId, item.id);
                    }
                    setDraggedSortItemId(null);
                    setDragOverSortItemId(null);
                  }}
                  onDragEnd={() => {
                    setDraggedSortItemId(null);
                    setDragOverSortItemId(null);
                  }}
                  onClick={() => {
                    if (!isSortMode) addToCart(item);
                  }}
                  onKeyDown={(e) => {
                    if (!isSortMode && (e.key === 'Enter' || e.key === ' ')) {
                      e.preventDefault();
                      addToCart(item);
                    }
                  }}
                  style={isPriority ? { backgroundColor: customColor, borderColor: customColor } : undefined}
                  className={`relative rounded-2xl p-3.5 pt-6 flex flex-col items-center justify-center text-center gap-2 transition-all group overflow-hidden select-none ${
                    isSortMode
                      ? 'cursor-grab active:cursor-grabbing ring-2 ring-indigo-300 border-2 border-dashed border-indigo-400'
                      : 'active:scale-95 cursor-pointer'
                  } ${
                    isBeingDragged ? 'opacity-45 scale-95' : ''
                  } ${
                    isDropTarget ? 'ring-4 ring-emerald-400 scale-[1.03]' : ''
                  } ${
                    isPriority 
                      ? 'shadow-md hover:shadow-xl hover:scale-[1.02] border-2 ring-1 ring-black/10' 
                      : 'bg-white border border-slate-200/80 shadow-xs hover:shadow-md hover:border-primary/30'
                  }`}
                >
                  {isSortMode && (
                    <div className="absolute top-1.5 left-1.5 right-1.5 flex items-center justify-between gap-1 z-20">
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-indigo-600 text-white text-[10px] font-black shadow-xs">
                        <GripVertical size={11} />
                        <span>{visibleIdx + 1}</span>
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={visibleIdx === 0}
                          onClick={(e) => { e.stopPropagation(); moveSortItemByOffset(item.id, -1); }}
                          className="w-6 h-6 rounded-md bg-white/95 hover:bg-indigo-600 hover:text-white text-indigo-700 border border-indigo-200 flex items-center justify-center shadow-xs disabled:opacity-35 cursor-pointer transition-colors"
                          title="تقديم خطوة"
                        >
                          <ChevronRight size={14} />
                        </button>
                        <button
                          type="button"
                          disabled={visibleIdx === filteredItems.length - 1}
                          onClick={(e) => { e.stopPropagation(); moveSortItemByOffset(item.id, 1); }}
                          className="w-6 h-6 rounded-md bg-white/95 hover:bg-indigo-600 hover:text-white text-indigo-700 border border-indigo-200 flex items-center justify-center shadow-xs disabled:opacity-35 cursor-pointer transition-colors"
                          title="تأخير خطوة"
                        >
                          <ChevronLeft size={14} />
                        </button>
                      </div>
                    </div>
                  )}

                  {isPriority && !isSortMode && (
                    <div 
                      className="absolute top-1.5 right-1.5 px-2 py-0.5 rounded-full text-[10px] font-black flex items-center gap-1 shadow-xs border z-10"
                      style={{
                        backgroundColor: isLight ? 'rgba(0, 0, 0, 0.16)' : 'rgba(255, 255, 255, 0.22)',
                        color: isLight ? '#0f172a' : '#ffffff',
                        borderColor: isLight ? 'rgba(0, 0, 0, 0.25)' : 'rgba(255, 255, 255, 0.4)'
                      }}
                    >
                      <Star size={11} className={isLight ? 'text-amber-600 fill-amber-600' : 'text-amber-300 fill-amber-300'} />
                      <span>سريعة</span>
                    </div>
                  )}

                  <div 
                    className="w-12 h-12 rounded-2xl flex items-center justify-center transition-transform group-hover:scale-110 shadow-2xs overflow-hidden shrink-0"
                    style={isPriority ? { 
                      backgroundColor: isLight ? 'rgba(0, 0, 0, 0.08)' : 'rgba(255, 255, 255, 0.2)', 
                      color: isLight ? '#0f172a' : '#ffffff' 
                    } : { 
                      backgroundColor: '#f1f5f9', 
                      color: '#0f766e' 
                    }}
                  >
                    {item.imageUrl ? (
                      <img src={item.imageUrl} alt={item.name} className="w-full h-full object-cover rounded-2xl" />
                    ) : (
                      item._isProduct ? <Package size={22} /> : <Scissors size={22} />
                    )}
                  </div>

                  <div className="w-full">
                    <h4 
                      className="font-extrabold text-xs mb-1 leading-tight line-clamp-2"
                      style={{ color: isPriority ? (isLight ? '#0f172a' : '#ffffff') : '#1e293b' }}
                    >
                      {item.name}
                    </h4>
                    {item.barcode && (
                      <div className="flex justify-center mb-1">
                        <span 
                          className="inline-flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.5 rounded"
                          style={{
                            backgroundColor: isPriority ? (isLight ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.2)') : '#f1f5f9',
                            color: isPriority ? (isLight ? '#334155' : 'rgba(255,255,255,0.9)') : '#64748b'
                          }}
                        >
                          <Barcode size={10} />
                          <span>{item.barcode}</span>
                        </span>
                      </div>
                    )}
                    {item.isForeignerPrice ? (
                      <div className="flex flex-col items-center">
                        <p 
                          className="font-black text-xs font-mono"
                          style={{ color: isPriority ? (isLight ? '#047857' : '#a7f3d0') : '#0f766e' }}
                        >
                          {item.displayPrice} {settings.currency}
                        </p>
                        <span 
                          className="text-[9px] font-bold px-1.5 py-0.2 rounded mt-0.5"
                          style={{
                            backgroundColor: isPriority ? (isLight ? 'rgba(0,0,0,0.1)' : 'rgba(255,255,255,0.25)') : '#fef3c7',
                            color: isPriority ? (isLight ? '#78350f' : '#fef3c7') : '#92400e'
                          }}
                        >
                          سعر أجنبي
                        </span>
                      </div>
                    ) : item.hasDiscount ? (
                      <div className="flex flex-col items-center">
                        <p 
                          className="font-black text-xs font-mono"
                          style={{ color: isPriority ? (isLight ? '#047857' : '#a7f3d0') : '#059669' }}
                        >
                          {item.discountPrice} {settings.currency}
                        </p>
                        <p 
                          className="text-[10px] line-through font-mono"
                          style={{ color: isPriority ? (isLight ? '#64748b' : 'rgba(255, 255, 255, 0.65)') : '#94a3b8' }}
                        >
                          {item.originalPrice} {settings.currency}
                        </p>
                      </div>
                    ) : (
                      <p 
                        className="font-extrabold text-xs font-mono"
                        style={{ color: isPriority ? (isLight ? '#0f172a' : '#ffffff') : '#0f766e' }}
                      >
                        {item.originalPrice} {settings.currency}
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Left Section: Cart & Payment (Enlarged & Re-engineered) */}
      <div className="order-1 lg:order-none w-full lg:w-[420px] lg:max-w-[460px] bg-white border-b lg:border-b-0 lg:border-r border-slate-200 shadow-xl z-10 flex flex-col lg:h-full lg:overflow-hidden">
        
        {/* Banner وضع تعديل الفاتورة في السلة */}
        {editingInvoice && (
          <div className="bg-amber-500 text-white p-2.5 px-3 flex items-center justify-between gap-2 text-xs font-bold shrink-0 shadow-inner border-b border-amber-600 animate-in slide-in-from-top-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="bg-white/20 px-1.5 py-0.5 rounded text-[10px]">تعديل فاتورة</span>
              <span className="truncate font-mono">#{editingInvoice.id}</span>
              <span className="text-[10px] bg-amber-700/60 px-1.5 py-0.5 rounded">
                {editingInvoice.date.split('T')[0]}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                if (window.confirm('هل تريد إلغاء وضع تعديل الفاتورة وتفريغ السلة؟')) {
                  setEditingInvoice(null);
                  clearBooking();
                }
              }}
              className="bg-white text-amber-800 hover:bg-amber-50 px-2 py-0.5 rounded-lg text-[11px] font-black shrink-0 transition-colors cursor-pointer shadow-xs"
            >
              إلغاء التعديل
            </button>
          </div>
        )}

        {/* 1. Top Quick Action Bar: Hold / Held Invoices Counter */}
        <div className="p-3 bg-slate-900 text-white flex items-center justify-between gap-2 shadow-xs shrink-0">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={cart.length === 0}
              onClick={handleHoldCurrentInvoice}
              className="bg-slate-800 hover:bg-slate-700 disabled:opacity-40 disabled:hover:bg-slate-800 text-amber-400 border border-slate-700 px-3 py-1.5 rounded-xl text-xs font-black flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
              title="تعليق الفاتورة الحالية للعودة إليها لاحقاً"
            >
              <PauseCircle size={15} />
              <span>تعليق الفاتورة</span>
            </button>
          </div>

          {/* Held Invoices Button & Glowing Badge */}
          <button
            onClick={() => setShowHeldInvoicesModal(true)}
            className={`px-3 py-1.5 rounded-xl text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer ${
              heldInvoices.length > 0
                ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 ring-2 ring-amber-400/40 animate-pulse'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
            }`}
            title="عرض الفواتير المعلقة والمفتوحة"
          >
            <Layers size={15} />
            <span>الفواتير المعلقة</span>
            <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${heldInvoices.length > 0 ? 'bg-slate-950 text-amber-400' : 'bg-slate-700 text-slate-300'}`}>
              {heldInvoices.length}
            </span>
          </button>
        </div>

        {/* Active Held Invoice Banner */}
        {activeHeldInvoiceId && (
          <div className="px-3 py-2 bg-gradient-to-r from-amber-500/15 via-amber-400/10 to-amber-50 border-b border-amber-300 flex items-center justify-between gap-2 text-xs font-bold text-amber-950 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-500 animate-ping shrink-0" />
              <div className="truncate">
                <span className="font-black text-amber-900 inline-flex items-center gap-1">
                  <Zap size={13} className="text-amber-600 shrink-0" />
                  <span>فاتورة معلقة مفتوحة:</span>
                </span>
                <span className="mr-1 text-slate-800 font-semibold">
                  {selectedClient?.name || clientSearch || 'عميل نقدي'}
                </span>
              </div>
            </div>
            <button
              onClick={handleHoldCurrentInvoice}
              className="bg-amber-600 hover:bg-amber-700 text-white px-2.5 py-1 rounded-xl text-[11px] font-black cursor-pointer shadow-xs transition-all active:scale-95 shrink-0 flex items-center gap-1"
              title="حفظ الفاتورة الحالية في الفواتير المعلقة وإفراغ شاشة الكاشير"
            >
              <PauseCircle size={13} />
              <span>حفظ كمعلقة والرجوع</span>
            </button>
          </div>
        )}

        {/* 2. Client Select Header */}
        <div className="p-3 border-b border-slate-100 bg-slate-50/80 shrink-0">
          <div className="flex items-center gap-2">
            {!selectedClient ? (
              <div ref={searchContainerRef} className="relative flex-1 flex gap-2">
                <div className="relative flex-1">
                  <User className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                  <input 
                    type="text"
                    placeholder="رقم العميل للبحث أو الإضافة..."
                    className="w-full bg-white border border-slate-200 rounded-xl pr-9 pl-3 py-1.5 text-xs font-bold focus:outline-none focus:border-primary transition-colors font-mono"
                    value={clientSearch}
                    onFocus={() => setShowSuggestions(true)}
                    onChange={(e) => {
                      setClientSearch(e.target.value);
                      setShowSuggestions(true);
                      setHighlightedIndex(-1);
                    }}
                    onKeyDown={(e) => {
                      if (showSuggestions && phoneSuggestions.length > 0) {
                        if (e.key === 'ArrowDown') {
                          e.preventDefault();
                          setHighlightedIndex(prev => (prev < phoneSuggestions.length - 1 ? prev + 1 : 0));
                          return;
                        }
                        if (e.key === 'ArrowUp') {
                          e.preventDefault();
                          setHighlightedIndex(prev => (prev > 0 ? prev - 1 : phoneSuggestions.length - 1));
                          return;
                        }
                        if (e.key === 'Enter' && highlightedIndex >= 0 && phoneSuggestions[highlightedIndex]) {
                          e.preventDefault();
                          handleSelectClient(phoneSuggestions[highlightedIndex]);
                          return;
                        }
                        if (e.key === 'Escape') {
                          setShowSuggestions(false);
                          return;
                        }
                      }
                      if (e.key === 'Enter') {
                        handleClientSearch();
                      }
                    }}
                  />

                  {/* القائمة المنسدلة للإكمال التلقائي لأرقام العملاء */}
                  {showSuggestions && clientSearch.trim().length > 0 && (
                    <div className="absolute top-full right-0 left-0 mt-1.5 bg-white border border-slate-200 rounded-2xl shadow-2xl z-50 overflow-hidden max-h-72 flex flex-col animate-in fade-in-50 slide-in-from-top-2 duration-150">
                      <div className="p-2 bg-slate-50 border-b border-slate-100 flex items-center justify-between text-[11px] font-bold text-slate-500">
                        <span className="flex items-center gap-1.5">
                          <Zap size={12} className="text-amber-500" />
                          <span>عملاء الصالون المطابقون:</span>
                        </span>
                        <span className="px-1.5 py-0.5 rounded-full bg-slate-200 text-slate-700 font-mono text-[10px]">
                          {phoneSuggestions.length}
                        </span>
                      </div>

                      <div className="overflow-y-auto divide-y divide-slate-100 max-h-56 custom-scrollbar">
                        {phoneSuggestions.map((client, idx) => {
                          const isHighlighted = idx === highlightedIndex;
                          const tier = getClientTier(client, invoices, settings.tierSettings);
                          const cashbackVal = client.cashback !== undefined ? client.cashback : (client.loyaltyPoints || 0);
                          const isFromOtherBranch = !isClientInBranch(client, activeBranchId, branches);
                          const originBranch = branches.find(b => b.id === client.branchId || b.code === client.branchCode);

                          return (
                            <button
                              key={client.id}
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                handleSelectClient(client);
                              }}
                              onMouseEnter={() => setHighlightedIndex(idx)}
                              className={`w-full text-right p-2.5 flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                                isHighlighted ? 'bg-primary/10 text-primary' : 'hover:bg-slate-50'
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <div className="w-8 h-8 rounded-xl bg-slate-100 flex items-center justify-center font-bold text-xs text-slate-700 shrink-0">
                                  {client.name.charAt(0) || <User size={14} className="text-slate-400" />}
                                </div>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="font-extrabold text-xs text-slate-900 truncate">{client.name}</span>
                                    {isFromOtherBranch && (
                                      <span className="text-[8px] font-black px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300 shrink-0">
                                        زيارة جديدة (مسجل في {originBranch?.name || 'فرع آخر'})
                                      </span>
                                    )}
                                    {tier && (
                                      <span className={`text-[8px] font-black px-1.5 py-0.2 rounded-md ${tier.badgeBg} ${tier.badgeText} shrink-0`}>
                                        {tier.name}
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-[11px] font-mono font-bold text-slate-600 flex items-center gap-1" dir="ltr">
                                    <span>{client.phone}</span>
                                  </p>
                                </div>
                              </div>

                              <div className="text-left shrink-0">
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-lg bg-purple-50 text-purple-700 border border-purple-100 font-mono block">
                                  كاش باك: {cashbackVal.toFixed(0)} {settings.currency}
                                </span>
                              </div>
                            </button>
                          );
                        })}

                        {/* خيار تسجيل عميل جديد بالرقم المكتوب */}
                        <button
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            setShowSuggestions(false);
                            setNewClientForm(prev => ({ ...prev, phone: clientSearch.replace(/[^0-9]/g, '') }));
                            setShowAddClientModal(true);
                          }}
                          className="w-full text-right p-2.5 bg-emerald-50/70 hover:bg-emerald-100/80 text-emerald-800 flex items-center justify-between gap-2 transition-colors cursor-pointer text-xs font-bold"
                        >
                          <span className="flex items-center gap-1.5">
                            <Plus size={14} className="text-emerald-600" />
                            <span>إضافة عميل جديد بالرقم: <strong className="font-mono" dir="ltr">{clientSearch}</strong></span>
                          </span>
                          <span className="text-[10px] bg-emerald-200/80 text-emerald-900 px-2 py-0.5 rounded-full font-bold">
                            تسجيل جديد +
                          </span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
                <button onClick={handleClientSearch} className="bg-primary hover:bg-primary-dark text-white px-3 py-1.5 rounded-xl text-xs font-bold transition-colors">
                  بحث
                </button>
              </div>
            ) : (
              <div className="flex-1 bg-white border border-slate-200 rounded-xl px-2 py-1 shadow-2xs animate-in fade-in">
                {/* سطر واحد مضغوط: الأيقونة + الاسم المصغّر + الموبايل + المستوى + كاش باك + أيقونة التفضيلات + إغلاق */}
                <div className="flex items-center justify-between gap-1.5 flex-nowrap">
                  <div className="flex items-center gap-1.5 min-w-0 flex-1 overflow-hidden">
                    <div className={`w-5 h-5 rounded-md flex items-center justify-center font-black text-[10px] text-white shadow-2xs shrink-0 ${
                      clientTier?.id === 'royal' ? 'bg-gradient-to-br from-purple-600 to-indigo-700' :
                      clientTier?.id === 'vip' ? 'bg-gradient-to-br from-amber-500 to-amber-600 text-slate-950' :
                      clientTier?.id === 'distinguished' ? 'bg-gradient-to-br from-blue-600 to-indigo-600' : 'bg-slate-900'
                    }`}>
                      {clientTier ? clientTier.icon : selectedClient.name.charAt(0)}
                    </div>
                    <p className="text-[11px] font-black text-slate-900 truncate max-w-[85px] shrink" title={selectedClient.name}>
                      {selectedClient.name}
                    </p>
                    <span className="text-[10px] font-mono font-bold text-slate-500 shrink-0" dir="ltr">
                      {selectedClient.phone}
                    </span>
                    {clientTier && (
                      <span
                        className={`text-[9px] font-black px-1.5 py-0.2 rounded-full border shrink-0 ${clientTier.badgeBg} ${clientTier.badgeText} ${clientTier.badgeBorder}`}
                        title={clientTierProgression && !clientTierProgression.isMaxTier && clientTierProgression.nextTier
                          ? `متبقي ${clientTierProgression.amountNeeded.toFixed(0)} ${settings.currency} للترقية إلى ${clientTierProgression.nextTier.name}`
                          : clientTier.name}
                      >
                        {clientTier.name}{clientTier.discountPercentage > 0 ? ` (${clientTier.discountPercentage}%)` : ''}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <span className="text-[9px] font-bold text-purple-700 bg-purple-50 border border-purple-200/80 px-1.5 py-0.5 rounded-md whitespace-nowrap" title="رصيد الكاش باك">
                      كاش باك: <strong className="font-mono">{(selectedClient.cashback !== undefined ? selectedClient.cashback : selectedClient.loyaltyPoints || 0).toFixed(1)}</strong>
                    </span>
                    {canEditSelectedClientBasic && (
                      <button
                        type="button"
                        onClick={handleOpenEditClientBasic}
                        className="w-6 h-6 rounded-md text-amber-700 hover:text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-200 flex items-center justify-center transition-all cursor-pointer shrink-0"
                        title="تعديل اسم ورقم هاتف هذا العميل"
                      >
                        <Edit3 size={11} className="text-amber-600" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleOpenPreferencesModal}
                      className="relative w-6 h-6 rounded-md text-indigo-700 hover:text-indigo-900 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 flex items-center justify-center transition-all cursor-pointer shrink-0"
                      title="عرض وتعديل تفضيلات العميل"
                    >
                      <Sliders size={11} className="text-indigo-600" />
                      {selectedClient.preferences && Object.values(selectedClient.preferences).some(v => !!v) && (
                        <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-500 ring-1 ring-white" />
                      )}
                    </button>
                    <button
                      onClick={() => { setSelectedClient(null); setClientSearch(''); setDiscount({ type: 'fixed', value: 0 }); }}
                      className="text-slate-400 hover:text-red-500 p-0.5 transition-colors cursor-pointer shrink-0"
                      title="إزالة العميل"
                    >
                      <X size={13} />
                    </button>
                  </div>
                </div>
              </div>
            )}
            
            {activeQueueNumber && (
              <div className="flex items-center gap-1.5 bg-amber-500/10 text-amber-700 px-2.5 py-1 rounded-xl border border-amber-500/30 text-xs font-black font-mono">
                <Ticket size={12} className="text-amber-700" />
                <span>دور #{activeQueueNumber}</span>
                <button 
                  type="button" 
                  onClick={() => setActiveQueueNumber(null)} 
                  className="hover:text-red-600 cursor-pointer"
                  title="إخفاء شارة الدور"
                >
                  <X size={13} />
                </button>
              </div>
            )}
            
            {(initialBooking || activeBookingId) && (
              <button onClick={clearBooking} title="إلغاء الحجز الحالي" className="p-2 bg-red-50 text-red-500 rounded-lg hover:bg-red-100 transition-colors">
                <X size={16} />
              </button>
            )}
          </div>
          {(initialBooking || activeBookingId || advanceDeduction > 0) && (
            <div className="flex flex-col gap-1 mt-1.5">
              <div className="bg-emerald-50 text-emerald-800 text-[11px] px-3 py-1.5 rounded-xl font-bold flex justify-between items-center border border-emerald-200">
                <span className="flex items-center gap-1.5">
                  <Wallet size={13} className="text-emerald-700" />
                  <span>المدفوع مقدماً (عربون الحجز):</span>
                </span>
                <span className="font-mono text-xs font-black text-emerald-700">-{(Number(advanceDeduction) || 0).toFixed(2)} {settings.currency}</span>
              </div>
              {activeAdvancePayments.length > 0 && (
                <div className="text-[10px] text-emerald-600 px-1 font-semibold flex flex-wrap gap-1">
                  {activeAdvancePayments.map((adv, idx) => (
                    <span key={adv.id || idx} className="bg-white/80 px-1.5 py-0.5 rounded border border-emerald-200">
                      {adv.treasuryName || adv.paymentMethod || 'دفعة'}: {adv.amount} {settings.currency}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>


        {/* 3. Cart Items List (Enlarged & Spacious) */}
        <div className="lg:flex-1 lg:overflow-y-auto p-3 space-y-2.5 custom-scrollbar bg-slate-50/40">
          {cart.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-slate-400 gap-2 p-6 text-center">
              <div className="w-16 h-16 rounded-full bg-slate-100 flex items-center justify-center text-slate-300">
                <Scissors size={36} strokeWidth={1.5} />
              </div>
              <p className="font-bold text-sm text-slate-600">الفاتورة فارغة</p>
              <p className="text-xs text-slate-400">اختر الخدمات أو المنتجات من القائمة لإضافتها للسلة</p>
            </div>
          ) : (
            cart.map(c => {
              const hasReferralCommission = c.type === 'service' && c.item.referralCommissionAmount;
              const isDiscountOpen = Boolean(expandedDiscountCartIds[c.cartId] || (Number(c.discount || 0) > 0));
              const isServiceMissingEmp = Boolean(
                settings.requireEmployeeForServices && 
                (c.type === 'service' || !c.type) && 
                (!c.employeeId || c.employeeId === 'any' || c.employeeId.trim() === '')
              );
              return (
                <div key={c.cartId} className="bg-white border border-slate-200/90 rounded-xl px-2.5 py-2 shadow-2xs flex flex-col gap-1.5 transition-all hover:border-slate-300">
                  {/* السطر 1: الاسم + السعر + الكمية + الحذف */}
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <h5 className="font-extrabold text-slate-900 text-xs leading-tight truncate max-w-[140px]" title={c.item.name}>{c.item.name}</h5>
                        {editingCartId === c.cartId ? (
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={customPriceInput}
                              onChange={e => setCustomPriceInput(e.target.value === '' ? '' : Number(e.target.value))}
                              className="w-14 px-1 py-0.2 border border-primary rounded text-[11px] font-bold text-slate-800"
                              autoFocus
                            />
                            <button
                              onClick={() => handleSaveCustomPrice(c.cartId)}
                              className="px-1.5 py-0.2 bg-primary text-white text-[10px] font-bold rounded"
                            >
                              حفظ
                            </button>
                            <button
                              onClick={() => setEditingCartId(null)}
                              className="px-0.5 text-slate-400 hover:text-slate-600 cursor-pointer flex items-center justify-center"
                            >
                              <X size={10} />
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1">
                            <span 
                              className={`text-primary font-black text-[11px] font-mono ${canEditItemPrice ? 'cursor-pointer hover:underline inline-flex items-center' : ''}`}
                              onClick={() => {
                                if (canEditItemPrice) {
                                  setEditingCartId(c.cartId);
                                  setCustomPriceInput(getCartItemPrice(c));
                                }
                              }}
                              title={canEditItemPrice ? "انقر لتعديل السعر في الفاتورة" : undefined}
                            >
                              {getCartItemPrice(c)} {settings.currency}
                              {canEditItemPrice && <Edit3 size={9} className="text-slate-400 mr-0.5" />}
                            </span>
                            {(Number(c.discount || c.item?.discount) > 0) && (
                              <span className="text-[9px] bg-rose-50 text-rose-700 border border-rose-200 font-extrabold px-1 rounded">
                                -{Number(c.discount || c.item?.discount).toFixed(0)}
                              </span>
                            )}
                            {c.quantity > 1 && (
                              <span className="text-[9px] text-slate-400 font-mono font-bold">
                                ({(getCartItemPrice(c) * (c.quantity || 1)).toFixed(0)})
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <div className="flex items-center bg-slate-100 border border-slate-200 rounded-md p-0.5">
                        <button onClick={() => updateQuantity(c.cartId, 1)} className="p-0.5 text-slate-700 hover:text-primary transition-colors cursor-pointer" title="زيادة الكمية"><Plus size={11} /></button>
                        <input
                          type="number"
                          min="1"
                          step="1"
                          value={c.quantity === '' ? '' : c.quantity}
                          onChange={(e) => setDirectQuantity(c.cartId, e.target.value)}
                          onBlur={() => {
                            if (!c.quantity || Number(c.quantity) < 1) {
                              setDirectQuantity(c.cartId, 1);
                            }
                          }}
                          className="w-8 text-center text-[11px] font-black font-mono bg-white border border-slate-200 rounded px-0.5 outline-none focus:border-primary text-slate-900"
                          title="الكمية"
                        />
                        <button onClick={() => updateQuantity(c.cartId, -1)} className="p-0.5 text-slate-700 hover:text-red-500 transition-colors cursor-pointer" title="إنقاص الكمية"><Minus size={11} /></button>
                      </div>
                      {canVoidCart ? (
                        <button onClick={() => removeFromCart(c.cartId)} className="text-slate-400 hover:text-red-500 p-0.5 transition-colors cursor-pointer" title="حذف البند من السلة">
                          <Trash2 size={13} />
                        </button>
                      ) : (
                        <span className="text-slate-300 p-0.5 cursor-not-allowed opacity-40" title="لا تملك صلاحية حذف البنود من السلة">
                          <Trash2 size={13} />
                        </span>
                      )}
                    </div>
                  </div>
                  
                  {/* السطر 2 المضغوط: [المنفذ ▾] + [إحالة ▾] + أيقونة خصم الخدمة (%) */}
                  <div className="flex items-center gap-1.5 pt-1 border-t border-slate-100">
                    {/* 1. المنفذ */}
                    <select 
                      className={`flex-1 min-w-0 text-[11px] rounded-lg px-1.5 py-1 outline-none cursor-pointer transition-all font-semibold ${
                        isServiceMissingEmp
                          ? 'bg-rose-50 border border-rose-400 text-rose-950 ring-1 ring-rose-300 focus:border-rose-600'
                          : 'bg-slate-50 border border-slate-200 text-slate-800 focus:border-primary'
                      }`}
                      value={c.employeeId}
                      onChange={(e) => updateEmployee(c.cartId, e.target.value)}
                      title={isServiceMissingEmp ? 'مطلوب تحديد الموظف المنفذ للسداد' : 'الفني المنفذ'}
                    >
                      <option value="">{isServiceMissingEmp ? 'المنفذ (مطلوب)*' : 'اختر المنفذ...'}</option>
                      {performerEmployees.map(emp => (
                        <option key={emp.id} value={emp.id}>{emp.name}</option>
                      ))}
                      {c.employeeId && !performerEmployees.some(e => e.id === c.employeeId) && (
                        <option value={c.employeeId}>
                          {employees.find(e => e.id === c.employeeId)?.name || c.employeeId}
                        </option>
                      )}
                    </select>

                    {/* 2. الإحالة (للخدمات فقط) */}
                    {c.type === 'service' && (
                      <select 
                        className="flex-1 min-w-0 text-[11px] bg-amber-50/60 border border-amber-200 rounded-lg px-1.5 py-1 outline-none focus:border-amber-500 cursor-pointer transition-colors text-amber-950 font-bold"
                        value={c.referralEmployeeId || ''}
                        onChange={(e) => updateReferralEmployee(c.cartId, e.target.value)}
                        title={hasReferralCommission ? `إحالة / فتح شغل (+${c.item.referralCommissionAmount}${c.item.referralCommissionType === 'fixed' ? '' : '%'})` : 'إحالة (فتح شغل)'}
                      >
                        <option value="">إحالة: لا يوجد</option>
                        {referralEmployees.map(emp => (
                          <option key={emp.id} value={emp.id}>{emp.name}</option>
                        ))}
                        {c.referralEmployeeId && !referralEmployees.some(e => e.id === c.referralEmployeeId) && (
                          <option value={c.referralEmployeeId}>
                            {employees.find(e => e.id === c.referralEmployeeId)?.name || c.referralEmployeeId}
                          </option>
                        )}
                      </select>
                    )}

                    {/* 3. زر أيقونة % لفتح خصم الخدمة عند الحاجة فقط */}
                    {(c.type === 'service' || c.type === 'product') && (
                      <button
                        type="button"
                        onClick={() => setExpandedDiscountCartIds(prev => ({ ...prev, [c.cartId]: !isDiscountOpen }))}
                        className={`h-7 px-1.5 rounded-lg border text-[10px] font-black flex items-center gap-0.5 shrink-0 cursor-pointer transition-all ${
                          Number(c.discount || 0) > 0
                            ? 'bg-rose-100 text-rose-800 border-rose-300'
                            : isDiscountOpen
                              ? 'bg-slate-200 text-slate-800 border-slate-300'
                              : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200'
                        }`}
                        title={hasOverallDiscount ? 'خصم البند معطل لوجود خصم شامل' : 'خصم على هذه الخدمة/المنتج'}
                      >
                        <Tag size={11} />
                        <span>%</span>
                      </button>
                    )}
                  </div>

                  {/* حقل خصم الخدمة (يظهر فقط عند النقر على أيقونة % أو وجود خصم مسجل) */}
                  {isDiscountOpen && (c.type === 'service' || c.type === 'product') && (
                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 text-xs">
                      <label className="text-[10px] font-bold text-rose-700 flex items-center gap-1 shrink-0">
                        <span>خصم {c.type === 'product' ? 'المنتج' : 'الخدمة'}:</span>
                        {hasOverallDiscount && (
                          <span className="text-[9px] text-amber-700 bg-amber-100/90 font-bold px-1 rounded border border-amber-300">
                            معطل (خصم شامل)
                          </span>
                        )}
                      </label>
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          min="0"
                          step="any"
                          disabled={hasOverallDiscount || !canApplyDiscount || !!appliedPromo || isRemedyInvoice || isWaselInvoice}
                          value={c.discount || ''}
                          onChange={(e) => handleUpdateLineDiscount(c.cartId, e.target.value)}
                          placeholder="0"
                          className="w-16 border border-slate-200 rounded px-1.5 py-0.5 text-center text-xs font-mono font-bold outline-none focus:border-rose-400 disabled:bg-slate-100 disabled:opacity-60 disabled:cursor-not-allowed"
                        />
                        <span className="text-[10px] text-slate-500 font-bold">{settings.currency}</span>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* 4. Compact Summary & Checkout Bottom Bar */}
        <div className="bg-white border-t border-slate-200 px-3 py-2 space-y-1.5 shadow-[0_-4px_20px_-10px_rgba(0,0,0,0.1)] shrink-0">
          
          {/* Compact Calculations Grid + Collapsible Coupon Button */}
          <div className="flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-1.5 text-slate-600">
              <span>المجموع:</span>
              <span className="font-bold font-mono text-slate-800">{subtotal.toFixed(2)} {settings.currency}</span>
            </div>

            <div className="flex items-center gap-1.5">
              <div className="flex items-center gap-1 text-slate-600" title={hasLineDiscounts ? "معطل لوجود خصم على مستوى الخدمات" : (appliedPromo ? "لا يُسمح بعمل خصم يدوي عند استخدام برومو كود" : (!canApplyDiscount ? "ليس لديك صلاحية لتعديل أو منح الخصم" : "خصم شامل على الفاتورة"))}>
                <span className="text-[11px]">خصم:</span>
                <input 
                  type="number" 
                  disabled={isRemedyInvoice || isWaselInvoice || !canApplyDiscount || !!appliedPromo || hasLineDiscounts}
                  value={(isRemedyInvoice || isWaselInvoice) ? subtotal : (appliedPromo || hasLineDiscounts ? 0 : (discount.value || ''))}
                  onChange={(e) => {
                    if (!canApplyDiscount || appliedPromo || hasLineDiscounts) return;
                    setDiscount({...discount, value: Number(e.target.value)});
                  }}
                  className="w-11 border border-slate-200 rounded px-1 py-0.5 text-center text-xs outline-none focus:border-primary disabled:bg-slate-100 disabled:opacity-60 disabled:cursor-not-allowed font-mono font-bold"
                  placeholder="0"
                />
                <select 
                  disabled={isRemedyInvoice || isWaselInvoice || !canApplyDiscount || !!appliedPromo || hasLineDiscounts}
                  value={discount.type}
                  onChange={(e) => {
                    if (!canApplyDiscount || appliedPromo || hasLineDiscounts) return;
                    setDiscount({...discount, type: e.target.value as 'percentage'|'fixed'});
                  }}
                  className="border border-slate-200 rounded px-0.5 py-0.5 text-[10px] outline-none cursor-pointer disabled:bg-slate-100 disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  <option value="fixed">{settings.currency}</option>
                  <option value="percentage">%</option>
                </select>
              </div>

              {!appliedPromo && (
                <button
                  type="button"
                  disabled={isRemedyInvoice || isWaselInvoice}
                  onClick={() => setShowPromoCodeInput(prev => !prev)}
                  className={`px-2 py-0.5 rounded-lg border text-[10px] font-black flex items-center gap-0.5 shrink-0 cursor-pointer transition-colors disabled:opacity-40 ${
                    showPromoCodeInput
                      ? 'bg-purple-600 text-white border-purple-600'
                      : 'bg-purple-50 text-purple-700 border-purple-200 hover:bg-purple-100'
                  }`}
                  title="إدخال برومو كود / كوبون خصم"
                >
                  <Tag size={10} />
                  <span>+ كوبون</span>
                </button>
              )}
            </div>
          </div>

          {(settings.vatEnabled || advanceDeduction > 0) && !isRemedyInvoice && !isWaselInvoice && (
            <div className="flex items-center justify-between gap-2 text-[10px]">
              {settings.vatEnabled && (
                <span className="text-slate-500 font-bold">
                  الضريبة ({settings.vatRate}%): <strong className="font-mono">{vatAmount.toFixed(2)}</strong>
                </span>
              )}
              {advanceDeduction > 0 && (
                <span className="text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200 font-bold">
                  عربون مدفوع: <strong className="font-mono">-{advanceDeduction.toFixed(2)} {settings.currency}</strong>
                </span>
              )}
            </div>
          )}

          {/* Collapsible Promo Code Input (only visible when toggled or applied) */}
          {(showPromoCodeInput || appliedPromo || promoError) && (
            <div className="bg-purple-50/70 border border-purple-200/80 rounded-xl p-1.5 flex flex-col gap-1">
              {!appliedPromo ? (
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={promoCodeInput}
                    disabled={isRemedyInvoice || isWaselInvoice}
                    onChange={e => setPromoCodeInput(e.target.value.toUpperCase())}
                    placeholder="برومو كود (مثل TEMO25)..."
                    className="flex-1 px-2 py-1 bg-white border border-purple-200 rounded-lg text-xs font-mono font-bold uppercase outline-none focus:border-purple-500 disabled:bg-slate-100 disabled:opacity-60"
                    onKeyDown={e => { if (e.key === 'Enter') handleApplyPromoCode(); }}
                    autoFocus
                  />
                  <button
                    type="button"
                    disabled={isRemedyInvoice || isWaselInvoice}
                    onClick={handleApplyPromoCode}
                    className="px-2.5 py-1 bg-purple-600 hover:bg-purple-700 disabled:bg-slate-300 text-white rounded-lg text-xs font-bold transition-all shadow-xs cursor-pointer"
                  >
                    تطبيق
                  </button>
                </div>
              ) : (
                <div className="flex items-center justify-between text-[11px] font-bold text-purple-900 bg-purple-100/80 px-2 py-1 rounded-lg">
                  <span className="flex items-center gap-1">
                    <Tag size={12} className="text-purple-700" />
                    <span>كود <strong>{appliedPromo.code}</strong> (-{promoDiscountAmount.toFixed(2)} {settings.currency})</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => { handleRemovePromo(); setShowPromoCodeInput(false); }}
                    className="text-purple-600 hover:text-red-600 p-0.5 cursor-pointer"
                    title="إلغاء البرومو كود"
                  >
                    <X size={12} />
                  </button>
                </div>
              )}
              {promoError && (
                <div className="text-[10px] text-red-600 font-bold flex items-center gap-1">
                  <AlertCircle size={11} />
                  <span>{promoError}</span>
                </div>
              )}
            </div>
          )}

          {/* Tier Discount Banner if active */}
          {!appliedPromo && clientTier && clientTier.discountPercentage > 0 && discount.value === clientTier.discountPercentage && discount.type === 'percentage' && !isRemedyInvoice && !isWaselInvoice && (
            <div className="text-[10px] font-black bg-amber-50 text-amber-900 px-2 py-0.5 rounded-lg border border-amber-300 flex items-center justify-between">
              <span>{clientTier.icon} خصم مستوى {clientTier.name}:</span>
              <span className="font-mono">-{manualDiscountAmount.toFixed(2)} {settings.currency} ({clientTier.discountPercentage}%)</span>
            </div>
          )}

          {isSubscriptionBlocked && (
            <div className="bg-rose-50 border border-rose-200 rounded-lg px-2 py-1 text-center">
              <div className="flex items-center justify-center gap-1 text-rose-700 font-black text-[10px]">
                <AlertCircle size={12} />
                <span>الاشتراك غير نشط (وضع القراءة فقط)</span>
              </div>
            </div>
          )}

          {/* تنبيه مضغوط في سطر واحد لإلزام تسجيل موظف لكل خدمة */}
          {hasUnassignedServices && (
            <div className="bg-rose-50 border border-rose-300 text-rose-900 rounded-lg px-2 py-1 flex items-center gap-1.5 text-[11px] font-bold">
              <AlertTriangle size={13} className="text-rose-600 shrink-0" />
              <span className="truncate">مطلوب تحديد المنفذ لـ ({unassignedServicesCount}) خدمة لتفعيل السداد</span>
            </div>
          )}

          <button 
            disabled={cart.length === 0 || isSubscriptionBlocked || hasUnassignedServices || isSubmittingPayment}
            onClick={() => {
              if (isSubmittingPayment) return;
              if (isSubscriptionBlocked) {
                alert('عذراً، لا يمكن إصدار فواتير جديدة نظراً لانتهاء الفترة التجريبية للصالون. يرجى تجديد الاشتراك مع الإدارة.');
                return;
              }
              if (hasUnassignedServices) {
                alert(`عذراً، تنص سياسة الصالون على إلزام تحديد الموظف المنفذ لجميع الخدمات المضافة قبل السداد (يوجد ${unassignedServicesCount} خدمة بدون موظف).`);
                return;
              }
              if (isWaselInvoice) {
                if (!waselRecipientName.trim()) {
                  alert('يرجى كتابة اسم الشخص الذي حصل على خدمات مجانية (واصل)');
                  setShowWaselModal(true);
                  return;
                }
                if (!waselReason.trim()) {
                  alert('يرجى كتابة ملاحظة وسبب تقديم الفاتورة مجاناً (واصل)');
                  setShowWaselModal(true);
                  return;
                }
              }
              if (cart.length > 0) {
                if (!tipEmployeeId) {
                  setTipEmployeeId(cart[0]?.employeeId || 'unspecified');
                }
                setShowPaymentModal(true);
              }
            }} 
            className={`w-full text-white font-black py-2.5 px-3 rounded-xl transition-all shadow-md flex items-center justify-between active:scale-[0.99] ${
              hasUnassignedServices
                ? 'bg-slate-300 text-slate-500 cursor-not-allowed shadow-none'
                : 'bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-200 disabled:text-slate-400 cursor-pointer'
            }`}
            title={hasUnassignedServices ? `يجب تعيين الموظف لجميع الخدمات المضافة (${unassignedServicesCount} خدمة متبقية)` : undefined}
          >
            <span className="flex items-center gap-1.5 text-xs">
              <CreditCard size={16} />
              <span>إتمام وسداد الفاتورة</span>
            </span>
            <span className={`text-sm font-black font-mono px-2.5 py-0.5 rounded-lg ${
              hasUnassignedServices ? 'bg-slate-400 text-white' : 'bg-emerald-700/60'
            }`}>
              {finalTotal.toFixed(2)} {settings.currency}
            </span>
          </button>
        </div>
      </div>

      {/* Payment Modal */}
      {showPaymentModal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden flex flex-col max-h-[90vh] relative">
            
            {/* حجب كامل للشاشة أثناء السداد يمنع أي ضغط بالخطأ أو تكرار عند بطء الإنترنت */}
            {isSubmittingPayment && (
              <div className="absolute inset-0 bg-slate-950/80 backdrop-blur-xs z-50 flex flex-col items-center justify-center p-6 text-center text-white select-none pointer-events-auto">
                <div className="w-14 h-14 rounded-full bg-emerald-500/20 border-2 border-emerald-400 flex items-center justify-center mb-4">
                  <Loader2 size={30} className="animate-spin text-emerald-400" />
                </div>
                <h4 className="text-base font-black mb-1.5 text-white">جاري سداد وتوثيق الفاتورة...</h4>
                <p className="text-xs text-slate-300 font-medium max-w-xs leading-relaxed">
                  يتم الآن ترحيل الحسابات وتوثيق الفاتورة، يرجى الانتظار ثوانٍ معدودة وعدم إغلاق النافذة لتجنب التكرار.
                </p>
              </div>
            )}

            <div className="p-4 border-b border-slate-100 flex justify-between items-center bg-slate-50">
              <h3 className="font-bold text-lg text-slate-800">طريقة الدفع وسداد الفاتورة</h3>
              <button 
                type="button"
                disabled={isSubmittingPayment}
                onClick={() => {
                  if (isSubmittingPayment) return;
                  setShowPaymentModal(false);
                }} 
                className="text-slate-400 hover:text-red-500 disabled:opacity-20 disabled:pointer-events-none transition-colors cursor-pointer"
              >
                <X size={20}/>
              </button>
            </div>
            
            <div className="p-6 overflow-y-auto space-y-4">
              <div className="text-center mb-2">
                <p className="text-slate-500 text-xs mb-0.5 font-bold">صافي المبلغ المطلوب سداده</p>
                <p className="text-3xl font-extrabold text-primary">{finalTotal.toFixed(2)} <span className="text-sm font-normal text-slate-500">{settings.currency}</span></p>
              </div>

              {/* خيارات الفاتورة الإضافية داخل نافذة السداد: إصلاح مجاني / واصل / صور قبل وبعد */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-3 flex-wrap">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input 
                      type="checkbox"
                      checked={isRemedyInvoice}
                      onChange={e => {
                        const checked = e.target.checked;
                        setIsRemedyInvoice(checked);
                        if (checked) setIsWaselInvoice(false);
                      }}
                      className="w-3.5 h-3.5 text-purple-600 rounded"
                    />
                    <span className="font-black text-purple-950 flex items-center gap-1">
                      <Wrench size={12} className="text-purple-700" />
                      <span>إصلاح مجاني (ضمان)</span>
                    </span>
                  </label>

                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input 
                      type="checkbox"
                      checked={isWaselInvoice}
                      onChange={e => {
                        const checked = e.target.checked;
                        setIsWaselInvoice(checked);
                        if (checked) {
                          setIsRemedyInvoice(false);
                          if (!waselRecipientName && selectedClient?.name) {
                            setWaselRecipientName(selectedClient.name);
                          }
                          setShowWaselModal(true);
                        }
                      }}
                      className="w-3.5 h-3.5 text-amber-600 rounded"
                    />
                    <span className="font-black text-amber-950 flex items-center gap-1">
                      <Gift size={12} className="text-amber-600" />
                      <span>واصل (مجاني)</span>
                    </span>
                  </label>
                </div>

                <div className="flex items-center gap-1.5">
                  <label className={`cursor-pointer px-2 py-1 rounded-lg text-[10px] font-black border transition-colors flex items-center gap-1 ${beforePhotoUrl ? 'bg-emerald-50 text-emerald-800 border-emerald-300' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'}`}>
                    <Camera size={11} className={beforePhotoUrl ? 'text-emerald-700' : 'text-slate-500'} />
                    <span>{beforePhotoUrl ? <span className="inline-flex items-center gap-0.5"><span>قبل</span><Check size={10} /></span> : '+ صورة قبل'}</span>
                    <input type="file" accept="image/*" onChange={e => handleInvoicePhotoUpload(e, 'before')} className="hidden" />
                  </label>
                  <label className={`cursor-pointer px-2 py-1 rounded-lg text-[10px] font-black border transition-colors flex items-center gap-1 ${afterPhotoUrl ? 'bg-emerald-50 text-emerald-800 border-emerald-300' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'}`}>
                    <Camera size={11} className={afterPhotoUrl ? 'text-emerald-700' : 'text-slate-500'} />
                    <span>{afterPhotoUrl ? <span className="inline-flex items-center gap-0.5"><span>بعد</span><Check size={10} /></span> : '+ صورة بعد'}</span>
                    <input type="file" accept="image/*" onChange={e => handleInvoicePhotoUpload(e, 'after')} className="hidden" />
                  </label>
                </div>
              </div>

              {isWaselInvoice ? (
                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-500 mb-2">طريقة السداد المحددة:</label>
                    <div className="flex items-center justify-between p-4 border-2 border-amber-500 bg-amber-50/80 rounded-2xl shadow-sm">
                      <div className="flex items-center gap-3">
                        <div className="w-6 h-6 rounded-full bg-amber-600 text-white flex items-center justify-center shrink-0">
                          <Check size={14} className="stroke-[3]" />
                        </div>
                        <div>
                          <div className="font-black text-amber-950 text-sm flex items-center gap-1.5">
                            <Gift size={16} className="text-amber-600" />
                            <span>واصل (خدمات مجانية بالكامل)</span>
                          </div>
                          <div className="text-[11px] text-amber-800 font-bold mt-1">
                            <span>المستفيد: <strong>{waselRecipientName.trim()}</strong></span>
                            <span className="mx-1.5 text-amber-400">|</span>
                            <span>السبب: {waselReason.trim()}</span>
                          </div>
                        </div>
                      </div>
                      <span className="font-mono font-black text-emerald-700 bg-emerald-100 px-2.5 py-1 rounded-xl text-xs border border-emerald-300">
                        0.00 {settings.currency}
                      </span>
                    </div>
                  </div>

                  <div className="flex justify-center">
                    <button
                      type="button"
                      onClick={() => setShowWaselModal(true)}
                      className="text-xs text-amber-800 underline font-black hover:text-amber-950 inline-flex items-center gap-1.5 cursor-pointer py-1 px-3 rounded-lg hover:bg-amber-100/50 transition-colors"
                    >
                      <Edit3 size={13} />
                      <span>تعديل بيانات واصل (المستفيد / السبب)</span>
                    </button>
                  </div>
                </div>
              ) : isRemedyInvoice ? (
                <div className="bg-purple-50 border border-purple-300 rounded-2xl p-4 text-center space-y-3">
                  <div className="inline-flex p-3 rounded-full bg-purple-100 text-purple-700 shadow-xs">
                    <Wrench size={28} />
                  </div>
                  <div>
                    <h4 className="font-black text-purple-950 text-sm">فاتورة إصلاح مجاني (ضمان الصالون)</h4>
                    <p className="text-[11px] text-purple-800">صافي المطلوب سداده: 0.00 {settings.currency}</p>
                  </div>
                  <p className="text-xs text-purple-900 bg-white/80 p-3 rounded-xl border border-purple-200 font-medium">
                    {remedyReason || 'إصلاح مجاني بناءً على ضمان الصالون'}
                  </p>
                </div>
              ) : (
                <>
                  {/* اختيار نوع السداد: فوري كلي / جزئي آجل / مؤجل بالكامل */}
                  <div className="grid grid-cols-3 gap-1.5 bg-slate-100 p-1 rounded-xl text-center mb-3">
                    <button
                      type="button"
                      onClick={() => setPaymentMode('full')}
                      className={`py-2 px-1 text-xs font-black rounded-lg transition-all flex flex-col items-center gap-1 cursor-pointer ${
                        paymentMode === 'full' 
                          ? 'bg-emerald-600 text-white shadow-sm' 
                          : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                      }`}
                    >
                      <CheckCircle size={15} />
                      <span>سداد فوري كلي</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPaymentMode('partial')}
                      className={`py-2 px-1 text-xs font-black rounded-lg transition-all flex flex-col items-center gap-1 cursor-pointer ${
                        paymentMode === 'partial' 
                          ? 'bg-blue-600 text-white shadow-sm' 
                          : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                      }`}
                    >
                      <Clock size={15} />
                      <span>سداد جزئي + آجل</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPaymentMode('deferred')}
                      className={`py-2 px-1 text-xs font-black rounded-lg transition-all flex flex-col items-center gap-1 cursor-pointer ${
                        paymentMode === 'deferred' 
                          ? 'bg-amber-600 text-white shadow-sm' 
                          : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                      }`}
                    >
                      <Hourglass size={15} />
                      <span>مؤجلة بالكامل</span>
                    </button>
                  </div>

              {/* تنبيه ضرورة تحديد العميل للفواتير الآجلة والجزئية */}
              {(paymentMode === 'deferred' || paymentMode === 'partial') && (!selectedClient || !selectedClient.name || selectedClient.name === 'عميل نقدي') && (
                <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl text-amber-900 text-xs font-bold flex items-start gap-2 animate-in fade-in">
                  <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-extrabold">تنبيه ذمم العملاء:</p>
                    <p className="font-medium text-[11px] mt-0.5">يجب اختيار عميل مسجل وتحديد رقم هاتفه لمتابعة الذمة والمطالبات بدقة. العميل الحالي: <span className="underline">{selectedClient?.name || clientSearch || 'عميل نقدي'}</span></p>
                  </div>
                </div>
              )}

              {/* شاشة الفاتورة المؤجلة بالكامل */}
              {paymentMode === 'deferred' && (
                <div className="space-y-3">
                  <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-center space-y-2">
                    <div className="inline-flex p-2 rounded-full bg-amber-100 text-amber-700">
                      <Hourglass size={24} />
                    </div>
                    <h4 className="font-extrabold text-amber-900 text-sm">فاتورة مؤجلة بالكامل (سداد لاحقاً)</h4>
                    <p className="text-xs text-amber-800 leading-relaxed">
                      سيتم قيد كامل المبلغ <span className="font-mono font-black text-amber-950 text-sm">({finalTotal.toFixed(2)} {settings.currency})</span> كدين مستحق في قسم الفواتير الآجلة على العميل <span className="font-bold underline">{selectedClient?.name || clientSearch || 'عميل نقدي'}</span>، ولن يتم تسجيل أي حركة قبض في الخزائن حالياً.
                    </p>
                  </div>

                  <div className="space-y-3 bg-slate-50 border border-slate-200 rounded-xl p-3.5">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">تاريخ الاستحقاق المتوقع (اختياري):</label>
                      <input 
                        type="date"
                        value={deferredDueDate}
                        onChange={e => setDeferredDueDate(e.target.value)}
                        className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs font-bold outline-none focus:border-amber-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">ملاحظات الذمة والتأجيل:</label>
                      <input 
                        type="text"
                        placeholder="سبب التأجيل، اتفاق السداد..."
                        value={deferredNotes}
                        onChange={e => setDeferredNotes(e.target.value)}
                        className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs font-medium outline-none focus:border-amber-500"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* شاشة السداد الجزئي */}
              {paymentMode === 'partial' && (
                <div className="space-y-3">
                  <div className="bg-blue-50 border border-blue-200 rounded-2xl p-3.5 space-y-3">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-blue-900">المبلغ المدفوع الآن نقدياً/فيزا:</label>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min="0.5"
                          max={finalTotal - 0.01}
                          step="any"
                          value={partialPaidAmount}
                          onChange={e => setPartialPaidAmount(e.target.value === '' ? '' : Number(e.target.value))}
                          placeholder={(finalTotal / 2).toFixed(2)}
                          className="w-28 px-3 py-1.5 bg-white border border-blue-300 rounded-xl text-left font-mono font-black text-sm text-blue-700 focus:border-blue-600 outline-none"
                        />
                        <span className="text-xs text-blue-800 font-bold">{settings.currency}</span>
                      </div>
                    </div>
                    <div className="flex items-center justify-between text-xs bg-white/80 p-2.5 rounded-xl border border-blue-100">
                      <span className="text-slate-600 font-bold">المتبقي الآجل المستحق لاحقاً:</span>
                      <span className="font-mono text-sm font-black text-red-600">
                        {Math.max(0, finalTotal - (Number(partialPaidAmount) || 0)).toFixed(2)} {settings.currency}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">تاريخ الاستحقاق:</label>
                        <input 
                          type="date"
                          value={deferredDueDate}
                          onChange={e => setDeferredDueDate(e.target.value)}
                          className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-bold outline-none focus:border-blue-500"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">ملاحظات الذمة:</label>
                        <input 
                          type="text"
                          placeholder="ملاحظات..."
                          value={deferredNotes}
                          onChange={e => setDeferredNotes(e.target.value)}
                          className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs outline-none focus:border-blue-500"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="block text-xs font-bold text-slate-700">خزينة سداد الدفعة المدفوعة حالياً ({Number(partialPaidAmount) || 0} {settings.currency}):</label>
                    <div className="grid grid-cols-2 gap-2">
                      {settings.treasuries.map(t => (
                        <label key={t.id} className={`flex items-center justify-between p-2.5 border rounded-xl cursor-pointer text-xs font-bold transition-all ${singleTreasury === t.id ? 'border-blue-600 bg-blue-50 text-blue-900 ring-1 ring-blue-500/20' : 'border-slate-200 text-slate-700 hover:border-slate-300'}`}>
                          <div className="flex items-center gap-2">
                            <input type="radio" name="partial_treasury" value={t.id} checked={singleTreasury === t.id} onChange={() => setSingleTreasury(t.id)} className="w-3.5 h-3.5 text-blue-600" />
                            <span>{t.name}</span>
                          </div>
                          <span className={`text-[9px] px-1.5 py-0.5 rounded font-bold ${t.isMain ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600'}`}>
                            {t.isMain ? 'رئيسية' : 'فرعية'}
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* شاشة السداد الفوري الكامل (الوضع المعتاد) */}
              {paymentMode === 'full' && (
                <>
                  {/* Received Amount & Tips / Change Calculation */}
                  <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 space-y-3">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-slate-700">المبلغ المدفوع من العميل:</label>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min={finalTotal}
                          step="any"
                          value={receivedAmount}
                          onChange={e => setReceivedAmount(e.target.value === '' ? '' : Number(e.target.value))}
                          placeholder={finalTotal.toFixed(2)}
                          className="w-28 px-3 py-1.5 bg-white border border-slate-300 rounded-xl text-left font-mono font-black text-sm focus:border-primary outline-none"
                        />
                        <span className="text-xs text-slate-500 font-bold">{settings.currency}</span>
                      </div>
                    </div>

                    {/* Case 1: Cash Excess -> Optional Cash Tip + Remaining Change Due */}
                    {isCashPayment && rawCashExcess > 0 && (
                      <div className="space-y-2.5 bg-emerald-50/70 p-3 rounded-2xl border border-emerald-200">
                        <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                          <span>إجمالي الزيادة (الباقي قبل البقشيش):</span>
                          <span className="font-mono font-black text-slate-800">
                            {rawCashExcess.toFixed(2)} {settings.currency}
                          </span>
                        </div>

                        <label className="flex items-center gap-2 text-xs font-bold text-purple-900 bg-white/90 p-2.5 rounded-xl border border-purple-200 cursor-pointer hover:bg-purple-50/60 transition-colors">
                          <input
                            type="checkbox"
                            checked={hasCashTip}
                            onChange={e => {
                              const checked = e.target.checked;
                              setHasCashTip(checked);
                              if (checked && (!cashTipAmount || Number(cashTipAmount) <= 0)) {
                                setCashTipAmount(rawCashExcess);
                              }
                              if (!checked) {
                                setCashTipAmount('');
                                setTipSplits({});
                              }
                            }}
                            className="w-4 h-4 rounded accent-purple-600 cursor-pointer"
                          />
                          <span>تخصيص جزء من الباقي كبقشيش (إكرامية)</span>
                        </label>

                        {hasCashTip && (
                          <div className="flex items-center justify-between gap-2 bg-white p-2.5 rounded-xl border border-purple-200">
                            <label className="text-xs font-bold text-purple-900">مبلغ البقشيش:</label>
                            <div className="flex items-center gap-1.5">
                              <input
                                type="number"
                                min={0}
                                max={rawCashExcess}
                                step="any"
                                value={cashTipAmount}
                                onChange={e => {
                                  if (e.target.value === '') {
                                    setCashTipAmount('');
                                  } else {
                                    const val = Math.min(rawCashExcess, Math.max(0, Number(e.target.value) || 0));
                                    setCashTipAmount(val);
                                  }
                                }}
                                placeholder="0.00"
                                className="w-24 px-2.5 py-1 bg-purple-50/50 border border-purple-300 rounded-lg text-left font-mono font-black text-sm text-purple-900 focus:border-purple-600 outline-none"
                              />
                              <span className="text-xs text-slate-500 font-bold">{settings.currency}</span>
                              <button
                                type="button"
                                onClick={() => setCashTipAmount(rawCashExcess)}
                                className="px-2 py-1 text-[10px] font-bold bg-purple-100 hover:bg-purple-200 text-purple-800 rounded-lg cursor-pointer transition-colors"
                              >
                                كامل الباقي
                              </button>
                            </div>
                          </div>
                        )}

                        <div className="flex items-center justify-between text-xs bg-emerald-100/80 text-emerald-900 p-2.5 rounded-xl border border-emerald-300 font-bold">
                          <span>الباقي الذي يجب تسليمه للعميل (كاش):</span>
                          <span className="font-mono text-base font-black text-emerald-800">
                            {changeDue.toFixed(2)} {settings.currency}
                          </span>
                        </div>
                      </div>
                    )}

                    {/* Tip Distribution Panel (Shared for BOTH Cash Tip & Non-Cash Tip) */}
                    {calculatedTip > 0 && (
                      <div className="space-y-2.5 bg-gradient-to-br from-purple-50 to-indigo-50 text-purple-950 p-3.5 rounded-2xl border border-purple-200 shadow-xs">
                        <div className="flex items-center justify-between border-b border-purple-200/70 pb-2 gap-2">
                          <span className="flex items-center gap-1.5 text-xs font-black text-purple-900">
                            <DollarSign size={16} className="text-purple-600" />
                            <span>{isCashPayment ? 'توزيع البقشيش (كاش):' : 'مبلغ الزيادة (الإكرامية / البقشيش):'}</span>
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => distributeTipEvenly(calculatedTip)}
                              className="px-2.5 py-1 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-[10px] font-bold cursor-pointer transition-colors"
                            >
                              تقسيم بالتساوي
                            </button>
                            <span className="font-mono text-base font-black text-purple-700">
                              +{calculatedTip.toFixed(2)} {settings.currency}
                            </span>
                          </div>
                        </div>

                        {!isCashPayment && (
                          <div className="grid grid-cols-2 gap-2 text-[11px] bg-white/80 p-2 rounded-xl border border-purple-100">
                            <div>
                              <span className="text-slate-500 block">المبلغ المدفوع إلكترونياً:</span>
                              <span className="font-mono font-bold text-slate-800">{receivedNum.toFixed(2)} {settings.currency}</span>
                            </div>
                            <div>
                              <span className="text-slate-500 block">صافي الفاتورة:</span>
                              <span className="font-mono font-bold text-slate-800">{finalTotal.toFixed(2)} {settings.currency}</span>
                            </div>
                          </div>
                        )}

                        <div className="space-y-1.5">
                          <div className="text-[11px] font-bold text-purple-900">
                            توزيع البقشيش على المحل ومنفذي الخدمات بالفاتورة:
                          </div>
                          <div className="space-y-1.5 max-h-48 overflow-y-auto pr-0.5">
                            {tipCandidateRecipients.map(rec => {
                              const entry = tipSplits[rec.id] || { selected: false, amount: '' };
                              return (
                                <div
                                  key={rec.id}
                                  className={`flex items-center justify-between gap-2 p-2 rounded-xl border transition-colors ${
                                    entry.selected
                                      ? 'bg-white border-purple-300 shadow-2xs'
                                      : 'bg-white/50 border-slate-200/80'
                                  }`}
                                >
                                  <label className="flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer flex-1 min-w-0">
                                    <input
                                      type="checkbox"
                                      checked={entry.selected}
                                      onChange={e => {
                                        const isChecked = e.target.checked;
                                        setTipSplits(prev => {
                                          const currentOtherSum = Object.entries(prev)
                                            .filter(([k, v]) => k !== rec.id && v.selected)
                                            .reduce((s, [_, v]) => s + (Number(v.amount) || 0), 0);
                                          const rem = Math.max(0, Number((calculatedTip - currentOtherSum).toFixed(2)));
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
                                    {rec.isInvoiceStaff && (
                                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold shrink-0">
                                        منفذ بالفاتورة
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
                                        setTipSplits(prev => ({
                                          ...prev,
                                          [rec.id]: { selected: true, amount: val }
                                        }));
                                      }}
                                      placeholder="0.00"
                                      className="w-20 px-2 py-1 bg-slate-50 disabled:bg-slate-100 disabled:text-slate-400 border border-purple-200 rounded-lg text-left font-mono font-bold text-xs text-purple-950 focus:border-purple-600 focus:bg-white outline-none"
                                    />
                                    <span className="text-[10px] text-slate-500 font-bold">{settings.currency}</span>
                                  </div>
                                </div>
                              );
                            })}
                          </div>

                          {/* Add extra employee from branch */}
                          {(() => {
                            const availableExtraEmps = employees.filter(
                              e => e.isActive !== false && !tipCandidateRecipients.some(r => r.id === e.id)
                            );
                            if (availableExtraEmps.length === 0) return null;
                            return (
                              <select
                                value=""
                                onChange={e => {
                                  const empId = e.target.value;
                                  if (!empId) return;
                                  setExtraTipEmployeeIds(prev => (prev.includes(empId) ? prev : [...prev, empId]));
                                  setTipSplits(prev => {
                                    const currentSum = Object.values(prev)
                                      .filter(v => v.selected)
                                      .reduce((s, v) => s + (Number(v.amount) || 0), 0);
                                    const rem = Math.max(0, Number((calculatedTip - currentSum).toFixed(2)));
                                    return {
                                      ...prev,
                                      [empId]: { selected: true, amount: rem > 0 ? rem.toFixed(2) : '' }
                                    };
                                  });
                                }}
                                className="w-full bg-white border border-dashed border-purple-300 rounded-xl px-3 py-1.5 text-[11px] font-bold text-purple-800 outline-none focus:border-purple-600 cursor-pointer"
                              >
                                <option value="">+ إضافة موظف آخر من الفرع لتقسيم البقشيش...</option>
                                {availableExtraEmps.map(emp => (
                                  <option key={emp.id} value={emp.id}>{emp.name}</option>
                                ))}
                              </select>
                            );
                          })()}
                        </div>

                        {/* Live sum check */}
                        <div className={`flex items-center justify-between text-[11px] font-bold px-2.5 py-1.5 rounded-xl border ${
                          Math.abs(tipRemainingToAllocate) <= 0.01
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                            : 'bg-amber-50 border-amber-300 text-amber-900'
                        }`}>
                          <span>الموزع: <span className="font-mono">{tipAllocatedTotal.toFixed(2)}</span> / <span className="font-mono">{calculatedTip.toFixed(2)}</span> {settings.currency}</span>
                          {Math.abs(tipRemainingToAllocate) <= 0.01 ? (
                            <span className="flex items-center gap-1 text-emerald-700">
                              <CheckCircle2 size={13} />
                              <span>مطابق تماماً</span>
                            </span>
                          ) : tipRemainingToAllocate > 0 ? (
                            <span>متبقي للتوزيع: {tipRemainingToAllocate.toFixed(2)}</span>
                          ) : (
                            <span className="text-red-700">زيادة: {Math.abs(tipRemainingToAllocate).toFixed(2)}</span>
                          )}
                        </div>

                        {(() => {
                          const hasSalonShare = tipAllocatedList.some(a => a.employeeId === 'unspecified');
                          const hasEmpShare = tipAllocatedList.some(a => a.employeeId !== 'unspecified');
                          const isPooled = (settings.tipPayoutMethod === 'pooled_deferred' || (settings as any).tip_payout_method === 'pooled_deferred' || settings.tipsDirectCashDeduction === false || (settings as any).tips_direct_cash_deduction === false);
                          if (!hasEmpShare && hasSalonShare) {
                            return (
                              <div className="text-[11px] font-semibold p-2 rounded-xl border flex items-center gap-1.5 bg-purple-100/70 border-purple-300 text-purple-950">
                                <Sparkles size={14} className="text-purple-700 shrink-0" />
                                <span>يُسجل كامل المبلغ كإيراد عام للصالون في الخزينة ولا يُصرف لأي موظف.</span>
                              </div>
                            );
                          }
                          return (
                            <div className="text-[11px] font-semibold p-2 rounded-xl border flex items-center gap-1.5" style={{
                              backgroundColor: !isPooled ? '#ecfdf5' : '#eef2ff',
                              borderColor: !isPooled ? '#a7f3d0' : '#c7d2fe',
                              color: !isPooled ? '#065f46' : '#3730a3'
                            }}>
                              {!isPooled ? (
                                <>
                                  <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
                                  <span>الصرف الفوري: تُخصم حصص الموظفين فوراً من درج الكاش لتسليمها لهم، وتبقى حصة المحل كإيراد بالخزينة.</span>
                                </>
                              ) : (
                                <>
                                  <Clock size={14} className="text-indigo-600 shrink-0" />
                                  <span>الصرف المؤجل: تُسجل حصص الموظفين كرصيد معلق لصرفه لاحقاً من شاشة البقشيش، وحصة المحل كإيراد عام.</span>
                                </>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                    )}
                  </div>

                  {(() => {
                    const maxCashback = selectedClient 
                      ? Number(selectedClient.cashback !== undefined ? selectedClient.cashback : selectedClient.loyaltyPoints || 0) 
                      : 0;
                    
                    return (
                      <>
                        {selectedClient && maxCashback > 0 && (
                          <div className="mb-4 bg-blue-50 p-4 rounded-xl border border-blue-100">
                            <div className="flex justify-between items-center mb-2">
                              <span className="text-sm font-bold text-blue-800">رصيد الكاش باك المتوفر:</span>
                              <span className="text-sm font-bold text-blue-600">{maxCashback.toFixed(2)} {settings.currency}</span>
                            </div>
                            <label className="block text-xs font-bold text-blue-700 mb-1">المبلغ المستخدم من الكاش باك (سيتم خصمه من الإجمالي):</label>
                            <input 
                              type="number" 
                              max={Math.min(maxCashback, finalTotal)}
                              min={0}
                              value={splitAmounts['cashback'] || ''}
                              onChange={(e) => {
                                let val = Number(e.target.value);
                                if (val > maxCashback) val = maxCashback;
                                if (val > finalTotal) val = finalTotal;
                                if (val < 0) val = 0;
                                setSplitAmounts(prev => ({...prev, 'cashback': val}));
                              }}
                              className="w-full bg-white border border-blue-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-blue-500"
                            />
                            {settings.tierSettings?.allowTierDiscountWithCashback === false && discount.value > 0 && (
                              <p className="text-[10px] text-amber-800 font-bold mt-1.5 flex items-center gap-1">
                                <AlertCircle size={12} className="text-amber-700 shrink-0" />
                                <span>سياسة الصالون: لا يُجمع بين خصم المستوى التلقائي ({discount.value}%) وسداد كامل الفاتورة بالكاش باك.</span>
                              </p>
                            )}
                          </div>
                        )}
                      </>
                    );
                  })()}

                  <div className="flex bg-slate-100 p-1 rounded-lg mb-6">
                    <button 
                      onClick={() => setPaymentType('single')}
                      className={`flex-1 py-2 text-sm font-bold rounded-md transition-colors ${paymentType === 'single' ? 'bg-white shadow-sm text-primary' : 'text-slate-500 hover:text-slate-700'}`}
                    >
                      طريقة دفع واحدة
                    </button>
                    <button 
                      onClick={() => setPaymentType('split')}
                      className={`flex-1 py-2 text-sm font-bold rounded-md transition-colors ${paymentType === 'split' ? 'bg-white shadow-sm text-primary' : 'text-slate-500 hover:text-slate-700'}`}
                    >
                      تقسيم الفاتورة
                    </button>
                  </div>

                  {paymentType === 'single' ? (
                    <div className="space-y-3">
                      {settings.treasuries.filter(t => !t.isMain).map(t => (
                        <label key={t.id} className={`flex items-center gap-3 p-3 border rounded-xl cursor-pointer transition-all ${singleTreasury === t.id ? 'border-primary bg-primary/5 ring-1 ring-primary/20' : 'border-slate-200 hover:border-slate-300'}`}>
                          <input type="radio" name="treasury" value={t.id} checked={singleTreasury === t.id} onChange={() => setSingleTreasury(t.id)} className="w-4 h-4 text-primary" />
                          <span className="font-bold text-slate-700">{t.name}</span>
                        </label>
                      ))}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {settings.treasuries.filter(t => !t.isMain).map(t => (
                        <div key={t.id} className="flex items-center justify-between p-3 border border-slate-200 rounded-xl bg-slate-50">
                          <span className="font-bold text-slate-700">{t.name}</span>
                          <div className="flex items-center gap-2">
                            <input 
                              type="number" 
                              min="0" 
                              placeholder="0"
                              className="w-24 px-3 py-1.5 border border-slate-300 rounded-lg text-left outline-none focus:border-primary focus:ring-1 focus:ring-primary/20"
                              value={splitAmounts[t.id] || ''}
                              onChange={(e) => setSplitAmounts({...splitAmounts, [t.id]: Number(e.target.value)})}
                            />
                            <span className="text-xs text-slate-500">{settings.currency}</span>
                          </div>
                        </div>
                      ))}
                      <div className="mt-2 text-center text-sm font-bold">
                        <span className="text-slate-500">المتبقي للتوزيع: </span>
                        {(() => {
                          const totalSplit = Object.values(splitAmounts).reduce((a: number, b) => a + (Number(b) || 0), 0) as number;
                          const remaining = finalTotal - totalSplit;
                          return (
                            <span className={remaining === 0 ? 'text-emerald-600' : 'text-red-500'}>
                              {remaining.toFixed(2)}
                            </span>
                          );
                        })()}
                      </div>
                    </div>
                  )}
                </>
              )}
              </>
              )}
            </div>

            <div className="p-4 border-t border-slate-100 bg-slate-50 flex items-center gap-3">
              {/* زر سداد الفاتورة وإغلاق النافذة مباشرة بدون فتح شاشة المعاينة */}
              <button 
                type="button"
                disabled={isSubmittingPayment}
                onClick={() => handleConfirmPayment(false)}
                className="flex-1 bg-slate-200 hover:bg-slate-300 disabled:opacity-50 text-slate-800 font-extrabold py-3 px-3 rounded-xl transition-all shadow-xs flex items-center justify-center gap-2 cursor-pointer active:scale-95 text-xs"
                title="إتمام وحفظ الفاتورة بدون طباعة"
              >
                {isSubmittingPayment ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : (
                  <X size={16} />
                )}
                <span>
                  {isWaselInvoice ? 'تأكيد وحفظ واصل' : (isRemedyInvoice ? 'حفظ الضمان وإغلاق' : (paymentMode === 'deferred' ? 'تأجيل وإغلاق' : paymentMode === 'partial' ? 'سداد الدفعة وإغلاق' : 'سداد وإغلاق'))}
                </span>
              </button>

              {/* زر سداد وطباعة الفاتورة مباشرة على الطابعة الافتراضية */}
              <button 
                type="button"
                disabled={isSubmittingPayment}
                onClick={() => handleConfirmPayment(true)}
                className={`flex-[1.4] disabled:opacity-50 text-white font-black py-3 px-3 rounded-xl transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer active:scale-95 text-xs ${
                  isWaselInvoice
                    ? 'bg-amber-600 hover:bg-amber-500 shadow-amber-600/25'
                    : isRemedyInvoice
                    ? 'bg-purple-600 hover:bg-purple-500 shadow-purple-600/25'
                    : paymentMode === 'deferred'
                    ? 'bg-amber-600 hover:bg-amber-500 shadow-amber-600/25'
                    : paymentMode === 'partial'
                    ? 'bg-blue-600 hover:bg-blue-500 shadow-blue-600/25'
                    : 'bg-emerald-600 hover:bg-emerald-500 shadow-emerald-600/25'
                }`}
                title="إتمام العملية والطباعة مباشرة على الطابعة الافتراضية"
              >
                {isSubmittingPayment ? (
                  <>
                    <Loader2 size={16} className="animate-spin" />
                    <span>جاري الحفظ والطباعة...</span>
                  </>
                ) : (
                  <>
                    <Printer size={17} />
                    <span>
                      {isWaselInvoice 
                        ? 'تأكيد وطباعة الفاتورة' 
                        : isRemedyInvoice 
                        ? 'حفظ وطباعة الضمان' 
                        : paymentMode === 'deferred' 
                        ? 'تأجيل الفاتورة وطباعتها' 
                        : paymentMode === 'partial' 
                        ? 'سداد الدفعة وطباعة الفاتورة' 
                        : 'سداد وطباعة الفاتورة'}
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Wasel (Complimentary Free Services) Modal */}
      {showWaselModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-[70] flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 duration-150 border border-amber-200">
            <div className="p-4 bg-gradient-to-r from-amber-500 to-amber-600 text-white flex justify-between items-center">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center shadow-2xs">
                  <Gift size={20} className="text-white" />
                </div>
                <div>
                  <h3 className="font-black text-sm">بيانات فاتورة واصل (خدمات مجانية)</h3>
                  <p className="text-[10px] text-amber-100 font-bold">تصبح الفاتورة مجانية بالكامل (0.00)</p>
                </div>
              </div>
              <button 
                type="button" 
                onClick={() => {
                  if (!waselRecipientName.trim() || !waselReason.trim()) {
                    setIsWaselInvoice(false);
                  }
                  setShowWaselModal(false);
                }} 
                className="w-7 h-7 rounded-lg bg-black/10 hover:bg-black/20 text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 space-y-4 text-right" dir="rtl">
              <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3 text-xs text-amber-900 leading-relaxed font-bold">
                تنبيه: يجب كتابة اسم الشخص المستفيد وسبب تقديم الخدمة مجاناً للمتابعة والرقابة وضمان الشفافية في التقارير والإيصالات.
              </div>

              <div>
                <label className="block text-xs font-black text-slate-800 mb-1.5">
                  اسم الشخص الذي حصل على الخدمات مجاناً <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  value={waselRecipientName}
                  onChange={e => setWaselRecipientName(e.target.value)}
                  placeholder="مثال: أ. محمد السعيد / ضيف الإدارة..."
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-amber-500 focus:bg-white transition-all shadow-2xs"
                  autoFocus
                />
              </div>

              <div>
                <label className="block text-xs font-black text-slate-800 mb-1.5">
                  سبب تقديم الخدمة مجاناً (الملاحظة) <span className="text-rose-600">*</span>
                </label>
                
                {/* Fast Preset Chips */}
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {[
                    'ضيف الإدارة / VIP',
                    'هدية ترويجية / مسابقة',
                    'تعويض عميل وتطييب خاطر',
                    'دعاية وتسويق (صانع محتوى)',
                    'أقارب ومعارف الإدارة'
                  ].map(chip => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => setWaselReason(chip)}
                      className={`text-[10px] font-bold px-2 py-1 rounded-lg border transition-all cursor-pointer ${
                        waselReason === chip 
                          ? 'bg-amber-100 text-amber-900 border-amber-400 font-black ring-1 ring-amber-400' 
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-amber-300'
                      }`}
                    >
                      {chip}
                    </button>
                  ))}
                </div>

                <textarea
                  rows={3}
                  value={waselReason}
                  onChange={e => setWaselReason(e.target.value)}
                  placeholder="اكتب تفاصيل سبب منح الفاتورة مجاناً (إلزامي)..."
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-3 text-xs font-medium text-slate-800 outline-none focus:border-amber-500 focus:bg-white transition-all resize-none shadow-2xs"
                />
              </div>

              <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    if (!waselRecipientName.trim()) {
                      alert('يرجى كتابة اسم الشخص المستفيد من الخدمات المجانية');
                      return;
                    }
                    if (!waselReason.trim()) {
                      alert('يرجى كتابة سبب تقديم الفاتورة مجاناً');
                      return;
                    }
                    setIsWaselInvoice(true);
                    setShowWaselModal(false);
                  }}
                  className="flex-1 bg-amber-600 hover:bg-amber-500 text-white font-black py-2.5 px-4 rounded-xl text-xs transition-colors shadow-md flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Check size={16} />
                  <span>تأكيد واعتماد (واصل)</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsWaselInvoice(false);
                    setShowWaselModal(false);
                  }}
                  className="bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold py-2.5 px-3 rounded-xl text-xs transition-colors cursor-pointer"
                >
                  إلغاء واصل
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* تقرير أعمال اليوم بالكامل */}
      {showDailyReportModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md my-8 overflow-hidden flex flex-col border border-black animate-in fade-in zoom-in-95 duration-200">
            {/* Modal Header */}
            <div className="p-4 border-b border-black flex justify-between items-center bg-white">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-black text-white flex items-center justify-center font-bold">
                  <TableProperties size={18} className="text-white" />
                </div>
                <div>
                  <h3 className="font-extrabold text-sm text-black">تقرير أعمال اليوم بالكامل</h3>
                  <p className="text-[11px] text-black">
                    حصر أعمال اليوم بالكامل لتاريخ ({effectiveShiftDate || new Date().toISOString().split('T')[0]})
                  </p>
                </div>
              </div>
              <button 
                type="button"
                onClick={() => setShowDailyReportModal(false)} 
                className="text-black hover:bg-slate-100 p-2 rounded-xl transition-colors cursor-pointer border border-black"
                title="إغلاق"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Receipt Preview */}
            <div className="p-4 overflow-y-auto flex justify-center bg-slate-50 max-h-[65vh]">
              <div id="pos-daily-sheet-report-receipt-container" className="bg-white shadow-sm p-4 w-full rounded-2xl border border-black">
                <ClosingReportReceipt 
                  settings={settings}
                  reportTitle="تقرير أعمال اليوم بالكامل"
                  shiftCode={undefined}
                  transactions={fullDayTransactions}
                  invoices={fullDayInvoices}
                  dateLabel={effectiveShiftDate || new Date().toISOString().split('T')[0]}
                  initialCash={shiftData?.initialCash || 0}
                  userName={currentUser?.name || settings.ownerName || 'المسؤول'}
                  employees={employees}
                  fingerprintLogs={fingerprintLogs}
                />
              </div>
            </div>

            {/* Modal Footer Controls */}
            <div className="p-4 bg-white border-t border-black flex flex-col gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handlePrintReceipt('print-receipt', false, settings.paperSize || '80mm')}
                  className="flex-1 bg-black hover:bg-slate-800 text-white font-extrabold py-2.5 rounded-xl transition-all flex items-center justify-center gap-2 text-xs shadow active:scale-[0.99] cursor-pointer"
                  title="طباعة إيصال التقرير لطابعة الإيصالات الحرارية"
                >
                  <Printer size={15} />
                  <span>طباعة حراري ({settings.paperSize || '80mm'})</span>
                </button>
                <button
                  type="button"
                  onClick={() => handlePrintReceipt('print-receipt', false, 'a4')}
                  className="bg-white hover:bg-slate-100 border border-black text-black font-extrabold py-2.5 px-3 rounded-xl transition-all flex items-center justify-center gap-1 text-xs shadow-xs active:scale-[0.99] cursor-pointer whitespace-nowrap"
                  title="طباعة التقرير على ورق A4"
                >
                  <FileText size={14} />
                  <span>A4</span>
                </button>
              </div>

              {onNavigateTab && (
                <button
                  type="button"
                  onClick={() => {
                    setShowDailyReportModal(false);
                    onNavigateTab('daily_sheet');
                  }}
                  className="w-full bg-slate-100 hover:bg-slate-200 text-black font-bold py-2 rounded-xl text-xs transition-all cursor-pointer flex items-center justify-center gap-1.5 border border-slate-300"
                  title="فتح شاشة جدول اليومية والعمليات التفصيلية"
                >
                  <TableProperties size={14} />
                  <span>فتح جدول العمليات التفصيلي (شيت اليومية)</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* نافذة استعلام أسعار الخدمات والمنتجات (معاينة سريعة فقط دون إضافة للفاتورة) */}
      {showPriceCheckModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-3xl overflow-hidden flex flex-col max-h-[90vh] animate-in fade-in zoom-in-95 duration-200 border border-slate-100">
            {/* رأس النافذة */}
            <div className="p-4 sm:p-5 border-b border-slate-100 flex justify-between items-center bg-slate-50">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center font-bold shadow-xs shrink-0">
                  <Tag size={20} />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-black text-base sm:text-lg text-slate-800">استعلام أسعار الخدمات</h3>
                    <span className="bg-emerald-100 text-emerald-800 border border-emerald-300 text-[10px] font-black px-2 py-0.5 rounded-full shadow-2xs">
                      معاينة فقط • لا تضاف للفاتورة
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 font-medium mt-0.5">
                    ابحث عن أي خدمة أو منتج لمعرفة السعر الفوري دون التأثير على سلة الفاتورة الحالية
                  </p>
                </div>
              </div>
              <button 
                type="button"
                onClick={() => setShowPriceCheckModal(false)} 
                className="text-slate-400 hover:text-red-500 hover:bg-red-50 p-2 rounded-xl transition-colors cursor-pointer shrink-0"
                title="إغلاق النافذة (Esc)"
              >
                <X size={20} />
              </button>
            </div>

            {/* شريط البحث والتصنيفات */}
            <div className="p-4 bg-slate-50/70 border-b border-slate-100 space-y-3">
              {/* حقل البحث بالاسم أو الباركود */}
              <div className="relative">
                <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                <input 
                  ref={priceCheckInputRef}
                  type="text"
                  placeholder="ابحث باسم الخدمة أو الصنف أو امسح الباركود..."
                  className="w-full h-11 bg-white border border-slate-200 rounded-xl pr-10 pl-10 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all shadow-xs text-slate-800 font-medium"
                  value={priceCheckSearch}
                  onChange={(e) => setPriceCheckSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.preventDefault();
                  }}
                />
                {priceCheckSearch && (
                  <button 
                    type="button"
                    onClick={() => {
                      setPriceCheckSearch('');
                      priceCheckInputRef.current?.focus();
                    }}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1 rounded-lg transition-colors cursor-pointer"
                    title="مسح البحث"
                  >
                    <X size={16} />
                  </button>
                )}
              </div>

              {/* أزرار التبديل والتصنيفات */}
              <div className="flex flex-col sm:flex-row gap-2.5 sm:items-center justify-between">
                {/* تبديل النوع: خدمات / منتجات / الكل */}
                <div className="inline-flex bg-slate-200/70 p-1 rounded-xl text-xs font-bold gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => { setPriceCheckType('service'); setPriceCheckCategory('all'); }}
                    className={`px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer ${
                      priceCheckType === 'service' 
                        ? 'bg-white text-emerald-800 font-black shadow-xs' 
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Scissors size={14} />
                    <span>الخدمات</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => { setPriceCheckType('product'); setPriceCheckCategory('all'); }}
                    className={`px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer ${
                      priceCheckType === 'product' 
                        ? 'bg-white text-emerald-800 font-black shadow-xs' 
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Package size={14} />
                    <span>المنتجات</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => { setPriceCheckType('all'); setPriceCheckCategory('all'); }}
                    className={`px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer ${
                      priceCheckType === 'all' 
                        ? 'bg-white text-emerald-800 font-black shadow-xs' 
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Layers size={14} />
                    <span>الكل</span>
                  </button>
                </div>

                {/* تصنيفات سريعة */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 no-scrollbar">
                  <button
                    type="button"
                    onClick={() => setPriceCheckCategory('all')}
                    className={`whitespace-nowrap px-3 py-1 rounded-lg text-xs font-bold transition-all border cursor-pointer ${
                      priceCheckCategory === 'all'
                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    الكل
                  </button>
                  {categories
                    .filter(c => {
                      if (!c || c.id === 'all') return false;
                      if (priceCheckType === 'product') {
                        if (c.type && c.type === 'service') return false;
                        const idLower = String(c.id || '').trim().toLowerCase();
                        const nameLower = String(c.name || '').trim().toLowerCase();
                        return (products || []).some(p => {
                          if (!p || p.isActive === false || (p as any).productType === 'raw_material') return false;
                          const pCatId = String(p.categoryId || (p as any).category_id || '').trim().toLowerCase();
                          const pCatName = String((p as any).category || (p as any).categoryName || '').trim().toLowerCase();
                          return pCatId === idLower || pCatId === nameLower || pCatName === nameLower;
                        });
                      }
                      return priceCheckType === 'all' || !c.type || c.type === priceCheckType;
                    })
                    .map(c => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setPriceCheckCategory(c.id)}
                        className={`whitespace-nowrap px-3 py-1 rounded-lg text-xs font-bold transition-all border cursor-pointer ${
                          priceCheckCategory === c.id
                            ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {c.name}
                      </button>
                    ))}
                </div>
              </div>
            </div>

            {/* قائمة نتائج الخدمات المعروضة للاستعلام */}
            <div className="p-4 overflow-y-auto max-h-[50vh] bg-slate-50/40 custom-scrollbar">
              {priceCheckFilteredItems.length === 0 ? (
                <div className="py-12 flex flex-col items-center justify-center text-center">
                  <div className="w-16 h-16 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mb-3">
                    <Search size={28} />
                  </div>
                  <h4 className="font-extrabold text-slate-700 text-sm">لم يتم العثور على أي خدمات أو أصناف</h4>
                  <p className="text-xs text-slate-400 mt-1 max-w-xs">
                    تأكد من كتابة الاسم أو الباركود بشكل صحيح أو قم باختيار تصنيف آخر
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {priceCheckFilteredItems.map(item => (
                    <div
                      key={item.id}
                      className="bg-white border border-slate-200 hover:border-emerald-300 rounded-2xl p-3.5 flex items-center justify-between gap-3 shadow-2xs transition-all"
                    >
                      {/* تفاصيل الخدمة / الصنف */}
                      <div className="flex items-center gap-3 min-w-0">
                        <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 shadow-2xs ${
                          item._isProduct ? 'bg-amber-50 text-amber-600' : 'bg-emerald-50 text-emerald-600'
                        }`}>
                          {item.imageUrl ? (
                            <img src={item.imageUrl} alt={item.name} className="w-full h-full object-cover rounded-xl" />
                          ) : (
                            item._isProduct ? <Package size={20} /> : <Scissors size={20} />
                          )}
                        </div>
                        <div className="min-w-0">
                          <h4 className="font-black text-sm text-slate-800 truncate" title={item.name}>
                            {item.name}
                          </h4>
                          <div className="flex items-center gap-1.5 flex-wrap mt-1">
                            {item.categoryName && (
                              <span className="bg-slate-100 text-slate-600 text-[10px] font-bold px-1.5 py-0.2 rounded-md">
                                {item.categoryName}
                              </span>
                            )}
                            {item.durationMinutes ? (
                              <span className="bg-blue-50 text-blue-700 border border-blue-100 text-[10px] font-medium px-1.5 py-0.2 rounded-md inline-flex items-center gap-1">
                                <Clock size={10} />
                                <span>{item.durationMinutes} د</span>
                              </span>
                            ) : null}
                            {item.barcode && (
                              <span className="bg-slate-50 text-slate-500 font-mono text-[10px] px-1.5 py-0.2 rounded-md border border-slate-200 inline-flex items-center gap-0.5">
                                <Barcode size={10} />
                                <span>{item.barcode}</span>
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* السعر البارز */}
                      <div className="flex flex-col items-end shrink-0 pl-1">
                        {Boolean(settings.enableDualPricing && !item._isProduct && item.foreignerPrice && Number(item.foreignerPrice) > 0) ? (
                          <>
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-bold text-slate-700 font-mono">
                                مواطن: {item.displayPrice} {settings.currency}
                              </span>
                            </div>
                            <span className="text-xs sm:text-sm font-black text-amber-800 font-mono bg-amber-50 px-2 py-0.5 rounded border border-amber-200 mt-0.5">
                              أجنبي: {item.foreignerPrice} {settings.currency}
                            </span>
                          </>
                        ) : item.hasDiscount ? (
                          <>
                            <div className="flex items-center gap-1">
                              <span className="text-[10px] text-slate-400 line-through font-bold">
                                {item.originalPrice} {settings.currency}
                              </span>
                              <span className="bg-red-50 text-red-600 text-[9px] font-black px-1 rounded">
                                خصم
                              </span>
                            </div>
                            <span className="text-base sm:text-lg font-black text-emerald-700 font-mono">
                              {item.displayPrice} {settings.currency}
                            </span>
                          </>
                        ) : (
                          <span className="text-base sm:text-lg font-black text-slate-900 font-mono">
                            {item.displayPrice} {settings.currency}
                          </span>
                        )}
                        <span className="text-[9px] font-bold text-slate-400 mt-0.5 flex items-center gap-1">
                          <Eye size={11} className="text-slate-400" />
                          <span>معاينة فقط</span>
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* شريط ذيل النافذة */}
            <div className="p-3.5 sm:p-4 bg-white border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span className="font-bold text-slate-700">عدد النتائج:</span>
                <span className="bg-slate-100 text-slate-800 font-mono font-bold px-2 py-0.5 rounded-md">
                  {priceCheckFilteredItems.length}
                </span>
                <span className="hidden sm:inline text-slate-400">•</span>
                <span className="text-[11px] text-slate-400 hidden sm:inline-flex items-center gap-1">
                  <Lock size={11} className="text-slate-400" />
                  <span>نافذة استعلام سريعة للأسعار دون إدخال أي خدمة إلى سلة الفاتورة الحالية.</span>
                </span>
              </div>

              <button 
                type="button"
                onClick={() => setShowPriceCheckModal(false)}
                className="w-full sm:w-auto px-6 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl transition-all cursor-pointer flex items-center justify-center gap-2 active:scale-95 text-xs"
              >
                <X size={16} />
                <span>إغلاق (Esc)</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile/Tablet Silent Print Success Notification Toast */}
      {mobilePrintNotice && (
        <div className="fixed top-6 left-1/2 -translate-x-1/2 z-50 bg-slate-900/95 text-white px-5 py-3 rounded-2xl shadow-2xl border border-emerald-500/50 flex items-center gap-3 backdrop-blur-md transition-all animate-bounce">
          <div className="w-8 h-8 rounded-full bg-emerald-500 text-white flex items-center justify-center shrink-0 shadow-md shadow-emerald-500/30">
            <Check size={16} />
          </div>
          <span className="text-xs sm:text-sm font-black">{mobilePrintNotice}</span>
        </div>
      )}

      {/* Hidden offscreen printable container for instant direct printing without preview modal */}
      <div 
        aria-hidden="true" 
        style={{ 
          position: 'fixed', 
          top: '-10000px', 
          left: '-10000px', 
          width: '300px', 
          visibility: 'hidden', 
          pointerEvents: 'none',
          zIndex: -100 
        }}
      >
        {completedInvoice && (
          <div id="direct-receipt-print-area">
            <InvoiceReceiptCard
              invoice={completedInvoice}
              settings={settings}
              branches={branches}
              activeBranchId={activeBranchId}
              currentUser={currentUser}
              language={effectiveReceiptLang}
            />
          </div>
        )}
      </div>

      {/* Receipt / Invoice Print Modal */}
      {showReceiptModal && completedInvoice && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh] w-full max-w-sm">
            <div className="p-4 border-b border-slate-100 flex justify-between items-center bg-slate-50 gap-2">
              <div>
                <h3 className="font-extrabold text-sm text-slate-800">فاتورة نقطة البيع</h3>
                <p className="text-[11px] text-slate-500 font-mono mt-0.5">#{completedInvoice.id}</p>
              </div>
              <div className="flex items-center gap-1.5">
                <div className="flex items-center bg-white border border-slate-200 rounded-lg p-0.5 text-[11px] font-bold">
                  <button
                    type="button"
                    onClick={() => setReceiptLangOverride('ar')}
                    className={`px-2 py-0.5 rounded-md transition-all cursor-pointer ${effectiveReceiptLang === 'ar' ? 'bg-slate-900 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}
                  >
                    عربي
                  </button>
                  <button
                    type="button"
                    onClick={() => setReceiptLangOverride('en')}
                    className={`px-2 py-0.5 rounded-md transition-all cursor-pointer ${effectiveReceiptLang === 'en' ? 'bg-slate-900 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}
                  >
                    EN
                  </button>
                </div>
                <button 
                  onClick={handleCloseReceiptModal} 
                  className="text-slate-400 hover:text-red-500 hover:bg-red-50 p-1.5 rounded-xl transition-colors cursor-pointer" 
                  title="إغلاق وبدء فاتورة جديدة (Esc)"
                >
                  <X size={20}/>
                </button>
              </div>
            </div>
            
            {/* Thermal Paper Preview Area using InvoiceReceiptCard */}
            <div className="bg-slate-100 p-4 overflow-y-auto flex justify-center max-h-[65vh]">
              <div id="receipt-content" className="bg-white shadow-sm p-2 w-full rounded-xl" dir={effectiveReceiptLang === 'en' ? 'ltr' : 'rtl'}>
                <InvoiceReceiptCard
                  invoice={completedInvoice}
                  settings={settings}
                  branches={branches}
                  activeBranchId={activeBranchId}
                  currentUser={currentUser}
                  language={effectiveReceiptLang}
                />
              </div>
            </div>

            <div className="p-4 bg-white border-t border-slate-100 flex items-center gap-2">
              <button 
                type="button"
                onClick={handleCloseReceiptModal}
                className="py-3 px-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1.5 active:scale-95 text-xs"
                title="إغلاق الشاشة وبدء فاتورة جديدة"
              >
                <X size={16} />
                <span>إغلاق</span>
              </button>

              <button 
                type="button"
                disabled={isSendingInvoiceWhatsApp}
                onClick={async () => {
                  if (!completedInvoice) return;
                  const phone = completedInvoice.clientPhone || (completedInvoice as any).phone;
                  if (!phone || phone.length < 7 || phone === '0000000000') {
                    alert('رقم هاتف العميل غير مسجل في هذه الفاتورة.');
                    return;
                  }
                  setIsSendingInvoiceWhatsApp(true);
                  try {
                    const res = await EvolutionApiService.sendInvoiceWhatsApp(settings, completedInvoice, activeBranchId);
                    if (res.success) {
                      alert('تم إرسال فاتورة المبيعات (PDF) بنجاح عبر الواتساب للعميل ✨');
                    } else {
                      alert(`فشل الإرسال: ${res.error || 'تعذر الإرسال'}`);
                    }
                  } catch (err: any) {
                    alert(`خطأ أثناء الإرسال: ${err?.message || err}`);
                  } finally {
                    setIsSendingInvoiceWhatsApp(false);
                  }
                }}
                className="py-3 px-3 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-300 font-bold rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1.5 active:scale-95 text-xs whitespace-nowrap"
                title="إرسال الفاتورة كملف PDF إلى هاتف العميل عبر الواتساب"
              >
                {isSendingInvoiceWhatsApp ? <Loader2 size={15} className="animate-spin" /> : <MessageSquare size={15} />}
                <span>{isSendingInvoiceWhatsApp ? 'جارٍ الإرسال...' : 'واتساب PDF'}</span>
              </button>

              <button 
                type="button"
                onClick={() => {
                  executePrintInvoiceReceipt('receipt-content', completedInvoice.id);
                }}
                className="flex-1 py-3 bg-emerald-600 hover:bg-emerald-500 text-white font-black rounded-xl shadow-md shadow-emerald-600/25 transition-all cursor-pointer flex items-center justify-center gap-2 active:scale-95 text-xs whitespace-nowrap"
                title="طباعة الفاتورة على طابعة الإيصالات الحرارية"
              >
                <Printer size={18} />
                <span>طباعة الفاتورة</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Client Modal */}
      {showAddClientModal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden">
            <div className="p-4 border-b border-slate-100 flex justify-between items-center bg-slate-50">
              <h3 className="font-bold text-lg text-slate-800">إضافة عميل جديد</h3>
              <button onClick={() => setShowAddClientModal(false)} className="text-slate-400 hover:text-red-500 transition-colors"><X size={20}/></button>
            </div>
            
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-bold text-slate-700 mb-1">اسم العميل *</label>
                <input 
                  type="text"
                  value={newClientForm.name}
                  onChange={(e) => setNewClientForm({...newClientForm, name: e.target.value})}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-4 py-2 outline-none focus:border-primary"
                  placeholder="اسم العميل الكامل..."
                />
              </div>
              <div>
                <label className="block text-sm font-bold text-slate-700 mb-1">رقم الجوال *</label>
                <input 
                  type="text"
                  value={newClientForm.phone}
                  onChange={(e) => setNewClientForm({...newClientForm, phone: e.target.value})}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-4 py-2 outline-none focus:border-primary"
                  placeholder="05XXXXXXXX"
                  dir="ltr"
                />
                {matchedSalonClientInPOS && (
                  <div className="mt-2 p-2.5 bg-blue-50 border border-blue-200 rounded-xl text-blue-900 flex items-start gap-2 text-xs">
                    <Sparkles size={16} className="text-blue-600 shrink-0 mt-0.5" />
                    <div className="flex-1">
                      <div className="font-black text-blue-950 flex items-center gap-1.5">
                        <span>تم العثور على العميل مسجلاً مسبقاً ({matchedSalonClientInPOS.name})</span>
                      </div>
                      <div className="text-[11px] text-blue-700 mt-0.5">
                        سيتم تفعيل العميل وإتاحته في هذا الفرع فور الحفظ مع ربط كافة بياناته.
                      </div>
                    </div>
                  </div>
                )}
              </div>
              <div>
                <label className="block text-sm font-bold text-amber-700 mb-1 flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <Gift size={14} className="text-amber-600" />
                    <span>رقم جوال العميل الذي رشحه (اختياري)</span>
                  </span>
                  {referrerClientInModal && (
                    <span className="text-[11px] text-emerald-700 font-extrabold bg-emerald-100/90 px-2 py-0.5 rounded-md flex items-center gap-1">
                      <Check size={11} className="text-emerald-700" />
                      <span>تم التعرف على العميل</span>
                    </span>
                  )}
                </label>
                <div className="relative">
                  <input 
                    type="text"
                    value={newClientForm.referredByPhone}
                    onChange={(e) => setNewClientForm({...newClientForm, referredByPhone: e.target.value})}
                    className={`w-full border rounded-xl px-4 py-2.5 outline-none font-mono text-sm transition-all ${
                      referrerClientInModal 
                        ? 'border-emerald-500 ring-2 ring-emerald-500/20 bg-emerald-50/40 text-emerald-950 font-bold' 
                        : 'bg-amber-50 border-amber-200 focus:border-amber-500'
                    }`}
                    placeholder="رقم جوال العميل المرشِح..."
                    dir="ltr"
                  />
                  {newClientForm.referredByPhone && (
                    <button 
                      type="button"
                      onClick={() => setNewClientForm({...newClientForm, referredByPhone: ''})}
                      className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-red-500 p-1 rounded-full transition-colors"
                      title="مسح الرقم"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>

                {/* التحقق من عدم ترشيح العميل لنفسه */}
                {newClientForm.referredByPhone && newClientForm.phone && newClientForm.referredByPhone.trim().replace(/\D/g, '') === newClientForm.phone.trim().replace(/\D/g, '') && (
                  <p className="text-xs text-red-500 font-bold mt-1.5 flex items-center gap-1">
                    <AlertTriangle size={12} className="text-red-500" />
                    <span>لا يمكن إدخال رقم العميل نفسه كمرشِح</span>
                  </p>
                )}

                {/* إظهار اسم العميل المرشِح فور العثور عليه برقم هاتفه */}
                {referrerClientInModal && (
                  <div className="mt-2 p-2.5 bg-gradient-to-r from-emerald-50 to-teal-50 border border-emerald-300/90 rounded-xl flex items-center justify-between gap-2 text-emerald-950 shadow-2xs animate-in fade-in zoom-in-95 duration-150">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center font-black text-xs shrink-0 shadow-xs">
                        <User size={16} />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1">
                          <span className="text-[10px] text-emerald-700 font-bold">العميل الذي رشح الصالون:</span>
                        </div>
                        <p className="text-xs font-black text-emerald-950 truncate">{referrerClientInModal.name}</p>
                      </div>
                    </div>
                    <div className="text-left shrink-0">
                      <span className="text-[11px] font-mono font-bold bg-white/90 border border-emerald-200 text-emerald-800 px-2 py-0.5 rounded-lg" dir="ltr">
                        {referrerClientInModal.phone}
                      </span>
                    </div>
                  </div>
                )}

                {/* إشعار في حال كتابة رقم كامل غير مسجل مسبقاً */}
                {!referrerClientInModal && newClientForm.referredByPhone && newClientForm.referredByPhone.trim().replace(/\D/g, '').length >= 9 && (
                  <div className="mt-1.5 p-2 bg-amber-50 border border-amber-200/80 rounded-xl flex items-center gap-1.5 text-amber-800 text-[11px] font-medium">
                    <Info size={13} className="shrink-0 text-amber-700" />
                    <span>لم يتم العثور على عميل مسجل بهذا الرقم مسبقاً (سيتم حفظ الرقم كجهة ترشيح)</span>
                  </div>
                )}
              </div>
              <div>
                <label className="block text-sm font-bold text-slate-700 mb-1">تاريخ الميلاد (اختياري)</label>
                <div className="flex gap-3">
                  <select 
                    value={newClientForm.dobDay}
                    onChange={(e) => setNewClientForm({...newClientForm, dobDay: e.target.value})}
                    className="flex-1 bg-slate-50 border border-slate-200 rounded-lg px-4 py-2 outline-none focus:border-primary"
                  >
                    <option value="">اليوم</option>
                    {Array.from({length: 31}, (_, i) => i + 1).map(d => (
                      <option key={d} value={d.toString().padStart(2, '0')}>{d}</option>
                    ))}
                  </select>
                  <select 
                    value={newClientForm.dobMonth}
                    onChange={(e) => setNewClientForm({...newClientForm, dobMonth: e.target.value})}
                    className="flex-1 bg-slate-50 border border-slate-200 rounded-lg px-4 py-2 outline-none focus:border-primary"
                  >
                    <option value="">الشهر</option>
                    {Array.from({length: 12}, (_, i) => i + 1).map(m => (
                      <option key={m} value={m.toString().padStart(2, '0')}>{m}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-sm font-bold text-slate-700 mb-1.5 flex items-center gap-1.5">
                  <User size={14} className="text-primary" />
                  <span>نوع العميل / الصفة (مواطن - أجنبي) *</span>
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setNewClientForm({...newClientForm, clientType: 'citizen'})}
                    className={`py-2 px-3 rounded-xl font-black text-xs flex items-center justify-center gap-1.5 border transition-all cursor-pointer ${
                      newClientForm.clientType !== 'foreigner'
                        ? 'bg-primary text-white border-primary shadow-xs'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <Check size={13} className={newClientForm.clientType !== 'foreigner' ? 'opacity-100' : 'opacity-0'} />
                    <span>مواطن</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewClientForm({...newClientForm, clientType: 'foreigner'})}
                    className={`py-2 px-3 rounded-xl font-black text-xs flex items-center justify-center gap-1.5 border transition-all cursor-pointer ${
                      newClientForm.clientType === 'foreigner'
                        ? 'bg-primary text-white border-primary shadow-xs'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <Check size={13} className={newClientForm.clientType === 'foreigner' ? 'opacity-100' : 'opacity-0'} />
                    <span>أجنبي</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="p-4 border-t border-slate-100 bg-slate-50">
              <button 
                onClick={handleAddClient}
                className="w-full bg-primary hover:bg-primary-dark text-white font-bold py-3 rounded-xl transition-colors shadow-md shadow-primary/20"
              >
                حفظ العميل
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Fast Quick Expense Modal (نافذة تسجيل مصروف سريع من نقطة البيع) */}
      {showQuickExpenseModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full p-5 sm:p-6 space-y-4 animate-in fade-in zoom-in duration-150" dir="rtl">
            <div className="flex justify-between items-center border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center shadow-xs">
                  <Wallet size={20} />
                </div>
                <div>
                  <h3 className="font-black text-base text-slate-900">تسجيل مصروف سريع</h3>
                  <p className="text-[11px] text-slate-500">صرف مباشر من الخزينة وتوثيق في حسابات الوردية</p>
                </div>
              </div>
              <button 
                type="button"
                onClick={() => setShowQuickExpenseModal(false)}
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-500 cursor-pointer transition-colors"
              >
                <X size={16} />
              </button>
            </div>

            {quickExpenseError && (
              <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xl font-bold flex items-center gap-2 animate-in fade-in">
                <AlertCircle size={16} className="shrink-0" />
                <span>{quickExpenseError}</span>
              </div>
            )}

            <form onSubmit={handleSaveQuickExpense} className="space-y-3.5">
              {/* المبلغ */}
              <div>
                <label className="block text-xs font-black text-slate-700 mb-1">
                  المبلغ المنصرف *
                </label>
                <div className="relative">
                  <input
                    type="number"
                    step="any"
                    min="0.01"
                    autoFocus
                    required
                    placeholder="0.00"
                    value={quickExpenseAmount}
                    onChange={(e) => setQuickExpenseAmount(e.target.value === '' ? '' : Number(e.target.value))}
                    className="w-full h-12 bg-slate-50 border border-slate-200 rounded-xl px-4 text-left font-mono font-black text-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500 transition-all text-slate-900"
                  />
                  <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">
                    {settings.currency}
                  </span>
                </div>
              </div>

              {/* بند المصروف */}
              <div>
                <label className="block text-xs font-black text-slate-700 mb-1">
                  بند المصروف / التصنيف *
                </label>
                <select
                  value={quickExpenseCategory}
                  onChange={(e) => setQuickExpenseCategory(e.target.value)}
                  className="w-full h-11 bg-slate-50 border border-slate-200 rounded-xl px-3 text-xs font-bold focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500 transition-all text-slate-800"
                >
                  {availableExpenseCategories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              {/* الخزينة المنصرف منها */}
              <div>
                <label className="block text-xs font-black text-slate-700 mb-1">
                  الخزينة المنصرف منها *
                </label>
                <select
                  value={quickExpenseTreasury}
                  onChange={(e) => setQuickExpenseTreasury(e.target.value)}
                  className="w-full h-11 bg-slate-50 border border-slate-200 rounded-xl px-3 text-xs font-bold focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500 transition-all text-slate-800"
                >
                  {availableExpenseTreasuries.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* البيان / الوصف */}
              <div>
                <label className="block text-xs font-black text-slate-700 mb-1">
                  بيان وتفاصيل المصروف *
                </label>
                <input
                  type="text"
                  required
                  placeholder="مثال: شراء ضيافة وبوفيه، أدوات نظافة، صيانة استشوار..."
                  value={quickExpenseDescription}
                  onChange={(e) => setQuickExpenseDescription(e.target.value)}
                  className="w-full h-11 bg-slate-50 border border-slate-200 rounded-xl px-3 text-xs font-bold focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500 transition-all text-slate-800"
                />
              </div>

              {/* تاريخ الصرف + خيار الطباعة */}
              <div className="flex items-center justify-between gap-3 pt-1">
                <div className="flex-1">
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">
                    تاريخ العملية
                  </label>
                  <input
                    type="date"
                    value={quickExpenseDate}
                    onChange={(e) => setQuickExpenseDate(e.target.value)}
                    className="w-full h-9 bg-slate-50 border border-slate-200 rounded-lg px-2 text-xs font-bold text-slate-700 focus:bg-white focus:outline-none"
                  />
                </div>

                <label className="flex items-center gap-2 cursor-pointer mt-4 select-none">
                  <input
                    type="checkbox"
                    checked={quickExpensePrint}
                    onChange={(e) => setQuickExpensePrint(e.target.checked)}
                    className="w-4 h-4 rounded text-rose-600 focus:ring-rose-500 border-slate-300"
                  />
                  <span className="text-xs font-bold text-slate-700 flex items-center gap-1">
                    <Printer size={13} className="text-slate-500" />
                    طباعة إيصال
                  </span>
                </label>
              </div>

              {/* الأزرار */}
              <div className="flex items-center gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowQuickExpenseModal(false)}
                  className="flex-1 h-11 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs transition-all cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingQuickExpense}
                  className="flex-[1.5] h-11 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-black rounded-xl text-xs transition-all shadow-md shadow-rose-600/25 flex items-center justify-center gap-1.5 cursor-pointer active:scale-95"
                >
                  {isSubmittingQuickExpense ? (
                    <>
                      <Loader2 size={16} className="animate-spin" />
                      <span>جاري الحفظ...</span>
                    </>
                  ) : (
                    <>
                      <Check size={16} />
                      <span>حفظ المصروف</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Fast Attendance & Timesheet Modal */}
      <POSAttendanceModal 
        isOpen={showAttendanceModal}
        onClose={() => setShowAttendanceModal(false)}
        employees={employees}
        setEmployees={setEmployees}
        fingerprintLogs={fingerprintLogs}
        setFingerprintLogs={setFingerprintLogs}
        shiftDate={effectiveIsShiftOpen ? effectiveShiftDate : (shiftDate || getTodayLocalDateStr())}
        settings={settings}
        currentUser={currentUser}
      />

      {/* Fast Shift Schedule Modal */}
      {showScheduleModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-2xl w-full p-6 space-y-5 animate-in fade-in zoom-in duration-150" dir="rtl">
            <div className="flex justify-between items-center border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
                  <Clock size={20} />
                </div>
                <div>
                  <h3 className="font-black text-base text-slate-900">تعديل مواعيد حضور وانصراف الموظفين</h3>
                  <p className="text-xs text-slate-500">تطبيق المواعيد الجديدة بأثر فوري في التايم شيت من تاريخ السريان</p>
                </div>
              </div>
              <button 
                onClick={() => setShowScheduleModal(false)}
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            {/* Effective Date & Batch Adjuster */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 p-4 rounded-2xl border border-slate-200">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center gap-1">
                  <Calendar size={13} className="text-indigo-600" />
                  <span>تاريخ سريان المواعيد الجديدة</span>
                </label>
                <input
                  type="date"
                  value={scheduleEffectiveDate}
                  onChange={e => setScheduleEffectiveDate(e.target.value)}
                  className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  تطبيق موعد موحد للجميع
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="time"
                    value={bulkCheckIn}
                    onChange={e => setBulkCheckIn(e.target.value)}
                    className="w-24 bg-white border border-slate-200 rounded-xl px-2 py-1.5 text-xs font-mono font-bold"
                  />
                  <span className="text-xs text-slate-400">إلى</span>
                  <input
                    type="time"
                    value={bulkCheckOut}
                    onChange={e => setBulkCheckOut(e.target.value)}
                    className="w-24 bg-white border border-slate-200 rounded-xl px-2 py-1.5 text-xs font-mono font-bold"
                  />
                  <button
                    type="button"
                    onClick={handleApplyBulkSchedule}
                    className="bg-indigo-600 hover:bg-indigo-700 text-white px-2.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer whitespace-nowrap"
                  >
                    تطبيق
                  </button>
                </div>
              </div>
            </div>

            {/* Employees List */}
            <div className="max-h-72 overflow-y-auto border border-slate-200 rounded-2xl">
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200 sticky top-0">
                  <tr>
                    <th className="p-3">الموظف</th>
                    <th className="p-3">وقت الحضور المقرر</th>
                    <th className="p-3">وقت الانصراف المقرر</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {employees.filter(e => e.isActive !== false).map(emp => {
                    const currentSched = employeeSchedules[emp.id] || { checkIn: emp.checkInTime || '09:00', checkOut: emp.checkOutTime || '18:00' };

                    return (
                      <tr key={emp.id} className="hover:bg-slate-50">
                        <td className="p-3">
                          <div className="font-bold text-slate-900">{emp.name}</div>
                          <div className="text-[10px] text-slate-500 font-mono">كود: {emp.fingerprintCode || '-'} | {emp.role}</div>
                        </td>
                        <td className="p-3">
                          <input
                            type="time"
                            value={currentSched.checkIn}
                            onChange={e => {
                              setEmployeeSchedules({
                                ...employeeSchedules,
                                [emp.id]: {
                                  ...currentSched,
                                  checkIn: e.target.value
                                }
                              });
                            }}
                            className="bg-white border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs font-mono font-bold text-slate-800"
                          />
                        </td>
                        <td className="p-3">
                          <input
                            type="time"
                            value={currentSched.checkOut}
                            onChange={e => {
                              setEmployeeSchedules({
                                ...employeeSchedules,
                                [emp.id]: {
                                  ...currentSched,
                                  checkOut: e.target.value
                                }
                              });
                            }}
                            className="bg-white border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs font-mono font-bold text-slate-800"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Actions */}
            <div className="pt-2 flex gap-3">
              <button
                type="button"
                onClick={() => setShowScheduleModal(false)}
                className="flex-1 py-2.5 rounded-xl text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleSaveShiftSchedules}
                className="flex-2 py-2.5 rounded-xl text-xs font-black text-white bg-amber-600 hover:bg-amber-700 shadow-md shadow-amber-600/20 cursor-pointer flex items-center justify-center gap-1.5"
              >
                <CheckCircle2 size={16} />
                <span>حفظ وتطبيق المواعيد الجديدة</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Held / Suspended Invoices Modal */}
      {showHeldInvoicesModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-xl overflow-hidden flex flex-col max-h-[85vh] animate-in fade-in zoom-in-95 border border-slate-200">
            <div className="p-4 border-b border-slate-100 flex justify-between items-center bg-slate-900 text-white">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-amber-500 text-slate-950 flex items-center justify-center font-bold">
                  <Layers size={18} />
                </div>
                <div>
                  <h3 className="font-black text-sm text-white">سجل الفواتير المعلقة والمفتوحة (On-Hold Invoices)</h3>
                  <p className="text-[11px] text-slate-300">يمكنك استكمال أي فاتورة معلقة بضغطة زر أو إلغاؤها</p>
                </div>
              </div>
              <button 
                onClick={() => setShowHeldInvoicesModal(false)}
                className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-4 overflow-y-auto space-y-3 flex-1 custom-scrollbar bg-slate-50">
              {heldInvoices.length === 0 ? (
                <div className="py-12 text-center text-slate-400 space-y-2">
                  <PauseCircle size={40} className="mx-auto opacity-40 text-slate-400" />
                  <p className="font-bold text-sm text-slate-600">لا توجد فواتير معلقة حالياً</p>
                  <p className="text-xs text-slate-400">عند الضغط على زر "فاتورة جديدة" يتم تعليق الفاتورة الحالية هنا تلقائياً</p>
                </div>
              ) : (
                heldInvoices.map((held, idx) => {
                  const heldCart = held.cart || [];
                  const heldSubtotal = heldCart.reduce((sum, c) => sum + (getCartItemPrice(c) * (c?.quantity || 1)), 0);
                  const heldDiscountAmt = held.discount?.type === 'percentage' ? heldSubtotal * ((Number(held.discount?.value) || 0) / 100) : (Number(held.discount?.value) || 0);
                  const heldTotal = (held.isRemedyInvoice || held.isWaselInvoice) ? 0 : Math.max(0, heldSubtotal - heldDiscountAmt - (Number(held.advanceDeduction) || 0));

                  return (
                    <div key={held.id} className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3 hover:border-amber-300 transition-all">
                      <div className="flex justify-between items-start">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-900 flex items-center justify-center font-mono font-black text-xs">
                            #{idx + 1}
                          </div>
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <h4 className="font-black text-xs text-slate-900">
                                {held.client?.name || held.clientSearch || 'عميل نقدي'}
                              </h4>
                              {held.bookingId && (
                                <span className="text-[10px] font-black bg-indigo-50 text-indigo-700 border border-indigo-200 px-2 py-0.5 rounded-full flex items-center gap-1">
                                  <Calendar size={11} className="text-indigo-600" />
                                  <span>حجز مكتمل</span>
                                </span>
                              )}
                              {held.queueNumber && (
                                <span className="text-[10px] font-black bg-amber-100 text-amber-900 border border-amber-300 px-2 py-0.5 rounded-full font-mono flex items-center gap-1">
                                  <Ticket size={11} className="text-amber-800" />
                                  <span>دور #{held.queueNumber}</span>
                                </span>
                              )}
                              {held.client?.phone && (
                                <span className="text-[10px] text-slate-500 font-mono" dir="ltr">{held.client.phone}</span>
                              )}
                              {held.isRemedyInvoice && (
                                <span className="text-[9px] font-black bg-purple-100 text-purple-800 px-2 py-0.5 rounded-full">
                                  ضمان/إصلاح
                                </span>
                              )}
                              {held.isWaselInvoice && (
                                <span className="text-[9px] font-black bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full" title={`المستفيد: ${held.waselRecipientName || '-'} | السبب: ${held.waselReason || '-'}`}>
                                  واصل ({held.waselRecipientName || 'مجاني'})
                                </span>
                              )}
                              {held.id === activeHeldInvoiceId ? (
                                <span className="text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-300 px-2 py-0.5 rounded-full flex items-center gap-1.5">
                                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 animate-pulse" />
                                  <span>مفتوحة حالياً على الكاشير</span>
                                </span>
                              ) : (held.isOpen && held.openedBy ? (
                                <span className="text-[10px] font-black bg-amber-100 text-amber-900 border border-amber-300 px-2 py-0.5 rounded-full flex items-center gap-1">
                                  <User size={11} className="text-amber-800" />
                                  <span>مفتوحة بواسطة ({held.openedBy})</span>
                                </span>
                              ) : null)}
                            </div>
                            <p className="text-[10px] text-slate-400 mt-0.5 flex items-center gap-1 font-mono">
                              <Clock size={11} />
                              <span>معلقة منذ: {held.timeStr || (held.heldAt && held.heldAt.includes('T') ? held.heldAt.split('T')[1].substring(0, 5) : 'الآن')}</span>
                            </p>
                          </div>
                        </div>

                        <div className="text-left">
                          <span className="text-sm font-black font-mono text-primary">
                            {heldTotal.toFixed(2)} {settings.currency}
                          </span>
                          {(Number(held.advanceDeduction) || 0) > 0 && (
                            <p className="text-[10px] text-emerald-600 font-bold font-mono">
                              عربون: -{Number(held.advanceDeduction).toFixed(2)}
                            </p>
                          )}
                          <p className="text-[10px] text-slate-400 font-semibold">{heldCart.length} أصناف / خدمات</p>
                        </div>
                      </div>

                      {/* Items Preview Chips */}
                      {heldCart.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1 border-t border-slate-100">
                          {heldCart.map(c => (
                            <span key={c.cartId || Math.random().toString()} className="text-[10px] font-bold bg-slate-100 text-slate-700 px-2 py-0.5 rounded-md flex items-center gap-1">
                              <span>{c?.item?.name || 'خدمة'}</span>
                              <span className="font-mono text-primary font-bold">x{c?.quantity || 1}</span>
                            </span>
                          ))}
                        </div>
                      )}

                      {/* Actions */}
                      <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                        <button
                          onClick={() => handleDeleteHeldInvoice(held.id)}
                          className="px-3 py-1.5 rounded-xl text-xs font-bold text-red-600 hover:bg-red-50 transition-colors flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 size={13} />
                          <span>إلغاء وحذف</span>
                        </button>

                        <button
                          onClick={() => {
                            if (held.id === activeHeldInvoiceId) {
                              setShowHeldInvoicesModal(false);
                            } else {
                              handleResumeHeldInvoice(held);
                            }
                          }}
                          className={`px-4 py-1.5 rounded-xl text-xs font-black shadow-sm transition-all flex items-center gap-1.5 cursor-pointer active:scale-95 ${
                            held.id === activeHeldInvoiceId 
                              ? 'bg-amber-600 hover:bg-amber-500 text-white' 
                              : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                          }`}
                        >
                          <PlayCircle size={14} />
                          <span>{held.id === activeHeldInvoiceId ? 'العودة للفاتورة الحالية' : 'استكمال الفاتورة'}</span>
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="p-3 border-t border-slate-200 bg-white flex justify-between items-center">
              <span className="text-xs text-slate-500 font-bold">
                إجمالي الفواتير المعلقة: <strong className="text-slate-800">{heldInvoices.length}</strong>
              </span>
              <button
                onClick={() => setShowHeldInvoicesModal(false)}
                className="px-4 py-1.5 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}

      {/* نافذة تعديل اسم وهاتف العميل المحدد في الفاتورة فقط */}
      {showEditClientBasicModal && selectedClient && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-4 animate-in fade-in duration-150" dir="rtl">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-sm overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center">
                  <Edit3 size={15} />
                </div>
                <div>
                  <h4 className="font-black text-slate-800 text-sm">تعديل بيانات العميل</h4>
                  <p className="text-[10px] text-slate-500">تعديل الاسم ورقم الهاتف لهذا العميل فقط</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowEditClientBasicModal(false)}
                className="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            <div className="p-4 space-y-3">
              {editClientBasicError && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-center gap-1.5">
                  <AlertCircle size={14} className="shrink-0" />
                  <span>{editClientBasicError}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">اسم العميل *</label>
                <input
                  type="text"
                  value={editClientBasicForm.name}
                  onChange={e => setEditClientBasicForm(prev => ({ ...prev, name: e.target.value }))}
                  className="w-full px-3 py-2 text-xs font-bold bg-slate-50 border border-slate-300 rounded-xl outline-none focus:border-primary focus:bg-white"
                  placeholder="اسم العميل..."
                  autoFocus
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">رقم الهاتف *</label>
                <input
                  type="tel"
                  dir="ltr"
                  value={editClientBasicForm.phone}
                  onChange={e => setEditClientBasicForm(prev => ({ ...prev, phone: e.target.value }))}
                  onKeyDown={e => { if (e.key === 'Enter') handleSaveEditClientBasic(); }}
                  className="w-full px-3 py-2 text-xs font-mono font-bold bg-slate-50 border border-slate-300 rounded-xl outline-none focus:border-primary focus:bg-white text-left"
                  placeholder="01xxxxxxxxx"
                />
              </div>
            </div>

            <div className="px-4 py-3 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowEditClientBasicModal(false)}
                className="px-3 py-1.5 rounded-xl text-xs font-bold bg-white border border-slate-300 text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={isSavingEditClientBasic}
                onClick={handleSaveEditClientBasic}
                className="px-4 py-1.5 rounded-xl text-xs font-black bg-primary hover:bg-primary-dark text-white flex items-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-50"
              >
                <Save size={13} />
                <span>{isSavingEditClientBasic ? 'جاري الحفظ...' : 'حفظ التعديل'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* نافذة تفضيلات العميل وإمكانية التعديل عليها */}
      {showPreferencesModal && selectedClient && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-3xl max-w-2xl w-full max-h-[92vh] flex flex-col shadow-2xl overflow-hidden border border-slate-200 animate-in zoom-in-95 duration-150">
            {/* Header */}
            <div className="p-4 sm:p-5 border-b border-slate-200 bg-gradient-to-r from-indigo-900 via-slate-900 to-indigo-950 text-white flex justify-between items-center">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-indigo-500 to-amber-400 text-white flex items-center justify-center shadow-md">
                  <Scissors size={20} />
                </div>
                <div>
                  <h3 className="font-black text-sm sm:text-base flex items-center gap-2">
                    <span>تفضيلات العميل: {selectedClient.name}</span>
                    <span className="text-[10px] bg-white/20 px-2 py-0.5 rounded-full font-mono font-bold" dir="ltr">{selectedClient.phone}</span>
                  </h3>
                  <p className="text-xs text-indigo-200 mt-0.5">
                    تخصيص ستايل الحلاقة المفضل، حساسية البشرة، ومشروب الضيافة
                  </p>
                </div>
              </div>
              <button 
                type="button"
                onClick={() => setShowPreferencesModal(false)}
                className="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Content Form */}
            <div className="p-4 sm:p-5 overflow-y-auto space-y-4 flex-1 custom-scrollbar bg-slate-50">
              {savePrefSuccess && (
                <div className="bg-emerald-500/10 border border-emerald-500/30 text-emerald-800 p-3 rounded-2xl text-xs font-black flex items-center gap-2 animate-in fade-in">
                  <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
                  <span>تم حفظ وتحديث تفضيلات العميل بنجاح في قاعدة البيانات وتظهر لجميع الفروع</span>
                </div>
              )}

              {/* 1. Shaving & Hair Preferences */}
              <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/90 shadow-2xs space-y-3.5">
                <h4 className="text-xs sm:text-sm font-black text-slate-900 flex items-center gap-2 border-b border-slate-100 pb-2.5">
                  <Scissors size={16} className="text-indigo-600" />
                  <span>تفضيلات الحلاقة وقصة الشعر واللحية</span>
                </h4>

                {/* Shaving Method Cards */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-2">أداة وطريقة الحلاقة المفضلة للعميل:</label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {[
                      { id: 'machine', label: 'ماكينة', desc: 'تجنب الموس الحاد' },
                      { id: 'blade', label: 'موس كلاسيكي', desc: 'تنعيم بالموس' },
                      { id: 'scissors_only', label: 'مقص فقط', desc: 'قص هادئ بالمقص' },
                      { id: 'both', label: 'ماكينة + موس', desc: 'حلاقة مدمجة' }
                    ].map(opt => (
                      <label
                        key={opt.id}
                        onClick={() => setPrefForm({ ...prefForm, shavingMethod: opt.id as any })}
                        className={`p-2.5 rounded-xl border-2 cursor-pointer transition-all flex flex-col ${
                          (prefForm.shavingMethod || 'machine') === opt.id
                            ? 'bg-indigo-50/80 border-indigo-600 ring-2 ring-indigo-600/20'
                            : 'bg-slate-50 border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-center gap-1.5">
                          <input
                            type="radio"
                            name="posShavingMethod"
                            checked={(prefForm.shavingMethod || 'machine') === opt.id}
                            onChange={() => setPrefForm({ ...prefForm, shavingMethod: opt.id as any })}
                            className="text-indigo-600"
                          />
                          <span className="font-black text-xs text-slate-900">{opt.label}</span>
                        </div>
                        <span className="text-[10px] text-slate-500 mt-1">{opt.desc}</span>
                      </label>
                    ))}
                  </div>
                </div>

                {/* Hair & Beard Style Notes */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      ستايل وقصة الشعر المفضلة:
                    </label>
                    <textarea
                      rows={2}
                      value={prefForm.hairStyleNotes || ''}
                      onChange={e => setPrefForm({ ...prefForm, hairStyleNotes: e.target.value })}
                      placeholder="مثال: تدريج منخفض Fade من الجوانب، تخفيف بسيط من الأعلى، تجنب الجل القوي..."
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-xs outline-none focus:border-indigo-600 focus:bg-white font-medium"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      ستايل وتحديد اللحية والشارب:
                    </label>
                    <textarea
                      rows={2}
                      value={prefForm.beardStyleNotes || ''}
                      onChange={e => setPrefForm({ ...prefForm, beardStyleNotes: e.target.value })}
                      placeholder="مثال: تحديد دقيق للخطوط، تخفيف نمرة 2، ترك السكسوكة، سنفرة خفيفة..."
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-xs outline-none focus:border-indigo-600 focus:bg-white font-medium"
                    />
                  </div>
                </div>

                {/* Skin sensitivities */}
                <div>
                  <label className="block text-xs font-bold text-rose-700 mb-1 flex items-center gap-1">
                    <AlertTriangle size={13} className="text-rose-600" />
                    <span>حساسية البشرة / مواد يتجنبها:</span>
                  </label>
                  <input
                    type="text"
                    value={prefForm.skinSensitivities || ''}
                    onChange={e => setPrefForm({ ...prefForm, skinSensitivities: e.target.value })}
                    placeholder="مثال: حساسية من الكحول بعد الحلاقة (مرطب بارد فقط)، بشرة حساسة للحرارة..."
                    className="w-full bg-rose-50/40 border border-rose-200 rounded-xl px-3 py-2 text-xs outline-none focus:border-rose-500 focus:bg-white font-medium text-rose-950"
                  />
                </div>
              </div>

              {/* 2. Hospitality & Beverage Preferences */}
              <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/90 shadow-2xs space-y-3.5">
                <h4 className="text-xs sm:text-sm font-black text-slate-900 flex items-center gap-2 border-b border-slate-100 pb-2.5">
                  <Coffee size={16} className="text-amber-700" />
                  <span>تفضيلات الضيافة والمشروبات</span>
                </h4>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">المشروب المفضل:</label>
                    <select
                      value={prefForm.favoriteBeverage || 'قهوة تركي'}
                      onChange={e => setPrefForm({ ...prefForm, favoriteBeverage: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-indigo-600 focus:bg-white"
                    >
                      <option value="قهوة تركي">قهوة تركي</option>
                      <option value="إسبريسو">إسبريسو</option>
                      <option value="قهوة عربية">قهوة عربية</option>
                      <option value="شاي كرك">شاي كرك</option>
                      <option value="شاي أحمر">شاي أحمر كلاسيكي</option>
                      <option value="شاي أخضر">شاي أخضر بالنعناع</option>
                      <option value="ماء فقط">ماء فقط</option>
                      <option value="عصير برتقال">عصير طازج</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">كمية السكر المفضلة:</label>
                    <select
                      value={prefForm.sugarLevel || 'one_spoon'}
                      onChange={e => setPrefForm({ ...prefForm, sugarLevel: e.target.value as any })}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-indigo-600 focus:bg-white"
                    >
                      <option value="none">بدون سكر (سادة)</option>
                      <option value="half">نصف ملعقة (سكر خفيف)</option>
                      <option value="one_spoon">ملعقة واحدة (مضبوط)</option>
                      <option value="two_spoons">ملعقتين</option>
                      <option value="extra">زيادة سكر (حلو)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">برودة الماء:</label>
                    <select
                      value={prefForm.waterTemperature || 'cold'}
                      onChange={e => setPrefForm({ ...prefForm, waterTemperature: e.target.value as any })}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-indigo-600 focus:bg-white"
                    >
                      <option value="cold">ماء بارد</option>
                      <option value="room">ماء عادي (حرارة الغرفة)</option>
                      <option value="none">لا يطلب ماء</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    ملاحظات عامة لطاقم العمل والاستقبال:
                  </label>
                  <input
                    type="text"
                    value={prefForm.generalNotes || ''}
                    onChange={e => setPrefForm({ ...prefForm, generalNotes: e.target.value })}
                    placeholder="مثال: يفضل عدم الحديث أثناء الجلسة، يفضل الجلوس بالصالة العائلية، عميل دائم..."
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs outline-none focus:border-indigo-600 focus:bg-white font-medium"
                  />
                </div>
              </div>
            </div>

            {/* Footer Buttons */}
            <div className="p-3 sm:p-4 border-t border-slate-200 bg-white flex justify-between items-center gap-2">
              <button
                type="button"
                onClick={() => setShowPreferencesModal(false)}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer transition-colors"
              >
                إغلاق
              </button>

              <button
                type="button"
                onClick={handleSavePreferencesInPOS}
                className="px-5 py-2 rounded-xl text-xs font-black bg-emerald-600 hover:bg-emerald-500 text-white shadow-md shadow-emerald-600/20 flex items-center gap-1.5 cursor-pointer transition-all active:scale-95"
              >
                <Save size={15} />
                <span>حفظ التفضيلات وتطبيقها فوراً</span>
              </button>
            </div>
          </div>
        </div>
      )}
      {/* مودال اختيار الفاتورة لعمل مرتجع في نقطة البيع */}
      {showPOSReturnInvoicePicker && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white rounded-2xl max-w-2xl w-full shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[85vh]">
            <div className="p-4 border-b border-slate-200 flex justify-between items-center bg-rose-50/50">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center">
                  <RotateCcw size={18} />
                </div>
                <div>
                  <h3 className="font-black text-slate-800 text-sm">اختيار فاتورة لعمل مرتجع مبيعات</h3>
                  <p className="text-slate-400 text-xs">ابحث عن الفاتورة برقمها أو اسم العميل أو رقم الجوال</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowPOSReturnInvoicePicker(false);
                    setPosSelectedInvoiceForReturn(null);
                    setPosReturnModalInitialMode('general');
                    setIsPOSReturnModalOpen(true);
                  }}
                  className="bg-amber-600 hover:bg-amber-700 text-white px-3 py-1.5 rounded-xl text-xs font-black shadow-xs cursor-pointer transition-all active:scale-95 flex items-center gap-1.5"
                >
                  <Package size={14} />
                  <span>مرتجع أصناف عام (بدون فاتورة)</span>
                </button>
                <button 
                  onClick={() => setShowPOSReturnInvoicePicker(false)}
                  className="w-8 h-8 rounded-lg bg-white hover:bg-slate-100 text-slate-400 hover:text-slate-600 flex items-center justify-center border border-slate-200"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            <div className="p-4 border-b border-slate-100 bg-slate-50">
              <div className="relative">
                <Search size={16} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={posReturnSearch}
                  onChange={(e) => setPosReturnSearch(e.target.value)}
                  placeholder="ابحث برقم الفاتورة، اسم العميل، جوال العميل..."
                  className="w-full bg-white border border-slate-200 rounded-xl pr-10 pl-4 py-2.5 text-xs font-bold outline-none focus:border-rose-500 shadow-xs"
                  autoFocus
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2">
              {invoices
                .filter(inv => {
                  if (inv.status === 'cancelled') return false;
                  if (!posReturnSearch.trim()) return true;
                  const q = posReturnSearch.toLowerCase().trim();
                  return (
                    inv.id.toLowerCase().includes(q) ||
                    (inv.clientName && inv.clientName.toLowerCase().includes(q)) ||
                    (inv.clientPhone && inv.clientPhone.includes(q))
                  );
                })
                .slice(0, 30)
                .map(inv => {
                  return (
                    <div
                      key={inv.id}
                      className="p-3 rounded-xl border border-slate-200 hover:border-rose-400 hover:bg-rose-50/20 transition-all flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-white"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono font-black text-xs text-slate-900 bg-slate-100 px-2 py-0.5 rounded-md">
                            #{inv.id}
                          </span>
                          <span className="font-bold text-xs text-slate-800">
                            {inv.clientName || 'عميل نقدي'}
                          </span>
                          {inv.clientPhone && (
                            <span className="text-[11px] font-mono text-slate-400">
                              ({inv.clientPhone})
                            </span>
                          )}
                          {inv.hasReturn && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-100 text-rose-800 border border-rose-200">
                              <RotateCcw size={10} />
                              مرتجع سابق: {Number(inv.returnedAmount || 0).toFixed(2)}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-3 mt-1.5 text-[11px] text-slate-400 font-medium">
                          <span>{new Date(inv.date).toLocaleDateString('ar-SA')}</span>
                          <span>•</span>
                          <span>{inv.items?.length || 0} أصناف/خدمات</span>
                          <span>•</span>
                          <span className="font-bold text-slate-700">
                            الإجمالي: {Number(inv.total).toFixed(2)} {settings.currency}
                          </span>
                        </div>
                      </div>

                      <button
                        onClick={() => {
                          setPosSelectedInvoiceForReturn(inv);
                          setPosReturnModalInitialMode('by_invoice');
                          setShowPOSReturnInvoicePicker(false);
                          setIsPOSReturnModalOpen(true);
                        }}
                        className="px-4 py-2 rounded-xl text-xs font-black bg-rose-600 hover:bg-rose-700 text-white flex items-center gap-1.5 shadow-sm transition-all active:scale-95 cursor-pointer whitespace-nowrap self-end sm:self-center"
                      >
                        <RotateCcw size={14} />
                        <span>تسجيل مرتجع ↵</span>
                      </button>
                    </div>
                  );
                })}

              {invoices.filter(i => i.status !== 'cancelled').length === 0 && (
                <div className="py-12 text-center text-slate-400 font-bold text-xs">
                  لا توجد فواتير مؤهلة للمرتجع حالياً
                </div>
              )}
            </div>

            <div className="p-3 border-t border-slate-200 bg-slate-50 flex justify-end">
              <button
                onClick={() => setShowPOSReturnInvoicePicker(false)}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-white hover:bg-slate-100 text-slate-700 border border-slate-200"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}

      {/* مودال عمل المرتجع الفعلي */}
      {isPOSReturnModalOpen && (
        <SalesReturnModal
          isOpen={true}
          onClose={() => {
            setIsPOSReturnModalOpen(false);
            setPosSelectedInvoiceForReturn(null);
          }}
          invoice={posSelectedInvoiceForReturn}
          initialMode={posReturnModalInitialMode}
          settings={settings}
          products={products}
          setProducts={setProducts}
          setItemMovements={setItemMovements}
          transactions={transactions}
          setTransactions={setTransactions}
          invoices={invoices}
          setInvoices={setInvoices}
          clients={clients}
          setClients={setClients}
          currentUser={currentUser}
          onReturnSuccess={(newReturn, updatedInvoice) => {
            if (updatedInvoice && setInvoices) {
              setInvoices(invoices.map(i => i.id === updatedInvoice.id ? updatedInvoice : i));
            }
            if (setSalesReturns) {
              setSalesReturns(prev => [newReturn, ...prev.filter(r => r.id !== newReturn.id)]);
            }
            setIsPOSReturnModalOpen(false);
            setPosSelectedInvoiceForReturn(null);
            setPosVoucherReturn(newReturn);
          }}
        />
      )}

      {/* مودال طباعة إشعار دائن (سند مرتجع مبيعات) */}
      {posVoucherReturn && (
        <SalesReturnVoucherModal
          isOpen={true}
          onClose={() => setPosVoucherReturn(null)}
          salesReturn={posVoucherReturn}
          settings={settings}
        />
      )}

      {/* 1. مودال إضافة سلفة لموظف (شاشة إضافة السلفة العادية) */}
      {showAdvanceModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto animate-in fade-in zoom-in duration-150" dir="rtl">
            <div className="flex justify-between items-center border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-amber-100 text-amber-800 flex items-center justify-center font-bold">
                  <Banknote size={20} />
                </div>
                <div>
                  <h3 className="font-black text-sm text-slate-900">تسجيل وصرف سلفة جديدة</h3>
                  <p className="text-[11px] text-slate-500">صرف سلفة نقدية على حساب الراتب وطباعة إيصال الصرف</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAdvanceModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-3">
              {/* اختيار الموظف المستفيد */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">الموظف المستفيد *</label>
                <select
                  value={advanceEmpId}
                  onChange={e => setAdvanceEmpId(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-amber-600 focus:bg-white cursor-pointer"
                >
                  <option value="">-- اختر الموظف --</option>
                  {activeEmployees.map(emp => (
                    <option key={emp.id} value={emp.id}>
                      {emp.name} ({emp.role || 'موظف'}) - كود: {emp.fingerprintCode || emp.id}
                    </option>
                  ))}
                </select>
              </div>

              {/* مبلغ السلفة */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center justify-between">
                  <span>مبلغ السلفة *</span>
                  <span className="text-[10px] text-slate-400 font-normal">بالعملة المحلية ({settings.currency})</span>
                </label>
                <input
                  type="number"
                  min="0.01"
                  step="any"
                  value={advanceAmount}
                  onChange={e => setAdvanceAmount(e.target.value === '' ? '' : Number(e.target.value))}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm font-black text-amber-800 font-mono outline-none focus:border-amber-600 focus:bg-white"
                  placeholder="0.00"
                />
              </div>

              {/* تاريخ الصرف */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">تاريخ الصرف *</label>
                <input
                  type="date"
                  value={advanceDate}
                  onChange={e => setAdvanceDate(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-amber-600 focus:bg-white cursor-pointer"
                />
              </div>

              {/* الخزينة المنصرف منها */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">الخزينة المنصرف منها كاش *</label>
                <select
                  value={advanceTreasuryId}
                  onChange={e => setAdvanceTreasuryId(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-amber-600 focus:bg-white cursor-pointer"
                >
                  {settings.treasuries.map(t => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* البيان والملاحظات */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">البيان والملاحظات</label>
                <input
                  type="text"
                  value={advanceNote}
                  onChange={e => setAdvanceNote(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-amber-600 focus:bg-white"
                  placeholder="سلفة نقدية على حساب الراتب..."
                />
              </div>
            </div>

            <div className="flex gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowAdvanceModal(false)}
                className="flex-1 py-2.5 rounded-xl border border-slate-200 text-slate-600 font-bold text-xs hover:bg-slate-50 transition-colors cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={isSavingAdvance}
                onClick={handleSaveAdvance}
                className="flex-1 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-black text-xs shadow-md shadow-amber-600/20 transition-all cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1.5 active:scale-95"
              >
                <Printer size={15} />
                <span>{isSavingAdvance ? 'جاري الصرف...' : 'صرف وطباعة السند'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 2. مودال إضافة إجازة لموظف */}
      {showLeaveModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto animate-in fade-in zoom-in duration-150" dir="rtl">
            <div className="flex justify-between items-center border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-blue-100 text-blue-800 flex items-center justify-center font-bold">
                  <CalendarCheck size={20} />
                </div>
                <div>
                  <h3 className="font-black text-sm text-slate-900">تسجيل إجازة موظف</h3>
                  <p className="text-[11px] text-slate-500">تسجيل وتوثيق إجازة اعتيادية أو بدون أجر</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowLeaveModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-3">
              {/* الموظف المستفيد */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">الموظف *</label>
                <select
                  value={leaveEmpId}
                  onChange={e => setLeaveEmpId(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-blue-600 focus:bg-white cursor-pointer"
                >
                  <option value="">-- اختر الموظف --</option>
                  {activeEmployees.map(emp => (
                    <option key={emp.id} value={emp.id}>
                      {emp.name} ({emp.role || 'موظف'})
                    </option>
                  ))}
                </select>
              </div>

              {/* نوع الإجازة */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">نوع الإجازة:</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setLeaveType('paid')}
                    className={`py-2 px-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                      leaveType === 'paid' ? 'bg-blue-50 border-blue-400 text-blue-800 shadow-xs' : 'bg-slate-50 border-slate-200 text-slate-600'
                    }`}
                  >
                    إجازة مدفوعة الأجر
                  </button>
                  <button
                    type="button"
                    onClick={() => setLeaveType('quarter_day')}
                    className={`py-2 px-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                      leaveType === 'quarter_day' ? 'bg-cyan-50 border-cyan-400 text-cyan-800 shadow-xs' : 'bg-slate-50 border-slate-200 text-slate-600'
                    }`}
                  >
                    إجازة ربع يوم
                  </button>
                  <button
                    type="button"
                    onClick={() => setLeaveType('half_day')}
                    className={`py-2 px-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                      leaveType === 'half_day' ? 'bg-indigo-50 border-indigo-400 text-indigo-800 shadow-xs' : 'bg-slate-50 border-slate-200 text-slate-600'
                    }`}
                  >
                    إجازة نصف يوم
                  </button>
                  <button
                    type="button"
                    onClick={() => setLeaveType('unpaid')}
                    className={`py-2 px-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                      leaveType === 'unpaid' ? 'bg-amber-50 border-amber-400 text-amber-800 shadow-xs' : 'bg-slate-50 border-slate-200 text-slate-600'
                    }`}
                  >
                    إجازة بدون أجر
                  </button>
                </div>
              </div>

              {/* التواريخ */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">من تاريخ *</label>
                  <input
                    type="date"
                    value={leaveStartDate}
                    onChange={e => setLeaveStartDate(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-blue-600 focus:bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">إلى تاريخ *</label>
                  <input
                    type="date"
                    value={leaveEndDate}
                    onChange={e => setLeaveEndDate(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-blue-600 focus:bg-white"
                  />
                </div>
              </div>

              {/* إجمالي الأيام */}
              <div className="bg-blue-50/60 border border-blue-200 rounded-xl px-3 py-2 text-xs flex justify-between items-center text-blue-900 font-bold">
                <span>إجمالي أيام الإجازة:</span>
                <span className="font-mono text-sm font-black bg-white px-2 py-0.5 rounded-lg border border-blue-200 text-blue-700">
                  {leaveDaysCount} يوم
                </span>
              </div>

              {/* سبب الإجازة */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">سبب الإجازة والملاحظات</label>
                <input
                  type="text"
                  value={leaveReason}
                  onChange={e => setLeaveReason(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-blue-600 focus:bg-white"
                  placeholder="إجازة اعتيادية سنوية..."
                />
              </div>
            </div>

            <div className="flex gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowLeaveModal(false)}
                className="flex-1 py-2.5 rounded-xl border border-slate-200 text-slate-600 font-bold text-xs hover:bg-slate-50 transition-colors cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={isSavingLeave}
                onClick={handleSaveLeave}
                className="flex-1 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-black text-xs shadow-md shadow-blue-600/20 transition-all cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1.5 active:scale-95"
              >
                <CalendarCheck size={15} />
                <span>{isSavingLeave ? 'جاري الحفظ...' : 'حفظ الإجازة'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 3. مودال تسجيل خصم أو جزاء */}
      {showPenaltyModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto animate-in fade-in zoom-in duration-150" dir="rtl">
            <div className="flex justify-between items-center border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-rose-100 text-rose-800 flex items-center justify-center font-bold">
                  <MinusCircle size={20} />
                </div>
                <div>
                  <h3 className="font-black text-sm text-slate-900">تسجيل خصم أو جزاء إداري</h3>
                  <p className="text-[11px] text-slate-500">استقطاع نقدي أو خصم أيام مع طباعة السند</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowPenaltyModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-3">
              {/* الموظف */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">الموظف *</label>
                <select
                  value={penaltyEmpId}
                  onChange={e => setPenaltyEmpId(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-rose-600 focus:bg-white cursor-pointer"
                >
                  <option value="">-- اختر الموظف --</option>
                  {activeEmployees.map(emp => (
                    <option key={emp.id} value={emp.id}>
                      {emp.name} ({emp.role || 'موظف'})
                    </option>
                  ))}
                </select>
              </div>

              {/* نوع الخصم */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">نوع الخصم:</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPenaltyType('penalty_cash')}
                    className={`py-2 rounded-xl text-xs font-bold border transition-all ${
                      penaltyType === 'penalty_cash' ? 'bg-rose-50 border-rose-400 text-rose-800 shadow-xs' : 'bg-slate-50 border-slate-200 text-slate-600'
                    }`}
                  >
                    مبلغ نقدي ({settings.currency})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPenaltyType('penalty_days')}
                    className={`py-2 rounded-xl text-xs font-bold border transition-all ${
                      penaltyType === 'penalty_days' ? 'bg-rose-50 border-rose-400 text-rose-800 shadow-xs' : 'bg-slate-50 border-slate-200 text-slate-600'
                    }`}
                  >
                    خصم أيام من الراتب
                  </button>
                </div>
              </div>

              {/* القيمة أو الأيام */}
              {penaltyType === 'penalty_days' ? (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">عدد الأيام المخصومة *</label>
                  <input
                    type="number"
                    min="0.5"
                    step="0.5"
                    value={penaltyDays}
                    onChange={e => setPenaltyDays(Number(e.target.value))}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-bold text-rose-800 outline-none focus:border-rose-600 focus:bg-white"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center justify-between">
                    <span>مبلغ الخصم *</span>
                    <span className="text-[10px] text-slate-400 font-normal">بالعملة المحلية ({settings.currency})</span>
                  </label>
                  <input
                    type="number"
                    min="0.01"
                    step="any"
                    value={penaltyAmount}
                    onChange={e => setPenaltyAmount(e.target.value === '' ? '' : Number(e.target.value))}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm font-black text-rose-800 font-mono outline-none focus:border-rose-600 focus:bg-white"
                    placeholder="0.00"
                  />
                </div>
              )}

              {/* تاريخ الخصم */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">تاريخ الخصم *</label>
                <input
                  type="date"
                  value={penaltyDate}
                  onChange={e => setPenaltyDate(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-rose-600 focus:bg-white"
                />
              </div>

              {/* سبب الخصم */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">سبب الخصم والملاحظات</label>
                <input
                  type="text"
                  value={penaltyNote}
                  onChange={e => setPenaltyNote(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-rose-600 focus:bg-white"
                  placeholder="سبب الخصم أو الجزاء الإداري..."
                />
              </div>
            </div>

            <div className="flex gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowPenaltyModal(false)}
                className="flex-1 py-2.5 rounded-xl border border-slate-200 text-slate-600 font-bold text-xs hover:bg-slate-50 transition-colors cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={isSavingPenalty}
                onClick={handleSavePenalty}
                className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-black text-xs shadow-md shadow-rose-600/20 transition-all cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1.5 active:scale-95"
              >
                <Printer size={15} />
                <span>{isSavingPenalty ? 'جاري التسجيل...' : 'تسجيل وطباعة السند'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 4. مودال تسجيل مكافأة وحافز تميز */}
      {showBonusModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto animate-in fade-in zoom-in duration-150" dir="rtl">
            <div className="flex justify-between items-center border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-emerald-100 text-emerald-800 flex items-center justify-center font-bold">
                  <Award size={20} />
                </div>
                <div>
                  <h3 className="font-black text-sm text-slate-900">تسجيل مكافأة وحافز تميز</h3>
                  <p className="text-[11px] text-slate-500">صرف مكافأة أداء وتشجيع للموظف مع طباعة السند</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowBonusModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-3">
              {/* الموظف */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">الموظف *</label>
                <select
                  value={bonusEmpId}
                  onChange={e => setBonusEmpId(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-emerald-600 focus:bg-white cursor-pointer"
                >
                  <option value="">-- اختر الموظف --</option>
                  {activeEmployees.map(emp => (
                    <option key={emp.id} value={emp.id}>
                      {emp.name} ({emp.role || 'موظف'})
                    </option>
                  ))}
                </select>
              </div>

              {/* مبلغ المكافأة */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center justify-between">
                  <span>مبلغ المكافأة *</span>
                  <span className="text-[10px] text-slate-400 font-normal">بالعملة المحلية ({settings.currency})</span>
                </label>
                <input
                  type="number"
                  min="0.01"
                  step="any"
                  value={bonusAmount}
                  onChange={e => setBonusAmount(e.target.value === '' ? '' : Number(e.target.value))}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm font-black text-emerald-800 font-mono outline-none focus:border-emerald-600 focus:bg-white"
                  placeholder="0.00"
                />
              </div>

              {/* تاريخ المكافأة */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">تاريخ المكافأة *</label>
                <input
                  type="date"
                  value={bonusDate}
                  onChange={e => setBonusDate(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-emerald-600 focus:bg-white"
                />
              </div>

              {/* سبب المكافأة */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">سبب المكافأة والملاحظات</label>
                <input
                  type="text"
                  value={bonusNote}
                  onChange={e => setBonusNote(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-emerald-600 focus:bg-white"
                  placeholder="مكافأة أداء وحافز تميز..."
                />
              </div>
            </div>

            <div className="flex gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowBonusModal(false)}
                className="flex-1 py-2.5 rounded-xl border border-slate-200 text-slate-600 font-bold text-xs hover:bg-slate-50 transition-colors cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={isSavingBonus}
                onClick={handleSaveBonus}
                className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs shadow-md shadow-emerald-600/20 transition-all cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1.5 active:scale-95"
              >
                <Printer size={15} />
                <span>{isSavingBonus ? 'جاري التسجيل...' : 'تسجيل وطباعة السند'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
