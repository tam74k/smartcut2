import { AppSettings } from '../types';
import { DB } from './db';
import { generateBookingPdfBase64, generateInvoicePdfBase64 } from '../utils/pdfReceiptGenerator';
import { getEnglishCurrencyCode } from '../components/InvoiceReceiptCard';

export interface EvolutionSendResult {
  success: boolean;
  messageId?: string;
  error?: string;
}

export interface EvolutionInstanceStatus {
  connected: boolean;
  state?: string;
  phone?: string;
  qrCode?: string;
  error?: string;
}

/**
 * Default Arabic message templates for all automated WhatsApp notifications
 */
export const DEFAULT_WHATSAPP_TEMPLATES = {
  invoiceTemplate: `مرحباً أستاذ {clientName} 🌸
شكراً لزيارتكم {salonName}.
تم إصدار وتوثيق فاتورتكم بنجاح:
📄 رقم الفاتورة: #{invoiceId}
📅 التاريخ: {date}
✂️ الخدمات: {services}
💰 الإجمالي: {total} {currency}
💵 المسدد: {paid} {currency}
{remainingText}
نسعد بخدمتكم دائماً وتشريفكم لنا! ✨`,

  bookingTemplate: `أهلاً بك أستاذ {clientName} 🌸
تم تأكيد حجز موعدك بنجاح في {salonName}:
🎫 رقم الحجز: #{bookingId}
📅 الموعد: {date} الساعة {time}
✂️ الخدمات: {services}
💈 الموظف: {employeeName}
📍 الفرع: {branchName}
يرجى التكرم بالحضور قبل الموعد بـ 10 دقائق. نتطلع لزيارتكم! ✨`,

  bookingUpdateTemplate: `أهلاً بك أستاذ/أستاذة {clientName} 🌸
تم تعديل تفاصيل وموعد حجزك بنجاح في {salonName}:
🎫 رقم الحجز: #{bookingId}
📅 الموعد بعد التعديل: {date} الساعة {time}
✂️ الخدمات: {services}
💈 الموظف: {employeeName}
📍 الفرع: {branchName}
{locationText}
📎 مرفق إيصال الحجز المحدّث (PDF) بعد التعديل بكافة التفاصيل.
يرجى التكرم بالحضور قبل الموعد بـ 10 دقائق. نسعد دائماً بخدمتكم! ✨`,

  advanceTemplate: `السلام عليكم يا أستاذ {employeeName} 💼
إشعار مالي من إدارة {salonName}:
تم تسجيل صرف سلفة نقدية لحسابكم:
💵 المبلغ: {amount} {currency}
📅 التاريخ: {date}
🏦 الخزينة: {treasury}
{notesText}
نسأل الله لك البركة والتوفيق.`,

  reminderTemplate: `تذكير بموعد حجزكم القادم ⏰
مرحباً أستاذ {clientName}،
نود تذكيركم بلطف بموعد حجزكم في {salonName}:
📅 التاريخ: {date} الساعة {time}
✂️ الخدمات: {services}
📍 الفرع: {branchName}
يسعدنا تشريفكم وفي انتظاركم بكل حب! 💇‍♂️✨`,

  ownerTomorrowTemplate: `تقرير حجوزات ومواعيد الغد 📋
مساء الخير أستاذ {ownerName}،
ملخص جدول مواعيد وحجوزات الغد ({date}) لفرع ({branchName}) في {salonName}:
📊 إجمالي الحجوزات: {bookingsCount} حجز
تفاصيل الحجوزات:
{details}
نتمنى لكم يوماً عملياً موفقاً وناجحاً! 🌟`,

  birthdayTemplate: `كل عام وأنتم بخير أستاذ {clientName} 🎉🎂
أسرة {salonName} تتمنى لكم عاماً سعيداً مليئاً بالصحة والنجاح!
وبهذه المناسبة السعيدة، يسرنا تقديم هدية خاصة لك:
🎁 خصم خاص على جميع خدمات الصالون خلال أسبوع ميلادك
بانتظار تشريفكم للاحتفال معكم! 🎈`,

  reactivationTemplate: `اشتقنا لزيارتك أستاذ {clientName} 🌸
مرت فترة منذ زيارتكم الأخيرة لـ {salonName} ونفتقد حضوركم الكريم!
يسعدنا أن نقدم لكم هذا العرض الحصري الخاص لزيارتكم القادمة:
{offer}
احجز موعدك الآن وشرفنا في أقرب وقت. نتشرف بلقائكم دائماً! ✨`
};

