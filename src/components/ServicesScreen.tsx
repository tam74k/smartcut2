import { useState, useMemo, useEffect } from 'react';
import { Category, ServiceItem, Branch, getServicePrice } from '../types';
import { 
  Plus, Edit, Trash2, X, Check, Search, FileSpreadsheet, Download, Upload, 
  AlertCircle, Sparkles, Image as ImageIcon, Camera, Loader2, Scissors, 
  ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Target, Zap, Gift, Star, Clock, Building2
} from 'lucide-react';
import { downloadServicesTemplate, readExcelFile } from '../utils/excelHelper';
import { compressServiceImage } from '../utils/imageUpload';
import { DB } from '../services/db';

export function ServicesScreen({ 
  settings, 
  activeBranchId,
  branches = [],
  services, 
  setServices, 
  categories, 
  setCategories 
}: { 
  settings: any;
  activeBranchId?: string;
  branches?: Branch[];
  services: ServiceItem[]; 
  setServices: (s: ServiceItem[]) => void; 
  categories: Category[]; 
  setCategories: (c: Category[]) => void; 
}) {
  
  const calculateVatDetails = (price: number) => {
    if (!settings.vatEnabled) return { base: price, tax: 0 };
    const base = price / (1 + settings.vatRate / 100);
    const tax = price - base;
    return { base, tax };
  };

  const COLOR_PRESETS = [
    { name: 'زمردي فاخر', value: '#10b981' },
    { name: 'أزرق كلاسيكي', value: '#3b82f6' },
    { name: 'بنفسجي ملكي', value: '#8b5cf6' },
    { name: 'عنبري دافئ', value: '#f59e0b' },
    { name: 'وردي أنيق', value: '#ec4899' },
    { name: 'سماوي بحري', value: '#06b6d4' },
    { name: 'أحمر قرمزي', value: '#ef4444' },
    { name: 'كحلي داكن', value: '#1e293b' }
  ];

  const [activeTab, setActiveTab] = useState<'services' | 'categories'>('services');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<string>('all');
  const [selectedBranchFilter, setSelectedBranchFilter] = useState<string>('all');

  // Excel Import State
  const [showImportModal, setShowImportModal] = useState(false);
  const [importedRows, setImportedRows] = useState<any[]>([]);
  const [importFileName, setImportFileName] = useState('');
  const [importError, setImportError] = useState('');

  // Service Form State
  const [showServiceModal, setShowServiceModal] = useState(false);
  const [editingService, setEditingService] = useState<ServiceItem | null>(null);
  const [showAddCategoryInline, setShowAddCategoryInline] = useState(false);
  const [newCategoryInlineName, setNewCategoryInlineName] = useState('');
  
  // Image Upload State
  const [isCompressingImage, setIsCompressingImage] = useState(false);
  const [isSavingService, setIsSavingService] = useState(false);
  const [serviceImageFile, setServiceImageFile] = useState<File | null>(null);
  const [serviceImagePreview, setServiceImagePreview] = useState<string>('');
  const [serviceImageSizeKb, setServiceImageSizeKb] = useState<number>(0);

  const [serviceFormData, setServiceFormData] = useState<Partial<ServiceItem>>({
    name: '', price: 0, categoryId: '', isActive: true, type: 'service', isPriority: false, cardColor: '#10b981', imageUrl: ''
  });

  // Category Form State
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [categoryFormData, setCategoryFormData] = useState<Partial<Category>>({ name: '' });

  // Get valid service categories (excluding the global 'all' filter tab)
  const validServiceCategories = useMemo(() => {
    return categories.filter(c => c.id !== 'all' && (!c.type || c.type === 'service'));
  }, [categories]);

  // Filtered Services based on search, category and branch
  const filteredServices = useMemo(() => {
    return services.filter(service => {
      const matchesSearch = service.name.toLowerCase().includes(searchQuery.toLowerCase());
      if (!matchesSearch) return false;
      
      // Category filter
      if (selectedCategoryFilter !== 'all') {
        const catObj = categories.find(c => c.id === selectedCategoryFilter);
        const matchesCat = service.categoryId === selectedCategoryFilter || (catObj && service.categoryId === catObj.name);
        if (!matchesCat) return false;
      }

      // Branch filter (when salon has multiple branches)
      if (branches && branches.length > 1 && selectedBranchFilter !== 'all') {
        const srvBranch = service.branchId || (service as any).branchCode;
        if (selectedBranchFilter === 'general') {
          if (srvBranch) return false;
        } else {
          const b = branches.find(br => br.id === selectedBranchFilter || br.code === selectedBranchFilter);
          const matchesBranch = srvBranch === selectedBranchFilter || (b && (srvBranch === b.id || srvBranch === b.code));
          if (!matchesBranch) return false;
        }
      }

      return true;
    });
  }, [services, searchQuery, selectedCategoryFilter, categories, branches, selectedBranchFilter]);

  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(20);

  // إعادة ضبط الصفحة إلى 1 عند تغيير البحث أو التصنيف أو الفرع
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, selectedCategoryFilter, selectedBranchFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredServices.length / itemsPerPage));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedServices = useMemo(() => {
    const start = (safePage - 1) * itemsPerPage;
    return filteredServices.slice(start, start + itemsPerPage);
  }, [filteredServices, safePage, itemsPerPage]);

  const renderPagination = (position: 'top' | 'bottom') => {
    if (filteredServices.length === 0) return null;

    const startItem = (safePage - 1) * itemsPerPage + 1;
    const endItem = Math.min(safePage * itemsPerPage, filteredServices.length);

    const getPageNumbers = () => {
      if (totalPages <= 7) {
        return Array.from({ length: totalPages }, (_, i) => i + 1);
      }
      const pages: (number | string)[] = [];
      if (safePage <= 4) {
        pages.push(1, 2, 3, 4, 5, '...', totalPages);
      } else if (safePage >= totalPages - 3) {
        pages.push(1, '...', totalPages - 4, totalPages - 3, totalPages - 2, totalPages - 1, totalPages);
      } else {
        pages.push(1, '...', safePage - 1, safePage, safePage + 1, '...', totalPages);
      }
      return pages;
    };

    return (
      <div className={`p-3 bg-slate-50/80 flex flex-wrap items-center justify-between gap-3 text-xs font-bold text-slate-600 ${
        position === 'top' ? 'border-b border-slate-200' : 'border-t border-slate-200'
      }`}>
        {/* معلومات الصفوف واختيار عدد العناصر */}
        <div className="flex flex-wrap items-center gap-2">
          <span>عرض</span>
          <span className="text-slate-900 font-black">{startItem} - {endItem}</span>
          <span>من إجمالي</span>
          <span className="px-2 py-0.5 bg-primary/10 text-primary font-black rounded-lg">
            {filteredServices.length}
          </span>
          <span>خدمة</span>

          <span className="text-slate-300 mx-1 hidden sm:inline">|</span>
          <div className="flex items-center gap-1.5">
            <span className="text-slate-500">لكل صفحة:</span>
            <select
              value={itemsPerPage}
              onChange={(e) => {
                setItemsPerPage(Number(e.target.value));
                setCurrentPage(1);
              }}
              className="bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs font-black text-slate-700 outline-none focus:border-primary cursor-pointer shadow-2xs"
            >
              <option value={10}>10</option>
              <option value={20}>20</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
            </select>
          </div>
        </div>

        {/* أزرار التنقل */}
        <div className="flex items-center gap-1">
          <button
            onClick={() => setCurrentPage(1)}
            disabled={safePage <= 1}
            className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
            title="الصفحة الأولى"
          >
            <ChevronsRight size={14} />
          </button>
          <button
            onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
            disabled={safePage <= 1}
            className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed transition-colors flex items-center gap-1 cursor-pointer"
            title="الصفحة السابقة"
          >
            <ChevronRight size={14} />
            <span className="hidden sm:inline">السابق</span>
          </button>

          <div className="flex items-center gap-1 mx-1">
            {getPageNumbers().map((p, idx) => {
              if (p === '...') {
                return (
                  <span key={`ellipsis-${idx}`} className="px-1 text-slate-400 font-bold">...</span>
                );
              }
              const isCurrent = p === safePage;
              return (
                <button
                  key={`page-${p}`}
                  onClick={() => setCurrentPage(Number(p))}
                  className={`min-w-[28px] h-7 px-1.5 rounded-lg text-xs font-black transition-all cursor-pointer ${
                    isCurrent
                      ? 'bg-primary text-white shadow-xs'
                      : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
                  }`}
                >
                  {p}
                </button>
              );
            })}
          </div>

          <button
            onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
            disabled={safePage >= totalPages}
            className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed transition-colors flex items-center gap-1 cursor-pointer"
            title="الصفحة التالية"
          >
            <span className="hidden sm:inline">التالي</span>
            <ChevronLeft size={14} />
          </button>
          <button
            onClick={() => setCurrentPage(totalPages)}
            disabled={safePage >= totalPages}
            className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
            title="الصفحة الأخيرة"
          >
            <ChevronsLeft size={14} />
          </button>
        </div>
      </div>
    );
  };

  // Helper to open Add Service modal with a valid default category
  const handleOpenAddService = () => {
    setEditingService(null);
    setServiceImageFile(null);
    setServiceImagePreview('');
    setServiceImageSizeKb(0);
    let defaultCatId = validServiceCategories[0]?.id || '';
    if (!defaultCatId) {
      // If no category exists yet, create default one
      const defaultCat: Category = {
        id: 'C-' + Math.random().toString(36).substr(2, 9),
        name: 'خدمات عامة',
        type: 'service'
      };
      setCategories([...categories, defaultCat]);
      defaultCatId = defaultCat.id;
    }
    setServiceFormData({ 
      name: '', 
      price: 0, 
      categoryId: defaultCatId, 
      isActive: true, 
      type: 'service',
      durationMinutes: 30,
      cashbackPercentage: 0,
      commissionableAmount: undefined,
      price2: undefined,
      price3: undefined,
      branchId: (selectedBranchFilter !== 'all' && selectedBranchFilter !== 'general') ? selectedBranchFilter : (activeBranchId || undefined),
      foreignerPrice: undefined,
      isTargetExempt: false,
      imageUrl: '',
      isPriority: false,
      cardColor: '#10b981'
    });
    setShowAddCategoryInline(false);
    setNewCategoryInlineName('');
    setShowServiceModal(true);
  };

  // Helper to open Edit Service modal with resolved category
  const handleOpenEditService = (service: ServiceItem) => {
    setEditingService(service);
    setServiceImageFile(null);
    setServiceImagePreview(service.imageUrl || '');
    setServiceImageSizeKb(0);
    // Find matching category by ID or Name
    const matchedCat = categories.find(c => c.id === service.categoryId || c.name === service.categoryId);
    const resolvedCatId = matchedCat?.id || service.categoryId || validServiceCategories[0]?.id || '';
    setServiceFormData({
      ...service,
      price2: service.price2,
      price3: service.price3,
      branchId: service.branchId,
      categoryId: resolvedCatId,
      imageUrl: service.imageUrl || ''
    });
    setShowAddCategoryInline(false);
    setNewCategoryInlineName('');
    setShowServiceModal(true);
  };

  // Handle service image selection & auto-compression
  const handleImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setIsCompressingImage(true);
      const res = await compressServiceImage(file);
      if (res.error) {
        alert(res.error);
        return;
      }
      setServiceImageFile(file);
      setServiceImagePreview(res.dataUrl);
      setServiceImageSizeKb(res.fileSizeKb);
      setServiceFormData(prev => ({ ...prev, imageUrl: res.dataUrl }));
    } catch (err: any) {
      console.error('Compression error:', err);
      alert('خطأ أثناء معالجة وضغط الصورة: ' + (err.message || ''));
    } finally {
      setIsCompressingImage(false);
    }
  };

  // Handle removing the service image
  const handleRemoveImage = () => {
    setServiceImageFile(null);
    setServiceImagePreview('');
    setServiceImageSizeKb(0);
    setServiceFormData(prev => ({ ...prev, imageUrl: '' }));
  };

  // Inline Category Creator inside Service Modal
  const handleCreateCategoryInline = () => {
    const trimmed = newCategoryInlineName.trim();
    if (!trimmed) {
      alert('يرجى كتابة اسم التصنيف أولاً.');
      return;
    }
    const existing = categories.find(c => c.name.toLowerCase() === trimmed.toLowerCase());
    if (existing) {
      setServiceFormData(prev => ({ ...prev, categoryId: existing.id }));
      setShowAddCategoryInline(false);
      setNewCategoryInlineName('');
      return;
    }
    const newCat: Category = {
      id: 'C-' + Math.random().toString(36).substr(2, 9),
      name: trimmed,
      type: 'service'
    };
    setCategories([...categories, newCat]);
    setServiceFormData(prev => ({ ...prev, categoryId: newCat.id }));
    setShowAddCategoryInline(false);
    setNewCategoryInlineName('');
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.name.endsWith('.xlsx') && !file.name.endsWith('.xls')) {
      setImportError('يرجى اختيار ملف إكسل بتنسيق .xlsx حصراً');
      return;
    }

    try {
      setImportError('');
      setImportFileName(file.name);
      const data = await readExcelFile(file);
      if (!data || data.length === 0) {
        setImportError('الملف المحدد فارغ أو لا يحتوي على صفوف بيانات.');
        return;
      }
      setImportedRows(data);
    } catch (err: any) {
      setImportError('حدث خطأ أثناء قراءة ملف الإكسل: ' + (err.message || 'تأكد من صيغة الملف'));
    }
  };

  const handleExecuteImport = async () => {
    if (importedRows.length === 0) return;

    let updatedCategories = [...categories];
    const newServices: ServiceItem[] = [];

    importedRows.forEach((row, idx) => {
      const name = String(row['اسم الخدمة'] || row['الخدمة'] || row['Service Name'] || row['name'] || '').trim();
      if (!name) return;

      const catName = String(row['اسم التصنيف'] || row['التصنيف'] || row['Category'] || row['category'] || 'خدمات عامة').trim();
      let category = updatedCategories.find(c => c.name.toLowerCase() === catName.toLowerCase());

      if (!category) {
        category = {
          id: 'C-' + Math.random().toString(36).substr(2, 9),
          name: catName,
          type: 'service'
        };
        updatedCategories.push(category);
      }

      const price = Number(row['السعر (ر.س)'] || row['السعر'] || row['Price'] || row['price'] || 0);
      const duration = Number(row['مدة التنفيذ (بالدقائق)'] || row['المدة'] || row['Duration'] || row['duration'] || 30);
      const cashback = Number(row['نسبة الكاش باك (%)'] || row['الكاش باك'] || row['Cashback'] || 0);
      const activeStr = String(row['الحالة (نشط/غير نشط)'] || row['الحالة'] || row['Status'] || 'نشط').trim();
      const isActive = activeStr !== 'غير نشط' && activeStr !== 'معطل' && activeStr !== 'false';

      newServices.push({
        id: 'S-' + Math.random().toString(36).substr(2, 9) + '-' + idx,
        name,
        categoryId: category.id,
        price: isNaN(price) ? 0 : price,
        duration: isNaN(duration) ? 30 : duration,
        cashbackPercent: isNaN(cashback) ? 0 : cashback,
        isActive,
        type: 'service'
      });
    });

    if (newServices.length === 0) {
      setImportError('لم يتم العثور على خدمات صالحة للاستيراد في الملف.');
      return;
    }

    const savedOk = await DB.saveServices(newServices, settings?.salonId);
    if (!savedOk) {
      setImportError('⛔ تعذر حفظ الخدمات المستوردة في قاعدة البيانات. يرجى التحقق من اتصال الإنترنت والمحاولة مرة أخرى.');
      return;
    }

    setCategories(updatedCategories);
    setServices([...services, ...newServices]);
    setShowImportModal(false);
    setImportedRows([]);
    setImportFileName('');
    alert(`تم استيراد وحفظ ${newServices.length} خدمة مباشرة في قاعدة البيانات بنجاح!`);
  };

  const handleSaveService = async () => {
    if (!serviceFormData.name || serviceFormData.price === undefined || serviceFormData.price < 0) {
      alert('الرجاء إدخال اسم الخدمة وسعرها بشكل صحيح.');
      return;
    }

    let targetCatId = serviceFormData.categoryId;
    if (!targetCatId || targetCatId === 'all') {
      const firstValid = validServiceCategories[0];
      if (firstValid) {
        targetCatId = firstValid.id;
      } else {
        const newCat: Category = {
          id: 'C-' + Math.random().toString(36).substr(2, 9),
          name: 'خدمات عامة',
          type: 'service'
        };
        setCategories([...categories, newCat]);
        targetCatId = newCat.id;
      }
    }

    setIsSavingService(true);
    try {
      const serviceId = editingService ? editingService.id : ('S-' + Math.random().toString(36).substr(2, 9));
      let finalImageUrl = serviceFormData.imageUrl || '';

      // 1. إذا كان المستخدم رفع صورة جديدة (dataUrl) نرفعها لـ Supabase Storage (Bucket: services)
      if (serviceImagePreview && serviceImagePreview.startsWith('data:')) {
        const branchIdToUse = activeBranchId || settings.branchId;
        const uploadedUrl = await DB.uploadServiceImage(
          serviceImagePreview,
          serviceId,
          editingService?.imageUrl,
          settings.salonId,
          branchIdToUse
        );
        if (uploadedUrl) {
          finalImageUrl = uploadedUrl;
        } else {
          setIsSavingService(false);
          return;
        }
      } else if (!serviceImagePreview && editingService?.imageUrl) {
        // 2. إذا تم حذف الصورة يدوياً من النموذج نقوم بحذفها من Bucket services
        await DB.deleteServiceImage(editingService.imageUrl, settings.salonId, activeBranchId || settings.branchId);
        finalImageUrl = '';
      }

      const savedServiceObj: ServiceItem = {
        ...(editingService || {}),
        ...serviceFormData,
        id: serviceId,
        categoryId: targetCatId,
        imageUrl: finalImageUrl,
        isPriority: serviceFormData.isPriority ?? false,
        cardColor: serviceFormData.cardColor || '#10b981',
        priorityOrder: serviceFormData.priorityOrder ?? 0,
        price: Number(serviceFormData.price) || 0,
        price2: (serviceFormData.price2 !== undefined && serviceFormData.price2 !== null && String(serviceFormData.price2).trim() !== '' && !isNaN(Number(serviceFormData.price2)) && Number(serviceFormData.price2) >= 0) ? Number(serviceFormData.price2) : undefined,
        price3: (serviceFormData.price3 !== undefined && serviceFormData.price3 !== null && String(serviceFormData.price3).trim() !== '' && !isNaN(Number(serviceFormData.price3)) && Number(serviceFormData.price3) >= 0) ? Number(serviceFormData.price3) : undefined,
        branchId: serviceFormData.branchId || undefined,
        foreignerPrice: (serviceFormData.foreignerPrice !== undefined && serviceFormData.foreignerPrice !== null && String(serviceFormData.foreignerPrice).trim() !== '' && !isNaN(Number(serviceFormData.foreignerPrice)) && Number(serviceFormData.foreignerPrice) >= 0) ? Number(serviceFormData.foreignerPrice) : undefined,
        commissionableAmount: (serviceFormData.commissionableAmount !== undefined && serviceFormData.commissionableAmount !== null && Number(serviceFormData.commissionableAmount) > 0) ? Number(serviceFormData.commissionableAmount) : undefined,
        isTargetExempt: Boolean(serviceFormData.isTargetExempt),
        isActive: serviceFormData.isActive !== false,
        type: 'service'
      };

      // 1. حفظ مباشر ومؤكد في قاعدة البيانات أولاً قبل التحديث المحلي (ممنوع التخزين في ذاكرة المتصفح فقط)
      const savedInDb = await DB.saveService(savedServiceObj, settings?.salonId);
      if (!savedInDb) {
        alert('⛔ تعذر حفظ الخدمة في قاعدة البيانات السحابية. يرجى التحقق من اتصال الإنترنت والمحاولة مرة أخرى.');
        return;
      }

      // 2. تحديث الحالة المعروضة بعد تأكيد الحفظ الفعلي في قاعدة البيانات
      if (editingService) {
        setServices(services.map(s => s.id === editingService.id ? savedServiceObj : s));
      } else {
        setServices([...services, savedServiceObj]);
      }

      setShowServiceModal(false);
      setEditingService(null);
    } catch (err: any) {
      console.error('Error saving service:', err);
      alert('حدث خطأ أثناء حفظ الخدمة: ' + (err.message || ''));
    } finally {
      setIsSavingService(false);
    }
  };

  const handleSaveCategory = async () => {
    if (!categoryFormData.name) {
      alert('الرجاء إدخال اسم التصنيف.');
      return;
    }

    const targetSalonId = settings?.salonId;
    if (editingCategory) {
      const updatedCat: Category = { ...editingCategory, ...categoryFormData, salonId: targetSalonId } as Category;
      setCategories(categories.map(c => c.id === editingCategory.id ? updatedCat : c));
      await DB.saveCategory(updatedCat, targetSalonId);
    } else {
      const newCategory: Category = {
        name: categoryFormData.name,
        id: 'C-' + Math.random().toString(36).substr(2, 9),
        type: 'service',
        salonId: targetSalonId
      };
      setCategories([...categories, newCategory]);
      await DB.saveCategory(newCategory, targetSalonId);
    }
    setShowCategoryModal(false);
    setEditingCategory(null);
  };

  const handleDeleteService = async (id: string) => {
    const serviceToDelete = services.find(s => s.id === id);
    if (!serviceToDelete) return;

    if (window.confirm(`هل أنت متأكد من رغبتك في حذف خدمة "${serviceToDelete.name}" نهائياً؟`)) {
      if (serviceToDelete.imageUrl) {
        await DB.deleteServiceImage(serviceToDelete.imageUrl);
      }
      await DB.deleteService(id, serviceToDelete.imageUrl);
      setServices(services.filter(s => s.id !== id));
    }
  };

  const handleDeleteCategory = async (id: string) => {
    if (window.confirm('هل أنت متأكد من حذف هذا التصنيف؟')) {
      setCategories(categories.filter(c => c.id !== id));
      await DB.deleteCategory(id);
    }
  };

  return (
    <div className="p-8 w-full h-full flex flex-col bg-slate-50">
      <div className="flex justify-between items-center mb-6">
        <div>
          <h2 className="text-2xl font-bold text-slate-800">إدارة الخدمات</h2>
          <p className="text-slate-500 text-sm mt-1">الخدمات، المنتجات، والتصنيفات ونسبة الكاش باك</p>
        </div>
        <div className="flex gap-2 bg-slate-200/50 p-1 rounded-xl">
          <button 
            onClick={() => setActiveTab('services')}
            className={`px-6 py-2 rounded-lg text-sm font-bold transition-all ${activeTab === 'services' ? 'bg-white text-primary shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
          >
            الخدمات
          </button>
          <button 
            onClick={() => setActiveTab('categories')}
            className={`px-6 py-2 rounded-lg text-sm font-bold transition-all ${activeTab === 'categories' ? 'bg-white text-primary shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
          >
            التصنيفات
          </button>
        </div>
      </div>

      <div className="flex-1 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col">
        {activeTab === 'services' && (
          <>
            <div className="p-4 border-b border-slate-100 flex justify-between items-center bg-slate-50/50">
              <h3 className="font-bold text-slate-700">قائمة الخدمات</h3>
              <div className="flex items-center gap-3">
                <div className="relative">
                  <input
                    type="text"
                    placeholder="بحث عن خدمة..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-64 pr-10 pl-4 py-2 bg-white border border-slate-200 rounded-lg text-sm outline-none focus:border-primary"
                  />
                  <Search className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                </div>
                <button 
                  onClick={() => {
                    setImportError('');
                    setImportedRows([]);
                    setImportFileName('');
                    setShowImportModal(true);
                  }}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-2 rounded-lg text-sm font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                  title="استيراد خدمات من ملف إكسل .xlsx"
                >
                  <FileSpreadsheet size={16} />
                  <span>سحب من Excel</span>
                </button>
                <button 
                  onClick={handleOpenAddService}
                  className="bg-primary hover:bg-primary-dark text-white px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <Plus size={16} /> إضافة خدمة
                </button>
              </div>
            </div>

            {/* Branch Filter Pills (عند تعدد الفروع) */}
            {branches && branches.length > 1 && (
              <div className="flex items-center gap-2 px-4 py-2 bg-indigo-50/70 border-b border-indigo-100 overflow-x-auto">
                <div className="flex items-center gap-1 text-xs font-bold text-indigo-900 whitespace-nowrap">
                  <Building2 size={14} className="text-indigo-600" />
                  <span>تصفية بالفرع:</span>
                </div>
                <button
                  onClick={() => setSelectedBranchFilter('all')}
                  className={`px-3 py-1 rounded-lg text-xs font-black transition-all cursor-pointer whitespace-nowrap ${
                    selectedBranchFilter === 'all'
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  كافة الفروع ({services.length})
                </button>
                <button
                  onClick={() => setSelectedBranchFilter('general')}
                  className={`px-3 py-1 rounded-lg text-xs font-black transition-all cursor-pointer whitespace-nowrap ${
                    selectedBranchFilter === 'general'
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  عام لكل الفروع ({services.filter(s => !s.branchId).length})
                </button>
                {branches.map(branch => {
                  const count = services.filter(s => s.branchId === branch.id || s.branchId === branch.code || (s as any).branchCode === branch.code).length;
                  return (
                    <button
                      key={branch.id}
                      onClick={() => setSelectedBranchFilter(branch.id)}
                      className={`px-3 py-1 rounded-lg text-xs font-black transition-all cursor-pointer whitespace-nowrap flex items-center gap-1 ${
                        selectedBranchFilter === branch.id
                          ? 'bg-indigo-600 text-white shadow-xs'
                          : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <span>{branch.name}</span>
                      {branch.isMain && <span className="text-[10px] opacity-75">(الرئيسي)</span>}
                      <span className="text-[11px] font-mono">({count})</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Category Filter Pills in Services Tab */}
            <div className="flex items-center gap-2 px-4 py-2.5 bg-slate-50 border-b border-slate-200 overflow-x-auto">
              <span className="text-xs font-bold text-slate-500 whitespace-nowrap">تصفية بالتصنيف:</span>
              <button
                onClick={() => setSelectedCategoryFilter('all')}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer whitespace-nowrap ${
                  selectedCategoryFilter === 'all'
                    ? 'bg-primary text-white shadow-xs'
                    : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                }`}
              >
                الكل ({services.length})
              </button>
              {validServiceCategories.map(cat => {
                const count = services.filter(s => s.categoryId === cat.id || s.categoryId === cat.name).length;
                return (
                  <button
                    key={cat.id}
                    onClick={() => setSelectedCategoryFilter(cat.id)}
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer whitespace-nowrap ${
                      selectedCategoryFilter === cat.id
                        ? 'bg-primary text-white shadow-xs'
                        : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {cat.name} ({count})
                  </button>
                );
              })}
            </div>

            {renderPagination('top')}

            <div className="overflow-x-auto flex-1 p-4">
              <table className="w-full text-right text-sm">
                <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3">الاسم</th>
                    <th className="px-4 py-3">التصنيف</th>
                    <th className="px-4 py-3">{settings.enableDualPricing ? 'السعر (مواطن / أجنبي)' : 'السعر الشامل'}</th>
                    {settings.vatEnabled && <th className="px-4 py-3 text-slate-500">بدون ضريبة</th>}
                    {settings.vatEnabled && <th className="px-4 py-3 text-slate-500">قيمة الضريبة</th>}
                    <th className="px-4 py-3">سعر الخصم</th>
                    <th className="px-4 py-3 text-center">كاش باك الخدمة</th>
                    <th className="px-4 py-3 text-center">إحالة العميل (كاش باك)</th>
                    <th className="px-4 py-3 text-center">عمولات الموظف</th>
                    <th className="px-4 py-3 text-center">الحالة</th>
                    <th className="px-4 py-3 text-center">إجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredServices.length === 0 ? (
                    <tr>
                      <td colSpan={settings.vatEnabled ? 11 : 9} className="p-8 text-center text-slate-400">
                        لا توجد خدمات مطابقة للبحث أو التصنيف
                      </td>
                    </tr>
                  ) : (
                    paginatedServices.map(service => (
                    <tr key={service.id} className="hover:bg-slate-50 transition-colors">
                      <td className="px-4 py-3 font-bold text-slate-800">
                        <div className="flex items-center gap-3">
                          {service.imageUrl ? (
                            <img 
                              src={service.imageUrl} 
                              alt={service.name} 
                              className="w-10 h-10 rounded-xl object-cover border border-slate-200 shadow-2xs shrink-0 bg-slate-100" 
                            />
                          ) : (
                            <div 
                              className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 shadow-2xs border border-slate-200/80"
                              style={{ backgroundColor: service.cardColor ? `${service.cardColor}15` : '#f1f5f9', color: service.cardColor || '#0f766e' }}
                            >
                              <Scissors size={18} />
                            </div>
                          )}
                          <div>
                            <div className="flex items-center gap-1.5">
                              {service.cardColor && (
                                <span className="w-2.5 h-2.5 rounded-full shrink-0 shadow-2xs" style={{ backgroundColor: service.cardColor }} />
                              )}
                              <span className="font-extrabold">{service.name}</span>
                              {Boolean(service.isPriority) && (
                                <span className="text-[10px] font-black bg-amber-100 text-amber-900 border border-amber-300 px-1.5 py-0.5 rounded-md flex items-center gap-1 shadow-2xs">
                                  <Star size={11} className="fill-amber-600 text-amber-600" />
                                  <span>أولوية POS</span>
                                </span>
                              )}
                            </div>
                            {service.durationMinutes && (
                              <span className="text-[10px] text-slate-400 font-medium flex items-center gap-1 mt-0.5">
                                <Clock size={11} className="text-slate-400" />
                                <span>{service.durationMinutes} دقيقة</span>
                              </span>
                            )}
                            {branches && branches.length > 1 && (
                              <div className="mt-1">
                                {(() => {
                                  const b = branches.find(br => br.id === service.branchId || br.code === service.branchId || br.code === (service as any).branchCode);
                                  if (b) {
                                    return (
                                      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-purple-50 text-purple-700 border border-purple-200">
                                        <Building2 size={10} />
                                        <span>فرع: {b.name}</span>
                                      </span>
                                    );
                                  }
                                  return (
                                    <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 border border-slate-200">
                                      <span>عام لكل الفروع</span>
                                    </span>
                                  );
                                })()}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-4">
                        <span className="bg-indigo-50 text-indigo-700 font-bold px-2.5 py-1 rounded-lg text-xs border border-indigo-100 inline-block">
                          {categories.find(c => c.id === service.categoryId || c.name === service.categoryId)?.name || service.categoryId || 'خدمات عامة'}
                        </span>
                      </td>
                      <td className="px-4 py-4 font-bold">
                        <div className="text-slate-900">{getServicePrice(service, activeBranchId)} {settings.currency}</div>
                        {Boolean(activeBranchId && service.branchPrices && service.branchPrices[activeBranchId] !== undefined) && (
                          <div className="text-[10px] text-indigo-700 font-bold bg-indigo-50 px-1.5 py-0.5 rounded border border-indigo-200 mt-0.5 inline-flex items-center gap-1">
                            <span>سعر خاص بالفرع</span>
                          </div>
                        )}
                        {Boolean(settings.enableDualPricing && service.foreignerPrice && service.foreignerPrice > 0) && (
                          <div className="text-[11px] text-amber-800 font-bold bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200 mt-1 inline-flex items-center gap-1">
                            <span>أجنبي:</span>
                            <span>{service.foreignerPrice} {settings.currency}</span>
                          </div>
                        )}
                      </td>
                      {settings.vatEnabled && (
                        <>
                          <td className="px-4 py-4 text-slate-500">{calculateVatDetails(service.price).base.toFixed(2)}</td>
                          <td className="px-4 py-4 text-slate-500">{calculateVatDetails(service.price).tax.toFixed(2)}</td>
                        </>
                      )}
                      <td className="px-4 py-4 font-bold text-emerald-600">
                        {service.discountPrice ? service.discountPrice : '-'}
                      </td>
                      <td className="px-4 py-4 text-center font-bold text-blue-600">
                        {service.cashbackPercentage ? `${service.cashbackPercentage}%` : '-'}
                      </td>
                      <td className="px-4 py-4 text-center text-xs">
                        {service.clientReferralCashbackAmount ? (
                          <span className="font-bold text-purple-700 bg-purple-50 px-2 py-0.5 rounded-full border border-purple-200">
                            {service.clientReferralCashbackType === 'fixed' ? `${service.clientReferralCashbackAmount} ${settings.currency}` : `${service.clientReferralCashbackAmount}%`}
                          </span>
                        ) : (
                          <span className="text-slate-400">-</span>
                        )}
                      </td>
                      <td className="px-4 py-4 text-center text-xs text-slate-700">
                        <div>
                          <span className="font-semibold">تنفيذ: </span>
                          {service.employeeCommissionPercentage ? `${service.employeeCommissionPercentage}%` : service.employeeCommissionAmount ? `${service.employeeCommissionAmount} ${settings.currency}` : '-'}
                          {service.commissionableAmount ? (
                            <span className="block text-[10px] text-indigo-700 font-bold bg-indigo-50 rounded px-1.5 py-0.5 mt-0.5 border border-indigo-200">
                              على أساس: {service.commissionableAmount} {settings.currency}
                            </span>
                          ) : null}
                          {service.isTargetExempt ? (
                            <span className="inline-flex items-center gap-1 text-[10px] text-amber-800 font-bold bg-amber-50 rounded px-1.5 py-0.5 mt-0.5 border border-amber-200" title="تصرف عمولتها فوراً ولا تحسب ضمن التارجت">
                              <Zap size={11} className="text-amber-600" />
                              <span>عمولة فورية (معفاة من التارجت)</span>
                            </span>
                          ) : null}
                        </div>
                        {service.referralCommissionAmount ? (
                          <div className="text-[11px] text-amber-700 font-bold mt-0.5">
                            إحالة: {service.referralCommissionType === 'fixed' ? `${service.referralCommissionAmount} ${settings.currency}` : `${service.referralCommissionAmount}%`}
                          </div>
                        ) : null}
                        {Number(service.estimatedCostValue || 0) > 0 ? (
                          <div className="text-[10px] text-rose-700 bg-rose-50 border border-rose-200 rounded px-1.5 py-0.5 mt-1 font-bold inline-block">
                            تكلفة تقديرية: {service.estimatedCostType === 'percentage' ? `${service.estimatedCostValue}%` : `${service.estimatedCostValue} ${settings.currency}`}
                          </div>
                        ) : null}
                      </td>
                      <td className="px-4 py-4 text-center">
                        <button
                          onClick={async () => {
                            const updated = { ...service, isActive: !service.isActive };
                            const savedOk = await DB.saveService(updated, settings?.salonId);
                            if (!savedOk) {
                              alert('⛔ تعذر تحديث حالة الخدمة في قاعدة البيانات. يرجى المحاولة مرة أخرى.');
                              return;
                            }
                            setServices(services.map(s => s.id === service.id ? updated : s));
                          }}
                          className={`px-3 py-1 rounded-full text-xs font-bold transition-colors ${service.isActive ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}
                        >
                          {service.isActive ? 'مفعل' : 'معطل'}
                        </button>
                      </td>
                      <td className="px-4 py-4">
                        <div className="flex items-center justify-center gap-2">
                          <button 
                            onClick={() => handleOpenEditService(service)}
                            className="w-8 h-8 rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-200 flex items-center justify-center transition-colors"
                          >
                            <Edit size={16} />
                          </button>
                          <button 
                            onClick={() => handleDeleteService(service.id)}
                            className="w-8 h-8 rounded-lg bg-red-50 text-red-500 hover:bg-red-100 flex items-center justify-center transition-colors"
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
                </tbody>
              </table>
            </div>
            {renderPagination('bottom')}
          </>
        )}

        {activeTab === 'categories' && (
          <>
            <div className="p-4 border-b border-slate-100 flex justify-between items-center bg-slate-50/50">
              <h3 className="font-bold text-slate-700">قائمة التصنيفات</h3>
              <button 
                onClick={() => {
                  setEditingCategory(null);
                  setCategoryFormData({ name: '' });
                  setShowCategoryModal(true);
                }}
                className="bg-primary hover:bg-primary-dark text-white px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 transition-colors"
              >
                <Plus size={16} /> إضافة تصنيف
              </button>
            </div>
            <div className="overflow-x-auto flex-1 p-4">
              <table className="w-full text-right text-sm">
                <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3">اسم التصنيف</th>
                    <th className="px-4 py-3 text-center">إجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {categories.filter(c => c.id !== 'all' && (!c.type || c.type === 'service')).map(category => (
                    <tr key={category.id} className="hover:bg-slate-50 transition-colors">
                      <td className="px-4 py-4 font-bold text-slate-800">{category.name}</td>
                      <td className="px-4 py-4">
                        <div className="flex items-center justify-center gap-2">
                          <button 
                            onClick={() => {
                              setEditingCategory(category);
                              setCategoryFormData(category);
                              setShowCategoryModal(true);
                            }}
                            className="w-8 h-8 rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-200 flex items-center justify-center transition-colors"
                          >
                            <Edit size={16} />
                          </button>
                          <button 
                            onClick={() => handleDeleteCategory(category.id)}
                            className="w-8 h-8 rounded-lg bg-red-50 text-red-500 hover:bg-red-100 flex items-center justify-center transition-colors"
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Service Modal */}
      {showServiceModal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg overflow-hidden flex flex-col max-h-[90vh]">
            <div className="p-4 border-b border-slate-100 flex justify-between items-center bg-slate-50">
              <h3 className="font-bold text-lg text-slate-800">{editingService ? 'تعديل الخدمة' : 'إضافة خدمة جديدة'}</h3>
              <button onClick={() => setShowServiceModal(false)} className="text-slate-400 hover:text-red-500"><X size={20}/></button>
            </div>
            <div className="p-6 overflow-y-auto space-y-4">
              {/* Image Upload & Preview Section */}
              <div className="p-4 bg-slate-50 border border-slate-200/90 rounded-2xl space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                    <ImageIcon size={16} className="text-emerald-600" />
                    <span>صورة الخدمة</span>
                  </label>
                </div>

                <div className="flex items-center gap-4">
                  {/* Thumbnail / Placeholder */}
                  <div className="relative w-20 h-20 rounded-2xl border-2 border-dashed border-slate-300 bg-white overflow-hidden flex items-center justify-center shrink-0 shadow-xs group">
                    {isCompressingImage ? (
                      <div className="flex flex-col items-center justify-center text-primary gap-1">
                        <Loader2 size={22} className="animate-spin" />
                        <span className="text-[9px] font-bold">جاري المعالجة...</span>
                      </div>
                    ) : serviceImagePreview ? (
                      <>
                        <img src={serviceImagePreview} alt="معاينة" className="w-full h-full object-cover rounded-2xl" />
                        <button
                          type="button"
                          onClick={handleRemoveImage}
                          title="إزالة الصورة"
                          className="absolute inset-0 bg-red-600/80 text-white opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center gap-1 cursor-pointer text-[10px] font-bold"
                        >
                          <Trash2 size={16} />
                          <span>إزالة</span>
                        </button>
                      </>
                    ) : (
                      <div className="flex flex-col items-center justify-center text-slate-400 gap-1">
                        <Camera size={22} className="text-slate-400" />
                        <span className="text-[9px] font-bold">لا توجد صورة</span>
                      </div>
                    )}
                  </div>

                  {/* Upload Controls */}
                  <div className="flex-1 space-y-2">
                    <div className="flex items-center gap-2">
                      <label className="bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white px-3.5 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 shadow-xs transition-all cursor-pointer">
                        <Upload size={14} />
                        <span>{serviceImagePreview ? 'استبدال الصورة' : 'اختيار صورة'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleImageSelect}
                          className="sr-only"
                          disabled={isCompressingImage || isSavingService}
                        />
                      </label>

                      {serviceImagePreview && (
                        <button
                          type="button"
                          onClick={handleRemoveImage}
                          disabled={isCompressingImage || isSavingService}
                          className="bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer"
                        >
                          <Trash2 size={14} />
                          <span>إزالة</span>
                        </button>
                      )}
                    </div>

                    <p className="text-[11px] text-slate-500 leading-tight">
                      إضافة صورة مخصصة للخدمة لتسهيل التعرف عليها في نقطة البيع والحجوزات.
                    </p>
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-sm font-bold text-slate-700 mb-1">اسم الخدمة *</label>
                <input 
                  type="text" 
                  value={serviceFormData.name || ''}
                  onChange={e => setServiceFormData({...serviceFormData, name: e.target.value})}
                  placeholder="مثال: قص شعر كلاسيك"
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-4 py-3 outline-none focus:border-primary font-bold text-slate-800" 
                />
              </div>

              <div>
                <div className="flex justify-between items-center mb-1">
                  <label className="block text-sm font-bold text-slate-700">التصنيف *</label>
                  <button
                    type="button"
                    onClick={() => setShowAddCategoryInline(!showAddCategoryInline)}
                    className="text-xs font-bold text-primary hover:underline cursor-pointer flex items-center gap-1"
                  >
                    <Plus size={12} />
                    <span>{showAddCategoryInline ? 'إلغاء' : '+ تصنيف جديد سريعاً'}</span>
                  </button>
                </div>

                {showAddCategoryInline ? (
                  <div className="flex gap-2 mb-2 p-2 bg-indigo-50/70 border border-indigo-200 rounded-xl">
                    <input
                      type="text"
                      placeholder="اكتب اسم التصنيف الجديد..."
                      value={newCategoryInlineName}
                      onChange={e => setNewCategoryInlineName(e.target.value)}
                      className="flex-1 bg-white border border-indigo-300 rounded-lg px-3 py-1.5 text-xs font-bold outline-none focus:border-indigo-600"
                      autoFocus
                    />
                    <button
                      type="button"
                      onClick={handleCreateCategoryInline}
                      className="bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold px-3 py-1.5 rounded-lg cursor-pointer transition-colors"
                    >
                      حفظ واختيار
                    </button>
                  </div>
                ) : null}

                <select 
                  value={serviceFormData.categoryId || ''}
                  onChange={e => setServiceFormData({...serviceFormData, categoryId: e.target.value})}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-4 py-3 outline-none focus:border-primary font-bold text-slate-800"
                >
                  <option value="" disabled>اختر التصنيف</option>
                  {validServiceCategories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-bold text-slate-700 mb-1">
                    {settings.enableDualPricing ? `سعر المواطن (الأساسي) (${settings.currency})` : `السعر الأساسي (${settings.currency})`}
                  </label>
                  <input 
                    type="number" 
                    value={serviceFormData.price || ''}
                    onChange={e => setServiceFormData({...serviceFormData, price: Number(e.target.value)})}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-4 py-3 outline-none focus:border-primary font-bold" 
                  />
                </div>
                <div>
                  <label className="block text-sm font-bold text-slate-700 mb-1">سعر الخصم (اختياري)</label>
                  <input 
                    type="number" 
                    value={serviceFormData.discountPrice || ''}
                    onChange={e => setServiceFormData({...serviceFormData, discountPrice: e.target.value ? Number(e.target.value) : undefined})}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-4 py-3 outline-none focus:border-primary font-bold" 
                  />
                </div>
              </div>

              {/* اختيار الفرع المخصص للخدمة عند تعدد الفروع */}
              {branches && branches.length > 1 && (
                <div>
                  <label className="block text-sm font-bold text-slate-700 mb-1">الفرع المخصص للخدمة *</label>
                  <select
                    value={serviceFormData.branchId || ''}
                    onChange={e => setServiceFormData({ ...serviceFormData, branchId: e.target.value || undefined })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-4 py-3 outline-none focus:border-primary font-bold text-slate-800"
                  >
                    <option value="">جميع الفروع (عام للصالون)</option>
                    {branches.map(b => (
                      <option key={b.id} value={b.id}>{b.name} {b.isMain ? '(الرئيسي)' : ''}</option>
                    ))}
                  </select>
                  <p className="text-[11px] text-slate-500 mt-1">تحديد الفرع الذي تتاح فيه هذه الخدمة بشكل منفصل بأسعارها وتفاصيلها الخاصة.</p>
                </div>
              )}

              {/* الأسعار المتعددة (سعر 2 وسعر 3) عند تفعيلها في الإعدادات */}
              {Boolean(settings.enableMultiPricing ?? settings.enableDualPricing) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 bg-emerald-50/60 border border-emerald-200 rounded-2xl">
                  <div>
                    <label className="block text-xs font-black text-emerald-950 mb-1.5 flex items-center gap-1.5">
                      <span className="w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center text-[10px]">2</span>
                      <span>السعر الثاني (2) ({settings.currency})</span>
                    </label>
                    <input 
                      type="number" 
                      value={serviceFormData.price2 !== undefined ? serviceFormData.price2 : ''}
                      onChange={e => setServiceFormData({ ...serviceFormData, price2: e.target.value ? Number(e.target.value) : undefined })}
                      placeholder={`اتركه فارغاً للاعتماد على السعر 1 (${serviceFormData.price || 0})`}
                      className="w-full bg-white border border-emerald-300 rounded-xl px-3 py-2 text-xs font-bold text-emerald-950 outline-none focus:border-emerald-500 font-mono shadow-2xs" 
                    />
                    <p className="text-[10px] text-emerald-700 mt-1">يُطبق تلقائياً عند اختيار تسعير (2) في شاشة نقطة البيع.</p>
                  </div>
                  <div>
                    <label className="block text-xs font-black text-emerald-950 mb-1.5 flex items-center gap-1.5">
                      <span className="w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center text-[10px]">3</span>
                      <span>السعر الثالث (3) ({settings.currency})</span>
                    </label>
                    <input 
                      type="number" 
                      value={serviceFormData.price3 !== undefined ? serviceFormData.price3 : ''}
                      onChange={e => setServiceFormData({ ...serviceFormData, price3: e.target.value ? Number(e.target.value) : undefined })}
                      placeholder={`اتركه فارغاً للاعتماد على السعر 1 (${serviceFormData.price || 0})`}
                      className="w-full bg-white border border-emerald-300 rounded-xl px-3 py-2 text-xs font-bold text-emerald-950 outline-none focus:border-emerald-500 font-mono shadow-2xs" 
                    />
                    <p className="text-[10px] text-emerald-700 mt-1">يُطبق تلقائياً عند اختيار تسعير (3) في شاشة نقطة البيع.</p>
                  </div>
                </div>
              )}
              <div>
                <label className="block text-sm font-bold text-slate-700 mb-1">كاش باك للعميل (%)</label>
                <input 
                  type="number" 
                  value={serviceFormData.cashbackPercentage || ''}
                  onChange={e => setServiceFormData({...serviceFormData, cashbackPercentage: e.target.value ? Number(e.target.value) : undefined})}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-4 py-3 outline-none focus:border-primary" 
                />
              </div>

              {/* Execution Commission */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-bold text-slate-700 mb-1">عمولة المنفذ (نسبة %)</label>
                  <input 
                    type="number" 
                    value={serviceFormData.employeeCommissionPercentage || ''}
                    onChange={e => setServiceFormData({...serviceFormData, employeeCommissionPercentage: e.target.value ? Number(e.target.value) : undefined, employeeCommissionAmount: undefined})}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-4 py-3 outline-none focus:border-primary" 
                    placeholder="مثال: 15"
                  />
                </div>
                <div>
                  <label className="block text-sm font-bold text-slate-700 mb-1">أو عمولة المنفذ (مبلغ ثابت)</label>
                  <input 
                    type="number" 
                    value={serviceFormData.employeeCommissionAmount || ''}
                    onChange={e => setServiceFormData({...serviceFormData, employeeCommissionAmount: e.target.value ? Number(e.target.value) : undefined, employeeCommissionPercentage: undefined})}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-4 py-3 outline-none focus:border-primary" 
                    placeholder="مثال: 20"
                  />
                </div>
              </div>

              {/* التكلفة التقديرية للخدمة (مبلغ ثابت أو نسبة مئوية) لحساب صافي الربح */}
              <div className="p-3.5 bg-emerald-50/70 border border-emerald-200/80 rounded-xl space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-black text-emerald-950">
                    التكلفة التقديرية للخدمة (لحساب صافي الربح):
                  </span>
                  <div className="flex items-center bg-white border border-emerald-200 rounded-lg p-0.5 text-[11px] font-bold">
                    <button
                      type="button"
                      onClick={() => setServiceFormData({ ...serviceFormData, estimatedCostType: 'fixed' })}
                      className={`px-2.5 py-1 rounded-md transition-all cursor-pointer ${
                        (serviceFormData.estimatedCostType || 'fixed') === 'fixed'
                          ? 'bg-emerald-600 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      مبلغ ({settings.currency})
                    </button>
                    <button
                      type="button"
                      onClick={() => setServiceFormData({ ...serviceFormData, estimatedCostType: 'percentage' })}
                      className={`px-2.5 py-1 rounded-md transition-all cursor-pointer ${
                        serviceFormData.estimatedCostType === 'percentage'
                          ? 'bg-emerald-600 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      نسبة مئوية (%)
                    </button>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={serviceFormData.estimatedCostValue ?? ''}
                    onChange={e => setServiceFormData({
                      ...serviceFormData,
                      estimatedCostType: serviceFormData.estimatedCostType || 'fixed',
                      estimatedCostValue: e.target.value ? Number(e.target.value) : 0
                    })}
                    className="w-full bg-white border border-emerald-200 rounded-lg px-3 py-2 text-xs font-bold outline-none focus:border-emerald-600"
                    placeholder={serviceFormData.estimatedCostType === 'percentage' ? 'مثال: 20 (أي 20% من سعر الخدمة)' : `مثال: 50 ${settings.currency}`}
                  />
                </div>
                {Number(serviceFormData.estimatedCostValue || 0) > 0 && Number(serviceFormData.price || 0) > 0 && (() => {
                  const p = Number(serviceFormData.price || 0);
                  const val = Number(serviceFormData.estimatedCostValue || 0);
                  const estCost = serviceFormData.estimatedCostType === 'percentage' ? (p * val) / 100 : val;
                  const estNet = p - estCost;
                  return (
                    <div className="text-[11px] font-bold text-emerald-900 bg-white/80 rounded-lg px-2.5 py-1.5 border border-emerald-200/70 flex flex-wrap items-center justify-between gap-2">
                      <span>التكلفة التقديرية: <strong className="font-mono text-rose-600">{estCost.toFixed(2)} {settings.currency}</strong></span>
                      <span>صافي الربح التقديري للخدمة: <strong className="font-mono text-emerald-700">{estNet.toFixed(2)} {settings.currency}</strong></span>
                    </div>
                  );
                })()}
              </div>

              {/* Commissionable Base Amount (المبلغ الخاضع للعمولة) */}
              <div className="p-3 bg-indigo-50/70 border border-indigo-200/80 rounded-xl space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black text-indigo-950 flex items-center gap-1.5">
                    <Target size={14} className="text-indigo-600" />
                    <span>المبلغ الخاضع للعمولة (اختياري):</span>
                  </span>
                  <span className="text-[10px] text-indigo-700 font-bold bg-white px-2 py-0.5 rounded-full border border-indigo-200">
                    لحساب العمولة على جزء من السعر فقط
                  </span>
                </div>
                <div>
                  <input 
                    type="number" 
                    value={serviceFormData.commissionableAmount ?? ''}
                    onChange={e => setServiceFormData({...serviceFormData, commissionableAmount: e.target.value ? Number(e.target.value) : undefined})}
                    className="w-full bg-white border border-indigo-200 rounded-lg px-3 py-2 text-xs font-bold outline-none focus:border-indigo-600" 
                    placeholder={`اتركه فارغاً ليتم الحساب على كامل سعر الخدمة (${serviceFormData.price || 0} ${settings.currency})`}
                  />
                  <p className="text-[10px] text-indigo-900/80 mt-1 flex items-center gap-1">
                    <Sparkles size={12} className="text-indigo-600 shrink-0" />
                    <span><strong>مثال:</strong> خدمة صبغة بسعر 2000 والعمولة تحسب على 500 فقط؛ اكتب هنا 500 ليتم تطبيق نسبة الفني عليها واستبعاد باقي المبلغ (تكلفة الخامات).</span>
                  </p>
                </div>
              </div>

              {/* خيار استثناء الخدمة من التارجت وصرف عمولتها فوراً */}
              <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-xl">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(serviceFormData.isTargetExempt)}
                    onChange={e => setServiceFormData({ ...serviceFormData, isTargetExempt: e.target.checked })}
                    className="w-4 h-4 text-amber-600 rounded border-slate-300 focus:ring-amber-500 mt-0.5 cursor-pointer"
                  />
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-black text-amber-950">
                        صرف فوري للعمولة (مستثناة من التارجت اليومي والشهري)
                      </span>
                      <span className="text-[10px] font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full border border-amber-300 inline-flex items-center gap-1">
                        <Zap size={10} className="text-amber-700" />
                        <span>صرف مباشر</span>
                      </span>
                    </div>
                    <p className="text-[10px] text-amber-800/90 mt-1 leading-relaxed">
                      عند تحديد هذا الخيار، لا يدخل مبلغ الخدمة ضمن وعاء تحقيق التارجت للموظف، وتُصرف عمولتها المحددة مباشرة للموظف في التايم شيت اليومي حتى لو كان نظام الموظف تارجت شهري.
                    </p>
                  </div>
                </label>
              </div>

              {/* 1. Employee Referral Commission (فتح شغل للموظف) */}
              <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-xl space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black text-amber-900 flex items-center gap-1">
                    <Zap size={13} className="text-amber-600" />
                    <span>عمولة إحالة الموظف / فتح شغل (Employee Referral):</span>
                  </span>
                  <span className="text-[10px] text-amber-700 font-bold">للموظف الذي يقنع العميل بالخدمة</span>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">نوع العمولة</label>
                    <select
                      value={serviceFormData.referralCommissionType || 'percentage'}
                      onChange={e => setServiceFormData({...serviceFormData, referralCommissionType: e.target.value as any})}
                      className="w-full bg-white border border-amber-300 rounded-lg px-3 py-2 text-xs font-bold outline-none focus:border-amber-600"
                    >
                      <option value="percentage">نسبة مئوية (%)</option>
                      <option value="fixed">مبلغ ثابت ({settings.currency})</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      {serviceFormData.referralCommissionType === 'fixed' ? `المبلغ (${settings.currency})` : 'النسبة (%)'}
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={serviceFormData.referralCommissionAmount || ''}
                      onChange={e => setServiceFormData({...serviceFormData, referralCommissionAmount: e.target.value ? Number(e.target.value) : undefined})}
                      placeholder={serviceFormData.referralCommissionType === 'fixed' ? 'مثال: 10' : 'مثال: 5'}
                      className="w-full bg-white border border-amber-300 rounded-lg px-3 py-2 text-xs font-black font-mono outline-none focus:border-amber-600"
                    />
                  </div>
                </div>
              </div>

              {/* 2. Client Referral Cashback (كاش باك إحالة وترشيح العميل) */}
              <div className="p-3 bg-purple-50/70 border border-purple-200 rounded-xl space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black text-purple-900 flex items-center gap-1">
                    <Gift size={13} className="text-purple-600" />
                    <span>كاش باك إحالة وترشيح العميل (Client Referral Cashback):</span>
                  </span>
                  <span className="text-[10px] text-purple-700 font-bold">تُمنح للمرشِح على أول فاتورة فقط</span>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">نوع الكاش باك</label>
                    <select
                      value={serviceFormData.clientReferralCashbackType || 'percentage'}
                      onChange={e => setServiceFormData({...serviceFormData, clientReferralCashbackType: e.target.value as any})}
                      className="w-full bg-white border border-purple-300 rounded-lg px-3 py-2 text-xs font-bold outline-none focus:border-purple-600"
                    >
                      <option value="percentage">نسبة مئوية (%)</option>
                      <option value="fixed">مبلغ ثابت ({settings.currency})</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      {serviceFormData.clientReferralCashbackType === 'fixed' ? `المبلغ (${settings.currency})` : 'النسبة (%)'}
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={serviceFormData.clientReferralCashbackAmount || ''}
                      onChange={e => setServiceFormData({...serviceFormData, clientReferralCashbackAmount: e.target.value ? Number(e.target.value) : undefined})}
                      placeholder={serviceFormData.clientReferralCashbackType === 'fixed' ? 'مثال: 15' : 'مثال: 10'}
                      className="w-full bg-white border border-purple-300 rounded-lg px-3 py-2 text-xs font-black font-mono outline-none focus:border-purple-600"
                    />
                  </div>
                </div>
              </div>

              {/* 3. Priority & POS Card Styling */}
              <div className="p-3.5 bg-gradient-to-r from-amber-50/80 to-orange-50/80 border border-amber-200/90 rounded-2xl space-y-3">
                <div className="flex items-center justify-between">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={serviceFormData.isPriority || false}
                      onChange={e => setServiceFormData({ ...serviceFormData, isPriority: e.target.checked })}
                      className="w-4 h-4 text-amber-600 accent-amber-600 rounded cursor-pointer"
                    />
                    <span className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                      <Star size={13} className="text-amber-500 fill-amber-500" />
                      <span>خدمة ذات أولوية في نقطة البيع (POS)</span>
                    </span>
                  </label>
                  <span className="text-[10px] font-bold bg-amber-200/80 text-amber-900 px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                    <span>تظهر في المقدمة</span>
                    <Zap size={10} className="text-amber-700" />
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  تظهر هذه الخدمة في أول شاشة الكاشير لسرعة الاختيار بنقرة واحدة من قِبل الكاشير دون الحاجة للبحث.
                </p>

                {serviceFormData.isPriority && (
                  <div className="space-y-1.5 pt-2 border-t border-amber-200/60">
                    <label className="block text-[11px] font-bold text-slate-700">
                      اختر لوناً مميزاً لبطاقة الخدمة في الكاشير:
                    </label>
                    <div className="grid grid-cols-4 gap-2 pt-1">
                      {COLOR_PRESETS.map((color) => {
                        const isSelected = (serviceFormData.cardColor || '#10b981') === color.value;
                        return (
                          <button
                            key={color.value}
                            type="button"
                            onClick={() => setServiceFormData({ ...serviceFormData, cardColor: color.value })}
                            className={`flex items-center gap-1.5 px-2 py-1.5 rounded-xl border text-[11px] font-bold transition-all ${
                              isSelected
                                ? 'border-slate-900 bg-white shadow-sm ring-2 ring-slate-900/10 scale-105'
                                : 'border-slate-200 bg-white/80 hover:bg-white text-slate-600'
                            }`}
                          >
                            <span className="w-3.5 h-3.5 rounded-full shrink-0 shadow-2xs" style={{ backgroundColor: color.value }} />
                            <span className="truncate">{color.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              <label className="flex items-center gap-3 p-3 border border-slate-200 rounded-lg cursor-pointer hover:bg-slate-50">
                <input 
                  type="checkbox" 
                  checked={serviceFormData.isActive !== false}
                  onChange={e => setServiceFormData({...serviceFormData, isActive: e.target.checked})}
                  className="w-5 h-5 text-primary rounded focus:ring-primary"
                />
                <span className="font-bold text-slate-700">الخدمة مفعلة</span>
              </label>
            </div>
            <div className="p-4 bg-slate-50 border-t border-slate-100 flex gap-3">
              <button 
                type="button"
                disabled={isSavingService || isCompressingImage}
                onClick={() => setShowServiceModal(false)} 
                className="flex-1 bg-slate-200 hover:bg-slate-300 disabled:opacity-50 text-slate-800 font-bold py-3 rounded-xl transition-colors cursor-pointer"
              >
                إلغاء
              </button>
              <button 
                type="button"
                disabled={isSavingService || isCompressingImage}
                onClick={handleSaveService} 
                className="flex-1 bg-primary hover:bg-primary-dark disabled:opacity-50 text-white font-bold py-3 rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-xs"
              >
                {isSavingService ? (
                  <>
                    <Loader2 size={18} className="animate-spin" />
                    <span>جاري حفظ الخدمة والصورة...</span>
                  </>
                ) : (
                  <>
                    <Check size={18} />
                    <span>حفظ الخدمة</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Category Modal */}
      {showCategoryModal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm overflow-hidden flex flex-col">
            <div className="p-4 border-b border-slate-100 flex justify-between items-center bg-slate-50">
              <h3 className="font-bold text-lg text-slate-800">{editingCategory ? 'تعديل التصنيف' : 'إضافة تصنيف جديد'}</h3>
              <button onClick={() => setShowCategoryModal(false)} className="text-slate-400 hover:text-red-500"><X size={20}/></button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-bold text-slate-700 mb-1">اسم التصنيف</label>
                <input 
                  type="text" 
                  value={categoryFormData.name || ''}
                  onChange={e => setCategoryFormData({...categoryFormData, name: e.target.value})}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-4 py-3 outline-none focus:border-primary" 
                />
              </div>
            </div>
            <div className="p-4 bg-slate-50 border-t border-slate-100 flex gap-3">
              <button onClick={() => setShowCategoryModal(false)} className="flex-1 bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold py-3 rounded-xl transition-colors">إلغاء</button>
              <button onClick={handleSaveCategory} className="flex-1 bg-primary hover:bg-primary-dark text-white font-bold py-3 rounded-xl transition-colors">حفظ</button>
            </div>
          </div>
        </div>
      )}

      {/* Services Excel Import Modal */}
      {showImportModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-xl w-full p-6 space-y-5">
            {/* Modal Header */}
            <div className="flex justify-between items-start border-b border-slate-100 pb-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold">
                  <FileSpreadsheet size={20} />
                </div>
                <div>
                  <h3 className="font-extrabold text-base text-slate-900">سحب واستيراد الخدمات من Excel</h3>
                  <p className="text-xs text-slate-500">استيراد قائمة الخدمات والأسعار والتصنيفات بملف (.xlsx)</p>
                </div>
              </div>
              <button 
                onClick={() => setShowImportModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                <X size={18} />
              </button>
            </div>

            {/* Template Download Banner */}
            <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl p-4 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
              <div className="space-y-0.5">
                <p className="font-extrabold text-xs text-emerald-950 flex items-center gap-1.5">
                  <Sparkles size={14} className="text-emerald-600" />
                  تحميل ملف العينة المعتمد (.xlsx)
                </p>
                <p className="text-[11px] text-emerald-700">
                  قم بتحميل ملف إكسل فارغ معبأ بنماذج الخدمات الجاهزة وتعبئته ثم رفعه
                </p>
              </div>
              <button
                type="button"
                onClick={downloadServicesTemplate}
                className="bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-2xs whitespace-nowrap cursor-pointer"
              >
                <Download size={14} />
                <span>تحميل نموذج .xlsx</span>
              </button>
            </div>

            {/* Upload Area */}
            <div className="space-y-2">
              <label className="block text-xs font-bold text-slate-700">اختر ملف الإكسل (.xlsx) لرفعه:</label>
              <div className="border-2 border-dashed border-slate-200 hover:border-emerald-500 rounded-2xl p-6 text-center transition-colors bg-slate-50 relative cursor-pointer">
                <input
                  type="file"
                  accept=".xlsx, .xls"
                  onChange={handleFileUpload}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                />
                <Upload size={28} className="mx-auto text-emerald-600 mb-2" />
                <p className="text-xs font-bold text-slate-700">
                  {importFileName ? `الملف المحدد: ${importFileName}` : 'اضغط لاختيار ملف .xlsx أو اسحبه هنا'}
                </p>
                <p className="text-[10px] text-slate-400 mt-1">يدعم ملفات Microsoft Excel (.xlsx)</p>
              </div>
            </div>

            {/* Error Message */}
            {importError && (
              <div className="bg-rose-50 text-rose-700 border border-rose-200 p-3 rounded-xl text-xs font-bold flex items-center gap-2">
                <AlertCircle size={16} />
                <span>{importError}</span>
              </div>
            )}

            {/* Parsed Preview */}
            {importedRows.length > 0 && (
              <div className="space-y-2">
                <div className="flex justify-between items-center text-xs font-bold text-slate-700">
                  <span>تمت قراءة البيانات بنجاح:</span>
                  <span className="text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md">
                    {importedRows.length} خدمة جاهزة للاستيراد
                  </span>
                </div>
                <div className="max-h-36 overflow-y-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-right text-[11px]">
                    <thead className="bg-slate-100 text-slate-600 font-bold sticky top-0">
                      <tr>
                        <th className="p-2">الخدمة</th>
                        <th className="p-2">التصنيف</th>
                        <th className="p-2">السعر</th>
                        <th className="p-2">المدة</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {importedRows.slice(0, 10).map((r, i) => (
                        <tr key={i}>
                          <td className="p-2 font-bold text-slate-800">{r['اسم الخدمة'] || r['الخدمة'] || r['name']}</td>
                          <td className="p-2 text-slate-600">{r['اسم التصنيف'] || r['التصنيف'] || r['category'] || '-'}</td>
                          <td className="p-2 font-mono text-emerald-600 font-bold">{r['السعر (ر.س)'] || r['السعر'] || r['price']}</td>
                          <td className="p-2 text-slate-500">{r['مدة التنفيذ (بالدقائق)'] || r['المدة'] || 30} دقيقة</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Actions */}
            <div className="pt-3 border-t border-slate-100 flex gap-2">
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                className="flex-1 py-2.5 rounded-xl text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={importedRows.length === 0}
                onClick={handleExecuteImport}
                className="flex-1 py-2.5 rounded-xl text-xs font-extrabold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed shadow-md shadow-emerald-600/20 cursor-pointer flex items-center justify-center gap-1.5"
              >
                <Check size={15} />
                <span>تنفيذ الاستيراد إلى النظام</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
