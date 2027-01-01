import React, { useState, useMemo, useEffect, useRef } from 'react';
import { 
  Booking, AppSettings, ServiceItem, Employee, Client, Branch, 
  AppUser, BlockedDateEntry, BlockedHourEntry, StaffUnavailabilityEntry,
  AdvancePayment, Transaction, Product, BookingService, BookingRulesSettings, MakeupArtist, SalonGalleryItem
} from '../types';
import { 
  Calendar as CalendarIcon, Plus, Printer, Edit2, X, ShoppingCart, 
  Search, ChevronRight, ChevronLeft, ChevronsRight, ChevronsLeft, ChevronDown, ChevronUp, Clock, User, Phone, 
  Scissors, CheckCircle2, AlertCircle, Sparkles, Filter, 
  List, Grid3X3, Eye, CalendarDays, ArrowRight, Sliders, 
  CalendarOff, ShieldAlert, Trash2, Lock, ShieldCheck, Check,
  DollarSign, Wallet, CreditCard, Banknote, XCircle, FileSpreadsheet,
  MapPin, ShoppingBag, Package, Pencil, AlertTriangle, RotateCcw, CheckCircle,
  Globe, Zap, Info, Tag, Landmark, BarChart3, ArrowLeft, Star, Gift, Camera, Image as ImageIcon
} from 'lucide-react';
import { processImageFile } from '../utils/imageUpload';
import { 
  isDateBlocked, isHourBlocked, isStaffAvailableOnDate, 
  isStaffAvailableAtTime, timeSlotToMinutes, generateSalonTimeSlots, 
  isStaffBookedAtSlot, minutesToFormattedSlot 
} from '../utils/bookingAvailability';
import { QueueService } from '../services/queueService';
import { DB } from '../services/db';
import { escapeHtml, sanitizeUrl } from '../utils/sanitize';
import { isBarberEmployee } from '../utils/employeeHelper';
import { BookingsImportModal } from './BookingsImportModal';
import { EvolutionApiService } from '../services/evolutionApiService';
import { MessageCircle, Send, Copy } from 'lucide-react';
import { generateCode39Svg } from '../utils/printQueueSlip';
import { getEnglishCurrencyCode } from './InvoiceReceiptCard';
import { safeStorage } from '../utils/safeStorage';
import { getSalonTimezone, getSalonNow } from '../utils/timezone';

// Format time string (e.g. "14:30" or "09:00") into 12-hour format with AM/PM (ص / م)
export function formatTo12Hour(timeStr?: string, lang: 'ar' | 'en' = 'ar'): string {
  if (!timeStr) return '';
  const clean = timeStr.trim();
  if (clean.includes('ص') || clean.includes('م') || /am|pm/i.test(clean)) {
    if (lang === 'en') {
      return clean.replace(/ص/g, 'AM').replace(/م/g, 'PM');
    }
    return clean;
  }
  const parts = clean.split(':');
  if (parts.length >= 2) {
    let hours = parseInt(parts[0], 10);
    const minutes = parts[1].padStart(2, '0').substring(0, 2);
    if (!isNaN(hours)) {
      const ampm = lang === 'en' ? (hours >= 12 ? 'PM' : 'AM') : (hours >= 12 ? 'م' : 'ص');
      const h12 = hours % 12 || 12;
      return `${h12.toString().padStart(2, '0')}:${minutes} ${ampm}`;
    }
  }
  return clean;
}

// Format date and time string into readable 12-hour format: YYYY-MM-DD hh:mm ص/م
export function formatDateTime(dtStr?: string): string {
  if (!dtStr) return '-';
  try {
    const clean = String(dtStr).trim();
    if (!clean) return '-';
    // If it's only YYYY-MM-DD without time
    if (clean.length === 10 && clean.split('-').length === 3 && !clean.includes('T') && !clean.includes(' ')) {
      return clean;
    }
    const d = new Date(clean);
    if (isNaN(d.getTime())) return clean;
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    let hours = d.getHours();
    const minutes = String(d.getMinutes()).padStart(2, '0');
    const ampm = hours >= 12 ? 'م' : 'ص';
    const h12 = hours % 12 || 12;
    const h12Str = String(h12).padStart(2, '0');
    return `${yyyy}-${mm}-${dd} ${h12Str}:${minutes} ${ampm}`;
  } catch {
    return dtStr;
  }
}

// Booking calculation utilities
import { calculateServiceLineDiscount, calculateServiceLinePrice, calculateBookingTotals } from '../utils/bookingTotals';
export { calculateServiceLineDiscount, calculateServiceLinePrice, calculateBookingTotals };

export function getBookingAdvances(b: any): AdvancePayment[] {
  if (!b) return [];
  const raw = b.advancePayments || b.advance_payments;
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    } catch {}
  }
  return [];
}

export function getBookingTotalAdvances(b: any): number {
  return getBookingAdvances(b).reduce((sum, a) => sum + (Number(a.amount) || 0), 0);
}

// Helper to format booking creation date & time (تاريخ ووقت إنشاء الحجز) - 12-hour format
export function formatBookingCreatedAt(booking: Booking): string {
  if (!booking) return '';
  const createdRaw = booking.createdAt || (booking as any).created_at;
  const pad = (n: number) => n.toString().padStart(2, '0');
  if (createdRaw) {
    const d = new Date(createdRaw);
    if (!isNaN(d.getTime())) {
      const datePart = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      const hours = d.getHours();
      const minutes = pad(d.getMinutes());
      const ampm = hours >= 12 ? 'م' : 'ص';
      const formattedHours = pad(hours % 12 || 12);
      return `${datePart} - ${formattedHours}:${minutes} ${ampm}`;
    }
  }
  const d = new Date();
  const datePart = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const hours = d.getHours();
  const minutes = pad(d.getMinutes());
  const ampm = hours >= 12 ? 'م' : 'ص';
  const formattedHours = pad(hours % 12 || 12);
  return `${datePart} - ${formattedHours}:${minutes} ${ampm}`;
}

// Helper to normalize Arabic text for search matching
export function normalizeArabicText(text?: string | null): string {
  if (!text) return '';
  return String(text)
    .toLowerCase()
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[\u064B-\u065F\u0670]/g, '') // remove tashkeel/diacritics
    .replace(/ـ/g, '') // remove tatweel
    .replace(/[^\w\s\u0600-\u06FF]/g, ' ')
    .trim();
}

// Helper to normalize phone numbers (convert Arabic-Indic numerals to ASCII, extract digits)
export function normalizePhone(phone?: string | null): string {
  if (!phone) return '';
  const arabicIndicMap: Record<string, string> = {
    '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
    '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9'
  };
  const asciiPhone = String(phone).replace(/[٠-٩]/g, d => arabicIndicMap[d] || d);
  return asciiPhone.replace(/\D/g, '');
}

// Comprehensive search matcher for bookings across table, calendar and postponed views
export function matchesBookingSearch(b: Booking, searchQuery: string): boolean {
  if (!searchQuery || !searchQuery.trim()) return true;
  const rawQ = searchQuery.trim();
  const normQ = normalizeArabicText(rawQ);
  const qTokens = normQ.split(/\s+/).filter(Boolean);
  const qDigits = normalizePhone(rawQ);

  // Normalize services safely
  const rawServices = b.services || (b as any).items;
  let servicesList: any[] = [];
  if (Array.isArray(rawServices)) {
    servicesList = rawServices;
  } else if (typeof rawServices === 'string') {
    try {
      const parsed = JSON.parse(rawServices);
      if (Array.isArray(parsed)) servicesList = parsed;
    } catch {}
  }

  // Safe client name
  const normClient = normalizeArabicText(b.clientName);

  // Safe phone
  const rawPhone = String(b.phone || '');
  const normPhoneDigits = normalizePhone(rawPhone);

  // Safe services names & technician names
  const servicesText = servicesList
    .map(s => `${s?.serviceName || s?.name || ''} ${s?.technicianName || s?.employeeName || ''}`)
    .join(' ');
  const normServices = normalizeArabicText(servicesText);

  // Safe artist
  const normArtist = normalizeArabicText(b.artistName);

  // Safe IDs, codes, barcode, queue
  const idText = `${b.id || ''} ${b.bookingCode || ''} ${(b as any).booking_code || ''} ${b.queueNumber ? `b-${b.queueNumber}` : ''} ${b.queueNumber || ''}`.toLowerCase();

  // Safe notes
  const notesText = normalizeArabicText(`${b.notes || ''} ${b.clientNotes || ''}`);

  // Creation date formatting
  const formattedCreation = formatBookingCreatedAt(b);
  const rawCreated = String(b.createdAt || (b as any).created_at || '');
  const creationText = `${rawCreated} ${formattedCreation}`.toLowerCase();

  // Booking scheduled date
  const scheduledDateText = String(b.date || '').toLowerCase();

  // Composite searchable text
  const compositeSearchableText = `${normClient} ${normServices} ${normArtist} ${idText} ${notesText} ${creationText} ${scheduledDateText}`;

  // Phone matching: matches if user typed at least 3 digits
  const phoneMatches = qDigits.length >= 3 && (normPhoneDigits.includes(qDigits) || rawPhone.includes(qDigits));

  // Multi-token match: every word typed by user must appear in composite text
  const allTokensMatch = qTokens.length > 0 && qTokens.every(tok => compositeSearchableText.includes(tok));

  // Raw fallback matching (in case of exact alphanumeric codes)
  const rawLowerQ = rawQ.toLowerCase();
  const rawMatch = idText.includes(rawLowerQ) || rawPhone.includes(rawLowerQ);

  return Boolean(phoneMatches || allTokensMatch || rawMatch);
}

export function BookingsScreen({ 
  settings, 
  setSettings,
  bookings, 
  setBookings, 
  onToPOS, 
  services, 
  products = [],
  employees,
  clients = [],
  allSalonClients = [],
  setClients,
  activeBranchId,
  branches = [],
  currentUser,
  transactions = [],
  setTransactions,
  shiftData
}: { 
  settings: AppSettings, 
  setSettings?: (s: AppSettings) => void,
  bookings: Booking[], 
  setBookings: (b: Booking[]) => void, 
  onToPOS: (b: Booking) => void, 
  services: ServiceItem[], 
  products?: Product[],
  employees: Employee[],
  clients?: Client[],
  allSalonClients?: Client[],
  setClients?: (c: Client[]) => void,
  activeBranchId?: string,
  branches?: Branch[],
  currentUser?: AppUser | null,
  transactions?: Transaction[],
  setTransactions?: (t: Transaction[] | ((prev: Transaction[]) => Transaction[])) => void,
  shiftData?: { isOpen: boolean; date: string; initialCash?: number }
}) {
  // Permission to adjust booking rules
  const canManageBookingSettings = currentUser?.actions.includes('manage_booking_settings') || 
    currentUser?.actions.includes('*') || 
    currentUser?.role === 'admin' || 
    currentUser?.role === 'owner' || 
    currentUser?.role === 'programmer';

  // Permission to edit bookings
  const canEditBooking = !currentUser || 
    currentUser.role === 'admin' || 
    currentUser.role === 'owner' || 
    currentUser.role === 'programmer' || 
    currentUser.actions?.includes('manage_bookings_edit') || 
    currentUser.actions?.includes('*');

  // Permission to permanently delete bookings
  const canDeleteBooking = !currentUser || 
    currentUser.role === 'admin' || 
    currentUser.role === 'owner' || 
    currentUser.role === 'programmer' || 
    currentUser.actions?.includes('manage_bookings_delete') || 
    currentUser.actions?.includes('*');

  // Primary Screen Tab: 'table' (default) | 'calendar' | 'postponed'
  const [activeMainTab, setActiveMainTab] = useState<'table' | 'calendar' | 'postponed'>('table');

  // Excel Import Modal State
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [bookingReceiptLangOverride, setBookingReceiptLangOverride] = useState<'ar' | 'en' | null>(null);
  const [isSendingTomorrowWhatsApp, setIsSendingTomorrowWhatsApp] = useState(false);
  const [isSendingReminderWhatsApp, setIsSendingReminderWhatsApp] = useState(false);
  const [isResendingConfirmWhatsApp, setIsResendingConfirmWhatsApp] = useState(false);

  const handleSendTomorrowBookingsToOwner = async () => {
    if (settings.whatsappEnabled === false) {
      alert('الواتساب معطل حالياً في إعدادات النظام. يرجى تفعيله أولاً من شاشة الإعدادات.');
      return;
    }
    if (settings.whatsappSettings && settings.whatsappSettings.sendTomorrowBookingsToOwner === false) {
      const proceed = window.confirm('تنبيه: خيار (إرسال حجوزات الغد للمالك) معطل في إعدادات الواتساب.\nهل ترغب في المتابعة والإرسال على أي حال؟');
      if (!proceed) return;
    }

    const d = new Date();
    d.setDate(d.getDate() + 1);
    const tomorrowStr = d.toISOString().split('T')[0];

    const tomorrowBookings = bookings.filter(b => 
      b.date === tomorrowStr && 
      b.status !== 'cancelled' && 
      b.status !== 'postponed' && 
      (!activeBranchId || b.branchId === activeBranchId)
    );

    const ownerPhone = settings.ownerPhone || settings.phone;
    if (!ownerPhone) {
      alert('لم يتم تسجيل رقم هاتف المالك في الإعدادات. يرجى تسجيل رقم هاتف المالك في شاشة الإعدادات العامة أولاً.');
      return;
    }

    if (tomorrowBookings.length === 0) {
      const sendEmpty = window.confirm(`لا توجد حجوزات مؤكدة مسجلة ليوم الغد (${tomorrowStr}). هل ترغب في إرسال إشعار للمالك يفيد بعدم وجود حجوزات؟`);
      if (!sendEmpty) return;
    }

    setIsSendingTomorrowWhatsApp(true);
    try {
      const res = await EvolutionApiService.sendTomorrowBookingsToOwnerWhatsApp(
        settings,
        tomorrowBookings,
        ownerPhone,
        activeBranchId
      );
      if (res.success) {
        alert(`تم إرسال ملخص حجوزات الغد (${tomorrowBookings.length} حجز) بنجاح إلى هاتف المالك (${ownerPhone}).`);
      } else {
        alert(`فشل إرسال تقرير حجوزات الغد: ${res.error || 'خطأ غير معروف'}`);
      }
    } catch (err: any) {
      alert('حدث خطأ أثناء إرسال الواتساب: ' + (err?.message || err));
    } finally {
      setIsSendingTomorrowWhatsApp(false);
    }
  };

  const handleSendBookingReminder = async (targetBooking: Booking) => {
    const bPhone = targetBooking.phone || (targetBooking as any).clientPhone;
    if (!bPhone) {
      alert('لا يوجد رقم هاتف مسجل لهذا العميل.');
      return;
    }
    if (settings.whatsappEnabled === false) {
      alert('الواتساب معطل حالياً في إعدادات النظام.');
      return;
    }
    if (settings.whatsappSettings && settings.whatsappSettings.sendBookingReminder === false) {
      const proceed = window.confirm('تنبيه: خيار (تذكير العميل قبل موعد الحجز) معطل في إعدادات الواتساب.\nهل ترغب في المتابعة والإرسال على أي حال؟');
      if (!proceed) return;
    }

    setIsSendingReminderWhatsApp(true);
    try {
      const res = await EvolutionApiService.sendBookingReminderWhatsApp(
        settings,
        targetBooking,
        targetBooking.branchId || activeBranchId
      );
      if (res.success) {
        alert(`تم إرسال تذكير الموعد للعميل (${targetBooking.clientName}) عبر الواتساب بنجاح.`);
      } else {
        alert(`فشل إرسال التذكير: ${res.error || 'خطأ غير معروف'}`);
      }
    } catch (err: any) {
      alert('حدث خطأ أثناء الإرسال: ' + (err?.message || err));
    } finally {
      setIsSendingReminderWhatsApp(false);
    }
  };

  const handleResendBookingConfirmation = async (targetBooking: Booking) => {
    const bPhone = targetBooking.phone || (targetBooking as any).clientPhone;
    if (!bPhone) {
      alert('لا يوجد رقم هاتف مسجل لهذا العميل.');
      return;
    }
    if (settings.whatsappEnabled === false) {
      alert('الواتساب معطل حالياً في إعدادات النظام.');
      return;
    }

    setIsResendingConfirmWhatsApp(true);
    try {
      const isModified = Boolean(targetBooking.updatedAt || (targetBooking as any).updated_at);
      const res = await EvolutionApiService.sendBookingConfirmationWhatsApp(
        settings,
        targetBooking,
        targetBooking.branchId || activeBranchId,
        isModified
      );
      if (res.success) {
        alert(`تم إرسال تفاصيل وإيصال الحجز ${isModified ? 'المعدل ' : ''}للعميل (${targetBooking.clientName}) بنجاح.`);
      } else {
        alert(`فشل إرسال التأكيد: ${res.error || 'خطأ غير معروف'}`);
      }
    } catch (err: any) {
      alert('حدث خطأ أثناء الإرسال: ' + (err?.message || err));
    } finally {
      setIsResendingConfirmWhatsApp(false);
    }
  };

  // Booking Rules Modal State
  const [showRulesModal, setShowRulesModal] = useState(false);
  const [rulesActiveTab, setRulesActiveTab] = useState<'blocked_dates' | 'blocked_hours' | 'staff_unavail' | 'capacity' | 'gallery'>('capacity');
  
  // Forms inside rules modal
  const [blockDateInput, setBlockDateInput] = useState({ date: new Date().toISOString().split('T')[0], reason: 'عطلة رسمية / إغلاق للصيانة' });
  const [blockHourInput, setBlockHourInput] = useState({ date: new Date().toISOString().split('T')[0], time: '14:00', reason: 'فترة صيانة / راحة' });
  const [staffUnavailInput, setStaffUnavailInput] = useState({ employeeId: employees[0]?.id || '', date: new Date().toISOString().split('T')[0], reason: 'إجازة خاصة' });
  
  // Advanced Booking Capacity & Timing Config
  const [maxPerStaffInput, setMaxPerStaffInput] = useState<number>(settings.bookingRules?.maxBookingsPerHour || 2);
  const [slotIntervalInput, setSlotIntervalInput] = useState<15 | 30 | 60>((settings.bookingRules?.slotIntervalMinutes as 15 | 30 | 60) || 30);
  const [clientCancelMinHoursInput, setClientCancelMinHoursInput] = useState<number>(settings.bookingRules?.clientCancelMinHours ?? 2);
  const [openingTimeInput, setOpeningTimeInput] = useState<string>(settings.bookingRules?.openingTime || '10:00');
  const [closingTimeInput, setClosingTimeInput] = useState<string>(settings.bookingRules?.closingTime || '23:00');

  // مزامنة حقول قواعد توافر الحجوزات تلقائياً عند تحميل الإعدادات من قاعدة البيانات أو فتح النافذة
  useEffect(() => {
    const br = settings.bookingRules;
    if (!br) return;
    if (br.maxBookingsPerHour !== undefined) setMaxPerStaffInput(br.maxBookingsPerHour || 2);
    if (br.slotIntervalMinutes !== undefined) setSlotIntervalInput((br.slotIntervalMinutes as 15 | 30 | 60) || 30);
    if (br.clientCancelMinHours !== undefined) setClientCancelMinHoursInput(br.clientCancelMinHours ?? 2);
    if (br.openingTime) setOpeningTimeInput(br.openingTime);
    if (br.closingTime) setClosingTimeInput(br.closingTime);
  }, [
    settings.bookingRules?.maxBookingsPerHour,
    settings.bookingRules?.slotIntervalMinutes,
    settings.bookingRules?.clientCancelMinHours,
    settings.bookingRules?.openingTime,
    settings.bookingRules?.closingTime
  ]);

  // Per-Salon Style Gallery (Lookbook) Management State (معزول تماماً لكل صالون)
  const [galleryTitleInput, setGalleryTitleInput] = useState('');
  const [galleryCategoryInput, setGalleryCategoryInput] = useState<SalonGalleryItem['category']>('haircut');
  const [galleryServiceIdInput, setGalleryServiceIdInput] = useState('');
  const [galleryImagePreview, setGalleryImagePreview] = useState('');
  const [isUploadingGalleryPhoto, setIsUploadingGalleryPhoto] = useState(false);

  const handleGalleryPhotoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploadingGalleryPhoto(true);
    try {
      const processed = await processImageFile(file);
      if (processed?.dataUrl) {
        setGalleryImagePreview(processed.dataUrl);
      } else if (typeof processed === 'string') {
        setGalleryImagePreview(processed);
      }
    } catch (err) {
      alert('تعذر معالجة الصورة، يرجى اختيار صورة بصيغة JPG أو PNG');
    } finally {
      setIsUploadingGalleryPhoto(false);
    }
  };

  const handleAddGalleryItem = () => {
    if (!galleryImagePreview) {
      alert('يرجى رفع صورة القصة أو التسريحة أولاً');
      return;
    }
    if (!galleryTitleInput.trim()) {
      alert('يرجى كتابة عنوان مختصر للصورة (مثل: قصة كلاسيكية أو صبغة أشقر)');
      return;
    }
    const newItem: SalonGalleryItem = {
      id: 'gal-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      salonId: settings.salonId || '',
      title: galleryTitleInput.trim(),
      category: galleryCategoryInput,
      imageUrl: galleryImagePreview,
      serviceId: galleryServiceIdInput || undefined,
      createdAt: new Date().toISOString()
    };
    const currentGallery = (settings.salonGallery || []).filter(g => !g.salonId || !settings.salonId || g.salonId === settings.salonId);
    const updatedGallery = [newItem, ...currentGallery];
    if (setSettings) {
      const newSettings = { ...settings, salonGallery: updatedGallery };
      setSettings(newSettings);
      safeStorage.setAppSettings(newSettings);
    }
    setGalleryTitleInput('');
    setGalleryServiceIdInput('');
    setGalleryImagePreview('');
  };

  const handleDeleteGalleryItem = (itemId: string) => {
    if (!window.confirm('هل ترغب في حذف هذه الصورة من معرض الصالون؟')) return;
    const updatedGallery = (settings.salonGallery || []).filter(g => g.id !== itemId);
    if (setSettings) {
      const newSettings = { ...settings, salonGallery: updatedGallery };
      setSettings(newSettings);
      safeStorage.setAppSettings(newSettings);
    }
  };

  // Effective salon timezone from registered country / settings
  const effectiveSalonTz = useMemo(() => {
    const curBranch = branches.find(b => b.id === activeBranchId);
    return getSalonTimezone(settings, curBranch);
  }, [settings, branches, activeBranchId]);

  // Current date string strictly in the salon's physical country timezone
  const salonTodayStr = useMemo(() => {
    return getSalonNow(effectiveSalonTz).todayStr;
  }, [effectiveSalonTz]);

  // Calendar Navigation & View State (initialized to Today in salon country timezone)
  const [currentDate, setCurrentDate] = useState<Date>(() => {
    const today = getSalonNow(getSalonTimezone(settings)).todayStr;
    const [y, m, d] = today.split('-').map(Number);
    return new Date(y, m - 1, d, 12, 0, 0);
  });
  const [activeView, setActiveView] = useState<'day' | 'week' | 'month'>('week');
  const [selectedTech, setSelectedTech] = useState<string>('all');
  const [selectedArtist, setSelectedArtist] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Makeup Artists State (للتصفية والفلترة باسم الميكب ارتست)
  const [makeupArtistsList, setMakeupArtistsList] = useState<MakeupArtist[]>([]);

  useEffect(() => {
    let isMounted = true;
    DB.fetchMakeupArtists(settings.salonId).then(list => {
      if (isMounted && list) {
        setMakeupArtistsList(list);
      }
    }).catch(e => console.error('Error fetching makeup artists in BookingsScreen:', e));
    return () => { isMounted = false; };
  }, [settings.salonId]);

  // Unique list of makeup artists (from database + recorded bookings)
  const availableArtists = useMemo(() => {
    const map = new Map<string, { id: string; name: string }>();
    (makeupArtistsList || []).forEach(a => {
      if (a.id && a.name) map.set(a.id, { id: a.id, name: a.name });
    });
    (bookings || []).forEach(b => {
      if (b.artistId && b.artistName && !map.has(b.artistId)) {
        map.set(b.artistId, { id: b.artistId, name: b.artistName });
      } else if (!b.artistId && b.artistName && !map.has(b.artistName)) {
        map.set(b.artistName, { id: b.artistName, name: b.artistName });
      }
    });
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  }, [makeupArtistsList, bookings]);

  // Table List Filters
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [createdDateFrom, setCreatedDateFrom] = useState('');
  const [createdDateTo, setCreatedDateTo] = useState('');

  // Table List Pagination State
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(15);

  // Table Container Ref for Horizontal Scrolling (أزرار التنقل الأفقي للجدول)
  const tableScrollRef = useRef<HTMLDivElement>(null);
  const scrollTableRight = () => {
    tableScrollRef.current?.scrollBy({ left: 300, behavior: 'smooth' });
  };
  const scrollTableLeft = () => {
    tableScrollRef.current?.scrollBy({ left: -300, behavior: 'smooth' });
  };

  // Reset pagination to page 1 on filter changes
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, statusFilter, selectedTech, selectedArtist, dateFrom, dateTo, createdDateFrom, createdDateTo, activeBranchId]);

  // Collapsible Top Statistics & Filters State (قابلة للطي والفرد لتوفير المساحة)
  const [isTopExpanded, setIsTopExpanded] = useState<boolean>(() => {
    try {
      const s = localStorage.getItem('smartcut_bookings_show_top');
      return s !== null ? JSON.parse(s) : false;
    } catch {
      return false;
    }
  });

  const toggleTopExpanded = () => {
    setIsTopExpanded(prev => {
      const next = !prev;
      try {
        localStorage.setItem('smartcut_bookings_show_top', JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const hasActiveFilters = Boolean(
    dateFrom || dateTo || createdDateFrom || createdDateTo || 
    statusFilter !== 'all' || selectedTech !== 'all' || selectedArtist !== 'all' || 
    searchQuery.trim()
  );

  const activeFiltersCount = useMemo(() => {
    return [
      Boolean(dateFrom || dateTo),
      Boolean(createdDateFrom || createdDateTo),
      statusFilter !== 'all',
      selectedTech !== 'all',
      selectedArtist !== 'all',
      Boolean(searchQuery.trim())
    ].filter(Boolean).length;
  }, [dateFrom, dateTo, createdDateFrom, createdDateTo, statusFilter, selectedTech, selectedArtist, searchQuery]);

  // Modals & Details State
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingBooking, setEditingBooking] = useState<Booking | null>(null);
  const [sendWhatsAppOnSave, setSendWhatsAppOnSave] = useState(true);
  const [selectedBookingDetails, setSelectedBookingDetails] = useState<Booking | null>(null);
  const [confirmDepositTarget, setConfirmDepositTarget] = useState<Booking | null>(null);
  const [selectedDepositTreasury, setSelectedDepositTreasury] = useState<string>('');
  const [isConfirmingDeposit, setIsConfirmingDeposit] = useState(false);
  const [isSubmittingBooking, setIsSubmittingBooking] = useState(false);
  const [previewBooking, setPreviewBooking] = useState<Booking | null>(null);

  // Reschedule / Postpone Modal State
  const [rescheduleBookingTarget, setRescheduleBookingTarget] = useState<Booking | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState('');
  const [rescheduleTime, setRescheduleTime] = useState('10:00');
  const [rescheduleNotes, setRescheduleNotes] = useState('');

  // Copy Phone Number state & helper
  const [copiedPhoneId, setCopiedPhoneId] = useState<string | null>(null);

  const handleCopyPhone = async (phone: string, id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (!phone) return;
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(phone.trim());
      } else {
        const el = document.createElement('textarea');
        el.value = phone.trim();
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
      }
      setCopiedPhoneId(id);
      setTimeout(() => setCopiedPhoneId(null), 2000);
    } catch (err) {
      console.error('Copy phone error:', err);
    }
  };

  const getWhatsAppUrl = (phone?: string) => {
    if (!phone) return null;
    let digits = phone.replace(/\D/g, '');
    if (!digits) return null;
    if (digits.startsWith('00')) {
      digits = digits.slice(2);
    } else if (digits.length === 11 && digits.startsWith('01')) {
      digits = '2' + digits;
    } else if (digits.length === 10 && digits.startsWith('05')) {
      digits = '966' + digits.slice(1);
    }
    return `https://wa.me/${digits}`;
  };

  const defaultBookingDate = (shiftData && shiftData.isOpen && shiftData.date) ? shiftData.date : new Date().toISOString().split('T')[0];

  // New Booking State
  const [newBooking, setNewBooking] = useState<Partial<Booking>>({
    clientName: '',
    phone: '',
    date: defaultBookingDate,
    time: '10:00',
    status: 'confirmed',
    location: '',
    notes: '',
    internalNotes: '',
    services: [],
    advancePayments: [],
    totalAmount: 0,
    discountType: 'fixed',
    discountValue: 0
  });

  // Matching Client info & Phone Autocomplete during manual booking creation
  const [matchingClientInfo, setMatchingClientInfo] = useState<Client | null>(null);
  const [showPhoneSuggestions, setShowPhoneSuggestions] = useState(false);
  const [highlightedPhoneIndex, setHighlightedPhoneIndex] = useState(-1);

  // Add Client Modal State (مطابقة لنافذة إضافة عميل جديد المعتادة مع يوم وشهر الميلاد)
  const [showAddClientModal, setShowAddClientModal] = useState(false);
  const [newClientForm, setNewClientForm] = useState<{
    name: string;
    phone: string;
    referredByPhone: string;
    dobDay: string;
    dobMonth: string;
    clientType: 'citizen' | 'foreigner';
  }>({
    name: '',
    phone: '',
    referredByPhone: '',
    dobDay: '',
    dobMonth: '',
    clientType: 'citizen'
  });

  const matchedSalonClientInBooking = useMemo(() => {
    const clean = (newClientForm.phone || '').trim().replace(/\D/g, '');
    if (!clean || clean.length < 7) return null;
    const pool = (allSalonClients && allSalonClients.length > 0) ? allSalonClients : clients;
    return pool.find(c => (c.phone || '').trim().replace(/\D/g, '') === clean) || null;
  }, [newClientForm.phone, allSalonClients, clients]);

  useEffect(() => {
    if (matchedSalonClientInBooking && (!newClientForm.name || newClientForm.name.trim() === '')) {
      const dobParts = (matchedSalonClientInBooking.dob || '').split('-');
      setNewClientForm(prev => ({
        ...prev,
        name: matchedSalonClientInBooking.name || prev.name,
        clientType: matchedSalonClientInBooking.clientType || prev.clientType,
        referredByPhone: matchedSalonClientInBooking.referredByPhone || prev.referredByPhone,
        dobMonth: dobParts[0] || prev.dobMonth,
        dobDay: dobParts[1] || prev.dobDay
      }));
    }
  }, [matchedSalonClientInBooking]);

  const referrerClientInModal = useMemo(() => {
    const p = (newClientForm.referredByPhone || '').trim();
    const cleanDigits = p.replace(/\D/g, '');
    if (!cleanDigits || cleanDigits.length < 8) return null;
    const selfDigits = (newClientForm.phone || '').trim().replace(/\D/g, '');
    if (selfDigits && cleanDigits === selfDigits) return null;
    return clients.find(c => {
      if (!c.phone) return false;
      const cd = c.phone.trim().replace(/\D/g, '');
      return cd === cleanDigits || (cleanDigits.length >= 8 && cd.endsWith(cleanDigits));
    }) || null;
  }, [newClientForm.referredByPhone, newClientForm.phone, clients]);

  const openAddClientModal = (initialPhone?: string, initialName?: string) => {
    setNewClientForm({
      name: (initialName || '').trim(),
      phone: (initialPhone || '').trim(),
      referredByPhone: '',
      dobDay: '',
      dobMonth: '',
      clientType: 'citizen'
    });
    setShowPhoneSuggestions(false);
    setShowAddClientModal(true);
  };

  const handleSaveNewClientFromBooking = async () => {
    if (!newClientForm.name.trim() || !newClientForm.phone.trim()) {
      alert('الرجاء إدخال اسم العميل ورقم الجوال');
      return;
    }
    const cleanPhone = newClientForm.phone.trim();
    const cleanReferredBy = (newClientForm.referredByPhone && newClientForm.referredByPhone.trim() !== cleanPhone)
      ? newClientForm.referredByPhone.trim()
      : undefined;
    const dob = (newClientForm.dobDay && newClientForm.dobMonth) 
      ? `${newClientForm.dobMonth}-${newClientForm.dobDay}` 
      : undefined;

    let targetClient: Client;
    if (matchedSalonClientInBooking) {
      const existingBranchIds = Array.isArray(matchedSalonClientInBooking.branchIds) ? matchedSalonClientInBooking.branchIds : [];
      const branchIdFallback = matchedSalonClientInBooking.branchId ? [matchedSalonClientInBooking.branchId] : [];
      const updatedBranchIds = Array.from(new Set([
        ...existingBranchIds,
        ...branchIdFallback,
        activeBranchId
      ].filter(Boolean) as string[]));

      targetClient = {
        ...matchedSalonClientInBooking,
        name: newClientForm.name.trim() || matchedSalonClientInBooking.name,
        phone: cleanPhone || matchedSalonClientInBooking.phone,
        clientType: newClientForm.clientType || matchedSalonClientInBooking.clientType || 'citizen',
        referredByPhone: cleanReferredBy || matchedSalonClientInBooking.referredByPhone,
        dob: dob || matchedSalonClientInBooking.dob,
        branchIds: updatedBranchIds,
        branchId: matchedSalonClientInBooking.branchId || activeBranchId,
        salonId: settings.salonId || matchedSalonClientInBooking.salonId
      };
      if (setClients) {
        setClients([...clients.filter(c => c.id !== targetClient.id), targetClient]);
      }
      try {
        await DB.saveClient(targetClient, settings.salonId);
      } catch (err) {
        console.warn('Error saving client to DB:', err);
      }
    } else {
      targetClient = {
        id: 'c-' + Date.now() + '-' + Math.random().toString(36).substring(2, 7),
        salonId: settings.salonId,
        branchId: activeBranchId,
        branchIds: activeBranchId ? [activeBranchId] : [],
        name: newClientForm.name.trim(),
        phone: cleanPhone,
        clientType: newClientForm.clientType || 'citizen',
        referredByPhone: cleanReferredBy,
        dobDay: newClientForm.dobDay || undefined,
        dobMonth: newClientForm.dobMonth || undefined,
        dob: dob,
        loyaltyPoints: 0,
        cashback: 0,
        createdAt: new Date().toISOString()
      };
      if (setClients) {
        setClients([targetClient, ...clients]);
      }
      try {
        await DB.saveClient(targetClient, settings.salonId);
      } catch (err) {
        console.warn('Error saving new client to DB:', err);
      }
    }

    // تحديث بيانات الحجز بالعميل مباشرة
    setNewBooking(prev => ({
      ...prev,
      phone: targetClient.phone,
      clientName: targetClient.name,
      customerId: targetClient.id
    }));
    setMatchingClientInfo(targetClient);
    setShowPhoneSuggestions(false);
    setShowAddClientModal(false);
    setNewClientForm({ name: '', phone: '', referredByPhone: '', dobDay: '', dobMonth: '', clientType: 'citizen' });
  };

  // Cancellation & Deposit Refund Policy Modal State
  const [cancellingBooking, setCancellingBooking] = useState<Booking | null>(null);
  const [isRefundDepositSelected, setIsRefundDepositSelected] = useState<boolean>(false);
  const [refundTreasuryId, setRefundTreasuryId] = useState<string>('');
  const [isProcessingCancellation, setIsProcessingCancellation] = useState<boolean>(false);

  // Booking Deletion Confirmation Modal State
  const [deletingBooking, setDeletingBooking] = useState<Booking | null>(null);
  const [isProcessingDeletion, setIsProcessingDeletion] = useState<boolean>(false);

  // Combined clients pool (from clients prop + unique clients in previous bookings)
  const allAvailableClients = useMemo(() => {
    const list: Client[] = [...clients];
    const seen = new Set(clients.map(c => (c.phone || '').trim().replace(/\D/g, '')));
    
    bookings.forEach(b => {
      if (b.phone && b.clientName) {
        const cleanP = b.phone.trim().replace(/\D/g, '');
        if (cleanP && !seen.has(cleanP)) {
          seen.add(cleanP);
          list.push({
            id: b.customerId || `client-hist-${cleanP}`,
            name: b.clientName,
            phone: b.phone,
            loyaltyPoints: 0,
            cashback: 0
          });
        }
      }
    });
    return list;
  }, [clients, bookings]);

  // Live filtered suggestions based on phone input
  const phoneSuggestions = useMemo(() => {
    const input = (newBooking.phone || '').trim();
    if (!input) return [];
    const cleanDigits = input.replace(/\D/g, '');
    const lowerInput = input.toLowerCase();

    return allAvailableClients.filter(c => {
      const cPhoneClean = (c.phone || '').trim().replace(/\D/g, '');
      const cNameLower = (c.name || '').toLowerCase();

      // Check digits match
      if (cleanDigits.length > 0 && cPhoneClean.includes(cleanDigits)) {
        return true;
      }
      // Check name match
      if (cNameLower.includes(lowerInput)) {
        return true;
      }
      return false;
    }).slice(0, 8);
  }, [allAvailableClients, newBooking.phone]);

  const handleSelectClientSuggestion = (client: Client) => {
    setMatchingClientInfo(client);
    setNewBooking(prev => ({
      ...prev,
      phone: client.phone,
      clientName: client.name,
      customerId: client.id,
      notes: prev.notes || client.notes || ''
    }));
    setShowPhoneSuggestions(false);
    setHighlightedPhoneIndex(-1);
  };

  const handlePhoneChange = (phoneVal: string) => {
    const cleanPhone = phoneVal.trim();
    const cleanDigits = cleanPhone.replace(/\D/g, '');
    
    // Check for exact / strong match
    const exactMatch = allAvailableClients.find(c => {
      if (!c.phone) return false;
      const cClean = c.phone.trim().replace(/\D/g, '');
      return cClean === cleanDigits || c.phone.trim() === cleanPhone || (cleanDigits.length >= 7 && (cClean.endsWith(cleanDigits) || cleanDigits.endsWith(cClean)));
    });

    if (exactMatch) {
      setMatchingClientInfo(exactMatch);
      setNewBooking(prev => ({
        ...prev,
        phone: phoneVal,
        clientName: prev.clientName && prev.clientName !== exactMatch.name && prev.clientName.trim().length > 0 ? prev.clientName : exactMatch.name,
        customerId: exactMatch.id
      }));
    } else {
      setMatchingClientInfo(null);
      setNewBooking(prev => ({
        ...prev,
        phone: phoneVal
      }));
    }

    if (cleanPhone.length > 0) {
      setShowPhoneSuggestions(true);
      setHighlightedPhoneIndex(-1);
    } else {
      setShowPhoneSuggestions(false);
    }
  };

  const [itemTypeToAdd, setItemTypeToAdd] = useState<'service' | 'product'>('service');
  const [serviceToAdd, setServiceToAdd] = useState('');
  const [techToAdd, setTechToAdd] = useState('');
  const [serviceSearchQuery, setServiceSearchQuery] = useState('');
  const [productToAdd, setProductToAdd] = useState('');
  const [productSearchQuery, setProductSearchQuery] = useState('');
  const [isProductDropdownOpen, setIsProductDropdownOpen] = useState(false);
  const [serviceQtyToAdd, setServiceQtyToAdd] = useState<string>('1');
  const [isServiceDropdownOpen, setIsServiceDropdownOpen] = useState(false);

  // حالة تعديل سعر الخدمة أو المنتج داخل الحجز فقط (بالقلم)
  const [editingPriceServiceId, setEditingPriceServiceId] = useState<string | null>(null);
  const [editingPriceValue, setEditingPriceValue] = useState<string>('');

  // Advance Payments State for Add/Edit Modal
  const [advAmountInput, setAdvAmountInput] = useState<number | ''>('');
  const [advTreasuryInput, setAdvTreasuryInput] = useState<string>('');
  const [advMethodInput, setAdvMethodInput] = useState<string>('cash');
  const [advDateInput, setAdvDateInput] = useState<string>(defaultBookingDate);
  const [advNotesInput, setAdvNotesInput] = useState<string>('');

  // Quick Advance Modal for Details View
  const [showQuickAdvanceModal, setShowQuickAdvanceModal] = useState<boolean>(false);
  const [quickAdvAmount, setQuickAdvAmount] = useState<number | ''>('');
  const [quickAdvTreasury, setQuickAdvTreasury] = useState<string>('');
  const [quickAdvMethod, setQuickAdvMethod] = useState<string>('cash');
  const [quickAdvDate, setQuickAdvDate] = useState<string>(defaultBookingDate);
  const [quickAdvNotes, setQuickAdvNotes] = useState<string>('');

  // List of operational payment methods / treasuries excluding the Main Treasury (الخزينة الرئيسية)
  const availableTreasuries = useMemo(() => {
    const rawList = (settings.treasuries || []).filter(t => 
      !t.isMain && 
      t.id !== 'main' && 
      !t.name.includes('الرئيسية')
    );

    if (rawList.length === 0) {
      return [
        { id: 'cash', name: 'كاش (الدرج)', isMain: false },
        { id: 'card', name: 'شبكة / مدى', isMain: false }
      ];
    }

    return rawList;
  }, [settings.treasuries]);

  // Filtered services for autocomplete search
  const filteredServicesForBooking = useMemo(() => {
    if (!serviceSearchQuery.trim()) return services;
    const q = serviceSearchQuery.toLowerCase().trim();
    return services.filter(s => 
      s.name.toLowerCase().includes(q) || 
      (s.category && s.category.toLowerCase().includes(q)) ||
      (s.description && s.description.toLowerCase().includes(q)) ||
      s.price.toString().includes(q)
    );
  }, [services, serviceSearchQuery]);

  // Filtered retail products for autocomplete search
  const retailProducts = useMemo(() => {
    return (products || []).filter(p => !p.productType || p.productType === 'retail');
  }, [products]);

  const filteredProductsForBooking = useMemo(() => {
    if (!productSearchQuery.trim()) return retailProducts;
    const q = productSearchQuery.toLowerCase().trim();
    return retailProducts.filter(p => 
      p.name.toLowerCase().includes(q) || 
      (p.barcode && p.barcode.toLowerCase().includes(q)) ||
      p.sellPrice.toString().includes(q)
    );
  }, [retailProducts, productSearchQuery]);

  // Helper date functions: formatting strictly as YYYY-MM-DD without browser timezone shift
  const formatDateToYMD = (d: Date): string => {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  const getWeekDays = (baseDate: Date) => {
    const d = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate(), 12, 0, 0);
    const day = d.getDay(); // 0 = Sunday
    const diff = d.getDate() - day;
    const sunday = new Date(d.getFullYear(), d.getMonth(), diff, 12, 0, 0);

    const weekDays: Date[] = [];
    for (let i = 0; i < 7; i++) {
      const nextDay = new Date(sunday.getFullYear(), sunday.getMonth(), sunday.getDate() + i, 12, 0, 0);
      weekDays.push(nextDay);
    }
    return weekDays;
  };

  const getMonthGrid = (baseDate: Date) => {
    const year = baseDate.getFullYear();
    const month = baseDate.getMonth();
    const firstDay = new Date(year, month, 1, 12, 0, 0);
    const lastDay = new Date(year, month + 1, 0, 12, 0, 0);

    const days: { date: Date; isCurrentMonth: boolean; dateStr: string }[] = [];

    // Prepend previous month days
    const startDayOfWeek = firstDay.getDay(); // 0 = Sun
    for (let i = startDayOfWeek - 1; i >= 0; i--) {
      const prevDate = new Date(year, month, -i, 12, 0, 0);
      days.push({ date: prevDate, isCurrentMonth: false, dateStr: formatDateToYMD(prevDate) });
    }

    // Current month days
    for (let i = 1; i <= lastDay.getDate(); i++) {
      const curDate = new Date(year, month, i, 12, 0, 0);
      days.push({ date: curDate, isCurrentMonth: true, dateStr: formatDateToYMD(curDate) });
    }

    // Append next month days
    const remaining = (7 - (days.length % 7)) % 7;
    for (let i = 1; i <= remaining; i++) {
      const nextDate = new Date(year, month + 1, i, 12, 0, 0);
      days.push({ date: nextDate, isCurrentMonth: false, dateStr: formatDateToYMD(nextDate) });
    }

    return days;
  };

  // تحويل الوقت من أي صيغة (12 ساعة م/ص أو 24 ساعة) إلى فترة 24 ساعة قياسية مطابقة لـ timeSlots
  const normalizeTimeTo24HourSlot = (timeStr?: string): string => {
    if (!timeStr) return '10:00';
    const trimmed = timeStr.trim();
    const isPm = trimmed.includes('م') || trimmed.toUpperCase().includes('PM');
    const isAm = trimmed.includes('ص') || trimmed.toUpperCase().includes('AM');
    
    const match = trimmed.match(/(\d{1,2}):(\d{2})/);
    if (!match) return '10:00';
    
    let hour = parseInt(match[1], 10);
    if (isPm && hour < 12) hour += 12;
    if (isAm && hour === 12) hour = 0;
    
    return `${String(hour).padStart(2, '0')}:00`;
  };

  // Time Slots for Day / Week views (09:00 AM to 11:00 PM)
  const timeSlots = useMemo(() => {
    const slots: string[] = [];
    for (let hour = 9; hour <= 23; hour++) {
      const hStr = hour.toString().padStart(2, '0');
      slots.push(`${hStr}:00`);
    }
    return slots;
  }, []);

  const arabicDayNames = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  const arabicMonthNames = [
    'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
    'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'
  ];

  // Navigate Calendar
  const handlePrev = () => {
    const d = new Date(currentDate);
    if (activeView === 'day') d.setDate(d.getDate() - 1);
    else if (activeView === 'week') d.setDate(d.getDate() - 7);
    else if (activeView === 'month') d.setMonth(d.getMonth() - 1);
    setCurrentDate(d);
  };

  const handleNext = () => {
    const d = new Date(currentDate);
    if (activeView === 'day') d.setDate(d.getDate() + 1);
    else if (activeView === 'week') d.setDate(d.getDate() + 7);
    else if (activeView === 'month') d.setMonth(d.getMonth() + 1);
    setCurrentDate(d);
  };

  const handleToday = () => {
    const [y, m, d] = salonTodayStr.split('-').map(Number);
    setCurrentDate(new Date(y, m - 1, d, 12, 0, 0));
  };

  // Calendar Header Title
  const headerTitle = useMemo(() => {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();

    if (activeView === 'month') {
      return `${arabicMonthNames[month]} ${year}`;
    } else if (activeView === 'week') {
      const weekDays = getWeekDays(currentDate);
      const startDay = weekDays[0];
      const endDay = weekDays[6];
      if (startDay.getMonth() === endDay.getMonth()) {
        return `${startDay.getDate()} - ${endDay.getDate()} ${arabicMonthNames[startDay.getMonth()]} ${year}`;
      }
      return `${startDay.getDate()} ${arabicMonthNames[startDay.getMonth()]} - ${endDay.getDate()} ${arabicMonthNames[endDay.getMonth()]} ${year}`;
    } else {
      const dayName = arabicDayNames[currentDate.getDay()];
      return `${dayName}، ${currentDate.getDate()} ${arabicMonthNames[month]} ${year}`;
    }
  }, [currentDate, activeView]);

  const mainBranch = (branches && branches[0]) || { id: 'b-main', name: 'الفرع الرئيسي' };
  const mainBranchId = mainBranch.id;
  const isMainBranch = !activeBranchId || activeBranchId === mainBranchId || activeBranchId === 'b-main';

  const matchesActiveBranch = (itemBranchId?: string, itemBranchCode?: string) => {
    if (!branches || branches.length <= 1) return true;
    const curBranch = branches.find(b => b.id === activeBranchId) || branches[0];
    const isMain = Boolean(curBranch?.isMain || curBranch?.id === branches[0]?.id);

    const bId = (itemBranchId || '').trim();
    const bCode = (itemBranchCode || '').trim();

    if (bId) {
      if (curBranch?.id && bId === curBranch.id) return true;
      if (curBranch?.code && bId.toLowerCase() === curBranch.code.toLowerCase()) return true;
      if (curBranch?.name && bId.toLowerCase() === curBranch.name.toLowerCase()) return true;
      return false;
    }
    if (bCode && curBranch?.code) {
      if (bCode.toLowerCase() === curBranch.code.toLowerCase()) return true;
      if (curBranch?.name && bCode.toLowerCase() === curBranch.name.toLowerCase()) return true;
      return false;
    }

    return isMain;
  };

  // Filtered Bookings for Table View (with Date Range, Search & Branch)
  const tableFilteredBookings = useMemo(() => {
    return bookings.filter(b => {
      // Branch filter
      if (!matchesActiveBranch((b as any).branchId, (b as any).branchCode)) return false;

      // Date range filter (موعد الحجز)
      if (statusFilter !== 'postponed') {
        const bDate = b.date ? b.date.split('T')[0].trim() : '';
        if (dateFrom && bDate && bDate < dateFrom) return false;
        if (dateTo && bDate && bDate > dateTo) return false;
      }

      // Creation date filter (تاريخ إنشاء وتسجيل الحجز)
      if (createdDateFrom || createdDateTo) {
        const rawCreated = b.createdAt || (b as any).created_at;
        if (!rawCreated) return false;
        let cDateStr = '';
        try {
          const d = new Date(rawCreated);
          if (!isNaN(d.getTime())) {
            const pad = (n: number) => n.toString().padStart(2, '0');
            cDateStr = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
          } else {
            cDateStr = String(rawCreated).split('T')[0].split(' ')[0].trim();
          }
        } catch {
          cDateStr = String(rawCreated).split('T')[0].split(' ')[0].trim();
        }

        if (createdDateFrom && cDateStr < createdDateFrom) return false;
        if (createdDateTo && cDateStr > createdDateTo) return false;
      }

      // Status filter
      if (statusFilter !== 'all' && b.status !== statusFilter) return false;

      // Technician filter
      if (selectedTech !== 'all') {
        const matchesTech = b.services?.some(s => s.technicianId === selectedTech);
        if (!matchesTech) return false;
      }

      // Artist filter (فلتر باسم الميكب ارتست)
      if (selectedArtist !== 'all') {
        if (selectedArtist === 'all_artists') {
          if (!b.artistId && !b.artistName) return false;
        } else if (selectedArtist === 'no_artist') {
          if (b.artistId || b.artistName) return false;
        } else {
          const matches = (b.artistId === selectedArtist) || (b.artistName === selectedArtist);
          if (!matches) return false;
        }
      }

      // Search query (comprehensive multi-token, normalized Arabic, phone, service, artist, code, date)
      if (searchQuery.trim() && !matchesBookingSearch(b, searchQuery)) {
        return false;
      }

      return true;
    }).sort((a, b) => {
      const aKey = (a.date ? a.date.split('T')[0].trim() : '') + (a.time || '');
      const bKey = (b.date ? b.date.split('T')[0].trim() : '') + (b.time || '');
      return bKey.localeCompare(aKey);
    });
  }, [bookings, dateFrom, dateTo, createdDateFrom, createdDateTo, statusFilter, selectedTech, selectedArtist, searchQuery, activeBranchId, isMainBranch]);

  // Bookings Directory Table Pagination calculations
  const totalBookingsCount = tableFilteredBookings.length;
  const totalPages = Math.max(1, Math.ceil(totalBookingsCount / pageSize));
  const safeCurrentPage = Math.min(Math.max(1, currentPage), totalPages);
  const startIndex = (safeCurrentPage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, totalBookingsCount);
  const paginatedBookings = useMemo(() => {
    return tableFilteredBookings.slice(startIndex, endIndex);
  }, [tableFilteredBookings, startIndex, endIndex]);

  const getPageNumbers = () => {
    const pages: (number | string)[] = [];
    if (totalPages <= 7) {
      for (let i = 1; i <= totalPages; i++) pages.push(i);
    } else {
      pages.push(1);
      if (safeCurrentPage > 3) pages.push('...');
      const start = Math.max(2, safeCurrentPage - 1);
      const end = Math.min(totalPages - 1, safeCurrentPage + 1);
      for (let i = start; i <= end; i++) pages.push(i);
      if (safeCurrentPage < totalPages - 2) pages.push('...');
      pages.push(totalPages);
    }
    return pages;
  };

  // Filtered Bookings for Calendar View
  const calendarFilteredBookings = useMemo(() => {
    return bookings.filter(b => {
      // Exclude postponed bookings from calendar grid
      if (b.status === 'postponed') return false;

      // Branch filter
      if (!matchesActiveBranch((b as any).branchId, (b as any).branchCode)) return false;

      // Status filter
      if (statusFilter !== 'all' && b.status !== statusFilter) return false;

      // Technician filter
      if (selectedTech !== 'all') {
        const matchesTech = b.services?.some(s => s.technicianId === selectedTech);
        if (!matchesTech) return false;
      }

      // Artist filter (فلتر باسم الميكب ارتست)
      if (selectedArtist !== 'all') {
        if (selectedArtist === 'all_artists') {
          if (!b.artistId && !b.artistName) return false;
        } else if (selectedArtist === 'no_artist') {
          if (b.artistId || b.artistName) return false;
        } else {
          const matches = (b.artistId === selectedArtist) || (b.artistName === selectedArtist);
          if (!matches) return false;
        }
      }

      // Search query
      if (searchQuery.trim() && !matchesBookingSearch(b, searchQuery)) {
        return false;
      }

      return true;
    });
  }, [bookings, statusFilter, selectedTech, selectedArtist, searchQuery, activeBranchId, isMainBranch]);

  // Filtered Bookings for Postponed Tab (الحجوزات المؤجلة / موعد مفتوح)
  const postponedBookings = useMemo(() => {
    return bookings.filter(b => {
      // Branch filter
      if (!matchesActiveBranch((b as any).branchId, (b as any).branchCode)) return false;

      // Only postponed bookings
      if (b.status !== 'postponed') return false;

      // Technician filter
      if (selectedTech !== 'all') {
        const matchesTech = b.services?.some(s => s.technicianId === selectedTech);
        if (!matchesTech) return false;
      }

      // Artist filter (فلتر باسم الميكب ارتست)
      if (selectedArtist !== 'all') {
        if (selectedArtist === 'all_artists') {
          if (!b.artistId && !b.artistName) return false;
        } else if (selectedArtist === 'no_artist') {
          if (b.artistId || b.artistName) return false;
        } else {
          const matches = (b.artistId === selectedArtist) || (b.artistName === selectedArtist);
          if (!matches) return false;
        }
      }

      // Search query
      if (searchQuery.trim() && !matchesBookingSearch(b, searchQuery)) {
        return false;
      }

      return true;
    }).sort((a, b) => {
      const aTime = a.postponedAt || a.updatedAt || a.createdAt || '';
      const bTime = b.postponedAt || b.updatedAt || b.createdAt || '';
      return bTime.localeCompare(aTime);
    });
  }, [bookings, selectedTech, selectedArtist, searchQuery, activeBranchId, isMainBranch]);

  // Group Bookings by Date and Hour Slot for quick lookup in calendar
  const bookingsByDateAndSlot = useMemo(() => {
    const map = new Map<string, Booking[]>();
    calendarFilteredBookings.forEach(b => {
      if (!b.date) return;
      const bDate = b.date.split('T')[0].trim();
      const hourPart = normalizeTimeTo24HourSlot(b.time);
      const key = `${bDate}_${hourPart}`;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(b);
    });
    return map;
  }, [calendarFilteredBookings]);

  // Quick Open Modal on Empty Slot Click
  const handleEmptySlotClick = (dateStr: string, slotTime: string, technicianId?: string) => {
    if (!shiftData?.isOpen) {
      alert('لا يمكن تسجيل حجز جديد والوردية مغلقة. يرجى فتح وردية أولاً من شاشة الورديات.');
      return;
    }
    const openShiftDate = (shiftData && shiftData.isOpen && shiftData.date) ? shiftData.date : dateStr;
    setEditingBooking(null);
    setItemTypeToAdd('service');
    setServiceSearchQuery('');
    setServiceToAdd('');
    setProductToAdd('');
    setProductSearchQuery('');
    setIsServiceDropdownOpen(false);
    setIsProductDropdownOpen(false);
    setServiceQtyToAdd('1');
    setEditingPriceServiceId(null);
    setEditingPriceValue('');
    setNewBooking({
      clientName: '',
      phone: '',
      date: openShiftDate,
      time: slotTime,
      status: 'confirmed',
      location: '',
      notes: '',
      internalNotes: '',
      services: [],
      advancePayments: [],
      totalAmount: 0,
      discountType: 'fixed',
      discountValue: 0
    });
    setShowPhoneSuggestions(false);
    setHighlightedPhoneIndex(-1);
    setMatchingClientInfo(null);
    setAdvTreasuryInput(availableTreasuries[0]?.id || 'cash');
    setAdvDateInput(openShiftDate);
    if (technicianId && technicianId !== 'all') {
      setTechToAdd(technicianId);
    } else {
      setTechToAdd('');
    }
    setSendWhatsAppOnSave(settings.whatsappEnabled !== false && settings.whatsappSettings?.sendBookingToClient !== false);
    setShowAddModal(true);
  };

  // تحديث أسعار خدمات الحجز تلقائياً وفق نوع العميل (مواطن / أجنبي) عند تفعيل التسعير المزدوج
  useEffect(() => {
    if (!settings.enableDualPricing || !newBooking.services || newBooking.services.length === 0) return;
    const isFore = Boolean(matchingClientInfo?.clientType === 'foreigner');
    let changed = false;
    const updatedServices = newBooking.services.map(bs => {
      if (bs.type === 'product') return bs;
      const srv = services.find(s => s.id === bs.serviceId);
      if (!srv) return bs;
      const targetPrice = (isFore && srv.foreignerPrice && Number(srv.foreignerPrice) > 0) ? Number(srv.foreignerPrice) : srv.price;
      if (bs.price !== targetPrice) {
        changed = true;
        return { ...bs, price: targetPrice };
      }
      return bs;
    });

    if (changed) {
      const totals = calculateBookingTotals({ ...newBooking, services: updatedServices });
      setNewBooking(prev => ({
        ...prev,
        services: updatedServices,
        totalAmount: totals.netTotal
      }));
    }
  }, [matchingClientInfo?.id, matchingClientInfo?.clientType, settings.enableDualPricing, services]);

  // Add Service to Booking Form
  const addServiceToBooking = () => {
    const srv = services.find(s => s.id === serviceToAdd);
    if (!srv) return;
    const emp = employees.find(e => e.id === techToAdd);
    const parsedQty = parseInt(serviceQtyToAdd, 10);
    const qty = (!isNaN(parsedQty) && parsedQty > 0) ? parsedQty : 1;
    const isForeignerBooking = Boolean(settings.enableDualPricing && matchingClientInfo?.clientType === 'foreigner');
    const effectivePrice = (isForeignerBooking && srv.foreignerPrice && Number(srv.foreignerPrice) > 0)
      ? Number(srv.foreignerPrice)
      : srv.price;

    const bs: BookingService = {
      id: Math.random().toString(36).substr(2, 9),
      serviceId: srv.id,
      serviceName: srv.name,
      technicianId: emp ? emp.id : '',
      technicianName: emp ? emp.name : 'غير محدد',
      price: effectivePrice,
      quantity: qty,
      type: 'service',
      discountType: 'fixed',
      discountValue: 0
    };
    const updatedServices = [...(newBooking.services || []), bs];
    const totals = calculateBookingTotals({ ...newBooking, services: updatedServices });
    setNewBooking({
      ...newBooking,
      services: updatedServices,
      totalAmount: totals.netTotal
    });
    setServiceToAdd('');
    setServiceSearchQuery('');
    setTechToAdd('');
    setServiceQtyToAdd('1');
    setIsServiceDropdownOpen(false);
  };

  // Add Product to Booking Form
  const addProductToBooking = () => {
    const prd = retailProducts.find(p => p.id === productToAdd);
    if (!prd) return;
    const emp = employees.find(e => e.id === techToAdd);
    const parsedQty = parseInt(serviceQtyToAdd, 10);
    const qty = (!isNaN(parsedQty) && parsedQty > 0) ? parsedQty : 1;
    const bs: BookingService = {
      id: Math.random().toString(36).substr(2, 9),
      serviceId: prd.id,
      productId: prd.id,
      serviceName: prd.name,
      technicianId: emp ? emp.id : '',
      technicianName: emp ? emp.name : 'غير محدد',
      price: prd.sellPrice,
      quantity: qty,
      type: 'product',
      discountType: 'fixed',
      discountValue: 0
    };
    const updatedServices = [...(newBooking.services || []), bs];
    const totals = calculateBookingTotals({ ...newBooking, services: updatedServices });
    setNewBooking({
      ...newBooking,
      services: updatedServices,
      totalAmount: totals.netTotal
    });
    setProductToAdd('');
    setProductSearchQuery('');
    setTechToAdd('');
    setServiceQtyToAdd('1');
    setIsProductDropdownOpen(false);
  };

  // بدء تعديل سعر الخدمة أو المنتج بالقلم داخل الحجز فقط
  const handleStartEditPrice = (s: BookingService) => {
    setEditingPriceServiceId(s.id);
    setEditingPriceValue(String(s.price ?? 0));
  };

  // حفظ السعر المخصص داخل الحجز فقط دون تعديل السعر الأساسي للخدمة
  const handleSaveCustomServicePrice = (serviceLineId: string) => {
    const parsed = parseFloat(editingPriceValue);
    const newPrice = isNaN(parsed) ? 0 : Math.max(0, parsed);
    const updated = (newBooking.services || []).map(sx => {
      if (sx.id === serviceLineId) {
        return {
          ...sx,
          price: newPrice,
          isCustomPrice: true
        };
      }
      return sx;
    });
    const totals = calculateBookingTotals({ ...newBooking, services: updated });
    setNewBooking({
      ...newBooking,
      services: updated,
      totalAmount: totals.netTotal
    });
    setEditingPriceServiceId(null);
    setEditingPriceValue('');
  };

  // إلغاء تعديل السعر
  const handleCancelEditPrice = () => {
    setEditingPriceServiceId(null);
    setEditingPriceValue('');
  };

  // Helper to add advance payment inside Add/Edit modal
  const handleAddAdvanceInModal = () => {
    const amt = Number(advAmountInput);
    if (!amt || amt <= 0) {
      alert('يرجى إدخال مبلغ صحيح للدفعة المقدمة');
      return;
    }
    const currentTreasuries = availableTreasuries;
    const tId = advTreasuryInput || (currentTreasuries[0]?.id || 'cash');
    const selectedTreasuryObj = currentTreasuries.find(t => t.id === tId);
    const tName = selectedTreasuryObj?.name || (tId === 'cash' ? 'كاش (الدرج)' : 'طريقة الدفع');

    const effectiveShiftDate = (shiftData && shiftData.isOpen && shiftData.date) ? shiftData.date : undefined;
    const advDate = advDateInput || effectiveShiftDate || new Date().toISOString().split('T')[0];
    const isShiftMatch = Boolean(effectiveShiftDate && advDate === effectiveShiftDate);
    const advShiftDate = isShiftMatch ? effectiveShiftDate : advDate;
    const advShiftId = isShiftMatch ? ((shiftData as any)?.shiftId || (shiftData as any)?.id) : undefined;

    const newAdv: AdvancePayment = {
      id: 'ADV-' + Date.now() + '-' + Math.random().toString(36).substr(2, 5),
      amount: amt,
      treasuryId: tId,
      treasuryName: tName,
      date: advDate,
      shiftDate: advShiftDate,
      shiftId: advShiftId,
      paymentMethod: advMethodInput || 'cash',
      notes: advNotesInput.trim() || undefined
    };

    setNewBooking(prev => ({
      ...prev,
      advancePayments: [...(prev.advancePayments || []), newAdv]
    }));

    // Reset inputs
    setAdvAmountInput('');
    setAdvNotesInput('');
  };

  const handleRemoveAdvanceInModal = (advId: string) => {
    const targetAdv = (newBooking.advancePayments || []).find(a => a.id === advId);
    const amtStr = targetAdv ? ` بمبلغ ${targetAdv.amount} ${settings.currency}` : '';
    if (!window.confirm(`هل أنت متأكد من حذف هذه الدفعة المقدمة${amtStr}؟`)) return;
    setNewBooking(prev => ({
      ...prev,
      advancePayments: (prev.advancePayments || []).filter(a => a.id !== advId)
    }));
  };

  // Quick Add Advance directly from Booking Details Modal
  const handleSaveQuickAdvance = async () => {
    if (!selectedBookingDetails) return;
    const amt = Number(quickAdvAmount);
    if (!amt || amt <= 0) {
      alert('يرجى إدخال مبلغ صالح للدفعة المقدمة');
      return;
    }

    const currentTreasuries = availableTreasuries;
    const tId = quickAdvTreasury || (currentTreasuries[0]?.id || 'cash');
    const selectedTreasuryObj = currentTreasuries.find(t => t.id === tId);
    const tName = selectedTreasuryObj?.name || (tId === 'cash' ? 'كاش (الدرج)' : 'طريقة الدفع');
    const effectiveShiftDate = (shiftData && shiftData.isOpen && shiftData.date) ? shiftData.date : undefined;
    const advDate = quickAdvDate || effectiveShiftDate || new Date().toISOString().split('T')[0];
    const isShiftMatch = Boolean(effectiveShiftDate && advDate === effectiveShiftDate);
    const advShiftDate = isShiftMatch ? effectiveShiftDate : advDate;
    const advShiftId = isShiftMatch ? ((shiftData as any)?.shiftId || (shiftData as any)?.id) : undefined;
    const advShiftCode = isShiftMatch ? ((shiftData as any)?.shiftCode || (shiftData as any)?.shift_code) : undefined;

    const newAdv: AdvancePayment = {
      id: 'ADV-' + Date.now() + '-' + Math.random().toString(36).substr(2, 5),
      amount: amt,
      treasuryId: tId,
      treasuryName: tName,
      date: advDate,
      shiftDate: advShiftDate,
      shiftId: advShiftId,
      shiftCode: advShiftCode,
      paymentMethod: quickAdvMethod || 'cash',
      notes: quickAdvNotes.trim() || undefined
    };

    const nowIso = new Date().toISOString();
    const currentUserName = currentUser?.name || (currentUser as any)?.username || 'الكاشير';
    const currentUserId = currentUser?.id;

    const nowEpoch = Date.now();
    const updatedBooking: Booking = {
      ...selectedBookingDetails,
      advancePayments: [...(selectedBookingDetails.advancePayments || []), newAdv],
      updatedAt: nowIso,
      updated_at: nowIso,
      updatedBy: currentUserId,
      updated_by: currentUserId,
      updatedByName: currentUserName,
      updated_by_name: currentUserName,
      _localEditedAt: nowEpoch
    };

    // Update in bookings state & DB
    setBookings((prev: Booking[]) => prev.map(b => b.id === updatedBooking.id ? { ...b, ...updatedBooking } : b));
    setSelectedBookingDetails(updatedBooking);
    await DB.saveBooking(updatedBooking);

    // Create immediate financial transaction for this advance on its specific date
    const bBranchId = updatedBooking.branchId || activeBranchId || mainBranchId;
    const advTrxId = `TRX-ADV-${newAdv.id}`;

    // التحقق الصارم من عدم تكرار تسجيل حركة العربون لنفس الحجز
    const trxAlreadyExists = (transactions || []).some(t =>
      t.id === advTrxId ||
      ((t.bookingId === updatedBooking.id || (t as any).booking_id === updatedBooking.id || (typeof t.description === 'string' && t.description.includes(updatedBooking.id))) &&
        Math.abs(t.amount - amt) < 0.01 &&
        (t.category === 'مقدم حجز' || t.category === 'booking_advance' || t.category === 'advance'))
    );

    if (!trxAlreadyExists) {
      const newTrx: Transaction = {
        id: advTrxId,
        date: advDate + 'T' + new Date().toTimeString().split(' ')[0],
        shiftDate: advShiftDate,
        type: 'in',
        amount: amt,
        category: 'مقدم حجز',
        description: `دفعة مقدمة / عربون لحجز #${updatedBooking.bookingCode || updatedBooking.id} - العميل: ${updatedBooking.clientName}`,
        treasury: tId,
        bookingId: updatedBooking.id,
        shiftId: advShiftId,
        shiftCode: advShiftCode,
        createdBy: currentUser?.name || 'الكاشير',
        userId: currentUser?.id,
        userName: currentUser?.name || 'الكاشير',
        branchId: bBranchId,
        salonId: settings.salonId
      };

      if (setTransactions) {
        setTransactions((prev: Transaction[]) => [...prev.filter(t => t.id !== advTrxId), newTrx]);
      }
      await DB.saveTransaction(newTrx);
    }

    // Reset quick modal
    setShowQuickAdvanceModal(false);
    setQuickAdvAmount('');
    setQuickAdvNotes('');
    alert(`تم تسجيل الدفعة المقدمة بنجاح بقيمة ${amt} ${settings.currency} وتوريدها إلى الخزينة بتاريخ ${advDate}`);
  };

  // Save Booking
  const saveBooking = async () => {
    if (isSubmittingBooking) return;
    if (!editingBooking && !shiftData?.isOpen) {
      alert('لا يمكن تسجيل حجز جديد والوردية مغلقة. يرجى فتح وردية أولاً من شاشة الورديات.');
      return;
    }

    const isPostponed = newBooking.status === 'postponed';
    if (!newBooking.clientName || !newBooking.phone || (!isPostponed && (!newBooking.date || !newBooking.time))) {
      alert('يرجى ملء الحقول الإلزامية: رقم الموبايل، اسم العميل، التاريخ، والوقت');
      return;
    }

    setIsSubmittingBooking(true);
    try {

    const effectiveBookingDate = isPostponed 
      ? (newBooking.date || '')
      : (newBooking.date || ((!editingBooking && shiftData?.isOpen && shiftData.date)
        ? shiftData.date
        : defaultBookingDate));

    const bBranchId = editingBooking?.branchId || activeBranchId || mainBranchId;
    let queueNumber = editingBooking?.queueNumber;
    if (!queueNumber && !isPostponed && effectiveBookingDate) {
      queueNumber = await QueueService.getNextBookingQueueNumberAsync(settings.salonId, bBranchId, effectiveBookingDate);
    }

    const hasServiceDiscounts = (newBooking.services || []).some(s => Number(s.discountValue || 0) > 0);
    const hasTotalDiscount = Number(newBooking.discountValue || 0) > 0;

    const finalServices = (newBooking.services || []).map(s => ({
      ...s,
      quantity: Math.max(1, Number(s.quantity) || 1),
      discountType: s.discountType || 'fixed',
      discountValue: hasTotalDiscount ? 0 : Number(s.discountValue || 0)
    }));
    const finalDiscountValue = hasServiceDiscounts ? 0 : Number(newBooking.discountValue || 0);
    const finalDiscountType = newBooking.discountType || 'fixed';

    const totals = calculateBookingTotals({
      ...newBooking,
      services: finalServices,
      discountValue: finalDiscountValue,
      discountType: finalDiscountType
    });

    const currentUserName = currentUser?.name || (currentUser as any)?.username || 'الكاشير';
    const currentUserId = currentUser?.id;
    const nowIso = new Date().toISOString();

    const isEditing = Boolean(editingBooking);

    // تاريخ ووقت الإنشاء محمي تماماً ولا يتغير مع أي تعديلات تتم لاحقاً على الحجز
    let bookingCreatedAt = isEditing 
      ? (editingBooking?.createdAt || (editingBooking as any)?.created_at || (newBooking.createdAt as string) || nowIso)
      : nowIso;

    // حماية تامة لتاريخ الإنشاء: منع تعيين تاريخ الإنشاء لموعد حجز مستقبلي
    const targetBookingDateStr = (effectiveBookingDate || '').toString().slice(0, 10);
    const todayStrForCreation = nowIso.slice(0, 10);
    const nowMs = Date.now();
    if (bookingCreatedAt) {
      const cDateStr = bookingCreatedAt.slice(0, 10);
      const isFutureCreation = new Date(bookingCreatedAt).getTime() > (nowMs + 86400000);
      const isMatchesFutureAppt = Boolean(targetBookingDateStr && targetBookingDateStr > todayStrForCreation && cDateStr === targetBookingDateStr);
      if (isFutureCreation || isMatchesFutureAppt) {
        const advs = (newBooking.advancePayments && newBooking.advancePayments.length > 0)
          ? newBooking.advancePayments
          : (editingBooking?.advancePayments || []);
        const validAdv = advs.find((a: any) => {
          const d = a.paymentDate || (a as any).payment_date || a.date;
          return d && new Date(d).getTime() <= (nowMs + 86400000);
        });
        if (validAdv) {
          const d = validAdv.paymentDate || (validAdv as any).payment_date || validAdv.date;
          bookingCreatedAt = d.includes('T') ? d : `${d}T12:00:00.000Z`;
        } else if (shiftData?.date && shiftData.date <= todayStrForCreation) {
          bookingCreatedAt = `${shiftData.date}T12:00:00.000Z`;
        } else {
          bookingCreatedAt = nowIso;
        }
      }
    }
    const bookingCreatedBy = isEditing
      ? (editingBooking?.createdBy || (editingBooking as any)?.created_by || newBooking.createdBy)
      : currentUserId;
    const bookingCreatedByName = isEditing
      ? (editingBooking?.createdByName || (editingBooking as any)?.created_by_name || editingBooking?.createdBy || newBooking.createdByName || currentUserName)
      : currentUserName;

    // تاريخ ووقت واسم المستخدم الذي قام بالتعديل
    const bookingUpdatedAt = isEditing ? nowIso : (editingBooking?.updatedAt || (editingBooking as any)?.updated_at || undefined);
    const bookingUpdatedBy = isEditing ? currentUserId : undefined;
    const bookingUpdatedByName = isEditing ? currentUserName : undefined;

    const effectiveClientId = newBooking.customerId || (newBooking as any).clientId || editingBooking?.clientId || (editingBooking as any)?.client_id || undefined;
    const effectiveCustomerEmail = newBooking.customerEmail || editingBooking?.customerEmail || (editingBooking as any)?.customer_email || undefined;
    const effectiveBookingCode = editingBooking?.bookingCode || (editingBooking as any)?.booking_code || (newBooking as any)?.bookingCode || undefined;
    const effectiveSource = editingBooking?.source || (newBooking as any)?.source || 'pos';
    const effectiveSalonId = settings.salonId || editingBooking?.salonId || (editingBooking as any)?.salon_id || undefined;

    let finalInternalNotes = (newBooking.internalNotes !== undefined ? newBooking.internalNotes : (editingBooking?.internalNotes || '')).trim();
    let finalNotes = (newBooking.notes !== undefined ? newBooking.notes : (editingBooking?.notes || '')).trim();

    if (isPostponed) {
      if (!finalInternalNotes.includes('[STATUS:POSTPONED]')) {
        finalInternalNotes = `${finalInternalNotes} [STATUS:POSTPONED]`.trim();
      }
      if (!finalNotes.includes('[STATUS:POSTPONED]')) {
        finalNotes = `${finalNotes} [STATUS:POSTPONED]`.trim();
      }
    } else {
      finalInternalNotes = finalInternalNotes.replace(/\[STATUS:POSTPONED\]/g, '').trim();
      finalNotes = finalNotes.replace(/\[STATUS:POSTPONED\]/g, '').trim();
    }

    const booking: Booking = {
      ...(editingBooking ? editingBooking : {}),
      id: editingBooking ? editingBooking.id : 'B-' + Math.random().toString(36).substr(2, 9).toUpperCase(),
      bookingCode: effectiveBookingCode,
      source: effectiveSource,
      salonId: effectiveSalonId,
      clientId: effectiveClientId,
      customerEmail: effectiveCustomerEmail,
      clientName: newBooking.clientName!,
      phone: newBooking.phone!,
      date: effectiveBookingDate,
      time: newBooking.time || editingBooking?.time || '10:00',
      status: newBooking.status || editingBooking?.status || 'confirmed',
      postponedAt: (newBooking.status === 'postponed' || (!newBooking.status && editingBooking?.status === 'postponed'))
        ? (editingBooking?.postponedAt || new Date().toISOString())
        : undefined,
      postponedBy: (newBooking.status === 'postponed' || (!newBooking.status && editingBooking?.status === 'postponed'))
        ? (editingBooking?.postponedBy || currentUserName)
        : undefined,
      location: newBooking.location?.trim() || undefined,
      notes: finalNotes || undefined,
      internalNotes: finalInternalNotes || undefined,
      services: finalServices,
      advancePayments: (newBooking.advancePayments || []).map((a, idx) => ({
        ...a,
        id: a.id || ('ADV-' + (editingBooking?.id || bookingCreatedAt || Date.now()) + '-' + idx)
      })),
      paidDeposit: (newBooking.advancePayments || []).reduce((sum, a) => sum + (Number(a.amount) || 0), 0),
      totalAmount: totals.netTotal,
      discountType: finalDiscountType,
      discountValue: finalDiscountValue,
      branchId: bBranchId,
      queueNumber,
      createdAt: bookingCreatedAt,
      created_at: bookingCreatedAt,
      createdBy: bookingCreatedBy,
      created_by: bookingCreatedBy,
      createdByName: bookingCreatedByName,
      created_by_name: bookingCreatedByName,
      updatedAt: bookingUpdatedAt,
      updated_at: bookingUpdatedAt,
      updatedBy: bookingUpdatedBy,
      updated_by: bookingUpdatedBy,
      updatedByName: bookingUpdatedByName,
      updated_by_name: bookingUpdatedByName,
      _localEditedAt: Date.now()
    };

    if (editingBooking) {
      setBookings((prev: Booking[]) => prev.map(b => b.id === booking.id ? { ...b, ...booking, _localEditedAt: Date.now() } : b));
    } else {
      setBookings((prev: Booking[]) => [{ ...booking, _localEditedAt: Date.now() }, ...prev]);
    }

    try {
      const stored = localStorage.getItem('smartcut_bookings');
      const list = stored ? JSON.parse(stored) : [];
      const updatedList = editingBooking
        ? list.map((b: any) => b.id === booking.id ? { ...b, ...booking, _localEditedAt: Date.now() } : b)
        : [{ ...booking, _localEditedAt: Date.now() }, ...list.filter((b: any) => b.id !== booking.id)];
      localStorage.setItem('smartcut_bookings', JSON.stringify(updatedList));
    } catch (e) {}

    await DB.saveBooking(booking, settings.salonId);

    // =========================================================================
    // تزامن حركة الخزينة للعربون وضبطها بدقة عند التعديل حتى لا تتضاعف المبالغ
    // =========================================================================
    const isUnconfirmedArtistDeposit = Boolean((booking.artistId || booking.artistName || booking.depositStatus) && booking.depositStatus !== 'salon_received');
    const validAdvances = isUnconfirmedArtistDeposit
      ? []
      : (booking.advancePayments || []).filter(a => Number(a.amount) > 0 && a.treasuryId);

    // 1. استخراج الحركات المالية الحالية المسجلة في الخزينة لعربون هذا الحجز
    const existingAdvanceTrxs = (transactions || []).filter(t => {
      if (t.type !== 'in') return false;
      const isAdvCategory = t.category === 'مقدم حجز' || t.category === 'booking_advance' || t.category === 'advance';
      if (!isAdvCategory) return false;

      const matchBookingId = (t as any).bookingId === booking.id || (t as any).booking_id === booking.id;
      const matchTrxId = t.id.startsWith(`TRX-ADV-${booking.id}`) || t.id.includes(booking.id);
      const matchDesc = typeof t.description === 'string' && (
        t.description.includes(booking.id) ||
        (booking.bookingCode && t.description.includes(booking.bookingCode))
      );
      return matchBookingId || matchTrxId || matchDesc;
    });

    const effectiveShiftDate = (shiftData && shiftData.isOpen && shiftData.date) ? shiftData.date : undefined;

    const trxsToSave: Transaction[] = [];
    const pool = [...existingAdvanceTrxs];
    const paired: { adv: AdvancePayment; existing?: Transaction }[] = [];

    // المطابقة أولاً برقم تعريف الدفعة الصريح لضمان دقة الربط
    validAdvances.forEach(adv => {
      const advTrxId = `TRX-ADV-${adv.id}`;
      const idx = pool.findIndex(t => t.id === advTrxId);
      if (idx !== -1) {
        paired.push({ adv, existing: pool.splice(idx, 1)[0] });
      }
    });

    // المطابقة ثانياً بأي حركات قائمة للحجز لتحديث المبالغ في نفس الحركة دون إنشاء مكررات
    validAdvances.forEach(adv => {
      const alreadyPaired = paired.some(p => p.adv.id === adv.id);
      if (!alreadyPaired) {
        let idx = pool.findIndex(t => t.treasury === adv.treasuryId);
        if (idx === -1 && pool.length > 0) {
          idx = 0;
        }
        if (idx !== -1) {
          paired.push({ adv, existing: pool.splice(idx, 1)[0] });
        } else {
          paired.push({ adv, existing: undefined });
        }
      }
    });

    // الحركات القديمة الزائدة التي تم إلغاؤها أو تقليل عدد الدفعات تصبح ملغاة ويتم حذفها من الخزينة فوراً
    const trxsToDelete = [...pool];

    // تجهيز الحركات المالية المحدثة والجديدة
    paired.forEach(({ adv, existing }) => {
      const advDatePart = adv.date ? adv.date.split('T')[0] : (effectiveShiftDate || new Date().toISOString().split('T')[0]);
      const transDate = advDatePart + 'T' + new Date().toTimeString().split(' ')[0];
      const isShiftMatch = Boolean(effectiveShiftDate && advDatePart === effectiveShiftDate);
      const transShiftDate = isShiftMatch ? effectiveShiftDate : advDatePart;
      const transShiftId = isShiftMatch ? ((shiftData as any).shiftId || (shiftData as any).id) : undefined;
      const transShiftCode = isShiftMatch ? ((shiftData as any)?.shiftCode || (shiftData as any)?.shift_code) : undefined;
      const advTrxId = existing ? existing.id : `TRX-ADV-${adv.id}`;

      if (existing) {
        // تحديث الحركة القائمة بالمبلغ والخزينة الجديدة
        const updatedTrx: Transaction = {
          ...existing,
          amount: Number(adv.amount),
          treasury: adv.treasuryId,
          date: existing.date || transDate,
          shiftDate: existing.shiftDate || transShiftDate,
          shiftId: existing.shiftId || transShiftId,
          shiftCode: existing.shiftCode || transShiftCode,
          description: `دفعة مقدمة / عربون لحجز #${booking.bookingCode || booking.id} - العميل: ${booking.clientName}${adv.notes ? ' • ' + adv.notes : ''}`,
          branchId: bBranchId,
          salonId: settings.salonId,
          updatedAt: new Date().toISOString()
        };
        trxsToSave.push(updatedTrx);
      } else {
        // إنشاء حركة جديدة
        const newTrx: Transaction = {
          id: advTrxId,
          date: transDate,
          shiftDate: transShiftDate,
          type: 'in',
          amount: Number(adv.amount),
          category: 'مقدم حجز',
          description: `دفعة مقدمة / عربون لحجز #${booking.bookingCode || booking.id} - العميل: ${booking.clientName}${adv.notes ? ' • ' + adv.notes : ''}`,
          treasury: adv.treasuryId,
          bookingId: booking.id,
          shiftId: transShiftId,
          shiftCode: transShiftCode,
          createdBy: currentUser?.name || 'الكاشير',
          userId: currentUser?.id,
          userName: currentUser?.name || 'الكاشير',
          branchId: bBranchId,
          salonId: settings.salonId
        };
        trxsToSave.push(newTrx);
      }
    });

    // 2. حذف الحركات الملغاة من قاعدة البيانات
    if (trxsToDelete.length > 0) {
      for (const t of trxsToDelete) {
        await DB.deleteTransaction(t.id);
      }
    }

    // 3. حفظ الحركات المحدثة والجديدة في قاعدة البيانات
    if (trxsToSave.length > 0) {
      for (const t of trxsToSave) {
        await DB.saveTransaction(t);
      }
    }

    // 4. تحديث حالة الخزينة محلياً في الذاكرة دون تكرار أو مضاعفة
    if (setTransactions) {
      const deleteIds = new Set(trxsToDelete.map(t => t.id));
      const savedMap = new Map(trxsToSave.map(t => [t.id, t]));

      setTransactions((prev: Transaction[]) => {
        // استبعاد المحذوفات
        const filtered = prev.filter(t => !deleteIds.has(t.id));
        // استبدال المحدثات
        const updated = filtered.map(t => savedMap.has(t.id) ? savedMap.get(t.id)! : t);
        // إضافة الحركات الجديدة بالكامل
        const existingIds = new Set(updated.map(t => t.id));
        const brandNew = trxsToSave.filter(t => !existingIds.has(t.id));
        return [...brandNew, ...updated];
      });
    }

    // إرسال تأكيد الحجز أو إشعار التعديل للعميل تلقائياً كملف PDF في الذاكرة عبر الواتساب مرفقاً به إيصال الحجز المحدث
    const isUpdate = Boolean(editingBooking);
    const shouldSendWhatsApp = settings.whatsappEnabled !== false && 
      (sendWhatsAppOnSave || (settings.whatsappSettings?.sendBookingToClient !== false && (!editingBooking || settings.whatsappSettings?.sendBookingUpdateToClient !== false)));
    if (shouldSendWhatsApp) {
      EvolutionApiService.sendBookingConfirmationWhatsApp(settings, booking, bBranchId, isUpdate)
        .catch(err => console.error('Booking confirmation/update WhatsApp send error:', err));
    }

    // Auto add client to overall salon clients database if new
    let matchedClient = clients.find(c => (c.phone && c.phone.trim() === newBooking.phone!.trim()) || (newBooking.customerId && c.id === newBooking.customerId));
    if (setClients && newBooking.phone && !matchedClient) {
      const cleanInput = newBooking.phone.trim();
      matchedClient = {
        id: 'c-' + Date.now(),
        name: newBooking.clientName.trim(),
        phone: cleanInput,
        email: newBooking.customerEmail || '',
        notes: 'عميل مسجل تلقائياً من شاشة الحجوزات',
        loyaltyPoints: 0,
        cashback: 0,
        createdAt: new Date().toISOString()
      };
      setClients([matchedClient, ...clients]);
      try {
        await DB.saveClient(matchedClient, settings.salonId);
      } catch (err) {
        console.warn('DB.saveClient fallback error:', err);
      }
    }

    // إذا كان الحجز بتاريخ اليوم، يتم إدراجه في شاشة المناداة دون فتح فاتورة معلقة نهائياً
    const todayDateStr = new Date().toISOString().split('T')[0];
    if (newBooking.date === todayDateStr) {
      try {
        await QueueService.createTicketFromBooking({
          booking,
          salonId: settings.salonId,
          branchId: bBranchId,
          client: matchedClient
        });
      } catch (err) {
        console.warn('Failed to sync today booking ticket:', err);
      }
    }

    setShowAddModal(false);
    setEditingBooking(null);
    setSelectedBookingDetails(null);
    setMatchingClientInfo(null);
    setShowPhoneSuggestions(false);
    setHighlightedPhoneIndex(-1);
    setItemTypeToAdd('service');
    setServiceToAdd('');
    setServiceSearchQuery('');
    setProductToAdd('');
    setProductSearchQuery('');
    setIsServiceDropdownOpen(false);
    setIsProductDropdownOpen(false);
    setServiceQtyToAdd('1');
    setEditingPriceServiceId(null);
    setEditingPriceValue('');

    // عند تعديل الحجز أو حفظه لأول مرة تظهر مباشرة شاشة الإيصال لطباعته
    setTimeout(() => {
      printBooking(booking);
    }, 150);
  } catch (err: any) {
    console.error('Error saving booking:', err);
    alert('حدث خطأ أثناء حفظ الحجز: ' + (err?.message || 'خطأ غير معروف'));
  } finally {
    setIsSubmittingBooking(false);
  }
};

  const handleEdit = (b: Booking) => {
    if (!canEditBooking) {
      alert('عذراً، لا تملك صلاحية تعديل الحجوزات والمواعيد.');
      return;
    }
    setEditingBooking(b);
    setShowPhoneSuggestions(false);
    setHighlightedPhoneIndex(-1);
    const matched = clients.find(c => c.phone && b.phone && c.phone.trim().replace(/\D/g, '') === b.phone.trim().replace(/\D/g, ''));
    setMatchingClientInfo(matched || null);
    setItemTypeToAdd('service');
    setServiceToAdd('');
    setServiceSearchQuery('');
    setProductToAdd('');
    setProductSearchQuery('');
    setIsServiceDropdownOpen(false);
    setIsProductDropdownOpen(false);
    setTechToAdd('');
    setServiceQtyToAdd('1');
    setEditingPriceServiceId(null);
    setEditingPriceValue('');
    setNewBooking({ 
      ...b, 
      notes: b.notes || '',
      internalNotes: b.internalNotes || (b as any).internal_notes || '',
      createdAt: b.createdAt || (b as any).created_at,
      createdBy: b.createdBy || (b as any).created_by,
      createdByName: b.createdByName || (b as any).created_by_name || b.createdBy,
      updatedAt: b.updatedAt || (b as any).updated_at,
      updatedBy: b.updatedBy || (b as any).updated_by,
      updatedByName: b.updatedByName || (b as any).updated_by_name || b.updatedBy,
      location: b.location || '', 
      advancePayments: b.advancePayments || [],
      discountType: b.discountType || 'fixed',
      discountValue: b.discountValue || 0
    });
    setSendWhatsAppOnSave(settings.whatsappEnabled !== false && settings.whatsappSettings?.sendBookingToClient !== false);
    setShowAddModal(true);
    setSelectedBookingDetails(null);
  };

  const initiateCancelBooking = (target: Booking | string) => {
    const b = typeof target === 'string' ? bookings.find(item => item.id === target) : target;
    if (!b) return;

    if (b.status === 'cancelled') {
      alert('هذا الحجز ملغي مسبقاً.');
      return;
    }

    const paidDeposit = getBookingTotalAdvances(b);
    const allowedDays = Number(settings.depositRefundAllowedDays ?? settings.deposit_refund_allowed_days ?? 0);
    const firstAdvDate = (b.advancePayments && b.advancePayments[0]?.paymentDate) || (b.advancePayments && b.advancePayments[0]?.date);
    const createdAtRaw = b.createdAt || (b as any).created_at || firstAdvDate || b.shiftDate || new Date().toISOString();
    let createdDate = new Date(createdAtRaw);
    if (isNaN(createdDate.getTime()) || createdDate.getTime() > (Date.now() + 86400000)) {
      createdDate = new Date();
    }
    const now = new Date();
    const diffMs = (now.getTime() - createdDate.getTime());
    const allowedMs = allowedDays * 24 * 60 * 60 * 1000;
    const isEligible = allowedDays > 0 && diffMs <= allowedMs && paidDeposit > 0 && !b.isRefunded;

    // Default treasury: from first advance or available cash treasury
    const defaultTreasuryId = (b.advancePayments && b.advancePayments[0]?.treasuryId) 
      || availableTreasuries[0]?.id 
      || 'cash';

    setCancellingBooking(b);
    setIsRefundDepositSelected(isEligible);
    setRefundTreasuryId(defaultTreasuryId);
  };

  const cancelBooking = (id: string) => {
    initiateCancelBooking(id);
  };

  const confirmCancelBooking = async () => {
    if (!cancellingBooking) return;
    setIsProcessingCancellation(true);
    try {
      const nowIso = new Date().toISOString();
      const currentUserName = currentUser?.name || (currentUser as any)?.username || 'المستخدم';
      const currentUserId = currentUser?.id;
      const b = cancellingBooking;
      const paidDeposit = getBookingTotalAdvances(b);
      const bBranchId = b.branchId || activeBranchId || mainBranchId;
      const currentShiftId = (shiftData && shiftData.isOpen) ? ((shiftData as any).shiftId || (shiftData as any).id) : undefined;
      const effectiveShiftDate = (shiftData && shiftData.isOpen && shiftData.date) ? shiftData.date : undefined;

      // Re-verify eligibility
      const allowedDays = Number(settings.depositRefundAllowedDays ?? settings.deposit_refund_allowed_days ?? 0);
      const firstAdvDate = (b.advancePayments && b.advancePayments[0]?.paymentDate) || (b.advancePayments && b.advancePayments[0]?.date);
      const createdAtRaw = b.createdAt || (b as any).created_at || firstAdvDate || b.shiftDate || new Date().toISOString();
      let createdDate = new Date(createdAtRaw);
      if (isNaN(createdDate.getTime()) || createdDate.getTime() > (Date.now() + 86400000)) {
        createdDate = new Date();
      }
      const now = new Date();
      const diffMs = (now.getTime() - createdDate.getTime());
      const allowedMs = allowedDays * 24 * 60 * 60 * 1000;
      const isEligible = allowedDays > 0 && diffMs <= allowedMs && paidDeposit > 0 && !b.isRefunded;

      const shouldRefund = isEligible && isRefundDepositSelected;
      let newRefundTrx: Transaction | null = null;

      if (shouldRefund) {
        // Ensure "مسترجع حجوزات" category exists in settings
        const currentCats = settings.expenseCategories || [];
        if (!currentCats.includes('مسترجع حجوزات')) {
          const updatedCats = [...currentCats, 'مسترجع حجوزات'];
          if (setSettings) setSettings({ ...settings, expenseCategories: updatedCats });
          DB.saveSettings(settings.salonId, { ...settings, expenseCategories: updatedCats });
        }

        // Exact pattern required:
        // "إلغاء الحجز رقم [رقم الحجز] للعميلة / [اسم العميلة] - تاريخ الحجز: [تاريخ الحجز المجدول] - تاريخ الإنشاء: [تاريخ ووقت إنشاء الحجز] - منشئ الحجز: [اسم مستخدم الإنشاء] - منفذ الإلغاء: [اسم المستخدم الحالي الذي قام بالإلغاء]"
        const bookingNum = b.bookingCode || b.id;
        const clientName = b.clientName || 'العميل';
        const scheduledDate = b.date + (b.time ? ` (${b.time})` : '');
        const formattedCreation = formatBookingCreatedAt(b);
        const creatorName = b.createdByName || (b as any).created_by_name || b.createdBy || 'غير محدد';
        const cancelUser = currentUserName;

        const refundDesc = `إلغاء الحجز رقم ${bookingNum} للعميلة / ${clientName} - تاريخ الحجز: ${scheduledDate} - تاريخ الإنشاء: ${formattedCreation} - منشئ الحجز: ${creatorName} - منفذ الإلغاء: ${cancelUser}`;

        const transDate = (effectiveShiftDate || new Date().toISOString().split('T')[0]) + 'T' + new Date().toTimeString().split(' ')[0];

        newRefundTrx = {
          id: 'EXP-REFUND-' + Math.random().toString(36).substr(2, 9),
          date: transDate,
          createdAt: nowIso,
          type: 'out',
          amount: paidDeposit,
          category: 'expense',
          expenseCategory: 'مسترجع حجوزات',
          description: refundDesc,
          treasury: refundTreasuryId || availableTreasuries[0]?.id || 'cash',
          salonId: settings.salonId,
          branchId: bBranchId,
          shiftDate: effectiveShiftDate,
          shiftId: currentShiftId,
          bookingId: b.id,
          createdBy: currentUserName,
          userId: currentUserId,
          userName: currentUserName
        } as any;

        if (setTransactions && newRefundTrx) {
          setTransactions(prev => [newRefundTrx!, ...prev]);
        }
        await DB.saveTransaction(newRefundTrx, settings.salonId);
      }

      // Update booking
      const updatedBookingData: Partial<Booking> = {
        status: 'cancelled',
        updatedAt: nowIso,
        updated_at: nowIso,
        updatedBy: currentUserId,
        updated_by: currentUserId,
        updatedByName: currentUserName,
        updated_by_name: currentUserName,
        cancelledAt: nowIso,
        cancelled_at: nowIso,
        cancelledBy: currentUserId,
        cancelled_by: currentUserId,
        cancelledByName: currentUserName,
        cancelled_by_name: currentUserName,
        isRefunded: shouldRefund,
        is_refunded: shouldRefund,
        refundAmount: shouldRefund ? paidDeposit : 0,
        refund_amount: shouldRefund ? paidDeposit : 0,
        refundDate: shouldRefund ? nowIso : undefined,
        refund_date: shouldRefund ? nowIso : undefined,
        refundExpenseId: newRefundTrx?.id,
        refund_expense_id: newRefundTrx?.id,
        refundTreasuryId: shouldRefund ? refundTreasuryId : undefined,
        refund_treasury_id: shouldRefund ? refundTreasuryId : undefined,
        refundNotes: shouldRefund ? 'تم استرجاع العربون وإدراجه ضمن المصروفات' : (paidDeposit > 0 ? 'تم الإلغاء الإداري دون استرجاع العربون' : undefined),
        refund_notes: shouldRefund ? 'تم استرجاع العربون وإدراجه ضمن المصروفات' : (paidDeposit > 0 ? 'تم الإلغاء الإداري دون استرجاع العربون' : undefined)
      };

      await DB.saveBooking({ ...b, ...updatedBookingData }, settings.salonId);

      setBookings((prev: Booking[]) => prev.map(item => item.id === b.id ? { ...item, ...updatedBookingData } : item));

      try {
        const stored = localStorage.getItem('smartcut_bookings');
        if (stored) {
          const list = JSON.parse(stored);
          const updated = list.map((item: any) => item.id === b.id ? { ...item, ...updatedBookingData } : item);
          localStorage.setItem('smartcut_bookings', JSON.stringify(updated));
        }
      } catch (e) {}

      if (selectedBookingDetails?.id === b.id) {
        setSelectedBookingDetails(prev => prev ? { ...prev, ...updatedBookingData } : null);
      }

      QueueService.updateTicket('QT-B-' + b.id, { status: 'cancelled' });

      setCancellingBooking(null);

      if (shouldRefund) {
        alert(`تم إلغاء الحجز بنجاح واسترجاع العربون بقيمة ${paidDeposit} ${settings.currency} وتوثيقه كمصروف في بند "مسترجع حجوزات" على الوردية الحالية.`);
      } else {
        alert(`تم تأكيد إلغاء الحجز بنجاح كإجراء إداري دون أثر مالي.`);
      }
    } catch (err: any) {
      console.error('Error in confirmCancelBooking:', err);
      alert('حدث خطأ أثناء إلغاء الحجز: ' + (err?.message || ''));
    } finally {
      setIsProcessingCancellation(false);
    }
  };

  const handleDeleteBooking = (id: string) => {
    if (!canDeleteBooking) {
      alert('عذراً، لا تملك صلاحية حذف الحجز نهائياً.');
      return;
    }
    const target = bookings.find(b => b.id === id);
    if (target) {
      setDeletingBooking(target);
    }
  };

  const confirmDeleteBooking = async () => {
    if (!deletingBooking) return;
    setIsProcessingDeletion(true);
    try {
      const b = deletingBooking;
      await DB.deleteBooking(b.id, b.bookingCode);

      // Void linked transactions in React state
      if (setTransactions) {
        setTransactions((prev: Transaction[]) => prev.filter(t => {
          const matchBookingId = (t as any).bookingId === b.id || (t as any).booking_id === b.id;
          const matchDesc = t.description?.includes(b.id) || (b.bookingCode && t.description?.includes(b.bookingCode));
          const isAdvanceOrRefund = t.category === 'مقدم حجز' || t.category === 'booking_advance' || t.expenseCategory === 'مسترجع حجوزات' || (t as any).expense_category === 'مسترجع حجوزات';
          return !(matchBookingId || (matchDesc && isAdvanceOrRefund));
        }));
      }

      setBookings((prev: Booking[]) => prev.filter(item => item.id !== b.id));

      if (selectedBookingDetails?.id === b.id) {
        setSelectedBookingDetails(null);
      }
      QueueService.updateTicket('QT-B-' + b.id, { status: 'cancelled' });

      setDeletingBooking(null);
      alert('تم حذف الحجز نهائياً وتصفير كافة الحركات المالية المرتبطة به بنجاح.');
    } catch (err: any) {
      console.error('Error deleting booking:', err);
      alert('حدث خطأ أثناء حذف الحجز: ' + (err?.message || ''));
    } finally {
      setIsProcessingDeletion(false);
    }
  };



  // Helper to get clean salon/branch address without "جمهورية مصر العربية"
  const getBookingCleanAddress = (booking: Booking): string => {
    const branchObj = branches?.find(b => b.id === (booking.branchId || activeBranchId));
    const rawAddress = branchObj?.address || settings.address || '';
    return rawAddress
      .replace(/جمهورية مصر العربية/gi, '')
      .replace(/^[\s,-]+|[\s,-]+$/g, '')
      .trim();
  };

  // Execute Physical Print of Booking Receipt to thermal printer
  const executePrintBookingReceipt = (booking: Booking, langOverride?: 'ar' | 'en') => {
    const effectiveLang: 'ar' | 'en' = langOverride || settings.invoiceLanguage || 'ar';
    const isEn = effectiveLang === 'en';
    const currencyDisplay = isEn ? getEnglishCurrencyCode(settings.currency) : settings.currency;
    const totals = calculateBookingTotals(booking);
    const totalAdv = totals.advances;
    const remainingAmt = totals.remaining;
    const rawCreatedDateTimeStr = formatBookingCreatedAt(booking);
    const createdDateTimeStr = isEn ? rawCreatedDateTimeStr.replace(/ص/g, 'AM').replace(/م/g, 'PM') : rawCreatedDateTimeStr;
    const cleanAddress = getBookingCleanAddress(booking);
    const branchObj = branches?.find(b => b.id === (booking.branchId || activeBranchId));
    const phoneList = [branchObj?.phone, settings.phone].filter(Boolean) as string[];
    const uniquePhones = Array.from(new Set(phoneList.map(p => p.trim()))).join(' - ');
    const contactPhones = uniquePhones || settings.phone || '';
    const salonTitle = settings.salonName || (isEn ? 'Smart Cut Salon' : 'صالون سمارت كت');
    const barcodeCode = booking.id || 'B000000';
    const barcodeSvg = generateCode39Svg(barcodeCode, 20);
    const rawLocation = booking.location || (isEn ? 'In-Salon' : 'داخل الصالون');
    const displayLocation = isEn
      ? (rawLocation === 'داخل الصالون' ? 'In-Salon' : rawLocation === 'منزلي' ? 'Home Service' : rawLocation)
      : rawLocation;
    const staffName = booking.createdByName || (booking as any).created_by_name || booking.createdBy || currentUser?.name || (currentUser as any)?.username || (isEn ? 'Staff' : 'الموظف');

    const printWindow = document.createElement('div');
    printWindow.id = 'print-booking-receipt';
    printWindow.className = 'hidden print:block fixed inset-0 bg-white z-[9999] p-2 text-black';
    printWindow.dir = isEn ? 'ltr' : 'rtl';
    printWindow.innerHTML = `
      <div style="max-width: 280px; margin: 0 auto; font-family: system-ui, -apple-system, sans-serif; font-size: 11px; font-weight: bold; line-height: 1.35; color: #000; text-align: ${isEn ? 'left' : 'right'}; direction: ${isEn ? 'ltr' : 'rtl'};">
        <div style="text-align: center; margin-bottom: 4px;">
          ${settings.logoUrl ? '<img src="' + sanitizeUrl(settings.logoUrl) + '" style="max-height: 40px; margin: 0 auto 3px; display: block;" />' : ''}
          <div style="font-size: 15px; font-weight: bold; margin: 0; color: #000;">${escapeHtml(salonTitle)}</div>
          <div style="display: inline-block; border: 1.5px solid #000; padding: 1px 8px; font-size: 11px; font-weight: bold; margin-top: 3px; color: #000;">${isEn ? 'Confirmed Booking Receipt' : 'إيصال حجز مؤكد'}</div>
        </div>

        <!-- Barcode section -->
        <div style="text-align: center; margin: 2px 0 4px; padding: 2px 0;">
          <div style="max-width: 170px; margin: 0 auto;">
            ${barcodeSvg}
          </div>
          <div style="font-family: monospace; font-size: 11px; font-weight: bold; letter-spacing: 1px; color: #000; margin-top: 2px;">
            ${escapeHtml(barcodeCode)}
          </div>
        </div>

        <!-- Info List on single lines without booking number -->
        <div style="border-top: 1px solid #000; border-bottom: 1px solid #000; padding: 4px 0; margin-bottom: 4px; font-size: 11px; font-weight: bold; color: #000; line-height: 1.45;">
          <div style="display: flex; justify-content: space-between; gap: 8px; white-space: nowrap;">
            <span>${isEn ? 'Date:' : 'التاريخ:'} <span style="font-weight: bold;">${escapeHtml(booking.date)}</span></span>
            <span>${isEn ? 'Time:' : 'الوقت:'} <span style="font-weight: bold;">${escapeHtml(formatTo12Hour(booking.time, effectiveLang))}</span></span>
          </div>
          <div style="display: flex; justify-content: space-between; gap: 8px; white-space: nowrap;">
            <span style="overflow: hidden; text-overflow: ellipsis;">${isEn ? 'Client:' : 'العميل:'} <span style="font-weight: bold;">${escapeHtml(booking.clientName)}</span></span>
            <span>${isEn ? 'Location:' : 'المكان:'} <span style="font-weight: bold;">${escapeHtml(displayLocation)}</span></span>
          </div>
          ${(booking.phone || booking.clientPhone) ? `
          <div style="display: flex; justify-content: space-between; gap: 8px; white-space: nowrap;">
            <span>${isEn ? 'Phone:' : 'جوال العميل:'} <span style="font-family: monospace; font-weight: bold;" dir="ltr">${escapeHtml(booking.phone || booking.clientPhone || '')}</span></span>
          </div>
          ` : ''}
          <div style="display: flex; justify-content: space-between; gap: 8px; white-space: nowrap; border-top: 1px solid #000; margin-top: 2px; padding-top: 2px;">
            <span>${isEn ? 'Created By:' : 'منفذ العملية (الموظف):'}</span>
            <span style="font-weight: bold;">${escapeHtml(staffName)}</span>
          </div>
        </div>

        <!-- Services & Products on single lines -->
        <div style="margin-bottom: 4px; font-size: 11px; font-weight: bold; color: #000;">
          <div style="display: flex; justify-content: space-between; border-bottom: 1.5px solid #000; padding-bottom: 2px; margin-bottom: 2px; font-weight: bold; color: #000;">
            <span>${isEn ? 'Item (Service / Product)' : 'البند (خدمة / منتج)'}</span>
            <span>${isEn ? 'Price' : 'السعر'}</span>
          </div>
          ${booking.services.map(s => {
            const isProd = s.type === 'product';
            const qty = Math.max(1, Number(s.quantity) || 1);
            const lineDisc = calculateServiceLineDiscount(s);
            const lineFinal = calculateServiceLinePrice(s);
            return `
              <div style="display: flex; justify-content: space-between; align-items: center; padding: 2px 0; border-bottom: 1px solid #000; font-weight: bold; color: #000; white-space: nowrap; gap: 6px;">
                <div style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">
                  <span style="font-weight: bold;">${escapeHtml(s.serviceName)}</span>
                  ${qty > 1 ? `<span style="font-weight: bold;"> (×${qty})</span>` : ''}
                  ${isProd ? `<span style="font-size: 9px; font-weight: bold; border: 1px solid #000; padding: 0 2px; ${isEn ? 'margin-left' : 'margin-right'}: 2px;">${isEn ? 'Product' : 'منتج'}</span>` : ''}
                  ${lineDisc > 0 ? `<span style="font-size: 9px; font-weight: bold; ${isEn ? 'margin-left' : 'margin-right'}: 2px;">[${isEn ? 'Disc' : 'خصم'}: -${lineDisc.toFixed(2)}]</span>` : ''}
                </div>
                <div style="font-family: monospace; font-weight: bold; text-align: ${isEn ? 'right' : 'left'}; flex-shrink: 0; color: #000;">
                  ${lineFinal.toFixed(2)} ${escapeHtml(currencyDisplay)}
                </div>
              </div>
            `;
          }).join('')}
        </div>

        <!-- Totals on single lines -->
        <div style="border-top: 1px solid #000; padding-top: 3px; margin-bottom: 4px; font-size: 11px; font-weight: bold; color: #000; line-height: 1.4;">
          ${totals.totalDiscounts > 0 ? `
            <div style="display: flex; justify-content: space-between; white-space: nowrap; margin-bottom: 1px; font-weight: bold; color: #000;">
              <span>${isEn ? 'Items Subtotal:' : 'إجمالي البنود:'}</span>
              <span style="font-family: monospace; font-weight: bold;">${totals.grossServices.toFixed(2)} ${escapeHtml(currencyDisplay)}</span>
            </div>
          ` : ''}

          ${totals.lineDiscounts > 0 ? `
            <div style="display: flex; justify-content: space-between; white-space: nowrap; margin-bottom: 1px; font-weight: bold; color: #000;">
              <span>${isEn ? 'Items Discount:' : 'خصم البنود:'}</span>
              <span style="font-family: monospace; font-weight: bold;">-${totals.lineDiscounts.toFixed(2)} ${escapeHtml(currencyDisplay)}</span>
            </div>
          ` : ''}

          ${totals.generalDiscount > 0 ? `
            <div style="display: flex; justify-content: space-between; white-space: nowrap; margin-bottom: 1px; font-weight: bold; color: #000;">
              <span>${isEn ? `Booking Discount (${booking.discountType === 'percentage' ? (booking.discountValue || 0) + '%' : 'Fixed'}):` : `خصم الحجز (${booking.discountType === 'percentage' ? (booking.discountValue || 0) + '%' : 'مبلغ'}):`}</span>
              <span style="font-family: monospace; font-weight: bold;">-${totals.generalDiscount.toFixed(2)} ${escapeHtml(currencyDisplay)}</span>
            </div>
          ` : ''}

          <div style="display: flex; justify-content: space-between; border-top: 1px solid #000; border-bottom: 1px solid #000; padding: 2px 0; margin: 2px 0; white-space: nowrap; font-size: 11px; font-weight: bold; color: #000;">
            <span>${isEn ? 'Net Total:' : 'الصافي الإجمالي:'}</span>
            <span style="font-family: monospace; font-weight: bold;">${totals.netTotal.toFixed(2)} ${escapeHtml(currencyDisplay)}</span>
          </div>

          ${totalAdv > 0 ? `
            <div style="display: flex; justify-content: space-between; white-space: nowrap; margin-bottom: 1px; font-weight: bold; color: #000;">
              <span>${isEn ? 'Advance Paid:' : 'المدفوع مقدماً:'}</span>
              <span style="font-family: monospace; font-weight: bold;">-${totalAdv.toFixed(2)} ${escapeHtml(currencyDisplay)}</span>
            </div>
            <div style="display: flex; justify-content: space-between; border-top: 1.5px solid #000; padding-top: 2px; margin-top: 2px; white-space: nowrap; font-size: 11px; font-weight: bold; color: #000;">
              <span>${isEn ? 'Remaining Balance:' : 'المتبقي للتحصيل:'}</span>
              <span style="font-family: monospace; font-weight: bold;">${remainingAmt.toFixed(2)} ${escapeHtml(currencyDisplay)}</span>
            </div>
            <div style="margin-top: 3px; font-size: 10px; font-weight: bold; border: 1px solid #000; padding: 2px 4px; color: #000;">
              <span style="display: block; margin-bottom: 1px; font-weight: bold;">${isEn ? 'Advance Payment Details:' : 'تفاصيل الدفعات المقدمة:'}</span>
              ${(booking.advancePayments || []).map((adv, i) => `
                <div style="display: flex; justify-content: space-between; white-space: nowrap; font-family: monospace; font-weight: bold; color: #000;">
                  <span>• ${isEn ? `Payment ${i + 1}` : `دفعة ${i + 1}`} (${escapeHtml(adv.treasuryName || (isEn ? 'Cash' : 'نقداً'))}):</span>
                  <span>${Number(adv.amount || 0).toFixed(2)} ${escapeHtml(currencyDisplay)}</span>
                </div>
              `).join('')}
            </div>
          ` : ''}
        </div>

        <!-- Creation date & time on single line -->
        <div style="display: flex; justify-content: space-between; border-top: 1px solid #000; padding-top: 2px; margin-top: 3px; font-size: 10px; font-weight: bold; color: #000; white-space: nowrap;">
          <span>${isEn ? 'Created At:' : 'تاريخ ووقت إنشاء الحجز:'}</span>
          <span style="font-family: monospace; font-weight: bold;">${createdDateTimeStr}</span>
        </div>

        ${settings.bookingNotes ? `
          <div style="margin-top: 3px; padding: 3px 5px; border: 1px solid #000; text-align: center; font-size: 10px; font-weight: bold; white-space: pre-wrap; color: #000;">
            ${escapeHtml(settings.bookingNotes)}
          </div>
        ` : ''}

        ${(cleanAddress || contactPhones) ? `
          <div style="margin-top: 4px; padding-top: 3px; border-top: 1px solid #000; text-align: center; font-size: 10px; font-weight: bold; line-height: 1.35; color: #000;">
            ${cleanAddress ? `
              <div style="white-space: normal; word-break: break-word; font-weight: bold; color: #000; margin-bottom: 2px;">
                ${isEn ? 'Address:' : 'العنوان:'} ${escapeHtml(cleanAddress)}
              </div>
            ` : ''}
            ${contactPhones ? `
              <div style="white-space: normal; word-break: break-word; font-weight: bold; color: #000;">
                <span>${isEn ? 'Contact: ' : 'أرقام الاتصال: '}</span>
                <span style="font-family: monospace; font-weight: bold;">${escapeHtml(contactPhones)}</span>
              </div>
            ` : ''}
          </div>
        ` : ''}
      </div>
    `;
    document.body.appendChild(printWindow);
    window.print();
    setTimeout(() => {
      document.body.removeChild(printWindow);
    }, 100);
  };

  // Open Booking Receipt Print Preview (تظهر معاينة المطبوع أولاً في كل أزرار الطباعة)
  const printBooking = (booking: Booking) => {
    setBookingReceiptLangOverride(null);
    setPreviewBooking(booking);
  };

  // Status Styling Helper
  const getStatusBadge = (status?: string) => {
    switch (status) {
      case 'confirmed':
        return {
          bg: 'bg-emerald-50 text-emerald-800 border-emerald-300',
          dot: 'bg-emerald-500',
          label: 'مؤكد'
        };
      case 'pending':
        return {
          bg: 'bg-amber-50 text-amber-800 border-amber-300',
          dot: 'bg-amber-500',
          label: 'في انتظار التأكيد'
        };
      case 'completed':
        return {
          bg: 'bg-blue-50 text-blue-800 border-blue-300',
          dot: 'bg-blue-500',
          label: 'مكتمل'
        };
      case 'cancelled':
        return {
          bg: 'bg-rose-50 text-rose-800 border-rose-300',
          dot: 'bg-rose-500',
          label: 'ملغي'
        };
      case 'postponed':
        return {
          bg: 'bg-amber-50 text-amber-800 border-amber-300',
          dot: 'bg-amber-500',
          label: 'مؤجل (موعد مفتوح)'
        };
      default:
        return {
          bg: 'bg-slate-50 text-slate-700 border-slate-200',
          dot: 'bg-slate-400',
          label: 'غير محدد'
        };
    }
  };

  // تغيير حالة الحجز مباشرة (بما فيها الحجوزات المكتملة والملغية)
  const handleQuickStatusChange = async (b: Booking, newStatus: string) => {
    if (b.status === newStatus) return;

    const nowIso = new Date().toISOString();
    const currentUserName = currentUser?.name || 'المستخدم';
    const currentUserId = currentUser?.id;
    const isPostponed = newStatus === 'postponed';

    let updatedInternalNotes = (b.internalNotes || '').toString();
    let updatedNotes = (b.notes || '').toString();

    if (isPostponed) {
      if (!updatedInternalNotes.includes('[STATUS:POSTPONED]')) {
        updatedInternalNotes = `${updatedInternalNotes} [STATUS:POSTPONED]`.trim();
      }
      if (!updatedNotes.includes('[STATUS:POSTPONED]')) {
        updatedNotes = `${updatedNotes} [STATUS:POSTPONED]`.trim();
      }
    } else {
      updatedInternalNotes = updatedInternalNotes.replace(/\[STATUS:POSTPONED\]/g, '').trim();
      updatedNotes = updatedNotes.replace(/\[STATUS:POSTPONED\]/g, '').trim();
    }

    const updatedBooking: Booking = {
      ...b,
      status: newStatus as any,
      postponedAt: isPostponed ? (b.postponedAt || nowIso) : (newStatus === 'confirmed' ? undefined : b.postponedAt),
      postponedBy: isPostponed ? (b.postponedBy || currentUserName) : (newStatus === 'confirmed' ? undefined : b.postponedBy),
      postponedReason: isPostponed ? (b.postponedReason || 'تأجيل لموعد مفتوح') : b.postponedReason,
      internalNotes: updatedInternalNotes || undefined,
      notes: updatedNotes || undefined,
      updatedAt: nowIso,
      updatedBy: currentUserId,
      updatedByName: currentUserName,
      _localEditedAt: Date.now()
    };

    setBookings((prev: Booking[]) => prev.map(item => item.id === b.id ? updatedBooking : item));

    try {
      const stored = localStorage.getItem('smartcut_bookings');
      if (stored) {
        const list = JSON.parse(stored);
        const nextList = list.map((item: any) => item.id === b.id ? updatedBooking : item);
        localStorage.setItem('smartcut_bookings', JSON.stringify(nextList));
      }
    } catch (e) {}

    await DB.saveBooking(updatedBooking, settings.salonId);

    if (selectedBookingDetails?.id === b.id) {
      setSelectedBookingDetails(updatedBooking);
    }
  };

  // تأجيل الحجز لموعد مفتوح بدون تحديد تاريخ جديد (متاح لجميع الحالات بما فيها المكتملة والملغية)
  const handlePostponeBooking = async (b: Booking, reason?: string) => {
    const confirmMsg = `هل ترغب في تأجيل حجز العميل (${b.clientName}) لموعد مفتوح؟\nسيتم نقل الحجز إلى تبويب (الحجوزات المؤجلة) مع الاحتفاظ بكافة الخدمات والعربون.`;
    if (!window.confirm(confirmMsg)) return;

    const nowIso = new Date().toISOString();
    const currentUserName = currentUser?.name || 'المستخدم';
    const currentUserId = currentUser?.id;

    let pInternalNotes = (b.internalNotes || '').toString();
    if (!pInternalNotes.includes('[STATUS:POSTPONED]')) {
      pInternalNotes = `${pInternalNotes} [STATUS:POSTPONED]`.trim();
    }
    let pNotes = (b.notes || '').toString();
    if (!pNotes.includes('[STATUS:POSTPONED]')) {
      pNotes = `${pNotes} [STATUS:POSTPONED]`.trim();
    }

    const updatedData: Partial<Booking> = {
      status: 'postponed',
      postponedAt: nowIso,
      postponedBy: currentUserName,
      postponedReason: reason || 'تأجيل لموعد مفتوح',
      internalNotes: pInternalNotes,
      notes: pNotes,
      updatedAt: nowIso,
      updatedBy: currentUserId,
      updatedByName: currentUserName,
      queueNumber: undefined
    };

    const updatedBooking: Booking = { ...b, ...updatedData, _localEditedAt: Date.now() };

    setBookings((prev: Booking[]) => prev.map(item => item.id === b.id ? updatedBooking : item));

    try {
      const stored = localStorage.getItem('smartcut_bookings');
      if (stored) {
        const list = JSON.parse(stored);
        const nextList = list.map((item: any) => item.id === b.id ? updatedBooking : item);
        localStorage.setItem('smartcut_bookings', JSON.stringify(nextList));
      }
    } catch (e) {}

    await DB.saveBooking(updatedBooking, settings.salonId);

    if (selectedBookingDetails?.id === b.id) {
      setSelectedBookingDetails(updatedBooking);
    }
  };

  // تأكيد الموعد الجديد وتفعيل الحجز
  const handleConfirmReschedule = async () => {
    if (!rescheduleBookingTarget) return;
    if (!rescheduleDate) {
      alert('يرجى تحديد تاريخ الموعد الجديد');
      return;
    }

    const nowIso = new Date().toISOString();
    const currentUserName = currentUser?.name || 'المستخدم';
    const currentUserId = currentUser?.id;
    const bBranchId = rescheduleBookingTarget.branchId || activeBranchId || mainBranchId;

    let queueNumber = rescheduleBookingTarget.queueNumber;
    if (!queueNumber) {
      queueNumber = await QueueService.getNextBookingQueueNumberAsync(settings.salonId, bBranchId, rescheduleDate);
    }

    const newNote = `[تم تفعيل الحجز وتحديد موعد جديد: ${rescheduleDate} الساعة ${rescheduleTime}]${rescheduleNotes ? ' - ' + rescheduleNotes : ''}`;
    let combinedInternalNotes = rescheduleBookingTarget.internalNotes 
      ? `${rescheduleBookingTarget.internalNotes}\n${newNote}`
      : newNote;
    combinedInternalNotes = combinedInternalNotes.replace(/\[STATUS:POSTPONED\]/g, '').trim();
    const cleanedNotes = (rescheduleBookingTarget.notes || '').replace(/\[STATUS:POSTPONED\]/g, '').trim();

    const updatedData: Partial<Booking> = {
      date: rescheduleDate,
      time: rescheduleTime,
      status: 'confirmed',
      queueNumber,
      updatedAt: nowIso,
      updatedBy: currentUserId,
      updatedByName: currentUserName,
      internalNotes: combinedInternalNotes,
      notes: cleanedNotes || undefined
    };

    const updatedBooking: Booking = { ...rescheduleBookingTarget, ...updatedData, _localEditedAt: Date.now() };

    setBookings((prev: Booking[]) => prev.map(item => item.id === rescheduleBookingTarget.id ? updatedBooking : item));

    try {
      const stored = localStorage.getItem('smartcut_bookings');
      if (stored) {
        const list = JSON.parse(stored);
        const nextList = list.map((item: any) => item.id === rescheduleBookingTarget.id ? updatedBooking : item);
        localStorage.setItem('smartcut_bookings', JSON.stringify(nextList));
      }
    } catch (e) {}

    await DB.saveBooking(updatedBooking, settings.salonId);

    // Auto send updated booking receipt to client via WhatsApp if enabled
    if (settings.whatsappEnabled !== false && settings.whatsappSettings?.sendBookingToClient !== false) {
      EvolutionApiService.sendBookingConfirmationWhatsApp(settings, updatedBooking, updatedBooking.branchId, true)
        .catch(err => console.error('Reschedule booking confirmation WhatsApp send error:', err));
    }

    const updatedTarget = { ...updatedBooking };
    setRescheduleBookingTarget(null);
    setRescheduleDate('');
    setRescheduleNotes('');

    if (selectedBookingDetails?.id === updatedTarget.id) {
      setSelectedBookingDetails(updatedTarget);
    }
  };

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto w-full h-full overflow-y-auto space-y-5 bg-slate-50 font-sans" dir="rtl">
      
      {/* Top Primary Navigation Sub-Tabs & Action Buttons (على مستوى واحد وفي سطر واحد) */}
      <div className="flex items-center justify-between gap-3 bg-white p-2.5 sm:p-3 rounded-2xl border border-slate-200 shadow-xs overflow-x-auto no-scrollbar">
        {/* Right side (RTL): New Booking Button at start of line + Navigation Sub-Tabs */}
        <div className="flex items-center gap-2.5 shrink-0">
          {/* Global New Booking Button (في بداية السطر باليمين) */}
          <button
            type="button"
            onClick={() => {
              if (!shiftData?.isOpen) {
                alert('لا يمكن تسجيل حجز جديد والوردية مغلقة. يرجى فتح وردية أولاً من شاشة الورديات.');
                return;
              }
              const openShiftDate = (shiftData && shiftData.isOpen && shiftData.date) ? shiftData.date : formatDateToYMD(currentDate);
              setEditingBooking(null);
              setItemTypeToAdd('service');
              setServiceToAdd('');
              setServiceSearchQuery('');
              setProductToAdd('');
              setProductSearchQuery('');
              setIsServiceDropdownOpen(false);
              setIsProductDropdownOpen(false);
              setNewBooking({
                clientName: '',
                phone: '',
                date: openShiftDate,
                time: '10:00',
                status: 'confirmed',
                location: '',
                notes: '',
                internalNotes: '',
                services: [],
                advancePayments: [],
                totalAmount: 0,
                discountType: 'fixed',
                discountValue: 0
              });
              setTechToAdd('');
              setServiceQtyToAdd('1');
              setEditingPriceServiceId(null);
              setEditingPriceValue('');
              setShowPhoneSuggestions(false);
              setHighlightedPhoneIndex(-1);
              setMatchingClientInfo(null);
              setAdvTreasuryInput(availableTreasuries[0]?.id || 'cash');
              setAdvDateInput(openShiftDate);
              setShowAddModal(true);
            }}
            className="h-9 bg-indigo-600 hover:bg-indigo-700 text-white px-4 rounded-xl text-xs font-black flex items-center gap-1.5 shadow-sm shadow-indigo-600/20 transition-all cursor-pointer whitespace-nowrap shrink-0 active:scale-95"
            title="تسجيل حجز موعد جديد للعميل"
          >
            <Plus size={15} />
            <span>+ حجز موعد جديد</span>
          </button>

          {/* Navigation Sub-Tabs */}
          <div className="inline-flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200 shrink-0">
            <button
              type="button"
              onClick={() => setActiveMainTab('table')}
              className={`h-9 px-3.5 rounded-lg text-xs font-black flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                activeMainTab === 'table'
                  ? 'bg-white text-indigo-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <List size={15} className={activeMainTab === 'table' ? 'text-indigo-600' : 'text-slate-500'} />
              <span>جدول الحجوزات (الرئيسي)</span>
              <span className="bg-indigo-50 text-indigo-700 text-[10px] px-1.5 py-0.5 rounded-full font-bold">
                {bookings.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveMainTab('calendar')}
              className={`h-9 px-3.5 rounded-lg text-xs font-black flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                activeMainTab === 'calendar'
                  ? 'bg-white text-indigo-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <CalendarDays size={15} className={activeMainTab === 'calendar' ? 'text-indigo-600' : 'text-slate-500'} />
              <span>رزنامة وتقويم الحجوزات</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveMainTab('postponed')}
              className={`h-9 px-3.5 rounded-lg text-xs font-black flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                activeMainTab === 'postponed'
                  ? 'bg-amber-500 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Clock size={15} className={activeMainTab === 'postponed' ? 'text-white' : 'text-amber-600'} />
              <span>الحجوزات المؤجلة</span>
              <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold transition-colors ${
                activeMainTab === 'postponed' 
                  ? 'bg-white/20 text-white' 
                  : 'bg-amber-100 text-amber-800'
              }`}>
                {postponedBookings.length}
              </span>
            </button>
          </div>
        </div>

        {/* Left side (RTL): Other Actions */}
        <div className="flex items-center gap-2 shrink-0">
          {activeMainTab === 'table' && (
            <button
              type="button"
              onClick={toggleTopExpanded}
              className={`h-9 px-3 rounded-xl text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer border shadow-2xs whitespace-nowrap shrink-0 active:scale-95 ${
                isTopExpanded 
                  ? 'bg-slate-100 hover:bg-slate-200 text-slate-800 border-slate-300' 
                  : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border-indigo-200'
              }`}
              title={isTopExpanded ? 'طي وإخفاء المربعات الإحصائية والتصفية' : 'فتح وإظهار المربعات الإحصائية والتصفية'}
            >
              <Sliders size={14} className={isTopExpanded ? 'text-slate-600' : 'text-indigo-600'} />
              <span>{isTopExpanded ? 'طي الإحصائيات والتصفية' : 'فتح الإحصائيات والتصفية'}</span>
              {activeFiltersCount > 0 && !isTopExpanded && (
                <span className="bg-rose-500 text-white text-[10px] font-black px-1.5 py-0.2 rounded-full">
                  {activeFiltersCount}
                </span>
              )}
              {isTopExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            </button>
          )}

          {canManageBookingSettings && (
            <button
              type="button"
              onClick={() => setShowRulesModal(true)}
              className="h-9 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 px-3 rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-2xs transition-all cursor-pointer whitespace-nowrap shrink-0"
              title="ضبط إغلاق الأيام والساعات وسعة الحجوزات"
            >
              <Sliders size={14} className="text-indigo-600" />
              <span>إعدادات وتوافر الحجوزات</span>
            </button>
          )}

          {/* Excel Import Button */}
          <button
            type="button"
            onClick={() => setIsImportModalOpen(true)}
            className="h-9 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 px-3 rounded-xl text-xs font-black flex items-center gap-1.5 shadow-2xs transition-all cursor-pointer whitespace-nowrap shrink-0"
            title="سحب حجوزات سابقة من ملف إكسل (نظام الورقتين المعتمد)"
          >
            <FileSpreadsheet size={14} className="text-emerald-600" />
            <span>سحب من إكسل</span>
          </button>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* TAB 1: CLASSIC TABLE VIEW (الافتراضي بكل تفاصيله وعملياته) */}
      {/* ========================================================================= */}
      {activeMainTab === 'table' && (
        <div className="space-y-4 animate-in fade-in duration-200">
          
          {/* Quick Summary Cards (المربعات الإحصائية قابلة للطي والفرد) */}
          {isTopExpanded && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 animate-in fade-in slide-in-from-top-2 duration-150">
              <div 
                onClick={() => setStatusFilter(statusFilter === 'all' ? 'all' : 'all')}
                className={`bg-white p-4 rounded-2xl border transition-all cursor-pointer flex items-center justify-between ${
                  statusFilter === 'all' 
                    ? 'border-indigo-400 ring-2 ring-indigo-100 shadow-sm' 
                    : 'border-slate-200 shadow-xs hover:border-slate-300'
                }`}
                title="عرض كل الحجوزات"
              >
                <div>
                  <p className="text-slate-500 text-[11px] font-bold">إجمالي الحجوزات</p>
                  <h4 className="text-xl font-black text-slate-900 mt-0.5">{bookings.length}</h4>
                </div>
                <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold">
                  <CalendarIcon size={18} />
                </div>
              </div>

              <div 
                onClick={() => setStatusFilter(statusFilter === 'confirmed' ? 'all' : 'confirmed')}
                className={`bg-white p-4 rounded-2xl border transition-all cursor-pointer flex items-center justify-between ${
                  statusFilter === 'confirmed' 
                    ? 'border-emerald-400 ring-2 ring-emerald-100 shadow-sm' 
                    : 'border-slate-200 shadow-xs hover:border-slate-300'
                }`}
                title="تصفية الحجوزات المؤكدة"
              >
                <div>
                  <p className="text-emerald-600 text-[11px] font-bold">حجوزات مؤكدة</p>
                  <h4 className="text-xl font-black text-emerald-700 mt-0.5">
                    {bookings.filter(b => b.status === 'confirmed').length}
                  </h4>
                </div>
                <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold">
                  <Check size={18} />
                </div>
              </div>

              <div 
                onClick={() => setStatusFilter(statusFilter === 'pending' ? 'all' : 'pending')}
                className={`bg-white p-4 rounded-2xl border transition-all cursor-pointer flex items-center justify-between ${
                  statusFilter === 'pending' 
                    ? 'border-amber-400 ring-2 ring-amber-100 shadow-sm' 
                    : 'border-slate-200 shadow-xs hover:border-slate-300'
                }`}
                title="تصفية الحجوزات في انتظار التأكيد"
              >
                <div>
                  <p className="text-amber-600 text-[11px] font-bold">في انتظار التأكيد</p>
                  <h4 className="text-xl font-black text-amber-700 mt-0.5">
                    {bookings.filter(b => b.status === 'pending').length}
                  </h4>
                </div>
                <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center font-bold">
                  <Clock size={18} />
                </div>
              </div>

              <div 
                onClick={() => setStatusFilter(statusFilter === 'postponed' ? 'all' : 'postponed')}
                className={`bg-white p-4 rounded-2xl border transition-all cursor-pointer flex items-center justify-between ${
                  statusFilter === 'postponed' 
                    ? 'border-amber-400 ring-2 ring-amber-100 shadow-sm' 
                    : 'border-slate-200 shadow-xs hover:border-slate-300'
                }`}
                title="تصفية الحجوزات المؤجلة (موعد مفتوح)"
              >
                <div>
                  <p className="text-amber-700 text-[11px] font-bold">حجوزات مؤجلة</p>
                  <h4 className="text-xl font-black text-amber-800 mt-0.5">
                    {bookings.filter(b => b.status === 'postponed').length}
                  </h4>
                </div>
                <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center font-bold">
                  <Clock size={18} />
                </div>
              </div>

              <div 
                onClick={() => setStatusFilter(statusFilter === 'completed' ? 'all' : 'completed')}
                className={`bg-white p-4 rounded-2xl border transition-all cursor-pointer flex items-center justify-between ${
                  statusFilter === 'completed' 
                    ? 'border-blue-400 ring-2 ring-blue-100 shadow-sm' 
                    : 'border-slate-200 shadow-xs hover:border-slate-300'
                }`}
                title="تصفية الحجوزات المكتملة"
              >
                <div>
                  <p className="text-blue-600 text-[11px] font-bold">حجوزات مكتملة</p>
                  <h4 className="text-xl font-black text-blue-700 mt-0.5">
                    {bookings.filter(b => b.status === 'completed').length}
                  </h4>
                </div>
                <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center font-bold">
                  <ShoppingCart size={18} />
                </div>
              </div>

              <div 
                onClick={() => setStatusFilter(statusFilter === 'cancelled' ? 'all' : 'cancelled')}
                className={`bg-white p-4 rounded-2xl border transition-all cursor-pointer flex items-center justify-between ${
                  statusFilter === 'cancelled' 
                    ? 'border-rose-400 ring-2 ring-rose-100 shadow-sm' 
                    : 'border-slate-200 shadow-xs hover:border-slate-300'
                }`}
                title="تصفية الحجوزات الملغية"
              >
                <div>
                  <p className="text-rose-600 text-[11px] font-bold">حجوزات ملغية</p>
                  <h4 className="text-xl font-black text-rose-700 mt-0.5">
                    {bookings.filter(b => b.status === 'cancelled').length}
                  </h4>
                </div>
                <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center font-bold">
                  <XCircle size={18} />
                </div>
              </div>
            </div>
          )}

          {/* Table Filters & Search Bar (شريط التصفية والبحث قابل للطي والفرد) */}
          {isTopExpanded && (
            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3 animate-in fade-in slide-in-from-top-2 duration-150">
              <div className="flex flex-wrap items-center gap-2.5">
                {/* موعد الحجز: من وإلى */}
                <div className="flex items-center gap-1 bg-slate-50 px-2.5 py-1.5 rounded-xl border border-slate-200" title="تصفية بتاريخ موعد وتوقيت الحجز">
                  <CalendarIcon size={13} className="text-slate-400 shrink-0" />
                  <span className="text-[11px] font-bold text-slate-500">الموعد:</span>
                  <span className="text-[10px] text-slate-400 font-bold">من</span>
                  <input
                    type="date"
                    value={dateFrom}
                    onChange={e => setDateFrom(e.target.value)}
                    className="bg-transparent text-xs font-bold text-slate-800 outline-none"
                    title="تاريخ موعد الحجز من"
                  />
                  <span className="text-[10px] text-slate-400 font-bold">إلى</span>
                  <input
                    type="date"
                    value={dateTo}
                    onChange={e => setDateTo(e.target.value)}
                    className="bg-transparent text-xs font-bold text-slate-800 outline-none"
                    title="تاريخ موعد الحجز إلى"
                  />
                  {(dateFrom || dateTo) && (
                    <button
                      type="button"
                      onClick={() => { setDateFrom(''); setDateTo(''); }}
                      className="text-[10px] text-slate-400 hover:text-rose-600 font-bold px-1 cursor-pointer transition-colors"
                      title="مسح فلتر موعد الحجز"
                    >
                      ✕
                    </button>
                  )}
                </div>

                {/* تاريخ إنشاء وتسجيل الحجز: من وإلى */}
                <div className="flex items-center gap-1.5 bg-emerald-50/80 px-2.5 py-1.5 rounded-xl border border-emerald-200" title="تصفية الحجوزات بتاريخ ووقت تسجيلها وإنشائها في النظام">
                  <Clock size={13} className="text-emerald-700 shrink-0" />
                  <span className="text-[11px] font-black text-emerald-900">إنشاء الحجز:</span>
                  <span className="text-[10px] font-bold text-emerald-700">من</span>
                  <input
                    type="date"
                    value={createdDateFrom}
                    onChange={e => setCreatedDateFrom(e.target.value)}
                    className="bg-transparent text-xs font-bold text-emerald-950 outline-none"
                    title="تاريخ إنشاء الحجز من"
                  />
                  <span className="text-[10px] font-bold text-emerald-700">إلى</span>
                  <input
                    type="date"
                    value={createdDateTo}
                    onChange={e => setCreatedDateTo(e.target.value)}
                    className="bg-transparent text-xs font-bold text-emerald-950 outline-none"
                    title="تاريخ إنشاء الحجز إلى"
                  />
                  {(createdDateFrom || createdDateTo) && (
                    <button
                      type="button"
                      onClick={() => { setCreatedDateFrom(''); setCreatedDateTo(''); }}
                      className="text-[11px] font-black text-emerald-800 hover:text-rose-600 px-1 cursor-pointer transition-colors"
                      title="مسح فلتر تاريخ إنشاء الحجز"
                    >
                      ✕
                    </button>
                  )}
                </div>

                {(dateFrom || dateTo || createdDateFrom || createdDateTo || selectedArtist !== 'all' || selectedTech !== 'all' || statusFilter !== 'all') && (
                  <button
                    onClick={() => { setDateFrom(''); setDateTo(''); setCreatedDateFrom(''); setCreatedDateTo(''); setSelectedArtist('all'); setSelectedTech('all'); setStatusFilter('all'); }}
                    className="text-xs text-rose-600 hover:text-rose-800 font-bold px-2 py-1 cursor-pointer"
                  >
                    إلغاء التصفية
                  </button>
                )}

                {/* Status Filter */}
                <div className="flex items-center gap-1.5 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200">
                  <Filter size={14} className="text-slate-400" />
                  <select
                    value={statusFilter}
                    onChange={e => setStatusFilter(e.target.value)}
                    className="bg-transparent text-xs font-bold text-slate-700 outline-none cursor-pointer"
                  >
                    <option value="all">جميع الحالات</option>
                    <option value="confirmed">المؤكدة فقط</option>
                    <option value="pending">في انتظار التأكيد</option>
                    <option value="postponed">المؤجلة (موعد مفتوح)</option>
                    <option value="completed">المكتملة</option>
                    <option value="cancelled">الملغاة</option>
                  </select>
                </div>

                {/* Technician Filter */}
                <div className="flex items-center gap-1.5 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200">
                  <User size={14} className="text-slate-400" />
                  <select
                    value={selectedTech}
                    onChange={e => setSelectedTech(e.target.value)}
                    className="bg-transparent text-xs font-bold text-slate-700 outline-none cursor-pointer"
                  >
                    <option value="all">كل الموظفين والفنيين</option>
                    {employees.filter(e => e.isActive !== false).map(e => (
                      <option key={e.id} value={e.id}>{e.name} ({e.role})</option>
                    ))}
                  </select>
                </div>

                {/* Makeup Artist Filter (فلتر باسم الميكب ارتست) */}
                <div className="flex items-center gap-1.5 bg-pink-50/80 px-3 py-1.5 rounded-xl border border-pink-200">
                  <Sparkles size={14} className="text-pink-600 shrink-0" />
                  <select
                    value={selectedArtist}
                    onChange={e => setSelectedArtist(e.target.value)}
                    className="bg-transparent text-xs font-bold text-pink-950 outline-none cursor-pointer"
                    title="تصفية الحجوزات باسم الميكب ارتست"
                  >
                    <option value="all">كل الميكب ارتست</option>
                    <option value="all_artists">✨ جميع حجوزات الميكب ارتست</option>
                    <option value="no_artist">حجوزات الصالون فقط (بدون ارتست)</option>
                    {availableArtists.length > 0 && (
                      <optgroup label="الميكب ارتست المتاحين">
                        {availableArtists.map(artist => (
                          <option key={artist.id} value={artist.id}>💄 {artist.name}</option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </div>
              </div>

              {/* Clear filters & Search Input */}
              <div className="flex items-center gap-2 w-full sm:w-auto">
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={() => {
                      setDateFrom('');
                      setDateTo('');
                      setCreatedDateFrom('');
                      setCreatedDateTo('');
                      setSelectedArtist('all');
                      setSelectedTech('all');
                      setStatusFilter('all');
                      setSearchQuery('');
                    }}
                    className="text-xs text-rose-600 hover:text-rose-800 font-bold px-2 py-1.5 cursor-pointer flex items-center gap-1 hover:bg-rose-50 rounded-xl transition-colors shrink-0"
                    title="إلغاء كافة الفلاتر والبحث المطبق"
                  >
                    <RotateCcw size={13} />
                    <span>إلغاء التصفية ({activeFiltersCount})</span>
                  </button>
                )}

                <div className="relative w-full sm:w-72">
                  <Search size={15} className="absolute right-3 top-2.5 text-slate-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    placeholder="بحث بالعميل، الموبايل، الكود، أو تاريخ الإنشاء..."
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl pr-9 pl-7 py-1.5 text-xs font-bold focus:border-indigo-600 outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute left-2.5 top-2 text-slate-400 hover:text-slate-600 text-xs font-black cursor-pointer"
                      title="مسح البحث"
                    >
                      ✕
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Top Horizontal Pagination & Controls Bar (أعلى الجدول) */}
          <div className="bg-white p-3 sm:p-3.5 rounded-2xl shadow-xs border border-slate-200 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
            {/* Right side (RTL): Count summary, Page Size selector & Horizontal Table Scroll Buttons */}
            <div className="flex flex-wrap items-center gap-3 justify-between lg:justify-start">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-500">
                  عرض <span className="font-extrabold text-slate-900">{totalBookingsCount === 0 ? 0 : startIndex + 1} - {endIndex}</span> من أصل <span className="font-extrabold text-indigo-600">{totalBookingsCount}</span> حجز
                </span>
                <span className="bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-black px-2 py-0.5 rounded-full shadow-2xs">
                  صفحة {safeCurrentPage} من {totalPages}
                </span>
              </div>

              {/* Page size dropdown */}
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-600">
                <span className="text-[11px] text-slate-400">عدد الحجوزات:</span>
                <select
                  value={pageSize}
                  onChange={e => {
                    setPageSize(Number(e.target.value));
                    setCurrentPage(1);
                  }}
                  className="bg-slate-50 border border-slate-200 hover:border-slate-300 rounded-xl px-2.5 py-1 text-xs font-black text-slate-800 outline-none focus:border-indigo-600 cursor-pointer transition-colors"
                >
                  <option value={5}>5 لكل صفحة</option>
                  <option value={10}>10 لكل صفحة</option>
                  <option value={15}>15 لكل صفحة</option>
                  <option value={25}>25 لكل صفحة</option>
                  <option value={50}>50 لكل صفحة</option>
                  <option value={100}>100 لكل صفحة</option>
                </select>
              </div>

              {/* Quick search input when top filters are collapsed */}
              {!isTopExpanded && (
                <div className="relative w-full sm:w-60">
                  <Search size={14} className="absolute right-3 top-2 text-slate-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    placeholder="بحث سريع بالعميل، الموبايل..."
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl pr-8 pl-7 py-1 text-xs font-bold focus:border-indigo-600 outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute left-2.5 top-1 text-slate-400 hover:text-slate-600 text-xs font-black cursor-pointer"
                      title="مسح البحث"
                    >
                      ✕
                    </button>
                  )}
                </div>
              )}

              {/* أزرار التمرير والتنقل الأفقي لمحتوى وأعمدة الجدول */}
              <div className="flex items-center gap-1 bg-slate-50 p-1 rounded-2xl border border-slate-200" title="التنقل والتمرير الأفقي بين أعمدة الجدول">
                <button
                  type="button"
                  onClick={scrollTableRight}
                  className="px-2.5 py-1 rounded-xl bg-white hover:bg-indigo-50 hover:text-indigo-600 text-slate-700 text-xs font-bold border border-slate-200 shadow-2xs flex items-center gap-1 cursor-pointer transition-all active:scale-95"
                  title="تمرير محتوى الجدول لليمين"
                >
                  <ChevronRight size={14} className="text-indigo-600" />
                  <span>تمرير يمين</span>
                </button>
                <button
                  type="button"
                  onClick={scrollTableLeft}
                  className="px-2.5 py-1 rounded-xl bg-white hover:bg-indigo-50 hover:text-indigo-600 text-slate-700 text-xs font-bold border border-slate-200 shadow-2xs flex items-center gap-1 cursor-pointer transition-all active:scale-95"
                  title="تمرير محتوى الجدول لليسار"
                >
                  <span>تمرير يسار</span>
                  <ChevronLeft size={14} className="text-indigo-600" />
                </button>
              </div>
            </div>

            {/* Left side (RTL): Horizontal Pagination Buttons (أزرار التنقل الأفقي بين الصفحات - ظاهرة دائماً) */}
            <div className="flex items-center gap-1 justify-center lg:justify-end overflow-x-auto py-1">
              {/* First Page */}
              <button
                type="button"
                onClick={() => setCurrentPage(1)}
                disabled={safeCurrentPage === 1}
                className={`p-2 rounded-xl border flex items-center justify-center transition-all ${
                  safeCurrentPage === 1 
                    ? 'opacity-40 cursor-not-allowed border-slate-200 text-slate-400 bg-slate-50' 
                    : 'border-slate-200 text-slate-700 bg-white hover:bg-slate-100 hover:border-slate-300 cursor-pointer shadow-2xs'
                }`}
                title="الصفحة الأولى"
              >
                <ChevronsRight size={15} />
              </button>

              {/* Previous Page */}
              <button
                type="button"
                onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
                disabled={safeCurrentPage === 1}
                className={`px-3 py-1.5 rounded-xl border flex items-center gap-1 text-xs font-bold transition-all ${
                  safeCurrentPage === 1 
                    ? 'opacity-40 cursor-not-allowed border-slate-200 text-slate-400 bg-slate-50' 
                    : 'border-slate-200 text-slate-700 bg-white hover:bg-slate-100 hover:border-slate-300 cursor-pointer shadow-2xs'
                }`}
                title="الصفحة السابقة"
              >
                <ChevronRight size={15} />
                <span className="hidden sm:inline">السابق</span>
              </button>

              {/* Numbered Page Buttons */}
              <div className="flex items-center gap-1 px-1">
                {getPageNumbers().map((p, idx) => {
                  if (p === '...') {
                    return (
                      <span key={`dots-top-${idx}`} className="px-2 py-1 text-slate-400 font-bold text-xs select-none">
                        ...
                      </span>
                    );
                  }
                  const pageNum = p as number;
                  const isActive = pageNum === safeCurrentPage;
                  return (
                    <button
                      type="button"
                      key={`page-top-${pageNum}`}
                      onClick={() => setCurrentPage(pageNum)}
                      className={`min-w-[34px] h-[34px] rounded-xl text-xs font-black transition-all flex items-center justify-center ${
                        isActive
                          ? 'bg-indigo-600 text-white shadow-xs scale-105'
                          : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 hover:border-slate-300 cursor-pointer'
                      }`}
                    >
                      {pageNum}
                    </button>
                  );
                })}
              </div>

              {/* Next Page */}
              <button
                type="button"
                onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
                disabled={safeCurrentPage === totalPages}
                className={`px-3 py-1.5 rounded-xl border flex items-center gap-1 text-xs font-bold transition-all ${
                  safeCurrentPage === totalPages 
                    ? 'opacity-40 cursor-not-allowed border-slate-200 text-slate-400 bg-slate-50' 
                    : 'border-slate-200 text-slate-700 bg-white hover:bg-slate-100 hover:border-slate-300 cursor-pointer shadow-2xs'
                }`}
                title="الصفحة التالية"
              >
                <span className="hidden sm:inline">التالي</span>
                <ChevronLeft size={15} />
              </button>

              {/* Last Page */}
              <button
                type="button"
                onClick={() => setCurrentPage(totalPages)}
                disabled={safeCurrentPage === totalPages}
                className={`p-2 rounded-xl border flex items-center justify-center transition-all ${
                  safeCurrentPage === totalPages 
                    ? 'opacity-40 cursor-not-allowed border-slate-200 text-slate-400 bg-slate-50' 
                    : 'border-slate-200 text-slate-700 bg-white hover:bg-slate-100 hover:border-slate-300 cursor-pointer shadow-2xs'
                }`}
                title="الصفحة الأخيرة"
              >
                <ChevronsLeft size={15} />
              </button>
            </div>
          </div>

          {/* Bookings Directory Table */}
          <div className="bg-white rounded-3xl shadow-xs border border-slate-200 overflow-hidden">
            <div ref={tableScrollRef} className="overflow-x-auto scroll-smooth">
              <table className="w-full text-right text-xs border-collapse">
                <thead className="bg-slate-50/90 text-slate-700 font-bold border-b border-slate-200">
                  <tr className="divide-x divide-x-reverse divide-slate-100">
                    <th className="py-3.5 px-3 text-center whitespace-nowrap font-black text-slate-700 text-xs">الدور / الرمز</th>
                    <th className="py-3.5 px-3 text-right whitespace-nowrap font-black text-slate-700 text-xs max-w-[180px]">العميل</th>
                    <th className="py-3.5 px-3.5 text-right whitespace-nowrap font-black text-slate-700 text-xs">الموبايل</th>
                    <th className="py-3.5 px-4 text-right whitespace-nowrap font-black text-slate-700 text-xs">الخدمات المحجوزة</th>
                    <th className="py-3.5 px-3.5 text-right whitespace-nowrap font-black text-slate-700 text-xs">الموظف / الفني</th>
                    <th className="py-3.5 px-4 text-right whitespace-nowrap font-black text-slate-700 text-xs">تاريخ ووقت الموعد</th>
                    <th className="py-3.5 px-4 text-right whitespace-nowrap font-black text-slate-700 text-xs">سجل الإنشاء والتعديل</th>
                    <th className="py-3.5 px-4 text-center whitespace-nowrap font-black text-slate-700 text-xs">الإجمالي والمالية</th>
                    <th className="py-3.5 px-3 text-center whitespace-nowrap font-black text-slate-700 text-xs">الحالة</th>
                    <th className="py-3.5 px-4 text-center whitespace-nowrap font-black text-slate-700 text-xs">إجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginatedBookings.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="p-12 text-center text-slate-400 font-bold">
                        لا توجد أي حجوزات تطابق البحث في هذه الفترة
                      </td>
                    </tr>
                  ) : (
                    paginatedBookings.map(b => {
                      const badge = getStatusBadge(b.status);
                      return (
                        <tr key={b.id} className="hover:bg-indigo-50/20 transition-all border-b border-slate-100">
                          {/* 1. Queue Number & Code */}
                          <td className="py-3.5 px-3 text-center whitespace-nowrap align-middle">
                            {b.queueNumber ? (
                              <span className="inline-flex items-center justify-center font-mono font-black text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-lg text-xs shadow-2xs">
                                B-{b.queueNumber}
                              </span>
                            ) : (
                              <span className="text-slate-300 font-mono text-xs">-</span>
                            )}
                            <span className="block text-[10px] font-mono text-slate-400 mt-1" title="كود الحجز">
                              {b.bookingCode || `#${b.id.slice(0, 8)}`}
                            </span>
                          </td>

                          {/* 2. Client Details & Badges */}
                          <td className="py-3.5 px-3 align-middle max-w-[190px]">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-extrabold text-slate-900 text-xs">{b.clientName}</span>
                              {b.artistName && (
                                <span className="bg-pink-50 text-pink-700 border border-pink-200 text-[10px] font-black px-1.5 py-0.5 rounded-md shadow-2xs inline-flex items-center gap-1 shrink-0" title={`حجز ميكب ارتست: ${b.artistName}`}>
                                  <Sparkles size={10} className="text-pink-600" />
                                  <span>{b.artistName}</span>
                                </span>
                              )}
                              {b.source === 'online' && (
                                <span className="bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-black px-1.5 py-0.5 rounded-md shadow-2xs inline-flex items-center gap-1 shrink-0">
                                  <Globe size={10} className="text-emerald-700" />
                                  <span>أونلاين</span>
                                </span>
                              )}
                              {b.location && (
                                <span className="bg-slate-100 text-slate-700 border border-slate-200 text-[10px] font-bold px-1.5 py-0.5 rounded-md inline-flex items-center gap-0.5 shrink-0" title="مكان الحجز">
                                  <MapPin size={10} className="text-indigo-600" />
                                  <span>{b.location}</span>
                                </span>
                              )}
                            </div>
                            {b.internalNotes && (
                              <div 
                                className="mt-1.5 text-[10px] text-amber-900 bg-amber-50/90 border border-amber-200/90 px-2 py-1 rounded-lg flex items-start gap-1 max-w-[180px] leading-relaxed break-words whitespace-normal shadow-2xs cursor-help" 
                                title={`ملاحظة داخلية خاصة بالإدارة: ${b.internalNotes}`}
                              >
                                <Lock size={10} className="text-amber-700 shrink-0 mt-0.5" />
                                <div className="flex-1 min-w-0">
                                  <span className="font-black text-amber-800 ml-1">ملاحظة:</span>
                                  <span className="font-medium">{b.internalNotes}</span>
                                </div>
                              </div>
                            )}
                            {b.notes && (
                              <div 
                                className="mt-1 text-[10px] text-slate-600 bg-slate-50 border border-slate-200 px-2 py-1 rounded-lg flex items-start gap-1 max-w-[180px] leading-relaxed break-words whitespace-normal shadow-2xs cursor-help" 
                                title={`ملاحظة العميل: ${b.notes}`}
                              >
                                <span className="font-bold text-slate-700 shrink-0">ملاحظة:</span>
                                <span className="flex-1 min-w-0">{b.notes}</span>
                              </div>
                            )}
                          </td>

                          {/* 3. Phone */}
                          <td className="py-3.5 px-3.5 whitespace-nowrap align-middle">
                            <div className="inline-flex items-center gap-1.5 font-mono text-slate-700 text-xs bg-slate-50 border border-slate-200/80 px-2 py-1 rounded-xl">
                              <span dir="ltr" className="font-bold">{b.phone || '-'}</span>
                              {b.phone && (
                                <div className="relative inline-flex items-center">
                                  <button
                                    type="button"
                                    onClick={(e) => handleCopyPhone(b.phone, b.id, e)}
                                    className="p-1 rounded-md text-slate-400 hover:text-indigo-600 hover:bg-white transition-colors cursor-pointer"
                                    title="نسخ رقم الموبايل"
                                  >
                                    {copiedPhoneId === b.id ? (
                                      <Check size={12} className="text-emerald-600 stroke-[2.5]" />
                                    ) : (
                                      <Copy size={12} />
                                    )}
                                  </button>
                                  {copiedPhoneId === b.id && (
                                    <span className="absolute -top-7 left-1/2 -translate-x-1/2 bg-slate-900 text-white text-[10px] font-bold px-1.5 py-0.5 rounded shadow-sm whitespace-nowrap z-20 animate-in fade-in zoom-in-95">
                                      تم النسخ
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          </td>

                          {/* 4. Booked Services */}
                          <td className="py-3.5 px-4 align-middle">
                            {b.services?.length > 0 ? (
                              <div className="flex flex-wrap items-center gap-1 max-w-xs">
                                {b.services.map((s, idx) => (
                                  <span 
                                    key={idx}
                                    className="inline-flex items-center gap-1 bg-slate-100/90 text-slate-800 border border-slate-200 px-2 py-0.5 rounded-lg text-[11px] font-bold"
                                  >
                                    <span>{s.serviceName}</span>
                                    {s.quantity && s.quantity > 1 && (
                                      <span className="text-indigo-700 bg-indigo-50 font-black px-1 rounded text-[10px]">
                                        ×{s.quantity}
                                      </span>
                                    )}
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <span className="text-slate-400 font-bold">-</span>
                            )}
                          </td>

                          {/* 5. Technician */}
                          <td className="py-3.5 px-3.5 whitespace-nowrap align-middle">
                            {(() => {
                              const techs = Array.from(new Set(b.services?.map(s => s.technicianName).filter(Boolean)));
                              if (techs.length === 0) return <span className="text-slate-400 font-bold">-</span>;
                              return (
                                <div className="flex flex-col gap-0.5">
                                  {techs.map((t, idx) => (
                                    <span key={idx} className="text-slate-700 font-bold text-xs flex items-center gap-1">
                                      <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 shrink-0"></span>
                                      <span>{t}</span>
                                    </span>
                                  ))}
                                </div>
                              );
                            })()}
                          </td>

                          {/* 6. Date and Time */}
                          <td className="py-3.5 px-4 whitespace-nowrap align-middle">
                            <div className="inline-flex flex-col gap-1">
                              <div className="inline-flex items-center gap-1.5 bg-indigo-50/80 text-indigo-900 border border-indigo-100 px-2 py-0.5 rounded-lg font-mono font-black text-xs shadow-2xs">
                                <Clock size={11} className="text-indigo-600 shrink-0" />
                                <span dir="ltr">{b.time}</span>
                              </div>
                              <div className="flex items-center gap-1 text-[11px] font-bold text-slate-500" dir="ltr">
                                <CalendarIcon size={11} className="text-slate-400 shrink-0" />
                                <span>{b.date?.split('T')[0] || b.date}</span>
                              </div>
                            </div>
                          </td>

                          {/* 7. Audit Trail */}
                          <td className="py-3.5 px-4 whitespace-nowrap align-middle text-[11px]">
                            <div className="space-y-1">
                              <div className="flex items-center gap-1 text-slate-700">
                                <span className="text-[9px] font-black text-emerald-800 bg-emerald-50 border border-emerald-200 px-1.5 py-0.2 rounded">أنشأه</span>
                                <span className="font-bold text-slate-900 text-xs">{b.createdByName || (b as any).created_by_name || b.createdBy || 'غير محدد'}</span>
                              </div>
                              <div className="text-[10px] text-slate-400 font-mono" dir="ltr">
                                {formatDateTime(b.createdAt || (b as any).created_at)}
                              </div>
                              {(b.updatedByName || (b as any).updated_by_name || b.updatedAt || (b as any).updated_at) && (
                                <div className="pt-1 border-t border-slate-100">
                                  <div className="flex items-center gap-1 text-slate-600">
                                    <span className="text-[9px] font-black text-indigo-800 bg-indigo-50 border border-indigo-200 px-1.5 py-0.2 rounded">عدّله</span>
                                    <span className="font-bold text-slate-800">{b.updatedByName || (b as any).updated_by_name || 'مستخدم'}</span>
                                  </div>
                                  {(b.updatedAt || (b as any).updated_at) && (
                                    <div className="text-[9px] text-slate-400 font-mono mt-0.5" dir="ltr">
                                      {formatDateTime(b.updatedAt || (b as any).updated_at)}
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          </td>

                          {/* 8. Financials / Total */}
                          <td className="py-3.5 px-4 text-center whitespace-nowrap align-middle">
                            <div className="font-mono font-black text-slate-900 text-xs">
                              {b.totalAmount} {settings.currency}
                            </div>
                            {(() => {
                              const totals = calculateBookingTotals(b);
                              return totals.totalDiscounts > 0 ? (
                                <div className="text-[10px] text-rose-500 font-bold mt-0.5">
                                  خصم: -{totals.totalDiscounts.toFixed(2)}
                                </div>
                              ) : null;
                            })()}
                            {getBookingTotalAdvances(b) > 0 && (
                              (b.artistId || b.artistName || b.depositStatus) && b.depositStatus !== 'salon_received' ? (
                                <div className="mt-1 flex flex-col items-center gap-1">
                                  <span className="bg-amber-50 text-amber-800 border border-amber-200 px-1.5 py-0.5 rounded-md text-[10px] font-bold" title="العربون في عهدة الميكب ارتست ولم يتم اعتماده في خزينة الصالون بعد">
                                    عربون بالعهدة: {getBookingTotalAdvances(b)}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setConfirmDepositTarget(b);
                                      setSelectedDepositTreasury(availableTreasuries[0]?.id || 'cash');
                                    }}
                                    className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-2 py-0.5 rounded text-[10px] flex items-center gap-1 shadow-xs cursor-pointer transition-colors"
                                    title="تأكيد استلام العربون في خزينة الصالون"
                                  >
                                    <Check size={11} />
                                    <span>تأكيد استلام</span>
                                  </button>
                                </div>
                              ) : (
                                <div className="mt-1 inline-flex items-center gap-1 bg-emerald-50 text-emerald-700 border border-emerald-200 px-1.5 py-0.5 rounded-md text-[10px] font-bold">
                                  <span>عربون: {getBookingTotalAdvances(b)}</span>
                                  <span className="text-slate-400">|</span>
                                  <span>متبقي: {Math.max(0, b.totalAmount - getBookingTotalAdvances(b))}</span>
                                </div>
                              )
                            )}
                          </td>

                          {/* 9. Status */}
                          <td className="py-3.5 px-3 text-center whitespace-nowrap align-middle">
                            <select
                              value={b.status}
                              onChange={e => handleQuickStatusChange(b, e.target.value)}
                              className={`px-2.5 py-1 rounded-xl text-[10px] font-black border outline-none cursor-pointer transition-all shadow-2xs ${badge.bg}`}
                              title="تغيير حالة الحجز مباشرة (مؤجل، مؤكد، انتظار، مكتمل، ملغي)"
                            >
                              <option value="confirmed" className="bg-white text-slate-800 font-bold">مؤكد</option>
                              <option value="pending" className="bg-white text-slate-800 font-bold">قيد الانتظار</option>
                              <option value="postponed" className="bg-white text-slate-800 font-bold">مؤجل (موعد مفتوح)</option>
                              <option value="completed" className="bg-white text-slate-800 font-bold">مكتمل</option>
                              <option value="cancelled" className="bg-white text-slate-800 font-bold">ملغي</option>
                            </select>
                          </td>

                          {/* 10. Actions Toolbar */}
                          <td className="py-3.5 px-4 whitespace-nowrap align-middle">
                            <div className="flex items-center justify-center gap-1.5">
                              {/* Primary POS Button */}
                              {b.status !== 'completed' && b.status !== 'cancelled' && (
                                <button
                                  onClick={() => onToPOS({
                                    ...b,
                                    advancePayments: getBookingAdvances(b)
                                  })}
                                  className="bg-indigo-600 hover:bg-indigo-700 text-white px-2.5 py-1 rounded-xl text-[11px] font-black flex items-center gap-1 shadow-xs cursor-pointer transition-all active:scale-95 shrink-0"
                                  title="تحويل مباشر لنقطة البيع POS"
                                >
                                  <ShoppingCart size={13} />
                                  <span>كاشير</span>
                                </button>
                              )}

                              {/* Secondary Action Buttons Toolbar */}
                              <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-xl border border-slate-200/80 gap-0.5">
                                {/* View Details */}
                                <button
                                  type="button"
                                  onClick={() => setSelectedBookingDetails(b)}
                                  className="w-7 h-7 flex items-center justify-center rounded-lg text-slate-600 hover:text-indigo-700 hover:bg-white transition-colors cursor-pointer"
                                  title="عرض تفاصيل الحجز"
                                >
                                  <Eye size={13} />
                                </button>

                                {/* Edit Booking */}
                                {canEditBooking && (
                                  <button
                                    type="button"
                                    onClick={() => handleEdit(b)}
                                    className="w-7 h-7 flex items-center justify-center rounded-lg text-slate-600 hover:text-slate-900 hover:bg-white transition-colors cursor-pointer"
                                    title="تعديل الحجز وبياناته"
                                  >
                                    <Edit2 size={13} />
                                  </button>
                                )}

                                {/* Postpone / Reschedule */}
                                {b.status === 'postponed' ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setRescheduleBookingTarget(b);
                                      setRescheduleDate(defaultBookingDate);
                                      setRescheduleTime(b.time || '10:00');
                                    }}
                                    className="px-2 h-7 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-black flex items-center gap-1 transition-colors cursor-pointer"
                                    title="تحديد موعد جديد للحجز وتأكيده"
                                  >
                                    <CalendarIcon size={11} />
                                    <span>تحديد موعد</span>
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => handlePostponeBooking(b)}
                                    className="w-7 h-7 flex items-center justify-center rounded-lg text-amber-600 hover:text-amber-700 hover:bg-white transition-colors cursor-pointer"
                                    title="تأجيل الحجز لموعد مفتوح"
                                  >
                                    <Clock size={13} />
                                  </button>
                                )}

                                {/* Print Booking */}
                                <button
                                  type="button"
                                  onClick={() => printBooking(b)}
                                  className="w-7 h-7 flex items-center justify-center rounded-lg text-slate-600 hover:text-slate-900 hover:bg-white transition-colors cursor-pointer"
                                  title="طباعة إشعار الحجز"
                                >
                                  <Printer size={13} />
                                </button>

                                {/* WhatsApp Chat */}
                                {(() => {
                                  const waUrl = getWhatsAppUrl(b.phone);
                                  return waUrl ? (
                                    <a
                                      href={waUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="w-7 h-7 flex items-center justify-center rounded-lg text-emerald-600 hover:text-emerald-700 hover:bg-white transition-colors cursor-pointer"
                                      title={`فتح محادثة واتساب مع العميل (${b.clientName})`}
                                    >
                                      <MessageCircle size={13} />
                                    </a>
                                  ) : (
                                    <span
                                      className="w-7 h-7 flex items-center justify-center rounded-lg text-slate-300 opacity-50 cursor-not-allowed"
                                      title="لا يوجد رقم هاتف للعميل"
                                    >
                                      <MessageCircle size={13} />
                                    </span>
                                  );
                                })()}

                                {/* Cancel Booking */}
                                {b.status !== 'completed' && b.status !== 'cancelled' && (
                                  <button
                                    type="button"
                                    onClick={() => cancelBooking(b.id)}
                                    className="w-7 h-7 flex items-center justify-center rounded-lg text-rose-500 hover:text-rose-700 hover:bg-white transition-colors cursor-pointer"
                                    title="إلغاء الحجز"
                                  >
                                    <XCircle size={13} />
                                  </button>
                                )}

                                {/* Delete Booking */}
                                {canDeleteBooking && (
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteBooking(b.id)}
                                    className="w-7 h-7 flex items-center justify-center rounded-lg text-rose-500 hover:text-rose-700 hover:bg-white transition-colors cursor-pointer"
                                    title="حذف الحجز نهائياً من قاعدة البيانات"
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Bottom Horizontal Pagination Bar */}
            {totalPages > 1 && (
              <div className="bg-slate-50 border-t border-slate-200 p-3 sm:p-4 flex flex-col sm:flex-row items-center justify-between gap-3">
                <span className="text-xs font-bold text-slate-500">
                  عرض {totalBookingsCount === 0 ? 0 : startIndex + 1} - {endIndex} من أصل {totalBookingsCount} حجز
                </span>
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => setCurrentPage(1)}
                    disabled={safeCurrentPage === 1}
                    className={`p-1.5 rounded-xl border transition-all ${
                      safeCurrentPage === 1 ? 'opacity-40 cursor-not-allowed text-slate-400 border-slate-200' : 'bg-white text-slate-700 hover:bg-slate-100 border-slate-200 cursor-pointer shadow-2xs'
                    }`}
                    title="الصفحة الأولى"
                  >
                    <ChevronsRight size={14} />
                  </button>
                  <button
                    onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
                    disabled={safeCurrentPage === 1}
                    className={`px-2.5 py-1 rounded-xl border text-xs font-bold transition-all flex items-center gap-1 ${
                      safeCurrentPage === 1 ? 'opacity-40 cursor-not-allowed text-slate-400 border-slate-200' : 'bg-white text-slate-700 hover:bg-slate-100 border-slate-200 cursor-pointer shadow-2xs'
                    }`}
                  >
                    <ChevronRight size={14} />
                    <span>السابق</span>
                  </button>
                  <span className="text-xs font-black text-indigo-700 bg-indigo-50 border border-indigo-200 px-3 py-1 rounded-xl">
                    {safeCurrentPage} / {totalPages}
                  </span>
                  <button
                    onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
                    disabled={safeCurrentPage === totalPages}
                    className={`px-2.5 py-1 rounded-xl border text-xs font-bold transition-all flex items-center gap-1 ${
                      safeCurrentPage === totalPages ? 'opacity-40 cursor-not-allowed text-slate-400 border-slate-200' : 'bg-white text-slate-700 hover:bg-slate-100 border-slate-200 cursor-pointer shadow-2xs'
                    }`}
                  >
                    <span>التالي</span>
                    <ChevronLeft size={14} />
                  </button>
                  <button
                    onClick={() => setCurrentPage(totalPages)}
                    disabled={safeCurrentPage === totalPages}
                    className={`p-1.5 rounded-xl border transition-all ${
                      safeCurrentPage === totalPages ? 'opacity-40 cursor-not-allowed text-slate-400 border-slate-200' : 'bg-white text-slate-700 hover:bg-slate-100 border-slate-200 cursor-pointer shadow-2xs'
                    }`}
                    title="الصفحة الأخيرة"
                  >
                    <ChevronsLeft size={14} />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 2: GOOGLE CALENDAR VIEW (الأسبوع، اليوم، الشهر) */}
      {/* ========================================================================= */}
      {activeMainTab === 'calendar' && (
        <div className="space-y-5 animate-in fade-in duration-200">
          
          {/* Top Google Calendar Navigation Bar */}
          <div className="bg-white p-4 rounded-3xl border border-slate-200 shadow-sm flex flex-col md:flex-row justify-between items-stretch md:items-center gap-4">
            
            {/* Left: Date Nav Buttons */}
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <button
                  onClick={handleToday}
                  className="bg-slate-100 hover:bg-slate-200 text-slate-800 px-3.5 py-2 rounded-xl text-xs font-black transition-all cursor-pointer border border-slate-200"
                >
                  اليوم
                </button>

                <div className="flex items-center bg-slate-100 rounded-xl p-0.5 border border-slate-200">
                  <button
                    onClick={handlePrev}
                    className="w-8 h-8 rounded-lg hover:bg-white flex items-center justify-center text-slate-700 transition-colors cursor-pointer"
                    title="السابق"
                  >
                    <ChevronRight size={18} />
                  </button>
                  <button
                    onClick={handleNext}
                    className="w-8 h-8 rounded-lg hover:bg-white flex items-center justify-center text-slate-700 transition-colors cursor-pointer"
                    title="التالي"
                  >
                    <ChevronLeft size={18} />
                  </button>
                </div>

                <h2 className="text-base sm:text-lg font-black text-slate-900 mr-2 font-mono">
                  {headerTitle}
                </h2>
              </div>
            </div>

            {/* Right: View Mode Toggle */}
            <div className="flex flex-wrap items-center gap-2.5">
              {/* View Mode Buttons */}
              <div className="flex bg-slate-100 p-1 rounded-2xl border border-slate-200">
                <button
                  onClick={() => setActiveView('day')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    activeView === 'day' ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  يوم
                </button>
                <button
                  onClick={() => setActiveView('week')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    activeView === 'week' ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  أسبوع
                </button>
                <button
                  onClick={() => setActiveView('month')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    activeView === 'month' ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  شهر
                </button>
              </div>
            </div>
          </div>

          {/* Filter Bar (Technician, Status, Search) */}
          <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              {/* Technician Filter */}
              <div className="flex items-center gap-1.5 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200">
                <User size={14} className="text-slate-400" />
                <select
                  value={selectedTech}
                  onChange={e => setSelectedTech(e.target.value)}
                  className="bg-transparent text-xs font-bold text-slate-700 outline-none cursor-pointer"
                >
                  <option value="all">كل الموظفين والفنيين</option>
                  {employees.filter(e => e.isActive !== false).map(e => (
                    <option key={e.id} value={e.id}>{e.name} ({e.role})</option>
                  ))}
                </select>
              </div>

              {/* Status Filter */}
              <div className="flex items-center gap-1.5 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200">
                <Filter size={14} className="text-slate-400" />
                <select
                  value={statusFilter}
                  onChange={e => setStatusFilter(e.target.value)}
                  className="bg-transparent text-xs font-bold text-slate-700 outline-none cursor-pointer"
                >
                  <option value="all">جميع الحالات</option>
                  <option value="confirmed">المؤكدة فقط</option>
                  <option value="pending">في انتظار التأكيد</option>
                  <option value="postponed">المؤجلة (موعد مفتوح)</option>
                  <option value="completed">المكتملة</option>
                  <option value="cancelled">الملغاة</option>
                </select>
              </div>

              {/* Makeup Artist Filter (فلتر باسم الميكب ارتست) */}
              <div className="flex items-center gap-1.5 bg-pink-50/80 px-3 py-1.5 rounded-xl border border-pink-200">
                <Sparkles size={14} className="text-pink-600 shrink-0" />
                <select
                  value={selectedArtist}
                  onChange={e => setSelectedArtist(e.target.value)}
                  className="bg-transparent text-xs font-bold text-pink-950 outline-none cursor-pointer"
                  title="تصفية الحجوزات باسم الميكب ارتست"
                >
                  <option value="all">كل الميكب ارتست</option>
                  <option value="all_artists">✨ جميع حجوزات الميكب ارتست</option>
                  <option value="no_artist">حجوزات الصالون فقط (بدون ارتست)</option>
                  {availableArtists.length > 0 && (
                    <optgroup label="الميكب ارتست المتاحين">
                      {availableArtists.map(artist => (
                        <option key={artist.id} value={artist.id}>💄 {artist.name}</option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </div>
            </div>

            {/* Search Input */}
            <div className="relative w-full sm:w-64">
              <Search size={15} className="absolute right-3 top-2.5 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="بحث باسم العميل أو الموبايل أو الخدمة..."
                className="w-full bg-slate-50 border border-slate-200 rounded-xl pr-9 pl-3 py-1.5 text-xs font-bold focus:border-indigo-600 outline-none"
              />
            </div>
          </div>

          {/* 1. WEEK VIEW (Google Calendar Standard 7 Days Grid) */}
          {activeView === 'week' && (
            <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden flex flex-col">
              {/* Days Header */}
              <div className="grid grid-cols-8 bg-slate-50 border-b border-slate-200 text-center text-xs font-bold text-slate-700 sticky top-0 z-10">
                <div className="p-3 border-l border-slate-200 text-slate-400 flex items-center justify-center font-mono">
                  <Clock size={15} />
                </div>
                {getWeekDays(currentDate).map((day, idx) => {
                  const isToday = formatDateToYMD(day) === salonTodayStr;
                  return (
                    <div 
                      key={idx} 
                      className={`p-3 border-l last:border-l-0 border-slate-200 ${
                        isToday ? 'bg-indigo-50/80 text-indigo-900 font-black' : ''
                      }`}
                    >
                      <div className="text-[11px] text-slate-500">{arabicDayNames[day.getDay()]}</div>
                      <div className={`text-base font-mono mt-0.5 inline-block px-2 py-0.5 rounded-lg ${
                        isToday ? 'bg-indigo-600 text-white' : 'text-slate-800'
                      }`}>
                        {day.getDate()}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Time Slots Grid */}
              <div className="divide-y divide-slate-100 max-h-[620px] overflow-y-auto">
                {timeSlots.map(timeSlot => (
                  <div key={timeSlot} className="grid grid-cols-8 min-h-[85px] group">
                    {/* Time Column */}
                    <div className="p-2 border-l border-slate-200 bg-slate-50/60 text-slate-400 font-mono text-[11px] flex items-start justify-center pt-2 select-none">
                      {timeSlot}
                    </div>

                    {/* 7 Days Columns */}
                    {getWeekDays(currentDate).map((day, dayIdx) => {
                      const dateStr = formatDateToYMD(day);
                      const isToday = dateStr === salonTodayStr;
                      const key = `${dateStr}_${timeSlot}`;
                      const slotBookings = bookingsByDateAndSlot.get(key) || [];

                      return (
                        <div
                          key={dayIdx}
                          className={`p-1.5 border-l last:border-l-0 border-slate-100 transition-colors relative flex flex-col gap-1.5 ${
                            isToday ? 'bg-indigo-50/20' : 'hover:bg-slate-50/80'
                          }`}
                        >
                          {slotBookings.length > 0 ? (
                            slotBookings.map(b => {
                              const badge = getStatusBadge(b.status);
                              return (
                                <div
                                  key={b.id}
                                  onClick={() => setSelectedBookingDetails(b)}
                                  className={`p-2 rounded-xl border text-xs shadow-xs cursor-pointer hover:shadow-md transition-all ${badge.bg}`}
                                >
                                  <div className="flex justify-between items-start gap-1">
                                    <div className="flex items-center gap-1 min-w-0">
                                      <span className="font-black text-slate-900 truncate">{b.clientName}</span>
                                      {b.artistName && (
                                        <span className="text-[9px] font-black text-pink-700 bg-pink-100/90 rounded px-1 py-0.2 shrink-0" title={`ميكب ارتست: ${b.artistName}`}>
                                          💄 {b.artistName}
                                        </span>
                                      )}
                                      {b.internalNotes && (
                                        <Lock size={10} className="text-amber-700 shrink-0" title={`ملاحظة داخلية: ${b.internalNotes}`} />
                                      )}
                                    </div>
                                    <span className={`w-2 h-2 rounded-full mt-1 shrink-0 ${badge.dot}`} />
                                  </div>
                                  <div className="text-[10px] text-slate-600 truncate mt-0.5">
                                    {b.services?.map(s => s.serviceName).join(', ') || 'موعد عام'}
                                  </div>
                                  <div className="flex justify-between items-center text-[10px] font-mono mt-1 text-slate-500">
                                    <span>{b.time}</span>
                                    <span className="font-bold text-slate-700">{b.totalAmount} {settings.currency}</span>
                                  </div>
                                  {getBookingTotalAdvances(b) > 0 && (
                                    <div className="mt-1 text-[9px] font-bold text-emerald-700 bg-emerald-100/70 rounded px-1 py-0.5 flex justify-between">
                                      <span>عربون: {getBookingTotalAdvances(b)}</span>
                                      <span>متبقي: {Math.max(0, b.totalAmount - getBookingTotalAdvances(b))}</span>
                                    </div>
                                  )}
                                </div>
                              );
                            })
                          ) : (
                            <button
                              onClick={() => handleEmptySlotClick(dateStr, timeSlot, selectedTech)}
                              className="w-full h-full min-h-[60px] rounded-xl border border-dashed border-transparent hover:border-indigo-300 hover:bg-indigo-50/30 text-indigo-600 opacity-0 group-hover:opacity-100 transition-all flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold cursor-pointer"
                            >
                              <Plus size={14} />
                              <span>حجز فارغ</span>
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 2. DAY VIEW (Detailed Columns by Technician) */}
          {activeView === 'day' && (
            <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden flex flex-col">
              {/* Technicians Header */}
              <div className="grid grid-cols-1 md:grid-cols-4 lg:grid-cols-6 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-700 sticky top-0 z-10">
                <div className="p-3 border-l border-slate-200 text-slate-400 font-mono text-center flex items-center justify-center">
                  <Clock size={15} />
                </div>
                {employees.filter(e => e.isActive !== false && (selectedTech === 'all' || e.id === selectedTech)).map(emp => (
                  <div key={emp.id} className="p-3 border-l last:border-l-0 border-slate-200 text-center">
                    <div className="font-black text-slate-900 text-sm">{emp.name}</div>
                    <div className="text-[10px] text-slate-500 font-mono">{emp.role}</div>
                  </div>
                ))}
              </div>

              {/* Time Slots Grid */}
              <div className="divide-y divide-slate-100 max-h-[620px] overflow-y-auto">
                {timeSlots.map(timeSlot => {
                  const activeTechs = employees.filter(e => e.isActive !== false && (selectedTech === 'all' || e.id === selectedTech));

                  return (
                    <div key={timeSlot} className="grid grid-cols-1 md:grid-cols-4 lg:grid-cols-6 min-h-[90px] group">
                      {/* Time Column */}
                      <div className="p-2 border-l border-slate-200 bg-slate-50/60 text-slate-400 font-mono text-xs flex items-start justify-center pt-2 select-none">
                        {timeSlot}
                      </div>

                      {/* Technicians Columns */}
                      {activeTechs.map(emp => {
                        const dateStr = formatDateToYMD(currentDate);
                        const empBookings = calendarFilteredBookings.filter(b => 
                          (b.date?.split('T')[0] || b.date) === dateStr &&
                          normalizeTimeTo24HourSlot(b.time) === timeSlot &&
                          (b.employeeId === emp.id || b.barberId === emp.id || b.services?.some(s => s.technicianId === emp.id || s.employeeId === emp.id))
                        );

                        return (
                          <div
                            key={emp.id}
                            className="p-1.5 border-l last:border-l-0 border-slate-100 hover:bg-slate-50/80 transition-colors relative flex flex-col gap-1.5"
                          >
                            {empBookings.length > 0 ? (
                              empBookings.map(b => {
                                const badge = getStatusBadge(b.status);
                                return (
                                  <div
                                    key={b.id}
                                    onClick={() => setSelectedBookingDetails(b)}
                                    className={`p-2.5 rounded-2xl border shadow-xs cursor-pointer hover:shadow-md transition-all ${badge.bg}`}
                                  >
                                    <div className="flex justify-between items-start">
                                      <div className="flex items-center gap-1 min-w-0">
                                        <h4 className="font-black text-slate-900 text-xs truncate">{b.clientName}</h4>
                                        {b.artistName && (
                                          <span className="text-[9px] font-black text-pink-700 bg-pink-100/90 rounded px-1.5 py-0.2 shrink-0" title={`ميكب ارتست: ${b.artistName}`}>
                                            💄 {b.artistName}
                                          </span>
                                        )}
                                        {b.internalNotes && (
                                          <Lock size={10} className="text-amber-700 shrink-0" title={`ملاحظة داخلية: ${b.internalNotes}`} />
                                        )}
                                      </div>
                                      <span className={`w-2 h-2 rounded-full mt-1 ${badge.dot}`} />
                                    </div>
                                    <div className="text-[11px] text-slate-600 font-mono mt-0.5">{b.phone}</div>
                                    <div className="text-[11px] font-bold text-slate-700 mt-1">
                                      {b.services?.map(s => s.serviceName).join(' + ')}
                                    </div>
                                    <div className="flex justify-between items-center text-[10px] font-mono text-slate-500 mt-1.5 pt-1 border-t border-slate-200/50">
                                      <span>{b.time}</span>
                                      <span className="font-black text-slate-800">{b.totalAmount} {settings.currency}</span>
                                    </div>
                                    {getBookingTotalAdvances(b) > 0 && (
                                      <div className="mt-1 text-[9px] font-bold text-emerald-700 bg-emerald-100/70 rounded px-1.5 py-0.5 flex justify-between">
                                        <span>عربون: {getBookingTotalAdvances(b)}</span>
                                        <span>متبقي: {Math.max(0, b.totalAmount - getBookingTotalAdvances(b))}</span>
                                      </div>
                                    )}
                                  </div>
                                );
                              })
                            ) : (
                              <button
                                onClick={() => handleEmptySlotClick(dateStr, timeSlot, emp.id)}
                                className="w-full h-full min-h-[60px] rounded-xl border border-dashed border-transparent hover:border-indigo-300 hover:bg-indigo-50/30 text-indigo-600 opacity-0 group-hover:opacity-100 transition-all flex flex-col items-center justify-center gap-0.5 text-[11px] font-bold cursor-pointer"
                              >
                                <Plus size={14} />
                                <span>متاح للحجز ({emp.name.split(' ')[0]})</span>
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 3. MONTH VIEW (Monthly Overview Grid) */}
          {activeView === 'month' && (
            <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
              {/* Weekday Titles */}
              <div className="grid grid-cols-7 bg-slate-50 border-b border-slate-200 text-center text-xs font-black text-slate-700 py-3">
                {arabicDayNames.map((d, i) => (
                  <div key={i}>{d}</div>
                ))}
              </div>

              {/* Month Grid */}
              <div className="grid grid-cols-7 divide-x divide-y divide-slate-100 border-b border-slate-100">
                {getMonthGrid(currentDate).map((cell, idx) => {
                  const isToday = cell.dateStr === salonTodayStr;
                  const dayBookings = calendarFilteredBookings.filter(b => (b.date?.split('T')[0] || b.date) === cell.dateStr);

                  return (
                    <div
                      key={idx}
                      onClick={() => {
                        setCurrentDate(cell.date);
                        setActiveView('day');
                      }}
                      className={`min-h-[110px] p-2 transition-all cursor-pointer flex flex-col justify-between ${
                        cell.isCurrentMonth ? 'bg-white hover:bg-indigo-50/40' : 'bg-slate-50/50 text-slate-400'
                      } ${isToday ? 'ring-2 ring-indigo-500 ring-inset bg-indigo-50/20' : ''}`}
                    >
                      <div className="flex justify-between items-center">
                        <span className={`text-xs font-mono font-bold px-2 py-0.5 rounded-lg ${
                          isToday ? 'bg-indigo-600 text-white font-black' : 'text-slate-700'
                        }`}>
                          {cell.date.getDate()}
                        </span>

                        {dayBookings.length > 0 && (
                          <span className="text-[10px] font-black bg-indigo-100 text-indigo-700 px-1.5 py-0.2 rounded-full">
                            {dayBookings.length} موعد
                          </span>
                        )}
                      </div>

                      {/* Booking Preview Pills */}
                      <div className="space-y-1 my-1">
                        {dayBookings.slice(0, 2).map(b => (
                          <div
                            key={b.id}
                            className="text-[10px] font-bold p-1 rounded-lg bg-slate-100 text-slate-800 truncate flex items-center gap-1"
                          >
                            <span className="font-mono text-[9px] text-slate-500">{b.time}</span>
                            <span className="truncate">{b.clientName}</span>
                          </div>
                        ))}
                        {dayBookings.length > 2 && (
                          <div className="text-[9px] font-black text-indigo-600 text-center">
                            +{dayBookings.length - 2} مواعيد أخرى
                          </div>
                        )}
                      </div>

                      <div className="text-[10px] text-slate-400 text-center font-bold opacity-0 hover:opacity-100 flex items-center justify-center gap-1">
                        <span>عرض اليومية</span>
                        <ArrowLeft size={11} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 3: POSTPONED BOOKINGS VIEW (الحجوزات المؤجلة / موعد مفتوح) */}
      {/* ========================================================================= */}
      {activeMainTab === 'postponed' && (
        <div className="space-y-5 animate-in fade-in duration-200">
          {/* Header Banner & Stats */}
          <div className="bg-gradient-to-r from-amber-500 via-amber-600 to-amber-700 text-white rounded-3xl p-5 sm:p-6 shadow-md shadow-amber-500/20">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <div className="w-12 h-12 rounded-2xl bg-white/20 backdrop-blur-xs flex items-center justify-center shrink-0 border border-white/30 text-white">
                  <Clock size={26} />
                </div>
                <div>
                  <h3 className="text-lg sm:text-xl font-extrabold flex items-center gap-2">
                    الحجوزات المؤجلة (موعد مفتوح)
                    <span className="bg-white/20 text-white text-xs px-2.5 py-0.5 rounded-full font-bold">
                      {postponedBookings.length} حجز
                    </span>
                  </h3>
                  <p className="text-amber-100 text-xs mt-1">
                    حجوزات تم تعليق موعدها بدون تاريخ محدد. يمكنك تفعيل الحجز وتحديد موعد جديد في أي وقت، أو تحويله مباشرة إلى فاتورة POS.
                  </p>
                </div>
              </div>

              {/* Quick Metrics */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 bg-black/15 p-2.5 rounded-2xl border border-white/10 shrink-0">
                <div className="bg-white/10 backdrop-blur-xs px-3.5 py-2 rounded-xl text-center">
                  <span className="text-[10px] text-amber-200 block font-medium">عدد الحجوزات</span>
                  <span className="text-lg font-black font-mono">{postponedBookings.length}</span>
                </div>
                <div className="bg-white/10 backdrop-blur-xs px-3.5 py-2 rounded-xl text-center">
                  <span className="text-[10px] text-amber-200 block font-medium">إجمالي الخدمات</span>
                  <span className="text-lg font-black font-mono">
                    {postponedBookings.reduce((sum, b) => sum + (b.totalAmount || 0), 0).toFixed(0)}
                  </span>
                  <span className="text-[10px] mr-1">{settings.currency}</span>
                </div>
                <div className="bg-white/10 backdrop-blur-xs px-3.5 py-2 rounded-xl text-center col-span-2 sm:col-span-1">
                  <span className="text-[10px] text-amber-200 block font-medium">العربون المحفوظ</span>
                  <span className="text-lg font-black font-mono text-emerald-300">
                    {postponedBookings.reduce((sum, b) => sum + getBookingTotalAdvances(b), 0).toFixed(0)}
                  </span>
                  <span className="text-[10px] mr-1">{settings.currency}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Search & Filter Bar */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              {/* Technician Filter */}
              <div className="flex items-center gap-1.5 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200">
                <User size={14} className="text-slate-400" />
                <select
                  value={selectedTech}
                  onChange={e => setSelectedTech(e.target.value)}
                  className="bg-transparent text-xs font-bold text-slate-700 outline-none cursor-pointer"
                >
                  <option value="all">كل الموظفين والفنيين</option>
                  {employees.filter(e => e.isActive !== false).map(e => (
                    <option key={e.id} value={e.id}>{e.name} ({e.role})</option>
                  ))}
                </select>
              </div>

              {selectedTech !== 'all' && (
                <button
                  onClick={() => setSelectedTech('all')}
                  className="text-xs text-rose-600 hover:text-rose-800 font-bold px-2 py-1 cursor-pointer"
                >
                  إلغاء تصفية الموظف
                </button>
              )}
            </div>

            {/* Search Input */}
            <div className="relative w-full sm:w-72">
              <Search size={15} className="absolute right-3 top-2.5 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="بحث باسم العميل، الهاتف، كود الحجز..."
                className="w-full bg-slate-50 border border-slate-200 rounded-xl pr-9 pl-3 py-1.5 text-xs font-bold focus:border-amber-500 outline-none"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute left-2.5 top-2 text-slate-400 hover:text-slate-600"
                >
                  <X size={14} />
                </button>
              )}
            </div>
          </div>

          {/* Postponed Bookings Content */}
          {postponedBookings.length === 0 ? (
            <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center shadow-xs">
              <div className="w-16 h-16 rounded-full bg-amber-50 text-amber-500 flex items-center justify-center mx-auto mb-3">
                <Clock size={32} />
              </div>
              <h4 className="text-base font-extrabold text-slate-800">لا توجد حجوزات مؤجلة حالياً</h4>
              <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                عند تأجيل أي حجز لموعد مفتوح من جدول الحجوزات أو تفاصيل الحجز، سيظهر هنا مباشرة مع حفظ كافة الخدمات والعربون.
              </p>
              <button
                onClick={() => setActiveMainTab('table')}
                className="mt-4 px-4 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs font-bold cursor-pointer transition-colors"
              >
                العودة لجدول الحجوزات الرئيسي
              </button>
            </div>
          ) : (
            <div className="bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead>
                    <tr className="bg-slate-50 text-slate-700 font-bold border-b border-slate-200">
                      <th className="p-3.5">كود الحجز</th>
                      <th className="p-3.5">العميل</th>
                      <th className="p-3.5">الخدمات المطلوبة</th>
                      <th className="p-3.5">قيمة الحجز والعربون</th>
                      <th className="p-3.5">تفاصيل التأجيل</th>
                      <th className="p-3.5 text-center">الإجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {postponedBookings.map(b => {
                      const totalAdv = getBookingTotalAdvances(b);

                      return (
                        <tr key={b.id} className="hover:bg-amber-50/30 transition-colors">
                          {/* Code */}
                          <td className="p-3.5">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              {(b.isModified || (b as any).is_modified || (b.updatedAt && b.createdAt && b.updatedAt !== b.createdAt) || ((b as any).updated_at && (b as any).created_at && (b as any).updated_at !== (b as any).created_at)) && (
                                <span className="font-bold text-amber-900 bg-amber-200 border border-amber-300 px-1.5 py-0.5 rounded text-[10px] shadow-2xs">
                                  (معدل)
                                </span>
                              )}
                              <span className="font-mono font-bold text-amber-800 bg-amber-100/70 border border-amber-200 px-2 py-0.5 rounded-md text-[11px]">
                                #{b.bookingCode || b.id.slice(0, 8)}
                              </span>
                            </div>
                          </td>

                          {/* Client */}
                          <td className="p-3.5">
                            <div className="font-extrabold text-slate-900 text-[13px]">{b.clientName}</div>
                            <div className="flex items-center gap-1.5 text-slate-500 mt-0.5 font-mono">
                              <span className="direction-ltr inline-block">{b.phone}</span>
                              {b.phone && (
                                <div className="relative inline-flex items-center">
                                  <button
                                    type="button"
                                    onClick={(e) => handleCopyPhone(b.phone, `postponed-${b.id}`, e)}
                                    className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                                    title="نسخ رقم الموبايل"
                                  >
                                    {copiedPhoneId === `postponed-${b.id}` ? (
                                      <Check size={12} className="text-emerald-600 stroke-[2.5]" />
                                    ) : (
                                      <Copy size={12} />
                                    )}
                                  </button>
                                  {copiedPhoneId === `postponed-${b.id}` && (
                                    <span className="absolute -top-7 left-1/2 -translate-x-1/2 bg-slate-900 text-white text-[10px] font-bold px-1.5 py-0.5 rounded shadow-sm whitespace-nowrap z-20 animate-in fade-in zoom-in-95">
                                      تم نسخ الرقم
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          </td>

                          {/* Services */}
                          <td className="p-3.5 max-w-[240px]">
                            <div className="space-y-1">
                              {b.services && b.services.map((s, idx) => (
                                <div key={idx} className="flex items-center gap-1.5 text-[11px] text-slate-700">
                                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0"></span>
                                  <span className="font-bold truncate">{s.serviceName}</span>
                                  {s.technicianName && (
                                    <span className="text-[10px] text-slate-400 truncate">({s.technicianName})</span>
                                  )}
                                </div>
                              ))}
                            </div>
                          </td>

                          {/* Price & Advance */}
                          <td className="p-3.5">
                            <div className="font-mono font-black text-slate-900 text-sm">
                              {b.totalAmount} {settings.currency}
                            </div>
                            {totalAdv > 0 ? (
                              <div className="mt-1 inline-flex items-center gap-1 bg-emerald-50 text-emerald-800 border border-emerald-300 px-2 py-0.5 rounded-md text-[10px] font-black">
                                <span>عربون مدفوع: {totalAdv} {settings.currency}</span>
                              </div>
                            ) : (
                              <span className="text-[10px] text-slate-400 block mt-0.5">بدون عربون</span>
                            )}
                          </td>

                          {/* Postponement Details */}
                          <td className="p-3.5">
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-900 border border-amber-300">
                              <Clock size={11} />
                              <span>موعد مفتوح</span>
                            </span>
                            {b.postponedAt && (
                              <div className="text-[10px] text-slate-400 mt-1 font-mono">
                                تاريخ التأجيل: {new Date(b.postponedAt).toLocaleDateString('ar-EG')}
                              </div>
                            )}
                            {b.notes && (
                              <div className="text-[10px] text-slate-500 mt-0.5 line-clamp-1" title={b.notes}>
                                ملاحظة: {b.notes}
                              </div>
                            )}
                          </td>

                          {/* Actions */}
                          <td className="p-3.5">
                            <div className="flex items-center justify-center gap-1.5">
                              {/* 1. Set Date & Activate */}
                              <button
                                type="button"
                                onClick={() => {
                                  setRescheduleBookingTarget(b);
                                  setRescheduleDate(defaultBookingDate);
                                  setRescheduleTime(b.time || '10:00');
                                  setRescheduleNotes('');
                                }}
                                className="bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 shadow-xs cursor-pointer transition-colors"
                                title="تحديد موعد جديد وتفعيل الحجز كمؤكد"
                              >
                                <CalendarIcon size={13} />
                                <span>تحديد موعد</span>
                              </button>

                              {/* 2. Convert to POS / Cashier */}
                              <button
                                type="button"
                                onClick={() => onToPOS({
                                  ...b,
                                  advancePayments: getBookingAdvances(b)
                                })}
                                className="bg-indigo-600 hover:bg-indigo-700 text-white px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 shadow-xs cursor-pointer transition-colors"
                                title="تنفيذ وتحويل مباشر لنقطة البيع POS"
                              >
                                <ShoppingCart size={13} />
                                <span>كاشير</span>
                              </button>

                              {/* 3. Edit */}
                              {canEditBooking && (
                                <button
                                  type="button"
                                  onClick={() => handleEdit(b)}
                                  className="p-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl cursor-pointer transition-colors"
                                  title="تعديل الحجز"
                                >
                                  <Edit2 size={13} />
                                </button>
                              )}

                              {/* 4. Details Popover */}
                              <button
                                type="button"
                                onClick={() => setSelectedBookingDetails(b)}
                                className="p-1.5 bg-slate-100 hover:bg-slate-200 text-indigo-700 rounded-xl cursor-pointer transition-colors"
                                title="عرض التفاصيل الكاملة"
                              >
                                <Eye size={13} />
                              </button>

                              {/* 5. Cancel */}
                              <button
                                type="button"
                                onClick={() => cancelBooking(b.id)}
                                className="p-1.5 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-xl cursor-pointer transition-colors"
                                title="إلغاء الحجز"
                              >
                                <XCircle size={13} />
                              </button>

                              {/* 6. WhatsApp Chat */}
                              {(() => {
                                const waUrl = getWhatsAppUrl(b.phone);
                                return waUrl ? (
                                  <a
                                    href={waUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="p-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-600 hover:text-emerald-700 border border-emerald-200 rounded-xl transition-colors cursor-pointer shadow-2xs inline-flex items-center justify-center"
                                    title={`فتح محادثة واتساب مع العميل (${b.clientName})`}
                                  >
                                    <MessageCircle size={13} className="text-emerald-600" />
                                  </a>
                                ) : null;
                              })()}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* QUICK RESCHEDULE MODAL (تحديد موعد جديد للحجز المؤجل) */}
      {/* ========================================================================= */}
      {rescheduleBookingTarget && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-3 sm:p-4 overflow-hidden">
          <div className="bg-white rounded-3xl shadow-2xl max-w-lg w-full flex flex-col max-h-[90vh] animate-in fade-in zoom-in-95 duration-150 overflow-hidden" dir="rtl">
            {/* Header */}
            <div className="px-6 py-4 bg-emerald-600 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
                  <CalendarIcon size={18} />
                </div>
                <div>
                  <h3 className="font-extrabold text-base text-white">تحديد موعد وتفعيل الحجز</h3>
                  <p className="text-xs text-emerald-100">تحويل الحجز المؤجل إلى حجز مؤكد بتاريخ ووقت محدد</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRescheduleBookingTarget(null)}
                className="w-8 h-8 rounded-lg bg-white/20 hover:bg-white/30 text-white flex items-center justify-center transition-colors"
              >
                <X size={16} />
              </button>
            </div>

            {/* Body */}
            <div className="p-5 sm:p-6 space-y-4 overflow-y-auto">
              {/* Client & Booking Summary Box */}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 space-y-2">
                <div className="flex justify-between items-center">
                  <span className="font-extrabold text-sm text-slate-900">{rescheduleBookingTarget.clientName}</span>
                  <span className="font-mono text-xs font-bold text-slate-500 direction-ltr">{rescheduleBookingTarget.phone}</span>
                </div>
                <div className="flex justify-between items-center text-xs text-slate-600 pt-2 border-t border-slate-200">
                  <span>إجمالي الحجز: <b className="text-slate-900 font-mono">{rescheduleBookingTarget.totalAmount} {settings.currency}</b></span>
                  {getBookingTotalAdvances(rescheduleBookingTarget) > 0 && (
                    <span className="text-emerald-700 font-bold bg-emerald-100/80 px-2 py-0.5 rounded-md">
                      عربون محفوظ: {getBookingTotalAdvances(rescheduleBookingTarget)} {settings.currency}
                    </span>
                  )}
                </div>
              </div>

              {/* Date Input */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center gap-1.5">
                  <CalendarIcon size={13} className="text-emerald-600" />
                  <span>تاريخ الموعد الجديد *</span>
                </label>
                <input
                  type="date"
                  value={rescheduleDate}
                  onChange={e => setRescheduleDate(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 focus:border-emerald-600 outline-none shadow-xs"
                  required
                />
              </div>

              {/* Time Slot Select */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center gap-1.5">
                  <Clock size={13} className="text-emerald-600" />
                  <span>وقت الموعد *</span>
                </label>
                <select
                  value={rescheduleTime}
                  onChange={e => setRescheduleTime(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono font-bold text-slate-800 focus:border-emerald-600 outline-none shadow-xs"
                >
                  {generateSalonTimeSlots(settings).map(t => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </div>

              {/* Notes Input */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  ملاحظات تفعيل الموعد (اختياري)
                </label>
                <textarea
                  rows={2}
                  value={rescheduleNotes}
                  onChange={e => setRescheduleNotes(e.target.value)}
                  placeholder="ملاحظات حول الموعد الجديد أو اتفاق العميل..."
                  className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-xs text-slate-800 focus:border-emerald-600 outline-none shadow-xs"
                />
              </div>
            </div>

            {/* Footer */}
            <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-100 flex items-center justify-between gap-2.5">
              <button
                type="button"
                onClick={() => setRescheduleBookingTarget(null)}
                className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-xl text-xs font-bold transition-colors cursor-pointer"
              >
                إلغاء
              </button>

              <button
                type="button"
                onClick={handleConfirmReschedule}
                className="bg-emerald-600 hover:bg-emerald-700 text-white px-5 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
              >
                <Check size={15} />
                <span>تأكيد الموعد وتفعيل الحجز</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* QUICK BOOKING DETAILS MODAL (Interactive Popover) */}
      {/* ========================================================================= */}
      {selectedBookingDetails && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-3 sm:p-4 md:p-6 overflow-hidden">
          <div className="bg-white rounded-3xl shadow-2xl max-w-4xl w-full flex flex-col max-h-[85vh] animate-in fade-in zoom-in duration-150 overflow-hidden" dir="rtl">
            {/* Modal Header - Fixed at Top */}
            <div className="flex justify-between items-center px-6 py-4 border-b border-slate-100 bg-white shrink-0">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[11px] font-black font-mono text-indigo-600 bg-indigo-50 px-2.5 py-0.5 rounded-full border border-indigo-100">
                    #{selectedBookingDetails.bookingCode || selectedBookingDetails.id}
                  </span>
                  {selectedBookingDetails.queueNumber && (
                    <span className="text-[11px] font-black font-mono text-indigo-700 bg-indigo-100/70 border border-indigo-200 px-2.5 py-0.5 rounded-full shadow-2xs">
                      دور B-{selectedBookingDetails.queueNumber}
                    </span>
                  )}
                  <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black border ${getStatusBadge(selectedBookingDetails.status).bg}`}>
                    {getStatusBadge(selectedBookingDetails.status).label}
                  </span>
                </div>
                <div className="flex items-center gap-3 mt-1.5 flex-wrap">
                  <h3 className="text-lg font-black text-slate-900">{selectedBookingDetails.clientName}</h3>
                  <span className="text-xs text-slate-500 font-mono font-bold" dir="ltr">{selectedBookingDetails.phone}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedBookingDetails(null)}
                className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-500 hover:text-slate-800 cursor-pointer transition-colors"
                title="إغلاق النافذة"
              >
                <X size={16} />
              </button>
            </div>

            {/* Modal Body - Scrollable */}
            <div className="p-5 sm:p-6 overflow-y-auto flex-1 space-y-4">
              {/* Date & Time info */}
              <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-100 flex flex-wrap justify-between items-center gap-3 text-xs">
                <div className="flex items-center gap-4 flex-wrap">
                  <div className="flex items-center gap-1.5 font-bold text-slate-700">
                    <CalendarIcon size={15} className="text-indigo-600" />
                    <span>تاريخ الموعد: <strong className="text-slate-900">{selectedBookingDetails.date}</strong></span>
                  </div>
                  <div className="flex items-center gap-1.5 font-mono font-bold text-slate-700">
                    <Clock size={15} className="text-indigo-600" />
                    <span>الوقت: <strong className="text-slate-900">{formatTo12Hour(selectedBookingDetails.time)}</strong></span>
                  </div>
                </div>
                {selectedBookingDetails.location && (
                  <div className="flex items-center gap-1 font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2.5 py-1 rounded-lg text-[11px]">
                    <MapPin size={13} className="text-indigo-600" />
                    <span>المكان: {selectedBookingDetails.location}</span>
                  </div>
                )}
              </div>

              {/* Two Column Grid for Desktop / Tablet */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Column 1: Services & Advance Payments */}
                <div className="space-y-4">
                  {/* Services & Products List */}
                  <div className="bg-slate-50/70 border border-slate-100 rounded-2xl p-3.5">
                    <h4 className="text-xs font-black text-slate-800 mb-2.5 flex items-center justify-between">
                      <span>الخدمات والمنتجات المحجوزة:</span>
                      <span className="text-[10px] font-bold text-slate-500 font-mono">({selectedBookingDetails.services?.length || 0}) بنود</span>
                    </h4>
                    <div className="space-y-2 max-h-56 overflow-y-auto pr-0.5">
                      {selectedBookingDetails.services?.map(s => {
                        const isProd = s.type === 'product';
                        const qty = Math.max(1, Number(s.quantity) || 1);
                        const lineDisc = calculateServiceLineDiscount(s);
                        const lineFinal = calculateServiceLinePrice(s);
                        return (
                          <div key={s.id} className="p-2.5 bg-white rounded-xl border border-slate-100 flex justify-between items-center text-xs shadow-2xs">
                            <div>
                              <div className="font-bold text-slate-900 flex items-center gap-1.5">
                                {isProd && (
                                  <span className="text-[10px] bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded font-bold inline-flex items-center gap-1">
                                    <Package size={10} className="text-amber-800" />
                                    <span>منتج</span>
                                  </span>
                                )}
                                <span>{s.serviceName}</span>
                                {selectedBookingDetails.artistName && (
                                  <span className="text-[10px] bg-pink-100 text-pink-800 border border-pink-200 px-1.5 py-0.2 rounded font-bold">
                                    سعر الارتست
                                  </span>
                                )}
                                {qty > 1 && (
                                  <span className="text-[10px] bg-slate-200 text-slate-800 px-1.5 py-0.2 rounded font-mono font-bold">
                                    ×{qty}
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] text-slate-500 mt-0.5">{isProd ? 'البائع:' : 'الفني:'} {s.technicianName}</div>
                              {lineDisc > 0 && (
                                <div className="text-[10px] text-rose-600 font-bold mt-0.5">
                                  خصم: -{lineDisc.toFixed(2)} {s.discountType === 'percentage' ? '(' + (s.discountValue || 0) + '%)' : settings.currency}
                                </div>
                              )}
                            </div>
                            <div className="text-left font-mono font-black text-slate-800">
                              <div>{lineFinal.toFixed(2)} {settings.currency}</div>
                              {(lineDisc > 0 || qty > 1) && (
                                <div className="text-[10px] text-slate-400">
                                  {qty > 1 ? `${Number(s.price || 0).toFixed(2)} × ${qty}` : Number(s.price || 0).toFixed(2)}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Advance Payments (العربون والدفعات المقدمة) Section */}
                  <div className="bg-emerald-50/60 border border-emerald-200/80 rounded-2xl p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5 font-black text-xs text-emerald-950">
                        <Banknote size={15} className="text-emerald-700" />
                        <span>الدفعات المقدمة (العربون المسدد):</span>
                      </div>
                      {selectedBookingDetails.status !== 'completed' && selectedBookingDetails.status !== 'cancelled' && (
                        <button
                          type="button"
                          onClick={() => {
                            if (!shiftData?.isOpen) {
                              alert('لا يمكن سداد دفعة مقدمة والوردية مغلقة. يرجى فتح وردية أولاً من شاشة الورديات.');
                              return;
                            }
                            const openShiftDate = (shiftData && shiftData.isOpen && shiftData.date) ? shiftData.date : new Date().toISOString().split('T')[0];
                            setQuickAdvAmount('');
                            setQuickAdvTreasury(availableTreasuries[0]?.id || 'cash');
                            setQuickAdvMethod('cash');
                            setQuickAdvDate(openShiftDate);
                            setQuickAdvNotes('');
                            setShowQuickAdvanceModal(true);
                          }}
                          className="bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1 rounded-xl text-[11px] font-black flex items-center gap-1 shadow-xs cursor-pointer transition-all"
                        >
                          <Plus size={13} />
                          <span>سداد دفعة</span>
                        </button>
                      )}
                    </div>

                    {selectedBookingDetails.artistName && selectedBookingDetails.depositStatus !== 'salon_received' && Number(selectedBookingDetails.paidDeposit || 0) > 0 && (
                      <div className="p-2.5 bg-amber-50 rounded-xl border border-amber-300 text-amber-900 text-xs flex flex-wrap items-center justify-between gap-2 shadow-2xs">
                        <div className="flex items-center gap-1.5 font-bold">
                          <Clock size={14} className="text-amber-600 shrink-0" />
                          <span>عربون معلق طرف الارتست ({Number(selectedBookingDetails.paidDeposit || 0).toFixed(2)} {settings.currency}) • لم يضاف للخزينة بعد</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDepositTarget(selectedBookingDetails);
                            setSelectedDepositTreasury(availableTreasuries[0]?.id || 'cash');
                          }}
                          className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-2.5 py-1 rounded-lg text-[11px] shrink-0 cursor-pointer shadow-2xs flex items-center gap-1"
                        >
                          <Check size={12} />
                          <span>تأكيد استلامه بالخزينة</span>
                        </button>
                      </div>
                    )}

                    {getBookingAdvances(selectedBookingDetails).length > 0 ? (
                      <div className="space-y-1.5 max-h-36 overflow-y-auto pr-0.5">
                        {getBookingAdvances(selectedBookingDetails).map((adv, idx) => (
                          <div key={adv.id || idx} className="p-2 bg-white rounded-xl border border-emerald-100 flex justify-between items-center text-xs shadow-2xs">
                            <div>
                              <div className="font-bold text-slate-800 flex items-center gap-1.5">
                                <span>دفعة #{idx + 1}:</span>
                                <span className="text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.2 rounded font-bold flex items-center gap-1">
                                  <CreditCard size={11} />
                                  <span>{adv.treasuryName || (adv.paymentMethod === 'card' ? 'شبكة / مدى' : 'كاش (الدرج)') || 'طريقة الدفع'}</span>
                                </span>
                              </div>
                              <div className="text-[10px] text-slate-500 font-mono">تاريخ السداد: {adv.date} {adv.notes ? `• ${adv.notes}` : ''}</div>
                            </div>
                            <div className="font-mono font-black text-emerald-700">
                              {Number(adv.amount || 0).toFixed(2)} {settings.currency}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-[11px] text-slate-500 text-center py-2 bg-white/60 rounded-xl border border-dashed border-emerald-200">
                        لا توجد دفعات مقدمة مسجلة لهذا الحجز
                      </div>
                    )}
                  </div>
                </div>

                {/* Column 2: Financial Breakdown, Audit, Notes */}
                <div className="space-y-4">
                  {/* Total Price & Advance Breakdown */}
                  {(() => {
                    const totals = calculateBookingTotals(selectedBookingDetails);
                    return (
                      <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200 space-y-2 font-bold text-xs">
                        <h4 className="text-xs font-black text-slate-900 border-b border-slate-200 pb-2">تفاصيل الحساب المالي:</h4>
                        {totals.totalDiscounts > 0 && (
                          <div className="flex justify-between items-center text-slate-500">
                            <span>إجمالي البنود (قبل الخصم):</span>
                            <span className="font-mono">{totals.grossServices.toFixed(2)} {settings.currency}</span>
                          </div>
                        )}
                        {totals.lineDiscounts > 0 && (
                          <div className="flex justify-between items-center text-rose-600">
                            <span>خصومات البنود:</span>
                            <span className="font-mono">-{totals.lineDiscounts.toFixed(2)} {settings.currency}</span>
                          </div>
                        )}
                        {totals.generalDiscount > 0 && (
                          <div className="flex justify-between items-center text-rose-600">
                            <span>خصم إضافي على الحجز ({selectedBookingDetails.discountType === 'percentage' ? (selectedBookingDetails.discountValue || 0) + '%' : 'مبلغ ثابت'}):</span>
                            <span className="font-mono">-{totals.generalDiscount.toFixed(2)} {settings.currency}</span>
                          </div>
                        )}
                        <div className="flex justify-between items-center text-slate-900 bg-white px-3 py-2 rounded-xl border border-slate-200 shadow-2xs">
                          <span className="font-black">صافي قيمة الحجز:</span>
                          <span className="text-sm font-mono font-black text-indigo-900">
                            {totals.netTotal.toFixed(2)} {settings.currency}
                          </span>
                        </div>
                        {totals.advances > 0 && (
                          <>
                            <div className="flex justify-between items-center text-emerald-700">
                              <span>إجمالي العربون المسدد:</span>
                              <span className="text-sm font-mono font-black">
                                -{totals.advances.toFixed(2)} {settings.currency}
                              </span>
                            </div>
                            <div className="flex justify-between items-center text-slate-900 bg-indigo-50/80 p-2.5 rounded-xl border border-indigo-200 shadow-2xs">
                              <span className="font-black">المتبقي للدفع عند الزيارة:</span>
                              <span className="text-base text-indigo-700 font-mono font-black">
                                {totals.remaining.toFixed(2)} {settings.currency}
                              </span>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })()}

                  {/* Audit / Tracking Info: Created by, created at, updated by, updated at */}
                  <div className="bg-slate-50 p-3 rounded-2xl border border-slate-100 space-y-2 text-xs">
                    <div className="flex items-center justify-between text-slate-600">
                      <div className="flex items-center gap-1.5 font-bold">
                        <Sparkles size={14} className="text-emerald-600" />
                        <span>تاريخ ووقت الإنشاء:</span>
                      </div>
                      <div className="font-mono text-slate-800 font-bold" dir="ltr">
                        {formatDateTime(selectedBookingDetails.createdAt || (selectedBookingDetails as any).created_at)}
                      </div>
                    </div>
                    <div className="flex items-center justify-between text-slate-600">
                      <div className="flex items-center gap-1.5 font-bold">
                        <User size={14} className="text-emerald-600" />
                        <span>المستخدم المنشئ:</span>
                      </div>
                      <span className="font-black text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-lg text-[11px]">
                        {selectedBookingDetails.createdByName || (selectedBookingDetails as any).created_by_name || selectedBookingDetails.createdBy || 'غير محدد'}
                      </span>
                    </div>

                    {(selectedBookingDetails.updatedAt || (selectedBookingDetails as any).updated_at || selectedBookingDetails.updatedByName || (selectedBookingDetails as any).updated_by_name) && (
                      <div className="pt-2 border-t border-slate-200/70 space-y-1.5">
                        <div className="flex items-center justify-between text-slate-600">
                          <div className="flex items-center gap-1.5 font-bold">
                            <Clock size={14} className="text-indigo-600" />
                            <span>تاريخ ووقت آخر تعديل:</span>
                          </div>
                          <div className="font-mono text-slate-800 font-bold" dir="ltr">
                            {formatDateTime(selectedBookingDetails.updatedAt || (selectedBookingDetails as any).updated_at)}
                          </div>
                        </div>
                        {(selectedBookingDetails.updatedByName || (selectedBookingDetails as any).updated_by_name) && (
                          <div className="flex items-center justify-between text-slate-600">
                            <div className="flex items-center gap-1.5 font-bold">
                              <Edit2 size={13} className="text-indigo-600" />
                              <span>المستخدم المعدّل:</span>
                            </div>
                            <span className="font-black text-indigo-800 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-lg text-[11px]">
                              {selectedBookingDetails.updatedByName || (selectedBookingDetails as any).updated_by_name}
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Makeup Artist Collaboration Details */}
                  {selectedBookingDetails.artistName && (
                    <div className="bg-pink-50/80 border border-pink-200 rounded-2xl p-3.5 space-y-2 shadow-2xs">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5 text-xs font-black text-pink-950">
                          <span>💄 حجز ميكب ارتست: <b className="text-pink-700 font-extrabold">{selectedBookingDetails.artistName}</b></span>
                        </div>
                        <span className="text-[10px] bg-pink-100 text-pink-800 font-bold px-2 py-0.5 rounded-full border border-pink-200">
                          شريك الصالون
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-pink-100 text-xs">
                        <div>
                          <span className="text-slate-600 block text-[11px]">حالة العربون:</span>
                          {selectedBookingDetails.depositStatus === 'salon_received' ? (
                            <span className="text-emerald-700 font-bold flex items-center gap-1">
                              <CheckCircle2 size={13} />
                              <span>مستلم ومعتمد بالخزينة</span>
                            </span>
                          ) : selectedBookingDetails.depositStatus === 'transfer_pending' ? (
                            <span className="text-amber-700 font-bold flex items-center gap-1">
                              <Clock size={13} />
                              <span>طلب تسليم معلق بانتظار الاعتماد ({selectedBookingDetails.depositTransferMethod || 'تحويل'})</span>
                            </span>
                          ) : (
                            <span className="text-amber-800 font-bold flex items-center gap-1">
                              <Clock size={13} />
                              <span>العربون معلق في عهدة الارتست (لم يدخل الصالون بعد)</span>
                            </span>
                          )}
                        </div>

                        {selectedBookingDetails.depositStatus !== 'salon_received' && (Number(selectedBookingDetails.paidDeposit || 0) > 0 || (selectedBookingDetails.advancePayments && selectedBookingDetails.advancePayments.length > 0)) && (
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmDepositTarget(selectedBookingDetails);
                              setSelectedDepositTreasury(availableTreasuries[0]?.id || 'cash');
                            }}
                            className="bg-emerald-600 hover:bg-emerald-700 text-white font-black px-3.5 py-1.5 rounded-xl text-xs flex items-center gap-1 shadow-sm cursor-pointer transition-colors"
                          >
                            <Check size={14} />
                            <span>تأكيد استلام العربون بالخزينة</span>
                          </button>
                        )}
                      </div>

                      {selectedBookingDetails.depositTransferNotes && (
                        <div className="text-[11px] text-pink-900 bg-white/80 p-2 rounded-lg border border-pink-200/60">
                          تفاصيل التحويل: {selectedBookingDetails.depositTransferNotes}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Internal Admin Notes (ملاحظات داخلية خاصة بالإدارة) */}
                  {selectedBookingDetails.internalNotes && (
                    <div className="bg-amber-50/80 border border-amber-200/90 rounded-2xl p-3 space-y-1.5 shadow-2xs">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5 text-xs font-black text-amber-950">
                          <Lock size={13} className="text-amber-700" />
                          <span>ملاحظات داخلية (خاصة بالإدارة):</span>
                        </div>
                        <span className="text-[9px] font-bold text-amber-800 bg-amber-100 border border-amber-200 px-2 py-0.5 rounded-full flex items-center gap-1">
                          <Lock size={10} className="text-amber-700" />
                          <span>سرية • لا تظهر في الإيصال</span>
                        </span>
                      </div>
                      <p className="text-xs text-amber-950 font-medium whitespace-pre-wrap leading-relaxed pr-1">
                        {selectedBookingDetails.internalNotes}
                      </p>
                    </div>
                  )}

                  {/* General Notes */}
                  {selectedBookingDetails.notes && (
                    <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3 space-y-1 text-xs">
                      <span className="font-bold text-slate-700">ملاحظات عامة:</span>
                      <p className="text-slate-800 whitespace-pre-wrap">{selectedBookingDetails.notes}</p>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Modal Footer / Actions - Fixed at Bottom */}
            <div className="px-6 py-3.5 border-t border-slate-100 bg-slate-50/80 shrink-0 flex flex-wrap items-center justify-between gap-2.5">
              <button
                type="button"
                onClick={() => setSelectedBookingDetails(null)}
                className="px-4 py-2.5 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-xl text-xs font-bold transition-colors cursor-pointer"
              >
                إغلاق
              </button>
              <div className="flex flex-wrap items-center gap-2">
                {selectedBookingDetails.status !== 'completed' && selectedBookingDetails.status !== 'cancelled' && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        onToPOS({
                          ...selectedBookingDetails,
                          advancePayments: getBookingAdvances(selectedBookingDetails)
                        });
                        setSelectedBookingDetails(null);
                      }}
                      className="bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2.5 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 shadow-sm cursor-pointer transition-colors"
                    >
                      <ShoppingCart size={15} />
                      <span>تحويل للكاشير POS</span>
                    </button>
                    {/* WhatsApp Action Buttons */}
                    {selectedBookingDetails.phone && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleSendBookingReminder(selectedBookingDetails)}
                          disabled={isSendingReminderWhatsApp}
                          className="bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 px-3 py-2.5 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
                          title="إرسال رسالة تذكير بموعد الحجز للعميل عبر الواتساب"
                        >
                          <Clock size={13} className="text-emerald-600" />
                          <span>{isSendingReminderWhatsApp ? 'جارٍ التذكير...' : 'تذكير بالموعد'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleResendBookingConfirmation(selectedBookingDetails)}
                          disabled={isResendingConfirmWhatsApp}
                          className="bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-2.5 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors shadow-2xs"
                          title="إعادة إرسال تفاصيل وتأكيد الحجز للعميل عبر الواتساب"
                        >
                          <Send size={13} />
                          <span>{isResendingConfirmWhatsApp ? 'جارٍ الإرسال...' : 'إرسال الحجز'}</span>
                        </button>
                      </>
                    )}
                    {canEditBooking && (
                      <button
                        type="button"
                        onClick={() => handleEdit(selectedBookingDetails)}
                        className="bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 px-3.5 py-2.5 rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer transition-colors shadow-2xs"
                      >
                        <Edit2 size={14} />
                        <span>تعديل</span>
                      </button>
                    )}
                    {selectedBookingDetails.status === 'postponed' ? (
                      <button
                        type="button"
                        onClick={() => {
                          const b = selectedBookingDetails;
                          setSelectedBookingDetails(null);
                          setRescheduleBookingTarget(b);
                          setRescheduleDate(defaultBookingDate);
                          setRescheduleTime(b.time || '10:00');
                        }}
                        className="bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-2.5 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors shadow-2xs"
                        title="تحديد موعد جديد للحجز وتأكيده"
                      >
                        <CalendarIcon size={14} />
                        <span>تحديد موعد وتفعيل</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          handlePostponeBooking(selectedBookingDetails);
                        }}
                        className="bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 px-3.5 py-2.5 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
                        title="تأجيل الحجز لموعد مفتوح بدون تحديد تاريخ جديد"
                      >
                        <Clock size={14} className="text-amber-600" />
                        <span>تأجيل لموعد مفتوح</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => cancelBooking(selectedBookingDetails.id)}
                      className="bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 px-3.5 py-2.5 rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer transition-colors"
                      title="إلغاء الحجز"
                    >
                      <XCircle size={14} />
                      <span>إلغاء الحجز</span>
                    </button>
                  </>
                )}
                {canDeleteBooking && (
                  <button
                    type="button"
                    onClick={() => handleDeleteBooking(selectedBookingDetails.id)}
                    className="bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 px-3.5 py-2.5 rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer transition-colors"
                    title="حذف الحجز نهائياً من قاعدة البيانات"
                  >
                    <Trash2 size={14} />
                    <span>حذف الحجز</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => printBooking(selectedBookingDetails)}
                  className="bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 px-3.5 py-2.5 rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer transition-colors shadow-2xs"
                  title="طباعة"
                >
                  <Printer size={14} />
                  <span>طباعة</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: CANCELLATION & DEPOSIT REFUND POLICY */}
      {cancellingBooking && (() => {
        const b = cancellingBooking;
        const paidDeposit = getBookingTotalAdvances(b);
        const allowedDays = Number(settings.depositRefundAllowedDays ?? settings.deposit_refund_allowed_days ?? 0);
        const firstAdvDate = (b.advancePayments && b.advancePayments[0]?.paymentDate) || (b.advancePayments && b.advancePayments[0]?.date);
        const createdAtRaw = b.createdAt || (b as any).created_at || firstAdvDate || b.shiftDate || new Date().toISOString();
        let createdDate = new Date(createdAtRaw);
        if (isNaN(createdDate.getTime()) || createdDate.getTime() > (Date.now() + 86400000)) {
          createdDate = new Date();
        }
        const now = new Date();
        const diffMs = (now.getTime() - createdDate.getTime());
        const diffDays = Math.max(0, diffMs / (1000 * 60 * 60 * 24));
        const allowedMs = allowedDays * 24 * 60 * 60 * 1000;
        const isEligible = allowedDays > 0 && diffMs <= allowedMs && paidDeposit > 0 && !b.isRefunded;
        const isZeroPolicy = allowedDays <= 0;
        const remainingMs = Math.max(0, allowedMs - diffMs);
        const remainingDays = Math.floor(remainingMs / (1000 * 60 * 60 * 24));
        const remainingHours = Math.floor((remainingMs % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));

        const bookingNum = b.bookingCode || b.id;
        const clientName = b.clientName || 'العميل';
        const formattedCreation = formatBookingCreatedAt(b);
        const creatorName = b.createdByName || (b as any).created_by_name || b.createdBy || 'غير محدد';
        const cancelUser = currentUser?.name || (currentUser as any)?.username || 'المستخدم الحالي';
        const scheduledDate = b.date + (b.time ? ` (${b.time})` : '');

        const previewRefundDesc = `إلغاء الحجز رقم ${bookingNum} للعميلة / ${clientName} - تاريخ الحجز: ${scheduledDate} - تاريخ الإنشاء: ${formattedCreation} - منشئ الحجز: ${creatorName} - منفذ الإلغاء: ${cancelUser}`;

        return (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-[70] flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
            <div className="bg-white rounded-3xl shadow-2xl max-w-lg w-full p-6 space-y-5 animate-in fade-in zoom-in duration-150 my-auto border border-slate-100" dir="rtl">
              {/* Header */}
              <div className="flex justify-between items-start border-b border-slate-100 pb-4">
                <div className="flex items-center gap-3">
                  <div className={`w-12 h-12 rounded-2xl flex items-center justify-center font-bold ${
                    paidDeposit > 0 ? (isEligible ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-600') : 'bg-slate-100 text-slate-600'
                  }`}>
                    <AlertTriangle size={24} />
                  </div>
                  <div>
                    <h3 className="text-base font-black text-slate-900">
                      إلغاء الحجز وسياسة استرجاع العربون
                    </h3>
                    <p className="text-xs text-slate-500 font-mono mt-0.5">
                      حجز #{bookingNum} • العميل: {clientName}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setCancellingBooking(null)}
                  disabled={isProcessingCancellation}
                  className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>

              {/* Booking Summary Card */}
              <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200 space-y-2 text-xs">
                <div className="grid grid-cols-2 gap-2 text-slate-600">
                  <div>
                    <span className="text-slate-400 block text-[10px]">تاريخ الحجز المجدول:</span>
                    <span className="font-bold text-slate-800">{scheduledDate}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px]">تاريخ ووقت الإنشاء:</span>
                    <span className="font-bold font-mono text-slate-800">{formattedCreation}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px]">منشئ الحجز:</span>
                    <span className="font-bold text-slate-800">{creatorName}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px]">العربون المسدد (Paid Deposit):</span>
                    <span className="font-black font-mono text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200 inline-block">
                      {paidDeposit.toFixed(2)} {settings.currency}
                    </span>
                  </div>
                </div>
              </div>

              {/* Policy & Eligibility Check Section */}
              {paidDeposit > 0 ? (
                <div className="space-y-3">
                  {isEligible ? (
                    /* CASE B: ضمن المهلة المسموحة */
                    <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl p-4 space-y-3">
                      <div className="flex items-center gap-2 text-emerald-800 font-black text-xs">
                        <CheckCircle size={16} className="text-emerald-600 shrink-0" />
                        <span>الحجز مؤهل لاسترجاع العربون</span>
                      </div>
                      <p className="text-[11px] text-emerald-700 leading-relaxed">
                        المهلة المسموحة بالنظام: <strong className="font-mono">{allowedDays} أيام</strong>.
                        الوقت المتبقي من المهلة: <strong className="font-mono">{remainingDays} يوم و {remainingHours} ساعة</strong>.
                      </p>

                      {/* Refund Checkbox Option */}
                      <label className="flex items-start gap-2.5 p-3 bg-white rounded-xl border border-emerald-300 cursor-pointer hover:bg-emerald-50/40 transition-colors shadow-2xs">
                        <input
                          type="checkbox"
                          checked={isRefundDepositSelected}
                          onChange={e => setIsRefundDepositSelected(e.target.checked)}
                          className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500 mt-0.5 cursor-pointer"
                        />
                        <div className="flex-1">
                          <span className="font-black text-xs text-slate-900 block">
                            استرجاع مبلغ العربون وإدراجه ضمن المصروفات (Refund Deposit as Expense)
                          </span>
                          <span className="text-[10px] text-slate-500 block mt-0.5">
                            عند التحديد، سيتم تلقائياً صرف العربون ({paidDeposit} {settings.currency}) وقيده كمصروف في بند &quot;مسترجع حجوزات&quot; على الوردية المفتوحة حالياً.
                          </span>
                        </div>
                      </label>

                      {/* Treasury Selection if Refund is Checked */}
                      {isRefundDepositSelected && (
                        <div className="space-y-2 pt-1 border-t border-emerald-100">
                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 mb-1">
                              الخزينة المنصرف منها الاسترجاع:
                            </label>
                            <select
                              value={refundTreasuryId}
                              onChange={e => setRefundTreasuryId(e.target.value)}
                              className="w-full bg-white border border-emerald-300 rounded-xl px-3 py-1.5 text-xs font-bold focus:border-emerald-600 outline-none shadow-2xs"
                            >
                              {availableTreasuries.map(t => (
                                <option key={t.id} value={t.id}>
                                  {t.name}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="p-2 bg-emerald-100/50 rounded-lg text-[10px] text-emerald-800 space-y-0.5">
                            <div className="font-bold flex items-center gap-1.5">
                              <Landmark size={12} className="text-emerald-700" />
                              <span>الوردية الحالية:</span>
                              <span>{shiftData?.isOpen ? `مفتوحة (${shiftData.date})` : 'لا توجد وردية مفتوحة'}</span>
                            </div>
                            <div className="text-[10px] text-slate-600 font-mono line-clamp-2">
                              الوصف: {previewRefundDesc}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    /* CASE A: انقضاء المهلة المسموحة أو سياسة 0 */
                    <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 space-y-2 text-rose-800 text-xs">
                      <div className="flex items-center gap-2 font-black">
                        <AlertTriangle size={16} className="text-rose-600 shrink-0" />
                        <span>مهلة استرجاع العربون المحددة بالنظام قد انتهت</span>
                      </div>
                      <p className="text-[11px] leading-relaxed text-rose-700">
                        {isZeroPolicy ? (
                          <>
                            وفقاً لإعدادات النظام الحالية، العربون <strong>غير قابل للاسترجاع نهائياً</strong> من اللحظة الأولى لإنشاء الحجز (No Refund Policy - 0 أيام).
                          </>
                        ) : (
                          <>
                            المهلة المحددة بالنظام لاسترجاع العربون هي <strong className="font-mono">{allowedDays} أيام</strong> من تاريخ الإنشاء، وقد مر حتى الآن <strong className="font-mono">{diffDays.toFixed(1)} يوم</strong>.
                          </>
                        )}
                      </p>
                      <div className="bg-white/80 p-2.5 rounded-xl border border-rose-100 text-[11px] text-slate-700 font-bold flex items-center gap-1.5">
                        <Info size={14} className="text-slate-500 shrink-0" />
                        <span>الأثر المالي: سيتم تأكيد الإلغاء كإجراء إداري فقط وتغيير حالة الحجز إلى (ملغي)، ولن يتم استرجاع أي مبالغ مالية أو تسجيل أي مصروف في النظام.</span>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                /* لا يوجد عربون مسدد */
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 text-xs text-slate-600 text-center">
                  <p className="font-bold">لم يتم سداد أي عربون مسبق لهذا الحجز.</p>
                  <p className="text-[11px] text-slate-400 mt-0.5">سيتم إلغاء الحجز كإجراء إداري دون أي أثر مالي.</p>
                </div>
              )}

              {/* Action Buttons */}
              <div className="flex gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={confirmCancelBooking}
                  disabled={isProcessingCancellation}
                  className={`flex-1 py-2.5 rounded-xl text-xs font-black text-white flex items-center justify-center gap-1.5 shadow-md transition-all cursor-pointer ${
                    isEligible && isRefundDepositSelected
                      ? 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-600/20'
                      : 'bg-rose-600 hover:bg-rose-700 shadow-rose-600/20'
                  }`}
                >
                  {isProcessingCancellation ? (
                    <span>جارٍ المعالجة...</span>
                  ) : isEligible && isRefundDepositSelected ? (
                    <>
                      <RotateCcw size={15} />
                      <span>تأكيد الإلغاء واسترجاع العربون ({paidDeposit} {settings.currency})</span>
                    </>
                  ) : (
                    <>
                      <XCircle size={15} />
                      <span>تأكيد الإلغاء الإداري فقط</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setCancellingBooking(null)}
                  disabled={isProcessingCancellation}
                  className="px-4 py-2.5 text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors cursor-pointer"
                >
                  تراجع
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* MODAL: FULL BOOKING DELETION & FINANCIAL VOIDING */}
      {deletingBooking && (() => {
        const b = deletingBooking;
        const paidDeposit = getBookingTotalAdvances(b);
        const bookingNum = b.bookingCode || b.id;

        return (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-[70] flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
            <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full p-6 space-y-4 animate-in fade-in zoom-in duration-150 my-auto border border-rose-100" dir="rtl">
              <div className="flex items-center gap-3 border-b border-slate-100 pb-3">
                <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center font-bold shrink-0">
                  <Trash2 size={24} />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900">حذف الحجز وتصفير الأثر المالي</h3>
                  <p className="text-xs text-rose-600 font-bold mt-0.5">حذف نهائي لا رجعة فيه (Financial Voiding)</p>
                </div>
              </div>

              <div className="bg-rose-50/70 border border-rose-200 rounded-2xl p-4 space-y-2 text-xs text-rose-900 leading-relaxed">
                <p className="font-black text-rose-800">
                  هل أنت متأكد من حذف الحجز رقم #{bookingNum} للعميل ({b.clientName}) نهائياً؟
                </p>
                {paidDeposit > 0 ? (
                  <p className="text-[11px] text-rose-700 flex items-start gap-1.5">
                    <AlertTriangle size={14} className="text-rose-600 shrink-0 mt-0.5" />
                    <span><strong>زوال الأثر المالي التام:</strong> يحتوي هذا الحجز على عربون مسدد بقيمة <strong>({paidDeposit} {settings.currency})</strong>. سيقوم النظام بحذف وتصفير كافة حركات القبض والمصروفات المسترجعة المرتبطة بهذا الحجز من الخزينة، الدرج، مبيعات اليوم، والتقارير المالية كمعاملة ذرية واحدة.</span>
                  </p>
                ) : (
                  <p className="text-[11px] text-slate-600">
                    سيتم مسح الحجز وتذكرة الانتظار المرتبطة به نهائياً من قاعدة البيانات.
                  </p>
                )}
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={confirmDeleteBooking}
                  disabled={isProcessingDeletion}
                  className="flex-1 py-2.5 rounded-xl text-xs font-black text-white bg-rose-600 hover:bg-rose-700 shadow-md shadow-rose-600/20 transition-all cursor-pointer flex items-center justify-center gap-1.5"
                >
                  {isProcessingDeletion ? 'جارٍ الحذف والتصفير...' : 'نعم، حذف الحجز وتصفير الأثر المالي'}
                </button>
                <button
                  type="button"
                  onClick={() => setDeletingBooking(null)}
                  disabled={isProcessingDeletion}
                  className="px-4 py-2.5 text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors cursor-pointer"
                >
                  إلغاء
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* QUICK ADVANCE PAYMENT MODAL */}
      {showQuickAdvanceModal && selectedBookingDetails && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-[60] flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-sm w-full p-5 space-y-4 animate-in fade-in zoom-in duration-150" dir="rtl">
            <div className="flex justify-between items-center border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold">
                  <Banknote size={18} />
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-900">سداد دفعة مقدمة (عربون)</h3>
                  <p className="text-[11px] text-slate-500 font-mono">حجز #{selectedBookingDetails.bookingCode || selectedBookingDetails.id}</p>
                </div>
              </div>
              <button
                onClick={() => setShowQuickAdvanceModal(false)}
                className="w-7 h-7 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X size={14} />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1 flex items-center gap-1">
                  <DollarSign size={13} className="text-emerald-600" />
                  <span>المبلغ المدفوع *</span>
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="1"
                  value={quickAdvAmount}
                  onChange={e => setQuickAdvAmount(e.target.value === '' ? '' : parseFloat(e.target.value))}
                  placeholder="أدخل مبلغ العربون..."
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm font-mono font-bold focus:border-emerald-600 outline-none"
                  autoFocus
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1 flex items-center gap-1">
                  <CreditCard size={14} className="text-emerald-600" />
                  <span>طريقة الدفع *</span>
                </label>
                <select
                  value={quickAdvTreasury || availableTreasuries[0]?.id || 'cash'}
                  onChange={e => setQuickAdvTreasury(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-bold focus:border-emerald-600 outline-none"
                >
                  {availableTreasuries.map(t => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1 flex items-center gap-1">
                  <CalendarIcon size={13} className="text-emerald-600" />
                  <span>تاريخ سداد العربون *</span>
                </label>
                <input
                  type="date"
                  value={quickAdvDate}
                  onChange={e => setQuickAdvDate(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-mono font-bold focus:border-emerald-600 outline-none"
                />
                <span className="text-[10px] text-slate-400 mt-0.5 block">يدخل الحساب المالي ليوم السداد فقط</span>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">ملاحظات / مرجع الإيصال</label>
                <input
                  type="text"
                  value={quickAdvNotes}
                  onChange={e => setQuickAdvNotes(e.target.value)}
                  placeholder="مثلاً: تحويل بنكي على الراجحي..."
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs focus:border-emerald-600 outline-none"
                />
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100 flex gap-2">
              <button
                type="button"
                onClick={() => setShowQuickAdvanceModal(false)}
                className="flex-1 py-2 text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleSaveQuickAdvance}
                disabled={!quickAdvAmount || Number(quickAdvAmount) <= 0}
                className="flex-1 py-2 text-xs font-black text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-xl cursor-pointer shadow-xs"
              >
                تأكيد وتسجيل السداد
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* ADD / EDIT BOOKING MODAL */}
      {/* ========================================================================= */}
      {showAddModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center z-50 p-2 sm:p-4 md:p-6 overflow-y-auto">
          <div className="bg-white rounded-2xl sm:rounded-3xl shadow-2xl w-full max-w-5xl overflow-hidden flex flex-col max-h-[92vh] sm:max-h-[90vh] my-auto animate-in fade-in zoom-in duration-150" dir="rtl">
            <div className="flex justify-between items-center px-4 py-3.5 sm:px-6 sm:py-4 border-b border-slate-100 bg-slate-50/70 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold shadow-xs">
                  <CalendarIcon size={20} />
                </div>
                <div>
                  <h2 className="text-sm sm:text-base font-black text-slate-900">
                    {editingBooking ? 'تعديل بيانات الحجز' : 'حجز موعد جديد'}
                  </h2>
                  <p className="text-[10px] sm:text-[11px] text-slate-500 font-medium">
                    تسجيل وتنسيق المواعيد مع ربط الخدمات والمنتجات والعربون
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowAddModal(false)}
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-500 hover:text-slate-800 transition-colors cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-3 sm:p-5 md:p-6 overflow-y-auto space-y-4">
              {/* Audit Banner in Edit Mode */}
              {editingBooking && (
                <div className="bg-indigo-50/70 border border-indigo-200/80 rounded-2xl p-3 text-xs flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2 text-slate-700 flex-wrap">
                    <span className="font-bold text-slate-600">تاريخ ووقت الإنشاء:</span>
                    <span className="font-mono font-bold text-slate-900 bg-white border border-indigo-100 px-2 py-0.5 rounded-lg" dir="ltr">
                      {formatDateTime(editingBooking.createdAt || (editingBooking as any).created_at)}
                    </span>
                    <span className="text-slate-400">•</span>
                    <span className="font-bold text-slate-600">المستخدم المنشئ:</span>
                    <span className="font-black text-indigo-900 bg-indigo-100/70 border border-indigo-200 px-2 py-0.5 rounded-lg">
                      {editingBooking.createdByName || (editingBooking as any).created_by_name || editingBooking.createdBy || 'غير محدد'}
                    </span>
                  </div>
                  {(editingBooking.updatedByName || (editingBooking as any).updated_by_name) && (
                    <div className="flex items-center gap-1.5 text-slate-600 text-[11px]">
                      <span className="font-bold">آخر تعديل:</span>
                      <span className="font-black text-slate-800">
                        {editingBooking.updatedByName || (editingBooking as any).updated_by_name}
                      </span>
                      {(editingBooking.updatedAt || (editingBooking as any).updated_at) && (
                        <span className="font-mono text-slate-500" dir="ltr">
                          ({formatDateTime(editingBooking.updatedAt || (editingBooking as any).updated_at)})
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* 1. TOP CARD: CLIENT & SCHEDULE INFORMATION */}
              <div className="bg-slate-50/80 p-3 sm:p-4 rounded-2xl border border-slate-200/80 space-y-3">
                {/* Row 1: Phone & Client Name */}
                <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                  {/* Phone with Auto Lookup & Autocomplete Suggestions */}
                  <div className="md:col-span-7 space-y-1.5 relative">
                    <div className="flex items-center justify-between">
                      <label className="block text-xs font-bold text-slate-800 flex items-center gap-1.5">
                        <Phone size={13} className="text-indigo-600" />
                        <span>رقم الموبايل (البحث والإكمال التلقائي) *</span>
                      </label>
                      <div className="flex items-center gap-1.5">
                        {phoneSuggestions.length > 0 && showPhoneSuggestions && (
                          <span className="text-[10px] text-indigo-600 bg-indigo-50 border border-indigo-200/80 px-2 py-0.5 rounded-full font-bold">
                            {phoneSuggestions.length} عميل مطابق
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => openAddClientModal(newBooking.phone, newBooking.clientName)}
                          className="text-[11px] font-black text-indigo-600 hover:text-indigo-800 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200/80 px-2.5 py-0.5 rounded-lg flex items-center gap-1 transition-all cursor-pointer"
                          title="إضافة عميل جديد وتسجيل يوم وشهر الميلاد"
                        >
                          <Plus size={12} />
                          <span>+ عميل جديد</span>
                        </button>
                      </div>
                    </div>

                    <div className="relative">
                      <input
                        type="tel"
                        value={newBooking.phone || ''}
                        onChange={e => handlePhoneChange(e.target.value)}
                        onFocus={() => {
                          if ((newBooking.phone || '').trim().length > 0) {
                            setShowPhoneSuggestions(true);
                          }
                        }}
                        onKeyDown={e => {
                          if (e.key === 'ArrowDown') {
                            e.preventDefault();
                            if (!showPhoneSuggestions) {
                              setShowPhoneSuggestions(true);
                            } else if (phoneSuggestions.length > 0) {
                              setHighlightedPhoneIndex(prev => (prev < phoneSuggestions.length - 1 ? prev + 1 : 0));
                            }
                          } else if (e.key === 'ArrowUp') {
                            e.preventDefault();
                            if (phoneSuggestions.length > 0) {
                              setHighlightedPhoneIndex(prev => (prev > 0 ? prev - 1 : phoneSuggestions.length - 1));
                            }
                          } else if (e.key === 'Enter') {
                            if (showPhoneSuggestions && highlightedPhoneIndex >= 0 && phoneSuggestions[highlightedPhoneIndex]) {
                              e.preventDefault();
                              handleSelectClientSuggestion(phoneSuggestions[highlightedPhoneIndex]);
                            } else if (!matchingClientInfo && (newBooking.phone || '').trim().length >= 8) {
                              e.preventDefault();
                              openAddClientModal(newBooking.phone, newBooking.clientName);
                            }
                          } else if (e.key === 'Escape') {
                            setShowPhoneSuggestions(false);
                          }
                        }}
                        className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2 sm:py-2.5 text-xs sm:text-sm font-mono font-bold focus:border-indigo-600 outline-none text-slate-900 shadow-xs pl-8"
                        placeholder="أدخل رقم الموبايل مثلاً: 05XXXXXXXX"
                        required
                        dir="ltr"
                        autoFocus={!editingBooking}
                      />

                      {/* Clear Input Button */}
                      {Boolean(newBooking.phone) && (
                        <button
                          type="button"
                          onClick={() => {
                            setNewBooking(prev => ({ ...prev, phone: '', clientName: '', customerId: undefined }));
                            setMatchingClientInfo(null);
                            setShowPhoneSuggestions(false);
                            setHighlightedPhoneIndex(-1);
                          }}
                          className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-rose-500 p-1 rounded-md text-xs cursor-pointer transition-colors"
                          title="مسح الرقم"
                        >
                          <X size={12} />
                        </button>
                      )}
                    </div>

                    {/* Dropdown Menu for Phone Autocomplete Suggestions */}
                    {showPhoneSuggestions && phoneSuggestions.length > 0 && (
                      <>
                        <div 
                          className="fixed inset-0 z-40" 
                          onClick={() => setShowPhoneSuggestions(false)} 
                        />
                        <div className="absolute top-full right-0 left-0 mt-1.5 bg-white border border-slate-200 rounded-2xl shadow-2xl z-50 overflow-hidden max-h-72 flex flex-col animate-in fade-in slide-in-from-top-1 duration-150">
                          <div className="p-2.5 bg-slate-50 border-b border-slate-100 flex items-center justify-between text-[11px] font-bold text-slate-600">
                            <span className="flex items-center gap-1.5">
                              <Zap size={13} className="text-amber-500" />
                              <span>اختر العميل لملء بياناته تلقائياً:</span>
                            </span>
                            <span className="text-[10px] text-slate-400 font-normal">
                              ↑ ↓ للتنقل • Enter للاختيار
                            </span>
                          </div>

                          <div className="overflow-y-auto divide-y divide-slate-100 max-h-60 scrollbar-thin">
                            {phoneSuggestions.map((client, idx) => {
                              const isHighlighted = idx === highlightedPhoneIndex;
                              return (
                                <button
                                  key={client.id || `${client.phone}-${idx}`}
                                  type="button"
                                  onMouseDown={e => {
                                    e.preventDefault();
                                    handleSelectClientSuggestion(client);
                                  }}
                                  onMouseEnter={() => setHighlightedPhoneIndex(idx)}
                                  className={`w-full text-right p-2.5 flex items-center justify-between gap-2.5 transition-colors cursor-pointer ${
                                    isHighlighted ? 'bg-indigo-50 text-indigo-950 font-bold' : 'hover:bg-slate-50 text-slate-800'
                                  }`}
                                >
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <div className="w-8 h-8 rounded-xl bg-indigo-100/70 text-indigo-700 flex items-center justify-center font-black text-xs shrink-0">
                                      {client.name ? client.name.charAt(0) : <User size={13} />}
                                    </div>
                                    <div className="min-w-0 text-right">
                                      <p className="font-extrabold text-xs text-slate-900 truncate">{client.name}</p>
                                      <p className="text-[11px] text-slate-500 font-mono" dir="ltr">
                                        {client.phone}
                                      </p>
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-1.5 shrink-0 text-[10px]">
                                    {(Number(client.loyaltyPoints) > 0 || Number(client.cashback) > 0) && (
                                      <span className="bg-emerald-50 text-emerald-800 border border-emerald-200 px-2 py-0.5 rounded-md font-bold">
                                        {Number(client.loyaltyPoints) > 0 ? `${client.loyaltyPoints} نقطة` : ''}
                                        {Number(client.cashback) > 0 ? ` • ${client.cashback} ${settings.currency}` : ''}
                                      </span>
                                    )}
                                    <span className="bg-indigo-600 text-white text-[10px] px-2 py-0.5 rounded-lg font-bold">
                                      اختيار
                                    </span>
                                  </div>
                                </button>
                              );
                            })}
                          </div>

                          <div className="p-2 bg-slate-50 border-t border-slate-100">
                            <button
                              type="button"
                              onMouseDown={e => {
                                e.preventDefault();
                                openAddClientModal(newBooking.phone, newBooking.clientName);
                              }}
                              className="w-full text-center py-2 px-3 bg-indigo-600 hover:bg-indigo-700 text-white font-black text-xs rounded-xl flex items-center justify-center gap-1.5 transition-all shadow-xs cursor-pointer"
                            >
                              <Plus size={14} />
                              <span>تسجيل كعميل جديد (مع تحديد يوم وشهر الميلاد)</span>
                            </button>
                          </div>
                        </div>
                      </>
                    )}

                    {/* Matching Client Found Banner */}
                    {matchingClientInfo ? (
                      <div className="bg-emerald-500/10 border border-emerald-500/30 text-emerald-800 p-2 sm:p-2.5 rounded-xl text-xs flex items-center justify-between animate-in fade-in">
                        <div className="flex items-center gap-2">
                          <Sparkles size={16} className="text-emerald-600 shrink-0" />
                          <div>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <p className="font-black text-emerald-900">عميل مسجل: {matchingClientInfo.name}</p>
                              <span className={`text-[10px] font-bold px-1.5 py-0.2 rounded-md ${
                                matchingClientInfo.clientType === 'foreigner' 
                                  ? 'bg-amber-100 text-amber-900 border border-amber-300' 
                                  : 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                              }`}>
                                {matchingClientInfo.clientType === 'foreigner' ? 'أجنبي' : 'مواطن'}
                              </span>
                            </div>
                            <p className="text-[10px] text-emerald-700 font-bold">
                              نقاط الولاء: {matchingClientInfo.loyaltyPoints || 0} نقطة • الكاش باك: {matchingClientInfo.cashback || 0} {settings.currency}
                              {(matchingClientInfo.dob || (matchingClientInfo.dobDay && matchingClientInfo.dobMonth)) && (
                                <span className="mr-1.5 text-indigo-800 font-black bg-indigo-50 px-1.5 py-0.5 rounded">
                                  • يوم وشهر الميلاد: {matchingClientInfo.dobDay ? `${matchingClientInfo.dobDay}/${matchingClientInfo.dobMonth}` : matchingClientInfo.dob}
                                </span>
                              )}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setNewClientForm({
                                name: matchingClientInfo.name,
                                phone: matchingClientInfo.phone,
                                referredByPhone: matchingClientInfo.referredByPhone || '',
                                dobDay: matchingClientInfo.dobDay || (matchingClientInfo.dob ? matchingClientInfo.dob.split('-')[1] || '' : ''),
                                dobMonth: matchingClientInfo.dobMonth || (matchingClientInfo.dob ? matchingClientInfo.dob.split('-')[0] || '' : ''),
                                clientType: matchingClientInfo.clientType === 'foreigner' ? 'foreigner' : 'citizen'
                              });
                              setShowAddClientModal(true);
                            }}
                            className="text-[10px] text-indigo-700 hover:text-indigo-900 bg-white border border-indigo-200 px-2 py-0.5 rounded-md font-bold transition-colors cursor-pointer"
                            title="تعديل بيانات العميل أو تاريخ الميلاد"
                          >
                            تعديل الميلاد
                          </button>
                          <span className="bg-emerald-600 text-white text-[10px] font-black px-2 py-0.5 rounded-full shrink-0 flex items-center gap-1">
                            <Check size={11} />
                            <span>تم ملء البيانات</span>
                          </span>
                        </div>
                      </div>
                    ) : newBooking.phone && newBooking.phone.trim().length >= 8 ? (
                      <div className="bg-gradient-to-r from-indigo-50 to-blue-50 border border-indigo-200/90 rounded-xl p-2.5 flex items-center justify-between gap-2 text-indigo-900 animate-in fade-in">
                        <div className="flex items-center gap-2">
                          <Sparkles size={16} className="text-indigo-600 shrink-0" />
                          <div>
                            <p className="text-xs font-black text-indigo-950">عميل جديد غير مسجل</p>
                            <p className="text-[10px] text-indigo-700">اضغط لفتح نافذة إضافة العميل وتسجيل يوم وشهر الميلاد فوراً</p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => openAddClientModal(newBooking.phone, newBooking.clientName)}
                          className="bg-indigo-600 hover:bg-indigo-700 text-white font-black text-xs px-3 py-1.5 rounded-lg shadow-xs transition-all flex items-center gap-1.5 shrink-0 cursor-pointer"
                        >
                          <Plus size={13} />
                          <span>إضافة عميل جديد</span>
                        </button>
                      </div>
                    ) : null}
                  </div>

                  {/* Client Name */}
                  <div className="md:col-span-5 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="block text-xs font-bold text-slate-700 flex items-center gap-1.5">
                        <User size={13} className="text-indigo-600" />
                        <span>اسم العميل *</span>
                      </label>
                      {!matchingClientInfo && (
                        <button
                          type="button"
                          onClick={() => openAddClientModal(newBooking.phone, newBooking.clientName)}
                          className="text-[10px] text-indigo-600 hover:text-indigo-800 font-bold cursor-pointer"
                        >
                          + تسجيل ميلاد العميل
                        </button>
                      )}
                    </div>
                    <input
                      type="text"
                      value={newBooking.clientName || ''}
                      onChange={e => setNewBooking({ ...newBooking, clientName: e.target.value })}
                      className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2 sm:py-2.5 text-xs sm:text-sm font-bold focus:border-indigo-600 outline-none shadow-xs text-slate-900"
                      placeholder="اسم العميل..."
                      required
                    />
                  </div>
                </div>

                {/* Row 2: Date, Time, Status, Location */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 sm:gap-3 pt-2 border-t border-slate-200/60">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1 flex items-center justify-between">
                      <span className="flex items-center gap-1">
                        <CalendarIcon size={12} className="text-indigo-600" />
                        <span>تاريخ الموعد *</span>
                      </span>
                      {!editingBooking && shiftData?.isOpen && (
                        <span className="text-[9px] text-emerald-700 font-bold bg-emerald-100/70 px-1 py-0.2 rounded">
                          الوردية
                        </span>
                      )}
                    </label>
                    <input
                      type="date"
                      value={newBooking.date}
                      onChange={e => setNewBooking({ ...newBooking, date: e.target.value })}
                      className="w-full bg-white border border-slate-300 rounded-xl px-2.5 py-1.5 sm:py-2 text-xs font-bold focus:border-indigo-600 outline-none shadow-xs"
                      required={newBooking.status !== 'postponed'}
                    />
                    {newBooking.status === 'postponed' ? (
                      <p className="text-[10px] text-amber-600 font-bold mt-0.5">
                        موعد مفتوح (بدون تاريخ محدد)
                      </p>
                    ) : (!editingBooking && shiftData?.isOpen && (
                      <p className="text-[9px] text-slate-400 mt-0.5 truncate">
                        وردية: {shiftData.date}
                      </p>
                    ))}
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1 flex items-center gap-1">
                      <span>وقت الموعد *</span>
                      <Clock size={12} className="text-slate-400" />
                    </label>
                    <select
                      value={newBooking.time}
                      onChange={e => setNewBooking({ ...newBooking, time: e.target.value })}
                      className="w-full bg-white border border-slate-300 rounded-xl px-2.5 py-1.5 sm:py-2 text-xs font-mono font-bold focus:border-indigo-600 outline-none shadow-xs"
                      required={newBooking.status !== 'postponed'}
                    >
                      {generateSalonTimeSlots(settings).map(t => (
                        <option key={t} value={t}>{t}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">حالة الحجز</label>
                    <select
                      value={newBooking.status}
                      onChange={e => setNewBooking({ ...newBooking, status: e.target.value as any })}
                      className="w-full bg-white border border-slate-300 rounded-xl px-2.5 py-1.5 sm:py-2 text-xs font-bold focus:border-indigo-600 outline-none shadow-xs"
                    >
                      <option value="confirmed">مؤكد</option>
                      <option value="pending">قيد الانتظار</option>
                      <option value="postponed">مؤجل (موعد مفتوح)</option>
                      <option value="completed">مكتمل</option>
                      <option value="cancelled">ملغي</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1 flex items-center justify-between">
                      <span className="flex items-center gap-1">
                        <MapPin size={12} className="text-indigo-600" />
                        <span>مكان الحجز</span>
                      </span>
                      <span className="text-[9px] text-slate-400 font-normal">اختياري</span>
                    </label>
                    <input
                      type="text"
                      list="booking-locations-list"
                      value={newBooking.location || ''}
                      onChange={e => setNewBooking({ ...newBooking, location: e.target.value })}
                      placeholder="داخل الصالون، خارجي..."
                      className="w-full bg-white border border-slate-300 rounded-xl px-2.5 py-1.5 sm:py-2 text-xs font-bold focus:border-indigo-600 outline-none text-slate-800 shadow-xs placeholder:font-normal placeholder:text-slate-400"
                    />
                    <datalist id="booking-locations-list">
                      <option value="داخل الصالون" />
                      <option value="منزل العميل" />
                      <option value="فندق / خارجي" />
                      <option value="قاعة مناسبات" />
                    </datalist>
                  </div>
                </div>

                {/* Row 3: Internal Notes (ملاحظات داخلية خاصة بالإدارة فقط) */}
                <div className="pt-2 border-t border-slate-200/60">
                  <div className="bg-amber-50/70 border border-amber-200/90 rounded-2xl p-2.5 sm:p-3 space-y-1.5 shadow-2xs">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-black text-amber-950 flex items-center gap-1.5">
                        <Lock size={13} className="text-amber-700" />
                        <span>ملاحظات داخلية (خاصة بالإدارة):</span>
                      </label>
                      <span className="text-[10px] font-black text-amber-800 bg-amber-100/90 border border-amber-200/80 px-2 py-0.5 rounded-full flex items-center gap-1">
                        <Lock size={10} className="text-amber-700" />
                        <span>سرية • لا تظهر نهائياً في الإيصال المطبوع</span>
                      </span>
                    </div>
                    <textarea
                      rows={2}
                      value={newBooking.internalNotes || ''}
                      onChange={e => setNewBooking({ ...newBooking, internalNotes: e.target.value })}
                      placeholder="اكتب هنا أي ملاحظات إدارية خاصة بالحجز (مثل: تنبيهات الموظفين، تفضيلات العميل، مستحقات سابقة...) - ملاحظات سرية خاصة بالإدارة فقط ولا تظهر نهائياً في إيصال العميل المطبوع."
                      className="w-full bg-white border border-amber-200/80 rounded-xl p-2.5 text-xs font-medium focus:border-amber-500 focus:ring-1 focus:ring-amber-500 outline-none text-slate-900 placeholder:text-slate-400 placeholder:font-normal resize-none shadow-2xs"
                    />
                  </div>
                </div>
              </div>

              {/* 2. SERVICES, PRODUCTS & ADVANCES RESPONSIVE GRID */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-5 items-start">
                
                {/* RIGHT COLUMN (7 of 12 on desktop): Services & Products Selection and List */}
                <div className="lg:col-span-7 bg-white p-3 sm:p-4 rounded-2xl border border-slate-200/80 shadow-xs space-y-3">
                  <h3 className="text-xs font-black text-slate-800 flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <Scissors size={14} className="text-indigo-600" />
                      <span>الخدمات والمنتجات المطلوبة في الموعد:</span>
                    </span>
                    <span className="text-[10px] text-slate-400 font-normal flex items-center gap-1">
                      <Search size={11} />
                      <span>بحث ذكي وإكمال تلقائي</span>
                    </span>
                  </h3>

                  {/* Switcher: إضافة خدمة / إضافة منتج */}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setItemTypeToAdd('service');
                        setTechToAdd('');
                        setServiceQtyToAdd('1');
                      }}
                      className={`flex-1 py-2 px-3 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                        itemTypeToAdd === 'service'
                          ? 'bg-indigo-600 text-white shadow-sm shadow-indigo-600/20'
                          : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                      }`}
                    >
                      <Scissors size={13} />
                      <span>إضافة خدمة</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setItemTypeToAdd('product');
                        setTechToAdd('');
                        setServiceQtyToAdd('1');
                      }}
                      className={`flex-1 py-2 px-3 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                        itemTypeToAdd === 'product'
                          ? 'bg-indigo-600 text-white shadow-sm shadow-indigo-600/20'
                          : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                      }`}
                    >
                      <ShoppingBag size={14} />
                      <span>إضافة منتج</span>
                    </button>
                  </div>
                  
                  {itemTypeToAdd === 'service' ? (
                    /* ============ FORM: ADD SERVICE ============ */
                    <div className="space-y-2.5 bg-slate-50 p-3 rounded-2xl border border-slate-200">
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                        
                        {/* 1. SERVICE SEARCHABLE AUTOCOMPLETE */}
                        <div className="relative sm:col-span-6">
                          <label className="block text-[11px] font-bold text-slate-700 mb-1">
                            الخدمة (ابحث بالاسم أو السعر) *
                          </label>
                          <div className="relative">
                            <input
                              type="text"
                              value={serviceSearchQuery}
                              onChange={e => {
                                setServiceSearchQuery(e.target.value);
                                setIsServiceDropdownOpen(true);
                                const exactMatch = services.find(s => s.name.toLowerCase() === e.target.value.toLowerCase().trim());
                                if (exactMatch) {
                                  setServiceToAdd(exactMatch.id);
                                } else {
                                  setServiceToAdd('');
                                }
                              }}
                              onFocus={() => setIsServiceDropdownOpen(true)}
                              placeholder="اكتب اسم الخدمة أو السعر..."
                              className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold focus:border-indigo-600 outline-none text-slate-900 shadow-xs"
                            />
                            {serviceSearchQuery && (
                              <button
                                type="button"
                                onClick={() => {
                                  setServiceSearchQuery('');
                                  setServiceToAdd('');
                                  setIsServiceDropdownOpen(true);
                                }}
                                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 rounded-md text-xs cursor-pointer"
                              >
                                <X size={12} />
                              </button>
                            )}
                          </div>

                          {/* Dropdown Menu for Autocomplete */}
                          {isServiceDropdownOpen && (
                            <>
                              <div 
                                className="fixed inset-0 z-40" 
                                onClick={() => setIsServiceDropdownOpen(false)}
                              />
                              <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-slate-200 rounded-2xl shadow-xl z-50 max-h-48 overflow-y-auto p-1.5 space-y-1 text-right">
                                {filteredServicesForBooking.length > 0 ? (
                                  filteredServicesForBooking.map(s => {
                                    const isSelected = serviceToAdd === s.id;
                                    return (
                                      <button
                                        key={s.id}
                                        type="button"
                                        onClick={() => {
                                          setServiceToAdd(s.id);
                                          setServiceSearchQuery(s.name);
                                          setIsServiceDropdownOpen(false);
                                        }}
                                        className={`w-full text-right px-3 py-2 rounded-xl text-xs flex items-center justify-between transition-all cursor-pointer ${
                                          isSelected 
                                            ? 'bg-indigo-50 text-indigo-900 font-black border border-indigo-200' 
                                            : 'hover:bg-slate-100 text-slate-800'
                                        }`}
                                      >
                                        <div className="flex flex-col">
                                          <span className="font-bold">{s.name}</span>
                                          {s.category && (
                                            <span className="text-[10px] text-slate-400">{s.category}</span>
                                          )}
                                        </div>
                                        <div className="flex items-center gap-2">
                                          {Boolean(settings.enableDualPricing && matchingClientInfo?.clientType === 'foreigner' && s.foreignerPrice && Number(s.foreignerPrice) > 0) ? (
                                            <span className="bg-amber-50 text-amber-800 font-mono font-black px-2 py-0.5 rounded-lg text-[11px] border border-amber-200">
                                              {s.foreignerPrice} {settings.currency} (أجنبي)
                                            </span>
                                          ) : (
                                            <span className="bg-emerald-50 text-emerald-700 font-mono font-black px-2 py-0.5 rounded-lg text-[11px] border border-emerald-200">
                                              {s.price} {settings.currency}
                                            </span>
                                          )}
                                          {s.durationMinutes && (
                                            <span className="bg-slate-100 text-slate-500 text-[10px] px-1.5 py-0.5 rounded-md font-medium">
                                              {s.durationMinutes} د
                                            </span>
                                          )}
                                        </div>
                                      </button>
                                    );
                                  })
                                ) : (
                                  <div className="p-3 text-center text-xs text-slate-400">
                                    لا توجد خدمات مطابقة لـ "{serviceSearchQuery}"
                                  </div>
                                )}
                              </div>
                            </>
                          )}
                        </div>

                        {/* 2. EMPLOYEE SELECTOR */}
                        <div className="sm:col-span-4">
                          <label className="block text-[11px] font-bold text-slate-700 mb-1 flex items-center justify-between">
                            <span>الموظف المنفذ</span>
                            <span className="text-[10px] text-slate-400 font-normal">اختياري</span>
                          </label>
                          <select
                            value={techToAdd}
                            onChange={e => setTechToAdd(e.target.value)}
                            className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-indigo-600 shadow-xs"
                          >
                            <option value="">(غير محدد)</option>
                            {employees.filter(e => isBarberEmployee(e)).map(e => (
                              <option key={e.id} value={e.id}>{e.name} ({e.role})</option>
                            ))}
                          </select>
                        </div>

                        {/* 3. QUANTITY INPUT (كتابة مباشرة ورقم افتراضي 1) */}
                        <div className="sm:col-span-2">
                          <label className="block text-[11px] font-bold text-slate-700 mb-1 text-center">
                            الكمية
                          </label>
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={serviceQtyToAdd}
                            onChange={e => setServiceQtyToAdd(e.target.value)}
                            onBlur={() => {
                              const parsed = parseInt(serviceQtyToAdd, 10);
                              if (isNaN(parsed) || parsed < 1) {
                                setServiceQtyToAdd('1');
                              }
                            }}
                            className="w-full bg-white border border-slate-300 rounded-xl px-2 py-2 text-xs font-black text-center outline-none focus:border-indigo-600 shadow-xs font-mono"
                            placeholder="1"
                            title="الكمية المطلوبة (قابلة للكتابة المباشرة)"
                          />
                        </div>
                      </div>

                      {/* Add Service Button */}
                      <button
                        type="button"
                        onClick={addServiceToBooking}
                        disabled={!serviceToAdd}
                        className="w-full bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white py-2 rounded-xl text-xs font-black cursor-pointer shadow-sm transition-all flex items-center justify-center gap-1.5"
                      >
                        <span>+ إضافة الخدمة إلى جدول الموعد {parseInt(serviceQtyToAdd, 10) > 1 ? `(الكمية: ${serviceQtyToAdd})` : ''}</span>
                      </button>
                    </div>
                  ) : (
                    /* ============ FORM: ADD PRODUCT ============ */
                    <div className="space-y-2.5 bg-amber-50/50 p-3 rounded-2xl border border-amber-200/80">
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                        {/* Product Autocomplete */}
                        <div className="relative sm:col-span-6">
                          <label className="block text-[11px] font-bold text-slate-700 mb-1">
                            المنتج (ابحث بالاسم أو الباركود أو السعر) *
                          </label>
                          <div className="relative">
                            <input
                              type="text"
                              value={productSearchQuery}
                              onChange={e => {
                                setProductSearchQuery(e.target.value);
                                setIsProductDropdownOpen(true);
                                const exactMatch = retailProducts.find(p => p.name.toLowerCase() === e.target.value.toLowerCase().trim() || p.barcode === e.target.value.trim());
                                if (exactMatch) {
                                  setProductToAdd(exactMatch.id);
                                } else {
                                  setProductToAdd('');
                                }
                              }}
                              onFocus={() => setIsProductDropdownOpen(true)}
                              placeholder="اكتب اسم المنتج أو الباركود..."
                              className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold focus:border-indigo-600 outline-none text-slate-900 shadow-xs"
                            />
                            {productSearchQuery && (
                              <button
                                type="button"
                                onClick={() => {
                                  setProductSearchQuery('');
                                  setProductToAdd('');
                                  setIsProductDropdownOpen(true);
                                }}
                                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 rounded-md text-xs cursor-pointer"
                              >
                                <X size={12} />
                              </button>
                            )}
                          </div>

                          {/* Dropdown Menu for Product Autocomplete */}
                          {isProductDropdownOpen && (
                            <>
                              <div 
                                className="fixed inset-0 z-40" 
                                onClick={() => setIsProductDropdownOpen(false)}
                              />
                              <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-slate-200 rounded-2xl shadow-xl z-50 max-h-48 overflow-y-auto p-1.5 space-y-1 text-right">
                                {filteredProductsForBooking.length > 0 ? (
                                  filteredProductsForBooking.map(p => {
                                    const isSelected = productToAdd === p.id;
                                    return (
                                      <button
                                        key={p.id}
                                        type="button"
                                        onClick={() => {
                                          setProductToAdd(p.id);
                                          setProductSearchQuery(p.name);
                                          setIsProductDropdownOpen(false);
                                        }}
                                        className={`w-full text-right px-3 py-2 rounded-xl text-xs flex items-center justify-between transition-all cursor-pointer ${
                                          isSelected 
                                            ? 'bg-amber-100 text-amber-900 font-black border border-amber-300' 
                                            : 'hover:bg-slate-100 text-slate-800'
                                        }`}
                                      >
                                        <div className="flex flex-col">
                                          <span className="font-bold flex items-center gap-1.5">
                                            <ShoppingBag size={12} className="text-amber-600" />
                                            <span>{p.name}</span>
                                          </span>
                                          {p.barcode && (
                                            <span className="text-[10px] text-slate-400 font-mono">باركود: {p.barcode}</span>
                                          )}
                                        </div>
                                        <div className="flex items-center gap-2">
                                          <span className="bg-emerald-50 text-emerald-700 font-mono font-black px-2 py-0.5 rounded-lg text-[11px] border border-emerald-200">
                                            {p.sellPrice} {settings.currency}
                                          </span>
                                          {p.stock !== undefined && (
                                            <span className="bg-slate-100 text-slate-600 text-[10px] px-1.5 py-0.5 rounded-md font-medium">
                                              المخزون: {p.stock}
                                            </span>
                                          )}
                                        </div>
                                      </button>
                                    );
                                  })
                                ) : (
                                  <div className="p-3 text-center text-xs text-slate-400">
                                    {retailProducts.length === 0 ? 'لا توجد منتجات متاحة للبيع' : `لا توجد منتجات مطابقة لـ "${productSearchQuery}"`}
                                  </div>
                                )}
                              </div>
                            </>
                          )}
                        </div>

                        {/* Employee / Seller Selector */}
                        <div className="sm:col-span-4">
                          <label className="block text-[11px] font-bold text-slate-700 mb-1 flex items-center justify-between">
                            <span>موظف البيع</span>
                            <span className="text-[10px] text-slate-400 font-normal">اختياري</span>
                          </label>
                          <select
                            value={techToAdd}
                            onChange={e => setTechToAdd(e.target.value)}
                            className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-indigo-600 shadow-xs"
                          >
                            <option value="">(غير محدد)</option>
                            {employees.map(e => (
                              <option key={e.id} value={e.id}>{e.name} ({e.role})</option>
                            ))}
                          </select>
                        </div>

                        {/* Quantity Input (كتابة مباشرة) */}
                        <div className="sm:col-span-2">
                          <label className="block text-[11px] font-bold text-slate-700 mb-1 text-center">
                            الكمية
                          </label>
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={serviceQtyToAdd}
                            onChange={e => setServiceQtyToAdd(e.target.value)}
                            onBlur={() => {
                              const parsed = parseInt(serviceQtyToAdd, 10);
                              if (isNaN(parsed) || parsed < 1) {
                                setServiceQtyToAdd('1');
                              }
                            }}
                            className="w-full bg-white border border-slate-300 rounded-xl px-2 py-2 text-xs font-black text-center outline-none focus:border-indigo-600 shadow-xs font-mono"
                            placeholder="1"
                            title="الكمية المطلوبة (قابلة للكتابة المباشرة)"
                          />
                        </div>
                      </div>

                      {/* Add Product Button */}
                      <button
                        type="button"
                        onClick={addProductToBooking}
                        disabled={!productToAdd}
                        className="w-full bg-amber-600 hover:bg-amber-700 disabled:opacity-40 text-white py-2 rounded-xl text-xs font-black cursor-pointer shadow-sm transition-all flex items-center justify-center gap-1.5"
                      >
                        <ShoppingBag size={14} />
                        <span>+ إضافة المنتج إلى الحجز {parseInt(serviceQtyToAdd, 10) > 1 ? `(الكمية: ${serviceQtyToAdd})` : ''}</span>
                      </button>
                    </div>
                  )}

                  {(() => {
                    const hasServiceDiscounts = (newBooking.services || []).some(s => Number(s.discountValue || 0) > 0);
                    const hasTotalDiscount = Number(newBooking.discountValue || 0) > 0;

                    return (
                      <>
                        {hasTotalDiscount && (
                          <div className="bg-amber-50/90 border border-amber-200 rounded-xl p-2 px-3 text-[11px] text-amber-800 flex items-center justify-between">
                            <div className="flex items-center gap-1.5 font-bold">
                              <AlertTriangle size={14} className="text-amber-600 shrink-0" />
                              <span>خصومات بنود الخدمات والمنتجات معطلة لتفعيل الخصم على إجمالي الحجز (لا يجوز الجمع بين خصمين).</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                const totals = calculateBookingTotals({ ...newBooking, discountValue: 0 });
                                setNewBooking({ ...newBooking, discountValue: 0, totalAmount: totals.netTotal });
                              }}
                              className="font-bold underline text-amber-900 hover:text-amber-950 cursor-pointer text-[10px] whitespace-nowrap mr-2"
                            >
                              مسح خصم الإجمالي
                            </button>
                          </div>
                        )}

                        {/* Services & Products List with Discount per line */}
                        <div className="space-y-2 max-h-64 sm:max-h-72 overflow-y-auto pr-0.5">
                          {newBooking.services?.map(s => {
                            const isProduct = s.type === 'product';
                            const qty = Math.max(1, Number(s.quantity) || 1);
                            const lineDisc = calculateServiceLineDiscount(s);
                            const lineFinal = calculateServiceLinePrice(s);
                            const lineGross = Number(s.price || 0) * qty;
                            return (
                              <div key={s.id} className="bg-slate-50 p-2.5 rounded-xl border border-slate-200/80 text-xs space-y-1.5">
                                <div className="flex flex-wrap justify-between items-start gap-2">
                                  <div>
                                    <div className="font-bold text-slate-900 flex flex-wrap items-center gap-1.5">
                                      {isProduct ? (
                                        <span className="text-[10px] bg-amber-100 text-amber-800 font-bold px-1.5 py-0.5 rounded-md flex items-center gap-1">
                                          <ShoppingBag size={10} />
                                          <span>منتج</span>
                                        </span>
                                      ) : (
                                        <span className="text-[10px] bg-indigo-50 text-indigo-700 font-bold px-1.5 py-0.5 rounded-md">
                                          خدمة
                                        </span>
                                      )}
                                      <span>{s.serviceName}</span>
                                      {qty > 1 && (
                                        <span className="text-[10px] bg-indigo-100 text-indigo-800 font-bold px-1.5 py-0.2 rounded-md">
                                          ×{qty}
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-[10px] text-slate-500">
                                      {isProduct ? 'البائع:' : 'الفني:'} {s.technicianName}
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-2 mr-auto">
                                    {/* تعديل الكمية مباشرة بالكتابة */}
                                    <div className="flex items-center gap-1 bg-white px-2 py-0.5 rounded-lg border border-slate-200 shadow-2xs" title="تعديل الكمية مباشرة بالكتابة">
                                      <span className="text-[10px] text-slate-500 font-bold">الكمية:</span>
                                      <input
                                        type="number"
                                        min="1"
                                        step="1"
                                        value={s.quantity ?? 1}
                                        onChange={e => {
                                          const parsed = parseInt(e.target.value, 10);
                                          const qVal = isNaN(parsed) ? 1 : Math.max(1, parsed);
                                          const updated = (newBooking.services || []).map(sx => sx.id === s.id ? { ...sx, quantity: qVal } : sx);
                                          const totals = calculateBookingTotals({ ...newBooking, services: updated });
                                          setNewBooking({ ...newBooking, services: updated, totalAmount: totals.netTotal });
                                        }}
                                        className="w-12 border border-slate-200 rounded px-1 text-center font-mono font-bold text-xs outline-none focus:border-indigo-600"
                                      />
                                    </div>
                                    {/* تعديل سعر الخدمة داخل الحجز فقط بالقلم */}
                                    {editingPriceServiceId === s.id ? (
                                      <div className="flex items-center gap-1 bg-white px-2 py-0.5 rounded-lg border border-indigo-400 shadow-2xs">
                                        <span className="text-[10px] text-indigo-700 font-bold">السعر:</span>
                                        <input
                                          type="number"
                                          min="0"
                                          step="any"
                                          autoFocus
                                          value={editingPriceValue}
                                          onChange={e => setEditingPriceValue(e.target.value)}
                                          onKeyDown={e => {
                                            if (e.key === 'Enter') {
                                              e.preventDefault();
                                              handleSaveCustomServicePrice(s.id);
                                            } else if (e.key === 'Escape') {
                                              e.preventDefault();
                                              handleCancelEditPrice();
                                            }
                                          }}
                                          className="w-16 border border-indigo-200 rounded px-1 text-center font-mono font-bold text-xs outline-none focus:border-indigo-600"
                                          placeholder="0"
                                          title="تعديل سعر الوحدة لهذا الحجز فقط"
                                        />
                                        <button
                                          type="button"
                                          onClick={() => handleSaveCustomServicePrice(s.id)}
                                          className="text-emerald-600 hover:text-emerald-700 p-0.5 rounded hover:bg-emerald-50 cursor-pointer"
                                          title="حفظ السعر الجديد لهذا الحجز"
                                        >
                                          <Check size={14} className="stroke-[2.5]" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={handleCancelEditPrice}
                                          className="text-slate-400 hover:text-slate-600 p-0.5 rounded hover:bg-slate-100 cursor-pointer"
                                          title="إلغاء التعديل"
                                        >
                                          <X size={13} />
                                        </button>
                                      </div>
                                    ) : (
                                      <div className="flex items-center gap-1">
                                        <div className="flex items-center gap-1 font-mono font-bold text-slate-700">
                                          <span>{lineGross.toFixed(2)} {settings.currency}</span>
                                          {qty > 1 && (
                                            <span className="text-[10px] text-slate-400 font-normal">
                                              ({Number(s.price || 0).toFixed(2)}/وحدة)
                                            </span>
                                          )}
                                        </div>
                                        {s.isCustomPrice && (
                                          <span className="text-[9px] bg-amber-100 text-amber-800 font-bold px-1.5 py-0.2 rounded-md border border-amber-200" title="سعر مخصص لهذا الحجز مع بقاء السعر الأساسي للخدمة دون تغيير">
                                            معدل
                                          </span>
                                        )}
                                        <button
                                          type="button"
                                          onClick={() => handleStartEditPrice(s)}
                                          className="text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 p-1 rounded-md transition-colors cursor-pointer"
                                          title="تعديل سعر الخدمة في هذا الحجز فقط (قلم التعديل)"
                                        >
                                          <Pencil size={13} />
                                        </button>
                                      </div>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const updated = newBooking.services?.filter(sx => sx.id !== s.id) || [];
                                        const totals = calculateBookingTotals({ ...newBooking, services: updated });
                                        setNewBooking({
                                          ...newBooking,
                                          services: updated,
                                          totalAmount: totals.netTotal
                                        });
                                      }}
                                      className="text-rose-500 hover:text-rose-700 cursor-pointer p-0.5"
                                      title={isProduct ? "حذف المنتج" : "حذف الخدمة"}
                                    >
                                      <X size={14} />
                                    </button>
                                  </div>
                                </div>

                                {/* خصم سطر الخدمة أو المنتج */}
                                <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-200/60 bg-white/70 px-2 py-1 rounded-lg">
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-[11px] font-bold text-slate-600">خصم السطر:</span>
                                    <input
                                      type="number"
                                      min="0"
                                      step="0.5"
                                      disabled={hasTotalDiscount}
                                      value={s.discountValue ?? ''}
                                      onChange={e => {
                                        const val = e.target.value === '' ? 0 : parseFloat(e.target.value);
                                        const updated = (newBooking.services || []).map(sx => sx.id === s.id ? { ...sx, discountValue: val } : sx);
                                        const totals = calculateBookingTotals({ ...newBooking, services: updated, discountValue: 0 });
                                        setNewBooking({ ...newBooking, services: updated, discountValue: 0, totalAmount: totals.netTotal });
                                      }}
                                      placeholder="0"
                                      title={hasTotalDiscount ? "معطل: تم تطبيق خصم عام على إجمالي الحجز (لا يجوز الجمع بين خصمين)" : undefined}
                                      className={`w-14 border rounded px-1.5 py-0.5 text-xs text-center font-mono font-bold outline-none ${
                                        hasTotalDiscount
                                          ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                                          : 'bg-white border-slate-300 focus:border-indigo-600'
                                      }`}
                                    />
                                    <button
                                      type="button"
                                      disabled={hasTotalDiscount}
                                      onClick={() => {
                                        const nextType = s.discountType === 'percentage' ? 'fixed' : 'percentage';
                                        const updated = (newBooking.services || []).map(sx => sx.id === s.id ? { ...sx, discountType: nextType } : sx);
                                        const totals = calculateBookingTotals({ ...newBooking, services: updated, discountValue: 0 });
                                        setNewBooking({ ...newBooking, services: updated, discountValue: 0, totalAmount: totals.netTotal });
                                      }}
                                      className={`px-1.5 py-0.5 text-[10px] font-bold rounded border ${
                                        hasTotalDiscount
                                          ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed opacity-60'
                                          : 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-700 cursor-pointer'
                                      }`}
                                      title={hasTotalDiscount ? "معطل: تم تطبيق خصم عام على إجمالي الحجز" : "تبديل الخصم: نسبة مئوية أو مبلغ ثابت"}
                                    >
                                      {s.discountType === 'percentage' ? '%' : settings.currency}
                                    </button>
                                  </div>
                                  <div className="text-[11px] font-bold text-slate-700">
                                    الصافي: <span className="font-mono text-emerald-700 font-black">{lineFinal.toFixed(2)} {settings.currency}</span>
                                    {lineDisc > 0 && (
                                      <span className="text-[10px] text-rose-500 mr-1 font-mono">(-{lineDisc.toFixed(2)})</span>
                                    )}
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                          {(!newBooking.services || newBooking.services.length === 0) && (
                            <div className="text-center text-xs text-slate-400 py-4 bg-slate-50/50 rounded-xl border border-dashed border-slate-200">
                              لم يتم إضافة أي خدمات أو منتجات بعد
                            </div>
                          )}
                        </div>

                        {/* خصم إضافي على إجمالي الحجز (نسبة أو مبلغ) */}
                        {(newBooking.services || []).length > 0 && (
                          hasServiceDiscounts ? (
                            <div className="bg-amber-50/80 p-2.5 rounded-xl border border-amber-200 space-y-1.5 text-xs">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="font-bold text-amber-900 flex items-center gap-1.5">
                                  <Tag size={13} className="text-amber-700" />
                                  <span>خصم إجمالي الحجز (مبلغ أو نسبة):</span>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <input
                                    type="number"
                                    disabled={true}
                                    value=""
                                    placeholder="معطل"
                                    className="w-16 bg-slate-100 border border-slate-200 text-slate-400 rounded-lg px-2 py-1 text-xs text-center font-mono font-bold cursor-not-allowed outline-none"
                                  />
                                  <span className="px-2 py-1 text-[11px] font-bold rounded-lg bg-slate-100 border border-slate-200 text-slate-400 cursor-not-allowed">
                                    {newBooking.discountType === 'percentage' ? '%' : settings.currency}
                                  </span>
                                </div>
                              </div>
                              <div className="text-[11px] text-amber-800 flex items-center justify-between pt-1 border-t border-amber-200/60 font-bold">
                                <span className="flex items-center gap-1">
                                  <AlertTriangle size={13} className="text-amber-700 shrink-0" />
                                  <span>لا يمكن تطبيق خصم إجمالي لوجود خصم على مستوى الخدمات أو المنتجات (لا يجوز الجمع بين خصمين).</span>
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const clearedServices = (newBooking.services || []).map(sx => ({ ...sx, discountValue: 0 }));
                                    const totals = calculateBookingTotals({ ...newBooking, services: clearedServices });
                                    setNewBooking({ ...newBooking, services: clearedServices, totalAmount: totals.netTotal });
                                  }}
                                  className="font-bold underline text-amber-900 hover:text-amber-950 cursor-pointer text-[10px] whitespace-nowrap mr-2"
                                >
                                  مسح خصومات البنود
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="bg-indigo-50/50 p-2.5 rounded-xl border border-indigo-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                              <div className="font-bold text-indigo-950 flex items-center gap-1.5">
                                <Tag size={13} className="text-indigo-600" />
                                <span>خصم على إجمالي الحجز (مبلغ أو نسبة):</span>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="number"
                                  min="0"
                                  step="0.5"
                                  value={newBooking.discountValue ?? ''}
                                  onChange={e => {
                                    const val = e.target.value === '' ? 0 : parseFloat(e.target.value);
                                    const clearedServices = (newBooking.services || []).map(sx => ({ ...sx, discountValue: 0 }));
                                    const totals = calculateBookingTotals({ ...newBooking, services: clearedServices, discountValue: val });
                                    setNewBooking({ ...newBooking, services: clearedServices, discountValue: val, totalAmount: totals.netTotal });
                                  }}
                                  placeholder="0"
                                  className="w-16 bg-white border border-indigo-200 rounded-lg px-2 py-1 text-xs text-center font-mono font-bold focus:border-indigo-600 outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    const nextType = newBooking.discountType === 'percentage' ? 'fixed' : 'percentage';
                                    const totals = calculateBookingTotals({ ...newBooking, discountType: nextType });
                                    setNewBooking({ ...newBooking, discountType: nextType, totalAmount: totals.netTotal });
                                  }}
                                  className="px-2 py-1 text-[11px] font-bold rounded-lg bg-indigo-100 border border-indigo-200 text-indigo-800 hover:bg-indigo-200 cursor-pointer transition-colors"
                                  title="تبديل نوع الخصم: نسبة مئوية أو مبلغ ثابت"
                                >
                                  {newBooking.discountType === 'percentage' ? 'نسبة مئوية (%)' : `مبلغ ثابت (${settings.currency})`}
                                </button>
                              </div>
                            </div>
                          )
                        )}
                      </>
                    );
                  })()}
                </div>

                {/* LEFT COLUMN (5 of 12 on desktop): Advance Payments & Financial Summary */}
                <div className="lg:col-span-5 space-y-3">
                  {/* ADVANCE PAYMENTS SECTION (العربون والدفعات المقدمة) */}
                  <div className="bg-emerald-50/50 p-3.5 rounded-2xl border border-emerald-200 shadow-xs space-y-3">
                    <div className="flex justify-between items-center">
                      <label className="text-xs font-black text-emerald-950 flex items-center gap-1.5">
                        <Banknote size={16} className="text-emerald-700" />
                        <span>العربون والدفعات المقدمة (سداد مسبق)</span>
                      </label>
                      <span className="text-[10px] bg-emerald-100 text-emerald-800 font-bold px-2 py-0.5 rounded-md">
                        اختياري
                      </span>
                    </div>

                    {/* Form inputs for new advance */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1 flex items-center gap-1">
                          <DollarSign size={12} className="text-emerald-600" />
                          <span>المبلغ المدفوع *</span>
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="1"
                          value={advAmountInput}
                          onChange={e => setAdvAmountInput(e.target.value === '' ? '' : parseFloat(e.target.value))}
                          placeholder="أدخل مبلغ العربون..."
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-1.5 text-xs font-mono font-bold focus:border-emerald-600 outline-none shadow-xs"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1 flex items-center gap-1">
                          <CreditCard size={13} className="text-emerald-600" />
                          <span>طريقة الدفع *</span>
                        </label>
                        <select
                          value={advTreasuryInput || availableTreasuries[0]?.id || 'cash'}
                          onChange={e => setAdvTreasuryInput(e.target.value)}
                          className="w-full bg-white border border-slate-300 rounded-xl px-2.5 py-1.5 text-xs font-bold focus:border-emerald-600 outline-none shadow-xs"
                        >
                          {availableTreasuries.map(t => (
                            <option key={t.id} value={t.id}>{t.name}</option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1 flex items-center gap-1">
                          <CalendarIcon size={12} className="text-emerald-600" />
                          <span>تاريخ السداد *</span>
                        </label>
                        <input
                          type="date"
                          value={advDateInput}
                          onChange={e => setAdvDateInput(e.target.value)}
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-1.5 text-xs font-mono font-bold focus:border-emerald-600 outline-none shadow-xs"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">ملاحظات على الدفعة</label>
                        <input
                          type="text"
                          value={advNotesInput}
                          onChange={e => setAdvNotesInput(e.target.value)}
                          placeholder="مثلاً: تحويل بنكي..."
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-1.5 text-xs focus:border-emerald-600 outline-none shadow-xs"
                        />
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleAddAdvanceInModal}
                      disabled={!advAmountInput || Number(advAmountInput) <= 0}
                      className="w-full bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white py-2 rounded-xl text-xs font-black cursor-pointer shadow-xs transition-all flex items-center justify-center gap-1.5"
                    >
                      <Plus size={14} />
                      <span>+ إضافة الدفعة المقدمة إلى الحجز</span>
                    </button>

                    {/* Advances List */}
                    {(newBooking.advancePayments || []).length > 0 && (
                      <div className="space-y-1.5 max-h-40 overflow-y-auto pt-1">
                        {newBooking.advancePayments?.map(adv => (
                          <div key={adv.id} className="flex justify-between items-center bg-white p-2 rounded-xl border border-emerald-100 text-xs shadow-2xs">
                            <div>
                              <div className="font-bold text-slate-900 flex items-center gap-1.5">
                                <span className="font-mono text-emerald-700 font-black">{Number(adv.amount || 0).toFixed(2)} {settings.currency}</span>
                                <span className="text-[10px] bg-emerald-50 text-emerald-800 border border-emerald-200 px-1.5 py-0.2 rounded font-bold flex items-center gap-1">
                                  <CreditCard size={11} />
                                  <span>{adv.treasuryName || 'طريقة الدفع'}</span>
                                </span>
                              </div>
                              <div className="text-[10px] text-slate-500 font-mono">
                                تاريخ: {adv.date} {adv.notes ? `• ${adv.notes}` : ''}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleRemoveAdvanceInModal(adv.id)}
                              className="text-rose-500 hover:text-rose-700 cursor-pointer p-1"
                              title="حذف هذه الدفعة"
                            >
                              <X size={14} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Financial Balance Summary Card */}
                  {(() => {
                    const totals = calculateBookingTotals(newBooking);
                    return (
                      <div className="bg-slate-50 p-3 sm:p-3.5 rounded-2xl border border-slate-200 text-xs space-y-2">
                        <h4 className="font-black text-slate-800 flex items-center gap-1.5">
                          <BarChart3 size={14} className="text-indigo-600" />
                          <span>ملخص المبالغ المالية للموعد:</span>
                        </h4>
                        <div className="space-y-1.5 text-slate-600 font-medium">
                          <div className="flex justify-between items-center">
                            <span>إجمالي البنود:</span>
                            <span className="font-mono font-bold text-slate-900">{totals.grossServices.toFixed(2)} {settings.currency}</span>
                          </div>
                          {totals.totalDiscounts > 0 && (
                            <div className="flex justify-between items-center text-rose-600 font-bold">
                              <span>إجمالي الخصومات:</span>
                              <span className="font-mono">-{totals.totalDiscounts.toFixed(2)} {settings.currency}</span>
                            </div>
                          )}
                          <div className="flex justify-between items-center pt-1 border-t border-slate-200/80 font-black text-indigo-950">
                            <span>المبلغ الصافي:</span>
                            <span className="font-mono text-sm text-indigo-600">{totals.netTotal.toFixed(2)} {settings.currency}</span>
                          </div>
                          {totals.advances > 0 && (
                            <div className="flex justify-between items-center text-emerald-700 font-bold">
                              <span>العربون المسدد مسبقاً:</span>
                              <span className="font-mono">-{totals.advances.toFixed(2)} {settings.currency}</span>
                            </div>
                          )}
                          <div className="flex justify-between items-center pt-1 border-t border-slate-200/80 font-black text-slate-900 bg-white p-2 rounded-xl border border-indigo-100">
                            <span>المتبقي للتحصيل عند الحضور:</span>
                            <span className="font-mono text-sm text-emerald-600">{totals.remaining.toFixed(2)} {settings.currency}</span>
                          </div>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              </div>
            </div>

            <div className="p-3 sm:p-4.5 border-t border-slate-100 bg-slate-50/95 flex flex-col sm:flex-row justify-between items-stretch sm:items-center gap-3 shrink-0">
              {(() => {
                const totals = calculateBookingTotals(newBooking);
                return (
                  <div className="space-y-1">
                    <div className="text-xs font-bold text-slate-600 flex flex-wrap items-center gap-1.5 sm:gap-2">
                      <span>إجمالي الخدمات: <span className="font-mono text-slate-900 font-bold">{totals.grossServices.toFixed(2)} {settings.currency}</span></span>
                      {totals.totalDiscounts > 0 && (
                        <span className="text-rose-600 font-mono font-bold text-[11px]">
                          (إجمالي الخصم: -{totals.totalDiscounts.toFixed(2)})
                        </span>
                      )}
                      <span className="hidden sm:inline text-slate-300">|</span>
                      <span className="text-indigo-900 font-black">
                        الصافي: <span className="font-mono text-sm text-indigo-700">{totals.netTotal.toFixed(2)} {settings.currency}</span>
                      </span>
                    </div>
                    {((newBooking.advancePayments || []).length > 0) && (
                      <div className="text-xs font-bold text-emerald-700 flex flex-wrap items-center gap-1.5 sm:gap-2">
                        <span>العربون: -{totals.advances.toFixed(2)} {settings.currency}</span>
                        <span className="hidden sm:inline text-slate-300">|</span>
                        <span className="text-indigo-700 font-black">
                          المتبقي للدفع: {totals.remaining.toFixed(2)} {settings.currency}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })()}
              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                {settings.whatsappEnabled !== false && (
                  <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 select-none cursor-pointer bg-emerald-50/70 border border-emerald-200 px-3 py-2 rounded-xl hover:bg-emerald-100/70 transition-colors">
                    <input
                      type="checkbox"
                      checked={sendWhatsAppOnSave}
                      onChange={(e) => setSendWhatsAppOnSave(e.target.checked)}
                      className="rounded text-emerald-600 focus:ring-emerald-500 w-3.5 h-3.5 cursor-pointer"
                    />
                    <span className="flex items-center gap-1 text-emerald-900 font-bold">
                      <span>{editingBooking ? 'إرسال إيصال الحجز المعدل (PDF) عبر الواتساب' : 'إرسال إيصال الحجز (PDF) عبر الواتساب'}</span>
                    </span>
                  </label>
                )}
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="flex-1 sm:flex-initial px-4 py-2 text-xs font-bold text-slate-600 bg-white border border-slate-200 hover:bg-slate-100 rounded-xl cursor-pointer transition-colors"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  onClick={saveBooking}
                  disabled={isSubmittingBooking}
                  className="flex-1 sm:flex-initial px-5 py-2 text-xs font-black text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 disabled:cursor-not-allowed rounded-xl shadow-sm cursor-pointer transition-all active:scale-98 flex items-center justify-center gap-1.5"
                >
                  {isSubmittingBooking ? (
                    <>
                      <span className="inline-block animate-spin">⏳</span>
                      <span>جارٍ الحفظ...</span>
                    </>
                  ) : (
                    <span>{editingBooking ? 'حفظ وتثبيت التعديلات' : 'حفظ وتأكيد الحجز'}</span>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* ADD NEW CLIENT MODAL DIRECTLY FROM BOOKING (نافذة إضافة عميل جديد المعتادة) */}
      {/* ========================================================================= */}
      {showAddClientModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[60] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 border border-slate-200" dir="rtl">
            <div className="p-4 border-b border-slate-100 flex justify-between items-center bg-slate-50">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center">
                  <User size={18} />
                </div>
                <h3 className="font-bold text-base sm:text-lg text-slate-800">إضافة عميل جديد للحجز</h3>
              </div>
              <button 
                type="button"
                onClick={() => setShowAddClientModal(false)} 
                className="text-slate-400 hover:text-red-500 transition-colors p-1 rounded-lg cursor-pointer"
              >
                <X size={20}/>
              </button>
            </div>
            
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-xs sm:text-sm font-bold text-slate-700 mb-1">اسم العميل *</label>
                <input 
                  type="text"
                  value={newClientForm.name}
                  onChange={(e) => setNewClientForm({...newClientForm, name: e.target.value})}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-4 py-2 outline-none focus:border-indigo-600 font-bold text-slate-800 text-sm"
                  placeholder="اسم العميل الكامل..."
                  autoFocus
                />
              </div>
              <div>
                <label className="block text-xs sm:text-sm font-bold text-slate-700 mb-1">رقم الجوال *</label>
                <input 
                  type="text"
                  value={newClientForm.phone}
                  onChange={(e) => setNewClientForm({...newClientForm, phone: e.target.value})}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-4 py-2 outline-none focus:border-indigo-600 font-mono font-bold text-slate-800 text-sm"
                  placeholder="05XXXXXXXX"
                  dir="ltr"
                />
              </div>
              <div>
                <label className="block text-xs sm:text-sm font-bold text-amber-700 mb-1 flex items-center justify-between">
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
                      className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-red-500 p-1 rounded-full transition-colors cursor-pointer"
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
                <label className="block text-xs sm:text-sm font-bold text-slate-700 mb-1 flex items-center gap-1.5">
                  <CalendarIcon size={14} className="text-indigo-600" />
                  <span>تاريخ الميلاد (يوم وشهر الميلاد)</span>
                </label>
                <div className="flex gap-3">
                  <select 
                    value={newClientForm.dobDay}
                    onChange={(e) => setNewClientForm({...newClientForm, dobDay: e.target.value})}
                    className="flex-1 bg-slate-50 border border-slate-200 rounded-lg px-4 py-2 outline-none focus:border-indigo-600 font-bold text-slate-800 text-sm"
                  >
                    <option value="">اليوم</option>
                    {Array.from({length: 31}, (_, i) => i + 1).map(d => (
                      <option key={d} value={d.toString().padStart(2, '0')}>{d}</option>
                    ))}
                  </select>
                  <select 
                    value={newClientForm.dobMonth}
                    onChange={(e) => setNewClientForm({...newClientForm, dobMonth: e.target.value})}
                    className="flex-1 bg-slate-50 border border-slate-200 rounded-lg px-4 py-2 outline-none focus:border-indigo-600 font-bold text-slate-800 text-sm"
                  >
                    <option value="">الشهر</option>
                    {Array.from({length: 12}, (_, i) => i + 1).map(m => (
                      <option key={m} value={m.toString().padStart(2, '0')}>{m}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs sm:text-sm font-bold text-slate-700 mb-1.5 flex items-center gap-1.5">
                  <User size={14} className="text-indigo-600" />
                  <span>نوع العميل / الصفة (مواطن - أجنبي) *</span>
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setNewClientForm({...newClientForm, clientType: 'citizen'})}
                    className={`py-2 px-3 rounded-xl font-black text-xs flex items-center justify-center gap-1.5 border transition-all cursor-pointer ${
                      newClientForm.clientType !== 'foreigner'
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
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
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <Check size={13} className={newClientForm.clientType === 'foreigner' ? 'opacity-100' : 'opacity-0'} />
                    <span>أجنبي</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="p-4 border-t border-slate-100 bg-slate-50 flex gap-2">
              <button 
                type="button"
                onClick={() => setShowAddClientModal(false)}
                className="flex-1 bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 font-bold py-2.5 rounded-xl transition-colors text-sm cursor-pointer"
              >
                إلغاء
              </button>
              <button 
                type="button"
                onClick={handleSaveNewClientFromBooking}
                className="flex-2 bg-indigo-600 hover:bg-indigo-700 text-white font-black py-2.5 rounded-xl transition-colors shadow-md shadow-indigo-600/20 text-sm flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Check size={16} />
                <span>حفظ العميل وتثبيته بالحجز</span>
              </button>
            </div>
          </div>
        </div>
      )}


      {/* ========================================================================= */}
      {/* ========================================================================= */}
      {/* ENLARGED BOOKING AVAILABILITY & RULES MODAL (إدارة السعة والمواعيد والأيام) */}
      {/* ========================================================================= */}
      {showRulesModal && (
        <div className="fixed inset-0 bg-slate-900/70 backdrop-blur-md z-50 flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
          <div className="bg-white rounded-3xl shadow-2xl max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 border border-slate-200 my-auto">
            {/* 1. Modal Header */}
            <div className="p-5 sm:p-6 border-b border-slate-100 flex justify-between items-center bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white">
              <div className="flex items-center gap-3.5">
                <div className="w-12 h-12 rounded-2xl bg-indigo-600/30 border border-indigo-400/30 text-indigo-300 flex items-center justify-center font-black shadow-lg">
                  <Sliders size={24} />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-black text-lg sm:text-xl text-white">إعدادات وقواعد توافر الحجوزات</h3>
                    <span className="bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[10px] font-black px-2.5 py-0.5 rounded-full flex items-center gap-1">
                      <Zap size={11} className="text-emerald-300" />
                      <span>نظام ذكي متقدم</span>
                    </span>
                  </div>
                  <p className="text-xs text-slate-300 mt-1 font-medium">
                    ضبط سعة الحجوزات للموظفين، فترات الساعات، مواعيد العمل، وإغلاق الأيام والساعات
                  </p>
                </div>
              </div>
              <button 
                onClick={() => setShowRulesModal(false)}
                className="w-10 h-10 rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <X size={20} />
              </button>
            </div>

            {/* 2. Modal Sub-Tabs */}
            <div className="flex border-b border-slate-200 bg-slate-100/70 p-2 gap-2 overflow-x-auto">
              {[
                { id: 'capacity', label: 'سعة الحجوزات ومواعيد العمل', icon: Clock },
                { id: 'gallery', label: `معرض صور القصات (${(settings.salonGallery || []).length})`, icon: Camera },
                { id: 'blocked_dates', label: 'إغلاق أيام كاملة', icon: CalendarDays },
                { id: 'blocked_hours', label: 'إغلاق ساعات معينة', icon: Clock },
                { id: 'staff_unavail', label: 'إجازات وعدم إتاحة موظف', icon: User }
              ].map(tab => {
                const TabIcon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    onClick={() => setRulesActiveTab(tab.id as any)}
                    className={`px-4 py-2.5 rounded-2xl text-xs sm:text-sm font-black shrink-0 transition-all cursor-pointer flex items-center gap-2 ${
                      rulesActiveTab === tab.id
                        ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20'
                        : 'bg-white text-slate-700 hover:bg-slate-200/80 border border-slate-200'
                    }`}
                  >
                    <TabIcon size={14} />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {/* 3. Modal Content */}
            <div className="p-6 overflow-y-auto space-y-6 flex-1 text-slate-800">
              
              {/* ================= TAB: CAPACITY & SALON TIMING ================= */}
              {rulesActiveTab === 'capacity' && (
                <div className="space-y-6 animate-in fade-in duration-200">
                  
                  {/* Card 1: Per-Staff Capacity Rule */}
                  <div className="bg-slate-50 p-5 rounded-3xl border border-slate-200 shadow-xs space-y-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <h4 className="text-sm sm:text-base font-black text-slate-900 flex items-center gap-2">
                          <User size={18} className="text-indigo-600" />
                          <span>سعة الحجوزات للموظف الواحد في الساعة:</span>
                        </h4>
                        <p className="text-xs text-slate-500 mt-1">
                          تحديد الحد الأقصى لعدد العملاء الذين يمكن للموظف استقبالهم في الساعة الواحدة
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      {[
                        { mins: 15 as const, cap: 4, title: 'كل 15 دقيقة', desc: 'دقة عالية — كل خدمة تحجز عدد الفترات المطابق لمدتها.' },
                        { mins: 30 as const, cap: 2, title: 'كل 30 دقيقة (موصى به)', desc: 'مثال: خدمة 45 دقيقة تحجز فترتين (ساعة كاملة) وتُغلق النصف ساعة التالية تلقائياً.' },
                        { mins: 60 as const, cap: 1, title: 'كل 60 دقيقة (ساعة)', desc: 'حجز واحد لكل ساعة مع إغلاق الساعات التالية إذا تجاوزت الخدمة 60 دقيقة.' }
                      ].map(opt => (
                        <label
                          key={opt.mins}
                          onClick={() => {
                            setSlotIntervalInput(opt.mins);
                            setMaxPerStaffInput(opt.cap);
                          }}
                          className={`p-3.5 rounded-2xl border-2 cursor-pointer transition-all flex items-start gap-2.5 ${
                            slotIntervalInput === opt.mins
                              ? 'bg-indigo-50/70 border-indigo-600 ring-2 ring-indigo-600/20'
                              : 'bg-white border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          <input
                            type="radio"
                            name="slotInterval"
                            checked={slotIntervalInput === opt.mins}
                            onChange={() => {
                              setSlotIntervalInput(opt.mins);
                              setMaxPerStaffInput(opt.cap);
                            }}
                            className="mt-1 text-indigo-600 focus:ring-indigo-500"
                          />
                          <div>
                            <p className="font-black text-xs sm:text-sm text-slate-900">{opt.title}</p>
                            <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">{opt.desc}</p>
                          </div>
                        </label>
                      ))}
                    </div>

                    {/* Client Self-Cancel Min Hours */}
                    <div className="bg-white p-3.5 rounded-2xl border border-slate-200 flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-black text-slate-800">مهلة السماح للعميل بإلغاء الحجز أونلاين (بالساعات قبل الموعد):</p>
                        <p className="text-[11px] text-slate-500">عند إلغاء الحجز تُفرَّغ جميع الفترات المحجوزة للفني تلقائياً (مثلاً فترتين لخدمة 45 دقيقة)</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={0}
                          max={72}
                          value={clientCancelMinHoursInput}
                          onChange={e => setClientCancelMinHoursInput(Math.max(0, Number(e.target.value) || 0))}
                          className="w-20 bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 text-center text-sm font-black font-mono outline-none focus:border-indigo-600"
                        />
                        <span className="text-xs font-bold text-slate-600">ساعة</span>
                      </div>
                    </div>
                  </div>

                  {/* Card 2: Salon Opening & Closing Hours */}
                  <div className="bg-slate-50 p-5 rounded-3xl border border-slate-200 shadow-xs space-y-4">
                    <div>
                      <h4 className="text-sm sm:text-base font-black text-slate-900 flex items-center gap-2">
                        <Clock size={18} className="text-indigo-600" />
                        <span>مواعيد فتح وإغلاق الصالون اليومية:</span>
                      </h4>
                      <p className="text-xs text-slate-500 mt-1">
                        تتولد أوقات الحجوزات تلقائياً من وقت الفتح وتنتهي دائماً قبل موعد الإغلاق بساعة واحدة
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="bg-white p-3.5 rounded-2xl border border-slate-200">
                        <label className="block text-xs font-bold text-slate-700 mb-1.5">وقت فتح الصالون (بدء العمل):</label>
                        <input
                          type="time"
                          value={openingTimeInput}
                          onChange={e => setOpeningTimeInput(e.target.value)}
                          className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-sm font-black font-mono outline-none focus:border-indigo-600"
                        />
                        <p className="text-[11px] text-slate-400 mt-1">أول موعد حجز يبدأ في هذا التوقيت</p>
                      </div>

                      <div className="bg-white p-3.5 rounded-2xl border border-slate-200">
                        <label className="block text-xs font-bold text-slate-700 mb-1.5">موعد إغلاق الصالون (نهاية العمل):</label>
                        <input
                          type="time"
                          value={closingTimeInput}
                          onChange={e => setClosingTimeInput(e.target.value)}
                          className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-sm font-black font-mono outline-none focus:border-indigo-600"
                        />
                        <p className="text-[11px] text-indigo-600 font-bold mt-1">تنتهي الحجوزات تلقائياً قبل هذا التوقيت بـ 60 دقيقة</p>
                      </div>
                    </div>

                    {/* Notice Alert */}
                    <div className="bg-amber-500/10 border border-amber-500/30 text-amber-900 p-3.5 rounded-2xl text-xs flex items-start gap-2.5">
                      <Sparkles size={16} className="text-amber-600 shrink-0 mt-0.5" />
                      <div className="leading-relaxed">
                        <span className="font-bold">قاعدة انتهاء المواعيد قبل الإغلاق:</span> عند ضبط الإغلاق الساعة <strong>{closingTimeInput}</strong>، فإن آخر موعد متاح للحجز هو <strong>{timeSlotToMinutes(closingTimeInput) >= 60 ? minutesToFormattedSlot(timeSlotToMinutes(closingTimeInput) - 60) : 'الموعد الأخير'}</strong> لضمان إنهاء الخدمات قبل مغادرة الموظفين.
                      </div>
                    </div>
                  </div>

                  {/* Card 3: Live Preview of Generated Time Slots */}
                  <div className="bg-gradient-to-br from-slate-900 to-indigo-950 text-white p-5 rounded-3xl shadow-lg border border-slate-800 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Clock size={16} className="text-emerald-400" />
                        <h4 className="text-xs sm:text-sm font-black text-white">معاينة حية ومباشرة للساعات المتولدة للعملاء:</h4>
                      </div>
                      <span className="bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[11px] font-bold px-2.5 py-0.5 rounded-lg">
                        {generateSalonTimeSlots({
                          ...settings,
                          bookingRules: {
                            ...settings.bookingRules,
                            openingTime: openingTimeInput,
                            closingTime: closingTimeInput,
                            slotIntervalMinutes: slotIntervalInput,
                            maxBookingsPerHour: maxPerStaffInput
                          }
                        }).length} موعد متاح
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-2 max-h-36 overflow-y-auto p-1 bg-slate-950/60 rounded-2xl border border-slate-800">
                      {generateSalonTimeSlots({
                        ...settings,
                        bookingRules: {
                          ...settings.bookingRules,
                          openingTime: openingTimeInput,
                          closingTime: closingTimeInput,
                          slotIntervalMinutes: slotIntervalInput,
                          maxBookingsPerHour: maxPerStaffInput
                        }
                      }).map((slot, idx) => (
                        <span 
                          key={idx} 
                          className="bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 px-3 py-1.5 rounded-xl text-xs font-mono font-bold"
                        >
                          {slot}
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Save Button for Tab 1 */}
                  <button
                    type="button"
                    onClick={async () => {
                      const updatedRules: BookingRulesSettings = {
                        ...settings.bookingRules,
                        maxBookingsPerHour: maxPerStaffInput,
                        slotIntervalMinutes: slotIntervalInput,
                        clientCancelMinHours: clientCancelMinHoursInput,
                        openingTime: openingTimeInput,
                        closingTime: closingTimeInput
                      };
                      const newSettings = { ...settings, bookingRules: updatedRules };
                      if (setSettings) {
                        setSettings(newSettings);
                      }
                      safeStorage.setAppSettings(newSettings);
                      const targetSalonId = settings.salonId || currentUser?.salonId || '';
                      if (targetSalonId) {
                        const savedOk = await DB.saveSettings(targetSalonId, newSettings);
                        if (!savedOk) {
                          alert('تم التحديث محلياً ولكن تعذر الحفظ في قاعدة البيانات. يرجى المحاولة مرة أخرى.');
                          return;
                        }
                      }
                      alert('تم حفظ إعدادات السعة ومواعيد العمل في قاعدة البيانات بنجاح.');
                    }}
                    className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-black py-3.5 rounded-2xl text-sm shadow-lg shadow-emerald-600/30 flex items-center justify-center gap-2 cursor-pointer transition-all active:scale-98"
                  >
                    <Check size={18} />
                    <span>حفظ وتطبيق إعدادات السعة والمواعيد فوراً</span>
                  </button>
                </div>
              )}

              {/* ================= TAB: SALON STYLE GALLERY (معزول لكل صالون) ================= */}
              {rulesActiveTab === 'gallery' && (
                <div className="space-y-5 animate-in fade-in duration-200">
                  <div className="bg-slate-50 p-5 rounded-3xl border border-slate-200 space-y-4">
                    <div>
                      <h4 className="font-black text-sm text-slate-900 flex items-center gap-2">
                        <Camera size={17} className="text-indigo-600" />
                        <span>إضافة صورة لمعرض قصات وتسريحات وصبغات الصالون</span>
                      </h4>
                      <p className="text-xs text-slate-500 mt-1">
                        هذه الصور مرتبطة حصراً بصالونك ({settings.salonName || 'الصالون الحالي'}) ولا تظهر لأي صالون آخر، وتساعد العميل في اختيار اللوك المطلوب وحجزه مباشرة.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">عنوان القصة / التسريحة *</label>
                        <input
                          type="text"
                          value={galleryTitleInput}
                          onChange={e => setGalleryTitleInput(e.target.value)}
                          placeholder="مثال: تدرج فرنسي / صبغة أشقر رمادي..."
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-indigo-600"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">التصنيف</label>
                        <select
                          value={galleryCategoryInput}
                          onChange={e => setGalleryCategoryInput(e.target.value as SalonGalleryItem['category'])}
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-indigo-600"
                        >
                          <option value="haircut">قصات شعر</option>
                          <option value="hairstyle">تسريحات وويفي</option>
                          <option value="coloring">صبغات وعلاجات</option>
                          <option value="makeup">ميكب وعرائس</option>
                          <option value="skincare">عناية بالبشرة</option>
                          <option value="nails">أظافر</option>
                          <option value="other">أخرى</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">ربط بخدمة (اختياري لزر «احجز هذا اللوك»)</label>
                        <select
                          value={galleryServiceIdInput}
                          onChange={e => setGalleryServiceIdInput(e.target.value)}
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-indigo-600"
                        >
                          <option value="">بدون ربط بخدمة محددة</option>
                          {services.filter(s => s.isActive !== false).map(s => (
                            <option key={s.id} value={s.id}>{s.name} ({s.price} {settings.currency})</option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <label className="px-4 py-2.5 rounded-xl bg-white hover:bg-indigo-50 border-2 border-dashed border-indigo-300 text-indigo-700 text-xs font-black flex items-center gap-2 cursor-pointer transition-colors">
                        <ImageIcon size={15} />
                        <span>{isUploadingGalleryPhoto ? 'جاري ضغط الصورة...' : (galleryImagePreview ? 'تغيير الصورة' : 'اختر صورة من الجهاز')}</span>
                        <input type="file" accept="image/*" onChange={handleGalleryPhotoFileChange} className="hidden" />
                      </label>

                      {galleryImagePreview && (
                        <img src={galleryImagePreview} alt="preview" className="w-16 h-16 rounded-xl object-cover border border-slate-300 shadow-xs" />
                      )}

                      <button
                        type="button"
                        disabled={!galleryImagePreview || !galleryTitleInput.trim()}
                        onClick={handleAddGalleryItem}
                        className="mr-auto px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-xs font-black flex items-center gap-1.5 shadow-sm cursor-pointer transition-all"
                      >
                        <Plus size={15} />
                        <span>إضافة للمعرض وحفظ</span>
                      </button>
                    </div>
                  </div>

                  {/* Current Salon Gallery Grid */}
                  <div>
                    <h5 className="font-black text-xs text-slate-700 mb-3">
                      الصور المسجلة حالياً في معرض الصالون ({(settings.salonGallery || []).length}):
                    </h5>
                    {(settings.salonGallery || []).length === 0 ? (
                      <div className="text-center py-10 bg-slate-50 rounded-2xl border border-dashed border-slate-200 text-slate-400 text-xs font-bold">
                        لا توجد صور في معرض الصالون بعد — أضف صوراً للقصات والتسريحات لتظهر لعملائك في صفحة الحجز الأونلاين.
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                        {(settings.salonGallery || []).map(item => {
                          const linkedSrv = item.serviceId ? services.find(s => s.id === item.serviceId) : null;
                          return (
                            <div key={item.id} className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xs flex flex-col group">
                              <div className="relative aspect-square bg-slate-100 overflow-hidden">
                                <img src={item.imageUrl} alt={item.title} className="w-full h-full object-cover" />
                                <button
                                  type="button"
                                  onClick={() => handleDeleteGalleryItem(item.id)}
                                  className="absolute top-2 left-2 w-7 h-7 rounded-lg bg-rose-600/90 hover:bg-rose-700 text-white flex items-center justify-center shadow-md cursor-pointer transition-all"
                                  title="حذف الصورة"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                              <div className="p-2.5 space-y-1">
                                <p className="font-black text-xs text-slate-900 truncate">{item.title}</p>
                                {linkedSrv && (
                                  <p className="text-[10px] font-bold text-indigo-700 truncate">
                                    الخدمة: {linkedSrv.name}
                                  </p>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* ================= TAB 2: BLOCKED DATES ================= */}
              {rulesActiveTab === 'blocked_dates' && (
                <div className="space-y-5 animate-in fade-in duration-200">
                  <div className="bg-slate-50 p-5 rounded-3xl border border-slate-200 space-y-3">
                    <h4 className="font-black text-sm text-slate-900 flex items-center gap-2">
                      <CalendarOff size={16} className="text-indigo-600" />
                      <span>إضافة تاريخ إغلاق كامل للصالون:</span>
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">التاريخ المطلوب إغلاقه:</label>
                        <input
                          type="date"
                          value={blockDateInput.date}
                          onChange={e => setBlockDateInput({ ...blockDateInput, date: e.target.value })}
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-indigo-600"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">سبب الإغلاق:</label>
                        <input
                          type="text"
                          value={blockDateInput.reason}
                          onChange={e => setBlockDateInput({ ...blockDateInput, reason: e.target.value })}
                          placeholder="عطلة رسمية / صيانة دورية..."
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs outline-none focus:border-indigo-600"
                        />
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (!blockDateInput.date) return;
                        const newEntry: BlockedDateEntry = {
                          id: 'bd-' + Date.now(),
                          date: blockDateInput.date,
                          reason: blockDateInput.reason
                        };
                        const updatedRules = {
                          ...settings.bookingRules,
                          blockedDates: [...(settings.bookingRules?.blockedDates || []), newEntry]
                        };
                        if (setSettings) {
                          const newSettings = { ...settings, bookingRules: updatedRules };
                          setSettings(newSettings);
                          safeStorage.setAppSettings(newSettings);
                        }
                      }}
                      className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-black py-2.5 rounded-xl text-xs cursor-pointer shadow-md shadow-indigo-600/20"
                    >
                      + إغلاق هذا اليوم وحجبه عن الحجوزات
                    </button>
                  </div>

                  {/* List of Blocked Dates */}
                  <div>
                    <h5 className="font-black text-xs text-slate-700 mb-2">سجل الأيام المغلقة حالياً ({(settings.bookingRules?.blockedDates || []).length}):</h5>
                    <div className="space-y-2 max-h-56 overflow-y-auto">
                      {(settings.bookingRules?.blockedDates || []).map(bd => (
                        <div key={bd.id} className="flex items-center justify-between bg-white p-3 rounded-2xl border border-slate-200 text-xs shadow-xs">
                          <div className="flex items-center gap-3">
                            <span className="font-mono font-black text-indigo-700 text-sm">{bd.date}</span>
                            <span className="text-slate-600 font-bold">({bd.reason || 'إغلاق'})</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              if (!window.confirm('هل أنت متأكد من إلغاء إغلاق هذا اليوم؟')) return;
                              const updatedRules = {
                                ...settings.bookingRules,
                                blockedDates: (settings.bookingRules?.blockedDates || []).filter(d => d.id !== bd.id)
                              };
                              if (setSettings) {
                                const newSettings = { ...settings, bookingRules: updatedRules };
                                setSettings(newSettings);
                                safeStorage.setAppSettings(newSettings);
                              }
                            }}
                            className="bg-rose-50 hover:bg-rose-100 text-rose-600 font-bold px-3 py-1.5 rounded-xl flex items-center gap-1 cursor-pointer transition-colors"
                          >
                            <Trash2 size={13} />
                            <span>إلغاء الإغلاق</span>
                          </button>
                        </div>
                      ))}
                      {(!settings.bookingRules?.blockedDates || settings.bookingRules.blockedDates.length === 0) && (
                        <div className="text-center text-slate-400 py-6 bg-slate-50 rounded-2xl border border-dashed border-slate-200">
                          لا توجد أيام مغلقة حالياً
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* ================= TAB 3: BLOCKED HOURS ================= */}
              {rulesActiveTab === 'blocked_hours' && (
                <div className="space-y-5 animate-in fade-in duration-200">
                  <div className="bg-slate-50 p-5 rounded-3xl border border-slate-200 space-y-3">
                    <h4 className="font-black text-sm text-slate-900 flex items-center gap-2">
                      <Clock size={16} className="text-indigo-600" />
                      <span>إغلاق ساعات معينة في تاريخ محدد:</span>
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">التاريخ:</label>
                        <input
                          type="date"
                          value={blockHourInput.date}
                          onChange={e => setBlockHourInput({ ...blockHourInput, date: e.target.value })}
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">الساعة:</label>
                        <select
                          value={blockHourInput.time}
                          onChange={e => setBlockHourInput({ ...blockHourInput, time: e.target.value })}
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold outline-none font-mono"
                        >
                          {generateSalonTimeSlots(settings).map(t => (
                            <option key={t} value={t}>{t}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">السبب:</label>
                        <input
                          type="text"
                          value={blockHourInput.reason}
                          onChange={e => setBlockHourInput({ ...blockHourInput, reason: e.target.value })}
                          placeholder="صيانة / استراحة"
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs outline-none"
                        />
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (!blockHourInput.date || !blockHourInput.time) return;
                        const newEntry: BlockedHourEntry = {
                          id: 'bh-' + Date.now(),
                          date: blockHourInput.date,
                          time: blockHourInput.time,
                          reason: blockHourInput.reason
                        };
                        const updatedRules = {
                          ...settings.bookingRules,
                          blockedHours: [...(settings.bookingRules?.blockedHours || []), newEntry]
                        };
                        if (setSettings) {
                          const newSettings = { ...settings, bookingRules: updatedRules };
                          setSettings(newSettings);
                          safeStorage.setAppSettings(newSettings);
                        }
                      }}
                      className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-black py-2.5 rounded-xl text-xs cursor-pointer shadow-md shadow-indigo-600/20"
                    >
                      + إغلاق هذه الساعة في التاريخ المحدد
                    </button>
                  </div>

                  {/* List of Blocked Hours */}
                  <div>
                    <h5 className="font-black text-xs text-slate-700 mb-2">قائمة الساعات المغلقة ({(settings.bookingRules?.blockedHours || []).length}):</h5>
                    <div className="space-y-2 max-h-56 overflow-y-auto">
                      {(settings.bookingRules?.blockedHours || []).map(bh => (
                        <div key={bh.id} className="flex items-center justify-between bg-white p-3 rounded-2xl border border-slate-200 text-xs shadow-xs">
                          <div className="flex items-center gap-3">
                            <span className="font-mono font-bold text-slate-900">{bh.date}</span>
                            <span className="font-mono text-indigo-700 font-black text-sm">الساعة: {bh.time}</span>
                            <span className="text-slate-500 font-bold">({bh.reason || 'مغلقة'})</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              if (!window.confirm('هل أنت متأكد من إلغاء إغلاق هذه الساعات؟')) return;
                              const updatedRules = {
                                ...settings.bookingRules,
                                blockedHours: (settings.bookingRules?.blockedHours || []).filter(h => h.id !== bh.id)
                              };
                              if (setSettings) {
                                const newSettings = { ...settings, bookingRules: updatedRules };
                                setSettings(newSettings);
                                safeStorage.setAppSettings(newSettings);
                              }
                            }}
                            className="bg-rose-50 hover:bg-rose-100 text-rose-600 font-bold px-3 py-1.5 rounded-xl flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 size={13} />
                            <span>إلغاء الإغلاق</span>
                          </button>
                        </div>
                      ))}
                      {(!settings.bookingRules?.blockedHours || settings.bookingRules.blockedHours.length === 0) && (
                        <div className="text-center text-slate-400 py-6 bg-slate-50 rounded-2xl border border-dashed border-slate-200">
                          لا توجد ساعات مغلقة
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* ================= TAB 4: STAFF UNAVAILABILITY ================= */}
              {rulesActiveTab === 'staff_unavail' && (
                <div className="space-y-5 animate-in fade-in duration-200">
                  <div className="bg-slate-50 p-5 rounded-3xl border border-slate-200 space-y-3">
                    <h4 className="font-black text-sm text-slate-900 flex items-center gap-2">
                      <User size={16} className="text-indigo-600" />
                      <span>تسجيل عدم إتاحة / إجازة لموظف في يوم معين:</span>
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">الموظف:</label>
                        <select
                          value={staffUnavailInput.employeeId}
                          onChange={e => setStaffUnavailInput({ ...staffUnavailInput, employeeId: e.target.value })}
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold outline-none"
                        >
                          {employees.filter(e => e.isActive !== false).map(e => (
                            <option key={e.id} value={e.id}>{e.name} ({e.role})</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">التاريخ:</label>
                        <input
                          type="date"
                          value={staffUnavailInput.date}
                          onChange={e => setStaffUnavailInput({ ...staffUnavailInput, date: e.target.value })}
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">السبب:</label>
                        <input
                          type="text"
                          value={staffUnavailInput.reason}
                          onChange={e => setStaffUnavailInput({ ...staffUnavailInput, reason: e.target.value })}
                          placeholder="ظرف طارئ / إجازة خاصة"
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs outline-none"
                        />
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (!staffUnavailInput.employeeId || !staffUnavailInput.date) return;
                        const emp = employees.find(e => e.id === staffUnavailInput.employeeId);
                        const newEntry: StaffUnavailabilityEntry = {
                          id: 'su-' + Date.now(),
                          employeeId: staffUnavailInput.employeeId,
                          employeeName: emp?.name || '',
                          date: staffUnavailInput.date,
                          reason: staffUnavailInput.reason
                        };
                        const updatedRules = {
                          ...settings.bookingRules,
                          staffUnavailabilities: [...(settings.bookingRules?.staffUnavailabilities || []), newEntry]
                        };
                        if (setSettings) {
                          const newSettings = { ...settings, bookingRules: updatedRules };
                          setSettings(newSettings);
                          safeStorage.setAppSettings(newSettings);
                        }
                      }}
                      className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-black py-2.5 rounded-xl text-xs cursor-pointer shadow-md shadow-indigo-600/20"
                    >
                      + حجب الموظف عن الحجوزات في هذا اليوم
                    </button>
                  </div>

                  {/* List of Staff Unavailabilities */}
                  <div>
                    <h5 className="font-black text-xs text-slate-700 mb-2">سجل الموظفين غير المتاحين ({(settings.bookingRules?.staffUnavailabilities || []).length}):</h5>
                    <div className="space-y-2 max-h-56 overflow-y-auto">
                      {(settings.bookingRules?.staffUnavailabilities || []).map(su => (
                        <div key={su.id} className="flex items-center justify-between bg-white p-3 rounded-2xl border border-slate-200 text-xs shadow-xs">
                          <div className="flex items-center gap-3">
                            <span className="font-black text-slate-900">{su.employeeName || employees.find(e => e.id === su.employeeId)?.name}</span>
                            <span className="font-mono text-indigo-700 font-bold">التاريخ: {su.date}</span>
                            <span className="text-slate-500 font-bold">({su.reason || 'إجازة'})</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              const updatedRules = {
                                ...settings.bookingRules,
                                staffUnavailabilities: (settings.bookingRules?.staffUnavailabilities || []).filter(u => u.id !== su.id)
                              };
                              if (setSettings) {
                                const newSettings = { ...settings, bookingRules: updatedRules };
                                setSettings(newSettings);
                                safeStorage.setAppSettings(newSettings);
                              }
                            }}
                            className="bg-rose-50 hover:bg-rose-100 text-rose-600 font-bold px-3 py-1.5 rounded-xl flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 size={13} />
                            <span>إلغاء الحجب</span>
                          </button>
                        </div>
                      ))}
                      {(!settings.bookingRules?.staffUnavailabilities || settings.bookingRules.staffUnavailabilities.length === 0) && (
                        <div className="text-center text-slate-400 py-6 bg-slate-50 rounded-2xl border border-dashed border-slate-200">
                          لا توجد استثناءات مسجلة
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

            </div>

            {/* 4. Modal Footer */}
            <div className="p-4 border-t border-slate-100 bg-slate-50 flex justify-between items-center">
              <span className="text-xs text-slate-500 font-medium flex items-center gap-1.5">
                <Globe size={13} className="text-slate-400" />
                <span>تطبق هذه القواعد فوراً على حجز الكاشير وبوابة الحجز الأونلاين للعملاء</span>
              </span>
              <button
                type="button"
                onClick={() => setShowRulesModal(false)}
                className="bg-slate-900 hover:bg-slate-800 text-white font-black px-6 py-2.5 rounded-xl text-xs cursor-pointer shadow-sm"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bookings Excel Import Modal */}
      <BookingsImportModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        settings={settings}
        existingBookings={bookings}
        clients={clients}
        employees={employees}
        services={services}
        activeBranchId={activeBranchId}
        currentUser={currentUser}
        shiftData={shiftData}
        onImportComplete={(newB, newC, newT) => {
          if (newB.length > 0) {
            setBookings([...newB, ...bookings]);
          }
          if (newC.length > 0 && setClients) {
            setClients([...clients, ...newC]);
          }
          if (newT.length > 0 && setTransactions) {
            setTransactions(prev => [...prev, ...newT]);
          }
        }}
      />

      {/* ========================================================================= */}
      {/* BOOKING RECEIPT PRINT PREVIEW MODAL (معاينة إيصال الحجز) */}
      {/* ========================================================================= */}
      {previewBooking && (() => {
        const effectiveLang: 'ar' | 'en' = bookingReceiptLangOverride || settings.invoiceLanguage || 'ar';
        const isEn = effectiveLang === 'en';
        const currencyDisplay = isEn ? getEnglishCurrencyCode(settings.currency) : settings.currency;
        const totals = calculateBookingTotals(previewBooking);
        const totalAdv = totals.advances;
        const remainingAmt = totals.remaining;
        const rawCreatedDateTimeStr = formatBookingCreatedAt(previewBooking);
        const createdDateTimeStr = isEn ? rawCreatedDateTimeStr.replace(/ص/g, 'AM').replace(/م/g, 'PM') : rawCreatedDateTimeStr;
        const cleanAddress = getBookingCleanAddress(previewBooking);
        const branchObj = branches?.find(b => b.id === (previewBooking.branchId || activeBranchId));
        const phoneList = [branchObj?.phone, settings.phone].filter(Boolean) as string[];
        const uniquePhones = Array.from(new Set(phoneList.map(p => p.trim()))).join(' - ');
        const contactPhones = uniquePhones || settings.phone || '';
        const salonTitle = settings.salonName || (isEn ? 'Smart Cut Salon' : 'صالون سمارت كت');
        const barcodeCode = previewBooking.id || 'B000000';
        const barcodeSvg = generateCode39Svg(barcodeCode, 20);
        const rawLocation = previewBooking.location || (isEn ? 'In-Salon' : 'داخل الصالون');
        const displayLocation = isEn
          ? (rawLocation === 'داخل الصالون' ? 'In-Salon' : rawLocation === 'منزلي' ? 'Home Service' : rawLocation)
          : rawLocation;
        const staffName = previewBooking.createdByName || (previewBooking as any).created_by_name || previewBooking.createdBy || currentUser?.name || (currentUser as any)?.username || (isEn ? 'Staff' : 'الموظف');

        return (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center z-[60] p-4 animate-in fade-in duration-150">
            <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md overflow-hidden flex flex-col max-h-[92vh]" dir="rtl">
              {/* Header */}
              <div className="flex justify-between items-center p-4 px-5 border-b border-slate-100 bg-slate-50/70 gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold shrink-0">
                    <Printer size={18} />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-black text-slate-900">معاينة إيصال الحجز</h3>
                    <p className="text-[11px] text-slate-500 font-mono truncate">
                      {previewBooking.id} • {previewBooking.clientName}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-0.5 text-[11px] font-bold">
                    <button
                      type="button"
                      onClick={() => setBookingReceiptLangOverride('ar')}
                      className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${!isEn ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
                    >
                      عربي
                    </button>
                    <button
                      type="button"
                      onClick={() => setBookingReceiptLangOverride('en')}
                      className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${isEn ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
                    >
                      EN
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPreviewBooking(null)}
                    className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-500 cursor-pointer transition-colors"
                  >
                    <X size={14} />
                  </button>
                </div>
              </div>

              {/* Body: Thermal Paper Style */}
              <div className="p-3 sm:p-5 bg-slate-100/90 overflow-y-auto flex justify-center">
                <div
                  dir={isEn ? 'ltr' : 'rtl'}
                  className={`bg-white p-3.5 rounded-xl shadow-xs border border-black w-full max-w-[300px] text-black font-sans space-y-1 text-[11px] font-bold select-text ${isEn ? 'text-left' : 'text-right'}`}
                >
                  {/* Salon Header */}
                  <div className="text-center space-y-0.5">
                    {settings.logoUrl && (
                      <img src={settings.logoUrl} alt="Logo" className="max-h-10 mx-auto mb-1" />
                    )}
                    <h2 className="text-base font-bold text-black">{salonTitle}</h2>
                    <div className="inline-block border border-black px-2 py-0.5 font-bold text-[11px] text-black mt-0.5">
                      {isEn ? 'Confirmed Booking Receipt' : 'إيصال حجز مؤكد'}
                    </div>
                  </div>

                  {/* Barcode section */}
                  <div className="text-center py-0.5 bg-white">
                    <div className="max-w-[170px] mx-auto" dangerouslySetInnerHTML={{ __html: barcodeSvg }} />
                    <div className="font-mono text-xs font-bold tracking-wider text-black mt-0.5">
                      {barcodeCode}
                    </div>
                  </div>

                  {/* Info list on single lines without booking number */}
                  <div className="space-y-0.5 text-[11px] font-bold text-black border-y border-solid border-black py-1 leading-tight">
                    <div className="flex justify-between gap-2 whitespace-nowrap">
                      <span>{isEn ? 'Date:' : 'التاريخ:'} {previewBooking.date}</span>
                      <span>{isEn ? 'Time:' : 'الوقت:'} {formatTo12Hour(previewBooking.time, effectiveLang)}</span>
                    </div>
                    <div className="flex justify-between gap-2 whitespace-nowrap">
                      <span className="truncate">{isEn ? 'Client:' : 'العميل:'} {previewBooking.clientName}</span>
                      <span>{isEn ? 'Location:' : 'المكان:'} {displayLocation}</span>
                    </div>
                    {(previewBooking.phone || previewBooking.clientPhone) && (
                      <div className="flex justify-between gap-2 whitespace-nowrap">
                        <span>{isEn ? 'Phone:' : 'جوال العميل:'} <span className="font-mono font-bold" dir="ltr">{previewBooking.phone || previewBooking.clientPhone}</span></span>
                      </div>
                    )}
                    <div className="flex justify-between gap-2 whitespace-nowrap border-t border-solid border-black pt-0.5 mt-0.5">
                      <span>{isEn ? 'Created By:' : 'منفذ العملية (الموظف):'}</span>
                      <span className="font-bold">{staffName}</span>
                    </div>
                  </div>

                  {/* Services & Products Table */}
                  <div className="space-y-0.5 text-[11px] font-bold text-black">
                    <div className="border-b border-black pb-0.5 flex justify-between font-bold text-black">
                      <span>{isEn ? 'Item (Service / Product)' : 'البند (خدمة / منتج)'}</span>
                      <span>{isEn ? 'Price' : 'السعر'}</span>
                    </div>
                    <div className="divide-y divide-solid divide-black">
                      {previewBooking.services?.map(s => {
                        const isProd = s.type === 'product';
                        const qty = Math.max(1, Number(s.quantity) || 1);
                        const lineDisc = calculateServiceLineDiscount(s);
                        const lineFinal = calculateServiceLinePrice(s);
                        return (
                          <div key={s.id} className="py-0.5 flex justify-between items-center whitespace-nowrap gap-1.5 font-bold text-black">
                            <div className="truncate">
                              <span>{s.serviceName}</span>
                              {qty > 1 && <span> (×{qty})</span>}
                              {isProd && (
                                <span className={`text-[9px] border border-black px-1 py-0 font-bold ${isEn ? 'ml-1' : 'mr-1'}`}>
                                  {isEn ? 'Product' : 'منتج'}
                                </span>
                              )}
                              {lineDisc > 0 && (
                                <span className={`text-[9px] font-bold ${isEn ? 'ml-1' : 'mr-1'}`}>
                                  [{isEn ? 'Disc' : 'خصم'}: -{lineDisc.toFixed(2)}]
                                </span>
                              )}
                            </div>
                            <div className={`${isEn ? 'text-right' : 'text-left'} font-mono flex-shrink-0 text-black font-bold`}>
                              {lineFinal.toFixed(2)} {currencyDisplay}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Totals Section */}
                  <div className="border-t border-solid border-black pt-1 space-y-0.5 text-[11px] font-bold text-black leading-tight">
                    {totals.totalDiscounts > 0 && (
                      <div className="flex justify-between whitespace-nowrap">
                        <span>{isEn ? 'Items Subtotal:' : 'إجمالي البنود:'}</span>
                        <span className="font-mono font-bold">{totals.grossServices.toFixed(2)} {currencyDisplay}</span>
                      </div>
                    )}
                    {totals.lineDiscounts > 0 && (
                      <div className="flex justify-between whitespace-nowrap">
                        <span>{isEn ? 'Items Discount:' : 'خصم البنود:'}</span>
                        <span className="font-mono font-bold">-{totals.lineDiscounts.toFixed(2)} {currencyDisplay}</span>
                      </div>
                    )}
                    {totals.generalDiscount > 0 && (
                      <div className="flex justify-between whitespace-nowrap">
                        <span>{isEn ? `Booking Discount (${previewBooking.discountType === 'percentage' ? (previewBooking.discountValue || 0) + '%' : 'Fixed'}):` : `خصم الحجز (${previewBooking.discountType === 'percentage' ? (previewBooking.discountValue || 0) + '%' : 'مبلغ'}):`}</span>
                        <span className="font-mono font-bold">-{totals.generalDiscount.toFixed(2)} {currencyDisplay}</span>
                      </div>
                    )}
                    <div className="flex justify-between font-bold text-black border-y border-solid border-black py-0.5 whitespace-nowrap">
                      <span>{isEn ? 'Net Total:' : 'الصافي الإجمالي:'}</span>
                      <span className="font-mono font-bold">{totals.netTotal.toFixed(2)} {currencyDisplay}</span>
                    </div>

                    {totalAdv > 0 && (
                      <div className="space-y-0.5 pt-0.5">
                        <div className="flex justify-between whitespace-nowrap">
                          <span>{isEn ? 'Advance Paid:' : 'المدفوع مقدماً:'}</span>
                          <span className="font-mono font-bold">-{totalAdv.toFixed(2)} {currencyDisplay}</span>
                        </div>
                        <div className="flex justify-between font-bold text-black border-t border-black pt-0.5 whitespace-nowrap">
                          <span>{isEn ? 'Remaining Balance:' : 'المتبقي للتحصيل:'}</span>
                          <span className="font-mono font-bold">{remainingAmt.toFixed(2)} {currencyDisplay}</span>
                        </div>
                        <div className="p-1 rounded-sm text-[10px] space-y-0.5 mt-0.5 border border-black text-black font-bold">
                          <span className="block mb-0.5">{isEn ? 'Advance Payment Details:' : 'تفاصيل الدفعات المقدمة:'}</span>
                          {(previewBooking.advancePayments || []).map((adv, i) => (
                            <div key={adv.id || i} className="flex justify-between whitespace-nowrap font-mono text-black font-bold">
                              <span>• {isEn ? `Payment ${i + 1}` : `دفعة ${i + 1}`} ({adv.treasuryName || (isEn ? 'Cash' : 'نقداً')}):</span>
                              <span>{Number(adv.amount || 0).toFixed(2)} {currencyDisplay}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Creation date & time on single line */}
                  <div className="flex justify-between border-t border-solid border-black pt-1 mt-1 text-[10px] font-bold text-black whitespace-nowrap">
                    <span>{isEn ? 'Created At:' : 'تاريخ ووقت إنشاء الحجز:'}</span>
                    <span className="font-mono font-bold">{createdDateTimeStr}</span>
                  </div>

                  {/* Salon Notes */}
                  {settings.bookingNotes && (
                    <div className="p-1 border border-solid border-black text-center text-[10px] font-bold whitespace-pre-wrap text-black">
                      {settings.bookingNotes}
                    </div>
                  )}

                  {/* Footer (address on multiple lines & phone numbers below it) */}
                  {(cleanAddress || contactPhones) && (
                    <div className="pt-1.5 border-t border-solid border-black text-center text-[10px] font-bold text-black space-y-0.5">
                      {cleanAddress && (
                        <div className="leading-tight break-words whitespace-normal font-bold text-black">
                          {isEn ? 'Address:' : 'العنوان:'} {cleanAddress}
                        </div>
                      )}
                      {contactPhones && (
                        <div className="leading-tight font-bold text-black">
                          <span>{isEn ? 'Contact: ' : 'أرقام الاتصال: '}</span>
                          <span className="font-mono font-bold">{contactPhones}</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Modal Footer Buttons */}
              <div className="p-4 bg-white border-t border-slate-100 flex gap-2.5">
                <button
                  type="button"
                  onClick={() => setPreviewBooking(null)}
                  className="flex-1 py-2.5 px-4 rounded-xl text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 cursor-pointer transition-colors"
                >
                  إغلاق
                </button>
                <button
                  type="button"
                  onClick={() => executePrintBookingReceipt(previewBooking, effectiveLang)}
                  className="flex-1 py-2.5 px-4 rounded-xl text-xs font-black text-white bg-indigo-600 hover:bg-indigo-700 shadow-md cursor-pointer flex items-center justify-center gap-2 transition-all"
                >
                  <Printer size={15} />
                  <span>طباعة الإيصال الآن</span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ========================================================================= */}
      {/* CONFIRM ARTIST DEPOSIT MODAL (تأكيد استلام عربون الميكب ارتست بالخزينة) */}
      {/* ========================================================================= */}
      {confirmDepositTarget && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[70] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 border border-slate-200" dir="rtl">
            <div className="p-4 border-b border-slate-100 flex justify-between items-center bg-slate-50">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center">
                  <CheckCircle2 size={18} />
                </div>
                <h3 className="font-bold text-base text-slate-800">تأكيد استلام عربون الميكب ارتست</h3>
              </div>
              <button 
                type="button" 
                onClick={() => setConfirmDepositTarget(null)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="bg-emerald-50/80 border border-emerald-200 rounded-xl p-3.5 space-y-1.5">
                <div className="flex justify-between items-center">
                  <span className="text-slate-600">الميكب ارتست:</span>
                  <span className="font-bold text-slate-900 text-sm">{confirmDepositTarget.artistName}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-600">حجز العروسة:</span>
                  <span className="font-bold text-slate-900">{confirmDepositTarget.clientName} (#{confirmDepositTarget.bookingCode || confirmDepositTarget.id})</span>
                </div>
                <div className="flex justify-between items-center border-t border-emerald-200/60 pt-1.5 mt-1">
                  <span className="text-slate-700 font-bold">مبلغ العربون المستلم:</span>
                  <span className="font-mono font-black text-emerald-800 text-base">
                    {getBookingTotalAdvances(confirmDepositTarget) || confirmDepositTarget.paidDeposit || 0} {settings.currency}
                  </span>
                </div>
                {confirmDepositTarget.depositTransferMethod && (
                  <div className="flex justify-between items-center text-[11px] text-emerald-900">
                    <span>طريقة التحويل المرسلة:</span>
                    <span className="font-bold">{confirmDepositTarget.depositTransferMethod}</span>
                  </div>
                )}
                {confirmDepositTarget.depositTransferNotes && (
                  <div className="text-[11px] text-slate-700 bg-white/80 p-2 rounded-lg border border-emerald-200">
                    ملاحظات: {confirmDepositTarget.depositTransferNotes}
                  </div>
                )}
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  إيداع العربون في خزينة الصالون *
                </label>
                <select
                  value={selectedDepositTreasury}
                  onChange={(e) => setSelectedDepositTreasury(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-xs text-slate-800 focus:outline-hidden focus:border-emerald-500 font-bold cursor-pointer"
                >
                  {availableTreasuries.map(t => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-slate-500 mt-1">
                  سيتم إنشاء حركة إيداع رسمي فوراً بهذه الخزينة وتحديث رصيد الوردية
                </p>
              </div>

              <div className="flex gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setConfirmDepositTarget(null)}
                  className="flex-1 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  disabled={isConfirmingDeposit}
                  onClick={async () => {
                    setIsConfirmingDeposit(true);
                    try {
                      const res = await DB.confirmArtistDepositReceipt(
                        confirmDepositTarget,
                        selectedDepositTreasury || availableTreasuries[0]?.id || 'cash',
                        currentUser?.name || 'مدير الصالون',
                        settings.salonId
                      );

                      if (res.success) {
                        alert('تم تأكيد استلام العربون بنجاح وتم تقييده في الخزينة المختارة.');
                        // Update in local transactions state without duplicating
                        if (setTransactions && res.transaction) {
                          setTransactions(prev => [
                            res.transaction!,
                            ...prev.filter(t => t.id !== res.transaction!.id && (t as any).bookingId !== confirmDepositTarget.id && (t as any).booking_id !== confirmDepositTarget.id)
                          ]);
                        }
                        // Update in local bookings
                        setBookings(prev => prev.map(b => b.id === confirmDepositTarget.id ? {
                          ...b,
                          depositStatus: 'salon_received',
                          depositReceivedAt: new Date().toISOString(),
                          depositReceivedBy: currentUser?.name || 'مدير الصالون',
                          depositReceivedTreasuryId: selectedDepositTreasury || availableTreasuries[0]?.id || 'cash'
                        } : b));

                        if (selectedBookingDetails && selectedBookingDetails.id === confirmDepositTarget.id) {
                          setSelectedBookingDetails(prev => prev ? {
                            ...prev,
                            depositStatus: 'salon_received',
                            depositReceivedAt: new Date().toISOString(),
                            depositReceivedBy: currentUser?.name || 'مدير الصالون',
                            depositReceivedTreasuryId: selectedDepositTreasury || availableTreasuries[0]?.id || 'cash'
                          } : null);
                        }

                        setConfirmDepositTarget(null);
                      } else {
                        alert('فشل الاعتماد: ' + (res.error || 'خطأ غير معروف'));
                      }
                    } catch (err: any) {
                      alert('حدث خطأ: ' + (err?.message || err));
                    } finally {
                      setIsConfirmingDeposit(false);
                    }
                  }}
                  className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black shadow-sm cursor-pointer flex items-center justify-center gap-1.5"
                >
                  {isConfirmingDeposit ? 'جارٍ التقييد...' : 'تأكيد واستلام النقدية'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