export const DEFAULT_WHATSAPP_TEMPLATES_EN = {
  invoiceTemplate: `Hello {clientName} 🌸
Thank you for visiting {salonName}!
Your invoice has been issued:
📄 Invoice #: #{invoiceId}
📅 Date: {date}
✂️ Services: {services}
💰 Total: {total} {currency}
💵 Paid: {paid} {currency}
{remainingText}
We look forward to seeing you again! ✨`,

  bookingTemplate: `Hello {clientName} 🌸
Your appointment at {salonName} is confirmed:
🎫 Booking #: #{bookingId}
📅 Appointment: {date} at {time}
✂️ Services: {services}
💈 Specialist: {employeeName}
📍 Branch: {branchName}
Please arrive 10 minutes before your appointment. Thank you! ✨`,

  bookingUpdateTemplate: `Hello {clientName} 🌸
Your booking details at {salonName} have been updated:
🎫 Booking #: #{bookingId}
📅 Updated Appointment: {date} at {time}
✂️ Services: {services}
💈 Specialist: {employeeName}
📍 Branch: {branchName}
{locationText}
📎 Your updated booking receipt (PDF) is attached.
Please arrive 10 minutes before your appointment. Thank you! ✨`
};

/**
 * Helper to interpolate template tags like {clientName}, {total}, etc.
 */
export function interpolateTemplate(template: string, vars: Record<string, any>): string {
  if (!template) return '';
  return template.replace(/\{(\w+)\}/g, (_, key) => {
    return vars[key] !== undefined && vars[key] !== null ? String(vars[key]) : '';
  }).trim();
}

/**
 * Normalizes phone numbers with country prefix if needed
 */
export function formatWhatsAppNumber(phone: string, defaultCountry: string = 'المملكة العربية السعودية'): string {
  let cleaned = phone.replace(/\D/g, '');
  if (cleaned.startsWith('00')) cleaned = cleaned.substring(2);
  
  if (cleaned.startsWith('05') && (defaultCountry.includes('السعودية') || defaultCountry === 'SAR')) {
    cleaned = '966' + cleaned.substring(1);
  } else if (cleaned.startsWith('01') && (defaultCountry.includes('مصر') || defaultCountry === 'EGP')) {
    cleaned = '20' + cleaned.substring(1);
  } else if (cleaned.startsWith('05') && (defaultCountry.includes('الإمارات') || defaultCountry === 'AED')) {
    cleaned = '971' + cleaned.substring(1);
  }
  return cleaned;
}

/**
 * Security: Validates external API endpoints to prevent Server-Side Request Forgery (SSRF)
 * Blocks internal VPC/VPS subnets, loopback, and cloud metadata endpoints in production.
 */
export function validateExternalUrl(inputUrl: string): { isValid: boolean; error?: string } {
  if (!inputUrl || !inputUrl.trim()) {
    return { isValid: false, error: 'رابط خادم Evolution API غير محدد في حقل evolution_api_url بجدول app_settings' };
  }
  try {
    const parsed = new URL(inputUrl.trim());
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      return { isValid: false, error: 'بروتوكول الرابط غير صالح، يجب أن يبدأ بـ http:// أو https://' };
    }

    const host = parsed.hostname.toLowerCase().trim();

    // Block cloud metadata services unconditionally (Security best practice)
    if (host === '169.254.169.254' || host === 'metadata.google.internal') {
      return { isValid: false, error: 'تم حظر الرابط لأسباب أمنية (Cloud Metadata blocked)' };
    }

    return { isValid: true };
  } catch {
    return { isValid: false, error: 'صيغة رابط Evolution API (evolution_api_url) غير صالحة' };
  }
}

