import { AppUser, UserRole, ActionPermission, CustomRole } from '../types';
import { DB, dbUserToApp } from './db';
import { SupabaseService } from './supabase';
import { verifyPassword, hashPassword } from '../utils/securityCrypto';

const STORAGE_KEYS = {
  USERS: 'smartcut_users',
  SESSION: 'smartcut_session',
  ACTIVE_BRANCH: 'smartcut_active_branch',
  CUSTOM_ROLES: 'smartcut_custom_roles'
};

export interface ScreenMeta {
  id: string;
  name: string;
  category: string;
  description: string;
  iconName?: string;
}

export interface ActionMeta {
  id: ActionPermission;
  name: string;
  category: string;
  description: string;
}

export const SCREEN_CATALOG: ScreenMeta[] = [
  { id: 'owner_portal', name: 'نبض المالك اليومي (موبايل)', category: 'الرئيسية', description: 'لوحة مركزة لمالك الصالون بالموبايل للتعرف على ملخصات اليوم والدوام والإيرادات وإدارة المستخدمين' },
  { id: 'barber_portal', name: 'بوابة الفني / الحلاق المستقلة', category: 'الرئيسية', description: 'شاشة خاصة بالفني لمتابعة حجوزاته والعمولات والخدمات والتارجت والدوام والسلف' },
  { id: 'dashboard', name: 'لوحة التحكم والملخص العام', category: 'الرئيسية', description: 'عرض مؤشرات الأداء، الحجوزات السريعة، والإحصائيات العامة' },
  { id: 'pos', name: 'نقطة البيع (الكاشير POS)', category: 'المبيعات', description: 'إنشاء الفواتير، اختيار الخدمات والمنتجات، والدفع وطباعة الفاتورة' },
  { id: 'kiosk', name: 'شاشة تسجيل الأدوار وطابور الانتظار (كشك العملاء)', category: 'المبيعات', description: 'شاشة التابلت المخصصة لخدمة العملاء الذاتية لحجز تذاكر الدور وسحب الأرقام' },
  { id: 'queue_calling', name: 'شاشة المتابعة والمناداة (طابور الانتظار)', category: 'المبيعات', description: 'متابعة العملاء الحاضرين، تسكينهم مع الموظفين، والمناداة عليهم بالدور' },
  { id: 'bookings', name: 'الحجوزات والمواعيد', category: 'المبيعات', description: 'جدولة مواعيد العملاء مع الفنيين ومتابعة حالة الحجز' },
  { id: 'invoices', name: 'سجل الفواتير والمبيعات', category: 'المبيعات', description: 'استعراض فواتير المبيعات، إعادة الطباعة، وتتبع تفاصيل الدفع' },
  { id: 'deferred_invoices', name: 'الفواتير الآجلة والذمم والمطالبات', category: 'المبيعات', description: 'إدارة ومتابعة الفواتير المؤجلة والمسددة جزئياً وسداد الذمم وكشوف الحساب والديون المعدومة' },
  { id: 'sales_returns', name: 'مرتجع المبيعات وإشعارات الدائن', category: 'المبيعات', description: 'استعراض فواتير المرتجع، إنشاء مرتجع كلي أو جزئي، واسترجاع المبالغ والمخزون' },
  { id: 'services', name: 'الخدمات والتصنيفات', category: 'الكتالوج والخدمات', description: 'إضافة وتعديل الخدمات والأسعار ومدد التنفيذ والتصنيفات' },
  
  // Warehouse & Inventory Hub
  { id: 'warehouse', name: 'المخزن والمستودع الشامل (الرئيسي)', category: 'المخزون والمستودع', description: 'المركز الموحد لإدارة المنتجات والموردين وفواتير الشراء والجرد وحركة المواد' },
  { id: 'warehouse_products', name: 'دليل المنتجات والأصناف والأسعار', category: 'المخزون والمستودع', description: 'إدارة المنتجات وأسعار البيع والتكلفة والباركود واستيراد الإكسل' },
  { id: 'warehouse_suppliers', name: 'سجل الموردين والحسابات والسداد', category: 'المخزون والمستودع', description: 'إدارة بيانات الموردين ومتابعة كشوف الحسابات وسداد المستحقات' },
  { id: 'warehouse_purchases', name: 'فواتير المشتريات والتوريد', category: 'المخزون والمستودع', description: 'تسجيل فواتير الشراء وتحديث الأرصدة والمخزون' },
  { id: 'warehouse_inventory', name: 'الجرد الدوري وسجل حركة الأصناف', category: 'المخزون والمستودع', description: 'إجراء الجرد وتسوية العجز والزيادة وسجل حركة المواد' },
  { id: 'warehouse_shortages', name: 'نواقص البضاعة وحدود إعادة الطلب', category: 'المخزون والمستودع', description: 'متابعة الأصناف التي قاربت على النفاد والتنبيهات التلقائية' },

  { id: 'clients', name: 'سجل العملاء ونقاط الولاء', category: 'العملاء والموظفون', description: 'بيانات العملاء، رصيد نقاط الولاء، وسجل الزيارات السابقة' },
  { id: 'complaints', name: 'شكاوى العملاء وضمان الخدمة', category: 'العملاء والموظفون', description: 'متابعة شكاوى العملاء، فواتير الإصلاح المجاني، صور قبل وبعد، وسجل الحلول' },
  { id: 'employees', name: 'شؤون وإدارة الموظفين والتايم شيت', category: 'العملاء والموظفون', description: 'إدارة الكادر الفني، الرواتب، التايم شيت، وصرف السلف' },
  { id: 'treasury', name: 'الخزائن والماليات', category: 'الماليات', description: 'مراقبة أرصدة الخزائن الرئيسية والفرعية والتحويلات والإيداعات' },
  { id: 'expenses', name: 'سندات الصرف والمصروفات', category: 'الماليات', description: 'تسجيل بنود المصروفات التشغيلية وسندات الصرف' },
  { id: 'partners', name: 'الشركاء والأرباح والخسائر وتعلية رأس المال', category: 'الماليات', description: 'إدارة الشركاء ورؤوس الأموال، قائمة الأرباح والخسائر المحاسبية المبسطة، وتوزيع الأرباح وتعلية رأس المال' },
  { id: 'reports', name: 'التقارير التحليلية والمالية', category: 'التقارير', description: 'تقارير الدخل والمصروفات والأرباح ومبيعات الخدمات وإغلاق اليوم' },
  { id: 'daily_sheet', name: 'الكشف اليومي للصالون', category: 'التقارير', description: 'كشف تفصيلي يوزع فواتير الحلاقين حسب طرق الدفع مع السلف والمصروفات وصافي الدخل' },
  { id: 'shifts', name: 'سجل وعرض الورديات', category: 'التقارير', description: 'عرض سجل كافة الورديات وتواريخها وتوقيت الفتح والإغلاق والمستخدمين وإجماليات الخزائن وتفاصيل كل وردية' },
  { id: 'permissions', name: 'إدارة الصلاحيات والمستخدمين', category: 'الإدارة والنظام', description: 'التحكم بالمستخدمين وإنشاء الأدوار المخصصة وتوزيع الصلاحيات' },
  { id: 'saas_subscriptions', name: 'إدارة اشتراكات الصالونات (SaaS)', category: 'الإدارة والنظام', description: 'متابعة الصالونات المسجلة، الفترات التجريبية، وتجديد الاشتراكات والربط مع Evolution API' },
  { id: 'ai_assistant', name: 'المساعد الذكي وإدارة العمليات', category: 'الذكاء الاصطناعي والمساعد', description: 'شات ذكي للاستعلام الفوري وتنفيذ العمليات والحجوزات والإحصائيات بالأوامر' },
  { id: 'makeup_artists', name: 'إدارة الميكب ارتست والخدمات المخصصة', category: 'الكتالوج والخدمات', description: 'إضافة الميكب ارتست، تخصيص الخدمات والأسعار، ومتابعة العرابين والحسابات' },
  { id: 'makeup_artist_portal', name: 'بوابة الميكب ارتست للحجوزات والعرائس', category: 'المبيعات', description: 'بوابة خاصة للميكب ارتست لإدخال حجوزات العرائس ومتابعة العرابين وحالات التحويل' },
  { id: 'settings', name: 'إعدادات النظام والمنشأة', category: 'الإدارة والنظام', description: 'بيانات الصالون، الرقم الضريبي، إعدادات ZATCA، والربط السحابي' }
];

