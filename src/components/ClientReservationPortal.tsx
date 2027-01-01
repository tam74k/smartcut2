import React, { useState, useMemo, useEffect } from 'react';
import { 
  Calendar as CalendarIcon, Clock, Scissors, User, Phone, 
  MapPin, CheckCircle2, AlertCircle, Sparkles, Building2, 
  ChevronRight, ArrowRight, ShieldCheck, Check, X, 
  LogOut, Plus, Trash2, Smartphone, Send, Lock, KeyRound,
  RefreshCw, MessageCircle, Star, Info, HelpCircle, Eye, EyeOff,
  Ticket, AlertTriangle, Gift, Globe, Mail, Camera, Image as ImageIcon, Upload
} from 'lucide-react';
import { 
  AppSettings, Branch, ServiceItem, Employee, Booking, 
  Category, ClientPortalAccount, BookingService, Client, SalonGalleryItem,
  VisitEvaluationRecord
} from '../types';
import { VisitEvaluationFlow } from './VisitEvaluationFlow';
import { EvolutionApiService } from '../services/evolutionApiService';
import { SubscriptionService } from '../services/subscriptionService';
import { DB, dbClientToApp, dbEmployeeToApp, dbServiceToApp, toCamel } from '../services/db';
import { QueueService } from '../services/queueService';
import { 
  isDateBlocked, isHourBlocked, isStaffAvailableOnDate, 
  isStaffAvailableAtTime, generateSalonTimeSlots, isStaffBookedAtSlot,
  getSlotIntervalMinutes, getEffectiveBlockedMinutes, timeSlotToMinutes
} from '../utils/bookingAvailability';
import { getSalonTimezone, utcToSalonLocal, localSalonTimeToUtcIso } from '../utils/timezone';

interface ClientReservationPortalProps {
  settings: AppSettings;
  branches: Branch[];
  services: ServiceItem[];
  employees: Employee[];
  categories: Category[];
  bookings: Booking[];
  clients?: Client[];
  onSaveClient?: (client: Client) => void;
  onSaveBooking: (booking: Booking) => void;
  onCancelBooking?: (bookingId: string) => void;
  onSwitchToMainApp?: () => void;
}

const ARAB_COUNTRIES = [
  'المملكة العربية السعودية',
  'مصر',
  'الإمارات العربية المتحدة',
  'الكويت',
  'قطر',
  'البحرين',
  'سلطنة عمان',
  'الأردن',
  'لبنان',
  'العراق',
  'المغرب',
  'الجزائر',
  'تونس',
  'ليبيا',
  'السودان',
  'فلسطين',
  'اليمن',
  'سوريا',
  'موريتانيا',
  'الصومال',
  'جيبوتي',
  'جزر القمر'
];

