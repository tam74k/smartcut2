import React, { useState, useEffect, useMemo } from 'react';
import { AppSettings, Treasury, Category, AppUser, UserRole, ActionPermission, ZatcaSettings, EtaEgyptSettings, Branch, ServiceItem } from '../types';
import { 
  Save, Globe, Receipt, MessageSquare, Wallet, Plus, Trash2, CheckCircle, 
  Edit2, Shield, Cloud, Sparkles, RefreshCw, X, Check, Database, Download, 
  Upload, HardDrive, AlertTriangle, FileCheck, RefreshCcw, Landmark, FileSpreadsheet,
  QrCode, Key, Send, CheckCircle2, ShieldCheck, HelpCircle, Building2, Layers, Clock, DollarSign, Coins,
  Printer, Wifi, Laptop, Lock, UserX, CalendarCheck, Calendar, Settings, Smartphone, Copy, Package, Scissors, Crown, Award, MapPin, ExternalLink,
  Bot, Eye, EyeOff, Zap, AlertCircle, Power, Gift, Bell, User, ChevronDown, ChevronUp, RotateCcw, UserCheck, Percent
} from 'lucide-react';

import { AuthService, ROLE_LABELS } from '../services/auth';
import { SupabaseService } from '../services/supabase';
import { ZatcaService } from '../services/zatcaService';
import { EtaEgyptService } from '../services/etaEgyptService';
import { SubscriptionService, COUNTRY_CURRENCY_MAP, getCountryMeta, generateUUID } from '../services/subscriptionService';
import { DB, toSalonUUID, dbServiceToApp } from '../services/db';
import { sendToNetworkPrinter } from '../services/networkPrinterService';
import { 
  POPULAR_AI_MODELS, 
  DEFAULT_AI_MODEL, 
  testAiConnection, 
  saveAiCredentials 
} from '../services/geminiSqlService';
import { DEFAULT_WHATSAPP_TEMPLATES, EvolutionApiService } from '../services/evolutionApiService';
import { safeStorage, compressImageToDataUrl } from '../utils/safeStorage';