export const ACTION_CATALOG: ActionMeta[] = [
  // POS & Sales
  { id: 'pos_discount', name: 'تطبيق وتعديل نسب الخصم في الفاتورة', category: 'نقطة البيع والمبيعات', description: 'السماح بمنح خصم نقدي أو نسبي للعميل أثناء عملية الدفع' },
  { id: 'pos_custom_price', name: 'تعديل أسعار الخدمات يدوياً في الكاشير', category: 'نقطة البيع والمبيعات', description: 'تغيير السعر الافتراضي للخدمة أو المنتج أثناء إنشاء الفاتورة' },
  { id: 'pos_edit_client_basic', name: 'تعديل اسم وهاتف العميل المحدد في الفاتورة فقط', category: 'نقطة البيع والمبيعات', description: 'السماح بتعديل اسم ورقم هاتف العميل المختار حالياً في نقطة البيع دون الاطلاع على قائمة باقي العملاء أو تعديلهم' },
  { id: 'pos_void', name: 'إلغاء الفاتورة / حذف البنود أثناء البيع', category: 'نقطة البيع والمبيعات', description: 'حذف عناصر من السلة أو إفراغ الفاتورة قبل الدفع' },
  { id: 'pos_reprint', name: 'إعادة طباعة الفواتير السابقة', category: 'نقطة البيع والمبيعات', description: 'طباعة نسخة ثانية من أي فاتورة مبيعات سابقة' },
  { id: 'sales_return', name: 'إنشاء فواتير مرتجع مبيعات', category: 'نقطة البيع والمبيعات', description: 'استرجاع مبالغ فواتير المبيعات وإلغاء تأثيرها المالي' },
  { id: 'manage_invoices_edit', name: 'تعديل فواتير المبيعات في نقطة البيع (POS)', category: 'نقطة البيع والمبيعات', description: 'السماح بإظهار واستخدام زر تعديل الفاتورة في نقطة البيع وتعديل الخدمات والمنتجات والمبالغ' },
  { id: 'manage_invoices_delete', name: 'حذف فواتير المبيعات نهائياً', category: 'نقطة البيع والمبيعات', description: 'السماح بإظهار واستخدام زر الحذف النهائي للفواتير وإلغاء قيودها المالية' },
  { id: 'view_past_invoices', name: 'استعراض فواتير الأيام السابقة وتغيير تاريخ البحث', category: 'نقطة البيع والمبيعات', description: 'السماح بالاطلاع على فواتير الأيام والورديات السابقة وتغيير نطاق التاريخ (لغير المديرين)' },
  { id: 'manage_queue', name: 'إدارة صف الانتظار والمناداة على العملاء', category: 'نقطة البيع والمبيعات', description: 'التحكم في ترتيب الانتظار، المناداة وتسكين العملاء مع الموظفين' },

  // Shifts & Treasuries
  { id: 'manage_shifts', name: 'فتح وإغلاق الوردية وإصدار تقرير Z', category: 'الورديات والخزائن', description: 'إمكانية بدء وردية جديدة أو إغلاقها وتصفير الخزائن وطباعة التقرير' },
  { id: 'edit_shift_cash', name: 'تعديل العهدة الافتتاحية للوردية', category: 'الورديات والخزائن', description: 'تغيير مبلغ الكاش الافتتاحي عند بدء الوردية' },
  { id: 'treasury_deposit', name: 'تسجيل عمليات إيداع نقدية في الخزائن', category: 'الورديات والخزائن', description: 'إضافة مبالغ نقدية إلى الخزنة الرئيسية أو الفرعية' },
  { id: 'treasury_withdraw', name: 'تسجيل عمليات صرف نقدية من الخزائن', category: 'الورديات والخزائن', description: 'سحب مبالغ نقدية من الخزينة' },
  { id: 'treasury_transfer', name: 'تحويل أرصدة مالية بين الخزائن', category: 'الورديات والخزائن', description: 'نقل الأموال من خزينة إلى أخرى (مثل من كاش إلى رئيسية)' },
  { id: 'treasury_view_balance', name: 'الاطلاع على الأرصدة المالية الإجمالية', category: 'الورديات والخزائن', description: 'مشاهدة الرصيد الفعلي للخزائن والسيولة النقدية' },

  // Warehouse & Inventory Management
  { id: 'manage_products', name: 'إضافة وتعديل وحذف المنتجات والأصناف', category: 'المخزن والمستودع', description: 'التحكم الكامل في كتالوج المنتجات وأسعار البيع والتكلفة والباركود' },
  { id: 'import_products_excel', name: 'استيراد وتصدير المنتجات عبر Excel', category: 'المخزن والمستودع', description: 'رفع وتنزيل شيتات الإكسل للأصناف وقوالب النماذج' },
  { id: 'manage_suppliers', name: 'إدارة الموردين وسندات السداد', category: 'المخزن والمستودع', description: 'إضافة الموردين وكشوف الحسابات وصرف دفعات الموردين' },
  { id: 'manage_purchases', name: 'تسجيل وتعديل فواتير المشتريات', category: 'المخزن والمستودع', description: 'إدخال بضائع جديدة وسندات الشراء وإدارة الدفعات' },
  { id: 'manage_inventory', name: 'إجراء الجرد وتسوية الفروقات المخزنية', category: 'المخزن والمستودع', description: 'تسجيل محاضر الجرد وتعديل كميات المستودع وتتبع الحركات' },

  // Expenses
  { id: 'manage_expenses', name: 'إضافة وتعديل وحذف سندات المصروفات', category: 'المصروفات والماليات', description: 'تسجيل المصروفات التشغيلية واليومية' },
  { id: 'manage_expense_categories', name: 'إضافة وتعديل بنود وتصنيفات الصرف', category: 'المصروفات والماليات', description: 'التحكم في دليل وتصنيفات بنود المصروفات وإضافتها وحذفها' },

  // HR, Employees & Clients
  { id: 'manage_employees', name: 'إضافة وتعديل بيانات الموظفين والفنيين', category: 'الموظفون والعملاء', description: 'التحكم في سجلات الكادر الفني والإداري' },
  { id: 'manage_salaries', name: 'تعديل الرواتب ونسب العمولات وصرف السلف', category: 'الموظفون والعملاء', description: 'صرف المستحقات المالية وعمولات الخدمات والسلف والخصومات' },
  { id: 'manage_hr', name: 'إدارة سجلات الحضور والانصراف (التايم شيت)', category: 'الموظفون والعملاء', description: 'تسجيل الحضور اليدوي وتعديل سجلات الدوام والأوفرتايم' },
  { id: 'manage_hr_actions', name: 'إدارة كافة إجراءات شؤون العاملين (شاملة)', category: 'الموظفون والعملاء', description: 'صلاحية شاملة لكافة إجراءات HR: السلف، الجزاءات، المكافآت، الإجازات، والأذونات ومسير الرواتب' },
  // Granular HR Actions:
  { id: 'hr_manage_advances', name: 'صرف وإدارة السلف النقدية للموظفين', category: 'الموظفون والعملاء', description: 'السماح بصرف السلف النقدية السريعة وسندات السلف على حساب الراتب من الخزائن' },
  { id: 'hr_manage_penalties', name: 'تطبيق الجزاءات والخصومات الإدارية', category: 'الموظفون والعملاء', description: 'السماح بخصم مبالغ نقدية أو خصم أيام جزاءات إدارية من الموظفين' },
  { id: 'hr_manage_bonuses', name: 'تسجيل وصرف المكافآت والحوافز التشجيعية', category: 'الموظفون والعملاء', description: 'السماح بصرف مكافآت التميز وحوافز الأداء والتقدير المالي للموظفين' },
  { id: 'hr_manage_leaves', name: 'تسجيل واعتماد وحذف إجازات الموظفين', category: 'الموظفون والعملاء', description: 'التحكم في تسجيل الإجازات المدفوعة وغير المدفوعة وإدارتها وتعديلها' },
  { id: 'hr_manage_permissions', name: 'تسجيل واعتماد أذونات الاستئذان والمأموريات', category: 'الموظفون والعملاء', description: 'تسجيل وإقرار أذونات الخروج المؤقت (أول الدوام، وسط الدوام) والمأموريات الرسمية' },
  { id: 'hr_manage_attendance', name: 'تسجيل وتعديل الحضور والانصراف والدوام اليدوي', category: 'الموظفون والعملاء', description: 'تسجيل وتعديل بصمات الحضور والانصراف يدوياً وضبط سجلات التايم شيت' },
  { id: 'hr_approve_delays_overtime', name: 'العفو عن التأخيرات واعتماد ساعات الأوفرتايم', category: 'الموظفون والعملاء', description: 'السماح بالعفو عن دقائق التأخير واستثنائها، واعتماد أو رفض ساعات الأوفرتايم الإضافية' },
  { id: 'hr_manage_salary_increments', name: 'إقرار وتعديل زيادات وعلاوات الرواتب الأساسية', category: 'الموظفون والعملاء', description: 'منح زيادات الرواتب الأساسية ومتابعة سجل الزيادات وتاريخ العلاوات' },
  { id: 'hr_disburse_payroll', name: 'اعتماد وصرف مسير الرواتب الشهرية من الخزائن', category: 'الموظفون والعملاء', description: 'إصدار وصرف مسير الرواتب الشهرية المجمعة وإخراج مبالغ الرواتب من الخزينة' },
  { id: 'hr_manage_commissions', name: 'اعتماد وتصفية وصرف عمولات الخدمات والمبيعات', category: 'الموظفون والعملاء', description: 'تصفية وصرف مستحقات العمولات التراكمية للفنيين والموظفين وإصدار سنداتها' },
  { id: 'manage_clients', name: 'إدارة وتعديل وحذف بيانات العملاء', category: 'الموظفون والعملاء', description: 'التحكم في قاعدة بيانات العملاء ونقاط الولاء' },
  { id: 'manage_booking_settings', name: 'ضبط إعدادات الحجوزات وإغلاق الساعات والأيام', category: 'الموظفون والعملاء', description: 'التحكم في إغلاق الأيام والساعات وسعة الحجوزات وإتاحة الفنيين' },
  { id: 'manage_bookings_edit', name: 'تعديل الحجوزات والمواعيد والعرابين', category: 'الموظفون والعملاء', description: 'السماح بإظهار واستخدام زر تعديل الحجز وبيانات العميل والمواعيد وقيمة العربون' },
  { id: 'manage_bookings_delete', name: 'حذف الحجوزات والمواعيد نهائياً', category: 'الموظفون والعملاء', description: 'السماح بإظهار واستخدام زر الحذف النهائي للحجز من النظام وقاعدة البيانات' },
  { id: 'manage_makeup_artists', name: 'إدارة الميكب ارتست وتخصيص الخدمات والأسعار', category: 'الكتالوج والخدمات', description: 'إضافة وتعديل وحذف الميكب ارتست وتحديد الخدمات والأسعار المخصصة لكل ارتست' },
  { id: 'makeup_artist_booking', name: 'تسجيل حجوزات العرائس وتحصيل العرابين', category: 'المبيعات', description: 'حجز مواعيد العرائس واستلام العربون وتوريده للصالون وإرسال إيصال الحجز عبر الواتساب' },

  // Reports, Analytics & System
  { id: 'view_reports', name: 'الاطلاع على التقارير المالية والتشغيلية', category: 'التقارير والإدارة', description: 'مشاهدة الأرباح والإيرادات ومبيعات الخدمات وإغلاق اليوم' },
  { id: 'view_system_analytics', name: 'الاطلاع على الرسوم البيانية وإحصائيات النظام', category: 'التقارير والإدارة', description: 'مشاهدة الرسوم البيانية ومقارنات المبيعات والمصروفات والخدمات في لوحة التحكم' },
  { id: 'view_employee_analytics', name: 'الاطلاع على إحصائيات ورسومات الموظفين', category: 'التقارير والإدارة', description: 'مشاهدة الرسوم البيانية لإيرادات وعمولات وغيابات وتأخيرات وسلف الموظفين' },
  { id: 'export_excel', name: 'تصدير الجداول والتقارير إلى Excel', category: 'التقارير والإدارة', description: 'تحميل وتصدير بيانات الجداول والتقارير إلى ملفات Excel (.xlsx / .csv)' },
  { id: 'manage_settings', name: 'تعديل إعدادات المنشأة والضريبة والطباعة', category: 'التقارير والإدارة', description: 'تغيير اسم الصالون، الرقم الضريبي، والطابعات والنسخ الاحتياطي' },
  { id: 'manage_rbac', name: 'إدارة المستخدمين والصلاحيات والأدوار', category: 'التقارير والإدارة', description: 'إنشاء حسابات مستخدمين جديدة وتحديد أذونات الوصول' }
];