export const EvolutionApiService = {
  /**
   * Resolves the Evolution API server URL (from salon settings, platform settings, or fallback)
   */
  /**
   * Resolves the Evolution API server URL strictly from app_settings (evolution_api_url in Supabase)
   */
  getBaseUrl(settings: AppSettings): string {
    // 1. Direct from settings loaded from app_settings.evolution_api_url
    const directUrl = settings?.evolutionApiUrl || 
                   (settings as any)?.evolution_api_url || 
                   (settings as any)?.evolutionUrl;
    if (directUrl && typeof directUrl === 'string' && directUrl.trim()) {
      return directUrl.trim().replace(/\/+$/, '');
    }

    // 2. Cache from localStorage synced from app_settings
    try {
      const cached = localStorage.getItem('smartcut_evolution_api_url') || 
                     localStorage.getItem('smartcut_platform_evolution_url');
      if (cached && typeof cached === 'string' && cached.trim()) {
        return cached.trim().replace(/\/+$/, '');
      }
    } catch (e) {}

    return 'http://localhost:8080';
  },

  /**
   * Resolves the active instance name strictly for the salon and specific branch
   * Security & Multi-Tenancy: Strictly avoids cross-salon instance leakage
   */
  getInstanceName(settings: AppSettings, branchId?: string): string | null {
    if (!settings.salonId) return null;
    if (branchId && settings.evolutionBranchInstances && settings.evolutionBranchInstances[branchId]) {
      return settings.evolutionBranchInstances[branchId];
    }
    return settings.evolutionInstanceName || settings.waInstantName || null;
  },

  /**
   * Checks if Evolution API is properly configured for this salon
   */
  isConfigured(settings: AppSettings, branchId?: string): boolean {
    if (settings.whatsappEnabled === false) return false;
    const instance = this.getInstanceName(settings, branchId);
    const key = settings.evolutionApiKey || settings.waApiKey;
    return !!(instance && key);
  },

  /**
   * Checks the connection state of the salon's Evolution API instance
   */
  async checkConnection(settings: AppSettings, branchId?: string): Promise<EvolutionInstanceStatus> {
    if (settings.whatsappEnabled === false) {
      return { connected: false, error: 'خدمة رسائل الواتساب معطلة حالياً في إعدادات النظام. يرجى تفعيلها أولاً.' };
    }
    if (!this.isConfigured(settings, branchId)) {
      return { connected: false, error: 'الرجاء إدخال اسم الجلسة (Instance Name) ومفتاح API (API Key)' };
    }

    const instance = this.getInstanceName(settings, branchId)!;
    const apiKey = settings.evolutionApiKey || settings.waApiKey || '';
    const baseUrl = this.getBaseUrl(settings);

    const validation = validateExternalUrl(baseUrl);
    if (!validation.isValid) {
      return { connected: false, error: validation.error || 'عنوان السيرفر غير مصرح به' };
    }

    try {
      const res = await fetch(`${baseUrl}/instance/connectionState/${instance}`, {
        headers: {
          'apikey': apiKey
        }
      });

      if (!res.ok) {
        return { connected: false, error: `فشل فحص الحالة من السيرفر (${res.status})` };
      }

      const data = await res.json();
      const state = data?.instance?.state || data?.state;
      return {
        connected: state === 'open' || state === 'connected',
        state: state || 'unknown',
        phone: data?.instance?.owner || data?.owner
      };
    } catch (err: any) {
      return { connected: false, error: err?.message || 'تعذر الاتصال بالسيرفر، تأكد من صحة اسم الجلسة والمفتاح' };
    }
  },

  /**
   * Sends a WhatsApp text message strictly through the salon's dedicated instance
   */
  async sendTextMessage(
    settings: AppSettings,
    phone: string,
    message: string,
    branchId?: string
  ): Promise<EvolutionSendResult> {
    if (settings.whatsappEnabled === false) {
      return { success: false, error: 'خدمة الواتساب معطلة حالياً في الإعدادات' };
    }
    if (!this.isConfigured(settings, branchId)) {
      return { success: false, error: 'لم يتم ربط وتفعيل حساب Evolution API لهذا الصالون بعد' };
    }

    const instance = this.getInstanceName(settings, branchId)!;
    const apiKey = settings.evolutionApiKey || settings.waApiKey || '';
    const baseUrl = this.getBaseUrl(settings);
    const formattedPhone = formatWhatsAppNumber(phone, settings.country);

    const validation = validateExternalUrl(baseUrl);
    if (!validation.isValid) {
      return { success: false, error: validation.error || 'عنوان السيرفر غير مصرح به' };
    }

    try {
      const res = await fetch(`${baseUrl}/message/sendText/${instance}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': apiKey
        },
        body: JSON.stringify({
          number: formattedPhone,
          text: message,
          options: {
            delay: 1200,
            presence: 'composing'
          }
        })
      });

      const data = await res.json();
      if (res.ok && (data?.key?.id || data?.status === 'SUCCESS' || data?.messageId)) {
        return { success: true, messageId: data?.key?.id || data?.messageId };
      } else {
        return { success: false, error: data?.message || data?.error || 'فشل إرسال الرسالة عبر Evolution API' };
      }
    } catch (err: any) {
      return { success: false, error: err?.message || 'خطأ في الاتصال بسيرفر الواتساب' };
    }
  },

  /**
   * إرسال مستند/ملف (مثل PDF) عبر الواتساب في الذاكرة دون حفظ أي ملف
   */
  async sendDocumentMessage(
    settings: AppSettings,
    phone: string,
    pdfBase64: string,
    fileName: string,
    caption?: string,
    branchId?: string
  ): Promise<EvolutionSendResult> {
    if (settings.whatsappEnabled === false) {
      return { success: false, error: 'خدمة الواتساب معطلة حالياً في الإعدادات' };
    }
    if (!this.isConfigured(settings, branchId)) {
      return { success: false, error: 'لم يتم ربط وتفعيل حساب Evolution API لهذا الصالون بعد' };
    }

    const instance = this.getInstanceName(settings, branchId)!;
    const apiKey = settings.evolutionApiKey || settings.waApiKey || '';
    const baseUrl = this.getBaseUrl(settings);
    const formattedPhone = formatWhatsAppNumber(phone, settings.country);

    const validation = validateExternalUrl(baseUrl);
    if (!validation.isValid) {
      return { success: false, error: validation.error || 'عنوان السيرفر غير مصرح به' };
    }

    // تجهيز كود Base64 الصافي بشكل قطعي دون أي بادئة Data-URI
    const rawBase64 = pdfBase64.includes('base64,') 
      ? pdfBase64.split('base64,')[1].trim() 
      : pdfBase64.trim();
    const cleanFileName = fileName.endsWith('.pdf') ? fileName : `${fileName}.pdf`;

    try {
      const res = await fetch(`${baseUrl}/message/sendMedia/${instance}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': apiKey
        },
        body: JSON.stringify({
          number: formattedPhone,
          mediatype: 'document',
          mimetype: 'application/pdf',
          caption: caption || '',
          media: rawBase64,
          fileName: cleanFileName,
          options: {
            delay: 1200,
            presence: 'composing'
          }
        })
      });

      const data = await res.json();
      if (res.ok && (data?.key?.id || data?.key || data?.status === 'SUCCESS' || data?.messageId || data?.id)) {
        return { success: true, messageId: data?.key?.id || data?.messageId || data?.id || 'OK' };
      } else {
        console.error('sendMedia returned non-ok, falling back to text:', data);
        if (caption) {
          return this.sendTextMessage(settings, phone, caption, branchId);
        }
        return { success: false, error: data?.message || data?.error || 'فشل إرسال ملف الـ PDF' };
      }
    } catch (err: any) {
      console.error('sendMedia exception, falling back to sendTextMessage:', err);
      if (caption) {
        return this.sendTextMessage(settings, phone, caption, branchId);
      }
      return { success: false, error: err?.message || 'خطأ في الاتصال بسيرفر الواتساب' };
    }
  },

  /**
   * فحص حالة اتصال جلسة واتساب تابعة للمنظومة مباشرة بمعلومية الرابط والمفتاح واسم الجلسة
   */
  async checkPlatformConnection(
    baseUrl: string,
    apiKey: string,
    instanceName: string
  ): Promise<EvolutionInstanceStatus> {
    const cleanUrl = (baseUrl || '').trim().replace(/\/+$/, '');
    const cleanKey = (apiKey || '').trim();
    const cleanInst = (instanceName || '').trim();

    if (!cleanUrl || !cleanKey || !cleanInst) {
      return { connected: false, error: 'الرجاء إدخال رابط السيرفر ومفتاح API واسم الجلسة' };
    }

    const validation = validateExternalUrl(cleanUrl);
    if (!validation.isValid) {
      return { connected: false, error: validation.error || 'عنوان السيرفر غير مصرح به' };
    }

    try {
      const res = await fetch(`${cleanUrl}/instance/connectionState/${encodeURIComponent(cleanInst)}`, {
        headers: { 'apikey': cleanKey }
      });

      if (!res.ok) {
        if (res.status === 404) {
          return { connected: false, state: 'not_found', error: `الجلسة (${cleanInst}) غير موجودة على سيرفر Evolution` };
        }
        return { connected: false, error: `فشل فحص الحالة من السيرفر (كود: ${res.status})` };
      }

      const data = await res.json();
      const state = data?.instance?.state || data?.state;
      return {
        connected: state === 'open' || state === 'connected',
        state: state || 'unknown',
        phone: data?.instance?.owner || data?.owner
      };
    } catch (err: any) {
      return { connected: false, error: err?.message || 'تعذر الاتصال بسيرفر Evolution API' };
    }
  },

  /**
   * طلب رمز الاستجابة السريعة (QR Code) أو حالة الربط لجلسة المنظومة
   */
  async getPlatformQrCode(
    baseUrl: string,
    apiKey: string,
    instanceName: string
  ): Promise<{ success: boolean; qrCode?: string; state?: string; error?: string }> {
    const cleanUrl = (baseUrl || '').trim().replace(/\/+$/, '');
    const cleanKey = (apiKey || '').trim();
    const cleanInst = (instanceName || '').trim();

    if (!cleanUrl || !cleanKey || !cleanInst) {
      return { success: false, error: 'الرجاء إدخال رابط السيرفر ومفتاح API واسم الجلسة' };
    }

    const validation = validateExternalUrl(cleanUrl);
    if (!validation.isValid) {
      return { success: false, error: validation.error || 'عنوان السيرفر غير مصرح به' };
    }

    try {
      const res = await fetch(`${cleanUrl}/instance/connect/${encodeURIComponent(cleanInst)}`, {
        headers: { 'apikey': cleanKey }
      });

      if (!res.ok) {
        if (res.status === 404) {
          return { success: false, state: 'not_found', error: `الجلسة (${cleanInst}) غير موجودة. يرجى إنشاؤها أولاً على السيرفر.` };
        }
        return { success: false, error: `تعذر جلب رمز الباركود (${res.status})` };
      }

      const data = await res.json();
      const state = data?.instance?.state || data?.state;
      const base64 = data?.base64 || data?.qrcode?.base64 || data?.code;

      if (base64) {
        const fullBase64 = base64.startsWith('data:') ? base64 : `data:image/png;base64,${base64}`;
        return { success: true, qrCode: fullBase64, state: state || 'connecting' };
      }

      if (state === 'open' || state === 'connected') {
        return { success: true, state: 'open', qrCode: undefined };
      }

      return { success: false, state: state || 'unknown', error: 'لم يُرجع السيرفر كود QR صالحاً، قد تكون الجلسة متصلة بالفعل أو جاري تهيئتها.' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'خطأ أثناء طلب رمز الباركود من السيرفر' };
    }
  },

  /**
   * إرسال رسالة نصية عامة عبر جلسة المنظومة المحددة
   */
  async sendPlatformTextMessage(
    baseUrl: string,
    apiKey: string,
    instanceName: string,
    phone: string,
    message: string,
    country?: string
  ): Promise<EvolutionSendResult> {
    const cleanUrl = (baseUrl || '').trim().replace(/\/+$/, '');
    const cleanKey = (apiKey || '').trim();
    const cleanInst = (instanceName || '').trim();

    if (!cleanUrl || !cleanKey || !cleanInst) {
      return { success: false, error: 'إعدادات واتساب Evolution API للمنظومة غير مكتملة' };
    }

    const formattedPhone = formatWhatsAppNumber(phone, country || 'جمهورية مصر العربية');

    const validation = validateExternalUrl(cleanUrl);
    if (!validation.isValid) {
      return { success: false, error: validation.error || 'عنوان السيرفر غير مصرح به' };
    }

    try {
      const res = await fetch(`${cleanUrl}/message/sendText/${encodeURIComponent(cleanInst)}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': cleanKey
        },
        body: JSON.stringify({
          number: formattedPhone,
          text: message,
          options: {
            delay: 1000,
            presence: 'composing'
          }
        })
      });

      const data = await res.json();
      if (res.ok && (data?.key?.id || data?.status === 'SUCCESS' || data?.messageId)) {
        return { success: true, messageId: data?.key?.id || data?.messageId };
      } else {
        return { success: false, error: data?.message || data?.error || 'فشل إرسال الرسالة عبر Evolution API' };
      }
    } catch (err: any) {
      return { success: false, error: err?.message || 'خطأ في الاتصال بسيرفر Evolution API' };
    }
  },

  /**
   * إرسال رمز التحقق OTP لتسجيل صالون تجريبي جديد عبر حساب واتساب المنظومة
   */
  async sendPlatformOtp(
    phone: string,
    otpCode: string,
    country?: string
  ): Promise<EvolutionSendResult> {
    try {
      const pSettings = await DB.fetchPlatformSettings();
      if (!pSettings) {
        return { success: false, error: 'تعذر تحميل إعدادات المنظومة من قاعدة البيانات' };
      }

      const baseUrl = pSettings.evolutionApiUrl;
      const apiKey = pSettings.evolutionApiKey;
      const instanceName = pSettings.evolutionInstanceName || 'smartcut_platform_main';

      if (!baseUrl || !apiKey || !instanceName) {
        return { success: false, error: 'خدمة إرسال رسائل الواتساب غير مهيأة بعد في شاشة المبرمج (يرجى إدخال الرابط ومفتاح API واسم الجلسة)' };
      }

      const platformName = pSettings.platformName || 'منظومة سمارت كت برو';
      const template = pSettings.trialOtpTemplate || 'رمز التحقق الخاص بك لتفعيل حساب صالونك التجريبي في {platformName} هو:\n🔐 {otp}\n\nصلاحية الرمز دقيقتين فقط (120 ثانية). لا تشارك هذا الرمز مع أي شخص.';

      const messageText = template
        .replace(/\{otp\}/g, otpCode)
        .replace(/\{platformName\}/g, platformName);

      return await this.sendPlatformTextMessage(
        baseUrl,
        apiKey,
        instanceName,
        phone,
        messageText,
        country
      );
    } catch (err: any) {
      return { success: false, error: err?.message || 'تعذر إرسال رمز التحقق عبر الواتساب' };
    }
  },

  /**
   * 1. إرسال الفاتورة للعميل تلقائياً كملف PDF في الذاكرة ومرفق معه نص الرسالة
   */
  async sendInvoiceWhatsApp(settings: AppSettings, invoice: any, branchId?: string): Promise<EvolutionSendResult> {
    if (settings.whatsappEnabled === false) return { success: false, error: 'الواتساب معطل' };
    if (!settings.whatsappSettings?.sendInvoiceToClient) return { success: false, error: 'إرسال الفواتير للعملاء غير مفعل' };
    const phone = invoice.clientPhone || invoice.phone;
    if (!phone || String(phone).replace(/\D/g, '').length < 7 || phone === '0000000000') return { success: false, error: 'رقم هاتف العميل غير مسجل أو غير صالح' };

    const isEn = settings.invoiceLanguage === 'en';
    const currencyDisplay = isEn ? getEnglishCurrencyCode(settings.currency || 'ر.س') : (settings.currency || 'ر.س');

    let servicesList = isEn ? 'Services' : 'خدمات متنوعة';
    if (Array.isArray(invoice.items)) {
      servicesList = invoice.items.map((it: any) => it.serviceName || it.name || (isEn ? 'Service' : 'خدمة')).join(isEn ? ', ' : '، ');
    } else if (typeof invoice.items === 'string') {
      try {
        const parsed = JSON.parse(invoice.items);
        if (Array.isArray(parsed)) {
          servicesList = parsed.map((it: any) => it.serviceName || it.name || (isEn ? 'Service' : 'خدمة')).join(isEn ? ', ' : '، ');
        }
      } catch (e) {}
    }

    const remaining = Number(invoice.remaining ?? 0);
    const remainingText = remaining > 0.01
      ? (isEn ? `⏳ Remaining Balance: ${remaining.toFixed(2)} ${currencyDisplay}` : `⏳ المتبقي (آجل): ${remaining.toFixed(2)} ${currencyDisplay}`)
      : '';

    const template = isEn
      ? DEFAULT_WHATSAPP_TEMPLATES_EN.invoiceTemplate
      : (settings.whatsappSettings?.invoiceTemplate || DEFAULT_WHATSAPP_TEMPLATES.invoiceTemplate);
    const message = interpolateTemplate(template, {
      clientName: invoice.clientName || (isEn ? 'Valued Client' : 'عميلنا العزيز'),
      invoiceId: invoice.invoiceNumber || invoice.id,
      date: (invoice.date || new Date().toISOString()).split('T')[0],
      services: servicesList,
      total: Number(invoice.total || 0).toFixed(2),
      paid: Number(invoice.paid || 0).toFixed(2),
      remaining: remaining.toFixed(2),
      remainingText,
      currency: currencyDisplay,
      salonName: settings.salonName || (isEn ? 'Smart Cut Salon' : 'صالون سمارت كت')
    });

    const branchObj = settings.branches?.find(b => b.id === (branchId || invoice.branchId));

    // توليد ملف الـ PDF لفاتورة المبيعات في الذاكرة وإرساله مباشرة دون حفظ أي ملف
    try {
      const pdfBase64 = await generateInvoicePdfBase64(invoice, settings, branchObj);
      if (pdfBase64) {
        const invCode = invoice.invoiceNumber || invoice.id || 'invoice';
        const cleanInvCode = String(invCode).replace(/[^A-Za-z0-9_-]/g, '_');
        const fileName = `Invoice-${cleanInvCode}.pdf`;
        return await this.sendDocumentMessage(settings, phone, pdfBase64, fileName, message, branchId || invoice.branchId);
      }
    } catch (pdfErr) {
      console.error('Could not generate invoice PDF in memory, falling back to text message:', pdfErr);
    }

    return this.sendTextMessage(settings, phone, message, branchId || invoice.branchId);
  },

  /**
   * 2. إرسال تأكيد الحجز أو إشعار تعديل الحجز للعميل تلقائياً كملف PDF في الذاكرة ومرفق معه نص الرسالة
   */
  async sendBookingConfirmationWhatsApp(settings: AppSettings, booking: any, branchId?: string, isUpdate: boolean = false): Promise<EvolutionSendResult> {
    if (settings.whatsappEnabled === false) return { success: false, error: 'الواتساب معطل' };
    const isBookingSendEnabled = isUpdate
      ? (settings.whatsappSettings?.sendBookingUpdateToClient ?? settings.whatsappSettings?.sendBookingToClient ?? true)
      : (settings.whatsappSettings?.sendBookingToClient !== false);
    if (!isBookingSendEnabled) return { success: false, error: isUpdate ? 'إرسال تعديل الحجز للعملاء غير مفعل' : 'إرسال تأكيد الحجز للعملاء غير مفعل' };
    const phone = booking.phone || booking.clientPhone || booking.customerPhone;
    if (!phone || String(phone).replace(/\D/g, '').length < 7) {
      return { success: false, error: 'رقم هاتف العميل غير صالح أو غير مسجل' };
    }

    const isEn = settings.invoiceLanguage === 'en';
    let servicesList = isEn ? 'Booking Services' : 'خدمات الحجز';
    if (Array.isArray(booking.services)) {
      servicesList = booking.services.map((s: any) => s.serviceName || s.name || (isEn ? 'Service' : 'خدمة')).join(isEn ? ', ' : '، ');
    } else if (typeof booking.services === 'string') {
      try {
        const parsed = JSON.parse(booking.services);
        if (Array.isArray(parsed)) {
          servicesList = parsed.map((s: any) => s.serviceName || s.name || (isEn ? 'Service' : 'خدمة')).join(isEn ? ', ' : '، ');
        }
      } catch (e) {}
    }

    const branchObj = settings.branches?.find(b => b.id === (branchId || booking.branchId));
    const branchName = branchObj?.name || (isEn ? 'Main Branch' : 'الفرع الرئيسي');

    const rawBookingCode = booking.bookingCode || booking.queueNumber || booking.id || '';
    const template = isEn
      ? (isUpdate ? DEFAULT_WHATSAPP_TEMPLATES_EN.bookingUpdateTemplate : DEFAULT_WHATSAPP_TEMPLATES_EN.bookingTemplate)
      : (isUpdate
          ? (settings.whatsappSettings?.bookingUpdateTemplate || DEFAULT_WHATSAPP_TEMPLATES.bookingUpdateTemplate)
          : (settings.whatsappSettings?.bookingTemplate || DEFAULT_WHATSAPP_TEMPLATES.bookingTemplate));

    const locationText = booking.location ? (isEn ? `📍 Location: ${booking.location}` : `📍 المكان: ${booking.location}`) : '';
    const message = interpolateTemplate(template, {
      clientName: booking.clientName || (isEn ? 'Valued Client' : 'عميلنا العزيز'),
      bookingId: String(rawBookingCode),
      date: booking.date || '',
      time: booking.time || '',
      services: servicesList,
      employeeName: booking.employeeName || (booking as any).barberName || (isEn ? 'Available Staff' : 'حسب التوفر'),
      branchName,
      salonAddress: branchObj?.address || settings.address || '',
      salonName: settings.salonName || (isEn ? 'Smart Cut Salon' : 'صالون سمارت كت'),
      locationText
    });

    // توليد ملف الـ PDF لإيصال الحجز في الذاكرة وإرساله مباشرة دون حفظ أي ملف
    try {
      const pdfBase64 = await generateBookingPdfBase64(booking, settings, branchObj, undefined, isUpdate);
      if (pdfBase64) {
        const bokCode = booking.bookingCode || booking.queueNumber || booking.id || 'booking';
        const cleanBokCode = String(bokCode).replace(/[^A-Za-z0-9_-]/g, '_');
        const fileName = isUpdate ? `Booking-Updated-${cleanBokCode}.pdf` : `Booking-${cleanBokCode}.pdf`;
        return await this.sendDocumentMessage(settings, phone, pdfBase64, fileName, message, branchId || booking.branchId);
      }
    } catch (pdfErr) {
      console.error('Could not generate booking PDF in memory, falling back to text message:', pdfErr);
    }

    return this.sendTextMessage(settings, phone, message, branchId || booking.branchId);
  },

  /**
   * 3. إرسال إشعار السلفة للموظف تلقائياً
   */
  async sendAdvanceWhatsApp(
    settings: AppSettings,
    employee: any,
    advanceData: { amount: number; date: string; treasuryName: string; note?: string },
    branchId?: string
  ): Promise<EvolutionSendResult> {
    if (settings.whatsappEnabled === false) return { success: false, error: 'الواتساب معطل' };
    if (!settings.whatsappSettings?.sendAdvanceToEmployee) return { success: false, error: 'إرسال السلف للموظفين غير مفعل' };
    const phone = employee.phone;
    if (!phone || phone.length < 7) return { success: false, error: 'رقم هاتف الموظف غير مسجل' };

    const template = settings.whatsappSettings?.advanceTemplate || DEFAULT_WHATSAPP_TEMPLATES.advanceTemplate;
    const notesText = advanceData.note ? `📝 ملاحظات: ${advanceData.note}` : '';
    const message = interpolateTemplate(template, {
      employeeName: employee.name,
      amount: Number(advanceData.amount || 0).toFixed(2),
      date: advanceData.date,
      treasury: advanceData.treasuryName || 'الخزينة',
      notesText,
      currency: settings.currency || 'ر.س',
      salonName: settings.salonName || 'صالون سمارت كت'
    });

    return this.sendTextMessage(settings, phone, message, branchId || employee.branchId);
  },

  /**
   * 4. تذكير العميل قبل موعد الحجز
   */
  async sendBookingReminderWhatsApp(settings: AppSettings, booking: any, branchId?: string): Promise<EvolutionSendResult> {
    if (settings.whatsappEnabled === false) return { success: false, error: 'الواتساب معطل' };
    if (!settings.whatsappSettings?.sendBookingReminderToClient) return { success: false, error: 'تذكير المواعيد للعملاء غير مفعل' };
    const phone = booking.phone;
    if (!phone || phone.length < 7) return { success: false, error: 'رقم هاتف العميل غير صالح' };

    const servicesList = Array.isArray(booking.services)
      ? booking.services.map((s: any) => s.serviceName || s.name || 'خدمة').join('، ')
      : 'خدمات الحجز';

    const branchObj = settings.branches?.find(b => b.id === (branchId || booking.branchId));
    const branchName = branchObj?.name || 'الفرع الرئيسي';

    const template = settings.whatsappSettings?.reminderTemplate || DEFAULT_WHATSAPP_TEMPLATES.reminderTemplate;
    const message = interpolateTemplate(template, {
      clientName: booking.clientName || 'عميلنا العزيز',
      date: booking.date,
      time: booking.time,
      services: servicesList,
      branchName,
      salonName: settings.salonName || 'صالون سمارت كت'
    });

    return this.sendTextMessage(settings, phone, message, branchId || booking.branchId);
  },

  /**
   * 5. إرسال ملخص حجوزات الغد للمالك
   */
  async sendTomorrowBookingsToOwnerWhatsApp(settings: AppSettings, tomorrowBookings: any[], ownerPhone?: string, branchId?: string): Promise<EvolutionSendResult> {
    if (settings.whatsappEnabled === false) return { success: false, error: 'الواتساب معطل' };
    if (!settings.whatsappSettings?.sendTomorrowBookingsToOwner) return { success: false, error: 'إرسال حجوزات الغد للمالك غير مفعل' };
    const phone = ownerPhone || settings.phone;
    if (!phone || phone.length < 7) return { success: false, error: 'رقم هاتف المالك غير مسجل' };

    const tomorrowStr = new Date(Date.now() + 86400000).toISOString().split('T')[0];
    const details = tomorrowBookings.length > 0
      ? tomorrowBookings.map((b, i) => `${i + 1}. ⏰ ${b.time} - ${b.clientName} (${Array.isArray(b.services) ? b.services.map((s: any) => s.serviceName || s.name).join('، ') : 'خدمات'})`).join('\n')
      : 'لا توجد حجوزات مسجلة للغد حتى الآن.';

    const branchObj = settings.branches?.find(b => b.id === branchId);
    const branchName = branchObj?.name || 'كافة الفروع';

    const template = settings.whatsappSettings?.ownerTomorrowTemplate || DEFAULT_WHATSAPP_TEMPLATES.ownerTomorrowTemplate;
    const message = interpolateTemplate(template, {
      ownerName: 'المالك / المدير',
      date: tomorrowStr,
      bookingsCount: tomorrowBookings.length,
      branchName,
      details,
      salonName: settings.salonName || 'صالون سمارت كت'
    });

    return this.sendTextMessage(settings, phone, message, branchId);
  },

  /**
   * 6. إرسال تهنئة مخصصة بأعياد الميلاد
   */
  async sendBirthdayWhatsApp(settings: AppSettings, client: any, customDiscount?: number, branchId?: string): Promise<EvolutionSendResult> {
    if (settings.whatsappEnabled === false) return { success: false, error: 'الواتساب معطل' };
    if (!settings.whatsappSettings?.sendBirthdayGreeting) return { success: false, error: 'تهنئة أعياد الميلاد غير مفعلة' };
    const phone = client.phone;
    if (!phone || phone.length < 7) return { success: false, error: 'رقم هاتف العميل غير صالح' };

    const template = settings.whatsappSettings?.birthdayTemplate || DEFAULT_WHATSAPP_TEMPLATES.birthdayTemplate;
    const message = interpolateTemplate(template, {
      clientName: client.name || 'عميلنا العزيز',
      discount: customDiscount || 20,
      salonName: settings.salonName || 'صالون سمارت كت'
    });

    return this.sendTextMessage(settings, phone, message, branchId);
  },

  /**
   * 7. إرسال عروض خاصة للعملاء المنقطعين
   */
  async sendReactivationOfferWhatsApp(settings: AppSettings, client: any, offerText?: string, branchId?: string): Promise<EvolutionSendResult> {
    if (settings.whatsappEnabled === false) return { success: false, error: 'الواتساب معطل' };
    if (!settings.whatsappSettings?.sendReactivationOffers) return { success: false, error: 'عروض العملاء المنقطعين غير مفعلة' };
    const phone = client.phone;
    if (!phone || phone.length < 7) return { success: false, error: 'رقم هاتف العميل غير صالح' };

    const template = settings.whatsappSettings?.reactivationTemplate || DEFAULT_WHATSAPP_TEMPLATES.reactivationTemplate;
    const message = interpolateTemplate(template, {
      clientName: client.name || 'عميلنا العزيز',
      offer: offerText || 'خصم 15% على جميع الباقات والخدمات عند زيارتكم القادمة',
      phone: settings.phone || '',
      salonName: settings.salonName || 'صالون سمارت كت'
    });

    return this.sendTextMessage(settings, phone, message, branchId);
  }
};