export function SettingsScreen({ 
  settings, 
  setSettings, 
  categories, 
  setCategories,
  services = [],
  setServices,
  products = [],
  setProducts,
  clients = [],
  setClients,
  employees = [],
  setEmployees,
  invoices = [],
  setInvoices,
  transactions = [],
  setTransactions,
  bookings = [],
  setBookings,
  suppliers = [],
  setSuppliers,
  purchaseInvoices = [],
  setPurchaseInvoices,
  supplierPayments = [],
  setSupplierPayments,
  inventoryCounts = [],
  setInventoryCounts,
  itemMovements = [],
  setItemMovements,
  branches = [],
  setBranches,
  activeBranchId,
  currentUser,
  onNavigateScreen
}: { 
  settings: AppSettings;
  setSettings: (s: AppSettings) => void;
  categories: Category[];
  setCategories: (c: Category[]) => void;
  services?: any[];
  setServices?: (s: any[]) => void;
  products?: any[];
  setProducts?: (p: any[]) => void;
  clients?: any[];
  setClients?: (c: any[]) => void;
  employees?: any[];
  setEmployees?: (e: any[]) => void;
  invoices?: any[];
  setInvoices?: (i: any[]) => void;
  transactions?: any[];
  setTransactions?: (t: any[]) => void;
  bookings?: any[];
  setBookings?: (b: any[]) => void;
  suppliers?: any[];
  setSuppliers?: (s: any[]) => void;
  purchaseInvoices?: any[];
  setPurchaseInvoices?: (p: any[]) => void;
  supplierPayments?: any[];
  setSupplierPayments?: (s: any[]) => void;
  inventoryCounts?: any[];
  setInventoryCounts?: (i: any[]) => void;
  itemMovements?: any[];
  setItemMovements?: (m: any[]) => void;
  branches?: Branch[];
  setBranches?: (branches: Branch[]) => void;
  activeBranchId?: string;
  currentUser?: AppUser | null;
  onNavigateScreen?: (screen: string) => void;
}) {
  const activeBranch = branches.find(b => b.id === activeBranchId) || branches.find(b => b.isMain) || branches[0];
  const isMainBranch = !activeBranch || activeBranch.isMain !== false;
  const isOwnerOrProgrammer = currentUser?.role === 'programmer' || ((currentUser?.role === 'admin' || currentUser?.role === 'owner' || !currentUser?.role) && isMainBranch);
  type SettingsTab = 'general' | 'bookings' | 'invoicing' | 'finance' | 'hr' | 'clients' | 'backup';
  const [activeTab, setActiveTab] = useState<SettingsTab>('general');

  // AI Assistant State
  const [isTestingAi, setIsTestingAi] = useState(false);
  const [testAiResult, setTestAiResult] = useState<{ success: boolean; latencyMs?: number; error?: string } | null>(null);
  const [showAiKey, setShowAiKey] = useState(false);
  const [selectedWaTemplateTab, setSelectedWaTemplateTab] = useState<'invoice' | 'booking' | 'advance' | 'reminder' | 'owner_tomorrow' | 'birthday' | 'reactivation'>('invoice');

  const SETTINGS_TABS: { id: SettingsTab; label: string; icon: any; desc: string }[] = [
    {
      id: 'general',
      label: 'الإعدادات العامة وبيانات الصالون',
      icon: Building2,
      desc: 'بيانات الصالون الأساسية، الفروع، العملة، الأكواد، البقشيش ولوحة التحكم'
    },
    {
      id: 'bookings',
      label: 'إعدادات الحجوزات والعربون',
      icon: CalendarCheck,
      desc: 'بوابة الحجز أونلاين، سياسة استرجاع العربون، وشروط إيصال الحجز'
    },
    {
      id: 'invoicing',
      label: 'إعدادات الفواتير والطباعة',
      icon: Printer,
      desc: 'مقاس الورق، الطابعات، الضريبة المضافة (VAT)، والربط الإلكتروني (ZATCA/ETA)'
    },
    {
      id: 'finance',
      label: 'إعدادات الورديات والمالية',
      icon: Wallet,
      desc: 'إدارة الخزائن، طرق الدفع والتحويلات، وتصنيفات الخدمات والمنتجات'
    },
    {
      id: 'hr',
      label: 'إعدادات الحضور والرواتب',
      icon: Clock,
      desc: 'قواعد العمل الإضافي، شرائح التأخير، فترات السماح، الاستئذان والغياب'
    },
    {
      id: 'clients',
      label: 'إعدادات العملاء والولاء والواتساب',
      icon: MessageSquare,
      desc: 'مستويات ولاء العملاء (VIP)، متابعة المنقطعين، وبوابة الواتساب'
    },
    {
      id: 'backup',
      label: 'النسخ الاحتياطي وإدارة النظام',
      icon: Database,
      desc: 'سحب نسخة احتياطية محلية، واستعادة البيانات من ملف'
    },
  ];

  // اختبار طابعة تذاكر الانتظار والكيوسك بالشبكة
  const [printerTestStatus, setPrinterTestStatus] = useState<{ loading: boolean; success?: boolean; message?: string } | null>(null);

  const handleTestNetworkPrinter = async () => {
    if (!settings.thermalPrinterIp) {
      setPrinterTestStatus({ loading: false, success: false, message: 'يرجى إدخال عنوان IP الخاص بالطابعة أو الجهاز أولاً' });
      return;
    }
    setPrinterTestStatus({ loading: true, message: 'جاري محاولة الاتصال بالطابعة وإرسال تذكرة الفحص...' });
    const res = await sendToNetworkPrinter({
      salonName: settings.salonName || 'صالون سمارت كت',
      branchName: activeBranch?.name || 'الفرع الرئيسي',
      clientName: 'تجربة فحص اتصال الشبكة',
      phone: '0500000000',
      queueNumber: 99
    }, {
      ip: settings.thermalPrinterIp,
      port: settings.thermalPrinterPort || 8080,
      path: settings.kioskPrinterEndpoint || '/print'
    });
    setPrinterTestStatus({ loading: false, success: res.success, message: res.message });
  };


  const [newTreasuryName, setNewTreasuryName] = useState('');
  const [newCategoryName, setNewCategoryName] = useState('');
  const [newCategoryType, setNewCategoryType] = useState<'service' | 'product'>('service');
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
  const [settingsCategoryStatusFilter, setSettingsCategoryStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [showSuccess, setShowSuccess] = useState(false);
  const [successMsg, setSuccessMsg] = useState('تم حفظ الإعدادات بنجاح');

  // SaaS Online Booking Link & QR Code State
  const [copiedBookingLink, setCopiedBookingLink] = useState(false);
  const [copiedSalonId, setCopiedSalonId] = useState(false);
  const [copiedBranchId, setCopiedBranchId] = useState(false);
  const salonCode = settings.salonCode || settings.salonId || '10a5n';

  const generateNewSalonCode = () => {
    const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
    let code = '';
    for (let i = 0; i < 5; i++) {
      code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    handleChange('salonCode', code);
  };

  const bookingBaseUrl = typeof window !== 'undefined' ? window.location.origin : 'https://www.smartcut.com';
  const salonBookingUrl = `${bookingBaseUrl}/?code=${salonCode}`;
  const qrImageUrl = `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(salonBookingUrl)}`;

  const handlePrintSalonQr = () => {
    const printWindow = window.open('', '_blank');
    if (!printWindow) return;
    printWindow.document.write(`
      <!DOCTYPE html>
      <html dir="rtl" lang="ar">
      <head>
        <meta charset="utf-8" />
        <title>ملصق الحجز الأونلاين - ${settings.salonName || 'Smart Cut'}</title>
        <style>
          body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; text-align: center; padding: 30px; background: #f8fafc; }
          .card { max-width: 400px; margin: 0 auto; background: white; border: 2px solid #0f172a; border-radius: 24px; padding: 24px; box-shadow: 0 10px 25px rgba(0,0,0,0.1); }
          .logo { max-height: 60px; margin-bottom: 12px; }
          h1 { margin: 8px 0; font-size: 22px; color: #0f172a; }
          p { margin: 4px 0 16px 0; font-size: 13px; color: #64748b; font-weight: bold; }
          .qr-box { background: #f1f5f9; padding: 16px; border-radius: 20px; display: inline-block; margin: 10px 0; }
          .qr-img { width: 220px; height: 220px; }
          .code-badge { background: #0f172a; color: white; padding: 8px 16px; border-radius: 12px; font-family: monospace; font-size: 16px; font-weight: bold; margin-top: 12px; display: inline-block; }
          .footer-note { font-size: 11px; color: #94a3b8; margin-top: 16px; }
        </style>
      </head>
      <body>
        <div class="card">
          ${settings.logoUrl ? `<img src="${settings.logoUrl}" class="logo" alt="Logo" />` : ''}
          <h1>${settings.salonName || 'صالون العناية'}</h1>
          <p>احجز موعدك فوراً وامسح الرمز بكاميرا الجوال</p>
          <div class="qr-box">
            <img src="${qrImageUrl}" class="qr-img" alt="Booking QR Code" />
          </div>
          <div>
            <span class="code-badge">كود الصالون: ${salonCode}</span>
          </div>
          <div class="footer-note">نظام الحجوزات الذكي • Smart Cut SaaS</div>
        </div>
        <script>
          window.onload = function() {
            setTimeout(function() {
              window.print();
              window.close();
            }, 500);
          };
        </script>
      </body>
      </html>
    `);
    printWindow.document.close();
  };

  // Backup & Restore State
  const [restoreDataPreview, setRestoreDataPreview] = useState<any | null>(null);
  const [restoreFileName, setRestoreFileName] = useState('');
  const [restoreError, setRestoreError] = useState('');

  // Users state
  const [users, setUsers] = useState<AppUser[]>([]);
  const [showAddUserModal, setShowAddUserModal] = useState(false);
  const [editingUser, setEditingUser] = useState<AppUser | null>(null);
  const [userForm, setUserForm] = useState<{
    username: string;
    password: string;
    name: string;
    role: UserRole;
    phone: string;
    screens: string[];
    actions: ActionPermission[];
  }>({
    username: '',
    password: '',
    name: '',
    role: 'cashier',
    phone: '',
    screens: ['pos', 'bookings', 'invoices', 'clients'],
    actions: ['pos_discount', 'manage_shifts']
  });

  // ZATCA Saudi Arabia State
  const defaultZatca: ZatcaSettings = {
    enabled: settings.zatcaSettings?.enabled ?? settings.zatcaEnabled ?? true,
    environment: settings.zatcaSettings?.environment || 'sandbox',
    vatNumber: settings.zatcaSettings?.vatNumber || settings.taxNumber || '300000000000003',
    commercialReg: settings.zatcaSettings?.commercialReg || settings.commercialReg || '1010000000',
    egsSerialNumber: settings.zatcaSettings?.egsSerialNumber || 'EGS-POS-MAIN-01',
    organizationName: settings.zatcaSettings?.organizationName || settings.salonName || 'صالون العناية بالرجل',
    organizationUnitName: settings.zatcaSettings?.organizationUnitName || 'الفرع الرئيسي',
    countryName: 'SA',
    cityName: settings.zatcaSettings?.cityName || 'الرياض',
    streetName: settings.zatcaSettings?.streetName || 'طريق الملك فهد',
    buildingNumber: settings.zatcaSettings?.buildingNumber || '1234',
    postalCode: settings.zatcaSettings?.postalCode || '12345',
    otp: settings.zatcaSettings?.otp || '',
    complianceCsid: settings.zatcaSettings?.complianceCsid || '',
    productionCsid: settings.zatcaSettings?.productionCsid || '',
    autoReportB2C: settings.zatcaSettings?.autoReportB2C ?? true,
    isOnboarded: settings.zatcaSettings?.isOnboarded ?? false
  };
  const [zatcaConfig, setZatcaConfig] = useState<ZatcaSettings>(defaultZatca);
  const [zatcaTesting, setZatcaTesting] = useState(false);
  const [zatcaTestResult, setZatcaTestResult] = useState<{ success: boolean; message: string } | null>(null);
  const [zatcaOtpInput, setZatcaOtpInput] = useState('');
  const [zatcaOnboardingBusy, setZatcaOnboardingBusy] = useState(false);

  // Country integration detection (Saudi Arabia vs Egypt)
  const isSaudi = (settings.country || '').includes('السعودية') || (settings.country || '').includes('Saudi') || settings.currency === 'SAR';
  const isEgypt = (settings.country || '').includes('مصر') || (settings.country || '').includes('Egypt') || settings.currency === 'EGP';

  // ETA Egypt State
  const defaultEta: EtaEgyptSettings = {
    enabled: settings.etaEgyptSettings?.enabled ?? (settings.country === 'مصر' || settings.currency === 'EGP'),
    environment: settings.etaEgyptSettings?.environment || 'preproduction',
    taxRegistrationNumber: settings.etaEgyptSettings?.taxRegistrationNumber || '100000000',
    taxpayerActivityCode: settings.etaEgyptSettings?.taxpayerActivityCode || '9602',
    branchCode: settings.etaEgyptSettings?.branchCode || '0',
    clientId: settings.etaEgyptSettings?.clientId || '',
    clientSecret: settings.etaEgyptSettings?.clientSecret || '',
    posSerialNumber: settings.etaEgyptSettings?.posSerialNumber || 'POS-EGY-001',
    posModel: settings.etaEgyptSettings?.posModel || 'SmartPOS-v1',
    posOsVersion: settings.etaEgyptSettings?.posOsVersion || 'Android 12',
    autoSubmitReceipts: settings.etaEgyptSettings?.autoSubmitReceipts ?? true
  };
  const [etaConfig, setEtaConfig] = useState<EtaEgyptSettings>(defaultEta);
  const [etaTesting, setEtaTesting] = useState(false);
  const [etaTestResult, setEtaTestResult] = useState<{ success: boolean; message: string } | null>(null);

  const updateZatca = (key: keyof ZatcaSettings, value: any) => {
    const updated = { ...zatcaConfig, [key]: value };
    setZatcaConfig(updated);
    handleChange('zatcaSettings', updated);
    if (key === 'enabled') {
      handleChange('zatcaEnabled', value);
    }
  };

  const updateEta = (key: keyof EtaEgyptSettings, value: any) => {
    const updated = { ...etaConfig, [key]: value };
    setEtaConfig(updated);
    handleChange('etaEgyptSettings', updated);
  };

  // Copy Services to New Branch Modal State
  const [showCopyServicesModal, setShowCopyServicesModal] = useState(false);
  const [newlyCreatedBranch, setNewlyCreatedBranch] = useState<Branch | null>(null);
  const [selectedCopyServiceIds, setSelectedCopyServiceIds] = useState<string[]>([]);
  const [copyServicesSearch, setCopyServicesSearch] = useState('');
  const [copyServicesCategory, setCopyServicesCategory] = useState('all');
  const [copySourceBranchId, setCopySourceBranchId] = useState<string>('main');
  const [customCopyPrices, setCustomCopyPrices] = useState<Record<string, number>>({});
  const [isCopyingServices, setIsCopyingServices] = useState(false);
  const [dbMainBranchServices, setDbMainBranchServices] = useState<ServiceItem[]>([]);

  // Salon Branches Management
  const [salonBranches, setSalonBranches] = useState<Branch[]>([]);
  const [showAddBranchModal, setShowAddBranchModal] = useState(false);
  
  const initialBranchCountry = settings.country || 'المملكة العربية السعودية';
  const initialBranchMeta = getCountryMeta(initialBranchCountry);

  const [newBranchData, setNewBranchData] = useState({
    name: '',
    country: initialBranchCountry,
    currency: initialBranchMeta.currency,
    vatRate: initialBranchMeta.tax,
    vatEnabled: initialBranchMeta.tax > 0,
    taxNumber: settings.taxNumber || '',
    city: '',
    phone: settings.phone || '',
    address: ''
  });

  const handleCountryChangeForNewBranch = (countryName: string) => {
    const meta = getCountryMeta(countryName);
    setNewBranchData(prev => ({
      ...prev,
      country: countryName,
      currency: meta.currency,
      vatRate: meta.tax,
      vatEnabled: meta.tax > 0,
      phone: prev.phone || (meta.phoneCode + ' ')
    }));
  };

  // Salon Branches Storage Quota Management (Read-only for salon, managed by Programmer)
  const [syncingBranchId, setSyncingBranchId] = useState<string | null>(null);
  const [isSyncingAll, setIsSyncingAll] = useState(false);

  useEffect(() => {
    loadSalonBranches();
  }, [settings.salonId]);

  const loadSalonBranches = async () => {
    const list = settings.salonId 
      ? SubscriptionService.getBranches(settings.salonId) 
      : SubscriptionService.getBranches();
    setSalonBranches(list);
    if (setBranches && list && list.length > 0) {
      setBranches(list);
    }

    try {
      const cloudBranches = await DB.fetchBranches();
      if (cloudBranches && cloudBranches.length > 0) {
        const filtered = settings.salonId ? cloudBranches.filter(b => b.salonId === settings.salonId) : cloudBranches;
        if (filtered.length > 0) {
          SubscriptionService.saveBranches(cloudBranches);
          setSalonBranches(filtered);
          if (setBranches) setBranches(filtered);
        }
      }
    } catch (err) {
      console.warn('Failed to refresh cloud branches:', err);
    }
  };

  const handleSyncBranchStorage = async (branch: Branch) => {
    setSyncingBranchId(branch.id);
    try {
      const res = await DB.syncBranchStorageUsage(branch.salonId, branch.id);
      if (res && res.success) {
        setSalonBranches(prev => prev.map(b => b.id === branch.id ? { ...b, usedStorageBytes: res.usedBytes } : b));
        setSuccessMsg(`تمت المزامنة بنجاح: الحجم الفعلي لفرع (${branch.name}) هو ${res.usedMb} MB`);
        setShowSuccess(true);
        setTimeout(() => setShowSuccess(false), 4000);
      } else {
        alert('تعذر استخراج الحجم الفعلي من سوبابيز');
      }
    } catch (e) {
      console.error('Error syncing branch storage:', e);
    } finally {
      setSyncingBranchId(null);
    }
  };

  const handleSyncAllBranchesStorage = async () => {
    setIsSyncingAll(true);
    try {
      for (const branch of salonBranches) {
        await DB.syncBranchStorageUsage(branch.salonId, branch.id);
      }
      await loadSalonBranches();
      setSuccessMsg('تمت مزامنة واحتساب المساحات السحابية لجميع الفروع بنجاح');
      setShowSuccess(true);
      setTimeout(() => setShowSuccess(false), 4000);
    } catch (e) {
      console.error('Error syncing all branches:', e);
    } finally {
      setIsSyncingAll(false);
    }
  };

  const mainBranch = useMemo(() => {
    return salonBranches.find(b => b.isMain) || salonBranches[0] || null;
  }, [salonBranches]);

  const mainBranchServices = useMemo(() => {
    const currentSalonId = settings.salonId || (SubscriptionService.getSalons()[0]?.id || '');
    const mb = mainBranch;
    const pool = (services && services.length > 0) ? services : dbMainBranchServices;
    return (pool || []).filter(s => {
      const matchesSalon = !s.salonId || s.salonId === currentSalonId || (s as any).salon_id === currentSalonId;
      if (!matchesSalon) return false;
      if (!s.branchId) return true;
      if (mb && (s.branchId === mb.id || s.branchId === mb.code)) return true;
      return false;
    });
  }, [services, dbMainBranchServices, settings.salonId, mainBranch]);

  // الخدمات المتاحة للنسخ للفرع المستهدف بناءً على مصدر النسخ المحدد
  const availableMainServicesForCopy = useMemo(() => {
    const currentSalonId = settings.salonId || (SubscriptionService.getSalons()[0]?.id || '');
    const pool = dbMainBranchServices.length > 0 ? dbMainBranchServices : (services || []);
    const mb = mainBranch;
    const targetBranch = newlyCreatedBranch;

    return pool.filter(s => {
      const matchesSalon = !s.salonId || s.salonId === currentSalonId || (s as any).salon_id === currentSalonId;
      if (!matchesSalon) return false;

      // استبعاد الخدمات المسجلة بالفعل على نفس هذا الفرع المستهدف
      if (targetBranch && (s.branchId === targetBranch.id || s.branchId === targetBranch.code)) {
        return false;
      }

      if (copySourceBranchId === 'all') return true;
      if (copySourceBranchId === 'main') {
        if (!s.branchId) return true;
        if (mb && (s.branchId === mb.id || s.branchId === mb.code)) return true;
        return false;
      }
      return s.branchId === copySourceBranchId || (s as any).branchCode === copySourceBranchId;
    });
  }, [dbMainBranchServices, services, settings.salonId, mainBranch, copySourceBranchId, newlyCreatedBranch]);

  const filteredCopyServices = useMemo(() => {
    const q = copyServicesSearch.trim().toLowerCase();
    return availableMainServicesForCopy.filter(s => {
      const matchesSearch = !q || (s.name && s.name.toLowerCase().includes(q)) || (s.categoryId && s.categoryId.toLowerCase().includes(q));
      const matchesCat = copyServicesCategory === 'all' || s.categoryId === copyServicesCategory;
      return matchesSearch && matchesCat;
    });
  }, [availableMainServicesForCopy, copyServicesSearch, copyServicesCategory]);

  // فتح نافذة نسخ وتخصيص الخدمات لفرع معين (سواء جديد أو تم إنشاؤه مسبقاً)
  const openCopyServicesModalForBranch = async (targetBranch: Branch) => {
    const targetSalonId = settings.salonId || (SubscriptionService.getSalons()[0]?.id || '');
    let allPool: ServiceItem[] = (services && services.length > 0) ? services : [];
    try {
      const cloudServices = await DB.fetchServices(targetSalonId);
      if (cloudServices && cloudServices.length > 0) {
        const mapped = cloudServices.map(dbServiceToApp);
        setDbMainBranchServices(mapped);
        allPool = mapped;
      }
    } catch (err) {
      console.warn('Failed to fetch services for copy modal:', err);
    }

    setNewlyCreatedBranch(targetBranch);
    const defaultSource = targetBranch.isMain ? 'all' : 'main';
    setCopySourceBranchId(defaultSource);

    const mb = salonBranches.find(b => b.isMain) || salonBranches[0];
    const initialServices = allPool.filter(s => {
      const matchesSalon = !s.salonId || s.salonId === targetSalonId || (s as any).salon_id === targetSalonId;
      if (!matchesSalon) return false;
      if (s.branchId === targetBranch.id || s.branchId === targetBranch.code) return false;
      if (defaultSource === 'main') {
        if (!s.branchId) return true;
        if (mb && (s.branchId === mb.id || s.branchId === mb.code)) return true;
        return false;
      }
      return true;
    });

    setSelectedCopyServiceIds(initialServices.map(s => s.id));
    setCustomCopyPrices({});
    setCopyServicesSearch('');
    setCopyServicesCategory('all');
    setShowCopyServicesModal(true);
  };

  const handleSourceBranchChange = (newSourceId: string) => {
    setCopySourceBranchId(newSourceId);
    const targetSalonId = settings.salonId || (SubscriptionService.getSalons()[0]?.id || '');
    const pool = dbMainBranchServices.length > 0 ? dbMainBranchServices : (services || []);
    const mb = mainBranch;
    const targetBranch = newlyCreatedBranch;

    const sourceServices = pool.filter(s => {
      const matchesSalon = !s.salonId || s.salonId === targetSalonId || (s as any).salon_id === targetSalonId;
      if (!matchesSalon) return false;
      if (targetBranch && (s.branchId === targetBranch.id || s.branchId === targetBranch.code)) return false;

      if (newSourceId === 'all') return true;
      if (newSourceId === 'main') {
        if (!s.branchId) return true;
        if (mb && (s.branchId === mb.id || s.branchId === mb.code)) return true;
        return false;
      }
      return s.branchId === newSourceId || (s as any).branchCode === newSourceId;
    });

    setSelectedCopyServiceIds(sourceServices.map(s => s.id));
  };

  const handleCreateBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetSalonId = settings.salonId || (SubscriptionService.getSalons()[0]?.id || '');
    const res = SubscriptionService.addBranch(targetSalonId, newBranchData);
    if (res.success && res.branch) {
      await loadSalonBranches();
      setShowAddBranchModal(false);
      const meta = getCountryMeta(settings.country || 'المملكة العربية السعودية');
      setNewBranchData({ 
        name: '', 
        country: settings.country || 'المملكة العربية السعودية',
        currency: meta.currency,
        vatRate: meta.tax,
        vatEnabled: meta.tax > 0,
        taxNumber: settings.taxNumber || '',
        city: '', 
        phone: settings.phone || '', 
        address: '' 
      });

      await openCopyServicesModalForBranch(res.branch);
    } else {
      alert(res.message);
    }
  };

  const handleToggleCopyService = (serviceId: string) => {
    setSelectedCopyServiceIds(prev => 
      prev.includes(serviceId) ? prev.filter(id => id !== serviceId) : [...prev, serviceId]
    );
  };

  const handleSelectAllCopyServices = () => {
    const ids = filteredCopyServices.map(s => s.id);
    setSelectedCopyServiceIds(prev => Array.from(new Set([...prev, ...ids])));
  };

  const handleDeselectAllCopyServices = () => {
    const idsToRemove = new Set(filteredCopyServices.map(s => s.id));
    setSelectedCopyServiceIds(prev => prev.filter(id => !idsToRemove.has(id)));
  };

  const handleExecuteCopyServices = async () => {
    if (!newlyCreatedBranch) return;
    const targetSalonId = settings.salonId || newlyCreatedBranch.salonId || '';
    setIsCopyingServices(true);

    try {
      const servicesToCopy = availableMainServicesForCopy.filter(s => selectedCopyServiceIds.includes(s.id));
      const copiedList: ServiceItem[] = [];

      for (const orig of servicesToCopy) {
        const newId = generateUUID();
        const customPrice = customCopyPrices[orig.id];
        const finalPrice = (customPrice !== undefined && customPrice !== null && !isNaN(customPrice) && customPrice >= 0)
          ? customPrice
          : orig.price;

        const copy: ServiceItem = {
          ...orig,
          id: newId,
          salonId: targetSalonId,
          branchId: newlyCreatedBranch.id,
          branchCode: newlyCreatedBranch.code,
          price: finalPrice,
          isActive: true
        };
        await DB.saveService(copy, targetSalonId);
        copiedList.push(copy);
      }

      if (setServices && copiedList.length > 0) {
        setServices(prev => [...(prev || []), ...copiedList]);
      }

      setShowCopyServicesModal(false);
      setSuccessMsg(`تم نسخ (${copiedList.length}) خدمة وتخصيصها للفرع (${newlyCreatedBranch.name}) بنجاح كخدمات مستقلة!`);
      setShowSuccess(true);
      setTimeout(() => setShowSuccess(false), 6000);
    } catch (err: any) {
      console.error('Error copying services to new branch:', err);
      alert('حدث خطأ أثناء نسخ بعض الخدمات، يرجى مراجعة قائمة الخدمات.');
    } finally {
      setIsCopyingServices(false);
      setNewlyCreatedBranch(null);
    }
  };

  const handleSkipCopyServices = () => {
    setShowCopyServicesModal(false);
    setNewlyCreatedBranch(null);
    setSuccessMsg('تم تسجيل الفرع بنجاح دون نسخ خدمات.');
    setShowSuccess(true);
    setTimeout(() => setShowSuccess(false), 5000);
  };

  const handleTestZatca = async () => {
    setZatcaTesting(true);
    const res = await ZatcaService.testZatcaConnection(zatcaConfig);
    setZatcaTesting(false);
    setZatcaTestResult(res);
  };

  const handleRequestComplianceCsid = async () => {
    if (!zatcaOtpInput.trim()) {
      alert('الرجاء إدخال رمز التحقق (OTP) المولد من بوابة فاتورة ZATCA');
      return;
    }
    setZatcaOnboardingBusy(true);
    const res = await ZatcaService.requestComplianceCsid(zatcaConfig, zatcaOtpInput.trim());
    setZatcaOnboardingBusy(false);
    if (res.success && res.csid) {
      updateZatca('complianceCsid', res.csid);
      updateZatca('complianceSecret', res.secret);
      updateZatca('compliancePassed', true);
      alert('تم الحصول على شهادة الامتثال (Compliance CSID) بنجاح واجتياز الفحص التجريبي!');
    } else {
      alert('خطأ في طلب الشهادة: ' + (res.errors?.join(' - ') || 'فشل التحقق من رمز OTP'));
    }
  };

  const handleRequestProductionCsid = async () => {
    setZatcaOnboardingBusy(true);
    const res = await ZatcaService.requestProductionCsid(zatcaConfig);
    setZatcaOnboardingBusy(false);
    if (res.success && res.csid) {
      updateZatca('productionCsid', res.csid);
      updateZatca('productionSecret', res.secret);
      updateZatca('isOnboarded', true);
      alert('تم إصدار شهادة الإنتاج الحقيقية (Production CSID) بنجاح وتفعيل الربط الحي مع منظومة الفوترة الإلكترونية ZATCA!');
    } else {
      alert('خطأ في إصدار شهادة الإنتاج: ' + (res.errors?.join(' - ') || 'تأكد من اجتياز شهادة الامتثال أولاً'));
    }
  };

  const handleTestEta = async () => {
    setEtaTesting(true);
    const res = await EtaEgyptService.testEtaConnection(etaConfig);
    setEtaTesting(false);
    setEtaTestResult(res);
  };

  useEffect(() => {
    setUsers(AuthService.getUsers());
    const targetSalonId = settings.salonId || currentUser?.salonId;
    if (targetSalonId) {
      DB.fetchSettings(targetSalonId).then(dbSettings => {
        if (dbSettings) {
          setSettings(prev => ({
            ...prev,
            ...dbSettings,
            salonId: targetSalonId,
            treasuries: (Array.isArray(dbSettings.treasuries) && dbSettings.treasuries.length > 0) ? dbSettings.treasuries : prev.treasuries,
            expenseCategories: (Array.isArray(dbSettings.expenseCategories) && dbSettings.expenseCategories.length > 0) ? dbSettings.expenseCategories : prev.expenseCategories
          }));
        }
      });
      DB.fetchCategories(targetSalonId).then(dbCats => {
        if (dbCats && dbCats.length > 0) {
          setCategories(dbCats);
        }
      });
    }
  }, []);

  const handleUpdateSettings = (updates: Partial<AppSettings>) => {
    setSettings(prev => {
      const updated = { ...prev, ...updates };
      try {
        safeStorage.setAppSettings(updated);
        if (activeBranchId) {
          SubscriptionService.saveBranchSettings(activeBranchId, updated);
        }
        if (updated.salonId) {
          const instName = updated.evolutionInstanceName || updated.waInstantName;
          const apiKeyVal = updated.evolutionApiKey || updated.waApiKey;
          SubscriptionService.updateSalon(updated.salonId, {
            name: updated.salonName,
            salonType: updated.salonType,
            phone: updated.phone,
            country: updated.country,
            currency: updated.currency,
            evolutionInstanceName: instName,
            evolutionApiKey: apiKeyVal
          });
          DB.saveSettings(updated.salonId, updated);
        }
      } catch (e) {
        console.error(e);
      }
      return updated;
    });
  };

  const handleChange = (key: keyof AppSettings, value: any) => {
    handleUpdateSettings({ [key]: value });
  };

  const handleExportFullBackup = (mode: 'branch' | 'full' = 'branch') => {
    try {
      const isBranchOnly = mode === 'branch' && activeBranchId;
      const activeBranch = branches.find(b => b.id === activeBranchId);
      const branchNameSanitized = (activeBranch?.name || settings.salonName || 'Branch').replace(/[\s/\\:*?"<>|]+/g, '_');
      
      const allUsers = AuthService.getUsers();
      const allRoles = AuthService.getCustomRoles();

      const targetUsers = isBranchOnly
        ? allUsers.filter(u => u.branchId === activeBranchId || (!u.branchId && activeBranch?.isMain))
        : allUsers;

      const backupPackage = {
        appName: 'Smart Cut Salon & Spa Management System',
        backupVersion: '2.0',
        backupScope: isBranchOnly ? 'branch_isolated' : 'full_organization',
        branchId: isBranchOnly ? activeBranchId : 'all',
        branchName: isBranchOnly ? (activeBranch?.name || settings.salonName) : 'جميع الفروع',
        exportedAt: new Date().toISOString(),
        exportedBy: currentUser?.name || AuthService.getCurrentUser()?.name || 'مدير النظام',
        data: {
          settings,
          categories,
          services,
          products,
          clients,
          employees,
          invoices,
          transactions,
          bookings,
          suppliers,
          purchaseInvoices,
          supplierPayments,
          inventoryCounts,
          itemMovements,
          users: targetUsers,
          customRoles: allRoles
        }
      };

      const jsonStr = JSON.stringify(backupPackage, null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8;' });
      const now = new Date();
      const dateStr = now.toISOString().split('T')[0];
      const timeStr = `${String(now.getHours()).padStart(2, '0')}-${String(now.getMinutes()).padStart(2, '0')}`;
      const filename = isBranchOnly
        ? `SmartCut_Branch_${branchNameSanitized}_${dateStr}_${timeStr}.json`
        : `SmartCut_Full_Organization_${dateStr}_${timeStr}.json`;

      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(link.href);

      setSuccessMsg(isBranchOnly
        ? `تم سحب النسخة الاحتياطية الخاصة بفرع (${activeBranch?.name || settings.salonName}) بنجاح!`
        : 'تم سحب وتحميل النسخة الاحتياطية الشاملة لكافة فروع الصالون بنجاح!'
      );
      setShowSuccess(true);
      setTimeout(() => setShowSuccess(false), 4000);
    } catch (err: any) {
      alert('حدث خطأ أثناء إنشاء ملف النسخة الاحتياطية: ' + err.message);
    }
  };

  const handleSelectBackupFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setRestoreError('');
    setRestoreFileName(file.name);

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const text = event.target?.result as string;
        const parsed = JSON.parse(text);

        if (!parsed || (!parsed.data && !parsed.settings)) {
          setRestoreError('ملف النسخة الاحتياطية غير صالح أو تالف.');
          return;
        }

        const data = parsed.data || parsed;
        setRestoreDataPreview({
          exportedAt: parsed.exportedAt || 'غير محدد',
          exportedBy: parsed.exportedBy || 'غير محدد',
          servicesCount: data.services?.length || 0,
          productsCount: data.products?.length || 0,
          clientsCount: data.clients?.length || 0,
          invoicesCount: data.invoices?.length || 0,
          employeesCount: data.employees?.length || 0,
          transactionsCount: data.transactions?.length || 0,
          categoriesCount: data.categories?.length || 0,
          raw: data
        });
      } catch (err: any) {
        setRestoreError('فشل في قراءة ملف النسخة الاحتياطية: ' + err.message);
      }
    };
    reader.readAsText(file);
  };

  const handleConfirmRestore = () => {
    if (!restoreDataPreview || !restoreDataPreview.raw) return;

    try {
      const data = restoreDataPreview.raw;

      if (data.settings) setSettings(data.settings);
      if (data.categories && setCategories) setCategories(data.categories);
      if (data.services && setServices) setServices(data.services);
      if (data.products && setProducts) setProducts(data.products);
      if (data.clients && setClients) setClients(data.clients);
      if (data.employees && setEmployees) setEmployees(data.employees);
      if (data.invoices && setInvoices) setInvoices(data.invoices);
      if (data.transactions && setTransactions) setTransactions(data.transactions);
      if (data.bookings && setBookings) setBookings(data.bookings);
      if (data.suppliers && setSuppliers) setSuppliers(data.suppliers);
      if (data.purchaseInvoices && setPurchaseInvoices) setPurchaseInvoices(data.purchaseInvoices);
      if (data.supplierPayments && setSupplierPayments) setSupplierPayments(data.supplierPayments);
      if (data.inventoryCounts && setInventoryCounts) setInventoryCounts(data.inventoryCounts);
      if (data.itemMovements && setItemMovements) setItemMovements(data.itemMovements);

      // Restore Users & RBAC if present
      if (data.users && Array.isArray(data.users)) {
        localStorage.setItem('smartcut_users', JSON.stringify(data.users));
        setUsers(data.users);
      }
      if (data.customRoles && Array.isArray(data.customRoles)) {
        AuthService.saveCustomRoles(data.customRoles);
        for (const r of data.customRoles) {
          DB.saveCustomRole(r);
        }
      }

      setRestoreDataPreview(null);
      setRestoreFileName('');
      setSuccessMsg('تمت استعادة كافة البيانات والإعدادات بنجاح تام!');
      setShowSuccess(true);
      setTimeout(() => setShowSuccess(false), 5000);
    } catch (err: any) {
      alert('حدث خطأ أثناء استعادة البيانات: ' + err.message);
    }
  };

  const handleSave = async () => {
    try {
      const isPooledMethod = (settings.tipPayoutMethod === 'pooled_deferred' || (settings as any).tip_payout_method === 'pooled_deferred' || settings.tipsDirectCashDeduction === false || (settings as any).tips_direct_cash_deduction === false);
      const chosenTipMethod = isPooledMethod ? 'pooled_deferred' : 'instant_cash';
      const normalizedSettings: AppSettings = {
        ...settings,
        tipPayoutMethod: chosenTipMethod,
        tip_payout_method: chosenTipMethod,
        tipsDirectCashDeduction: !isPooledMethod,
        tips_direct_cash_deduction: !isPooledMethod,
        hrSettings: settings.hrSettings,
        hr_settings: settings.hrSettings
      };

      safeStorage.setAppSettings(normalizedSettings);
      if (activeBranchId) {
        SubscriptionService.saveBranchSettings(activeBranchId, normalizedSettings);
      }
      const targetSalonId = normalizedSettings.salonId || currentUser?.salonId;
      if (targetSalonId) {
        const instName = normalizedSettings.evolutionInstanceName || (normalizedSettings as any).waInstantName;
        const apiKeyVal = normalizedSettings.evolutionApiKey || (normalizedSettings as any).waApiKey;
        SubscriptionService.updateSalon(targetSalonId, {
          name: normalizedSettings.salonName,
          salonType: normalizedSettings.salonType,
          phone: normalizedSettings.phone,
          country: normalizedSettings.country,
          currency: normalizedSettings.currency,
          evolutionInstanceName: instName,
          evolutionApiKey: apiKeyVal
        });
        await DB.saveSettings(targetSalonId, normalizedSettings);
        
        // Save categories to Supabase
        if (categories && categories.length > 0) {
          const validCats = categories.filter(c => c.id !== 'all');
          for (const c of validCats) {
            await DB.saveCategory(c, targetSalonId);
          }
        }
      }
      setSettings(normalizedSettings);
    } catch (e) {
      console.error(e);
    }
    setShowSuccess(true);
    setTimeout(() => setShowSuccess(false), 3000);
  };

  const addCategory = async () => {
    if(!newCategoryName.trim()) return;
    const targetSalonId = settings.salonId || currentUser?.salonId;
    if (editingCategoryId) {
      const existing = categories.find(c => c.id === editingCategoryId);
      const updatedCat: Category = { 
        ...existing, 
        id: editingCategoryId, 
        name: newCategoryName.trim(), 
        type: newCategoryType, 
        isActive: existing?.isActive !== false,
        salonId: targetSalonId 
      } as Category;
      setCategories(categories.map(c => c.id === editingCategoryId ? updatedCat : c));
      if (targetSalonId) {
        await DB.saveCategory(updatedCat, targetSalonId);
      }
      setEditingCategoryId(null);
    } else {
      const newC: Category = { 
        id: 'CAT-' + Math.random().toString(36).substring(2,9), 
        name: newCategoryName.trim(), 
        type: newCategoryType, 
        isActive: true,
        salonId: targetSalonId 
      };
      setCategories([...categories, newC]);
      if (targetSalonId) {
        await DB.saveCategory(newC, targetSalonId);
      }
    }
    setNewCategoryName('');
  };

  const toggleCategoryStatus = async (c: Category) => {
    const targetSalonId = settings.salonId || currentUser?.salonId;
    const newStatus = c.isActive === false;
    const updated: Category = { ...c, isActive: newStatus, salonId: targetSalonId };
    setCategories(categories.map(cat => cat.id === c.id ? updated : cat));
    if (targetSalonId) {
      await DB.saveCategory(updated, targetSalonId);
    }
  };

  const handleEditCategory = (c: Category) => {
    setEditingCategoryId(c.id);
    setNewCategoryName(c.name);
    setNewCategoryType(c.type || 'service');
  };

  const deleteCategory = async (id: string) => {
    const cat = categories.find(c => c.id === id);
    const catName = cat ? cat.name : '';
    if (!window.confirm(`هل أنت متأكد من حذف هذا التصنيف${catName ? ' "' + catName + '"' : ''}؟`)) return;
    setCategories(categories.filter(c => c.id !== id));
    await DB.deleteCategory(id);
  };

  const addTreasury = () => {
    if(!newTreasuryName) return;
    const newT: Treasury = { id: Math.random().toString(36).substring(2,9), name: newTreasuryName, isMain: false };
    const updatedTreasuries = [...settings.treasuries, newT];
    handleChange('treasuries', updatedTreasuries);
    setNewTreasuryName('');
  };

  const deleteTreasury = (id: string) => {
    const t = settings.treasuries.find(item => item.id === id);
    const tName = t ? t.name : '';
    if (t?.isMain || id === 'main') {
      alert('لا يمكن حذف الخزينة الرئيسية للنظام');
      return;
    }
    const hasTransactions = transactions.some(trx => trx.treasury === id || (trx as any).treasury_id === id);
    if (hasTransactions) {
      alert(`لا يمكن حذف الخزينة "${tName}" نظراً لوجود معاملات مالية سابقة مسجلة بها.\nلحفظ السجلات المحاسبية والمالية يمكنك تصفير رصيدها بالتحويل إلى الخزينة الرئيسية.`);
      return;
    }
    if (!window.confirm(`هل أنت متأكد من حذف الخزينة${tName ? ' "' + tName + '"' : ''}؟`)) return;
    const updatedTreasuries = settings.treasuries.filter(t => t.id !== id);
    handleChange('treasuries', updatedTreasuries);
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      try {
        const compressedUrl = await compressImageToDataUrl(file, 260, 260, 0.8);
        handleChange('logoUrl', compressedUrl);
      } catch (err: any) {
        console.error('Logo upload error:', err);
        alert('تعذر معالجة صورة الشعار: ' + (err?.message || 'خطأ غير معروف'));
      }
    }
  };

  return (
    <div className="p-6 max-w-4xl mx-auto w-full h-full overflow-y-auto relative">
      {/* Success Toast */}
      {showSuccess && (
        <div className="fixed bottom-6 right-6 bg-emerald-500 text-white px-5 py-3 rounded-lg shadow-xl flex items-center gap-3 font-bold z-50 animate-bounce">
          <CheckCircle size={20} />
          تم حفظ الإعدادات بنجاح
        </div>
      )}

      {/* Active Branch Notice Banner */}
      {activeBranchId && (
        <div className="mb-5 p-3.5 rounded-2xl bg-indigo-50 border border-indigo-200/80 flex items-center justify-between gap-3 shadow-2xs">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-indigo-600 text-white flex items-center justify-center font-black text-xs shadow-xs">
              <Building2 size={16} />
            </div>
            <div>
              <p className="text-xs font-black text-indigo-950">
                أنت تقوم بتعديل إعدادات: <span className="text-indigo-600 font-extrabold">{settings.salonName || branches.find(b => b.id === activeBranchId)?.name || 'الفرع النشط'}</span>
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {settings.country} • العملة: <strong className="text-slate-700">{settings.currency}</strong> • نسبة الضريبة: <strong className="text-slate-700">{settings.vatRate}%</strong> • (إعدادات معزولة تماماً لكل فرع)
              </p>
            </div>
          </div>
          <span className="text-[10px] font-black bg-indigo-600/10 text-indigo-700 border border-indigo-300 px-2.5 py-1 rounded-lg inline-flex items-center gap-1">
            <Lock size={10} />
            <span>عزل كامل للفرع</span>
          </span>
        </div>
      )}

      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
        <div>
          <h2 className="text-xl font-black text-slate-800 flex items-center gap-2">
            <Settings size={22} className="text-indigo-600" />
            <span>إعدادات النظام والفرع</span>
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            التحكم الشامل في إعدادات المنظومة، الفروع، الطباعة، الحجوزات، والمالية
          </p>
        </div>
        <button 
          type="button"
          onClick={handleSave} 
          className="bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2.5 rounded-xl text-xs font-black flex items-center gap-2 shadow-md shadow-indigo-600/20 transition-all active:scale-95 cursor-pointer"
        >
          <Save size={16} />
          <span>حفظ التغييرات</span>
        </button>
      </div>

      {/* Settings Navigation Tabs */}
      <div className="bg-white rounded-2xl p-2 border border-slate-200/80 shadow-xs mb-6 overflow-x-auto custom-scrollbar">
        <div className="flex items-center gap-1.5 min-w-max p-0.5">
          {SETTINGS_TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-black transition-all cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/25 ring-1 ring-indigo-500'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80 border border-transparent'
                }`}
              >
                <Icon size={16} className={isActive ? 'text-white' : 'text-slate-400'} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid gap-5">
        {/* TAB 1: General & Salon */}
        {activeTab === 'general' && (
          <div className="space-y-5 animate-in fade-in duration-200">
        {/* Salon ID & Branch ID Integration Card (For Attendance & External Sync) */}
        {(() => {
          const currentSalonId = settings.salonId || currentUser?.salonId || 'غير محدد';
          const currentBranchId = activeBranchId || branches.find(b => b.isMain)?.id || branches[0]?.id || (settings as any).branchId || 'غير محدد';
          const currentBranchName = branches.find(b => b.id === currentBranchId)?.name || 'الفرع الرئيسي';

          return (
            <div className="bg-gradient-to-r from-slate-900 to-indigo-950 text-white rounded-2xl p-5 shadow-md border border-indigo-900/50">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-b border-white/10 pb-3 mb-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 flex items-center justify-center font-black text-lg">
                    <Key size={18} />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-white flex items-center gap-2">
                      <span>أكواد الربط والمزامنة السحابية (Salon & Branch Sync IDs)</span>
                      <span className="text-[10px] bg-indigo-500/20 text-indigo-300 px-2 py-0.5 rounded-full border border-indigo-500/30 font-bold">
                        لأجهزة البصمة والخدمات الخارجية
                      </span>
                    </h3>
                    <p className="text-[11px] text-slate-300 mt-0.5">
                      استخدم هذه الأكواد في <strong>برنامج سحب البصمات (SmartCut Sync Agent)</strong> لربط الحضور مباشرة بالصالون والفرع بدون تداخل
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Salon ID */}
                <div className="bg-white/5 border border-white/10 rounded-xl p-3.5 space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-bold text-slate-300">
                    <span className="flex items-center gap-1.5">
                      <Building2 size={13} className="text-indigo-400" />
                      <span>كود الصالون (Salon ID):</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        if (currentSalonId && currentSalonId !== 'غير محدد') {
                          navigator.clipboard.writeText(currentSalonId);
                          setCopiedSalonId(true);
                          setTimeout(() => setCopiedSalonId(false), 2500);
                        }
                      }}
                      className="text-[11px] bg-indigo-600 hover:bg-indigo-500 text-white px-2.5 py-1 rounded-lg font-bold transition-all flex items-center gap-1 cursor-pointer"
                    >
                      {copiedSalonId ? (
                        <>
                          <Check size={12} className="text-emerald-300" />
                          <span>تم النسخ</span>
                        </>
                      ) : (
                        <>
                          <Copy size={12} />
                          <span>نسخ الكود</span>
                        </>
                      )}
                    </button>
                  </div>
                  <div className="bg-black/30 px-3 py-2 rounded-lg font-mono text-xs text-indigo-200 select-all font-bold tracking-wider break-all border border-white/5">
                    {currentSalonId}
                  </div>
                </div>

                {/* Branch ID */}
                <div className="bg-white/5 border border-white/10 rounded-xl p-3.5 space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-bold text-slate-300">
                    <span className="flex items-center gap-1.5">
                      <MapPin size={13} className="text-indigo-400" />
                      <span>كود الفرع النشط ({currentBranchName}):</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        if (currentBranchId && currentBranchId !== 'غير محدد') {
                          navigator.clipboard.writeText(currentBranchId);
                          setCopiedBranchId(true);
                          setTimeout(() => setCopiedBranchId(false), 2500);
                        }
                      }}
                      className="text-[11px] bg-indigo-600 hover:bg-indigo-500 text-white px-2.5 py-1 rounded-lg font-bold transition-all flex items-center gap-1 cursor-pointer"
                    >
                      {copiedBranchId ? (
                        <>
                          <Check size={12} className="text-emerald-300" />
                          <span>تم النسخ</span>
                        </>
                      ) : (
                        <>
                          <Copy size={12} />
                          <span>نسخ الكود</span>
                        </>
                      )}
                    </button>
                  </div>
                  <div className="bg-black/30 px-3 py-2 rounded-lg font-mono text-xs text-indigo-200 select-all font-bold tracking-wider break-all border border-white/5">
                    {currentBranchId}
                  </div>
                </div>
              </div>
            </div>
          );
        })()}

        {/* Basic Salon Info */}
        <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-sm">
          <div className="flex items-center gap-2 mb-4 border-b border-slate-100 pb-3">
            <div className="w-8 h-8 rounded-full bg-slate-100 text-slate-700 flex items-center justify-center">
              <Globe size={16} />
            </div>
            <h3 className="text-base font-bold text-slate-800">بيانات الصالون الأساسية</h3>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-[12px] font-bold text-slate-700 mb-1">اسم الصالون (يظهر في الفاتورة)</label>
              <input 
                type="text"
                value={settings.salonName || ''}
                onChange={(e) => handleChange('salonName', e.target.value)}
                placeholder="مثال: صالون نيو لوك للعناية بالرجل"
                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-[13px] focus:border-primary outline-none transition-colors"
              />
            </div>
            <div>
              <label className="block text-[12px] font-bold text-slate-700 mb-1">نوع الصالون / النشاط</label>
              <select
                value={settings.salonType || 'men'}
                onChange={(e) => handleChange('salonType', e.target.value as any)}
                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-[13px] font-bold text-slate-800 focus:border-primary outline-none transition-colors"
              >
                <option value="men">صالون رجالي (Men's Salon)</option>
                <option value="women">صالون / مشغل نسائي (Women's Salon & Spa)</option>
                <option value="mixed">صالون مختلط / أطفال ومناسبات (Unisex / Kids)</option>
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-bold text-slate-700 mb-1">الرقم الضريبي (ZATCA VAT No.)</label>
              <input 
                type="text"
                value={settings.taxNumber || ''}
                onChange={(e) => handleChange('taxNumber', e.target.value)}
                placeholder="300000000000003"
                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-[13px] focus:border-primary outline-none transition-colors"
                dir="ltr"
              />
            </div>
            <div>
              <label className="block text-[12px] font-bold text-slate-700 mb-1">رقم السجل التجاري</label>
              <input 
                type="text"
                value={settings.commercialReg || ''}
                onChange={(e) => handleChange('commercialReg', e.target.value)}
                placeholder="1010000000"
                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-[13px] focus:border-primary outline-none transition-colors"
                dir="ltr"
              />
            </div>
            <div>
              <label className="block text-[12px] font-bold text-slate-700 mb-1">شعار الصالون</label>
              <input 
                type="file"
                accept="image/*"
                onChange={handleLogoUpload}
                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-[12px] focus:border-primary outline-none transition-colors"
              />
              {settings.logoUrl && (
                <div className="mt-2">
                  <img src={settings.logoUrl} alt="Preview" className="h-12 object-contain rounded bg-slate-100 border p-1" />
                </div>
              )}
            </div>
            <div>
              <label className="block text-[12px] font-bold text-slate-700 mb-1">رقم التواصل</label>
              <input 
                type="text"
                value={settings.phone}
                onChange={(e) => handleChange('phone', e.target.value)}
                placeholder="رقم الهاتف..."
                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-[13px] focus:border-primary outline-none transition-colors"
              />
            </div>
            <div>
              <label className="block text-[12px] font-bold text-slate-700 mb-1">العنوان</label>
              <input 
                type="text"
                value={settings.address}
                onChange={(e) => handleChange('address', e.target.value)}
                placeholder="العنوان..."
                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-[13px] focus:border-primary outline-none transition-colors"
              />
            </div>
          </div>
        </div>

        {/* Session Security & Idle Auto-Logout Card */}
        <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-sm">
          <div className="flex items-center gap-2 mb-4 border-b border-slate-100 pb-3">
            <div className="w-8 h-8 rounded-full bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <Shield size={16} />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-800">أمان الجلسة وتسجيل الخروج التلقائي عند الخمول</h3>
              <p className="text-xs text-slate-500">حماية الحساب عند ترك الشاشة مفتوحة دون استخدام (مع إشعار تنبيهي قبل الخروج بـ 30 ثانية)</p>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
            <div>
              <label className="block text-[12px] font-bold text-slate-700 mb-1">مدة الخمول قبل تسجيل الخروج التلقائي</label>
              <select
                value={Number(settings.idleLogoutMinutes || 0)}
                onChange={(e) => handleChange('idleLogoutMinutes', Number(e.target.value))}
                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-[13px] font-semibold focus:border-primary outline-none transition-colors"
              >
                <option value={0}>معطّل (لا يتم تسجيل الخروج تلقائياً — الافتراضي)</option>
                <option value={15}>بعد 15 دقيقة من الخمول</option>
                <option value={30}>بعد 30 دقيقة من الخمول</option>
                <option value={60}>بعد ساعة (60 دقيقة) من الخمول</option>
                <option value={120}>بعد ساعتين (120 دقيقة) من الخمول</option>
              </select>
            </div>
            <div className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200/80 rounded-xl p-3 leading-relaxed">
              <strong className="text-slate-800 block mb-0.5">ملاحظة:</strong>
              يمكن لكل مستخدم أيضاً التحكم في خيار <strong>«تذكرني»</strong> في شاشة تسجيل الدخول (مفعّل افتراضياً للإبقاء على الجلسة، وعند إلغائه يتم تسجيل الخروج تلقائياً فور إغلاق المتصفح).
            </div>
          </div>
        </div>

        {/* Tips & Gratuities Settings Card */}
        <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-sm">
          <div className="flex items-center gap-2 mb-4 border-b border-slate-100 pb-3">
            <div className="w-8 h-8 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <DollarSign size={16} />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-800">نظام البقشيش والإكراميات (Tips & Gratuities)</h3>
              <p className="text-xs text-slate-500">التحكم في طريقة توزيع وصرف البقشيش المحصل عبر الفيزا والبطاقات وطرق الدفع غير النقدية</p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-3">
              <label className="block text-[12px] font-bold text-slate-700">
                طريقة صرف وسداد الإكراميات للفرع والصالون *
              </label>

              {(() => {
                const isPooledOption = (settings.tipPayoutMethod === 'pooled_deferred' || (settings as any).tip_payout_method === 'pooled_deferred' || settings.tipsDirectCashDeduction === false || (settings as any).tips_direct_cash_deduction === false);
                return (
                  <div className="space-y-2">
                    <label className={`flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer transition-all ${
                      !isPooledOption
                        ? 'bg-emerald-50/70 border-emerald-300 ring-2 ring-emerald-500/20'
                        : 'bg-slate-50 border-slate-200 hover:bg-slate-100/70'
                    }`}>
                      <input
                        type="radio"
                        name="tipPayoutMethod"
                        value="instant_cash"
                        checked={!isPooledOption}
                        onChange={() => {
                          handleChange('tipPayoutMethod', 'instant_cash');
                          handleUpdateSettings({
                            tipPayoutMethod: 'instant_cash',
                            tip_payout_method: 'instant_cash',
                            tipsDirectCashDeduction: true,
                            tips_direct_cash_deduction: true
                          });
                        }}
                        className="mt-1 accent-emerald-600"
                      />
                      <div>
                        <span className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                          <span>صرف فوري من الكاش (خصم مباشر من الدرج)</span>
                        </span>
                        <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                          عند دفع العميل مبلغ زيادة بالفيزا/البطاقة، يُسجل المبلغ الإجمالي في خانة الفيزا (لمطابقة كشف حساب ماكينة الشبكة)، ويتم خصم مبلغ البقشيش فورياً نقداً من درج الكاش لتسليمه للموظف لحظياً.
                        </p>
                      </div>
                    </label>

                    <label className={`flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer transition-all ${
                      isPooledOption
                        ? 'bg-indigo-50/70 border-indigo-300 ring-2 ring-indigo-500/20'
                        : 'bg-slate-50 border-slate-200 hover:bg-slate-100/70'
                    }`}>
                      <input
                        type="radio"
                        name="tipPayoutMethod"
                        value="pooled_deferred"
                        checked={isPooledOption}
                        onChange={() => {
                          handleChange('tipPayoutMethod', 'pooled_deferred');
                          handleUpdateSettings({
                            tipPayoutMethod: 'pooled_deferred',
                            tip_payout_method: 'pooled_deferred',
                            tipsDirectCashDeduction: false,
                            tips_direct_cash_deduction: false
                          });
                        }}
                        className="mt-1 accent-indigo-600"
                      />
                      <div>
                        <span className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                          <span>مجمع ومؤجل (صرف لاحق من الخزينة المحددة)</span>
                        </span>
                        <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                          تتجمع مبالغ البقشيش في حساب ومستحقات الموظف في النظام، ويتم صرفها وسدادها لاحقاً (مع الرواتب أو عند الطلب) من خلال شاشة الإكراميات مع تحديد خزينة الصرف.
                        </p>
                      </div>
                    </label>
                  </div>
                );
              })()}
            </div>

            <div className="space-y-4 bg-slate-50 p-4 rounded-xl border border-slate-200/80">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-xs font-bold text-slate-800">تفعيل قبول البقشيش غير النقدي</span>
                  <p className="text-[11px] text-slate-500 mt-0.5">السماح بإدخال مبلغ أكبر من الفاتورة عند الدفع بالفيزا أو الشبكة أو التحويل</p>
                </div>
                <input
                  type="checkbox"
                  checked={settings.allowNonCashTips !== false}
                  onChange={e => handleChange('allowNonCashTips', e.target.checked)}
                  className="w-4 h-4 accent-emerald-600 rounded cursor-pointer"
                />
              </div>

              <div className="p-3 bg-white rounded-lg border border-slate-200 text-[11px] text-slate-600 space-y-1">
                <p className="font-bold text-slate-700 flex items-center gap-1">
                  <Sparkles size={12} className="text-amber-500" />
                  <span>آلية عمل البقشيش الكاش:</span>
                </p>
                <p>البقشيش المدفوع نقداً (كاش) يُسلّم ويوزع لحظياً للموظف دون تأثير على حسابات الشبكة الإلكترونية.</p>
              </div>
            </div>
          </div>
        </div>

        {/* Instant Commission from Drawer Setting Card */}
        <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-sm">
          <div className="flex items-center gap-2 mb-4 border-b border-slate-100 pb-3">
            <div className="w-8 h-8 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center">
              <Coins size={16} />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-800">صرف العمولة الفورية من الدرج (كاش)</h3>
              <p className="text-xs text-slate-500">خصم عمولات الخدمات المستثناة من التارجت مباشرة من كاش الدرج لحظة تنفيذ الفاتورة</p>
            </div>
          </div>

          <div className="space-y-4">
            <label className={`flex items-start gap-3 p-4 rounded-xl border cursor-pointer transition-all ${
              settings.instantCommissionFromDrawer
                ? 'bg-amber-50/70 border-amber-300 ring-2 ring-amber-500/20'
                : 'bg-slate-50 border-slate-200 hover:bg-slate-100/70'
            }`}>
              <input
                type="checkbox"
                checked={Boolean(settings.instantCommissionFromDrawer)}
                onChange={e => handleChange('instantCommissionFromDrawer', e.target.checked)}
                className="mt-1 w-4 h-4 accent-amber-600 rounded cursor-pointer"
              />
              <div>
                <span className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                  <span>تفعيل خصم وصرف العمولة الفورية من كاش (الدرج) مباشرة</span>
                </span>
                <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                  عند تفعيل هذا الخيار: عند إتمام فاتورة تحتوي على خدمة محدد لها عمولة فورية غير داخلة في تارجت الموظف (مستثناة من التارجت)، يتم خصم مبلغ العمولة فورياً من كاش الدرج، وتظهر تلقائياً في بند العمولات عند إغلاق الوردية وعند الضغط على مبيعات الوردية مع ظهورها في تقارير العمولات وسندات الصرف.
                </p>
              </div>
            </label>
          </div>
        </div>

        {/* Salon Branches & Locations - Shown ONLY for Salon Owner and Master Programmer */}
        {isOwnerOrProgrammer && (
          <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-sm">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mb-4 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-full bg-indigo-50 text-indigo-600 flex items-center justify-center">
                  <Layers size={16} />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-800">فروع الصالون والمواقع</h3>
                  <p className="text-xs text-slate-500">إدارة الفروع، تسجيل طلبات الفروع الجديدة، ومتابعة حالة التفعيل (صلاحية المالك)</p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowAddBranchModal(true)}
                className="bg-indigo-600 hover:bg-indigo-700 text-white px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
              >
                <Plus size={15} />
                <span>طلب إضافة فرع جديد</span>
              </button>
            </div>

            {/* Branches Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {salonBranches.map(branch => {
                const isPending = branch.status === 'pending_activation';
                const isActive = branch.status === 'active' || (branch.isActive && !branch.status);
                const branchCountry = branch.country || settings.country || 'المملكة العربية السعودية';
                const branchCurrency = branch.currency || settings.currency || 'SAR';
                const branchVat = branch.vatRate !== undefined ? branch.vatRate : settings.vatRate;
                const isVatOn = branch.vatEnabled !== undefined ? branch.vatEnabled : settings.vatEnabled;

                return (
                  <div 
                    key={branch.id} 
                    className={`p-4 rounded-xl border transition-all ${
                      isPending ? 'bg-amber-50/60 border-amber-200' : 'bg-slate-50/70 border-slate-200'
                    }`}
                  >
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <Building2 size={16} className={isPending ? 'text-amber-600' : 'text-indigo-600'} />
                      <span className="font-bold text-slate-800 text-sm">{branch.name}</span>
                    </div>
                    {branch.isMain && (
                      <span className="bg-emerald-100 text-emerald-800 text-[10px] font-bold px-2 py-0.5 rounded-md">
                        الفرع الرئيسي
                      </span>
                    )}
                  </div>

                  <div className="text-xs text-slate-600 space-y-1.5 mb-3">
                    <p className="flex items-center justify-between">
                      <span className="text-slate-400">الدولة والعملة:</span>
                      <span className="font-semibold text-slate-800 flex items-center gap-1">
                        <span>{branchCountry}</span>
                        <span className="bg-slate-200 text-slate-700 px-1.5 py-0.2 rounded font-mono font-bold text-[10px]">{branchCurrency}</span>
                      </span>
                    </p>
                    <p className="flex items-center justify-between">
                      <span className="text-slate-400">إعدادات الضريبة:</span>
                      <span className="font-semibold text-slate-700">
                        {isVatOn ? `مفعلة (${branchVat}%)` : 'غير مفعلة (0%)'}
                      </span>
                    </p>
                    {branch.taxNumber && (
                      <p className="flex items-center justify-between">
                        <span className="text-slate-400">الرقم الضريبي:</span>
                        <span className="font-mono text-slate-700 text-[11px]" dir="ltr">{branch.taxNumber}</span>
                      </p>
                    )}
                    <p className="flex items-center justify-between">
                      <span className="text-slate-400">كود الفرع:</span>
                      <span className="font-mono font-bold text-indigo-600">{branch.code}</span>
                    </p>
                    <p className="flex items-center justify-between">
                      <span className="text-slate-400">الهاتف:</span>
                      <span className="font-mono" dir="ltr">{branch.phone || '-'}</span>
                    </p>
                  </div>

                  <div className="border-t border-slate-200/60 pt-2 flex items-center justify-between">
                    <span className="text-[11px] text-slate-500">حالة الفرع:</span>
                    {isPending ? (
                      <span className="bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-black px-2 py-0.5 rounded-md flex items-center gap-1 animate-pulse">
                        <Clock size={10} />
                        <span>بانتظار التفعيل</span>
                      </span>
                    ) : isActive ? (
                      <span className="bg-emerald-100 text-emerald-800 border border-emerald-300 text-[10px] font-black px-2 py-0.5 rounded-md flex items-center gap-1">
                        <CheckCircle2 size={10} />
                        <span>مفعل ونشط</span>
                      </span>
                    ) : (
                      <span className="bg-rose-100 text-rose-800 border border-rose-300 text-[10px] font-black px-2 py-0.5 rounded-md">
                        موقوف
                      </span>
                    )}
                  </div>

                  {/* Storage Usage Bar & Actions */}
                  {(() => {
                    const limitMb = branch.storageLimitMb || 50;
                    const usedBytes = branch.usedStorageBytes || 0;
                    const usedMb = usedBytes / (1024 * 1024);
                    const pct = Math.min(100, Math.round((usedMb / limitMb) * 100));
                    const isFull = pct >= 100;
                    const isWarning = pct >= 80 && !isFull;
                    const barColor = isFull ? 'bg-rose-500' : isWarning ? 'bg-amber-500' : 'bg-indigo-600';

                    return (
                      <div className="mt-3 pt-2.5 border-t border-slate-200/80">
                        <div className="flex items-center justify-between text-xs mb-1.5">
                          <span className="flex items-center gap-1 text-slate-600 font-semibold text-[11px]">
                            <HardDrive size={12} className="text-indigo-500" />
                            <span>مساحة الصور السحابية:</span>
                          </span>
                          <span className="font-mono text-[11px] font-bold text-slate-700">
                            {usedMb.toFixed(2)} / {limitMb} MB
                          </span>
                        </div>

                        <div className="w-full bg-slate-200 rounded-full h-1.5 overflow-hidden">
                          <div 
                            className={`h-1.5 rounded-full transition-all duration-500 ${barColor}`} 
                            style={{ width: `${pct}%` }}
                          />
                        </div>

                        <div className="flex items-center justify-between mt-1 text-[10px]">
                          <span className={isFull ? 'text-rose-600 font-black' : isWarning ? 'text-amber-700 font-bold' : 'text-slate-500'}>
                            {isFull ? 'ممتلئ (الرفع متوقف)' : isWarning ? 'قارب على الامتلاء' : 'متاح للرفع'}
                          </span>
                          <span className="font-mono font-bold text-slate-500">{pct}%</span>
                        </div>

                        <div className="flex items-center justify-between mt-2 pt-1.5 border-t border-slate-100">
                          <span className="text-[10px] font-medium text-slate-500 flex items-center gap-1" title="السعة محددة من قبل إدارة المنظومة">
                            <Lock size={10} className="text-slate-400" />
                            <span>سعة معتمدة ({limitMb} MB)</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => handleSyncBranchStorage(branch)}
                            disabled={syncingBranchId === branch.id}
                            className="text-[10px] font-medium text-slate-500 hover:text-indigo-600 flex items-center gap-1 cursor-pointer disabled:opacity-50"
                            title="مزامنة واحتساب المساحة الفعلية من سوبابيز"
                          >
                            <RefreshCw size={10} className={syncingBranchId === branch.id ? 'animate-spin text-indigo-600' : ''} />
                            <span>{syncingBranchId === branch.id ? 'جاري الفحص...' : 'فحص الحجم'}</span>
                          </button>
                        </div>

                        {/* زر نسخ وتخصيص الخدمات لهذا الفرع */}
                        <button
                          type="button"
                          onClick={() => openCopyServicesModalForBranch(branch)}
                          className="mt-2.5 w-full py-1.5 px-3 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border border-indigo-200 transition-colors cursor-pointer"
                        >
                          <Copy size={13} />
                          <span>نسخ وتخصيص خدمات لهذا الفرع</span>
                        </button>
                      </div>
                    );
                  })()}
                </div>
              );
            })}
          </div>

          {/* Section: Storage Quota Comparison Table */}
          <div className="mt-6 pt-5 border-t border-slate-200">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
              <div>
                <h4 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                  <HardDrive size={16} className="text-indigo-600" />
                  <span>مقارنة استهلاك المساحات التخزينية السحابية بين الفروع</span>
                </h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  مقارنة سعة تخزين الصور (الخدمات، الموظفين، قبل وبعد) لكل فرع بشكل معزول في Supabase مع إيقاف رفع الصور تلقائياً عند تجاوز الحد المسموح.
                </p>
                <div className="mt-2 inline-flex items-center gap-1.5 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 px-3 py-1.5 rounded-xl font-medium">
                  <Lock size={12} className="text-amber-600 flex-shrink-0" />
                  <span>ملاحظة: السعة التخزينية المخصصة لكل فرع يتم تحديدها وترقيتها حصرياً من قِبل إدارة المنظومة (المبرمج الرئيسي) وفق باقة الصالون.</span>
                </div>
              </div>
              <button
                type="button"
                onClick={handleSyncAllBranchesStorage}
                disabled={isSyncingAll}
                className="text-xs font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 px-3 py-1.5 rounded-xl flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50 self-start sm:self-auto"
              >
                <RefreshCw size={13} className={isSyncingAll ? 'animate-spin' : ''} />
                <span>{isSyncingAll ? 'جاري مزامنة الفروع...' : 'مزامنة واحتساب سعة الكل سحابياً'}</span>
              </button>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-xl bg-white shadow-sm">
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-3">الفرع</th>
                    <th className="py-2.5 px-3">الكود</th>
                    <th className="py-2.5 px-3">المساحة المحددة</th>
                    <th className="py-2.5 px-3">المستخدم الفعلي</th>
                    <th className="py-2.5 px-3 min-w-[150px]">مؤشر الاستهلاك</th>
                    <th className="py-2.5 px-3">حالة الرفع</th>
                    <th className="py-2.5 px-3 text-center">مزامنة الحجم</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {salonBranches.map(branch => {
                    const limitMb = branch.storageLimitMb || 50;
                    const usedBytes = branch.usedStorageBytes || 0;
                    const usedMb = usedBytes / (1024 * 1024);
                    const pct = Math.min(100, Math.round((usedMb / limitMb) * 100));
                    const isFull = pct >= 100;
                    const isWarning = pct >= 80 && !isFull;

                    return (
                      <tr key={branch.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3 px-3">
                          <div className="font-bold text-slate-800 flex items-center gap-1.5">
                            <Building2 size={14} className="text-slate-400" />
                            <span>{branch.name}</span>
                            {branch.isMain && (
                              <span className="bg-emerald-100 text-emerald-800 text-[9px] font-bold px-1.5 py-0.2 rounded">رئيسي</span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-3 font-mono font-bold text-indigo-600 text-[11px]">
                          {branch.code}
                        </td>
                        <td className="py-3 px-3 font-mono font-bold text-slate-800">
                          {limitMb} MB
                        </td>
                        <td className="py-3 px-3 font-mono text-slate-700">
                          <span className="font-bold">{usedMb.toFixed(2)}</span> MB
                          <span className="text-[10px] text-slate-400 block font-normal">
                            ({(usedBytes / 1024).toFixed(0)} KB)
                          </span>
                        </td>
                        <td className="py-3 px-3">
                          <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden border border-slate-200/60">
                            <div 
                              className={`h-2 rounded-full transition-all ${
                                isFull ? 'bg-rose-500' : isWarning ? 'bg-amber-500' : 'bg-emerald-500'
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <div className="text-[10px] font-mono text-slate-500 mt-1 flex justify-between">
                            <span>{pct}%</span>
                            <span>متبقي {(Math.max(0, limitMb - usedMb)).toFixed(1)} MB</span>
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          {isFull ? (
                            <span className="bg-rose-100 text-rose-800 border border-rose-200 px-2 py-0.5 rounded-full text-[10px] font-black inline-flex items-center gap-1">
                              <AlertTriangle size={11} className="text-rose-600" />
                              <span>ممتلئ - الرفع متوقف</span>
                            </span>
                          ) : isWarning ? (
                            <span className="bg-amber-100 text-amber-800 border border-amber-200 px-2 py-0.5 rounded-full text-[10px] font-bold inline-flex items-center gap-1">
                              <AlertTriangle size={11} className="text-amber-700" />
                              <span>قارب على الامتلاء</span>
                            </span>
                          ) : (
                            <span className="bg-emerald-100 text-emerald-800 border border-emerald-200 px-2 py-0.5 rounded-full text-[10px] font-bold inline-flex items-center gap-1">
                              <CheckCircle2 size={11} className="text-emerald-700" />
                              <span>متاح للرفع</span>
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-center">
                          <button
                            type="button"
                            onClick={() => handleSyncBranchStorage(branch)}
                            disabled={syncingBranchId === branch.id}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-slate-600 hover:text-indigo-600 hover:bg-indigo-50 border border-slate-200 rounded-lg text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50"
                            title="مزامنة وحساب الحجم الحقيقي من سوبابيز"
                          >
                            <RefreshCw size={12} className={syncingBranchId === branch.id ? 'animate-spin text-indigo-600' : ''} />
                            <span>مزامنة الحجم</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
        )}

        {/* General Settings */}
        <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-sm">
          <div className="flex items-center gap-2 mb-4 border-b border-slate-100 pb-3">
            <div className="w-8 h-8 rounded-full bg-blue-50 text-secondary flex items-center justify-center">
              <Globe size={16} />
            </div>
            <h3 className="text-base font-bold text-slate-800">المنطقة والعملة</h3>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-[12px] font-bold text-slate-700 mb-1">الدولة (22 دولة عربية)</label>
              <select 
                value={settings.country}
                onChange={(e) => {
                  const selectedCountry = e.target.value;
                  const meta = getCountryMeta(selectedCountry);
                  setSettings({
                    ...settings,
                    country: selectedCountry,
                    currency: meta.currency,
                    vatRate: meta.tax,
                    vatEnabled: meta.tax > 0
                  });
                }}
                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-[13px] font-bold text-slate-800 focus:border-primary outline-none transition-colors"
              >
                {Object.keys(COUNTRY_CURRENCY_MAP).map(c => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-bold text-slate-700 mb-1">العملة الافتراضية</label>
              <select 
                value={settings.currency}
                onChange={(e) => handleChange('currency', e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-[13px] font-bold text-slate-800 focus:border-primary outline-none transition-colors"
              >
                {Array.from(new Set(Object.values(COUNTRY_CURRENCY_MAP).map(v => v.currency))).map(curr => (
                  <option key={curr} value={curr}>{curr}</option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Dashboard & Analytics Display Settings */}
        <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-sm">
          <div className="flex items-center gap-2 mb-4 border-b border-slate-100 pb-3">
            <div className="w-8 h-8 rounded-full bg-purple-50 text-purple-600 flex items-center justify-center">
              <Sparkles size={16} />
            </div>
            <h3 className="text-base font-bold text-slate-800">إعدادات لوحة التحكم والرسوم البيانية</h3>
          </div>
          <div className="space-y-4">
            <div className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-xl p-3.5">
              <div>
                <p className="text-sm font-extrabold text-slate-800">إظهار الرسوم البيانية والإحصائيات في لوحة التحكم</p>
                <p className="text-xs text-slate-500 mt-0.5">عرض مقارنات المبيعات، المصروفات، المشتريات، وأفضل الخدمات في الشاشة الرئيسية</p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input 
                  type="checkbox" 
                  className="sr-only peer"
                  checked={settings.showDashboardAnalytics !== false}
                  onChange={(e) => handleChange('showDashboardAnalytics', e.target.checked)}
                />
                <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full rtl:peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600"></div>
              </label>
            </div>

            <div className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-xl p-3.5">
              <div>
                <p className="text-sm font-extrabold text-slate-800">تفعيل شاشة تحليلات ورسومات الموظفين</p>
                <p className="text-xs text-slate-500 mt-0.5">إتاحة شاشة رسومات تفصيلية لإنتاجية ورواتب وغيابات وتأخيرات وسلف الكادر الفني</p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input 
                  type="checkbox" 
                  className="sr-only peer"
                  checked={settings.showEmployeeAnalytics !== false}
                  onChange={(e) => handleChange('showEmployeeAnalytics', e.target.checked)}
                />
                <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full rtl:peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600"></div>
              </label>
            </div>

          </div>
        </div>

        {/* ========================================================================= */}
        {/* TAB 1 - AI ASSISTANT SETTINGS (إعدادات المساعد الذكي للإدارة وسوبابيز) */}
        {/* ========================================================================= */}
        <div className="bg-white rounded-2xl p-5 sm:p-6 border border-slate-200/90 shadow-sm relative overflow-hidden">
          {/* Subtle background glow */}
          <div className="absolute top-0 left-0 w-72 h-72 bg-gradient-to-br from-indigo-500/5 via-purple-500/5 to-transparent rounded-full blur-2xl pointer-events-none" />

          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4 mb-5 relative">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-gradient-to-tr from-indigo-600 via-indigo-700 to-purple-600 text-white flex items-center justify-center shadow-md shadow-indigo-200">
                <Bot size={22} className="animate-pulse" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base sm:text-lg font-black text-slate-900">المساعد الذكي للصالون (AI Manager Assistant)</h3>
                  <span className="text-[10px] bg-gradient-to-r from-indigo-50 to-purple-50 text-indigo-700 border border-indigo-200/60 font-black px-2.5 py-0.5 rounded-full">
                    ذكاء اصطناعي متقدم
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  تحويل استفساراتك اليومية لتقارير وإحصائيات ومؤشرات أداء دقيقة وفورية لصالح صالونك
                </p>
              </div>
            </div>

            {/* Enable/Disable Toggle */}
            <div className="flex items-center gap-3 bg-slate-50 border border-slate-200/80 px-4 py-2 rounded-2xl self-start sm:self-auto">
              <span className="text-xs font-bold text-slate-700">حالة التفعيل:</span>
              <label className="relative inline-flex items-center cursor-pointer">
                <input 
                  type="checkbox" 
                  className="sr-only peer"
                  checked={Boolean(settings.aiAssistantEnabled)}
                  onChange={(e) => {
                    const enabled = e.target.checked;
                    handleChange('aiAssistantEnabled', enabled);
                    if (!settings.aiModel) {
                      handleChange('aiModel', DEFAULT_AI_MODEL);
                    }
                  }}
                />
                <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full rtl:peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600"></div>
              </label>
              <span className={`text-xs font-black px-2 py-0.5 rounded-md ${
                settings.aiAssistantEnabled 
                  ? 'bg-emerald-100 text-emerald-800 border border-emerald-200' 
                  : 'bg-slate-200 text-slate-600'
              }`}>
                {settings.aiAssistantEnabled ? 'مفعل' : 'معطل'}
              </span>
            </div>
          </div>

          {/* Model Selection & Configuration */}
          <div className="space-y-5 relative">
            {/* Model Selector */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                  <Sparkles size={14} className="text-indigo-600" />
                  <span>نموذج الذكاء الاصطناعي (AI Model):</span>
                </label>
                <span className="text-[11px] text-slate-400 font-bold">
                  (Google Gemini هو النموذج الافتراضي الموصى به لسرعته الفائقة)
                </span>
              </div>

              <select
                value={settings.aiModel || DEFAULT_AI_MODEL}
                onChange={(e) => {
                  const selectedId = e.target.value;
                  const opt = POPULAR_AI_MODELS.find(m => m.id === selectedId);
                  handleChange('aiModel', selectedId);
                  if (opt) {
                    handleChange('aiProvider', opt.provider);
                  }
                  setTestAiResult(null);
                }}
                className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white transition-all cursor-pointer"
              >
                <optgroup label="⭐ نماذج Google Gemini (الافتراضية - اتصال مباشر وسريع)">
                  {POPULAR_AI_MODELS.filter(m => m.provider === 'gemini').map(m => (
                    <option key={m.id} value={m.id}>
                      {m.name} - [{m.badge}]
                    </option>
                  ))}
                </optgroup>
                <optgroup label="🌐 نماذج عالمية إضافية (عبر OpenRouter)">
                  {POPULAR_AI_MODELS.filter(m => m.provider === 'openrouter').map(m => (
                    <option key={m.id} value={m.id}>
                      {m.name} - [{m.badge}]
                    </option>
                  ))}
                </optgroup>
              </select>

              {/* Selected Model Description Pill */}
              {(() => {
                const currentModelId = settings.aiModel || DEFAULT_AI_MODEL;
                const modelMeta = POPULAR_AI_MODELS.find(m => m.id === currentModelId) || POPULAR_AI_MODELS[0];
                return (
                  <div className="mt-2 p-2.5 bg-indigo-50/70 border border-indigo-100 rounded-xl flex items-center justify-between text-xs text-indigo-950">
                    <span className="font-medium text-[11px] leading-relaxed">
                      💡 <strong>وصف الموديل:</strong> {modelMeta.description}
                    </span>
                    <span className="shrink-0 text-[10px] bg-white border border-indigo-200 px-2 py-0.5 rounded-md font-mono font-bold text-indigo-700">
                      {modelMeta.id}
                    </span>
                  </div>
                );
              })()}
            </div>

            {/* API Key Input */}
            {(() => {
              const currentModelId = settings.aiModel || DEFAULT_AI_MODEL;
              const isGemini = !currentModelId.includes('/');

              return (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                  {/* Key Field */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                        <Key size={13} className="text-amber-500" />
                        <span>{isGemini ? 'مفتاح Google Gemini API Key:' : 'مفتاح OpenRouter API Key:'}</span>
                      </label>
                      <a 
                        href={isGemini ? 'https://aistudio.google.com/app/apikey' : 'https://openrouter.ai/keys'}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[11px] text-indigo-600 hover:text-indigo-800 font-bold flex items-center gap-1 hover:underline"
                      >
                        <span>{isGemini ? 'احصل على مفتاح Gemini مجاناً' : 'احصل على مفتاح OpenRouter'}</span>
                        <ExternalLink size={11} />
                      </a>
                    </div>

                    <div className="relative">
                      <input
                        type={showAiKey ? 'text' : 'password'}
                        value={isGemini ? (settings.aiApiKey || '') : (settings.openrouterApiKey || settings.aiApiKey || '')}
                        onChange={(e) => {
                          const val = e.target.value.trim();
                          if (isGemini) {
                            handleChange('aiApiKey', val);
                          } else {
                            handleChange('openrouterApiKey', val);
                            handleChange('aiApiKey', val);
                          }
                          setTestAiResult(null);
                        }}
                        placeholder={isGemini ? 'AIzaSy...' : 'sk-or-v1-...'}
                        className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-xs font-mono text-slate-800 pl-10 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white transition-all"
                        dir="ltr"
                      />
                      <button
                        type="button"
                        onClick={() => setShowAiKey(!showAiKey)}
                        className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                        title={showAiKey ? 'إخفاء' : 'إظهار'}
                      >
                        {showAiKey ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                  </div>

                  {/* Actions & Connection Test */}
                  <div className="flex flex-col justify-end gap-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isTestingAi}
                        onClick={async () => {
                          const currentModel = settings.aiModel || DEFAULT_AI_MODEL;
                          const key = isGemini 
                            ? (settings.aiApiKey || '') 
                            : (settings.openrouterApiKey || settings.aiApiKey || '');
                          if (!key) {
                            alert('الرجاء إدخال مفتاح API أولاً');
                            return;
                          }
                          setIsTestingAi(true);
                          setTestAiResult(null);
                          try {
                            const res = await testAiConnection({ apiKey: key, model: currentModel });
                            setTestAiResult(res);
                            if (res.success) {
                              const activeModel = res.activeModel || currentModel;
                              if (res.activeModel && res.activeModel !== currentModel) {
                                handleChange('aiModel', res.activeModel);
                              }
                              saveAiCredentials(key, activeModel);
                            }
                          } catch (err: any) {
                            setTestAiResult({ success: false, error: err?.message || 'فشل الاتصال' });
                          } finally {
                            setIsTestingAi(false);
                          }
                        }}
                        className="flex-1 bg-gradient-to-r from-indigo-600 to-indigo-700 hover:from-indigo-700 hover:to-indigo-800 text-white font-bold px-4 py-2.5 rounded-xl text-xs flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer disabled:opacity-50"
                      >
                        {isTestingAi ? (
                          <>
                            <RefreshCw size={14} className="animate-spin text-white" />
                            <span>جاري اختبار الاتصال...</span>
                          </>
                        ) : (
                          <>
                            <Zap size={14} className="text-amber-300" />
                            <span>اختبار الاتصال بالذكاء الاصطناعي</span>
                          </>
                        )}
                      </button>

                      {onNavigateScreen && (
                        <button
                          type="button"
                          onClick={() => onNavigateScreen('manager_ai_chat')}
                          className="bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold px-3.5 py-2.5 rounded-xl text-xs flex items-center gap-1.5 transition-all cursor-pointer"
                          title="فتح شاشة المحادثة الكاملة"
                        >
                          <Bot size={15} className="text-indigo-600" />
                          <span>فتح الشاشة</span>
                        </button>
                      )}
                    </div>

                    {/* Test Result Message */}
                    {testAiResult && (
                      <div className={`p-2.5 rounded-xl text-xs flex items-center gap-2 ${
                        testAiResult.success 
                          ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' 
                          : 'bg-rose-50 text-rose-800 border border-rose-200'
                      }`}>
                        {testAiResult.success ? (
                          <>
                            <CheckCircle2 size={15} className="text-emerald-600 shrink-0" />
                            <span className="font-bold">
                              تم التحقق بنجاح! تم الاتصال بنموذج ({testAiResult.activeModel || settings.aiModel}) بسرعة ({testAiResult.latencyMs} ms). النموذج جاهز للعمل.
                            </span>
                          </>
                        ) : (
                          <>
                            <AlertCircle size={15} className="text-rose-600 shrink-0" />
                            <span className="font-bold">{testAiResult.error}</span>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}
          </div>
        </div>


          </div>
        )}

        {/* TAB 2: Bookings & Deposit */}
        {activeTab === 'bookings' && (
          <div className="space-y-5 animate-in fade-in duration-200">
        {/* SaaS Online Booking Link & Direct QR Code Card */}

        <div className="bg-gradient-to-br from-slate-900 via-slate-900 to-indigo-950 text-white rounded-3xl p-6 border border-slate-800 shadow-xl relative overflow-hidden">
          <div className="absolute top-0 right-0 w-48 h-48 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none"></div>

          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-slate-800 pb-4 mb-5">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-gradient-to-tr from-emerald-600 to-teal-500 flex items-center justify-center text-white font-black shadow-lg shadow-emerald-600/30">
                <QrCode size={22} />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-black text-white">رابط ورمز QR بوابة حجز الصالون الأونلاين (SaaS)</h3>
                  <span className="bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[10px] font-black px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                    <Lock size={10} />
                    <span>مخصص ومحمي</span>
                  </span>
                </div>
                <p className="text-xs text-slate-400 mt-0.5">
                  رابط مخصص يحتوي على كود الصالون الرئيسي لتسجيل وتوجيه العملاء مباشرة دون خلط مع صالونات أخرى
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handlePrintSalonQr}
              className="bg-emerald-600 hover:bg-emerald-500 text-slate-950 font-black px-4 py-2 rounded-xl text-xs flex items-center gap-1.5 shadow-lg shadow-emerald-600/20 cursor-pointer transition-all active:scale-95"
            >
              <QrCode size={15} />
              <span>طباعة ملصق الباركود للمحل</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-center">
            {/* Left/Center Details */}
            <div className="md:col-span-2 space-y-4">
              {/* Salon Code Config */}
              <div className="bg-slate-950/70 p-4 rounded-2xl border border-slate-800 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                    <Key size={14} className="text-amber-400" />
                    <span>كود الصالون المميز (Salon Code / Token):</span>
                  </label>
                  <button
                    type="button"
                    onClick={generateNewSalonCode}
                    className="text-[11px] text-indigo-400 hover:text-indigo-300 font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw size={12} />
                    <span>توليد كود عشوائي جديد</span>
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={salonCode}
                    onChange={(e) => handleChange('salonCode', e.target.value.toLowerCase().replace(/[^a-z0-9]/g, ''))}
                    placeholder="10a5n"
                    className="bg-slate-900 border border-slate-700 text-emerald-400 font-mono font-black text-base rounded-xl px-4 py-2.5 outline-none focus:border-emerald-500 tracking-wider flex-1"
                    dir="ltr"
                  />
                  <span className="text-xs text-slate-400 font-medium">كود فريد للـ SaaS</span>
                </div>
              </div>

              {/* Direct Link Box */}
              <div className="bg-slate-950/70 p-4 rounded-2xl border border-slate-800 space-y-2">
                <label className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                  <Globe size={14} className="text-emerald-400" />
                  <span>الرابط المباشر للعميل للحجز والتسجيل التلقائي:</span>
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={salonBookingUrl}
                    className="bg-slate-900 border border-slate-700 text-slate-200 font-mono text-xs rounded-xl px-3.5 py-2.5 outline-none w-full select-all"
                    dir="ltr"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(salonBookingUrl);
                      setCopiedBookingLink(true);
                      setTimeout(() => setCopiedBookingLink(false), 3000);
                    }}
                    className={`px-4 py-2.5 rounded-xl text-xs font-black shrink-0 flex items-center gap-1.5 transition-all cursor-pointer ${
                      copiedBookingLink 
                        ? 'bg-emerald-600 text-white shadow-md' 
                        : 'bg-slate-800 hover:bg-slate-700 text-white border border-slate-700'
                    }`}
                  >
                    {copiedBookingLink ? (
                      <>
                        <Check size={14} />
                        <span>تم النسخ!</span>
                      </>
                    ) : (
                      <>
                        <Copy size={12} />
                        <span>نسخ الرابط</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <a
                    href={`https://wa.me/?text=${encodeURIComponent(`رابط حجز المواعيد الأونلاين في ${settings.salonName || 'صالون العناية'}:\n${salonBookingUrl}\nكود الصالون: ${salonCode}`)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs font-bold text-emerald-400 hover:text-emerald-300 flex items-center gap-1"
                  >
                    <Send size={13} className="rotate-180" />
                    <span>مشاركة عبر الواتساب للعملاء</span>
                  </a>
                  <span className="text-slate-600">•</span>
                  <a
                    href={salonBookingUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs font-bold text-indigo-400 hover:text-indigo-300 flex items-center gap-1"
                  >
                    <span>فتح ومعاينة صفحة الحجز</span>
                    <ExternalLink size={12} />
                  </a>
                </div>
              </div>
            </div>

            {/* Right QR Code Box */}
            <div className="bg-slate-950 p-4 rounded-3xl border border-slate-800 text-center flex flex-col items-center justify-center space-y-3">
              <div className="bg-white p-3 rounded-2xl shadow-lg ring-4 ring-emerald-500/20 inline-block">
                <img
                  src={qrImageUrl}
                  alt="Booking QR Code"
                  className="w-36 h-36 object-contain"
                />
              </div>

              <div>
                <p className="text-xs font-black text-white">{settings.salonName || 'صالونك'}</p>
                <p className="text-[10px] text-emerald-400 font-mono font-bold mt-0.5">كود: {salonCode}</p>
              </div>

              <div className="flex gap-2 w-full">
                <a
                  href={qrImageUrl}
                  download={`SmartCut_QR_${salonCode}.png`}
                  target="_blank"
                  rel="noreferrer"
                  className="flex-1 bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 text-[11px] font-bold py-2 rounded-xl text-center"
                >
                  <span>تحميل PNG</span>
                </a>
                <button
                  type="button"
                  onClick={handlePrintSalonQr}
                  className="flex-1 bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/40 text-[11px] font-bold py-2 rounded-xl cursor-pointer"
                >
                  <span>طباعة</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* سياسة وشروط الحجوزات واسترجاع العربون */}
        <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm space-y-6">
          <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
            <div className="w-10 h-10 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold">
              <CalendarCheck size={20} />
            </div>
            <div>
              <h3 className="text-base font-black text-slate-900">شروط إيصال الحجز وسياسة استرجاع العربون</h3>
              <p className="text-xs text-slate-500">تخصيص الشروط المطبوعة أسفل إيصال الحجز وتحديد مهلة استرجاع العربون للصالون</p>
            </div>
          </div>
          {/* ملاحظات وتنبيهات إيصال الحجز (تخصيص لكل صالون) */}
          <div className="mt-4 pt-4 border-t border-slate-100">
            <label className="block text-[12px] font-bold text-slate-700 mb-1 flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <Calendar size={14} className="text-indigo-600" />
                <span>ملاحظات وشروط إيصال الحجز (تظهر في أسفل إيصال الحجز)</span>
              </span>
              <span className="text-[11px] text-indigo-600 font-bold bg-indigo-50 px-2 py-0.5 rounded-full border border-indigo-200">
                مخصصة لكل صالون
              </span>
            </label>
            <textarea
              rows={3}
              value={settings.bookingNotes || ''}
              onChange={(e) => handleChange('bookingNotes', e.target.value)}
              placeholder="اكتب هنا الشروط أو الملاحظات التي تود ظهورها أسفل إيصال الحجز (مثال: يرجى الحضور قبل الموعد بـ 10 دقائق... في حال التأخر أكثر من 15 دقيقة يتم إلغاء الحجز تلقائياً... العربون غير قابل للاسترداد في حال عدم الحضور)."
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-[13px] focus:border-primary outline-none resize-y transition-colors"
            />
            <p className="text-[11px] text-slate-400 mt-1">تُكتب هنا أي شروط أو تعليمات خاصة بالصالون لتظهر مطبوعة أسفل إيصال الحجز للعملاء وتختلف من صالون إلى صالون.</p>
          </div>

          {/* سياسة استرجاع عربون الحجز (Deposit Refund Policy) */}
          <div className="mt-4 pt-4 border-t border-slate-100">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2">
              <label className="block text-[12px] font-bold text-slate-800 flex items-center gap-1.5">
                <Clock size={15} className="text-amber-500" />
                <span>مهلة استرجاع عربون الحجز (بالأيام - Deposit Refund Policy):</span>
              </label>
              <div className="flex items-center gap-1.5">
                {Number(settings.depositRefundAllowedDays ?? settings.deposit_refund_allowed_days ?? 0) === 0 ? (
                  <span className="text-[11px] font-black bg-rose-50 text-rose-700 px-2.5 py-0.5 rounded-full border border-rose-200 inline-flex items-center gap-1">
                    <AlertTriangle size={11} className="text-rose-600" />
                    <span>غير مسموح بالاسترجاع نهائياً (No Refund Policy)</span>
                  </span>
                ) : (
                  <span className="text-[11px] font-black bg-emerald-50 text-emerald-700 px-2.5 py-0.5 rounded-full border border-emerald-200 inline-flex items-center gap-1">
                    <CheckCircle2 size={11} className="text-emerald-700" />
                    <span>مسموح بالاسترجاع خلال {settings.depositRefundAllowedDays ?? settings.deposit_refund_allowed_days} يوم من وقت الإنشاء</span>
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-3">
              <div className="w-36">
                <input
                  type="number"
                  min="0"
                  max="365"
                  step="1"
                  value={settings.depositRefundAllowedDays ?? settings.deposit_refund_allowed_days ?? 0}
                  onChange={(e) => {
                    const val = Math.max(0, parseInt(e.target.value) || 0);
                    handleChange('depositRefundAllowedDays', val);
                    handleChange('deposit_refund_allowed_days', val);
                  }}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm font-mono font-bold text-slate-800 text-center focus:border-primary outline-none transition-colors"
                />
              </div>
              <span className="text-xs font-bold text-slate-500">يوم / أيام</span>
            </div>

            <p className="text-[11px] text-slate-500 mt-2 leading-relaxed">
              • يحدد هذا الحقل عدد الأيام المسموح خلالها للعميل باسترجاع العربون محسوبة بدقة من تاريخ ووقت إنشاء الحجز الفعلي (<code className="font-mono text-indigo-600 bg-indigo-50 px-1 rounded">created_at</code>).<br />
              • عند ضبط القيمة على <strong className="text-slate-800">0</strong>: يعتبر النظام العربون غير قابل للاسترداد نهائياً، وعند إلغاء الحجز لا يتم إنشاء أي حركة استرجاع مالية.<br />
              • عند ضبط قيمة أكبر من صفر (مثلاً <strong className="text-slate-800">3</strong> أو <strong className="text-slate-800">14</strong> يوم): يُسمح بإرجاع العربون وإدراجه تلقائياً كمصروف في بند &quot;مسترجع حجوزات&quot; على الوردية الحالية طالما تم الإلغاء ضمن المهلة المحددة: <span className="font-mono text-slate-700 font-bold">(تاريخ ووقت الإنشاء + X يوم)</span>.
            </p>
          </div>
        </div>
          </div>
        )}

        {/* TAB 3: Invoicing, Printing & Taxes */}
        {activeTab === 'invoicing' && (
          <div className="space-y-5 animate-in fade-in duration-200">
        {/* Printer Setup */}
        <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-sm">
          <div className="flex items-center gap-2 mb-4 border-b border-slate-100 pb-3">
            <div className="w-8 h-8 rounded-full bg-slate-100 text-slate-700 flex items-center justify-center">
              <Receipt size={16} />
            </div>
            <h3 className="text-base font-bold text-slate-800">إعدادات طباعة الفواتير والإيصالات</h3>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-[12px] font-bold text-slate-700 mb-1">مقاس ورق الفاتورة</label>
              <select
                value={settings.paperSize || '80mm'}
                onChange={(e) => handleChange('paperSize', e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-[13px] focus:border-primary outline-none transition-colors font-semibold"
              >
                <option value="80mm">إيصال حراري 80 مم (Thermal 80mm - القياسي)</option>
                <option value="58mm">إيصال حراري 58 مم (Thermal 58mm)</option>
                <option value="a4">صفحة قياسية A4</option>
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-bold text-slate-700 mb-1">لغة الفاتورة وإيصال الحجز</label>
              <select
                value={settings.invoiceLanguage || 'ar'}
                onChange={(e) => handleChange('invoiceLanguage', e.target.value as 'ar' | 'en')}
                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-[13px] focus:border-primary outline-none transition-colors font-semibold"
              >
                <option value="ar">العربية (الافتراضي - RTL)</option>
                <option value="en">English (إنجليزي بالكامل - LTR)</option>
              </select>
              <p className="text-[10px] text-slate-500 mt-1">تُطبق على فاتورة العميل، إيصال الحجز، تذكرة الدور، ورسالة واتساب (مع زر تبديل سريع عند الطباعة)</p>
            </div>
            <div>
              <label className="block text-[12px] font-bold text-slate-700 mb-1">اسم الطابعة المعرفة</label>
              <input 
                type="text" 
                value={settings.printerName}
                onChange={(e) => handleChange('printerName', e.target.value)}
                placeholder="مثال: Xprinter-80C"
                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-[13px] focus:border-primary outline-none transition-colors"
                dir="ltr"
              />
            </div>
            <div className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-lg px-4 py-2">
              <div>
                <p className="text-[13px] font-bold text-slate-800">طباعة تلقائية</p>
                <p className="text-[11px] text-slate-500">طباعة الفاتورة فوراً بعد الدفع</p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input 
                  type="checkbox" 
                  className="sr-only peer"
                  checked={settings.printAutomatically}
                  onChange={(e) => handleChange('printAutomatically', e.target.checked)}
                />
                <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full rtl:peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-primary"></div>
              </label>
            </div>
            <div className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-lg px-4 py-2">
              <div>
                <p className="text-[13px] font-bold text-slate-800">إظهار اسم الفني في فاتورة العميل</p>
                <p className="text-[11px] text-slate-500">عرض اسم الموظف المنفذ أسفل كل خدمة بالفاتورة</p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input 
                  type="checkbox" 
                  className="sr-only peer"
                  checked={Boolean(settings.showTechnicianOnInvoice)}
                  onChange={(e) => handleChange('showTechnicianOnInvoice', e.target.checked)}
                />
                <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full rtl:peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-primary"></div>
              </label>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-3">
            <div>
              <label className="block text-[12px] font-bold text-slate-700 mb-1">الترويسة العلوية للفاتورة</label>
              <input
                type="text"
                value={settings.receiptHeaderNote || ''}
                onChange={(e) => handleChange('receiptHeaderNote', e.target.value)}
                placeholder="أهلاً بكم في صالونكم المميز"
                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-[13px] focus:border-primary outline-none"
              />
            </div>
            <div>
              <label className="block text-[12px] font-bold text-slate-700 mb-1">التذييل السفلي للفاتورة</label>
              <input
                type="text"
                value={settings.receiptFooterNote || ''}
                onChange={(e) => handleChange('receiptFooterNote', e.target.value)}
                placeholder="شكراً لزيارتكم ونسعد بخدمتكم دائماً"
                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-[13px] focus:border-primary outline-none"
              />
            </div>
          </div>
        </div>
        {/* Network & Kiosk Thermal Printer Setup */}
        <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-amber-500/10 text-amber-600 flex items-center justify-center font-bold">
                <Printer size={22} />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                  <span>طابعة تذاكر الانتظار والكيوسك بالشبكة (Network Thermal Printer)</span>
                  <span className="text-[10px] bg-cyan-100 text-cyan-800 font-mono px-2 py-0.5 rounded-full font-bold">
                    Direct IP / LAN
                  </span>
                </h3>
                <p className="text-xs text-slate-500">
                  تحديد عنوان IP الخاص بالطابعة أو كمبيوتر الاستقبال المتصل بالطابعة لطباعة تذاكر التابلت صامتاً وفورياً دون شاشات إضافية
                </p>
              </div>
            </div>
            <div className="hidden sm:flex items-center gap-1.5 text-xs font-bold text-amber-600 bg-amber-50 border border-amber-200 px-3 py-1 rounded-xl">
              <Wifi size={14} />
              <span>طباعة صامتة عبر Wi-Fi</span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {/* IP Address */}
            <div className="space-y-1">
              <label className="block text-xs font-bold text-slate-700">
                عنوان IP الطابعة / الجهاز المتصل بالطابعة:
              </label>
              <input
                type="text"
                value={settings.thermalPrinterIp || ''}
                onChange={(e) => handleChange('thermalPrinterIp', e.target.value)}
                placeholder="مثال: 192.168.1.50"
                dir="ltr"
                className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2.5 text-xs font-mono font-bold text-slate-900 focus:border-amber-500 outline-none"
              />
              <p className="text-[10px] text-slate-400">
                عنوان IP الخاص بجهاز الاستقبال المتصل بالطابعة أو طابعة الشبكة
              </p>
            </div>

            {/* Port */}
            <div className="space-y-1">
              <label className="block text-xs font-bold text-slate-700">
                رقم المنفذ (Port):
              </label>
              <input
                type="number"
                value={settings.thermalPrinterPort || 8080}
                onChange={(e) => handleChange('thermalPrinterPort', Number(e.target.value) || 8080)}
                placeholder="8080 أو 9100"
                dir="ltr"
                className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2.5 text-xs font-mono font-bold text-slate-900 focus:border-amber-500 outline-none"
              />
              <p className="text-[10px] text-slate-400">
                افتراضي لخادم الطباعة: 8080 | لطابعات الشبكة المباشرة: 9100
              </p>
            </div>

            {/* Endpoint Path */}
            <div className="space-y-1">
              <label className="block text-xs font-bold text-slate-700">
                مسار أمر الطباعة (Endpoint):
              </label>
              <input
                type="text"
                value={settings.kioskPrinterEndpoint || '/print'}
                onChange={(e) => handleChange('kioskPrinterEndpoint', e.target.value)}
                placeholder="/print"
                dir="ltr"
                className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2.5 text-xs font-mono font-bold text-slate-900 focus:border-amber-500 outline-none"
              />
              <p className="text-[10px] text-slate-400">
                المسار البرمجي المخصص (افتراضي: /print)
              </p>
            </div>
          </div>

          {/* Station Auto-Print Option */}
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <Laptop size={16} className="text-slate-700" />
                <h4 className="text-xs font-bold text-slate-900">
                  اعتماد هذا الجهاز الحالي كمحطة طباعة تلقائية لتذاكر الكيوسك (Reception Print Station)
                </h4>
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                إذا كان هذا الكمبيوتر هو المتصل بطابعة الفواتير (USB)، قم بتفعيل هذا الخيار ليقوم النظام بطباعة أي تذكرة تصدر من التابلت فورياً وبشكل صامت.
              </p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer shrink-0">
              <input 
                type="checkbox" 
                className="sr-only peer"
                checked={!!settings.isReceptionPrinterStation}
                onChange={(e) => {
                  handleChange('isReceptionPrinterStation', e.target.checked);
                  localStorage.setItem('smartcut_is_printer_station', e.target.checked ? 'true' : 'false');
                }}
              />
              <div className="w-11 h-6 bg-slate-300 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full rtl:peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-amber-500"></div>
            </label>
          </div>

          {/* Test & Status Bar */}
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleTestNetworkPrinter}
                disabled={printerTestStatus?.loading}
                className="px-4 py-2 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-bold flex items-center gap-2 transition-all shadow-sm cursor-pointer disabled:opacity-50"
              >
                <Printer size={15} />
                <span>{printerTestStatus?.loading ? 'جاري الفحص...' : 'طباعة تجريبية واختبار الاتصال'}</span>
              </button>

              {printerTestStatus && !printerTestStatus.loading && (
                <span className={`text-xs font-bold px-3 py-1.5 rounded-xl flex items-center gap-1.5 ${
                  printerTestStatus.success ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-rose-50 text-rose-700 border border-rose-200'
                }`}>
                  {printerTestStatus.success ? <CheckCircle2 size={14} /> : <AlertTriangle size={14} />}
                  <span>{printerTestStatus.message}</span>
                </span>
              )}
            </div>

            <div className="text-[11px] text-slate-500 bg-slate-100 px-3 py-1.5 rounded-xl flex items-center gap-1">
              <Sparkles size={12} className="text-amber-500 shrink-0" />
              <span>يمكنك تشغيل خادم الطباعة الخفيف على كمبيوتر الاستقبال عبر تشغيل ملف: <code className="text-amber-700 font-bold font-mono">scripts/start_printer_server.bat</code></span>
            </div>
          </div>
        </div>

        {/* إلزام تسجيل موظف في الفاتورة في نقطة البيع */}
        <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-sm">
          <div className="flex items-center gap-2 mb-4 border-b border-slate-100 pb-3">
            <div className="w-8 h-8 rounded-full bg-indigo-50 text-indigo-700 flex items-center justify-center">
              <UserCheck size={16} />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-800">قواعد تسجيل الخدمات في نقطة البيع (POS)</h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                التحكم في شروط إتمام وسداد الفاتورة وتعيين الموظفين المنفذين
              </p>
            </div>
          </div>
          <div className="flex items-center justify-between p-3.5 bg-slate-50 rounded-xl border border-slate-200">
            <div>
              <p className="font-bold text-[13px] text-slate-800">إلزام تسجيل موظف في الفاتورة في نقطة البيع</p>
              <p className="text-[11px] text-slate-500 mt-1 max-w-xl leading-relaxed">
                عند التفعيل، لن يتم تفعيل زر السداد في نقطة البيع (POS) إلا بعد تعبئة وتحديد الموظف المنفذ لجميع الخدمات المضافة في الفاتورة لضمان دقة احتساب العمولات ونسب التارجت.
              </p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer shrink-0 mr-4">
              <input 
                type="checkbox" 
                className="sr-only peer"
                checked={Boolean(settings.requireEmployeeForServices)}
                onChange={(e) => handleChange('requireEmployeeForServices', e.target.checked)}
              />
              <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full rtl:peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-primary"></div>
            </label>
          </div>
        </div>

        {/* Dual Pricing for Citizen / Foreigner */}
        <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-sm">
          <div className="flex items-center gap-2 mb-4 border-b border-slate-100 pb-3">
            <div className="w-8 h-8 rounded-full bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <Globe size={16} />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-800">الأسعار المتعددة للخدمات (سعر 1، سعر 2، سعر 3)</h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                تفعيل العمل بمستويات تسعير متعددة لنفس الخدمة (سعر 1 الافتراضي، سعر 2، سعر 3) مع إمكانية التبديل بينها براديو بوتون في نقطة البيع
              </p>
            </div>
          </div>
          <div className="flex items-center justify-between p-3 bg-slate-50 rounded-lg border border-slate-100">
            <div>
              <p className="font-bold text-[13px] text-slate-800">تفعيل العمل بالأسعار الأخرى (سعر 2 وسعر 3)</p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                عند التفعيل، يمكنك تحديد سعر ثانٍ وثالث لكل خدمة، وسيظهر خيار راديو بوتون (1، 2، 3) في نقطة البيع للتبديل الفوري بين الأسعار.
              </p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer shrink-0">
              <input 
                type="checkbox" 
                className="sr-only peer"
                checked={Boolean(settings.enableMultiPricing ?? settings.enableDualPricing)}
                onChange={(e) => { handleChange('enableMultiPricing', e.target.checked); handleChange('enableDualPricing', e.target.checked); }}
              />
              <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full rtl:peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-primary"></div>
            </label>
          </div>
        </div>

        {/* VAT Settings */}
        <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-sm">
          <div className="flex items-center gap-2 mb-4 border-b border-slate-100 pb-3">
            <div className="w-8 h-8 rounded-full bg-emerald-50 text-primary flex items-center justify-center">
              <Receipt size={16} />
            </div>
            <h3 className="text-base font-bold text-slate-800">ضريبة القيمة المضافة (VAT)</h3>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
            <div className="flex items-center justify-between p-3 bg-slate-50 rounded-lg border border-slate-100">
              <div>
                <p className="font-bold text-[13px] text-slate-800">تفعيل الضريبة</p>
                <p className="text-[11px] text-slate-500 mt-0.5">تطبيق الضريبة على جميع الفواتير</p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input 
                  type="checkbox" 
                  className="sr-only peer"
                  checked={settings.vatEnabled}
                  onChange={(e) => handleChange('vatEnabled', e.target.checked)}
                />
                <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full rtl:peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-primary"></div>
              </label>
            </div>
            
            {settings.vatEnabled && (
              <div>
                <label className="block text-[12px] font-bold text-slate-700 mb-1">نسبة الضريبة (%)</label>
                <input 
                  type="number"
                  value={settings.vatRate}
                  onChange={(e) => handleChange('vatRate', Number(e.target.value))}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-[13px] focus:border-primary outline-none transition-colors"
                />
              </div>
            )}
          </div>
        </div>

        {/* ZATCA SAUDI ARABIA PHASE 2 INTEGRATION - SHOWN ONLY FOR SAUDI ARABIA */}
        {isSaudi && (
          <div className="bg-white rounded-2xl p-5 border border-emerald-200 shadow-sm relative overflow-hidden">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mb-4 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center font-black shadow-md shadow-emerald-600/20">
                  <Landmark size={20} />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                    <span>الربط مع هيئة الزكاة والضريبة والجمارك ZATCA (السعودية)</span>
                    <span className="bg-emerald-100 text-emerald-800 text-[10px] px-2 py-0.5 rounded-full font-bold">المرحلة الثانية (فاتورة)</span>
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    إصدار الفواتير الضريبية وتوليد رمز الاستجابة السريع (Phase 2 TLV QR) والتوقيع الرقمي (ECDSA) والربط مع البيئة التجريبية والإنتاجية
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <span className={`text-[11px] font-black px-2.5 py-1 rounded-full border ${zatcaConfig.isOnboarded ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-amber-50 text-amber-800 border-amber-200'}`}>
                  {zatcaConfig.isOnboarded ? 'جاهز للربط الحي' : 'بانتظار التهيئة (Onboarding)'}
                </span>

                <label className="relative inline-flex items-center cursor-pointer">
                  <input 
                    type="checkbox" 
                    className="sr-only peer"
                    checked={zatcaConfig.enabled}
                    onChange={(e) => updateZatca('enabled', e.target.checked)}
                  />
                  <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full rtl:peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-emerald-600"></div>
                </label>
              </div>
            </div>

            {zatcaConfig.enabled && (
              <div className="space-y-4">
                {/* Environment & Basic Tax IDs */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">بيئة العمل (Environment)</label>
                    <select
                      value={zatcaConfig.environment}
                      onChange={e => updateZatca('environment', e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold focus:border-emerald-600 outline-none"
                    >
                      <option value="sandbox">بيئة المطورين التجريبية (Sandbox)</option>
                      <option value="simulation">بيئة المحاكاة والاختبار (Simulation)</option>
                      <option value="production">البيئة الحقيقية المباشرة (Production)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">الرقم الضريبي للمنشأة (15 رقماً)</label>
                    <input
                      type="text"
                      value={zatcaConfig.vatNumber}
                      onChange={e => updateZatca('vatNumber', e.target.value)}
                      placeholder="300000000000003"
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-bold focus:border-emerald-600 outline-none"
                      dir="ltr"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">كود وحدة الحل الإلكتروني (EGS Serial)</label>
                    <input
                      type="text"
                      value={zatcaConfig.egsSerialNumber}
                      onChange={e => updateZatca('egsSerialNumber', e.target.value)}
                      placeholder="EGS-POS-MAIN-01"
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-bold focus:border-emerald-600 outline-none"
                      dir="ltr"
                    />
                  </div>
                </div>

                {/* National Address for Tax Invoice */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 p-3.5 rounded-2xl border border-slate-200">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">المدينة</label>
                    <input
                      type="text"
                      value={zatcaConfig.cityName}
                      onChange={e => updateZatca('cityName', e.target.value)}
                      placeholder="الرياض"
                      className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">اسم الشارع</label>
                    <input
                      type="text"
                      value={zatcaConfig.streetName}
                      onChange={e => updateZatca('streetName', e.target.value)}
                      placeholder="طريق الملك فهد"
                      className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">رقم المبنى</label>
                    <input
                      type="text"
                      value={zatcaConfig.buildingNumber}
                      onChange={e => updateZatca('buildingNumber', e.target.value)}
                      placeholder="1234"
                      className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                      dir="ltr"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">الرمز البريدي</label>
                    <input
                      type="text"
                      value={zatcaConfig.postalCode}
                      onChange={e => updateZatca('postalCode', e.target.value)}
                      placeholder="12345"
                      className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                      dir="ltr"
                    />
                  </div>
                </div>

                {/* Onboarding Wizard (CSR & CSID) */}
                <div className="bg-emerald-50/50 p-4 rounded-2xl border border-emerald-200 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black text-emerald-950 flex items-center gap-1.5">
                      <Key size={16} className="text-emerald-700" />
                      <span>خطوات التهيئة والربط (ZATCA Onboarding Wizard):</span>
                    </span>
                    <span className="text-[10px] text-emerald-800 font-bold bg-emerald-100 px-2 py-0.5 rounded">
                      Fatoora Portal
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                    <div className="sm:col-span-6">
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        رمز التحقق لمرة واحدة (OTP من بوابة فاتورة - 6 أرقام):
                      </label>
                      <input
                        type="text"
                        maxLength={6}
                        value={zatcaOtpInput}
                        onChange={e => setZatcaOtpInput(e.target.value)}
                        placeholder="123456"
                        className="w-full bg-white border border-emerald-300 rounded-xl px-3 py-2 text-xs font-mono font-bold tracking-widest outline-none text-center"
                        dir="ltr"
                      />
                    </div>

                    <div className="sm:col-span-3">
                      <button
                        type="button"
                        onClick={handleRequestComplianceCsid}
                        disabled={zatcaOnboardingBusy}
                        className="w-full bg-emerald-700 hover:bg-emerald-800 text-white py-2 rounded-xl text-xs font-black transition-all shadow-sm flex items-center justify-center gap-1"
                      >
                        <span>1. طلب شهادة الامتثال</span>
                      </button>
                    </div>

                    <div className="sm:col-span-3">
                      <button
                        type="button"
                        onClick={handleRequestProductionCsid}
                        disabled={zatcaOnboardingBusy || !zatcaConfig.complianceCsid}
                        className="w-full bg-emerald-900 hover:bg-black text-white py-2 rounded-xl text-xs font-black transition-all shadow-sm flex items-center justify-center gap-1 disabled:bg-slate-300"
                      >
                        <span>2. تفعيل الإنتاج (PCSID)</span>
                      </button>
                    </div>
                  </div>

                  {zatcaConfig.complianceCsid && (
                    <div className="text-[11px] font-mono text-emerald-900 bg-emerald-100/70 p-2 rounded-lg truncate flex items-center gap-1.5">
                      <Check size={13} className="text-emerald-700 shrink-0" />
                      <span>Compliance CSID: {zatcaConfig.complianceCsid}</span>
                    </div>
                  )}
                </div>

                {/* Actions & Connection Test */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={handleTestZatca}
                      disabled={zatcaTesting}
                      className="bg-slate-800 hover:bg-slate-900 text-white px-4 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 shadow-sm transition-all"
                    >
                      {zatcaTesting ? <RefreshCw size={14} className="animate-spin" /> : <Sparkles size={14} />}
                      <span>فحص الاتصال بمنظومة الزكاة</span>
                    </button>

                    {zatcaTestResult && (
                      <span className={`text-xs font-bold ${zatcaTestResult.success ? 'text-emerald-700' : 'text-rose-600'}`}>
                        {zatcaTestResult.message}
                      </span>
                    )}
                  </div>

                  <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-slate-700">
                    <input
                      type="checkbox"
                      checked={zatcaConfig.autoReportB2C}
                      onChange={e => updateZatca('autoReportB2C', e.target.checked)}
                      className="w-4 h-4 text-emerald-600 rounded"
                    />
                    <span>إبلاغ تلقائي عن فواتير الأفراد (B2C) خلال 24 ساعة</span>
                  </label>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ETA EGYPT E-INVOICE & E-RECEIPT INTEGRATION - SHOWN ONLY FOR EGYPT */}
        {isEgypt && (
          <div className="bg-white rounded-2xl p-5 border border-sky-200 shadow-sm relative overflow-hidden">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mb-4 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-sky-600 text-white flex items-center justify-center font-black shadow-md shadow-sky-600/20">
                  <FileSpreadsheet size={20} />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                    <span>منظومة الفاتورة والإيصال الإلكتروني - مصلحة الضرائب المصرية (ETA)</span>
                    <span className="bg-sky-100 text-sky-800 text-[10px] px-2 py-0.5 rounded-full font-bold">POS e-Receipt v1.2</span>
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    إرسال الإيصالات الإلكترونية لنقاط البيع (B2C) والربط مع منظومة مصلحة الضرائب عبر OAuth2 Client Credentials
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <span className={`text-[11px] font-black px-2.5 py-1 rounded-full border ${etaConfig.enabled ? 'bg-sky-50 text-sky-800 border-sky-200' : 'bg-slate-50 text-slate-600 border-slate-200'}`}>
                  {etaConfig.enabled ? 'مفعل' : 'معطل'}
                </span>

                <label className="relative inline-flex items-center cursor-pointer">
                  <input 
                    type="checkbox" 
                    className="sr-only peer"
                    checked={etaConfig.enabled}
                    onChange={(e) => updateEta('enabled', e.target.checked)}
                  />
                  <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full rtl:peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-sky-600"></div>
                </label>
              </div>
            </div>

            {etaConfig.enabled && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">البيئة (Environment)</label>
                    <select
                      value={etaConfig.environment}
                      onChange={e => updateEta('environment', e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold focus:border-sky-600 outline-none"
                    >
                      <option value="preproduction">البيئة التجريبية (Pre-production)</option>
                      <option value="production">البيئة الفعلية الحية (Production)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">رقم التسجيل الضريبي (9 أرقام)</label>
                    <input
                      type="text"
                      value={etaConfig.taxRegistrationNumber}
                      onChange={e => updateEta('taxRegistrationNumber', e.target.value)}
                      placeholder="123456789"
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-bold focus:border-sky-600 outline-none"
                      dir="ltr"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">كود النشاط الضريبي (Activity)</label>
                    <input
                      type="text"
                      value={etaConfig.taxpayerActivityCode}
                      onChange={e => updateEta('taxpayerActivityCode', e.target.value)}
                      placeholder="9602 (صالونات وتجميل)"
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-bold focus:border-sky-600 outline-none"
                      dir="ltr"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">الرقم التسلسلي لنقطة البيع (POS)</label>
                    <input
                      type="text"
                      value={etaConfig.posSerialNumber}
                      onChange={e => updateEta('posSerialNumber', e.target.value)}
                      placeholder="POS-EGY-001"
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-bold focus:border-sky-600 outline-none"
                      dir="ltr"
                    />
                  </div>
                </div>

                {/* OAuth2 Client Credentials */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-sky-50/50 p-3.5 rounded-2xl border border-sky-200">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Client ID (معرف المنظومة)</label>
                    <input
                      type="text"
                      value={etaConfig.clientId}
                      onChange={e => updateEta('clientId', e.target.value)}
                      placeholder="e.g. 5f8d9b1c-..."
                      className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-bold outline-none"
                      dir="ltr"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Client Secret (المفتاح السري)</label>
                    <input
                      type="password"
                      value={etaConfig.clientSecret}
                      onChange={e => updateEta('clientSecret', e.target.value)}
                      placeholder="••••••••••••••••"
                      className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-bold outline-none"
                      dir="ltr"
                    />
                  </div>
                </div>

                {/* ETA Test Connection */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={handleTestEta}
                      disabled={etaTesting}
                      className="bg-slate-800 hover:bg-slate-900 text-white px-4 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 shadow-sm transition-all"
                    >
                      {etaTesting ? <RefreshCw size={14} className="animate-spin" /> : <Sparkles size={14} />}
                      <span>فحص وتوليد رمز المصادقة (ETA Token)</span>
                    </button>

                    {etaTestResult && (
                      <span className={`text-xs font-bold ${etaTestResult.success ? 'text-sky-700' : 'text-rose-600'}`}>
                        {etaTestResult.message}
                      </span>
                    )}
                  </div>

                  <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-slate-700">
                    <input
                      type="checkbox"
                      checked={etaConfig.autoSubmitReceipts}
                      onChange={e => updateEta('autoSubmitReceipts', e.target.checked)}
                      className="w-4 h-4 text-sky-600 rounded"
                    />
                    <span>إرسال الإيصالات تلقائياً لمصلحة الضرائب عند الدفع</span>
                  </label>
                </div>
              </div>
            )}
          </div>
        )}

          </div>
        )}

        {/* TAB 4: Finance & Treasuries */}
        {activeTab === 'finance' && (
          <div className="space-y-5 animate-in fade-in duration-200">
        {/* Treasuries Settings */}
        <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-sm">
          <div className="flex items-center gap-2 mb-4 border-b border-slate-100 pb-3">
            <div className="w-8 h-8 rounded-full bg-amber-50 text-amber-500 flex items-center justify-center">
              <Wallet size={16} />
            </div>
            <h3 className="text-base font-bold text-slate-800">إدارة الخزائن (طرق الدفع)</h3>
          </div>
          <div className="space-y-4">
            <div className="flex gap-2">
              <input 
                type="text" 
                placeholder="اسم الخزينة الجديدة..." 
                className="flex-1 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-[13px] outline-none focus:border-primary"
                value={newTreasuryName}
                onChange={e => setNewTreasuryName(e.target.value)}
              />
              <button onClick={addTreasury} className="bg-slate-800 text-white px-4 py-2 rounded-lg text-[13px] font-bold hover:bg-slate-900 flex items-center gap-1">
                {editingCategoryId ? <Save size={14} /> : <Plus size={14} />} {editingCategoryId ? 'حفظ' : 'إضافة'}
              </button>
              {editingCategoryId && (
                <button onClick={() => { setEditingCategoryId(null); setNewCategoryName(''); }} className="bg-slate-200 text-slate-700 px-4 py-2 rounded-lg text-[13px] font-bold hover:bg-slate-300">إلغاء</button>
              )}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {settings.treasuries.map(t => (
                <div key={t.id} className="border border-slate-200 rounded-lg p-3 flex justify-between items-center bg-slate-50">
                  <span className="font-bold text-[13px] text-slate-700">{t.name} {t.isMain && <span className="text-[10px] bg-primary/10 text-primary px-2 py-0.5 rounded ml-2">أساسية</span>}</span>
                  {!t.isMain && (
                    <button onClick={() => deleteTreasury(t.id)} className="text-red-400 hover:text-red-600 transition-colors">
                      <Trash2 size={16} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Instant Commission from Drawer Setting Card */}
        <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-sm">
          <div className="flex items-center gap-2 mb-4 border-b border-slate-100 pb-3">
            <div className="w-8 h-8 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center">
              <Coins size={16} />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-800">صرف العمولة الفورية من الدرج (كاش)</h3>
              <p className="text-xs text-slate-500">خصم عمولات الخدمات المستثناة من التارجت مباشرة من كاش الدرج لحظة تنفيذ الفاتورة</p>
            </div>
          </div>

          <div className="space-y-4">
            <label className={`flex items-start gap-3 p-4 rounded-xl border cursor-pointer transition-all ${
              settings.instantCommissionFromDrawer
                ? 'bg-amber-50/70 border-amber-300 ring-2 ring-amber-500/20'
                : 'bg-slate-50 border-slate-200 hover:bg-slate-100/70'
            }`}>
              <input
                type="checkbox"
                checked={Boolean(settings.instantCommissionFromDrawer)}
                onChange={e => handleChange('instantCommissionFromDrawer', e.target.checked)}
                className="mt-1 w-4 h-4 accent-amber-600 rounded cursor-pointer"
              />
              <div>
                <span className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                  <span>تفعيل خصم وصرف العمولة الفورية من كاش (الدرج) مباشرة</span>
                </span>
                <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                  عند تفعيل هذا الخيار: عند إتمام فاتورة تحتوي على خدمة محدد لها عمولة فورية غير داخلة في تارجت الموظف (مستثناة من التارجت)، يتم خصم مبلغ العمولة فورياً من كاش الدرج، وتظهر تلقائياً في بند العمولات عند إغلاق الوردية وعند الضغط على مبيعات الوردية مع ظهورها في تقارير العمولات وسندات الصرف.
                </p>
              </div>
            </label>
          </div>
        </div>

        {/* Categories Settings */}
        <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-full bg-indigo-50 text-indigo-500 flex items-center justify-center">
                <Plus size={16} />
              </div>
              <h3 className="text-base font-bold text-slate-800">إدارة التصنيفات</h3>
            </div>

            {/* Status Filter for Categories */}
            <div className="flex items-center bg-slate-100 p-1 rounded-xl gap-1">
              <button
                type="button"
                onClick={() => setSettingsCategoryStatusFilter('all')}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  settingsCategoryStatusFilter === 'all'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                الكل
              </button>
              <button
                type="button"
                onClick={() => setSettingsCategoryStatusFilter('active')}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition-all flex items-center gap-1 cursor-pointer ${
                  settingsCategoryStatusFilter === 'active'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-500 hover:text-emerald-700'
                }`}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
                <span>نشط</span>
              </button>
              <button
                type="button"
                onClick={() => setSettingsCategoryStatusFilter('inactive')}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition-all flex items-center gap-1 cursor-pointer ${
                  settingsCategoryStatusFilter === 'inactive'
                    ? 'bg-rose-600 text-white shadow-xs'
                    : 'text-slate-500 hover:text-rose-700'
                }`}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-rose-400"></span>
                <span>غير نشط</span>
              </button>
            </div>
          </div>

          <div className="space-y-4">
            <div className="flex gap-2">
              <input 
                type="text" 
                placeholder="اسم التصنيف الجديد..." 
                className="flex-1 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-[13px] outline-none focus:border-primary"
                value={newCategoryName}
                onChange={e => setNewCategoryName(e.target.value)}
              />
              <select 
                className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-[13px] outline-none focus:border-primary"
                value={newCategoryType}
                onChange={e => setNewCategoryType(e.target.value as 'service' | 'product')}
              >
                <option value="service">خدمات</option>
                <option value="product">منتجات</option>
              </select>
              <button onClick={addCategory} className="bg-slate-800 text-white px-4 py-2 rounded-lg text-[13px] font-bold hover:bg-slate-900 flex items-center gap-1">
                <Plus size={14} /> إضافة
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {categories && categories
                .filter(c => {
                  if (c.id === 'all') return false;
                  if (settingsCategoryStatusFilter === 'active' && c.isActive === false) return false;
                  if (settingsCategoryStatusFilter === 'inactive' && c.isActive !== false) return false;
                  return true;
                })
                .map(c => {
                  const isActive = c.isActive !== false;
                  return (
                    <div key={c.id} className="border border-slate-200 rounded-xl p-3 flex justify-between items-center bg-slate-50 hover:bg-white transition-colors">
                      <div className="flex flex-col gap-0.5">
                        <span className="font-bold text-[13px] text-slate-800">{c.name}</span>
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] text-slate-500 inline-flex items-center gap-1">
                            {c.type === 'product' ? (
                              <>
                                <Package size={11} className="text-slate-400" />
                                <span>منتجات</span>
                              </>
                            ) : (
                              <>
                                <Scissors size={11} className="text-slate-400" />
                                <span>خدمات</span>
                              </>
                            )}
                          </span>
                          <button
                            type="button"
                            onClick={() => toggleCategoryStatus(c)}
                            title={isActive ? 'انقر للتعطيل' : 'انقر للتفعيل'}
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold border cursor-pointer ${
                              isActive
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-slate-100 text-slate-500 border-slate-200'
                            }`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${isActive ? 'bg-emerald-500' : 'bg-slate-400'}`}></span>
                            <span>{isActive ? 'نشط' : 'غير نشط'}</span>
                          </button>
                        </div>
                      </div>
                      
                      <div className="flex items-center gap-2">
                        <button onClick={() => handleEditCategory(c)} title="تعديل" className="text-blue-500 hover:text-blue-700 transition-colors cursor-pointer p-1">
                          <Edit2 size={15} />
                        </button>
                        <button onClick={() => deleteCategory(c.id)} title="حذف" className="text-red-400 hover:text-red-600 transition-colors cursor-pointer p-1">
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>
        </div>

          </div>
        )}

        {/* TAB 5: HR & Attendance */}
        {activeTab === 'hr' && (
          <div className="space-y-5 animate-in fade-in duration-200">
        {/* HR, Attendance, Overtime, Delays & Permissions Settings */}
        {/* ============================================================ */}
        {(() => {
          const hr = settings.hrSettings || {
            overtimeRateType: '1.5x',
            customOvertimeHourlyRate: 25,
            overtimeGraceMinutes: 30,
            delayGraceMinutes: 15,
            delayDeductionType: 'percentage_of_daily',
            delayTier1StartMin: 15,
            delayTier1EndMin: 30,
            delayTier1Deduction: 5,
            delayTier2StartMin: 31,
            delayTier2EndMin: 45,
            delayTier2Deduction: 15,
            delayTier3StartMin: 46,
            delayTier3EndMin: 60,
            delayTier3Deduction: 25,
            delayTier4StartMin: 61,
            delayTier4Deduction: 50,
            delayAbsenceThresholdHours: 2,
            maxMonthlyPermissions: 2,
            maxMonthlyPermissionHours: 2,
            weeklyOffPaid: true,
            weeklyOffPaidType: 'paid',
            absenceDeductionDays: 1
          };

          const updateHr = (key: string, value: any) => {
            handleChange('hrSettings', {
              ...hr,
              [key]: value
            });
          };

          return (
            <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm space-y-6">
              {/* Header */}
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center font-black">
                    <Clock size={20} />
                  </div>
                  <div>
                    <h3 className="text-base font-black text-slate-900">
                      قواعد الحضور والدوام، العمل الإضافي (الأوفر تايم)، التأخير، والاستئذان
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      تخصيص كامل لطرق حساب الإضافي، فترات وشرائح خصومات التأخير، ورصيد الاستئذان الشهري بدون خصم
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleSave}
                  className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold px-4 py-2 rounded-xl text-xs shadow-sm transition-all self-end sm:self-center"
                >
                  <Save size={16} />
                  حفظ قواعد الدوام والإضافي
                </button>
              </div>

              {/* SECTION 1: OVERTIME (العمل الإضافي) */}
              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200/80 space-y-4">
                <div className="flex items-center gap-2 border-b border-slate-200/60 pb-2.5">
                  <Clock size={16} className="text-slate-700" />
                  <span className="text-sm font-black text-slate-800">قواعد احتساب الأوفر تايم (Overtime Calculation)</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      طريقة احتساب أجر ساعة الإضافي:
                    </label>
                    <select
                      value={hr.overtimeRateType || '1.5x'}
                      onChange={(e) => updateHr('overtimeRateType', e.target.value)}
                      className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-indigo-600"
                    >
                      <option value="1x">سعر الساعة العادية للموظف (1.0x)</option>
                      <option value="1.5x">ساعة ونصف من أجر الساعة (1.5x - نظام العمل)</option>
                      <option value="2x">ساعتان من أجر الساعة (2.0x)</option>
                      <option value="custom_fixed_amount">مبلغ محدد وثابت لكل ساعة إضافية (Fixed Hourly Rate)</option>
                    </select>
                  </div>

                  {hr.overtimeRateType === 'custom_fixed_amount' && (
                    <div className="animate-in fade-in zoom-in duration-150">
                      <label className="block text-xs font-bold text-indigo-900 mb-1 flex items-center gap-1">
                        <span>مبلغ الساعة الإضافية المحدد ({settings.currency}/ساعة) *:</span>
                      </label>
                      <div className="relative">
                        <input
                          type="number"
                          min="1"
                          step="any"
                          value={hr.customOvertimeHourlyRate ?? 25}
                          onChange={(e) => updateHr('customOvertimeHourlyRate', Number(e.target.value))}
                          className="w-full bg-white border-2 border-indigo-400 rounded-xl px-3 py-2 text-xs font-mono font-black text-indigo-950 outline-none focus:border-indigo-600"
                        />
                        <span className="absolute left-3 top-2 text-xs font-bold text-indigo-500">{settings.currency}</span>
                      </div>
                      <p className="text-[10px] text-indigo-600 mt-1">يتم احتساب كل ساعة إضافية بهذا المبلغ مباشرة في التايم شيت والتقارير.</p>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      فترة السماح قبل احتساب الإضافي (بالدقائق):
                    </label>
                    <div className="relative">
                      <input
                        type="number"
                        min="0"
                        value={hr.overtimeGraceMinutes ?? 30}
                        onChange={(e) => updateHr('overtimeGraceMinutes', Number(e.target.value))}
                        className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono font-black text-slate-800 outline-none focus:border-indigo-600"
                      />
                      <span className="absolute left-3 top-2 text-xs font-bold text-slate-400">دقيقة</span>
                    </div>
                    <p className="text-[10px] text-slate-500 mt-1">لا يحتسب الإضافي إلا إذا تجاوز وقت العمل فترة السماح هذه.</p>
                  </div>
                </div>
              </div>

              {/* SECTION 2: DELAYS & LATENESS (قواعد وخصومات التأخير) */}
              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200/80 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200/60 pb-2.5">
                  <div className="flex items-center gap-2">
                    <Clock size={16} className="text-slate-700" />
                    <span className="text-sm font-black text-slate-800">قواعد وشرائح احتساب التأخير (Lateness Tiers & Deductions)</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-slate-600">نوع الخصم:</span>
                    <select
                      value={hr.delayDeductionType || 'percentage_of_daily'}
                      onChange={(e) => updateHr('delayDeductionType', e.target.value)}
                      className="bg-white border border-slate-300 rounded-lg px-2.5 py-1 text-xs font-bold text-slate-800 outline-none focus:border-indigo-600"
                    >
                      <option value="percentage_of_daily">نسبة مئوية من أجر اليوم (%)</option>
                      <option value="fixed_amount">مبالغ مالية ثابتة ({settings.currency})</option>
                    </select>
                  </div>
                </div>

                {/* Grace period & absence threshold */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-white p-3.5 rounded-2xl border border-slate-200">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      فترة السماح بالتأخير عند الحضور (بدون خصم):
                    </label>
                    <div className="relative">
                      <input
                        type="number"
                        min="0"
                        value={hr.delayGraceMinutes ?? 15}
                        onChange={(e) => updateHr('delayGraceMinutes', Number(e.target.value))}
                        className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 text-xs font-mono font-bold text-slate-800 outline-none focus:border-indigo-600"
                      />
                      <span className="absolute left-3 top-1.5 text-xs font-bold text-slate-400">دقيقة</span>
                    </div>
                    <p className="text-[10px] text-slate-500 mt-1">إذا حضر الموظف خلال هذه الدقائق لا يطبق أي خصم تأخير.</p>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      حد اعتبار التأخير غياب كامل لليوم:
                    </label>
                    <div className="relative">
                      <input
                        type="number"
                        min="1"
                        step="0.5"
                        value={hr.delayAbsenceThresholdHours ?? 2}
                        onChange={(e) => updateHr('delayAbsenceThresholdHours', Number(e.target.value))}
                        className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 text-xs font-mono font-bold text-slate-800 outline-none focus:border-indigo-600"
                      />
                      <span className="absolute left-3 top-1.5 text-xs font-bold text-slate-400">ساعة</span>
                    </div>
                    <p className="text-[10px] text-slate-500 mt-1">تأخير أكثر من هذه الساعات يُسجل كيوم غياب كامل ويخصم أجر اليوم.</p>
                  </div>
                </div>

                {/* Delay Tiers Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {/* Tier 1 */}
                  <div className="bg-white p-3.5 rounded-2xl border border-slate-200 space-y-2">
                    <div className="text-xs font-black text-amber-800 bg-amber-50 px-2 py-1 rounded-lg inline-block">
                      الشريحة الأولى (تأخير بسيط)
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 text-[11px] font-bold text-slate-600">
                      <div>
                        <span>من دقيقة:</span>
                        <input
                          type="number"
                          value={hr.delayTier1StartMin ?? 15}
                          onChange={(e) => updateHr('delayTier1StartMin', Number(e.target.value))}
                          className="w-full bg-slate-50 border border-slate-200 rounded-lg p-1 font-mono text-center"
                        />
                      </div>
                      <div>
                        <span>إلى دقيقة:</span>
                        <input
                          type="number"
                          value={hr.delayTier1EndMin ?? 30}
                          onChange={(e) => updateHr('delayTier1EndMin', Number(e.target.value))}
                          className="w-full bg-slate-50 border border-slate-200 rounded-lg p-1 font-mono text-center"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700">
                        الخصم ({hr.delayDeductionType === 'fixed_amount' ? settings.currency : '%'}):
                      </label>
                      <input
                        type="number"
                        min="0"
                        value={hr.delayTier1Deduction ?? 5}
                        onChange={(e) => updateHr('delayTier1Deduction', Number(e.target.value))}
                        className="w-full bg-amber-50/50 border border-amber-300 rounded-xl px-2.5 py-1 text-xs font-mono font-black text-amber-900"
                      />
                    </div>
                  </div>

                  {/* Tier 2 */}
                  <div className="bg-white p-3.5 rounded-2xl border border-slate-200 space-y-2">
                    <div className="text-xs font-black text-orange-800 bg-orange-50 px-2 py-1 rounded-lg inline-block">
                      الشريحة الثانية (تأخير متوسط)
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 text-[11px] font-bold text-slate-600">
                      <div>
                        <span>من دقيقة:</span>
                        <input
                          type="number"
                          value={hr.delayTier2StartMin ?? 31}
                          onChange={(e) => updateHr('delayTier2StartMin', Number(e.target.value))}
                          className="w-full bg-slate-50 border border-slate-200 rounded-lg p-1 font-mono text-center"
                        />
                      </div>
                      <div>
                        <span>إلى دقيقة:</span>
                        <input
                          type="number"
                          value={hr.delayTier2EndMin ?? 45}
                          onChange={(e) => updateHr('delayTier2EndMin', Number(e.target.value))}
                          className="w-full bg-slate-50 border border-slate-200 rounded-lg p-1 font-mono text-center"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700">
                        الخصم ({hr.delayDeductionType === 'fixed_amount' ? settings.currency : '%'}):
                      </label>
                      <input
                        type="number"
                        min="0"
                        value={hr.delayTier2Deduction ?? 15}
                        onChange={(e) => updateHr('delayTier2Deduction', Number(e.target.value))}
                        className="w-full bg-orange-50/50 border border-orange-300 rounded-xl px-2.5 py-1 text-xs font-mono font-black text-orange-900"
                      />
                    </div>
                  </div>

                  {/* Tier 3 */}
                  <div className="bg-white p-3.5 rounded-2xl border border-slate-200 space-y-2">
                    <div className="text-xs font-black text-rose-800 bg-rose-50 px-2 py-1 rounded-lg inline-block">
                      الشريحة الثالثة (تأخير كبير)
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 text-[11px] font-bold text-slate-600">
                      <div>
                        <span>من دقيقة:</span>
                        <input
                          type="number"
                          value={hr.delayTier3StartMin ?? 46}
                          onChange={(e) => updateHr('delayTier3StartMin', Number(e.target.value))}
                          className="w-full bg-slate-50 border border-slate-200 rounded-lg p-1 font-mono text-center"
                        />
                      </div>
                      <div>
                        <span>إلى دقيقة:</span>
                        <input
                          type="number"
                          value={hr.delayTier3EndMin ?? 60}
                          onChange={(e) => updateHr('delayTier3EndMin', Number(e.target.value))}
                          className="w-full bg-slate-50 border border-slate-200 rounded-lg p-1 font-mono text-center"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700">
                        الخصم ({hr.delayDeductionType === 'fixed_amount' ? settings.currency : '%'}):
                      </label>
                      <input
                        type="number"
                        min="0"
                        value={hr.delayTier3Deduction ?? 25}
                        onChange={(e) => updateHr('delayTier3Deduction', Number(e.target.value))}
                        className="w-full bg-rose-50/50 border border-rose-300 rounded-xl px-2.5 py-1 text-xs font-mono font-black text-rose-900"
                      />
                    </div>
                  </div>

                  {/* Tier 4 */}
                  <div className="bg-white p-3.5 rounded-2xl border border-slate-200 space-y-2">
                    <div className="text-xs font-black text-red-900 bg-red-100 px-2 py-1 rounded-lg inline-block">
                      الشريحة الرابعة (تأخير جسيم)
                    </div>
                    <div className="text-[11px] font-bold text-slate-600">
                      <span>أكثر من (دقيقة):</span>
                      <input
                        type="number"
                        value={hr.delayTier4StartMin ?? 61}
                        onChange={(e) => updateHr('delayTier4StartMin', Number(e.target.value))}
                        className="w-full bg-slate-50 border border-slate-200 rounded-lg p-1 font-mono text-center"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700">
                        الخصم ({hr.delayDeductionType === 'fixed_amount' ? settings.currency : '%'}):
                      </label>
                      <input
                        type="number"
                        min="0"
                        value={hr.delayTier4Deduction ?? 50}
                        onChange={(e) => updateHr('delayTier4Deduction', Number(e.target.value))}
                        className="w-full bg-red-50/50 border border-red-300 rounded-xl px-2.5 py-1 text-xs font-mono font-black text-red-900"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* SECTION 3: MONTHLY PERMISSIONS & ALLOWANCE (قواعد الاستئذان الشهري) */}
              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200/80 space-y-4">
                <div className="flex items-center gap-2 border-b border-slate-200/60 pb-2.5">
                  <span className="text-sm font-black text-slate-800">قواعد رصيد الاستئذان الشهري (Monthly Permissions & Deduction)</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      الحد الأقصى لساعات الاستئذان شهرياً بدون خصم:
                    </label>
                    <div className="relative">
                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        value={hr.maxMonthlyPermissionHours ?? 2}
                        onChange={(e) => updateHr('maxMonthlyPermissionHours', Number(e.target.value))}
                        className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono font-black text-slate-800 outline-none focus:border-indigo-600"
                      />
                      <span className="absolute left-3 top-2 text-xs font-bold text-slate-400">ساعة / شهر</span>
                    </div>
                    <p className="text-[10px] text-slate-500 mt-1">مثال: ساعتان = 120 دقيقة مسموحة بدون خصم شهرياً.</p>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      الحد الأقصى لعدد الأذونات شهرياً:
                    </label>
                    <div className="relative">
                      <input
                        type="number"
                        min="0"
                        value={hr.maxMonthlyPermissions ?? 2}
                        onChange={(e) => updateHr('maxMonthlyPermissions', Number(e.target.value))}
                        className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono font-black text-slate-800 outline-none focus:border-indigo-600"
                      />
                      <span className="absolute left-3 top-2 text-xs font-bold text-slate-400">إذن / شهر</span>
                    </div>
                    <p className="text-[10px] text-slate-500 mt-1">عدد مرات الاستئذان المسموح بها في الشهر الواحد.</p>
                  </div>
                </div>

                <div className="p-3 bg-emerald-50 rounded-2xl border border-emerald-200 text-xs text-emerald-950 font-bold flex items-center gap-2">
                  <Sparkles size={14} className="text-emerald-700 shrink-0" />
                  <span>
                    <strong>آلية الخصم عند تجاوز الحد الشهري:</strong> يتم احتساب الدقائق الزائدة عن رصيد الساعتين المسموح به شهرياً، وتخصم كل دقيقة إضافية بسعر الدقيقة الفعلي للموظف في ذلك اليوم (بناءً على راتبه الأساسي المعتمد في ذلك التاريخ مقسوماً على 8 ساعات و60 دقيقة).
                  </span>
                </div>
              </div>

              {/* SECTION 4: ABSENCE & WEEKLY OFF RULES (قواعد خصم الغياب والإجازة الأسبوعية) */}
              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200/80 space-y-4">
                <div className="flex items-center gap-2 border-b border-slate-200/60 pb-2.5">
                  <span className="text-sm font-black text-slate-800">قواعد خصم الغياب والإجازة الأسبوعية (Absence & Weekly Off Rules)</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Absence Deduction Days */}
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      خصم غياب اليوم (عدد أيام الخصم عند الغياب) *:
                    </label>
                    <div className="relative">
                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        value={hr.absenceDeductionDays ?? 1}
                        onChange={(e) => updateHr('absenceDeductionDays', Number(e.target.value))}
                        className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono font-black text-slate-800 outline-none focus:border-indigo-600"
                      />
                      <span className="absolute left-3 top-2 text-xs font-bold text-slate-400">يوم خصم / يوم غياب</span>
                    </div>
                    <p className="text-[10px] text-slate-500 mt-1">
                      <strong>الافتراضي (1):</strong> يخصم أجر اليوم فقط ويكون مستحق اليوم 0.
                      <br />
                      <strong>عند كتابة (2):</strong> يخصم اليوم ويخصم يوماً إضافياً كجزاء فيكون المستحق اليوم -1 يومية (مثال: إذا كانت اليومية 300 يخصم 600 ويصبح الصافي -300).
                    </p>
                  </div>

                  {/* Weekly Off Type */}
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      نوع الإجازة / العطلة الأسبوعية:
                    </label>
                    <select
                      value={hr.weeklyOffPaidType || (hr.weeklyOffPaid !== false ? 'paid' : 'unpaid')}
                      onChange={(e) => {
                        const val = e.target.value as 'paid' | 'unpaid';
                        handleChange('hrSettings', {
                          ...hr,
                          weeklyOffPaidType: val,
                          weeklyOffPaid: val === 'paid'
                        });
                      }}
                      className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-indigo-600"
                    >
                      <option value="paid">مدفوعة الأجر (على حساب الصالون / المحل)</option>
                      <option value="unpaid">غير مدفوعة (تخصم من الراتب / لا يستحق أجر عنها)</option>
                    </select>
                    <p className="text-[10px] text-slate-500 mt-1">
                      {hr.weeklyOffPaidType === 'unpaid' 
                        ? 'يوم العطلة الأسبوعية غير مدفوع وسيتم خصم أجر يوميته من إجمالي الراتب.' 
                        : 'يوم العطلة الأسبوعية مدفوع بالكامل على حساب الصالون ويستحق الموظف أجر اليومية.'}
                    </p>
                  </div>
                </div>
              </div>

              {/* Bottom Sticky Action Bar */}
              <div className="pt-4 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3 bg-white">
                <p className="text-xs text-slate-500 font-bold">
                  * يتم حفظ وتطبيق هذه القواعد فوراً على كافة حسابات ساعات العمل والرواتب والتايم شيت وسجلات البصمة.
                </p>
                <button
                  type="button"
                  onClick={handleSave}
                  className="w-full sm:w-auto flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold px-6 py-2.5 rounded-xl text-xs sm:text-sm shadow-md transition-all active:scale-95"
                >
                  <Save size={18} />
                  حفظ إعدادات الدوام والعمل الإضافي والتأخير
                </button>
              </div>

            </div>
          );
        })()}

          </div>
        )}

        {/* TAB 6: Clients, Loyalty & WhatsApp */}
        {activeTab === 'clients' && (
          <div className="space-y-5 animate-in fade-in duration-200">
        {/* Comprehensive Client Loyalty Tiers & VIP Management Settings */}
        {(() => {
          const defaultTiers = [
            { id: 'standard', name: 'قياسي', icon: 'standard', spendingThreshold: 0, discountPercentage: 0, color: 'slate', badgeBg: 'bg-slate-100', badgeText: 'text-slate-700', badgeBorder: 'border-slate-300', description: 'المستوى الأساسي الافتراضي لجميع العملاء الجدد' },
            { id: 'distinguished', name: 'متميز', icon: 'distinguished', spendingThreshold: 300, discountPercentage: 5, color: 'blue', badgeBg: 'bg-blue-50', badgeText: 'text-blue-700', badgeBorder: 'border-blue-300', description: 'عميل منتظم بإنفاق يتجاوز الحد الأدنى' },
            { id: 'vip', name: 'VIP', icon: 'vip', spendingThreshold: 800, discountPercentage: 10, color: 'amber', badgeBg: 'bg-amber-50', badgeText: 'text-amber-800', badgeBorder: 'border-amber-400', description: 'عضوية كبار الشخصيات مع أولوية وخصم مميز' },
            { id: 'royal', name: 'ملكي', icon: 'royal', spendingThreshold: 1500, discountPercentage: 15, color: 'purple', badgeBg: 'bg-purple-50', badgeText: 'text-purple-800', badgeBorder: 'border-purple-400', description: 'العضوية الملكية البلاتينية لأعلى العملاء إنفاقاً' }
          ];

          const renderTierIcon = (tierId: string) => {
            switch (tierId) {
              case 'royal':
                return <Crown size={18} className="text-purple-600" />;
              case 'vip':
                return <Award size={18} className="text-amber-600" />;
              case 'distinguished':
                return <Sparkles size={18} className="text-blue-600" />;
              default:
                return <ShieldCheck size={18} className="text-slate-500" />;
            }
          };

          const currentTierSettings = settings.tierSettings || {
            enabled: true,
            periodMonths: 0,
            allowTierDiscountWithCashback: false,
            tiers: defaultTiers as any
          };

          const tiersList = (currentTierSettings.tiers && currentTierSettings.tiers.length > 0)
            ? currentTierSettings.tiers
            : defaultTiers as any;

          const updateSingleTier = (tierId: string, field: 'name' | 'spendingThreshold' | 'discountPercentage', val: any) => {
            const updatedList = tiersList.map((t: any) => t.id === tierId ? { ...t, [field]: val } : t);
            handleChange('tierSettings', {
              ...currentTierSettings,
              tiers: updatedList
            });
          };

          return (
            <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm space-y-5">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-amber-500 text-white flex items-center justify-center font-black shadow-md shadow-amber-500/20">
                    <Crown size={20} />
                  </div>
                  <div>
                    <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                      <span>نظام تصنيف ومستويات العملاء الموحد بالفروع (Loyalty Tiers Engine)</span>
                      <span className="text-[10px] font-extrabold bg-amber-100 text-amber-900 px-2.5 py-0.5 rounded-full">
                        4 مستويات قابلة لتعديل الاسم والمزايا
                      </span>
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      تحديد مسميات وشروط ونسب الخصم لكل مستوى (مثل: قياسي - متميز - VIP - ملكي) عبر كافة فروع الصالون
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <span className={`text-[11px] font-bold px-2.5 py-1 rounded-full border ${currentTierSettings.enabled ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-slate-50 text-slate-500 border-slate-200'}`}>
                    {currentTierSettings.enabled ? 'نظام المستويات مفعل' : 'معطل'}
                  </span>
                  <label className="relative inline-flex items-center cursor-pointer">
                    <input 
                      type="checkbox" 
                      className="sr-only peer"
                      checked={currentTierSettings.enabled}
                      onChange={(e) => {
                        handleChange('tierSettings', {
                          ...currentTierSettings,
                          enabled: e.target.checked
                        });
                      }}
                    />
                    <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full rtl:peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-amber-500"></div>
                  </label>
                </div>
              </div>

              {currentTierSettings.enabled && (
                <div className="space-y-5 animate-in fade-in">
                  
                  {/* General Engine Options */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-50 p-4 rounded-2xl border border-slate-200">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        فترة احتساب إنفاق العميل بالفروع:
                      </label>
                      <select
                        value={currentTierSettings.periodMonths || 0}
                        onChange={(e) => {
                          handleChange('tierSettings', {
                            ...currentTierSettings,
                            periodMonths: Number(e.target.value)
                          });
                        }}
                        className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-amber-500"
                      >
                        <option value={0}>مدى الحياة (مجموع كافة الزيارات بجميع الفروع)</option>
                        <option value={3}>آخر 3 أشهر</option>
                        <option value={6}>آخر 6 أشهر</option>
                        <option value={12}>آخر 12 شهراً (سنة كاملة)</option>
                      </select>
                      <p className="text-[10px] text-slate-400 mt-1">يتم جمع فواتير العميل في هذه المدة لتحديد ترقيته تلقائياً</p>
                    </div>

                    <div className="flex flex-col justify-between">
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        سياسة الجمع بين خصم الترقية والكاش باك:
                      </label>
                      <div className="bg-white p-2.5 rounded-xl border border-slate-200 flex items-center justify-between">
                        <div>
                          <p className="text-xs font-black text-slate-800">السماح بخصم الترقية عند سداد كامل الفاتورة بالكاش باك</p>
                          <p className="text-[10px] text-slate-400">إذا تم الإلغاء، تخصم الفاتورة بسعرها الكامل دون جمع الخصمين</p>
                        </div>
                        <label className="relative inline-flex items-center cursor-pointer shrink-0 mr-2">
                          <input 
                            type="checkbox" 
                            className="sr-only peer"
                            checked={currentTierSettings.allowTierDiscountWithCashback === true}
                            onChange={(e) => {
                              handleChange('tierSettings', {
                                ...currentTierSettings,
                                allowTierDiscountWithCashback: e.target.checked
                              });
                            }}
                          />
                          <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full rtl:peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-indigo-600"></div>
                        </label>
                      </div>
                    </div>
                  </div>

                  {/* 4 Tiers Cards Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                    {tiersList.map((tier: any) => {
                      const isStandard = tier.id === 'standard';
                      return (
                        <div 
                          key={tier.id}
                          className={`p-4 rounded-2xl border-2 transition-all flex flex-col justify-between space-y-3 ${
                            tier.id === 'royal' ? 'bg-purple-50/40 border-purple-300 shadow-sm' :
                            tier.id === 'vip' ? 'bg-amber-50/40 border-amber-300 shadow-sm' :
                            tier.id === 'distinguished' ? 'bg-blue-50/40 border-blue-300' : 'bg-slate-50 border-slate-200'
                          }`}
                        >
                          <div>
                            <div className="flex items-center justify-between mb-2">
                              <span className="p-1 rounded-lg bg-white/80 border border-slate-200">{renderTierIcon(tier.id)}</span>
                              <span className={`text-[10px] font-black px-2 py-0.5 rounded-full border ${tier.badgeBg} ${tier.badgeText} ${tier.badgeBorder}`}>
                                {tier.name}
                              </span>
                            </div>
                            <div>
                              <label className="block text-[11px] font-bold text-slate-600 mb-0.5">اسم المستوى:</label>
                              <input
                                type="text"
                                value={tier.name}
                                onChange={(e) => updateSingleTier(tier.id, 'name', e.target.value)}
                                className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1 text-xs font-black outline-none focus:border-indigo-600"
                                placeholder="اسم المستوى..."
                              />
                            </div>
                            <p className="text-[10px] text-slate-500 mt-1">{tier.description}</p>
                          </div>

                          <div className="space-y-2 pt-2 border-t border-slate-200/60">
                            <div>
                              <label className="block text-[11px] font-bold text-slate-700 mb-0.5">
                                الحد الأدنى للإنفاق ({settings.currency}):
                              </label>
                              <input
                                type="number"
                                min="0"
                                disabled={isStandard}
                                value={tier.spendingThreshold}
                                onChange={(e) => updateSingleTier(tier.id, 'spendingThreshold', Number(e.target.value))}
                                className="w-full bg-white border border-slate-300 rounded-xl px-2.5 py-1.5 text-xs font-mono font-black outline-none focus:border-indigo-600 disabled:bg-slate-100"
                              />
                            </div>

                            <div>
                              <label className="block text-[11px] font-bold text-slate-700 mb-0.5">
                                نسبة الخصم المخصصة %:
                              </label>
                              <input
                                type="number"
                                min="0"
                                max="100"
                                disabled={isStandard}
                                value={tier.discountPercentage}
                                onChange={(e) => updateSingleTier(tier.id, 'discountPercentage', Number(e.target.value))}
                                className="w-full bg-white border border-slate-300 rounded-xl px-2.5 py-1.5 text-xs font-mono font-black outline-none focus:border-indigo-600 disabled:bg-slate-100 text-indigo-700"
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="p-3 bg-indigo-50/70 rounded-2xl border border-indigo-200 text-xs text-indigo-950 font-bold flex items-center gap-2">
                    <Sparkles size={14} className="text-indigo-600 shrink-0" />
                    <span>
                      بمجرد إدخال رقم العميل في شاشة الكاشير (POS) أو شاشة الحجز، يفحص النظام مستوى العميل عبر كافة فروع الصالون ويظهر شارة المستوى ويطبق نسبة الخصم تلقائياً.
                    </span>
                  </div>

                </div>
              )}
            </div>
          );
        })()}

        {/* ============================================================ */}
        {/* Inactive Clients Tracking Settings (متابعة العملاء المنقطعين) */}
        {/* ============================================================ */}
        <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm space-y-5">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-rose-500 to-amber-500 text-white flex items-center justify-center font-black shadow-md">
                <UserX size={20} />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                  <span>متابعة العملاء المنقطعين عن الحضور (Inactive Clients Tracking)</span>
                  <span className="text-[10px] font-extrabold bg-rose-100 text-rose-800 px-2.5 py-0.5 rounded-full">
                    إعادة تنشيط العملاء
                  </span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  تحديد معيار الانقطاع (عدد الأيام بدون زيارة) لرصد العملاء الغائبين واستخراج تقرير دوري لمراسلتهم وإعادتهم للصالون
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <span className={`text-[11px] font-bold px-2.5 py-1 rounded-full border ${
                (settings.inactiveClientsTrackingEnabled ?? true) 
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200' 
                  : 'bg-slate-50 text-slate-500 border-slate-200'
              }`}>
                {(settings.inactiveClientsTrackingEnabled ?? true) ? 'المتابعة مفعلة' : 'معطلة'}
              </span>
              <label className="relative inline-flex items-center cursor-pointer">
                <input 
                  type="checkbox" 
                  className="sr-only peer"
                  checked={settings.inactiveClientsTrackingEnabled ?? true}
                  onChange={(e) => handleChange('inactiveClientsTrackingEnabled', e.target.checked)}
                />
                <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full rtl:peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-rose-500"></div>
              </label>
            </div>
          </div>

          {(settings.inactiveClientsTrackingEnabled ?? true) && (
            <div className="space-y-4 animate-in fade-in duration-300">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-center">
                <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-2">
                  <label className="block text-xs font-bold text-slate-800">
                    مدة الانقطاع المعتمدة لتصنيف العميل كمنقطع (بالأيام):
                  </label>
                  <div className="flex items-center gap-3">
                    <div className="relative flex-1">
                      <input 
                        type="number"
                        min="1"
                        max="3650"
                        value={settings.inactiveClientsDays ?? 60}
                        onChange={(e) => {
                          const val = Math.max(1, parseInt(e.target.value) || 1);
                          handleChange('inactiveClientsDays', val);
                        }}
                        className="w-full bg-white border border-slate-300 rounded-xl px-4 py-2.5 text-sm font-mono font-black text-rose-600 outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-100"
                        placeholder="60"
                      />
                      <span className="absolute left-3 top-2.5 text-xs text-slate-400 font-bold">يوم</span>
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-500 font-medium">
                    القيمة الافتراضية المقترحة هي <span className="font-bold text-slate-700">60 يوماً</span> (شهران). يمكنك تغييرها لأي رقم تفضله.
                  </p>
                </div>

                {/* Quick Presets */}
                <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-2">
                  <label className="block text-xs font-bold text-slate-800">
                    خيارات جاهزة وسريعة للاختيار:
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {[
                      { days: 30, label: '30 يوم (شهر)' },
                      { days: 45, label: '45 يوم' },
                      { days: 60, label: '60 يوم (شهران)' },
                      { days: 90, label: '90 يوم (3 أشهر)' },
                    ].map(preset => {
                      const isSelected = (settings.inactiveClientsDays ?? 60) === preset.days;
                      return (
                        <button
                          key={preset.days}
                          type="button"
                          onClick={() => handleChange('inactiveClientsDays', preset.days)}
                          className={`py-2 px-2 rounded-xl text-xs font-black transition-all cursor-pointer border ${
                            isSelected 
                              ? 'bg-rose-500 text-white border-rose-600 shadow-sm' 
                              : 'bg-white text-slate-700 border-slate-200 hover:border-rose-300 hover:bg-rose-50/50'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[11px] text-slate-500">
                    اضغط على أي زر لتعيين المدة فوراً أو اكتب الرقم الذي تريده في الحقل المقابل.
                  </p>
                </div>
              </div>

              {/* Informative Help Box */}
              <div className="p-3.5 bg-amber-50/80 rounded-2xl border border-amber-200 text-xs text-amber-950 font-bold flex items-start gap-2.5">
                <Sparkles size={14} className="text-amber-600 shrink-0 mt-0.5" />
                <span className="leading-relaxed">
                  يتم ربط هذه المدة ({settings.inactiveClientsDays ?? 60} يوماً) تلقائياً بـ 
                  <strong className="text-amber-900 mx-1 underline">تقرير العملاء المنقطعين عن الزيارة</strong>
                  في شاشة التقارير، ليتم تزويدك بقائمة وافية بهؤلاء العملاء مع تواريخ آخر زياراتهم، وإجمالي إنفاقهم، وزر مباشر لمراسلتهم عبر واتساب لتقديم عروض عودة حصرية.
                </span>
              </div>
            </div>
          )}
        </div>

        {/* ============================================================ */}
        {/* Evolution API & WhatsApp Integration */}
        {(() => {
          const isWhatsappActive = settings.whatsappEnabled !== false;
          const waCfg = settings.whatsappSettings || {};

          const updateWaConfig = (key: keyof WhatsAppNotificationsConfig, value: any) => {
            const nextCfg = { ...waCfg, [key]: value };
            handleUpdateSettings({
              whatsappSettings: nextCfg
            });
          };

          const WA_NOTIFICATION_ITEMS: {
            id: keyof WhatsAppNotificationsConfig;
            title: string;
            desc: string;
            icon: any;
            activeColor: string;
          }[] = [
            {
              id: 'sendInvoiceToClient',
              title: 'إرسال الفاتورة للعميل',
              desc: 'إرسال تفاصيل الفاتورة والمبلغ المسدد والمتبقي فور حفظ الفاتورة بالكاشير',
              icon: Receipt,
              activeColor: 'text-blue-600 bg-blue-50 border-blue-200'
            },
            {
              id: 'sendBookingToClient',
              title: 'إرسال الحجز للعميل',
              desc: 'إرسال تأكيد موعد الحجز والخدمات ورقم التذكرة فور تسجيل وتأكيد الحجز',
              icon: CalendarCheck,
              activeColor: 'text-purple-600 bg-purple-50 border-purple-200'
            },
            {
              id: 'sendBookingUpdateToClient',
              title: 'إشعار تعديل الحجز للعميل',
              desc: 'إرسال رسالة واتساب مع إيصال PDF المحدث تلقائياً للعميل عند تعديل موعد أو تفاصيل الحجز',
              icon: CalendarCheck,
              activeColor: 'text-indigo-600 bg-indigo-50 border-indigo-200'
            },
            {
              id: 'sendAdvanceToEmployee',
              title: 'إرسال السلفة للموظف',
              desc: 'إرسال إشعار فوري على واتساب الموظف عند صرف سلفة نقدية على راتبه',
              icon: Wallet,
              activeColor: 'text-amber-600 bg-amber-50 border-amber-200'
            },
            {
              id: 'sendBookingReminderToClient',
              title: 'تذكير العميل قبل موعد الحجز',
              desc: 'إرسال رسالة تذكير ودية للعميل بموعده قبل قدومه للصالون',
              icon: Bell,
              activeColor: 'text-emerald-600 bg-emerald-50 border-emerald-200'
            },
            {
              id: 'sendTomorrowBookingsToOwner',
              title: 'إرسال حجوزات الغد للمالك',
              desc: 'إرسال تقرير وملخص بجدول حجوزات ومواعيد اليوم التالي للمالك أو المدير',
              icon: User,
              activeColor: 'text-indigo-600 bg-indigo-50 border-indigo-200'
            },
            {
              id: 'sendBirthdayGreeting',
              title: 'إرسال تهنئة مخصصة بأعياد الميلاد',
              desc: 'إرسال رسائل تهنئة مميزة وهدايا خصم للعملاء في مناسبة أعياد ميلادهم',
              icon: Gift,
              activeColor: 'text-rose-600 bg-rose-50 border-rose-200'
            },
            {
              id: 'sendReactivationOffers',
              title: 'إرسال عروض للعملاء المنقطعين',
              desc: 'مراسلة العملاء الذين انقطعوا لفترة طويلة لتنشيطهم وتقديم عروض حصرية',
              icon: RefreshCw,
              activeColor: 'text-cyan-600 bg-cyan-50 border-cyan-200'
            }
          ];

          const TEMPLATE_TABS: {
            id: 'invoice' | 'booking' | 'advance' | 'reminder' | 'owner_tomorrow' | 'birthday' | 'reactivation';
            configKey: keyof WhatsAppNotificationsConfig;
            title: string;
            icon: any;
            tags: string[];
          }[] = [
            {
              id: 'invoice',
              configKey: 'invoiceTemplate',
              title: 'فاتورة العميل',
              icon: Receipt,
              tags: ['{clientName}', '{invoiceId}', '{date}', '{services}', '{total}', '{paid}', '{remaining}', '{remainingText}', '{currency}', '{salonName}']
            },
            {
              id: 'booking',
              configKey: 'bookingTemplate',
              title: 'تأكيد الحجز',
              icon: CalendarCheck,
              tags: ['{clientName}', '{bookingId}', '{date}', '{time}', '{services}', '{employeeName}', '{branchName}', '{salonAddress}', '{salonName}']
            },
            {
              id: 'booking_update',
              configKey: 'bookingUpdateTemplate',
              title: 'تعديل الحجز',
              icon: CalendarCheck,
              tags: ['{clientName}', '{bookingId}', '{date}', '{time}', '{services}', '{employeeName}', '{branchName}', '{salonAddress}', '{locationText}', '{salonName}']
            },
            {
              id: 'advance',
              configKey: 'advanceTemplate',
              title: 'سلفة الموظف',
              icon: Wallet,
              tags: ['{employeeName}', '{amount}', '{currency}', '{date}', '{treasury}', '{notesText}', '{salonName}']
            },
            {
              id: 'reminder',
              configKey: 'reminderTemplate',
              title: 'تذكير الموعد',
              icon: Bell,
              tags: ['{clientName}', '{date}', '{time}', '{services}', '{branchName}', '{salonName}']
            },
            {
              id: 'owner_tomorrow',
              configKey: 'ownerTomorrowTemplate',
              title: 'حجوزات الغد للمالك',
              icon: User,
              tags: ['{ownerName}', '{date}', '{bookingsCount}', '{branchName}', '{details}', '{salonName}']
            },
            {
              id: 'birthday',
              configKey: 'birthdayTemplate',
              title: 'أعياد الميلاد',
              icon: Gift,
              tags: ['{clientName}', '{discount}', '{salonName}']
            },
            {
              id: 'reactivation',
              configKey: 'reactivationTemplate',
              title: 'تنشيط المنقطعين',
              icon: RefreshCw,
              tags: ['{clientName}', '{offer}', '{phone}', '{salonName}']
            }
          ];

          const activeTemplateMeta = TEMPLATE_TABS.find(t => t.id === selectedWaTemplateTab) || TEMPLATE_TABS[0];
          const currentTemplateText = (waCfg as any)[activeTemplateMeta.configKey] ?? (DEFAULT_WHATSAPP_TEMPLATES as any)[activeTemplateMeta.configKey] ?? '';

          const handleInsertTag = (tag: string) => {
            const nextText = currentTemplateText ? (currentTemplateText + ' ' + tag) : tag;
            updateWaConfig(activeTemplateMeta.configKey, nextText);
          };

          const handleResetCurrentTemplate = () => {
            const defText = (DEFAULT_WHATSAPP_TEMPLATES as any)[activeTemplateMeta.configKey];
            updateWaConfig(activeTemplateMeta.configKey, defText);
          };

          return (
            <div className={`bg-white rounded-3xl p-6 border shadow-xs space-y-6 transition-all ${
              isWhatsappActive ? 'border-emerald-200' : 'border-slate-200 bg-slate-50/50'
            }`}>
              {/* Header with Enable/Disable Button and Switch */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div className="flex items-center gap-3">
                  <div className={`w-11 h-11 rounded-2xl flex items-center justify-center font-bold transition-colors ${
                    isWhatsappActive ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-400'
                  }`}>
                    <MessageSquare size={22} />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-black text-slate-800">بوابة وإعدادات رسائل الواتساب التلقائية (WhatsApp Gateway)</h3>
                      <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border inline-flex items-center gap-1.5 ${
                        isWhatsappActive 
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200' 
                          : 'bg-rose-50 text-rose-700 border-rose-200'
                      }`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${isWhatsappActive ? 'bg-emerald-500 animate-pulse' : 'bg-rose-500'}`} />
                        <span>{isWhatsappActive ? 'الخدمة مفعلة' : 'الخدمة معطلة'}</span>
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      إرسال الفواتير وتأكيدات الحجوزات والسلف وتذكيرات المواعيد ورسائل التنشيط آلياً لكل صالون وفرع
                    </p>
                  </div>
                </div>

                {/* زر التفعيل / إلغاء التفعيل والسويتش السريع */}
                <div className="flex items-center gap-2.5 self-end sm:self-auto">
                  <button
                    type="button"
                    onClick={() => handleUpdateSettings({ whatsappEnabled: !isWhatsappActive })}
                    className={`px-4 py-2 rounded-xl text-xs font-black transition-all flex items-center gap-1.5 cursor-pointer shadow-2xs ${
                      isWhatsappActive
                        ? 'bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 active:scale-95'
                        : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-500/20 active:scale-95'
                    }`}
                    title={isWhatsappActive ? 'إيقاف وتعطيل إرسال رسائل الواتساب' : 'تفعيل إرسال رسائل الواتساب'}
                  >
                    <Power size={14} />
                    <span>{isWhatsappActive ? 'إلغاء التفعيل' : 'تفعيل الواتساب'}</span>
                  </button>

                  <label className="relative inline-flex items-center cursor-pointer ml-1" title={isWhatsappActive ? 'الواتساب مفعل' : 'الواتساب معطل'}>
                    <input 
                      type="checkbox" 
                      className="sr-only peer"
                      checked={isWhatsappActive}
                      onChange={(e) => handleUpdateSettings({ whatsappEnabled: e.target.checked })}
                    />
                    <div className="w-10 h-5.5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full rtl:peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4.5 after:w-4.5 after:transition-all peer-checked:bg-emerald-600"></div>
                  </label>
                </div>
              </div>

              {/* تنبيه عند تعطيل الواتساب */}
              {!isWhatsappActive && (
                <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-2xl flex items-center gap-2.5 text-amber-900 text-xs font-bold animate-in fade-in">
                  <AlertTriangle size={18} className="text-amber-600 shrink-0" />
                  <span>خدمة الواتساب معطلة حالياً. لن يقوم النظام بإرسال أي رسائل تلقائية للفواتير أو الحجوزات أو السلف حتى تقوم بالضغط على "تفعيل الواتساب".</span>
                </div>
              )}

              {/* بطاقة العزل الأمني لحسابات الصالونات والفروع */}
              <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-2xl flex items-center justify-between text-xs text-slate-700">
                <div className="flex items-center gap-2">
                  <ShieldCheck size={16} className="text-emerald-600 shrink-0" />
                  <span><strong>أمان العزل والفروع:</strong> حساب الواتساب والجلسة معزولان تماماً ومخصصان حصرياً لهذا الصالون <strong>({settings.salonName || 'الصالون'})</strong> وفرعه الحالي. لا يتم مشاركة الجلسات بين الصالونات إطلاقاً.</span>
                </div>
                <span className="text-[10px] font-mono font-bold bg-white px-2 py-0.5 rounded border border-slate-200 text-slate-600">
                  {settings.salonCode || 'ISOLATED'}
                </span>
              </div>

              {/* بيانات ربط الجلسة ومفتاح API ورابط السيرفر evolution_api_url */}
              <div className={`grid grid-cols-1 md:grid-cols-2 gap-4 ${!isWhatsappActive ? 'opacity-60' : ''}`}>
                <div className="md:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <Globe size={14} className="text-emerald-600" />
                      <span>رابط سيرفر Evolution API المحدد في قاعدة البيانات (evolution_api_url) *</span>
                    </span>
                    <span className="text-[10px] text-slate-500 font-mono font-bold bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                      app_settings.evolution_api_url
                    </span>
                  </label>
                  <input 
                    type="url" 
                    value={settings.evolutionApiUrl ?? (settings as any).evolution_api_url ?? ''}
                    onChange={(e) => {
                      const val = e.target.value.trim();
                      handleUpdateSettings({
                        evolutionApiUrl: val,
                        evolution_api_url: val
                      });
                      try {
                        localStorage.setItem('smartcut_evolution_api_url', val);
                      } catch (err) {}
                    }}
                    placeholder="https://your-evolution-server.com أو http://localhost:8080"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-bold focus:border-emerald-600 outline-none"
                    dir="ltr"
                  />
                  <p className="text-[10px] text-slate-500 mt-1">
                    يتم اعتماد هذا الرابط المخزن في حقل <code className="text-emerald-700 bg-emerald-50 px-1 py-0.5 rounded font-mono font-bold">evolution_api_url</code> بجدول <code className="text-indigo-700 bg-indigo-50 px-1 py-0.5 rounded font-mono font-bold">app_settings</code> في سوبابيز لإرسال كافة رسائل الواتساب وفحص الاتصال.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">اسم الجلسة المخصصة لهذا الصالون (Instance Name) *</label>
                  <input 
                    type="text" 
                    value={settings.evolutionInstanceName ?? settings.waInstantName ?? ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      handleUpdateSettings({
                        evolutionInstanceName: val,
                        waInstantName: val
                      });
                    }}
                    placeholder="مثال: salon_smartcut_main"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-bold focus:border-emerald-600 outline-none"
                    dir="ltr"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">مفتاح API السري (API Key) *</label>
                  <input 
                    type="password" 
                    value={settings.evolutionApiKey ?? settings.waApiKey ?? ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      handleUpdateSettings({
                        evolutionApiKey: val,
                        waApiKey: val
                      });
                    }}
                    placeholder="••••••••••••••••"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono focus:border-emerald-600 outline-none"
                    dir="ltr"
                  />
                </div>
              </div>

              <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                <div className="text-xs text-slate-600 flex items-center gap-1.5">
                  <Sparkles size={14} className="text-amber-500 shrink-0" />
                  <span>تأكد من مطابقة اسم الجلسة ومفتاح API مع السيرفر المسجل لضمان إرسال الرسائل فور حدوث أي إجراء من الإجراءات المحددة بالأسفل.</span>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    if (!isWhatsappActive) {
                      alert('تنبيه: خدمة رسائل الواتساب معطلة حالياً في الإعدادات. يرجى الضغط على زر "تفعيل الواتساب" أولاً.');
                      return;
                    }
                    const activeUrl = EvolutionApiService.getBaseUrl(settings);
                    const res = await EvolutionApiService.checkConnection(settings);
                    if (res.connected) {
                      alert(`جلسة الواتساب متصلة بنجاح!\nالسيرفر المستخدم (evolution_api_url): ${activeUrl}\nرقم الواتساب المربوط: ${res.phone || 'متصل'}`);
                    } else {
                      alert(`حالة الاتصال: غير متصل\nالسيرفر المستخدم (evolution_api_url): ${activeUrl}\nالسبب: ${res.error || 'يرجى مراجعة اسم الجلسة ومفتاح API'}`);
                    }
                  }}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black px-4 py-2 rounded-xl flex items-center gap-1.5 shadow-sm cursor-pointer whitespace-nowrap active:scale-95"
                >
                  <Sparkles size={14} />
                  <span>فحص حالة الاتصال بالجلسة</span>
                </button>
              </div>

              {/* ============================================================ */}
              {/* خيارات ON / OFF لإشعارات الواتساب السبعة */}
              {/* ============================================================ */}
              {isWhatsappActive && (
                <div className="border-t border-slate-100 pt-5 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-black text-slate-800 flex items-center gap-2">
                        <span>خيارات إرسال رسائل الواتساب التلقائية (On / Off)</span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                          {WA_NOTIFICATION_ITEMS.filter(it => Boolean((waCfg as any)[it.id])).length} من 7 مفعل
                        </span>
                      </h4>
                      <p className="text-xs text-slate-500 mt-0.5">
                        قم بتشغيل الإشعارات التي ترغب في إرسالها تلقائياً عند حدوث المعاملة في النظام
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                    {WA_NOTIFICATION_ITEMS.map(item => {
                      const isItemEnabled = Boolean((waCfg as any)[item.id]);
                      const ItemIcon = item.icon;
                      return (
                        <div
                          key={item.id}
                          className={`p-3.5 rounded-2xl border transition-all flex flex-col justify-between gap-3 ${
                            isItemEnabled 
                              ? 'bg-white border-emerald-300 ring-2 ring-emerald-500/10 shadow-2xs' 
                              : 'bg-slate-50/70 border-slate-200 opacity-80'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2.5">
                              <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                                isItemEnabled ? item.activeColor : 'bg-slate-200 text-slate-400'
                              }`}>
                                <ItemIcon size={16} />
                              </div>
                              <div>
                                <h5 className="text-xs font-black text-slate-900">{item.title}</h5>
                                <p className="text-[11px] text-slate-500 line-clamp-2 mt-0.5">{item.desc}</p>
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                              isItemEnabled ? 'bg-emerald-50 text-emerald-700 font-black' : 'bg-slate-200 text-slate-500'
                            }`}>
                              {isItemEnabled ? 'مفعل (ON)' : 'معطل (OFF)'}
                            </span>

                            <label className="relative inline-flex items-center cursor-pointer">
                              <input 
                                type="checkbox" 
                                className="sr-only peer"
                                checked={isItemEnabled}
                                onChange={(e) => updateWaConfig(item.id, e.target.checked)}
                              />
                              <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full rtl:peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-emerald-600"></div>
                            </label>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* ============================================================ */}
              {/* قسم تعديل وتخصيص صيغ رسائل الواتساب */}
              {/* ============================================================ */}
              {isWhatsappActive && (
                <div className="border-t border-slate-100 pt-5 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-black text-slate-800 flex items-center gap-2">
                        <span>تخصيص وتعديل صيغ رسائل الواتساب</span>
                        <span className="text-[10px] bg-slate-100 text-slate-600 px-2 py-0.5 rounded-md font-bold">
                          قوالب قابلة للتعديل
                        </span>
                      </h4>
                      <p className="text-xs text-slate-500 mt-0.5">
                        يمكنك صياغة نص الرسالة حسب رغبتك واستخدام الوسوم الديناميكية ليتم استبدالها ببيانات العميل والفاتورة
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={handleResetCurrentTemplate}
                      className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer self-start sm:self-auto"
                      title="استعادة النص الافتراضي لهذا القالب"
                    >
                      <RotateCcw size={13} />
                      <span>استعادة الصيغة الافتراضية</span>
                    </button>
                  </div>

                  {/* تبويبات القوالب السبعة */}
                  <div className="flex flex-wrap gap-1.5 bg-slate-100/80 p-1.5 rounded-2xl border border-slate-200">
                    {TEMPLATE_TABS.map(tab => {
                      const isSelected = tab.id === selectedWaTemplateTab;
                      const TabIcon = tab.icon;
                      const isTriggerEnabled = Boolean((waCfg as any)[tab.id === 'owner_tomorrow' ? 'sendTomorrowBookingsToOwner' : tab.id === 'invoice' ? 'sendInvoiceToClient' : tab.id === 'booking' ? 'sendBookingToClient' : tab.id === 'booking_update' ? 'sendBookingUpdateToClient' : tab.id === 'advance' ? 'sendAdvanceToEmployee' : tab.id === 'reminder' ? 'sendBookingReminderToClient' : tab.id === 'birthday' ? 'sendBirthdayGreeting' : 'sendReactivationOffers']);

                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setSelectedWaTemplateTab(tab.id)}
                          className={`px-3 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer ${
                            isSelected 
                              ? 'bg-white text-emerald-800 shadow-xs border border-emerald-200 ring-1 ring-emerald-500/20' 
                              : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                          }`}
                        >
                          <TabIcon size={14} className={isSelected ? 'text-emerald-600' : 'text-slate-400'} />
                          <span>{tab.title}</span>
                          <span className={`w-2 h-2 rounded-full ${isTriggerEnabled ? 'bg-emerald-500' : 'bg-slate-300'}`} title={isTriggerEnabled ? 'مفعل' : 'معطل'} />
                        </button>
                      );
                    })}
                  </div>

                  {/* محرر القالب النشط */}
                  <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-3">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                        <activeTemplateMeta.icon size={15} className="text-emerald-600" />
                        <span>نص قالب رسالة ({activeTemplateMeta.title}):</span>
                      </label>
                      <span className="text-[10px] text-slate-500 font-bold">
                        انقر على أي وسم بالأسفل لإدراجه في النص تلقائياً
                      </span>
                    </div>

                    {/* الوسوم الديناميكية القابلة للنقر */}
                    <div className="flex flex-wrap gap-1.5 bg-white p-2.5 rounded-xl border border-slate-200/80">
                      <span className="text-[11px] font-bold text-slate-400 pl-1 self-center">الوسوم المتاحة:</span>
                      {activeTemplateMeta.tags.map(tag => (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => handleInsertTag(tag)}
                          className="px-2 py-0.5 bg-slate-100 hover:bg-emerald-50 hover:text-emerald-700 hover:border-emerald-300 text-slate-700 rounded-md text-[10px] font-mono font-bold border border-slate-200 transition-colors cursor-pointer"
                          title={`إدراج ${tag}`}
                        >
                          + {tag}
                        </button>
                      ))}
                    </div>

                    {/* مساحة النص المحررة */}
                    <textarea
                      rows={6}
                      value={currentTemplateText}
                      onChange={(e) => updateWaConfig(activeTemplateMeta.configKey, e.target.value)}
                      placeholder="اكتب نص رسالة الواتساب هنا..."
                      className="w-full bg-white border border-slate-300 rounded-xl p-3 text-xs font-bold leading-relaxed focus:border-emerald-600 focus:ring-1 focus:ring-emerald-500/20 outline-none transition-all resize-y"
                    />

                    {/* معاينة شكل الرسالة */}
                    <div className="p-3 bg-emerald-50/50 rounded-xl border border-emerald-100 text-xs space-y-1">
                      <p className="font-black text-emerald-900 text-[11px] flex items-center gap-1">
                        <Sparkles size={12} className="text-emerald-600" />
                        <span>معاينة حية لشكل الرسالة مع بيانات تجريبية:</span>
                      </p>
                      <div className="bg-white p-2.5 rounded-lg border border-emerald-200/60 font-mono text-[11px] whitespace-pre-wrap text-slate-800 leading-relaxed" dir="rtl">
                        {currentTemplateText
                          .replace(/{clientName}/g, 'محمد أحمد')
                          .replace(/{employeeName}/g, 'خالد السعيد')
                          .replace(/{ownerName}/g, 'أحمد المدير')
                          .replace(/{invoiceId}/g, 'INV-1024')
                          .replace(/{bookingId}/g, 'B-408')
                          .replace(/{date}/g, new Date().toISOString().split('T')[0])
                          .replace(/{time}/g, '04:30 م')
                          .replace(/{services}/g, 'قص شعر، عناية بالبشرة')
                          .replace(/{total}/g, '150.00')
                          .replace(/{paid}/g, '150.00')
                          .replace(/{remaining}/g, '0.00')
                          .replace(/{remainingText}/g, '')
                          .replace(/{amount}/g, '500.00')
                          .replace(/{treasury}/g, 'خزنة كاش الدرج')
                          .replace(/{notesText}/g, '📝 سلفة على حساب راتب الشهر')
                          .replace(/{branchName}/g, 'الفرع الرئيسي')
                          .replace(/{salonAddress}/g, settings.address || 'شارع التحلية')
                          .replace(/{currency}/g, settings.currency || 'ر.س')
                          .replace(/{salonName}/g, settings.salonName || 'صالون سمارت كت')
                          .replace(/{bookingsCount}/g, '6')
                          .replace(/{details}/g, '1. 02:00 م - أحمد علي (قص شعر)\n2. 03:30 م - عمر سالم (تنظيف بشرة)')
                          .replace(/{discount}/g, '20')
                          .replace(/{offer}/g, 'خصم خاص 20% على باقة العناية الشاملة')
                          .replace(/{phone}/g, settings.phone || '0500000000')
                        }
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })()}
          </div>
        )}

        {/* TAB 7: Backup & Data */}
        {activeTab === 'backup' && (
          <div className="space-y-5 animate-in fade-in duration-200">
        {/* SYSTEM BACKUP & RESTORE SECTION */}
        <div className="bg-white rounded-3xl p-6 border-2 border-indigo-200/80 shadow-md space-y-6">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-indigo-600 text-white flex items-center justify-center font-black shadow-sm">
                <Database size={20} />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900">
                  النسخ الاحتياطي واستعادة كافة البيانات والإعدادات
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  حفظ وتنزيل جميع بيانات النظام في ملف واحد بسيط (.json) واستعادتها في أي وقت بنقرة زر واحدة
                </p>
              </div>
            </div>
            <span className="text-[11px] font-black bg-indigo-50 text-indigo-700 border border-indigo-200 px-3 py-1 rounded-full flex items-center gap-1.5">
              <Package size={12} />
              <span>ملف شامل واحد</span>
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* 1. EXPORT / BACKUP CARD */}
            <div className="bg-slate-50 p-5 rounded-2xl border border-slate-200 flex flex-col justify-between space-y-4">
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-800 flex items-center justify-center font-bold">
                    <Download size={16} />
                  </div>
                  <div>
                    <h4 className="text-sm font-extrabold text-slate-900">سحب نسخة احتياطية للبيانات</h4>
                    <p className="text-[11px] text-emerald-700 font-bold flex items-center gap-1">
                      <Building2 size={12} />
                      <span>الفرع النشط: {branches.find(b => b.id === activeBranchId)?.name || settings.salonName}</span>
                    </p>
                  </div>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  تنزيل ملف نسخة احتياطية معزول يحتوي على إعدادات وبيانات هذا الفرع فقط (الفواتير، المعاملات، الخدمات، المنتجات، الموظفين، الحجوزات، الخزائن).
                </p>
              </div>

              <div className="space-y-2 pt-2">
                <button
                  type="button"
                  onClick={() => handleExportFullBackup('branch')}
                  className="w-full bg-emerald-700 hover:bg-emerald-800 text-white py-3 rounded-xl text-xs font-black flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer"
                >
                  <Download size={15} />
                  <span>سحب نسخة احتياطية لفرع ({branches.find(b => b.id === activeBranchId)?.name || settings.salonName}) فقط (.json)</span>
                </button>

                {isOwnerOrProgrammer && (
                  <button
                    type="button"
                    onClick={() => handleExportFullBackup('full')}
                    className="w-full bg-slate-900 hover:bg-slate-800 text-white py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-2 shadow-xs transition-all cursor-pointer border border-slate-700"
                  >
                    <Download size={14} />
                    <span>سحب نسخة احتياطية شاملة لكافة الفروع (المالك)</span>
                  </button>
                )}
              </div>
            </div>

            {/* 2. IMPORT / RESTORE CARD */}
            <div className="bg-slate-50 p-5 rounded-2xl border border-slate-200 flex flex-col justify-between space-y-4">
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center font-bold">
                    <Upload size={16} />
                  </div>
                  <h4 className="text-sm font-extrabold text-slate-900">استعادة البيانات من ملف</h4>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  استرجاع كافة البيانات والإعدادات المحفوظة مسبقاً في حال حدوث أي مشكلة أو للانتقال إلى جهاز آخر.
                </p>
              </div>

              {/* Upload Input */}
              <div className="relative">
                <input
                  type="file"
                  accept=".json, application/json"
                  onChange={handleSelectBackupFile}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                />
                <div className="border border-dashed border-slate-300 hover:border-indigo-500 bg-white rounded-xl p-3 text-center transition-colors">
                  <p className="text-xs font-bold text-slate-700 truncate">
                    {restoreFileName ? `الملف: ${restoreFileName}` : 'اضغط لاختيار ملف النسخة الاحتياطية (.json)'}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Restore Error Notice */}
          {restoreError && (
            <div className="bg-rose-50 border border-rose-200 text-rose-700 p-3 rounded-xl text-xs font-bold flex items-center gap-2">
              <AlertTriangle size={16} />
              <span>{restoreError}</span>
            </div>
          )}

          {/* Restore Confirmation Box (When File is selected) */}
          {restoreDataPreview && (
            <div className="bg-amber-50 border-2 border-amber-300 rounded-2xl p-5 space-y-4 animate-in fade-in duration-300">
              <div className="flex items-center justify-between border-b border-amber-200 pb-3">
                <div className="flex items-center gap-2 text-amber-900 font-black text-sm">
                  <FileCheck size={18} />
                  <span>معاينة محتويات ملف النسخة الاحتياطية</span>
                </div>
                <span className="text-[11px] text-amber-700 font-mono">
                  تاريخ النسخة: {new Date(restoreDataPreview.exportedAt).toLocaleString('ar-SA')}
                </span>
              </div>

              {/* Counts Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2 text-center text-xs">
                <div className="bg-white p-2 rounded-xl border border-amber-200">
                  <span className="text-slate-400 block text-[10px]">الخدمات</span>
                  <span className="font-mono font-black text-slate-900">{restoreDataPreview.servicesCount}</span>
                </div>
                <div className="bg-white p-2 rounded-xl border border-amber-200">
                  <span className="text-slate-400 block text-[10px]">المنتجات</span>
                  <span className="font-mono font-black text-slate-900">{restoreDataPreview.productsCount}</span>
                </div>
                <div className="bg-white p-2 rounded-xl border border-amber-200">
                  <span className="text-slate-400 block text-[10px]">العملاء</span>
                  <span className="font-mono font-black text-slate-900">{restoreDataPreview.clientsCount}</span>
                </div>
                <div className="bg-white p-2 rounded-xl border border-amber-200">
                  <span className="text-slate-400 block text-[10px]">الفواتير</span>
                  <span className="font-mono font-black text-slate-900">{restoreDataPreview.invoicesCount}</span>
                </div>
                <div className="bg-white p-2 rounded-xl border border-amber-200">
                  <span className="text-slate-400 block text-[10px]">الموظفين</span>
                  <span className="font-mono font-black text-slate-900">{restoreDataPreview.employeesCount}</span>
                </div>
                <div className="bg-white p-2 rounded-xl border border-amber-200">
                  <span className="text-slate-400 block text-[10px]">العمليات</span>
                  <span className="font-mono font-black text-slate-900">{restoreDataPreview.transactionsCount}</span>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pt-2">
                <p className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                  <AlertTriangle size={15} className="text-amber-600 shrink-0" />
                  تحذير: استعادة النسخة الاحتياطية ستستبدل البيانات الحالية بكامل محتويات الملف.
                </p>
                <div className="flex gap-2 w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={() => {
                      setRestoreDataPreview(null);
                      setRestoreFileName('');
                    }}
                    className="flex-1 sm:flex-none px-4 py-2 rounded-xl text-xs font-bold text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 cursor-pointer"
                  >
                    إلغاء
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmRestore}
                    className="flex-1 sm:flex-none px-4 py-2 rounded-xl text-xs font-black text-white bg-amber-600 hover:bg-amber-700 shadow-sm flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCcw size={14} />
                    <span>تأكيد استعادة البيانات</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
          </div>
        )}

        {/* Bottom Quick Save Bar */}
        <div className="flex items-center justify-between bg-white rounded-2xl p-4 border border-slate-200/80 shadow-xs mt-2">
          <div className="flex items-center gap-2 text-xs text-slate-500 font-bold">
            <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block animate-pulse"></span>
            <span>يتم تطبيق وتثبيت التعديلات فور النقر على زر الحفظ</span>
          </div>
          <button 
            type="button"
            onClick={handleSave} 
            className="bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2.5 rounded-xl text-xs font-black flex items-center gap-2 shadow-md shadow-indigo-600/20 transition-all active:scale-95 cursor-pointer"
          >
            <Save size={16} />
            <span>حفظ كافة التغييرات</span>
          </button>
        </div>
      </div>

        {/* Modal: Add New Branch */}
        {isOwnerOrProgrammer && showAddBranchModal && (
          <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-2xl p-6 max-w-lg w-full shadow-2xl border border-slate-200 animate-in fade-in max-h-[92vh] overflow-y-auto custom-scrollbar">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
                <h3 className="font-bold text-sm text-slate-800 flex items-center gap-2">
                  <Building2 size={18} className="text-indigo-600" />
                  <span>طلب تسجيل فرع جديد للصالون</span>
                </h3>
                <button 
                  type="button" 
                  onClick={() => setShowAddBranchModal(false)}
                  className="text-slate-400 hover:text-slate-600"
                >
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleCreateBranch} className="space-y-3">
                <div className="bg-amber-50 border border-amber-200 p-3 rounded-xl text-xs text-amber-900 font-bold flex items-start gap-2">
                  <Clock size={14} className="text-amber-700 shrink-0 mt-0.5" />
                  <p>ملاحظة: بعد إضافة الفرع، سيكون بحالة <strong>بانتظار التفعيل</strong> لحين اعتماده من إدارة المنظومة (المبرمج الرئيسي).</p>
                </div>

                {/* Country Selection (Auto configures currency & VAT) */}
                <div className="bg-indigo-50/70 border border-indigo-200 p-3.5 rounded-xl space-y-3">
                  <div>
                    <label className="block text-xs font-bold text-indigo-950 mb-1 flex items-center gap-1.5">
                      <Globe size={14} className="text-indigo-600" />
                      <span>دولة الفرع (تحدد العملة ونسبة الضريبة تلقائياً) *</span>
                    </label>
                    <select
                      value={newBranchData.country}
                      onChange={e => handleCountryChangeForNewBranch(e.target.value)}
                      className="w-full bg-white border border-indigo-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 focus:border-indigo-600 outline-none shadow-2xs"
                    >
                      {Object.keys(COUNTRY_CURRENCY_MAP).map(cName => (
                        <option key={cName} value={cName}>{cName}</option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-indigo-900 mb-1">رمز العملة المحدد</label>
                      <input
                        type="text"
                        value={newBranchData.currency}
                        onChange={e => setNewBranchData({ ...newBranchData, currency: e.target.value })}
                        className="w-full bg-white border border-indigo-200 rounded-xl px-3 py-1.5 text-xs font-bold font-mono text-indigo-700 outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-indigo-900 mb-1">نسبة الضريبة القياسية %</label>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="0.1"
                        value={newBranchData.vatRate}
                        onChange={e => setNewBranchData({ ...newBranchData, vatRate: Number(e.target.value) })}
                        className="w-full bg-white border border-indigo-200 rounded-xl px-3 py-1.5 text-xs font-bold font-mono text-indigo-700 outline-none"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-indigo-950">
                      <input
                        type="checkbox"
                        checked={newBranchData.vatEnabled}
                        onChange={e => setNewBranchData({ ...newBranchData, vatEnabled: e.target.checked })}
                        className="w-4 h-4 text-indigo-600 rounded border-indigo-300 focus:ring-indigo-500"
                      />
                      <span>تطبيق واحتساب الضريبة على فواتير هذا الفرع</span>
                    </label>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">اسم الفرع *</label>
                  <input
                    type="text"
                    required
                    placeholder="مثال: فرع التحلية، فرع الشيخ زايد، فرع السالمية"
                    value={newBranchData.name}
                    onChange={e => setNewBranchData({ ...newBranchData, name: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold focus:border-indigo-600 outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">المدينة</label>
                    <input
                      type="text"
                      placeholder="مثال: جدة، القاهرة، دبي..."
                      value={newBranchData.city}
                      onChange={e => setNewBranchData({ ...newBranchData, city: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold focus:border-indigo-600 outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">الرقم الضريبي المستقل (إن وجد)</label>
                    <input
                      type="text"
                      placeholder="الرقم الضريبي للفرع..."
                      value={newBranchData.taxNumber}
                      onChange={e => setNewBranchData({ ...newBranchData, taxNumber: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold focus:border-indigo-600 outline-none"
                      dir="ltr"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">رقم الهاتف والتواصل</label>
                  <input
                    type="tel"
                    placeholder="0500000000"
                    value={newBranchData.phone}
                    onChange={e => setNewBranchData({ ...newBranchData, phone: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold focus:border-indigo-600 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">العنوان التفصيلي</label>
                  <input
                    type="text"
                    placeholder="الشارع، الحي، المعلم القريب..."
                    value={newBranchData.address}
                    onChange={e => setNewBranchData({ ...newBranchData, address: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold focus:border-indigo-600 outline-none"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setShowAddBranchModal(false)}
                    className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 transition-colors"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 transition-colors shadow-md shadow-indigo-600/30"
                  >
                    إرسال طلب إضافة الفرع
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Modal: Copy & Customize Services to Branch */}
        {showCopyServicesModal && newlyCreatedBranch && (
          <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-3 sm:p-4 animate-in fade-in">
            <div className="bg-white rounded-3xl max-w-2xl sm:max-w-4xl w-full shadow-2xl border border-slate-200 flex flex-col max-h-[92vh] overflow-hidden">
              
              {/* Header */}
              <div className="p-4 sm:p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50/80">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0">
                    <Copy size={20} />
                  </div>
                  <div>
                    <h3 className="font-extrabold text-sm sm:text-base text-slate-800">
                      نسخ وتخصيص الخدمات للفرع
                    </h3>
                    <div className="flex items-center gap-2 mt-0.5 text-xs text-slate-500 font-semibold">
                      <span>الفرع المستهدف:</span>
                      <span className="font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-md border border-indigo-200">
                        {newlyCreatedBranch.name} ({newlyCreatedBranch.code})
                      </span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleSkipCopyServices}
                  className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-200/60 transition-colors cursor-pointer"
                  title="إغلاق وتخطي"
                >
                  <X size={20} />
                </button>
              </div>

              {/* Instructions Banner */}
              <div className="px-4 sm:px-6 py-2.5 bg-indigo-50/60 border-b border-indigo-100 flex flex-wrap items-center justify-between gap-2 text-xs text-indigo-950 font-medium">
                <p>
                  الخدمات المنسوخة ستصبح <strong className="text-indigo-700 font-black">مستقلة تماماً</strong> عن الفرع الأصلي ويمكنك تعديل أسعارها الآن مباشرة أو لاحقاً.
                </p>
                <span className="shrink-0 bg-indigo-600 text-white font-bold px-2.5 py-0.5 rounded-full text-[11px]">
                  محدد: {selectedCopyServiceIds.length} من {availableMainServicesForCopy.length}
                </span>
              </div>

              {/* Source Branch & Bulk Pricing Toolbar */}
              <div className="p-3 sm:p-4 border-b border-slate-100 space-y-3 bg-white">
                
                {/* Source Branch Selector */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 bg-slate-50 rounded-2xl border border-slate-200">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
                    <Building2 size={16} className="text-indigo-600 shrink-0" />
                    <span>نسخ الخدمات من مصدر:</span>
                  </div>
                  <select
                    value={copySourceBranchId}
                    onChange={e => handleSourceBranchChange(e.target.value)}
                    className="bg-white border border-slate-200 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-800 outline-none focus:border-indigo-600 cursor-pointer shadow-2xs"
                  >
                    <option value="main">الفرع الرئيسي {mainBranch ? `(${mainBranch.name})` : ''}</option>
                    {salonBranches.filter(b => !b.isMain && b.id !== newlyCreatedBranch.id).map(b => (
                      <option key={b.id} value={b.id}>فرع: {b.name} ({b.code})</option>
                    ))}
                    <option value="all">كافة خدمات الصالون (من جميع الفروع)</option>
                  </select>
                </div>

                {/* Bulk Pricing Tools */}
                <div className="flex flex-wrap items-center justify-between gap-2 p-2 bg-indigo-50/50 rounded-xl border border-indigo-100 text-xs">
                  <span className="text-indigo-950 font-bold flex items-center gap-1.5 text-[11px]">
                    <DollarSign size={13} className="text-indigo-600" />
                    <span>تعديل سريع لأسعار الخدمات المحددة:</span>
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const pct = prompt('أدخل نسبة التعديل بالـ % (مثال: 10 لزيادة الأسعار 10%، أو -10 لتخفيضها 10%):');
                        if (pct === null) return;
                        const num = parseFloat(pct);
                        if (isNaN(num)) return;
                        setCustomCopyPrices(prev => {
                          const next = { ...prev };
                          for (const s of availableMainServicesForCopy) {
                            if (selectedCopyServiceIds.includes(s.id)) {
                              const base = prev[s.id] !== undefined ? prev[s.id] : s.price;
                              next[s.id] = Math.max(0, Math.round(base * (1 + num / 100)));
                            }
                          }
                          return next;
                        });
                      }}
                      className="px-2.5 py-1 bg-white hover:bg-indigo-50 text-indigo-700 font-bold rounded-lg border border-indigo-200 text-[11px] cursor-pointer shadow-2xs flex items-center gap-1"
                    >
                      <Percent size={11} />
                      <span>تطبيق نسبة %</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const val = prompt(`أدخل المبلغ المطلوب إضافته أو خصمه لكل خدمة بـ (${settings.currency}) (مثال: 15 أو -10):`);
                        if (val === null) return;
                        const num = parseFloat(val);
                        if (isNaN(num)) return;
                        setCustomCopyPrices(prev => {
                          const next = { ...prev };
                          for (const s of availableMainServicesForCopy) {
                            if (selectedCopyServiceIds.includes(s.id)) {
                              const base = prev[s.id] !== undefined ? prev[s.id] : s.price;
                              next[s.id] = Math.max(0, base + num);
                            }
                          }
                          return next;
                        });
                      }}
                      className="px-2.5 py-1 bg-white hover:bg-indigo-50 text-indigo-700 font-bold rounded-lg border border-indigo-200 text-[11px] cursor-pointer shadow-2xs"
                    >
                      <span>مبلغ ثابت (+ / -)</span>
                    </button>
                    {Object.keys(customCopyPrices).length > 0 && (
                      <button
                        type="button"
                        onClick={() => setCustomCopyPrices({})}
                        className="px-2 py-1 text-rose-600 hover:text-rose-700 text-[11px] font-bold cursor-pointer"
                        title="إلغاء التعديلات والعودة للأسعار الأصلية"
                      >
                        استعادة الأسعار الأصلية
                      </button>
                    )}
                  </div>
                </div>

                {/* Search & Selection Controls */}
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2">
                  <div className="relative flex-1">
                    <input
                      type="text"
                      placeholder="البحث باسم الخدمة..."
                      value={copyServicesSearch}
                      onChange={e => setCopyServicesSearch(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-800 focus:border-indigo-600 outline-none pr-8"
                    />
                    <Scissors size={14} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleSelectAllCopyServices}
                      className="flex-1 sm:flex-none px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 text-slate-700 border border-slate-200 transition-colors cursor-pointer"
                    >
                      تحديد الكل
                    </button>
                    <button
                      type="button"
                      onClick={handleDeselectAllCopyServices}
                      className="flex-1 sm:flex-none px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-600 border border-slate-200 transition-colors cursor-pointer"
                    >
                      إلغاء التحديد
                    </button>
                  </div>
                </div>

                {categories && categories.length > 0 && (
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar text-xs">
                    <button
                      type="button"
                      onClick={() => setCopyServicesCategory('all')}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all shrink-0 cursor-pointer ${
                        copyServicesCategory === 'all'
                          ? 'bg-indigo-600 text-white shadow-2xs'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      كافة التصنيفات
                    </button>
                    {categories.map(cat => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setCopyServicesCategory(cat.id)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all shrink-0 cursor-pointer ${
                          copyServicesCategory === cat.id
                            ? 'bg-indigo-600 text-white shadow-2xs'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {cat.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Services List / Cards */}
              <div className="flex-1 overflow-y-auto p-4 sm:p-5 custom-scrollbar bg-slate-50/50">
                {availableMainServicesForCopy.length === 0 ? (
                  <div className="py-12 text-center text-slate-400">
                    <Scissors size={32} className="mx-auto mb-2 opacity-40" />
                    <p className="text-xs font-bold">لا توجد خدمات في هذا المصدر لنسخها.</p>
                  </div>
                ) : filteredCopyServices.length === 0 ? (
                  <div className="py-12 text-center text-slate-400">
                    <Scissors size={32} className="mx-auto mb-2 opacity-40" />
                    <p className="text-xs font-bold">لا توجد خدمات مطابقة لمعايير البحث.</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {filteredCopyServices.map(srv => {
                      const isSelected = selectedCopyServiceIds.includes(srv.id);
                      const currentPrice = customCopyPrices[srv.id] !== undefined ? customCopyPrices[srv.id] : srv.price;
                      const isPriceModified = customCopyPrices[srv.id] !== undefined && customCopyPrices[srv.id] !== srv.price;

                      return (
                        <div
                          key={srv.id}
                          onClick={() => handleToggleCopyService(srv.id)}
                          className={`p-3 rounded-2xl border transition-all cursor-pointer flex items-center justify-between gap-3 select-none ${
                            isSelected
                              ? 'bg-indigo-50/90 border-indigo-400 shadow-xs ring-1 ring-indigo-200'
                              : 'bg-white border-slate-200/90 hover:border-slate-300 opacity-70'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => handleToggleCopyService(srv.id)}
                              className="w-4 h-4 rounded text-indigo-600 accent-indigo-600 cursor-pointer shrink-0"
                            />
                            <div className="min-w-0">
                              <h4 className="text-xs font-bold text-slate-800 truncate">
                                {srv.name}
                              </h4>
                              <div className="flex items-center gap-1.5 mt-0.5 text-[11px] text-slate-500 font-mono">
                                <span>{srv.durationMinutes || 30} د</span>
                                {srv.categoryId && (
                                  <>
                                    <span>•</span>
                                    <span className="truncate max-w-[100px] text-slate-400">
                                      {categories?.find(c => c.id === srv.categoryId)?.name || srv.categoryId}
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* Editable Price Input for Target Branch */}
                          <div 
                            className="flex flex-col items-end shrink-0 gap-1"
                            onClick={e => e.stopPropagation()}
                          >
                            <div className="flex items-center gap-1">
                              <span className="text-[10px] font-bold text-slate-400">السعر للفرع:</span>
                              <input
                                type="number"
                                min="0"
                                step="1"
                                value={currentPrice}
                                onChange={e => {
                                  const val = Number(e.target.value);
                                  setCustomCopyPrices(prev => ({
                                    ...prev,
                                    [srv.id]: isNaN(val) ? 0 : val
                                  }));
                                }}
                                className={`w-20 px-2 py-1 text-xs font-black rounded-lg text-center outline-none border font-mono transition-all shadow-2xs ${
                                  isPriceModified 
                                    ? 'bg-amber-50 border-amber-300 text-amber-900 focus:border-amber-500' 
                                    : 'bg-white border-slate-200 text-indigo-700 focus:border-indigo-600'
                                }`}
                              />
                              <span className="text-[10px] font-bold text-slate-500">{settings.currency}</span>
                            </div>
                            {isPriceModified && (
                              <div className="text-[10px] font-bold text-amber-700 bg-amber-50/80 px-1.5 py-0.2 rounded border border-amber-200 font-mono">
                                الأصلي: {srv.price}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Footer */}
              <div className="p-3.5 sm:p-4 bg-white border-t border-slate-100 flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={handleSkipCopyServices}
                  disabled={isCopyingServices}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 transition-colors cursor-pointer"
                >
                  إلغاء / تخطي
                </button>

                <button
                  type="button"
                  onClick={handleExecuteCopyServices}
                  disabled={isCopyingServices || selectedCopyServiceIds.length === 0}
                  className="px-5 py-2.5 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 transition-all shadow-md shadow-indigo-600/30 flex items-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isCopyingServices ? (
                    <>
                      <RefreshCw size={14} className="animate-spin" />
                      <span>جاري النسخ والحفظ المستقل...</span>
                    </>
                  ) : (
                    <>
                      <Copy size={14} />
                      <span>حفظ ونسخ ({selectedCopyServiceIds.length}) خدمة مستقلة للفرع</span>
                    </>
                  )}
                </button>
              </div>

            </div>
          </div>
        )}

    </div>
  );
}