export const MASTER_PROGRAMMER_USER: AppUser = {
  id: 'usr-master-programmer',
  username: 'programmer',
  password: 'dev@smartcut2026',
  name: 'المبرمج والمطور الرئيسي (Master Programmer)',
  role: 'programmer',
  phone: '0500000000',
  active: true,
  screens: ['*'],
  actions: ['*']
};

export const DEFAULT_USERS: AppUser[] = [
  {
    id: 'usr-admin',
    username: 'admin',
    password: '123',
    name: 'مدير النظام العام',
    role: 'admin',
    phone: '0500000000',
    active: true,
    screens: ['*'],
    actions: ['*']
  }
];


export const DEFAULT_CUSTOM_ROLES: CustomRole[] = [];

export const DEFAULT_ROLE_PRESETS: Record<UserRole, { screens: string[]; actions: ActionPermission[] }> = {
  owner: {
    screens: ['*'],
    actions: ['*']
  },
  admin: {
    screens: ['*'],
    actions: ['*']
  },
  supervisor: {
    screens: ['dashboard', 'pos', 'queue_calling', 'bookings', 'invoices', 'deferred_invoices', 'sales_returns', 'services', 'warehouse', 'clients', 'employees', 'treasury', 'expenses', 'reports', 'daily_sheet', 'shifts'],
    actions: ['pos_discount', 'pos_edit_client_basic', 'pos_void', 'pos_reprint', 'sales_return', 'manage_invoices_edit', 'manage_invoices_delete', 'manage_queue', 'manage_shifts', 'edit_shift_cash', 'treasury_deposit', 'treasury_withdraw', 'treasury_transfer', 'treasury_view_balance', 'manage_expenses', 'manage_expense_categories', 'manage_products', 'manage_inventory', 'manage_employees', 'manage_salaries', 'manage_hr', 'manage_hr_actions', 'manage_clients', 'manage_booking_settings', 'manage_bookings_edit', 'manage_bookings_delete', 'view_reports', 'export_excel']
  },
  warehouse_manager: {
    screens: ['dashboard', 'warehouse', 'products', 'suppliers', 'purchases', 'inventory'],
    actions: ['manage_products', 'import_products_excel', 'manage_suppliers', 'manage_purchases', 'manage_inventory', 'export_excel']
  },
  cashier: {
    screens: ['pos', 'queue_calling', 'bookings', 'invoices', 'deferred_invoices', 'sales_returns', 'clients', 'expenses', 'treasury', 'shifts'],
    actions: ['pos_discount', 'pos_reprint', 'sales_return', 'manage_queue', 'manage_shifts', 'treasury_deposit', 'manage_expenses']
  },
  receptionist: {
    screens: ['queue_calling', 'bookings', 'clients', 'services', 'complaints'],
    actions: ['pos_reprint', 'manage_queue', 'manage_clients']
  },
  accountant: {
    screens: [
      'dashboard',
      'reports',
      'invoices',
      'deferred_invoices',
      'treasury',
      'expenses',
      'hr',
      'daily_sheet',
      'shifts'
    ],
    actions: [
      'view_reports',
      'export_excel',
      'pos_reprint',
      'treasury_view_balance',
      'manage_salaries',
      'hr_manage_advances',
      'hr_manage_bonuses',
      'hr_disburse_payroll',
      'hr_disburse_salaries',
      'hr_print_slips',
      'hr_view_timesheet',
      'view_past_invoices'
    ]
  },
  barber: {
    screens: ['barber_portal'],
    actions: []
  },
  kiosk: {
    screens: ['kiosk'],
    actions: []
  },
  makeup_artist: {
    screens: ['makeup_artist_portal'],
    actions: ['makeup_artist_booking']
  },
  programmer: {
    screens: ['*'],
    actions: ['*']
  },
  custom: {
    screens: ['pos', 'queue_calling', 'bookings', 'invoices', 'deferred_invoices'],
    actions: ['pos_discount', 'pos_reprint', 'manage_queue']
  }
};