export function ClientReservationPortal({
  settings,
  branches = [],
  services = [],
  employees = [],
  categories = [],
  bookings = [],
  clients = [],
  onSaveClient,
  onSaveBooking,
  onCancelBooking,
  onSwitchToMainApp
}: ClientReservationPortalProps) {
  // 0. Scoped Salon Code Auto-Detection for SaaS (?10a5n or ?salon=10a5n or ?code=10a5n)
  const [scopedSalonCode, setScopedSalonCode] = useState<string>(() => {
    if (typeof window === 'undefined') return settings.salonCode || settings.salonId || '';
    try {
      const params = new URLSearchParams(window.location.search);
      const fromQuery = params.get('salon') || params.get('code');
      if (fromQuery) {
        localStorage.setItem('smartcut_registered_salon_code', fromQuery);
        return fromQuery;
      }
      
      // Bare query check
      const rawSearch = window.location.search.replace(/^\?/, '').trim();
      if (rawSearch && !rawSearch.includes('=') && rawSearch.length <= 12) {
        localStorage.setItem('smartcut_registered_salon_code', rawSearch);
        return rawSearch;
      }

      // Hash check
      const rawHash = window.location.hash.replace(/^#/, '').trim();
      if (rawHash && !rawHash.includes('/') && rawHash.length <= 12 && rawHash !== 'reservation') {
        localStorage.setItem('smartcut_registered_salon_code', rawHash);
        return rawHash;
      }

      const saved = localStorage.getItem('smartcut_registered_salon_code');
      if (saved) return saved;
    } catch (e) {}

    return settings.salonCode || settings.salonId || '';
  });

  // 1. Client Auth State
  const [currentClient, setCurrentClient] = useState<ClientPortalAccount | null>(() => {
    try {
      const saved = localStorage.getItem('smartcut_current_client');
      if (saved) return JSON.parse(saved);
    } catch (e) {}
    return null;
  });

  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [authForm, setAuthForm] = useState({
    username: '',
    password: '',
    name: '',
    phone: '',
    email: '',
    referredByPhone: '',
    country: 'المملكة العربية السعودية'
  });
  const [authError, setAuthError] = useState('');
  const [authSuccessMsg, setAuthSuccessMsg] = useState('');
  const [isSubmittingAuth, setIsSubmittingAuth] = useState(false);
  const [matchedExistingClientName, setMatchedExistingClientName] = useState<string>('');
  const [isLookingUpClientPhone, setIsLookingUpClientPhone] = useState(false);
  const [usernameAvailability, setUsernameAvailability] = useState<'checking' | 'available' | 'taken' | 'idle'>('idle');
  const [showPassword, setShowPassword] = useState(false);

  // العميل المرشِّح المستنتج من رقم الهاتف أو الكود المدخل في بوابة الحجز
  const referrerClientInPortal = useMemo(() => {
    const rawRef = (authForm.referredByPhone || '').trim();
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
  }, [authForm.referredByPhone, clients]);

  // فحص توفر اسم المستخدم تلقائياً عند الكتابة في وضع التسجيل
  useEffect(() => {
    if (authMode !== 'register') {
      setUsernameAvailability('idle');
      return;
    }
    const raw = authForm.username.trim().toLowerCase();
    if (raw.length < 3) {
      setUsernameAvailability('idle');
      return;
    }

    let isMounted = true;
    const timer = setTimeout(async () => {
      setUsernameAvailability('checking');
      const isAvail = await DB.checkClientUsernameAvailable(raw);
      if (isMounted) {
        setUsernameAvailability(isAvail ? 'available' : 'taken');
      }
    }, 450);

    return () => {
      isMounted = false;
      clearTimeout(timer);
    };
  }, [authForm.username, authMode]);

  const [platformLogoUrl, setPlatformLogoUrl] = useState<string>('');

  useEffect(() => {
    let isMounted = true;
    const loadPlatformLogo = async () => {
      try {
        const pSettings = await DB.fetchPlatformSettings();
        if ((pSettings?.logoUrl || pSettings?.platformLogoUrl) && isMounted) {
          setPlatformLogoUrl(pSettings.logoUrl || pSettings.platformLogoUrl || '');
        }
      } catch (e) {
        console.warn('Failed to load platform logo for client portal:', e);
      }
    };
    loadPlatformLogo();
    return () => { isMounted = false; };
  }, []);

  // Dynamic Scoped Salon Data State
  const [salonInfo, setSalonInfo] = useState<{
    id?: string;
    code?: string;
    name: string;
    logoUrl?: string;
    phone?: string;
    address?: string;
    country?: string;
    currency?: string;
    salonType?: string;
  }>({
    id: settings.salonId,
    code: scopedSalonCode,
    name: (settings.salonName && settings.salonName !== 'منظومة سمارت كت برو') ? settings.salonName : 'صالون العناية',
    logoUrl: settings.logoUrl || '',
    phone: settings.phone || '',
    address: settings.address || '',
    country: settings.country || 'المملكة العربية السعودية',
    currency: settings.currency || 'SAR',
    salonType: settings.salonType || 'men'
  });

  const [portalBranches, setPortalBranches] = useState<Branch[]>(branches);
  const [portalServices, setPortalServices] = useState<ServiceItem[]>(services);
  const [portalEmployees, setPortalEmployees] = useState<Employee[]>(employees);
  const [portalCategories, setPortalCategories] = useState<Category[]>(categories);
  const [portalSettings, setPortalSettings] = useState<AppSettings>(settings);

  useEffect(() => {
    let isMounted = true;
    const resolveTargetSalon = async () => {
      try {
        const cleanCode = (scopedSalonCode || '').trim().toLowerCase();
        if (!cleanCode) return;

        // 1. Check local storage / local salons
        const localSalons = SubscriptionService.getSalons();
        let matched = localSalons.find(s => s.code?.toLowerCase() === cleanCode || s.id?.toLowerCase() === cleanCode);

        // 2. Query Supabase Cloud Salons table
        const cloudSalons = await DB.fetchSalons();
        if (cloudSalons && cloudSalons.length > 0) {
          const cloudMatched = cloudSalons.find((s: any) => s.code?.toLowerCase() === cleanCode || s.id?.toLowerCase() === cleanCode);
          if (cloudMatched) {
            matched = cloudMatched;
          }
        }

        if (matched && isMounted) {
          const sId = matched.id;
          const [dbSettings, dbBranches, dbServices, dbEmployees, dbCategories] = await Promise.allSettled([
            DB.fetchSettings(sId),
            DB.fetchBranches(sId),
            DB.fetchServices(sId),
            DB.fetchEmployees(sId),
            DB.fetchCategories(sId)
          ]);

          const sData = dbSettings.status === 'fulfilled' ? dbSettings.value : null;
          const bData = dbBranches.status === 'fulfilled' ? dbBranches.value : [];
          const srvData = dbServices.status === 'fulfilled' ? dbServices.value : [];
          const empData = dbEmployees.status === 'fulfilled' ? dbEmployees.value : [];
          const catData = dbCategories.status === 'fulfilled' ? dbCategories.value : [];

          if (sData) {
            setPortalSettings(prev => ({
              ...prev,
              ...sData,
              bookingRules: sData.bookingRules || sData.booking_rules || prev.bookingRules
            }));
          }

          setSalonInfo({
            id: matched.id,
            code: matched.code,
            name: sData?.salonName || matched.name || 'صالون العناية',
            logoUrl: sData?.logoUrl || matched.logoUrl || '',
            phone: sData?.phone || matched.phone || '',
            address: sData?.address || matched.address || '',
            country: sData?.country || matched.country || 'المملكة العربية السعودية',
            currency: sData?.currency || matched.currency || 'SAR',
            salonType: sData?.salonType || matched.salonType || 'men'
          });

          if (bData && bData.length > 0) {
            setPortalBranches(bData.map((b: any) => ({
              ...b,
              salonId: matched.id,
              salonCode: matched.code
            })));
          } else {
            setPortalBranches([{
              id: 'b-main',
              salonId: matched.id,
              salonCode: matched.code,
              name: `الفرع الرئيسي (${matched.name})`,
              code: 'BR-01',
              country: matched.country || 'المملكة العربية السعودية',
              currency: matched.currency || 'SAR',
              isMain: true,
              address: matched.address || 'المركز الرئيسي',
              phone: matched.phone,
              isActive: true
            }]);
          }

          if (srvData && srvData.length > 0) setPortalServices(srvData.map(dbServiceToApp));
          if (empData && empData.length > 0) setPortalEmployees(empData.map(dbEmployeeToApp));
          if (catData && catData.length > 0) setPortalCategories(catData.map(toCamel));
        }
      } catch (err) {
        console.warn('Error resolving target salon in ClientReservationPortal:', err);
      }
    };

    resolveTargetSalon();
    return () => { isMounted = false; };
  }, [scopedSalonCode]);

  // Active View: 'booking_wizard' | 'my_bookings' | 'auth_modal'
  const [activePortalTab, setActivePortalTab] = useState<'wizard' | 'my_bookings'>('wizard');

  // 2. Simplified 3-Step Booking Wizard: 1: Services & Gallery -> 2: Date, Staff & Time -> 3: Confirm
  const [currentStep, setCurrentStep] = useState<number>(1);
  const [step1SubTab, setStep1SubTab] = useState<'services' | 'gallery'>('services');
  const [galleryFilterCat, setGalleryFilterCat] = useState<string>('all');
  const [selectedReferenceLook, setSelectedReferenceLook] = useState<{
    imageUrl: string;
    title: string;
    isCustomUpload?: boolean;
    sizeKb?: number;
  } | null>(null);
  const [isUploadingClientPhoto, setIsUploadingClientPhoto] = useState(false);
  const [clientPhotoUploadError, setClientPhotoUploadError] = useState('');

  const handleClientPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setClientPhotoUploadError('');
    setIsUploadingClientPhoto(true);
    try {
      const targetSalonId = salonInfo.id || effectiveSettings.salonId || settings.salonId || '';
      const res = await DB.uploadClientBookingPhoto({
        file,
        salonId: targetSalonId,
        branchId: selectedBranchId,
        oldImageUrl: selectedReferenceLook?.isCustomUpload ? selectedReferenceLook.imageUrl : undefined
      });
      if (res.error || !res.url) {
        setClientPhotoUploadError(res.error || 'تعذر رفع الصورة. يرجى المحاولة مرة أخرى.');
      } else {
        setSelectedReferenceLook({
          imageUrl: res.url,
          title: 'صورة مرفوعة من العميل',
          isCustomUpload: true,
          sizeKb: res.sizeBytes ? Math.max(1, Math.round(res.sizeBytes / 1024)) : undefined
        });
      }
    } catch (err: any) {
      setClientPhotoUploadError(err?.message || 'حدث خطأ أثناء رفع الصورة.');
    } finally {
      setIsUploadingClientPhoto(false);
    }
  };

  const handleRemoveReferenceLook = async () => {
    if (selectedReferenceLook?.isCustomUpload && selectedReferenceLook.imageUrl) {
      DB.deleteClientBookingPhoto(selectedReferenceLook.imageUrl).catch(() => {});
    }
    setSelectedReferenceLook(null);
    setClientPhotoUploadError('');
  };

  // Effective Salon Country (automatically inherited from the opened salon link — never asks the client)
  const clientCountry = salonInfo.country || effectiveSettings.country || currentClient?.country || 'جمهورية مصر العربية';

  // Isolated Per-Salon Gallery (strictly scoped to this salonId only — zero cross-salon mixing)
  const salonGalleryItems: SalonGalleryItem[] = useMemo(() => {
    const activeSalonId = salonInfo.id || effectiveSettings.salonId || settings.salonId || '';
    const raw = effectiveSettings.salonGallery || settings.salonGallery || [];
    if (!Array.isArray(raw)) return [];
    return raw.filter(item => item && item.imageUrl && (!item.salonId || !activeSalonId || item.salonId === activeSalonId));
  }, [effectiveSettings.salonGallery, settings.salonGallery, salonInfo.id, effectiveSettings.salonId, settings.salonId]);

  // Effective Settings combining incoming settings & scoped portalSettings
  const effectiveSettings: AppSettings = useMemo(() => {
    return {
      ...settings,
      ...portalSettings,
      bookingRules: portalSettings.bookingRules || settings.bookingRules
    };
  }, [settings, portalSettings]);

  // 3. Branches matching Client's Country
  const effectiveBranches = portalBranches.length > 0 ? portalBranches : branches;
  const effectiveServices = portalServices.length > 0 ? portalServices : services;
  const effectiveEmployees = portalEmployees.length > 0 ? portalEmployees : employees;
  const effectiveCategories = portalCategories.length > 0 ? portalCategories : categories;

  const countryBranches = useMemo(() => {
    if (!effectiveBranches || effectiveBranches.length === 0) {
      return [{
        id: 'b-main',
        name: `الفرع الرئيسي (${salonInfo.name})`,
        code: 'B01',
        country: clientCountry,
        currency: salonInfo.currency || effectiveSettings.currency || 'SAR',
        isMain: true,
        address: salonInfo.address || effectiveSettings.address || 'المركز الرئيسي',
        phone: salonInfo.phone || effectiveSettings.phone,
        isActive: true
      }];
    }
    const filtered = effectiveBranches.filter(b => {
      if (!b.country) return true; // fallback
      return b.country.trim().toLowerCase().includes(clientCountry.trim().toLowerCase()) ||
             clientCountry.trim().toLowerCase().includes(b.country.trim().toLowerCase());
    });
    return filtered.length > 0 ? filtered : effectiveBranches;
  }, [effectiveBranches, clientCountry, salonInfo, effectiveSettings]);

  const [selectedBranchId, setSelectedBranchId] = useState<string>(() => {
    return countryBranches[0]?.id || 'b-main';
  });

  // Ensure selectedBranchId stays valid when country changes
  useEffect(() => {
    if (countryBranches.length > 0 && !countryBranches.some(b => b.id === selectedBranchId)) {
      setSelectedBranchId(countryBranches[0].id);
    }
  }, [countryBranches, selectedBranchId]);

  const activeBranch = countryBranches.find(b => b.id === selectedBranchId) || countryBranches[0];
  const currency = activeBranch?.currency || salonInfo.currency || effectiveSettings.currency || 'SAR';

  // 4. Branch Specific Services
  const branchServices = useMemo(() => {
    const activeSrv = effectiveServices.filter(s => s.isActive !== false);
    const matching = activeSrv.filter(s => !s.branchId || s.branchId === selectedBranchId);
    if (matching.length > 0) return matching;
    return activeSrv; // Fallback so services are never lost if branchId differs
  }, [effectiveServices, selectedBranchId]);

  // 5. Branch Specific Employees
  const branchEmployees = useMemo(() => {
    const activeStaff = effectiveEmployees.filter(e => e.isActive !== false && !e.isBlacklisted);
    const matching = activeStaff.filter(e => !e.branchId || e.branchId === selectedBranchId);
    if (matching.length > 0) return matching;
    return activeStaff; // Fallback so staff are never lost if branchId differs
  }, [effectiveEmployees, selectedBranchId]);

  // Selected Services in Wizard
  const [selectedServiceIds, setSelectedServiceIds] = useState<string[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');

  // Salon Country IANA Timezone (never UTC!)
  const salonTz = useMemo(() => {
    return getSalonTimezone(
      {
        timezone: effectiveSettings.timezone,
        country: salonInfo.country || effectiveSettings.country || settings.country,
        currency: salonInfo.currency || effectiveSettings.currency || settings.currency
      },
      activeBranch
    );
  }, [effectiveSettings.timezone, effectiveSettings.country, effectiveSettings.currency, salonInfo.country, salonInfo.currency, settings.country, settings.currency, activeBranch]);

  const salonTodayStr = useMemo(() => utcToSalonLocal(new Date(), salonTz).dateStr, [salonTz]);

  // Helper to display any booking date/time strictly in the salon's country timezone (never UTC)
  const formatBookingDateTime = (rawDate?: string, rawTime?: string): { date: string; time: string } => {
    let dateStr = (rawDate || '').trim();
    let timeStr = (rawTime || '').trim();

    if (dateStr.includes('T') && (dateStr.endsWith('Z') || /[+-]\d{2}:?\d{2}$/.test(dateStr))) {
      const conv = utcToSalonLocal(dateStr, salonTz);
      dateStr = conv.dateStr;
      if (!timeStr) timeStr = conv.formattedArabic;
    } else if (dateStr.includes('T')) {
      dateStr = dateStr.split('T')[0];
    } else if (dateStr.includes(' ')) {
      dateStr = dateStr.split(' ')[0];
    }

    if (timeStr.includes('T') && (timeStr.endsWith('Z') || /[+-]\d{2}:?\d{2}$/.test(timeStr))) {
      timeStr = utcToSalonLocal(timeStr, salonTz).formattedArabic;
    } else if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(timeStr)) {
      const [hRaw, mRaw] = timeStr.split(':').map(Number);
      if (!isNaN(hRaw) && !isNaN(mRaw)) {
        const period = hRaw >= 12 ? 'م' : 'ص';
        const h12 = hRaw % 12 === 0 ? 12 : hRaw % 12;
        timeStr = `${String(h12).padStart(2, '0')}:${String(mRaw).padStart(2, '0')} ${period}`;
      }
    }

    return { date: dateStr, time: timeStr || '--:--' };
  };

  // Selected Date & Staff (strictly initialized to Salon Country Today, never UTC)
  const [selectedDate, setSelectedDate] = useState<string>(() => {
    const initTz = getSalonTimezone(settings, activeBranch);
    return utcToSalonLocal(new Date(), initTz).dateStr;
  });

  // Keep selectedDate synced if salon timezone resolves after async salon fetch and date was in the past
  useEffect(() => {
    if (selectedDate < salonTodayStr) {
      setSelectedDate(salonTodayStr);
    }
  }, [salonTodayStr]);
  const [selectedStaffId, setSelectedStaffId] = useState<string>('any'); // 'any' or employeeId
  const [selectedTimeSlot, setSelectedTimeSlot] = useState<string>('');
  const [bookingNotes, setBookingNotes] = useState<string>('');
  const [completedBookingResult, setCompletedBookingResult] = useState<Booking | null>(null);

  // Auto-fetch existing client's name from salon DB when typing phone during first-time registration
  useEffect(() => {
    if (authMode !== 'register') {
      setMatchedExistingClientName('');
      return;
    }
    const cleanDigits = (authForm.phone || '').trim().replace(/\D/g, '');
    if (cleanDigits.length < 8) {
      setMatchedExistingClientName('');
      return;
    }

    // 1. Instant local match in loaded salon clients
    const tail9 = cleanDigits.slice(-9);
    const localMatch = (clients || []).find(c => {
      const cDigits = (c.phone || '').replace(/\D/g, '');
      return cDigits === cleanDigits || (tail9.length >= 9 && cDigits.endsWith(tail9));
    });
    if (localMatch?.name) {
      setMatchedExistingClientName(localMatch.name);
      setAuthForm(prev => (prev.name.trim() ? prev : { ...prev, name: localMatch.name }));
      return;
    }

    // 2. Debounced lookup in Supabase clients table for this salon
    let cancelled = false;
    const timer = setTimeout(async () => {
      setIsLookingUpClientPhone(true);
      try {
        const targetSalonId = salonInfo.id || effectiveSettings.salonId || settings.salonId || '';
        const found = await DB.findSalonClientByPhone(cleanDigits, targetSalonId);
        if (!cancelled && found?.name) {
          setMatchedExistingClientName(found.name);
          setAuthForm(prev => ({
            ...prev,
            name: found.name,
            email: prev.email || found.email || ''
          }));
        } else if (!cancelled) {
          setMatchedExistingClientName('');
        }
      } finally {
        if (!cancelled) setIsLookingUpClientPhone(false);
      }
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [authForm.phone, authMode, clients, salonInfo.id, effectiveSettings.salonId, settings.salonId]);

  // Handle New Client Registration (Phone + Password + Name; Country auto-inherited from salon)
  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthSuccessMsg('');

    const rawPhone = (authForm.phone || '').trim();
    const cleanPhone = rawPhone.replace(/\D/g, '');
    if (!cleanPhone || cleanPhone.length < 8) {
      setAuthError('يرجى إدخال رقم موبايل صحيح (8 أرقام على الأقل)');
      return;
    }

    if (!authForm.password || authForm.password.length < 4) {
      setAuthError('يرجى إدخال كلمة مرور مكونة من 4 خانات على الأقل');
      return;
    }

    if (!authForm.name.trim()) {
      setAuthError('يرجى إدخال اسمك الكامل');
      return;
    }

    setIsSubmittingAuth(true);

    try {
      // 1. Verify phone uniqueness
      const isPhoneAvail = await DB.checkClientPhoneAvailable(cleanPhone);
      if (!isPhoneAvail) {
        setAuthError('رقم الموبايل مسجّل بالفعل، يرجى تسجيل الدخول مباشرة باستخدام رقم موبايلك وكلمة المرور');
        setIsSubmittingAuth(false);
        return;
      }

      const inheritedCountry = salonInfo.country || effectiveSettings.country || settings.country || 'جمهورية مصر العربية';
      const cleanEmail = (authForm.email || '').trim();
      const cleanReferredBy = (authForm.referredByPhone && authForm.referredByPhone.trim().replace(/\D/g, '') !== cleanPhone) 
        ? authForm.referredByPhone.trim() 
        : undefined;

      const primaryCode = scopedSalonCode || salonInfo.code || settings.salonCode || '';
      const primarySalonId = salonInfo.id || settings.salonId || '';

      const newAccount: ClientPortalAccount = {
        id: 'cli-' + Date.now(),
        username: cleanPhone,
        password: authForm.password,
        name: authForm.name.trim(),
        phone: cleanPhone,
        email: cleanEmail || undefined,
        country: inheritedCountry,
        referredByPhone: cleanReferredBy,
        isVerified: true,
        createdAt: new Date().toISOString(),
        salonId: primarySalonId,
        salonCode: primaryCode,
        linkedSalonCodes: primaryCode ? [primaryCode] : []
      };

      const savedAccount = await DB.saveClientPortalAccount(newAccount);
      const finalAccount = savedAccount || newAccount;

      setCurrentClient(finalAccount);
      localStorage.setItem('smartcut_current_client', JSON.stringify(finalAccount));

      // Auto-sync client to Central Salon Clients database if not exists
      if (onSaveClient && primaryCode) {
        const existingInSalon = clients.find(c => 
          c.phone && c.phone.replace(/\D/g, '') === cleanPhone
        );
        if (!existingInSalon) {
          const newSalonClient: Client = {
            id: 'C-' + Date.now(),
            name: finalAccount.name,
            phone: cleanPhone,
            email: cleanEmail || undefined,
            referredByPhone: cleanReferredBy,
            notes: `عميل مسجل ببوابة الحجز - صالون: (${primaryCode}) - ${inheritedCountry}`,
            loyaltyPoints: 0,
            cashback: 0,
            createdAt: new Date().toISOString()
          };
          onSaveClient(newSalonClient);
        }
      }

      setAuthSuccessMsg('تم إنشاء الحساب بنجاح! مرحباً بك');
    } catch (err: any) {
      setAuthError('حدث خطأ أثناء حفظ الحساب: ' + (err.message || ''));
    } finally {
      setIsSubmittingAuth(false);
    }
  };

  // Handle Direct Login (Phone + Password ONLY)
  const handleDirectLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthSuccessMsg('');

    const cleanPhone = (authForm.phone || '').trim().replace(/\D/g, '');
    const inputPassword = authForm.password;

    if (!cleanPhone || cleanPhone.length < 8) {
      setAuthError('يرجى إدخال رقم الموبايل المسجل بشكل صحيح');
      return;
    }

    if (!inputPassword) {
      setAuthError('يرجى إدخال كلمة المرور');
      return;
    }

    setIsSubmittingAuth(true);

    try {
      let foundAccount: any = await DB.fetchClientPortalAccountByPhone(cleanPhone);

      if (!foundAccount) {
        setAuthError('رقم الموبايل غير مسجل لدينا، يرجى التأكد أو إنشاء حساب جديد');
        setIsSubmittingAuth(false);
        return;
      }

      if (foundAccount.password && foundAccount.password !== inputPassword) {
        setAuthError('كلمة المرور غير صحيحة، يرجى التأكد وإعادة المحاولة');
        setIsSubmittingAuth(false);
        return;
      }

      setCurrentClient(foundAccount);
      localStorage.setItem('smartcut_current_client', JSON.stringify(foundAccount));

      // Keep the opened salon link active; only fallback to client's linked salon if no scoped link was opened
      if (!scopedSalonCode) {
        const clientSalonCode = foundAccount.salonCode || (foundAccount.linkedSalonCodes && foundAccount.linkedSalonCodes[0]);
        if (clientSalonCode) {
          setScopedSalonCode(clientSalonCode);
          localStorage.setItem('smartcut_registered_salon_code', clientSalonCode);
        }
      }

      setAuthSuccessMsg(`أهلاً بك مجدداً يا ${foundAccount.name}!`);
    } catch (err: any) {
      setAuthError('حدث خطأ أثناء تسجيل الدخول: ' + (err.message || ''));
    } finally {
      setIsSubmittingAuth(false);
    }
  };

  // Handle Logout
  const handleLogout = () => {
    if (confirm('هل ترغب في تسجيل الخروج؟')) {
      setCurrentClient(null);
      localStorage.removeItem('smartcut_current_client');
    }
  };

  // Selected Services Objects & Calculations
  const selectedServicesList = useMemo(() => {
    return branchServices.filter(s => selectedServiceIds.includes(s.id));
  }, [branchServices, selectedServiceIds]);

  const totalBookingPrice = useMemo(() => {
    return selectedServicesList.reduce((sum, s) => sum + (s.price || 0), 0);
  }, [selectedServicesList]);

  const totalEstimatedDuration = useMemo(() => {
    return selectedServicesList.reduce((sum, s) => sum + (s.durationMinutes || 30), 0);
  }, [selectedServicesList]);

  // Generate Available Dates (Next 14 Days strictly in Salon Country Timezone — NEVER UTC)
  const availableDates = useMemo(() => {
    const dates = [];
    const [baseY, baseM, baseD] = salonTodayStr.split('-').map(Number);
    const noonBaseUtc = Date.UTC(baseY, baseM - 1, baseD, 12, 0, 0);
    for (let i = 0; i < 14; i++) {
      const d = new Date(noonBaseUtc + i * 86400000);
      const iso = utcToSalonLocal(d, salonTz).dateStr;
      const dayName = d.toLocaleDateString('ar-SA', { weekday: 'short', timeZone: salonTz });
      const dayNum = Number(iso.split('-')[2]);
      const monthName = d.toLocaleDateString('ar-SA', { month: 'short', timeZone: salonTz });
      dates.push({ iso, dayName, dayNum, monthName, isToday: i === 0, isTomorrow: i === 1 });
    }
    return dates;
  }, [salonTodayStr, salonTz]);

  // Check if selected date is fully blocked by administration
  const isSelectedDateBlocked = useMemo(() => {
    return isDateBlocked(selectedDate, effectiveSettings);
  }, [selectedDate, effectiveSettings]);

  // Effective slot interval & duration-rounded blocked window
  const slotInterval = useMemo(() => getSlotIntervalMinutes(effectiveSettings), [effectiveSettings]);
  const requiredBlockedMinutes = useMemo(
    () => getEffectiveBlockedMinutes(totalEstimatedDuration, slotInterval),
    [totalEstimatedDuration, slotInterval]
  );

  // Only show staff who are actually working (not on leave / weekly day off / inactive) on selectedDate
  const availableStaffForSelectedDate = useMemo(() => {
    return branchEmployees.filter(emp => isStaffAvailableOnDate(emp, selectedDate, effectiveSettings).available);
  }, [branchEmployees, selectedDate, effectiveSettings]);

  // Reset selectedStaffId to 'any' if the chosen staff member is unavailable on the newly picked date
  useEffect(() => {
    if (selectedStaffId !== 'any' && !availableStaffForSelectedDate.some(e => e.id === selectedStaffId)) {
      setSelectedStaffId('any');
      setSelectedTimeSlot('');
    }
  }, [selectedDate, availableStaffForSelectedDate, selectedStaffId]);

  // Generate Time Slots with duration-aware overlap blocking, leaves, permissions, and shift bounds
  const timeSlots = useMemo(() => {
    if (isSelectedDateBlocked) return [];

    const slots = generateSalonTimeSlots(effectiveSettings);

    return slots.map(slot => {
      // 1. Is any part of this duration blocked by admin?
      if (isHourBlocked(selectedDate, slot, effectiveSettings, requiredBlockedMinutes)) {
        return { time: slot, isAvailable: false, reason: 'فترة مغلقة إدارياً' };
      }

      // 2. Specific specialist selected
      if (selectedStaffId !== 'any') {
        const emp = branchEmployees.find(e => e.id === selectedStaffId);
        if (emp) {
          const staffDayCheck = isStaffAvailableOnDate(emp, selectedDate, effectiveSettings);
          if (!staffDayCheck.available) {
            return { time: slot, isAvailable: false, reason: staffDayCheck.reason };
          }
          const staffHourCheck = isStaffAvailableAtTime(emp, slot, requiredBlockedMinutes, selectedDate);
          if (!staffHourCheck.available) {
            return { time: slot, isAvailable: false, reason: staffHourCheck.reason };
          }

          const staffBookingCheck = isStaffBookedAtSlot(
            selectedStaffId,
            selectedDate,
            slot,
            bookings,
            effectiveSettings,
            selectedBranchId,
            requiredBlockedMinutes,
            branchServices
          );
          if (staffBookingCheck.isBooked) {
            return { time: slot, isAvailable: false, reason: 'محجوزة' };
          }
        }
      } else {
        // "Any available staff": at least one eligible staff member must be free for the ENTIRE duration
        if (branchEmployees.length === 0) {
          return { time: slot, isAvailable: true };
        }

        const availableStaffList = availableStaffForSelectedDate.filter(emp => {
          const hourOk = isStaffAvailableAtTime(emp, slot, requiredBlockedMinutes, selectedDate).available;
          if (!hourOk) return false;
          const bookedOk = !isStaffBookedAtSlot(
            emp.id,
            selectedDate,
            slot,
            bookings,
            effectiveSettings,
            selectedBranchId,
            requiredBlockedMinutes,
            branchServices
          ).isBooked;
          return bookedOk;
        });

        if (availableStaffList.length === 0) {
          if (availableStaffForSelectedDate.length === 0) {
            return { time: slot, isAvailable: false, reason: 'إجازة' };
          }
          const allOutsideShift = availableStaffForSelectedDate.every(
            emp => !isStaffAvailableAtTime(emp, slot, requiredBlockedMinutes, selectedDate).available
          );
          if (allOutsideShift) {
            return { time: slot, isAvailable: false, reason: 'خارج الدوام' };
          }
          return { time: slot, isAvailable: false, reason: 'محجوزة بالكامل' };
        }
      }

      return { time: slot, isAvailable: true };
    });
  }, [bookings, selectedBranchId, selectedDate, selectedStaffId, isSelectedDateBlocked, effectiveSettings, branchEmployees, availableStaffForSelectedDate, requiredBlockedMinutes, branchServices]);

  // Toggle Service Selection
  const toggleService = (serviceId: string) => {
    setSelectedServiceIds(prev => 
      prev.includes(serviceId) ? prev.filter(id => id !== serviceId) : [...prev, serviceId]
    );
  };

  // Submit Final Booking
  const handleConfirmBooking = async () => {
    if (!currentClient) {
      alert('يرجى تسجيل الدخول أو إنشاء حساب لتأكيد حجزك');
      return;
    }
    if (selectedServicesList.length === 0) {
      alert('يرجى اختيار خدمة واحدة على الأقل');
      return;
    }
    if (!selectedTimeSlot) {
      alert('يرجى اختيار وقت الموعد المناسب');
      return;
    }

    const assignedStaff = selectedStaffId !== 'any' 
      ? branchEmployees.find(e => e.id === selectedStaffId) 
      : (availableStaffForSelectedDate.find(emp =>
          isStaffAvailableAtTime(emp, selectedTimeSlot, requiredBlockedMinutes, selectedDate).available &&
          !isStaffBookedAtSlot(emp.id, selectedDate, selectedTimeSlot, bookings, effectiveSettings, selectedBranchId, requiredBlockedMinutes, branchServices).isBooked
        ) || availableStaffForSelectedDate[0] || branchEmployees[0]);

    const bookingCode = '#SC-' + Math.floor(100000 + Math.random() * 900000);
    const queueNumber = await QueueService.getNextBookingQueueNumberAsync(settings.salonId, selectedBranchId, selectedDate);

    const bookingServices: BookingService[] = selectedServicesList.map(s => ({
      id: 'bs-' + Math.random().toString(36).substr(2, 9),
      serviceId: s.id,
      serviceName: s.name,
      technicianId: assignedStaff?.id || 'any',
      technicianName: assignedStaff?.name || 'أي خبير متاح',
      price: s.price,
      durationMinutes: s.durationMinutes || 30
    }));

    const combinedNotes = [
      selectedReferenceLook
        ? (selectedReferenceLook.isCustomUpload
            ? 'مرفق صورة مرجعية مرفوعة من العميل'
            : `اللوك المطلوب من المعرض: ${selectedReferenceLook.title}`)
        : '',
      bookingNotes.trim()
    ].filter(Boolean).join(' | ');

    const newBooking: Booking = {
      id: 'b-online-' + Date.now(),
      salonId: salonInfo.id || settings.salonId,
      branchId: selectedBranchId,
      clientName: currentClient.name,
      phone: currentClient.phone || '',
      customerEmail: currentClient.email || '',
      date: selectedDate,
      time: selectedTimeSlot,
      status: 'pending',
      advancePayments: [],
      services: bookingServices,
      totalAmount: totalBookingPrice,
      totalDurationMinutes: totalEstimatedDuration,
      referencePhotoUrl: selectedReferenceLook?.imageUrl,
      referenceStyleTitle: selectedReferenceLook?.title,
      notes: combinedNotes,
      source: 'online',
      bookingCode,
      queueNumber,
      createdAt: new Date().toISOString(),
      createdBy: currentClient.id || 'online_portal',
      createdByName: `${currentClient.name} (أونلاين)`
    };

    // Auto-sync client to Central Salon Clients database if not exists
    let existingInSalon = (clients || []).find(c => c.phone && c.phone.trim() === (currentClient.phone || '').trim());
    if (!existingInSalon && currentClient.phone) {
      if (onSaveClient) {
        const newSalonClient: Client = {
          id: 'c-web-' + Date.now(),
          name: currentClient.name,
          phone: currentClient.phone,
          email: currentClient.email || '',
          notes: `عميل أونلاين مسجل - اسم مستخدم: (${currentClient.username}) - كود صالون: (${scopedSalonCode})`,
          loyaltyPoints: 0,
          cashback: 0,
          createdAt: new Date().toISOString()
        };
        onSaveClient(newSalonClient);
        existingInSalon = newSalonClient;
      }
    }

    // 1. Save in system state
    onSaveBooking(newBooking);
    setCompletedBookingResult(newBooking);

    // 2. إدراج الحجز في شاشة المناداة إذا كان الحجز بتاريخ اليوم بتوقيت دولة الصالون (وبدون فتح أي فاتورة معلقة نهائياً)
    if (selectedDate === salonTodayStr) {
      try {
        await QueueService.createTicketFromBooking({
          booking: newBooking,
          salonId: salonInfo.id || settings.salonId,
          branchId: selectedBranchId,
          client: existingInSalon || {
            id: currentClient.id || 'C-' + Date.now(),
            name: currentClient.name,
            phone: currentClient.phone || '',
            loyaltyPoints: 0,
            cashback: 0,
            createdAt: new Date().toISOString()
          }
        });
      } catch (e) {
        console.warn('Failed to sync queue ticket for online booking:', e);
      }
    }

    // 3. Send WhatsApp confirmation message via Evolution API
    if (currentClient.phone) {
      const waText = `*${salonInfo.name || settings.salonName || 'صالون العناية'}*\n\nأهلاً بكِ ${currentClient.name}\nتم استلام طلب حجزك بنجاح وسنقوم بتأكيده فوراً.\n\n*رقم دورك المبدئي بالصالون:* B-${queueNumber}\n*الفرع:* ${activeBranch?.name || 'الفرع المحدد'}\n*الموعد:* ${selectedDate} • ${selectedTimeSlot}\n*الخبير:* ${assignedStaff?.name || 'طاقم العمل المتميز'}\n*الخدمات:* ${selectedServicesList.map(s => s.name).join('، ')}\n*الإجمالي:* ${totalBookingPrice} ${currency}\n*كود الحجز:* ${bookingCode}\n\nشكراً لثقتكم بنا ونسعد بخدمتكم دائماً!`;

      try {
        if (EvolutionApiService.isConfigured(settings, selectedBranchId)) {
          await EvolutionApiService.sendTextMessage(settings, currentClient.phone, waText, selectedBranchId);
        }
      } catch (e) {}
    }

    // Reset wizard
    setSelectedServiceIds([]);
    setSelectedTimeSlot('');
    setBookingNotes('');
    setSelectedReferenceLook(null);
    setStep1SubTab('services');
    setCurrentStep(1);
  };

  // Check if client is allowed to self-cancel a booking based on salon's clientCancelMinHours policy (strictly in Salon Country Timezone)
  const canClientCancelBooking = (b: Booking): { allowed: boolean; reason?: string } => {
    if (b.status !== 'pending' && b.status !== 'confirmed') return { allowed: false };
    const minHours = Number(effectiveSettings.bookingRules?.clientCancelMinHours ?? 2);
    if (minHours <= 0) return { allowed: true };
    try {
      const norm = formatBookingDateTime(b.date, b.time);
      const slotMin = timeSlotToMinutes(b.time || '12:00');
      const hhmm = `${String(Math.floor(slotMin / 60)).padStart(2, '0')}:${String(slotMin % 60).padStart(2, '0')}`;
      const bookingUtcIso = localSalonTimeToUtcIso(norm.date, hhmm, salonTz);
      const bookingMs = new Date(bookingUtcIso).getTime();
      const diffHours = (bookingMs - Date.now()) / (1000 * 60 * 60);
      if (diffHours < minHours) {
        return { allowed: false, reason: `الإلغاء متاح قبل الموعد بـ ${minHours} ساعة على الأقل` };
      }
      return { allowed: true };
    } catch {
      return { allowed: true };
    }
  };

  // Visit Evaluation Modal State & Local Evaluations Cache
  const [visitEvalModalState, setVisitEvalModalState] = useState<{ isOpen: boolean; bookingId?: string }>({ isOpen: false });
  const [localEvaluations, setLocalEvaluations] = useState<VisitEvaluationRecord[]>([]);

  const allSalonEvaluations = useMemo(() => {
    const fromSettings = effectiveSettings.visitEvaluations || settings.visitEvaluations || [];
    const byId = new Map<string, VisitEvaluationRecord>();
    fromSettings.forEach(ev => byId.set(ev.id, ev));
    localEvaluations.forEach(ev => byId.set(ev.id, ev));
    return Array.from(byId.values());
  }, [effectiveSettings.visitEvaluations, settings.visitEvaluations, localEvaluations]);

  // Client's My Bookings List (normalized strictly to Salon Country Timezone)
  const myBookingsList = useMemo(() => {
    if (!currentClient) return [];
    return bookings
      .filter(b => {
        const matchPhone = currentClient.phone && b.phone && b.phone.trim() === currentClient.phone.trim();
        const matchEmail = currentClient.email && b.customerEmail && b.customerEmail.trim().toLowerCase() === currentClient.email.trim().toLowerCase();
        const matchName = b.clientName && b.clientName.trim().toLowerCase() === currentClient.name.trim().toLowerCase();
        return matchPhone || matchEmail || matchName;
      })
      .map(b => {
        const norm = formatBookingDateTime(b.date, b.time);
        return { ...b, date: norm.date, time: norm.time };
      })
      .sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
  }, [bookings, currentClient, salonTz]);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 font-sans pb-24 select-none" dir="rtl">
      {/* 1. TOP CLIENT APP HEADER */}
      <header className="sticky top-0 z-40 bg-slate-900/95 backdrop-blur-md border-b border-slate-800 shadow-xl">
        <div className="max-w-2xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          {/* Logo & Salon Info */}
          <div className="flex items-center gap-3">
            {(salonInfo.logoUrl || settings.logoUrl || platformLogoUrl) ? (
              <img 
                src={salonInfo.logoUrl || settings.logoUrl || platformLogoUrl} 
                alt="Salon Logo" 
                className="w-10 h-10 rounded-2xl object-contain bg-white p-0.5 ring-2 ring-emerald-500/30 shadow-lg" 
              />
            ) : (
              <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-emerald-600 via-teal-500 to-indigo-600 flex items-center justify-center text-white font-black shadow-lg shadow-emerald-500/20 ring-2 ring-emerald-500/30">
                <Scissors size={20} />
              </div>
            )}
            <div>
              <h1 className="text-sm sm:text-base font-black text-white leading-tight truncate max-w-[160px] sm:max-w-xs">
                {salonInfo.name || settings.salonName || 'صالون العناية VIP'}
              </h1>
              <div className="flex items-center gap-1.5 text-[10px] text-slate-400 font-bold mt-0.5">
                <span className="bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 px-1.5 py-0.2 rounded-md font-mono flex items-center gap-1">
                  <Lock size={10} />
                  <span>كود: {scopedSalonCode}</span>
                </span>
                <span>•</span>
                <span className="text-slate-300 font-semibold">{clientCountry}</span>
              </div>
            </div>
          </div>

          {/* Right Header: Visit Evaluation + User Profile / Login */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setVisitEvalModalState({ isOpen: true })}
              className="px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/40 shadow-sm"
              title="قيّم زيارتك للصالون"
            >
              <Star size={14} className="fill-amber-400 text-amber-400" />
              <span>قيّم زيارتك</span>
            </button>

            {currentClient ? (
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setActivePortalTab(activePortalTab === 'wizard' ? 'my_bookings' : 'wizard')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer ${
                    activePortalTab === 'my_bookings'
                      ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/30'
                      : 'bg-slate-800 text-slate-300 hover:text-white border border-slate-700'
                  }`}
                >
                  <CalendarIcon size={14} />
                  <span>حجوزاتي ({myBookingsList.length})</span>
                </button>

                <button
                  onClick={handleLogout}
                  className="bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/30 p-2 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                  title="تسجيل الخروج"
                >
                  <LogOut size={15} />
                </button>
              </div>
            ) : (
              <button
                onClick={() => setAuthMode('login')}
                className="bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white px-3.5 py-1.5 rounded-xl text-xs font-extrabold shadow-lg shadow-emerald-600/30 flex items-center gap-1.5 cursor-pointer"
              >
                <User size={14} />
                <span>تسجيل / دخول</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* 2. AUTH MODAL / POPUP IF NOT LOGGED IN */}
      {!currentClient && (
        <div className="max-w-md mx-auto px-4 pt-6">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-2xl relative overflow-hidden">
            <div className="absolute top-0 right-0 w-32 h-32 bg-emerald-500/10 rounded-full blur-2xl pointer-events-none"></div>

            {/* Auth Header & Salon Info */}
            <div className="text-center mb-5">
              {(salonInfo.logoUrl || settings.logoUrl || platformLogoUrl) ? (
                <div className="inline-flex items-center justify-center p-2 rounded-2xl bg-white shadow-xl shadow-emerald-500/20 border border-slate-700 mx-auto mb-2.5 transform hover:scale-105 transition-all duration-300">
                  <img src={salonInfo.logoUrl || settings.logoUrl || platformLogoUrl} alt="Logo" className="w-12 h-12 object-contain rounded-xl" />
                </div>
              ) : (
                <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center mx-auto mb-2.5 transform hover:scale-105 transition-all duration-300">
                  <Sparkles size={22} />
                </div>
              )}
              
              <h2 className="text-xl font-black text-white">
                {authMode === 'login' ? 'تسجيل الدخول لبوابة الحجز' : 'إنشاء حساب عميل جديد'}
              </h2>
              <p className="text-xs text-slate-400 mt-1 font-medium">
                {authMode === 'login'
                  ? 'أدخل رقم موبايلك وكلمة المرور للدخول المباشر وحجز موعدك'
                  : 'أدخل اسمك ورقم موبايلك وكلمة المرور لإنشاء حسابك وبدء الحجز فوراً'}
              </p>

              {scopedSalonCode && (
                <div className="mt-2.5 inline-flex items-center gap-1.5 bg-slate-950/80 border border-slate-800 px-3 py-1 rounded-full text-[11px] text-slate-400 font-mono">
                  <Building2 size={12} className="text-emerald-400" />
                  <span>الصالون: <strong className="text-emerald-400">{salonInfo.name}</strong></span>
                  <span className="text-slate-600">|</span>
                  <span className="text-slate-500 font-mono">{scopedSalonCode}</span>
                </div>
              )}
            </div>

            {/* Mode Switcher Tabs */}
            <div className="grid grid-cols-2 gap-1.5 bg-slate-950 p-1 rounded-2xl border border-slate-800/80 mb-5">
              <button
                type="button"
                onClick={() => {
                  setAuthMode('login');
                  setAuthError('');
                  setAuthSuccessMsg('');
                }}
                className={`py-2 text-xs font-black rounded-xl transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  authMode === 'login'
                    ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-md shadow-emerald-600/30'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <KeyRound size={13} />
                <span>تسجيل الدخول</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setAuthMode('register');
                  setAuthError('');
                  setAuthSuccessMsg('');
                }}
                className={`py-2 text-xs font-black rounded-xl transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  authMode === 'register'
                    ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-md shadow-emerald-600/30'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Sparkles size={13} />
                <span>حساب جديد</span>
              </button>
            </div>

            {authError && (
              <div className="bg-rose-500/10 border border-rose-500/30 text-rose-300 px-3.5 py-2.5 rounded-2xl text-xs font-bold mb-4 flex items-center gap-2 animate-in fade-in">
                <AlertCircle size={15} className="shrink-0 text-rose-400" />
                <span>{authError}</span>
              </div>
            )}

            {authSuccessMsg && (
              <div className="bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 px-3.5 py-2.5 rounded-2xl text-xs font-bold mb-4 flex items-center gap-2 animate-in fade-in">
                <CheckCircle2 size={15} className="shrink-0 text-emerald-400" />
                <span>{authSuccessMsg}</span>
              </div>
            )}

            {/* FORM 1: LOGIN (Phone + Password ONLY) */}
            {authMode === 'login' && (
              <form onSubmit={handleDirectLogin} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">
                    رقم الموبايل *
                  </label>
                  <input
                    type="tel"
                    value={authForm.phone}
                    onChange={e => setAuthForm({ ...authForm, phone: e.target.value })}
                    placeholder="مثال: 010XXXXXXXX"
                    required
                    className="w-full bg-slate-950 border border-slate-800 text-white rounded-2xl px-4 py-3 text-xs font-bold font-mono outline-none focus:border-emerald-500"
                    dir="ltr"
                    autoFocus
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">
                    كلمة المرور *
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={authForm.password}
                      onChange={e => setAuthForm({ ...authForm, password: e.target.value })}
                      placeholder="••••••••"
                      required
                      className="w-full bg-slate-950 border border-slate-800 text-white rounded-2xl px-4 py-3 text-xs font-bold outline-none focus:border-emerald-500 font-mono pr-10"
                      dir="ltr"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300 cursor-pointer"
                    >
                      {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isSubmittingAuth}
                  className="w-full bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-black py-3.5 rounded-2xl text-xs shadow-xl shadow-emerald-600/30 flex items-center justify-center gap-2 cursor-pointer transition-all active:scale-[0.98] disabled:opacity-50"
                >
                  {isSubmittingAuth ? (
                    <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  ) : (
                    <>
                      <KeyRound size={15} />
                      <span>تسجيل الدخول الفوري</span>
                    </>
                  )}
                </button>

                <div className="pt-2 text-center border-t border-slate-800/80">
                  <p className="text-xs text-slate-400">
                    عميل جديد في الصالون؟{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setAuthMode('register');
                        setAuthError('');
                        setAuthSuccessMsg('');
                      }}
                      className="text-emerald-400 hover:text-emerald-300 font-black underline cursor-pointer"
                    >
                      إنشاء حساب جديد برقم الموبايل وكلمة المرور
                    </button>
                  </p>
                </div>
              </form>
            )}

            {/* FORM 2: REGISTER (Phone first -> auto-fetches existing client Name + Password; Country auto-inherited from Salon) */}
            {authMode === 'register' && (
              <form onSubmit={handleRegister} className="space-y-3.5">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-bold text-slate-300">
                      رقم الموبايل (يُستخدم لتسجيل الدخول وإشعارات الحجز) *
                    </label>
                    {isLookingUpClientPhone && (
                      <span className="text-[10px] text-amber-400 font-medium">جاري البحث...</span>
                    )}
                    {!isLookingUpClientPhone && matchedExistingClientName && (
                      <span className="text-[10px] text-emerald-400 font-black flex items-center gap-1">
                        <Check size={11} />
                        <span>عميل مسجّل بالصالون</span>
                      </span>
                    )}
                  </div>
                  <input
                    type="tel"
                    value={authForm.phone}
                    onChange={e => setAuthForm({ ...authForm, phone: e.target.value })}
                    placeholder="010XXXXXXXX"
                    required
                    autoFocus
                    className={`w-full bg-slate-950 border text-white rounded-2xl px-4 py-3 text-xs font-bold outline-none font-mono transition-all ${
                      matchedExistingClientName
                        ? 'border-emerald-500 ring-2 ring-emerald-500/20'
                        : 'border-slate-800 focus:border-emerald-500'
                    }`}
                    dir="ltr"
                  />
                  {matchedExistingClientName && (
                    <div className="mt-1.5 px-3 py-1.5 rounded-xl bg-emerald-950/50 border border-emerald-500/30 text-[11px] text-emerald-300 font-bold flex items-center gap-1.5">
                      <Sparkles size={12} className="text-emerald-400 shrink-0" />
                      <span>أهلاً بك يا <strong className="text-white">{matchedExistingClientName}</strong>! تم استدعاء اسمك تلقائياً من سجل الصالون.</span>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">
                    الاسم الكامل *
                  </label>
                  <input
                    type="text"
                    value={authForm.name}
                    onChange={e => setAuthForm({ ...authForm, name: e.target.value })}
                    placeholder="مثال: أحمد محمد"
                    required
                    className="w-full bg-slate-950 border border-slate-800 text-white rounded-2xl px-4 py-3 text-xs font-bold outline-none focus:border-emerald-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">
                    كلمة المرور *
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={authForm.password}
                      onChange={e => setAuthForm({ ...authForm, password: e.target.value })}
                      placeholder="4 أحرف أو أرقام على الأقل"
                      required
                      className="w-full bg-slate-950 border border-slate-800 text-white rounded-2xl px-4 py-3 text-xs font-bold outline-none focus:border-emerald-500 font-mono pr-10"
                      dir="ltr"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300 cursor-pointer"
                    >
                      {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-amber-300 mb-1 flex items-center justify-between">
                    <span>رقم موبايل العميل الذي رشحك (اختياري)</span>
                    {referrerClientInPortal && (
                      <span className="text-[10px] text-emerald-400 font-extrabold bg-emerald-950/80 border border-emerald-500/30 px-2 py-0.5 rounded-md flex items-center gap-1">
                        <Check size={10} />
                        <span>تم التعرف على المرشِّح</span>
                      </span>
                    )}
                  </label>
                  <input
                    type="tel"
                    value={authForm.referredByPhone}
                    onChange={e => setAuthForm({ ...authForm, referredByPhone: e.target.value })}
                    placeholder="اختياري"
                    className={`w-full bg-slate-950 border text-white rounded-2xl px-4 py-3 text-xs font-bold outline-none font-mono transition-all ${
                      referrerClientInPortal
                        ? 'border-emerald-500 ring-2 ring-emerald-500/20'
                        : 'border-slate-800 focus:border-amber-500'
                    }`}
                    dir="ltr"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isSubmittingAuth}
                  className="w-full bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-black py-3.5 rounded-2xl text-xs shadow-xl shadow-emerald-600/30 flex items-center justify-center gap-2 cursor-pointer transition-all active:scale-[0.98] disabled:opacity-50"
                >
                  {isSubmittingAuth ? (
                    <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  ) : (
                    <>
                      <CheckCircle2 size={16} />
                      <span>إنشاء الحساب وبدء الحجز الآن</span>
                    </>
                  )}
                </button>

                <div className="pt-2 text-center border-t border-slate-800/80">
                  <p className="text-xs text-slate-400">
                    لديك حساب بالفعل؟{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setAuthMode('login');
                        setAuthError('');
                        setAuthSuccessMsg('');
                      }}
                      className="text-emerald-400 hover:text-emerald-300 font-black underline cursor-pointer"
                    >
                      تسجيل الدخول
                    </button>
                  </p>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* 3. MAIN BOOKING WIZARD OR MY BOOKINGS */}
      {currentClient && activePortalTab === 'wizard' && (
        <main className="max-w-2xl mx-auto px-4 pt-4 space-y-4">
          {/* Simplified 3-Step Wizard Progress Stepper */}
          <div className="bg-slate-900 p-3 rounded-2xl border border-slate-800 flex items-center justify-around text-xs font-bold">
            {[
              { num: 1, label: 'الخدمات والمعرض' },
              { num: 2, label: 'الموعد والفني' },
              { num: 3, label: 'تأكيد الحجز' }
            ].map(s => (
              <div key={s.num} className="flex items-center gap-1.5">
                <span className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-black ${
                  currentStep === s.num
                    ? 'bg-emerald-500 text-slate-950 font-black ring-4 ring-emerald-500/20'
                    : currentStep > s.num
                    ? 'bg-emerald-950 text-emerald-400 border border-emerald-600'
                    : 'bg-slate-800 text-slate-500'
                }`}>
                  {currentStep > s.num ? <Check size={12} /> : s.num}
                </span>
                <span className={currentStep === s.num ? 'text-white' : 'text-slate-500'}>
                  {s.label}
                </span>
              </div>
            ))}
          </div>

          {/* Compact Branch Switcher Bar (ONLY shown if salon has more than 1 branch; auto-skipped for 1 branch!) */}
          {countryBranches.length > 1 && (
            <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-2.5 flex items-center gap-2 overflow-x-auto">
              <span className="text-[11px] font-bold text-slate-400 shrink-0 flex items-center gap-1">
                <Building2 size={13} className="text-emerald-400" />
                <span>الفرع:</span>
              </span>
              {countryBranches.map(b => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => { setSelectedBranchId(b.id); setSelectedTimeSlot(''); }}
                  className={`px-3 py-1 rounded-xl text-xs font-black shrink-0 transition-all cursor-pointer ${
                    selectedBranchId === b.id
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'bg-slate-950 text-slate-400 border border-slate-800 hover:text-white'
                  }`}
                >
                  {b.name}
                </button>
              ))}
            </div>
          )}

          {/* ================= STEP 1: SERVICES & PER-SALON STYLE GALLERY ================= */}
          {currentStep === 1 && (
            <div className="space-y-3">
              {/* Sub-tabs: Services vs Salon Style Gallery */}
              {salonGalleryItems.length > 0 && (
                <div className="grid grid-cols-2 gap-1.5 bg-slate-900 p-1 rounded-2xl border border-slate-800">
                  <button
                    type="button"
                    onClick={() => setStep1SubTab('services')}
                    className={`py-2 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                      step1SubTab === 'services' ? 'bg-emerald-600 text-white shadow-sm' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Scissors size={14} />
                    <span>الخدمات ({branchServices.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setStep1SubTab('gallery')}
                    className={`py-2 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                      step1SubTab === 'gallery' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Camera size={14} />
                    <span>معرض القصات والتسريحات ({salonGalleryItems.length})</span>
                  </button>
                </div>
              )}

              {/* Client Custom Reference Photo Upload Box (Dedicated booking-photos bucket) */}
              <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-3 space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center shrink-0">
                      <Upload size={15} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-black text-white">ارفع صورة للقصة أو التسريحة المطلوبة (اختياري)</p>
                      <p className="text-[10px] text-slate-400">
                        الحد الأقصى 5 ميجابايت • JPG / PNG / WebP (يتم الضغط تلقائياً إلى ≤ 500 KB)
                      </p>
                    </div>
                  </div>

                  <label
                    className={`px-3 py-1.5 rounded-xl text-xs font-black flex items-center gap-1.5 transition-all shrink-0 ${
                      isUploadingClientPhoto
                        ? 'bg-slate-800 text-slate-400 cursor-wait'
                        : 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm cursor-pointer'
                    }`}
                  >
                    {isUploadingClientPhoto ? (
                      <>
                        <RefreshCw size={13} className="animate-spin" />
                        <span>جاري الرفع...</span>
                      </>
                    ) : (
                      <>
                        <Camera size={13} />
                        <span>{selectedReferenceLook?.isCustomUpload ? 'تغيير الصورة' : 'اختر صورة'}</span>
                      </>
                    )}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleClientPhotoUpload}
                      disabled={isUploadingClientPhoto}
                      className="hidden"
                    />
                  </label>
                </div>

                {clientPhotoUploadError && (
                  <div className="bg-rose-500/10 border border-rose-500/30 text-rose-300 px-3 py-2 rounded-xl text-[11px] font-bold flex items-center gap-1.5">
                    <AlertCircle size={13} className="shrink-0" />
                    <span>{clientPhotoUploadError}</span>
                  </div>
                )}
              </div>

              {/* Selected Reference Look Preview Banner */}
              {selectedReferenceLook && (
                <div className="bg-indigo-950/60 border border-indigo-500/40 rounded-2xl p-2.5 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <img src={selectedReferenceLook.imageUrl} alt={selectedReferenceLook.title} className="w-11 h-11 rounded-xl object-cover border border-indigo-400/50 shrink-0" />
                    <div className="min-w-0">
                      <span className="text-[10px] text-indigo-300 font-bold block">
                        {selectedReferenceLook.isCustomUpload ? 'صورة مرفوعة من العميل (مرفقة بالحجز):' : 'اللوك المرجعي المرفق بالحجز:'}
                      </span>
                      <div className="flex items-center gap-2">
                        <p className="text-xs font-black text-white truncate">{selectedReferenceLook.title}</p>
                        {selectedReferenceLook.sizeKb && (
                          <span className="text-[10px] font-mono bg-emerald-500/20 text-emerald-300 px-1.5 py-0.5 rounded-md border border-emerald-500/30">
                            {selectedReferenceLook.sizeKb} KB
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleRemoveReferenceLook}
                    className="text-slate-400 hover:text-rose-400 p-1 cursor-pointer"
                    title="إزالة الصورة المرجعية"
                  >
                    <X size={15} />
                  </button>
                </div>
              )}

              {/* SUB-TAB A: GALLERY */}
              {step1SubTab === 'gallery' && salonGalleryItems.length > 0 ? (
                <div className="space-y-3">
                  <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none py-1">
                    {[
                      { id: 'all', label: 'الكل' },
                      { id: 'haircut', label: 'قصات شعر' },
                      { id: 'hairstyle', label: 'تسريحات' },
                      { id: 'coloring', label: 'صبغات' },
                      { id: 'makeup', label: 'ميكب' },
                      { id: 'skincare', label: 'عناية' },
                      { id: 'nails', label: 'أظافر' }
                    ].map(cat => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setGalleryFilterCat(cat.id)}
                        className={`px-3 py-1 rounded-xl text-xs font-bold shrink-0 cursor-pointer transition-colors ${
                          galleryFilterCat === cat.id ? 'bg-indigo-600 text-white' : 'bg-slate-900 text-slate-400 border border-slate-800'
                        }`}
                      >
                        {cat.label}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-2 gap-3 max-h-[52vh] overflow-y-auto pr-1">
                    {salonGalleryItems
                      .filter(g => galleryFilterCat === 'all' || g.category === galleryFilterCat)
                      .map(item => {
                        const linkedSrv = item.serviceId ? branchServices.find(s => s.id === item.serviceId) : null;
                        const isPicked = selectedReferenceLook?.imageUrl === item.imageUrl;
                        return (
                          <div key={item.id} className={`bg-slate-900 border rounded-2xl overflow-hidden flex flex-col shadow-md transition-all ${
                            isPicked ? 'border-indigo-400 ring-2 ring-indigo-500/30' : 'border-slate-800'
                          }`}>
                            <div className="aspect-square bg-slate-950 overflow-hidden">
                              <img src={item.imageUrl} alt={item.title} className="w-full h-full object-cover" />
                            </div>
                            <div className="p-2.5 flex-1 flex flex-col justify-between gap-2">
                              <div>
                                <p className="font-black text-xs text-white line-clamp-1">{item.title}</p>
                                {linkedSrv && (
                                  <p className="text-[10px] text-emerald-400 font-bold mt-0.5 truncate">
                                    {linkedSrv.name} • {linkedSrv.price} {currency}
                                  </p>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedReferenceLook({ imageUrl: item.imageUrl, title: item.title });
                                  if (linkedSrv && !selectedServiceIds.includes(linkedSrv.id)) {
                                    setSelectedServiceIds(prev => [...prev, linkedSrv.id]);
                                  }
                                  setStep1SubTab('services');
                                }}
                                className="w-full py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-black cursor-pointer transition-colors"
                              >
                                {isPicked ? '✓ تم اختيار اللوك' : 'احجز هذا اللوك'}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                  </div>
                </div>
              ) : (
                <>
                  {/* SUB-TAB B: SERVICES LIST */}
                  <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none py-1">
                    <button
                      onClick={() => setSelectedCategory('all')}
                      className={`px-3 py-1 rounded-xl text-xs font-bold shrink-0 transition-colors cursor-pointer ${
                        selectedCategory === 'all' ? 'bg-emerald-600 text-white' : 'bg-slate-900 text-slate-400 border border-slate-800'
                      }`}
                    >
                      الكل ({branchServices.length})
                    </button>
                    {categories.map(c => (
                      <button
                        key={c.id}
                        onClick={() => setSelectedCategory(c.id)}
                        className={`px-3 py-1 rounded-xl text-xs font-bold shrink-0 transition-colors cursor-pointer ${
                          selectedCategory === c.id ? 'bg-emerald-600 text-white' : 'bg-slate-900 text-slate-400 border border-slate-800'
                        }`}
                      >
                        {c.name}
                      </button>
                    ))}
                  </div>

                  <div className="space-y-2 max-h-[50vh] overflow-y-auto pr-1">
                    {branchServices
                      .filter(s => selectedCategory === 'all' || s.categoryId === selectedCategory)
                      .map(s => {
                        const isSelected = selectedServiceIds.includes(s.id);
                        return (
                          <div
                            key={s.id}
                            onClick={() => toggleService(s.id)}
                            className={`bg-slate-900 border rounded-2xl p-3.5 flex items-center justify-between cursor-pointer transition-all shadow-md ${
                              isSelected ? 'border-emerald-500 bg-emerald-950/20 ring-1 ring-emerald-500/30' : 'border-slate-800 hover:border-slate-700'
                            }`}
                          >
                            <div className="flex items-center gap-3">
                              <div className={`w-6 h-6 rounded-xl border-2 flex items-center justify-center ${
                                isSelected ? 'border-emerald-500 bg-emerald-500 text-slate-950' : 'border-slate-700'
                              }`}>
                                {isSelected && <Check size={14} strokeWidth={3} />}
                              </div>
                              <div>
                                <p className="font-extrabold text-white text-xs sm:text-sm">{s.name}</p>
                                <p className="text-[11px] text-slate-400 mt-0.5 flex items-center gap-1 font-mono">
                                  <Clock size={11} className="text-emerald-400" />
                                  <span>{s.durationMinutes || 30} دقيقة</span>
                                </p>
                              </div>
                            </div>

                            <div className="text-left font-mono font-black text-emerald-400 text-sm sm:text-base">
                              {s.price} <span className="text-xs font-normal text-slate-400">{currency}</span>
                            </div>
                          </div>
                        );
                      })}
                  </div>
                </>
              )}

              {/* Sticky Summary Bottom Bar */}
              {selectedServiceIds.length > 0 && (
                <div className="bg-slate-900 border border-emerald-500/40 rounded-3xl p-4 shadow-2xl space-y-3">
                  <div className="flex items-center justify-between text-xs font-bold">
                    <span className="text-slate-300">
                      <strong className="text-emerald-400">{selectedServiceIds.length} خدمة</strong> • {totalEstimatedDuration} دقيقة
                      {requiredBlockedMinutes > totalEstimatedDuration && (
                        <span className="text-[10px] text-slate-400 mr-1">(يحجز {requiredBlockedMinutes} د)</span>
                      )}
                    </span>
                    <span className="text-base font-black text-white font-mono">
                      <span className="text-emerald-400">{totalBookingPrice} {currency}</span>
                    </span>
                  </div>

                  <button
                    onClick={() => setCurrentStep(2)}
                    className="w-full bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-black py-3 rounded-2xl text-xs shadow-lg shadow-emerald-600/30 flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>التالي: اختر الموعد والفني</span>
                    <ChevronRight size={16} className="rotate-180" />
                  </button>
                </div>
              )}
            </div>
          )}

          {/* ================= STEP 2: SELECT DATE, AVAILABLE SPECIALIST & TIME ================= */}
          {currentStep === 2 && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-extrabold text-sm text-white flex items-center gap-2">
                  <CalendarIcon size={16} className="text-emerald-400" />
                  <span>اختر التاريخ والخبير والوقت</span>
                </h3>
                <button
                  onClick={() => setCurrentStep(1)}
                  className="text-xs text-slate-400 hover:text-white font-bold cursor-pointer"
                >
                  ‹ تعديل الخدمات
                </button>
              </div>

              {/* 1. Date Selector (Next 14 Days) */}
              <div>
                <label className="block text-xs font-bold text-slate-400 mb-2">1. تاريخ الحجز:</label>
                <div className="flex items-center gap-2 overflow-x-auto scrollbar-none pb-2">
                  {availableDates.map(d => {
                    const isSelected = selectedDate === d.iso;
                    return (
                      <button
                        key={d.iso}
                        onClick={() => { setSelectedDate(d.iso); setSelectedTimeSlot(''); }}
                        className={`min-w-[65px] py-2 px-1 rounded-2xl text-center border transition-all cursor-pointer ${
                          isSelected 
                            ? 'bg-emerald-600 text-white border-emerald-500 shadow-lg shadow-emerald-600/30 scale-105' 
                            : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        <p className="text-[10px] font-bold text-slate-300">{d.dayName}</p>
                        <p className="text-base font-black my-0.5">{d.dayNum}</p>
                        <p className="text-[9px] text-slate-400">{d.monthName}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 2. Specialist Selector (Hides staff on leave or weekly day off automatically!) */}
              <div>
                <label className="block text-xs font-bold text-slate-400 mb-2">
                  2. الخبير / الفني المتاح في هذا اليوم ({availableStaffForSelectedDate.length}):
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    onClick={() => { setSelectedStaffId('any'); setSelectedTimeSlot(''); }}
                    className={`p-3 rounded-2xl border text-right transition-all cursor-pointer flex items-center gap-3 ${
                      selectedStaffId === 'any'
                        ? 'bg-emerald-950/50 border-emerald-500 text-white ring-2 ring-emerald-500/40'
                        : 'bg-slate-900 border-slate-800 text-slate-400 hover:border-slate-700'
                    }`}
                  >
                    <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-emerald-600 to-teal-500 flex items-center justify-center text-white shrink-0">
                      <Star size={18} className="fill-white text-white" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-black text-xs text-emerald-400">أي خبير متاح (الأسرع)</p>
                      <p className="text-[10px] text-slate-400 mt-0.5">يعرض جميع الأوقات المتاحة لكامل مدة خدماتك</p>
                    </div>
                  </button>

                  {availableStaffForSelectedDate.map(emp => {
                    const isSelected = selectedStaffId === emp.id;
                    return (
                      <button
                        key={emp.id}
                        onClick={() => { setSelectedStaffId(emp.id); setSelectedTimeSlot(''); }}
                        className={`p-3 rounded-2xl border text-right transition-all flex items-center gap-3 cursor-pointer ${
                          isSelected
                            ? 'bg-gradient-to-br from-slate-900 to-emerald-950/40 border-emerald-500 text-white ring-2 ring-emerald-500/40'
                            : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        <div className="shrink-0">
                          {emp.avatarUrl ? (
                            <img src={emp.avatarUrl} alt={emp.name} className="w-10 h-10 rounded-xl object-cover ring-1 ring-emerald-500/40" />
                          ) : (
                            <div className="w-10 h-10 rounded-xl bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-300 font-black text-sm">
                              {emp.name.slice(0, 2)}
                            </div>
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-1">
                            <h4 className="font-black text-xs text-white truncate">{emp.name}</h4>
                            {isSelected && <Check size={13} className="text-emerald-400 shrink-0" />}
                          </div>
                          <p className="text-[10px] text-emerald-400/90 font-bold truncate">{emp.role || 'فني كوافير'}</p>
                          <p className="text-[9px] text-slate-400 font-mono mt-0.5">
                            دوام: {emp.checkInTime || '09:00'} - {emp.checkOutTime || '23:00'}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 3. Time Slots Grid */}
              <div>
                <label className="block text-xs font-bold text-slate-400 mb-2">3. الوقت المناسب:</label>
                
                {isSelectedDateBlocked ? (
                  <div className="bg-rose-500/10 border border-rose-500/30 text-rose-300 p-4 rounded-2xl text-xs font-bold text-center space-y-1">
                    <p className="text-sm flex items-center justify-center gap-1.5">
                      <AlertTriangle size={15} className="text-rose-400" />
                      <span>الصالون مغلق بالكامل في هذا اليوم</span>
                    </p>
                    <p className="text-[11px] text-rose-400/90 font-normal">
                      {effectiveSettings.bookingRules?.blockedDates?.find(b => b.date === selectedDate)?.reason || 'عطلة رسمية أو صيانة دورية - يرجى اختيار تاريخ آخر من الأعلى'}
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 max-h-48 overflow-y-auto pr-1">
                    {timeSlots.map((slot, idx) => {
                      const isSelected = selectedTimeSlot === slot.time;
                      return (
                        <button
                          key={idx}
                          type="button"
                          disabled={!slot.isAvailable}
                          onClick={() => setSelectedTimeSlot(slot.time)}
                          title={slot.isAvailable ? 'متاح للحجز' : slot.reason || 'غير متاح'}
                          className={`py-2.5 px-2 rounded-xl text-xs font-bold font-mono transition-all relative group ${
                            isSelected
                              ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/30'
                              : slot.isAvailable
                              ? 'bg-slate-900 border border-slate-800 text-slate-200 hover:border-emerald-500 cursor-pointer'
                              : 'bg-slate-950 border border-slate-900 text-slate-600 cursor-not-allowed opacity-50'
                          }`}
                        >
                          <span>{slot.time}</span>
                          {!slot.isAvailable && slot.reason && (
                            <span className="block text-[8px] text-rose-400 font-sans truncate mt-0.5">
                              {slot.reason}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* 4. Notes input */}
              <div>
                <label className="block text-xs font-bold text-slate-400 mb-1">ملاحظات إضافية أو طلبات خاصة (اختياري):</label>
                <textarea
                  value={bookingNotes}
                  onChange={e => setBookingNotes(e.target.value)}
                  placeholder="مثال: يرجى تجهيز صبغة رقم 5، أو عناية خاصة بالبشرة..."
                  rows={2}
                  className="w-full bg-slate-900 border border-slate-800 text-white rounded-2xl p-3 text-xs outline-none focus:border-emerald-500"
                />
              </div>

              {/* Confirm Step Button */}
              {selectedTimeSlot && (
                <button
                  onClick={() => setCurrentStep(3)}
                  className="w-full mt-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-black py-3.5 rounded-2xl text-xs shadow-xl shadow-emerald-600/30 flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span>مراجعة وتأكيد الحجز</span>
                  <ChevronRight size={16} className="rotate-180" />
                </button>
              )}
            </div>
          )}

          {/* ================= STEP 3: FINAL CONFIRMATION ================= */}
          {currentStep === 3 && (
            <div className="space-y-4">
              <div className="bg-slate-900 border border-emerald-500/40 rounded-3xl p-5 shadow-2xl space-y-4">
                <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                  <h3 className="font-black text-base text-white flex items-center gap-2">
                    <CheckCircle2 size={18} className="text-emerald-400" />
                    <span>ملخص وتأكيد الحجز</span>
                  </h3>
                  <button
                    onClick={() => setCurrentStep(2)}
                    className="text-xs text-slate-400 hover:text-white font-bold cursor-pointer"
                  >
                    ‹ تعديل الموعد
                  </button>
                </div>

                {selectedReferenceLook && (
                  <div className="flex items-center gap-3 bg-indigo-950/50 border border-indigo-500/30 p-2.5 rounded-2xl">
                    <img src={selectedReferenceLook.imageUrl} alt={selectedReferenceLook.title} className="w-12 h-12 rounded-xl object-cover border border-indigo-400/40 shrink-0" />
                    <div>
                      <span className="text-[10px] text-indigo-300 font-bold block">صورة القصة/اللوك المرفقة:</span>
                      <span className="text-xs font-black text-white">{selectedReferenceLook.title}</span>
                    </div>
                  </div>
                )}

                {/* Booking Summary Card */}
                <div className="space-y-2.5 text-xs bg-slate-950/70 p-4 rounded-2xl border border-slate-800">
                  <div className="flex justify-between">
                    <span className="text-slate-400 font-semibold">الفرع:</span>
                    <span className="text-white font-bold">{activeBranch.name}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400 font-semibold">التاريخ والوقت:</span>
                    <span className="text-emerald-400 font-bold font-mono">{selectedDate} • {selectedTimeSlot}</span>
                  </div>
                  <div className="flex items-center justify-between py-1">
                    <span className="text-slate-400 font-semibold">الخبير / الفني:</span>
                    <div className="flex items-center gap-2 text-right">
                      {selectedStaffId !== 'any' && branchEmployees.find(e => e.id === selectedStaffId)?.avatarUrl ? (
                        <img 
                          src={branchEmployees.find(e => e.id === selectedStaffId)?.avatarUrl} 
                          alt="Specialist" 
                          className="w-7 h-7 rounded-xl object-cover ring-1 ring-emerald-500/40" 
                        />
                      ) : null}
                      <div>
                        <span className="text-white font-black block">
                          {selectedStaffId === 'any' ? 'أي خبير متاح' : branchEmployees.find(e => e.id === selectedStaffId)?.name}
                        </span>
                        {selectedStaffId !== 'any' && branchEmployees.find(e => e.id === selectedStaffId)?.publicBio && (
                          <span className="text-[10px] text-amber-300 block font-medium">
                            {branchEmployees.find(e => e.id === selectedStaffId)?.publicBio}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400 font-semibold">العميل:</span>
                    <span className="text-white font-bold">{currentClient.name} ({currentClient.phone})</span>
                  </div>

                  <div className="pt-2 border-t border-slate-800 space-y-1.5">
                    <span className="text-slate-400 font-semibold block">الخدمات المختارة:</span>
                    {selectedServicesList.map(s => (
                      <div key={s.id} className="flex justify-between text-slate-300">
                        <span>• {s.name}</span>
                        <span className="font-mono">{s.price} {currency}</span>
                      </div>
                    ))}
                  </div>

                  <div className="pt-2 border-t border-slate-800 flex justify-between text-sm font-black">
                    <span className="text-white">الإجمالي المستحق للدفع:</span>
                    <span className="text-emerald-400 font-mono text-base">{totalBookingPrice} {currency}</span>
                  </div>
                </div>

                <div className="bg-emerald-950/30 border border-emerald-800/40 p-3 rounded-2xl text-[11px] text-emerald-300 flex items-center gap-2">
                  <MessageCircle size={15} className="shrink-0 text-emerald-400" />
                  <span>سيصلك إشعار فوري بتأكيد الحجز وتفاصيله عبر الواتساب على رقمك المسجل.</span>
                </div>

                <button
                  onClick={handleConfirmBooking}
                  className="w-full bg-gradient-to-r from-emerald-600 via-teal-500 to-emerald-600 hover:from-emerald-500 hover:to-teal-400 text-slate-950 font-black py-4 rounded-2xl text-sm shadow-xl shadow-emerald-600/40 flex items-center justify-center gap-2 cursor-pointer transition-all active:scale-[0.98]"
                >
                  <Check size={18} strokeWidth={3} />
                  <span>تأكيد الحجز الآن</span>
                </button>
              </div>
            </div>
          )}
        </main>
      )}

      {/* 4. MY BOOKINGS VIEW (Customer Dashboard) */}
      {currentClient && activePortalTab === 'my_bookings' && (
        <main className="max-w-2xl mx-auto px-4 pt-4 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-extrabold text-sm text-white flex items-center gap-2">
              <CalendarIcon size={16} className="text-emerald-400" />
              <span>سجل حجوزاتي ومواعيدي ({myBookingsList.length})</span>
            </h3>
            <button
              onClick={() => setActivePortalTab('wizard')}
              className="bg-emerald-600 text-white text-xs font-black px-3 py-1.5 rounded-xl cursor-pointer"
            >
              + حجز موعد جديد
            </button>
          </div>

          {myBookingsList.length === 0 ? (
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-10 text-center text-slate-400">
              <CalendarIcon size={36} className="mx-auto mb-2 text-slate-600 opacity-60" />
              <p className="font-bold text-sm text-slate-300">لا توجد حجوزات مسجلة باسمك بعد</p>
              <p className="text-xs text-slate-500 mt-1">ابدأ بحجز أول موعد لك في صالوننا المميز</p>
              <button
                onClick={() => setActivePortalTab('wizard')}
                className="mt-4 bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs px-5 py-2.5 rounded-xl cursor-pointer"
              >
                احجز الآن
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {myBookingsList.map(b => (
                <div key={b.id} className="bg-slate-900 border border-slate-800 rounded-3xl p-4 shadow-lg space-y-3">
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-black text-white text-sm font-mono">{b.bookingCode || b.id.slice(0, 8)}</span>
                        {b.queueNumber && (
                          <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/40 font-mono shadow-2xs flex items-center gap-1">
                            <Ticket size={11} />
                            <span>دور B-{b.queueNumber}</span>
                          </span>
                        )}
                        <span className={`text-[10px] font-black px-2.5 py-0.5 rounded-full flex items-center gap-1 ${
                          b.status === 'confirmed'
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                            : b.status === 'completed'
                            ? 'bg-blue-500/20 text-blue-300 border border-blue-500/30'
                            : b.status === 'cancelled'
                            ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                            : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                        }`}>
                          {b.status === 'confirmed' && (
                            <>
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
                              <span>مؤكد</span>
                            </>
                          )}
                          {b.status === 'completed' && (
                            <>
                              <Check size={11} />
                              <span>مكتمل</span>
                            </>
                          )}
                          {b.status === 'cancelled' && (
                            <>
                              <span className="w-1.5 h-1.5 rounded-full bg-rose-400"></span>
                              <span>ملغي</span>
                            </>
                          )}
                          {b.status === 'pending' && (
                            <>
                              <Clock size={11} />
                              <span>قيد الانتظار</span>
                            </>
                          )}
                        </span>
                      </div>
                      <p className="text-xs text-emerald-400 font-bold font-mono mt-1 flex items-center gap-1.5">
                        <CalendarIcon size={12} />
                        <span>{b.date} • {b.time}</span>
                      </p>
                    </div>

                    <div className="text-left font-mono font-black text-white text-sm">
                      {b.totalAmount} {currency}
                    </div>
                  </div>

                  {/* Services summary */}
                  <div className="bg-slate-950/60 p-2.5 rounded-2xl border border-slate-800/80 text-xs">
                    <p className="text-[10px] text-slate-400 font-bold mb-1">الخدمات:</p>
                    <div className="flex flex-wrap gap-1.5">
                      {b.services?.map((s, idx) => (
                        <span key={idx} className="bg-slate-800 text-slate-300 px-2 py-0.5 rounded-lg text-[11px] font-medium">
                          {s.serviceName}
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Actions row: Visit Evaluation + Cancel */}
                  <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
                    {(() => {
                      const existingEval = allSalonEvaluations.find(ev => ev.bookingId === b.id);
                      if (existingEval) {
                        return (
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-black px-2.5 py-1 rounded-xl bg-amber-500/15 text-amber-300 border border-amber-500/35">
                            <Star size={12} className="fill-amber-400 text-amber-400" />
                            <span>تم تقييم الزيارة ({existingEval.overallScore.toFixed(1)}/5)</span>
                          </span>
                        );
                      }
                      if (b.status !== 'cancelled') {
                        return (
                          <button
                            type="button"
                            onClick={() => setVisitEvalModalState({ isOpen: true, bookingId: b.id })}
                            className="inline-flex items-center gap-1.5 text-[11px] font-black px-3 py-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-500 hover:from-amber-400 hover:to-yellow-400 text-slate-950 shadow-sm cursor-pointer transition-all"
                          >
                            <Star size={12} className="fill-slate-950 text-slate-950" />
                            <span>قيّم هذه الزيارة</span>
                          </button>
                        );
                      }
                      return <span />;
                    })()}

                    {/* Cancel button if pending/confirmed (respects salon clientCancelMinHours and frees ALL reserved slots!) */}
                    {(b.status === 'pending' || b.status === 'confirmed') && onCancelBooking && (() => {
                      const cancelCheck = canClientCancelBooking(b);
                      return cancelCheck.allowed ? (
                        <button
                          type="button"
                          onClick={() => {
                            if (confirm('هل ترغب في إلغاء هذا الحجز؟ سيتم تفريغ الموعد للفني تلقائياً.')) {
                              onCancelBooking(b.id);
                            }
                          }}
                          className="text-[11px] text-rose-400 hover:text-rose-300 font-bold hover:underline cursor-pointer"
                        >
                          إلغاء الموعد
                        </button>
                      ) : cancelCheck.reason ? (
                        <p className="text-[10px] text-slate-500 font-semibold">{cancelCheck.reason}</p>
                      ) : null;
                    })()}
                  </div>
                </div>
              ))}
            </div>
          )}
        </main>
      )}

      {/* 5. CELEBRATORY SUCCESS MODAL */}
      {completedBookingResult && (
        <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-emerald-500/50 rounded-3xl p-6 max-w-sm w-full shadow-2xl space-y-4 text-center animate-in fade-in zoom-in-95">
            <div className="w-14 h-14 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center mx-auto ring-4 ring-emerald-500/20">
              <CheckCircle2 size={32} />
            </div>

            <div>
              <h3 className="text-lg font-black text-white">تم استلام حجزك بنجاح!</h3>
              <p className="text-xs text-slate-400 mt-1">
                كود الحجز الخاص بك: <strong className="text-emerald-400 font-mono text-sm">{completedBookingResult.bookingCode}</strong>
              </p>
              {completedBookingResult.queueNumber && (
                <div className="mt-2.5 py-2 px-4 bg-indigo-500/15 border border-indigo-500/40 rounded-2xl inline-flex items-center gap-1.5 text-indigo-300 font-bold text-xs shadow-sm">
                  <Ticket size={13} />
                  <span>رقم دورك المبدئي بالصالون: </span>
                  <strong className="font-mono text-base text-indigo-400 font-black">B-{completedBookingResult.queueNumber}</strong>
                </div>
              )}
            </div>

            <div className="bg-slate-950 p-3 rounded-2xl border border-slate-800 text-xs text-slate-300 space-y-1">
              <p className="flex items-center justify-center gap-1.5">
                <CalendarIcon size={13} className="text-emerald-400" />
                <span><strong>{completedBookingResult.date}</strong> الساعة <strong>{completedBookingResult.time}</strong></span>
              </p>
              <p className="flex items-center justify-center gap-1.5">
                <MapPin size={13} className="text-emerald-400" />
                <span>الفرع: {activeBranch.name}</span>
              </p>
            </div>

            <div className="flex gap-2">
              <button
                onClick={() => {
                  setCompletedBookingResult(null);
                  setActivePortalTab('my_bookings');
                }}
                className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-white font-black py-2.5 rounded-xl text-xs cursor-pointer shadow-lg shadow-emerald-600/30"
              >
                عرض حجوزاتي
              </button>
              <button
                onClick={() => setCompletedBookingResult(null)}
                className="bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold py-2.5 px-4 rounded-xl text-xs cursor-pointer"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}
      {/* 6. VISIT EVALUATION FULL-SCREEN OVERLAY (Exact Visit Evaluation Flow) */}
      {visitEvalModalState.isOpen && (
        <div className="fixed inset-0 z-50 bg-black overflow-y-auto">
          <VisitEvaluationFlow
            salonId={salonInfo.id || effectiveSettings.salonId || settings.salonId || ''}
            branchId={selectedBranchId}
            salonName={salonInfo.name || effectiveSettings.salonName || settings.salonName || 'الصالون'}
            salonAddress={activeBranch?.address || salonInfo.address || effectiveSettings.address || settings.address || ''}
            salonPhone={activeBranch?.phone || salonInfo.phone || effectiveSettings.phone || settings.phone || ''}
            salonLogoUrl={salonInfo.logoUrl || effectiveSettings.logoUrl || settings.logoUrl || platformLogoUrl || ''}
            bookingId={visitEvalModalState.bookingId}
            initialCustomerName={currentClient?.name || ''}
            initialCustomerPhone={currentClient?.phone || ''}
            onClose={() => setVisitEvalModalState({ isOpen: false })}
            onEvaluationSaved={(rec) => {
              setLocalEvaluations(prev => [rec, ...prev.filter(x => x.id !== rec.id)]);
            }}
          />
        </div>
      )}
    </div>
  );
}