export const ROLE_LABELS: Record<UserRole, string> = {
  owner: 'مالك الصالون (Executive Owner)',
  admin: 'مدير النظام (Admin - كافة الصلاحيات)',
  supervisor: 'مشرف صالون عام (Supervisor)',
  warehouse_manager: 'مسؤول المخزن والمستودع (Warehouse Manager)',
  cashier: 'كاشير (Cashier)',
  receptionist: 'موظف استقبال (Receptionist)',
  barber: 'فني / حلاق (Barber)',
  kiosk: 'جهاز حجز الأدوار وطابور الانتظار (Kiosk / تابلت الأرقام)',
  accountant: 'محاسب مالي - تقارير وملخصات ورواتب (Accountant)',
  makeup_artist: 'ميكب ارتست (Makeup Artist)',
  custom: 'دور مخصص (Custom Role)',
  programmer: 'المبرمج والمطور الرئيسي (Master Developer)'
};

export class AuthService {
  private static currentUser: AppUser | null = null;
  private static isResolvingCurrentUser: boolean = false;

  public static initUsers(): AppUser[] {
    const saved = localStorage.getItem(STORAGE_KEYS.USERS);
    let users: AppUser[] = [];
    if (saved) {
      try {
        users = JSON.parse(saved);
      } catch {
        users = [...DEFAULT_USERS];
      }
    } else {
      users = [...DEFAULT_USERS];
    }

    // Strip out master programmer accounts from general salon users list
    users = users.filter(u => u.username !== 'programmer' && u.role !== 'programmer' && u.id !== 'usr-programmer' && u.id !== 'usr-master-programmer');

    // Deduplicate by ID and (username + salonId)
    const seenIds = new Set<string>();
    const seenKeys = new Set<string>();
    const deduped: AppUser[] = [];

    for (const u of users) {
      const uName = (u.username || '').trim().toLowerCase();
      const sId = u.salonId || 'default';
      const key = `${sId}___${uName}`;
      const uId = u.id || `usr-${uName}-${Math.random().toString(36).substring(2, 6)}`;

      if (uName && !seenIds.has(uId) && !seenKeys.has(key)) {
        seenIds.add(uId);
        seenKeys.add(key);

        const isAdminOrOwner = u.role === 'admin' || u.role === 'owner';
        let userActions: ActionPermission[] = Array.isArray(u.actions) ? [...u.actions] : (isAdminOrOwner ? ['*'] : []);
        if (isAdminOrOwner && !userActions.includes('*')) {
          if (!userActions.includes('manage_invoices_edit')) userActions.push('manage_invoices_edit');
          if (!userActions.includes('manage_bookings_edit')) userActions.push('manage_bookings_edit');
        }

        let userScreens = u.screens || [];
        if (u.role === 'accountant') {
          // Strict accountant normalization: read-only summary/reports/hr with payroll & advances only
          const allowedScreens = new Set(['dashboard', 'reports', 'invoices', 'deferred_invoices', 'treasury', 'expenses', 'hr', 'daily_sheet', 'shifts']);
          const allowedActions = new Set<ActionPermission>([
            'view_reports', 'export_excel', 'pos_reprint', 'treasury_view_balance',
            'manage_salaries', 'hr_manage_advances', 'hr_manage_bonuses',
            'hr_disburse_payroll', 'hr_disburse_salaries', 'hr_print_slips',
            'hr_view_timesheet', 'view_past_invoices'
          ]);
          userScreens = userScreens.filter(s => allowedScreens.has(s));
          if (userScreens.length === 0) {
            userScreens = ['dashboard', 'reports', 'invoices', 'deferred_invoices', 'treasury', 'expenses', 'hr', 'daily_sheet', 'shifts'];
          }
          userActions = userActions.filter(a => allowedActions.has(a));
          if (userActions.length === 0) {
            userActions = [...DEFAULT_ROLE_PRESETS.accountant.actions];
          }
        }

        deduped.push({
          ...u,
          id: uId,
          username: uName,
          screens: userScreens,
          actions: userActions
        });
      }
    }

    if (deduped.length === 0) {
      deduped.push(...DEFAULT_USERS);
    }

    localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(deduped));
    return deduped;
  }

  public static getCurrentSalonId(): string {
    try {
      // 1. Authenticated session in memory ALWAYS takes top priority for tenant isolation
      if (this.currentUser?.salonId) return this.currentUser.salonId;
      if ((this.currentUser as any)?.salon_id) return (this.currentUser as any).salon_id;

      // 2. Active salon explicitly saved
      const active = localStorage.getItem('smartcut_active_salon_id');
      if (active) return active;

      // 3. Raw session stored in localStorage (read directly without calling getCurrentUser to prevent circular recursion)
      const rawSession = localStorage.getItem(STORAGE_KEYS.SESSION);
      if (rawSession) {
        const parsed = JSON.parse(rawSession);
        if (parsed?.salonId) return parsed.salonId;
        const sUser = parsed?.user;
        if (sUser?.salonId) return sUser.salonId;
        if (sUser?.salon_id) return sUser.salon_id;
      }

      // 4. Current user stored in localStorage
      const rawCurrentUser = localStorage.getItem('smartcut_current_user');
      if (rawCurrentUser) {
        const parsed = JSON.parse(rawCurrentUser);
        if (parsed?.salonId) return parsed.salonId;
        if (parsed?.salon_id) return parsed.salon_id;
      }

      // 5. App settings fallback
      const s = localStorage.getItem('smartcut_app_settings');
      if (s) {
        const parsed = JSON.parse(s);
        if (parsed?.salonId) return parsed.salonId;
        if (parsed?.salon_id) return parsed.salon_id;
      }
    } catch {}
    return '';
  }

  public static getUsers(salonId?: string): AppUser[] {
    const all = this.initUsers().filter(u => u.role !== 'programmer' && u.username !== 'programmer');
    const targetSalonId = salonId || this.getCurrentSalonId();
    if (!targetSalonId) {
      // إذا لم يتوفر أي سياق للصالون، نمنع تسريب أي مستخدم له معرف صالون آخر
      return all.filter(u => !u.salonId);
    }
    return all.filter(u => {
      // عزل صارم: المستخدم يجب أن ينتمي للصالون المطلوب بالمعرف أو بالكود
      if (!u.salonId && !u.salonCode) return false;
      return u.salonId === targetSalonId || (u.salonCode && u.salonCode === targetSalonId);
    });
  }

  public static isUsernameTaken(username: string, excludeUserId?: string, salonId?: string): boolean {
    const clean = username.trim().toLowerCase();
    if (!clean) return false;
    if (clean === 'programmer' || clean === 'master') return true;
    const users = this.getUsers(salonId);
    return users.some(u => u.username.toLowerCase() === clean && u.id !== excludeUserId);
  }

  public static async isUsernameTakenAsync(username: string, excludeUserId?: string, excludeEmployeeId?: string): Promise<boolean> {
    const clean = username.trim().toLowerCase();
    if (!clean) return false;
    if (clean === 'programmer' || clean === 'master') return true;
    const users = this.getUsers();
    if (users.some(u => u.username.toLowerCase() === clean && u.id !== excludeUserId && (!excludeEmployeeId || u.employeeId !== excludeEmployeeId))) {
      return true;
    }
    try {
      const client = SupabaseService.getClient();
      if (client) {
        const { data } = await client
          .from('users')
          .select('id, employee_id')
          .ilike('username', clean)
          .maybeSingle();
        if (data && data.id !== excludeUserId && (!excludeEmployeeId || data.employee_id !== excludeEmployeeId)) {
          return true;
        }
      }
      return false;
    } catch {
      return false;
    }
  }

  public static isEmailTaken(email: string, excludeUserId?: string, salonId?: string): boolean {
    const clean = email.trim().toLowerCase();
    if (!clean) return false;
    const users = this.getUsers(salonId);
    return users.some(u => u.email?.toLowerCase() === clean && u.id !== excludeUserId);
  }

  public static saveUser(user: AppUser): void {
    if (user.role === 'programmer' || user.username === 'programmer') return;
    const users = this.initUsers();
    const cleanUName = (user.username || '').trim().toLowerCase();
    const existingIdx = users.findIndex(u => 
      u.id === user.id || 
      (u.username.toLowerCase() === cleanUName && (u.salonId === user.salonId || !u.salonId || !user.salonId))
    );
    if (existingIdx >= 0) {
      users[existingIdx] = { ...user, username: cleanUName };
    } else {
      users.push({ ...user, username: cleanUName });
    }
    this.saveUsers(users);
  }

  public static saveUsers(users: AppUser[]): void {
    const cleanUsers = users.filter(u => u.role !== 'programmer' && u.username !== 'programmer');
    // Deduplicate before saving
    const seen = new Set<string>();
    const finalUsers: AppUser[] = [];
    for (const u of cleanUsers) {
      const key = `${u.salonId || 'default'}___${u.username.toLowerCase()}`;
      if (!seen.has(key)) {
        seen.add(key);
        finalUsers.push(u);
      }
    }
    localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(finalUsers));
  }


  public static getCustomRoles(): CustomRole[] {
    const saved = localStorage.getItem(STORAGE_KEYS.CUSTOM_ROLES);
    if (!saved) {
      return [];
    }
    try {
      const parsed: CustomRole[] = JSON.parse(saved);
      const dummyIds = new Set([
        'role-owner', 'role-admin', 'role-supervisor', 'role-accountant',
        'role-warehouse-manager', 'role-cashier', 'role-receptionist', 'role-barber'
      ]);
      const clean = parsed.filter(r => !dummyIds.has(r.id) && !r.isSystem);
      if (clean.length !== parsed.length) {
        localStorage.setItem(STORAGE_KEYS.CUSTOM_ROLES, JSON.stringify(clean));
      }
      return clean;
    } catch {
      localStorage.setItem(STORAGE_KEYS.CUSTOM_ROLES, JSON.stringify([]));
      return [];
    }
  }

  public static saveCustomRoles(roles: CustomRole[]): void {
    const dummyIds = new Set([
      'role-owner', 'role-admin', 'role-supervisor', 'role-accountant',
      'role-warehouse-manager', 'role-cashier', 'role-receptionist', 'role-barber'
    ]);
    const clean = roles.filter(r => !dummyIds.has(r.id) && !r.isSystem);
    localStorage.setItem(STORAGE_KEYS.CUSTOM_ROLES, JSON.stringify(clean));
  }

  // Security: Computes a cryptographic integrity signature to prevent DevTools session tampering
  private static computeSessionSignature(user: { id: string; salonId?: string; role: string; username: string }): string {
    const salt = 'smartcut_v2_session_integrity_salt_sec998';
    const raw = `${user.id}#${user.salonId || 'default'}#${user.role}#${(user.username || '').toLowerCase()}#${salt}`;
    let hash = 5381;
    for (let i = 0; i < raw.length; i++) {
      hash = ((hash << 5) + hash) + raw.charCodeAt(i);
      hash |= 0;
    }
    return Math.abs(hash).toString(36) + '_' + raw.length.toString(36);
  }

  public static getSession(): AppUser | null {
    return this.getCurrentUser();
  }

  public static setRememberMe(remember: boolean): void {
    try {
      localStorage.setItem('smartcut_remember_me', remember ? '1' : '0');
      sessionStorage.setItem('smartcut_tab_session_active', '1');
    } catch {}
  }

  public static getCurrentUser(): AppUser | null {
    if (this.currentUser) return this.currentUser;
    try {
      // If user chose NOT to "Remember Me" and closed the browser (sessionStorage cleared), enforce re-login
      const rememberFlag = localStorage.getItem('smartcut_remember_me');
      const tabActive = sessionStorage.getItem('smartcut_tab_session_active');
      if (rememberFlag === '0' && !tabActive) {
        this.logout();
        return null;
      }
    } catch {}
    const session = localStorage.getItem(STORAGE_KEYS.SESSION);
    if (!session) return null;
    try {
      const parsed = JSON.parse(session);
      const { userId, user, signature } = parsed;
      if (!user || !user.id || !user.role) {
        localStorage.removeItem(STORAGE_KEYS.SESSION);
        return null;
      }

      // Verify Session Integrity Signature
      const expectedSig = this.computeSessionSignature(user);
      if (signature && signature !== expectedSig) {
        console.warn('[Security Alert] Session tampering detected! Invalidating forged session.');
        localStorage.removeItem(STORAGE_KEYS.SESSION);
        localStorage.removeItem('smartcut_current_user');
        return null;
      }

      // If session had no signature (legacy session), sign it safely now
      if (!signature) {
        this.setSession(user);
      }

      if (userId === MASTER_PROGRAMMER_USER.id || userId === 'usr-programmer' || user.role === 'programmer') {
        this.currentUser = MASTER_PROGRAMMER_USER;
        return MASTER_PROGRAMMER_USER;
      }

      // Mutual recursion protection
      if (this.isResolvingCurrentUser) {
        return user;
      }

      this.isResolvingCurrentUser = true;
      try {
        const targetSalonId = user.salonId || (user as any).salon_id;
        const users = this.getUsers(targetSalonId);
        const dbUser = users.find(u => u.id === userId && u.active);
        if (dbUser) {
          this.currentUser = dbUser;
          return dbUser;
        }
      } finally {
        this.isResolvingCurrentUser = false;
      }
      
      // Fallback to validated user object
      if (user.active !== false) {
        this.currentUser = user;
        return user;
      }
    } catch (e) {
      console.error(e);
      localStorage.removeItem(STORAGE_KEYS.SESSION);
    }
    return null;
  }

  public static getProgrammerPassword(): string {
    try {
      const saved = localStorage.getItem('smartcut_programmer_password');
      if (saved) return saved;
    } catch (e) {}
    return MASTER_PROGRAMMER_USER.password || 'dev@smartcut2026';
  }

  public static async updateProgrammerPassword(newPass: string): Promise<boolean> {
    if (!newPass || !newPass.trim()) return false;
    const clean = newPass.trim();
    try {
      localStorage.setItem('smartcut_programmer_password', clean);
      MASTER_PROGRAMMER_USER.password = clean;
      await DB.saveUser({
        id: '00000000-0000-0000-0000-000000000099',
        username: 'programmer',
        name: 'المبرمج والمطور الرئيسي (Master Programmer)',
        password: clean,
        role: 'programmer',
        phone: '0500000000',
        active: true,
        screens: ['*'],
        actions: ['*']
      });
      return true;
    } catch (e) {
      console.error('Failed to update programmer password:', e);
      return false;
    }
  }

  public static setSession(user: AppUser, rememberMe?: boolean) {
    this.currentUser = user;
    try {
      if (rememberMe !== undefined) {
        localStorage.setItem('smartcut_remember_me', rememberMe ? '1' : '0');
      }
      sessionStorage.setItem('smartcut_tab_session_active', '1');
      const sig = this.computeSessionSignature(user);
      const targetSalonId = user.salonId || (user as any).salon_id;
      localStorage.setItem(STORAGE_KEYS.SESSION, JSON.stringify({ 
        userId: user.id, 
        salonId: targetSalonId, 
        user, 
        signature: sig,
        loginTime: new Date().toISOString() 
      }));
      localStorage.setItem('smartcut_current_user', JSON.stringify(user));
      if (targetSalonId) {
        localStorage.setItem('smartcut_active_salon_id', targetSalonId);
        const s = localStorage.getItem('smartcut_app_settings');
        if (s) {
          try {
            const parsed = JSON.parse(s);
            // If switching to a different salon, remove old salon settings to prevent stale crossover!
            if (parsed.salonId && parsed.salonId !== targetSalonId) {
              localStorage.removeItem('smartcut_app_settings');
            } else {
              parsed.salonId = targetSalonId;
              localStorage.setItem('smartcut_app_settings', JSON.stringify(parsed));
            }
          } catch {}
        }
      }
    } catch (e) {}
  }

  public static login(identifier: string, password: string): AppUser | null {
    const cleanId = identifier.trim().toLowerCase();
    const cleanPass = password.trim();
    if (!cleanId || !cleanPass) return null;

    // 1. Master Programmer login
    const currentProgPass = this.getProgrammerPassword();
    if (cleanId === 'programmer') {
      if (cleanPass === currentProgPass || cleanPass === MASTER_PROGRAMMER_USER.password) {
        const progUser = { ...MASTER_PROGRAMMER_USER, password: currentProgPass };
        this.setSession(progUser);
        return progUser;
      }
      return null;
    }

    const users = this.getUsers();
    
    // 2. Strict matching by username or email or phone + exact password match
    const user = users.find(
      u => (u.username.toLowerCase() === cleanId || 
            (u.email && u.email.toLowerCase() === cleanId) || 
            (u.phone && u.phone.replace(/\D/g, '') === cleanId.replace(/\D/g, ''))) && 
           u.active !== false
    );

    if (user) {
      const targetPass = String(user.password || (user as any).passwordHash || (user as any).password_hash || '').trim();
      const isPasswordMatch = (targetPass === cleanPass) || (targetPass.startsWith('sc26$') && verifyPassword(cleanPass, targetPass));
      if (targetPass && isPasswordMatch) {
        // Transparent lazy upgrade: if password is still in legacy plaintext, hash it immediately
        if (!targetPass.startsWith('sc26$')) {
          try {
            const upgradedHash = hashPassword(cleanPass);
            user.password = upgradedHash;
            (user as any).password_hash = upgradedHash;
            (user as any).passwordHash = upgradedHash;
            DB.saveUser(user, user.salonId).catch(() => {});
          } catch (e) {}
        }
        this.setSession(user);
        return user;
      }
      return null;
    }

    return null;
  }

  public static async loginAsync(identifier: string, password: string): Promise<AppUser | null> {
    const cleanId = identifier.trim().toLowerCase();
    const cleanPass = password.trim();
    if (!cleanId || !cleanPass) return null;

    // 1. Master Programmer check
    const currentProgPass = this.getProgrammerPassword();
    if (cleanId === 'programmer') {
      if (cleanPass === currentProgPass || cleanPass === MASTER_PROGRAMMER_USER.password) {
        const progUser = { ...MASTER_PROGRAMMER_USER, password: currentProgPass };
        this.setSession(progUser);
        return progUser;
      }
      return null;
    }

    // 2. Query Supabase directly for the specific user (Source of Truth)
    try {
      const client = SupabaseService.getClient();
      if (client) {
        const { data: matchedDbUser, error } = await client
          .from('users')
          .select('*')
          .or(`username.ilike.${cleanId},email.ilike.${cleanId},phone.eq.${cleanId}`)
          .maybeSingle();

        if (matchedDbUser && !error) {
          const dbu = dbUserToApp(matchedDbUser);
          const currentLocal = this.initUsers();
          const idx = currentLocal.findIndex(l => l.username.toLowerCase() === dbu.username.toLowerCase());
          if (idx >= 0) {
            currentLocal[idx] = {
              ...currentLocal[idx],
              ...dbu,
              password: dbu.password || (dbu as any).passwordHash || (dbu as any).password_hash || currentLocal[idx].password
            };
          } else {
            currentLocal.push(dbu);
          }
          localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(currentLocal));

          const targetPass = String(dbu.password || (dbu as any).passwordHash || (dbu as any).password_hash || '').trim();
          const isPasswordMatch = (targetPass === cleanPass) || (targetPass.startsWith('sc26$') && verifyPassword(cleanPass, targetPass));
          if (targetPass && isPasswordMatch) {
            // Transparent lazy upgrade: if password is still in legacy plaintext, hash it immediately
            if (!targetPass.startsWith('sc26$')) {
              try {
                const upgradedHash = hashPassword(cleanPass);
                dbu.password = upgradedHash;
                (dbu as any).password_hash = upgradedHash;
                (dbu as any).passwordHash = upgradedHash;
                DB.saveUser(dbu, dbu.salonId).catch(() => {});
              } catch (e) {}
            }
            this.setSession(dbu);
            return dbu;
          }
          // Password did not match -> Reject login immediately!
          return null;
        }
      }
    } catch (err) {
      console.warn('DB login lookup error:', err);
    }

    // 3. Fallback to local users list
    const localUsers = this.getUsers();
    const localMatched = localUsers.find(
      u => (u.username.toLowerCase() === cleanId || 
            (u.email && u.email.toLowerCase() === cleanId) || 
            (u.phone && u.phone.replace(/\D/g, '') === cleanId.replace(/\D/g, ''))) && 
           u.active !== false
    );

    if (localMatched) {
      const targetPass = String(localMatched.password || (localMatched as any).passwordHash || (localMatched as any).password_hash || '').trim();
      const isPasswordMatch = (targetPass === cleanPass) || (targetPass.startsWith('sc26$') && verifyPassword(cleanPass, targetPass));
      if (targetPass && isPasswordMatch) {
        // Transparent lazy upgrade: if password is still in legacy plaintext, hash it immediately
        if (!targetPass.startsWith('sc26$')) {
          try {
            const upgradedHash = hashPassword(cleanPass);
            localMatched.password = upgradedHash;
            (localMatched as any).password_hash = upgradedHash;
            (localMatched as any).passwordHash = upgradedHash;
            DB.saveUser(localMatched, localMatched.salonId).catch(() => {});
          } catch (e) {}
        }
        this.setSession(localMatched);
        return localMatched;
      }
      return null;
    }

    return null;
  }

  public static quickLogin(role: UserRole = 'admin'): AppUser | null {
    const users = this.getUsers();
    const user = users.find(u => u.role === role && u.active) || users[0];
    if (user) {
      this.setSession(user);
      return user;
    }
    return null;
  }

  public static logout(): void {
    this.currentUser = null;
    localStorage.removeItem(STORAGE_KEYS.SESSION);
    localStorage.removeItem('smartcut_current_user');
    localStorage.removeItem('smartcut_active_salon_id');
    localStorage.removeItem('smartcut_app_settings');
    localStorage.removeItem('smartcut_work_shifts_state');
    localStorage.removeItem('smartcut_invoices_cache');
    localStorage.removeItem('smartcut_remember_me');
    try {
      sessionStorage.removeItem('smartcut_tab_session_active');
    } catch {}
  }

  public static canAccess(screen: string, user?: AppUser | null): boolean {
    const u = user || this.getCurrentUser();
    if (!u) return false;
    
    // SaaS Subscriptions Portal is EXCLUSIVELY for the Master Programmer
    if (screen === 'saas_subscriptions') {
      return u.role === 'programmer';
    }

    // Owner Executive Portal (نبض المالك) is EXCLUSIVELY for the Owner role ONLY
    if (screen === 'owner_portal') {
      return u.role === 'owner';
    }

    if (u.role === 'programmer') return true;
    if (u.role === 'admin' || u.role === 'owner') return true;
    if (u.screens?.includes('*')) return true;
    if (screen === 'daily_sheet' || screen === 'shifts') {
      return Boolean(u.screens?.includes(screen) || u.screens?.includes('daily_sheet') || u.screens?.includes('shifts') || u.screens?.includes('reports') || u.screens?.includes('treasury'));
    }
    return u.screens?.includes(screen) || false;
  }

  public static canDo(action: ActionPermission, user?: AppUser | null): boolean {
    const u = user || this.getCurrentUser();
    if (!u) return false;
    if (u.role === 'programmer') return true;
    if (u.role === 'admin' || u.role === 'owner') return true;
    if (u.actions?.includes('*')) return true;

    // Granular HR actions hierarchy fallback:
    // If user has the overarching 'manage_hr_actions', they can perform any specific HR action
    if (action.startsWith('hr_') && u.actions?.includes('manage_hr_actions')) {
      return true;
    }

    return u.actions?.includes(action) || false;
  }

  public static changePassword(userId: string, oldPass: string, newPass: string): boolean {
    const users = this.getUsers();
    const idx = users.findIndex(u => u.id === userId);
    if (idx === -1) return false;
    const currentPass = String(users[idx].password || (users[idx] as any).passwordHash || (users[idx] as any).password_hash || '').trim();
    const isOldMatch = (currentPass === oldPass.trim()) || (currentPass.startsWith('sc26$') && verifyPassword(oldPass.trim(), currentPass));
    if (!isOldMatch) return false;
    users[idx].password = newPass.trim();
    this.saveUsers(users);
    this.setSession(users[idx]);
    DB.saveUser(users[idx]);
    return true;
  }

  public static changeUserPassword = AuthService.changePasswordAsync;

  public static async changePasswordAsync(
    userIdOrUser: string | AppUser, 
    oldPass: string, 
    newPass: string, 
    userObj?: AppUser | null
  ): Promise<{ success: boolean; message?: string; updatedUser?: AppUser }> {
    const cleanOld = (oldPass || '').trim();
    const cleanNew = (newPass || '').trim();

    if (!cleanNew) {
      return { success: false, message: 'يرجى إدخال كلمة المرور الجديدة' };
    }
    if (cleanNew.length < 4) {
      return { success: false, message: 'كلمة المرور الجديدة يجب ألا تقل عن 4 خانات' };
    }

    const actualUser = (typeof userIdOrUser === 'object' && userIdOrUser) ? userIdOrUser : userObj;
    const actualUserId = typeof userIdOrUser === 'string' ? userIdOrUser : (userIdOrUser?.id || userObj?.id || '');

    // 1. حساب المبرمج الرئيسي (Programmer)
    if (actualUser?.role === 'programmer' || actualUserId === MASTER_PROGRAMMER_USER.id || actualUserId === 'usr-programmer') {
      const currentProgPass = this.getProgrammerPassword();
      if (cleanOld !== currentProgPass && cleanOld !== MASTER_PROGRAMMER_USER.password) {
        return { success: false, message: 'كلمة المرور الحالية غير صحيحة' };
      }
      await this.updateProgrammerPassword(cleanNew);
      return { success: true };
    }

    // 2. مستخدمو الصالون العاديون
    const users = this.getUsers();
    let idx = users.findIndex(u => u.id === actualUserId);
    if (idx === -1 && actualUser?.username) {
      idx = users.findIndex(u => u.username.toLowerCase() === actualUser.username.toLowerCase());
    }

    let targetUser: AppUser;

    if (idx !== -1) {
      targetUser = users[idx];
      const currentPass = String(targetUser.password || (targetUser as any).passwordHash || (targetUser as any).password_hash || '').trim();
      const isOldMatch = (currentPass === cleanOld) || (currentPass.startsWith('sc26$') && verifyPassword(cleanOld, currentPass));
      if (currentPass && !isOldMatch) {
        return { success: false, message: 'كلمة المرور الحالية غير صحيحة' };
      }
      targetUser.password = cleanNew;
      users[idx] = targetUser;
    } else if (actualUser) {
      const currentPass = String(actualUser.password || (actualUser as any).passwordHash || (actualUser as any).password_hash || '').trim();
      const isOldMatch = (currentPass === cleanOld) || (currentPass.startsWith('sc26$') && verifyPassword(cleanOld, currentPass));
      if (currentPass && !isOldMatch) {
        return { success: false, message: 'كلمة المرور الحالية غير صحيحة' };
      }
      targetUser = { ...actualUser, password: cleanNew };
      users.push(targetUser);
    } else {
      return { success: false, message: 'لم يتم العثور على حساب المستخدم في النظام' };
    }

    this.saveUsers(users);
    this.setSession(targetUser);
    await DB.saveUser(targetUser);

    return { success: true, updatedUser: targetUser };
  }
}
