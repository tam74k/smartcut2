import React, { useState } from 'react';
import {
  Star, ChevronRight, ChevronLeft, Send, CheckCircle2, AlertCircle,
  Share2, MessageCircle, RefreshCw, Check, Clock, MapPin, Phone, X
} from 'lucide-react';
import { VisitEvaluationRecord } from '../types';
import { DB } from '../services/db';

const STAR_LABELS: Record<number, string> = {
  1: 'سيئ جداً 😡',
  2: 'يحتاج تحسين 😕',
  3: 'مقبول 😐',
  4: 'جيد جداً 🙂',
  5: 'ممتاز ومبهر 🤩'
};

export const DEFAULT_VISIT_EVALUATION_QUESTIONS = [
  { id: 1, question_text: 'كيف تقيّم جودة الخدمة التي حصلت عليها (القصة / العناية / الخدمة التجميلية)؟' },
  { id: 2, question_text: 'كيف تقيّم نظافة المكان والأدوات المستخدمة؟' },
  { id: 3, question_text: 'كيف تقيّم أسلوب تعامل الموظفين واحترافيتهم؟' },
  { id: 4, question_text: 'كيف تقيّم الالتزام بالموعد ووقت الانتظار؟' }
];

interface VisitEvaluationFlowProps {
  salonId: string;
  branchId?: string;
  salonName: string;
  salonAddress?: string;
  salonPhone?: string;
  salonLogoUrl?: string;
  bookingId?: string;
  initialCustomerName?: string;
  initialCustomerPhone?: string;
  onClose: () => void;
  onEvaluationSaved?: (record: VisitEvaluationRecord) => void;
}

export const VisitEvaluationFlow: React.FC<VisitEvaluationFlowProps> = ({
  salonId,
  branchId,
  salonName,
  salonAddress,
  salonPhone,
  salonLogoUrl,
  bookingId,
  initialCustomerName = '',
  initialCustomerPhone = '',
  onClose,
  onEvaluationSaved
}) => {
  const [step, setStep] = useState<number>(0);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [comment, setComment] = useState('');
  const [customerName, setCustomerName] = useState(initialCustomerName);
  const [customerPhone, setCustomerPhone] = useState(initialCustomerPhone);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [submittedReview, setSubmittedReview] = useState<VisitEvaluationRecord | null>(null);

  const [contactNameInput, setContactNameInput] = useState('');
  const [contactPhoneInput, setContactPhoneInput] = useState('');
  const [isUpdatingContact, setIsUpdatingContact] = useState(false);
  const [contactUpdateDone, setContactUpdateDone] = useState(false);
  const [contactUpdateError, setContactUpdateError] = useState('');

  const [isClickLocked, setIsClickLocked] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const questions = DEFAULT_VISIT_EVALUATION_QUESTIONS;

  const navigateToStep = (newStep: number) => {
    setStep(newStep);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Exact auto-advance star selection with debounce lock (from Visit Evaluation)
  const handleStarSelect = (qId: number, score: number) => {
    if (isClickLocked) return;
    setIsClickLocked(true);
    setAnswers(prev => ({ ...prev, [qId]: score }));

    setTimeout(() => {
      setIsClickLocked(false);
      const currentQIndex = questions.findIndex(q => q.id === qId);
      if (currentQIndex < questions.length - 1) {
        navigateToStep(currentQIndex + 2);
      } else {
        navigateToStep(5);
      }
    }, 220);
  };

  const handleSubmitReview = async () => {
    setSubmitError('');
    setIsSubmitting(true);
    try {
      const answersPayload = questions.map(q => ({
        questionId: q.id,
        questionText: q.question_text,
        score: answers[q.id] || 5
      }));

      const avg = answersPayload.reduce((s, a) => s + a.score, 0) / answersPayload.length;
      const overallScore = Math.round(avg * 100) / 100;
      const category: VisitEvaluationRecord['category'] =
        overallScore >= 4.5 ? 'ممتاز' : overallScore >= 3.0 ? 'متوسط' : 'ضعيف';

      const record: VisitEvaluationRecord = {
        id: 'EVAL-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
        salonId,
        branchId,
        bookingId,
        createdAt: new Date().toISOString(),
        customerName: customerName.trim() || undefined,
        customerPhone: customerPhone.trim() || undefined,
        comment: comment.trim() || undefined,
        answers: answersPayload,
        overallScore,
        category,
        referralClicked: false,
        followUpStatus: 'جديد'
      };

      if (salonId) {
        await DB.saveVisitEvaluation(salonId, record);
      }
      if (onEvaluationSaved) {
        onEvaluationSaved(record);
      }
      setSubmittedReview(record);
      navigateToStep(6);
    } catch (err: any) {
      setSubmitError(err?.message || 'فشل إرسال التقييم، يرجى التحقق من اتصالك بالإنترنت والمحاولة مجددًا.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUpdateContact = async () => {
    if (!submittedReview || (!contactPhoneInput.trim() && !contactNameInput.trim())) return;
    setIsUpdatingContact(true);
    setContactUpdateError('');
    try {
      const nextName = contactNameInput.trim() || customerName;
      const nextPhone = contactPhoneInput.trim() || customerPhone;
      if (salonId) {
        await DB.updateVisitEvaluationFields(salonId, submittedReview.id, {
          customerName: nextName || undefined,
          customerPhone: nextPhone || undefined
        });
      }
      setCustomerName(nextName);
      setCustomerPhone(nextPhone);
      setContactUpdateDone(true);
    } catch (err: any) {
      setContactUpdateError(err?.message || 'فشل حفظ بيانات التواصل');
    } finally {
      setIsUpdatingContact(false);
    }
  };

  const buildReferralText = () => {
    const lines = [
      `أنصحك بزيارة ${salonName} ✨`,
      'جربت خدمتهم وكانت تجربة رائعة ومتميزة.'
    ];
    if (salonAddress) lines.push(`📍 العنوان: ${salonAddress}`);
    if (salonPhone) lines.push(`📞 للحجز والاستفسار: ${salonPhone}`);
    if (typeof window !== 'undefined') lines.push(`🔗 رابط الحجز: ${window.location.href}`);
    return lines.join('\n');
  };

  const handleWhatsAppClick = () => {
    if (submittedReview && salonId) {
      DB.updateVisitEvaluationFields(salonId, submittedReview.id, { referralClicked: true }).catch(() => {});
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(buildReferralText())}`, '_blank');
  };

  const handleShareFallback = async () => {
    const text = buildReferralText();
    if (navigator.share) {
      try {
        await navigator.share({ title: salonName, text });
        if (submittedReview && salonId) {
          DB.updateVisitEvaluationFields(salonId, submittedReview.id, { referralClicked: true }).catch(() => {});
        }
      } catch {}
    } else {
      try {
        await navigator.clipboard.writeText(text);
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 2500);
      } catch {}
    }
  };

  const welcomeText = `أهلاً بك في ${salonName}، رأيك يهمنا ويساعدنا على التطور والارتقاء بخدماتنا.`;
  const thankYouText = `شكرًا لك ${customerName ? `يا ${customerName}` : ''}، سعدنا جدًا بزيارتك ونتطلع لرؤيتك مجددًا! ✨`;

  const renderHeader = () => (
    <div className="flex items-center justify-between pt-2 pb-3">
      <div className="flex items-center gap-2.5">
        {salonLogoUrl ? (
          <img src={salonLogoUrl} alt={salonName} className="w-10 h-10 rounded-xl object-contain bg-white p-1 border border-yellow-400/30" />
        ) : (
          <div className="w-10 h-10 rounded-xl bg-yellow-400/15 border border-yellow-400/30 flex items-center justify-center text-yellow-400">
            <Star className="w-5 h-5 fill-yellow-400" />
          </div>
        )}
        <div className="text-right">
          <p className="text-sm font-black text-yellow-400 leading-tight">{salonName}</p>
          <p className="text-[10px] text-zinc-400 font-semibold">تقييم الزيارة</p>
        </div>
      </div>
      <button
        type="button"
        onClick={onClose}
        className="w-9 h-9 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer transition-colors"
        title="العودة لنظام الحجز"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );

  // STEP 0: WELCOME SCREEN
  if (step === 0) {
    return (
      <div className="min-h-screen bg-black text-white flex flex-col justify-between p-4 max-w-md mx-auto" dir="rtl">
        {renderHeader()}

        <div className="flex-1 flex flex-col items-center justify-center text-center px-4 my-6">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-yellow-400/10 border border-yellow-400/20 text-yellow-400 text-xs font-semibold mb-4">
            <Clock className="w-3.5 h-3.5" />
            <span>يستغرق التقييم أقل من دقيقة واحدة</span>
          </div>

          <h1 className="text-2xl sm:text-3xl font-extrabold text-yellow-400 mb-4 leading-tight">
            {salonName}
          </h1>

          <p className="text-zinc-300 text-base sm:text-lg leading-relaxed max-w-sm mb-8">
            {welcomeText}
          </p>

          <button
            type="button"
            onClick={() => navigateToStep(1)}
            className="w-full max-w-xs py-4 px-6 rounded-2xl bg-yellow-400 hover:bg-yellow-300 text-black font-extrabold text-lg shadow-[0_0_25px_rgba(250,204,21,0.3)] active:scale-[0.98] transition-all flex items-center justify-center gap-2 cursor-pointer"
          >
            <span>ابدأ التقييم</span>
            <ChevronLeft className="w-5 h-5 stroke-[2.5]" />
          </button>
        </div>

        <div className="border-t border-zinc-900 pt-4 pb-2 text-center text-xs text-zinc-500 space-y-1">
          {salonAddress && (
            <p className="flex items-center justify-center gap-1">
              <MapPin className="w-3 h-3 text-yellow-500" />
              <span>{salonAddress}</span>
            </p>
          )}
          {salonPhone && (
            <p className="flex items-center justify-center gap-1">
              <Phone className="w-3 h-3 text-yellow-500" />
              <span dir="ltr">{salonPhone}</span>
            </p>
          )}
        </div>
      </div>
    );
  }

  // STEPS 1 to 4: QUESTIONS
  if (step >= 1 && step <= 4) {
    const qIndex = step - 1;
    const currentQ = questions[qIndex] || { id: step, question_text: `سؤال ${step}` };
    const currentScore = answers[currentQ.id] || 0;
    const isAnswered = currentScore > 0;

    return (
      <div className="min-h-screen bg-black text-white flex flex-col justify-between p-4 max-w-md mx-auto" dir="rtl">
        <div>
          {renderHeader()}

          <div className="mt-2 mb-6 px-2">
            <div className="flex items-center justify-between text-xs text-zinc-400 font-semibold mb-2">
              <span className="text-yellow-400">سؤال {step} من {questions.length}</span>
              <span>{Math.round((step / questions.length) * 100)}%</span>
            </div>
            <div className="w-full h-1.5 bg-zinc-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-yellow-400 rounded-full transition-all duration-300"
                style={{ width: `${(step / questions.length) * 100}%` }}
              />
            </div>
          </div>
        </div>

        <div className="flex-1 flex flex-col justify-center px-2 py-4 text-center">
          <h2 className="text-xl sm:text-2xl font-bold text-yellow-400 leading-snug mb-8 min-h-[64px] flex items-center justify-center">
            {currentQ.question_text}
          </h2>

          <div className="flex items-center justify-between text-xs px-2 sm:px-4 text-zinc-400 mb-2 max-w-sm mx-auto w-full" dir="ltr">
            <span className="flex items-center gap-1 text-red-400 font-semibold bg-red-950/40 px-2 py-0.5 rounded-lg border border-red-900/40">
              <span>★ 1</span>
              <span>(سيئ جداً)</span>
            </span>
            <span className="text-zinc-600 text-xs hidden sm:inline">────────</span>
            <span className="flex items-center gap-1 text-emerald-400 font-semibold bg-emerald-950/40 px-2 py-0.5 rounded-lg border border-emerald-900/40">
              <span>★ 5</span>
              <span>(ممتاز ومبهر)</span>
            </span>
          </div>

          <div className="flex items-center justify-center gap-2 sm:gap-3 my-2" dir="ltr">
            {[1, 2, 3, 4, 5].map(starValue => {
              const isSelected = starValue <= currentScore;
              return (
                <button
                  key={starValue}
                  type="button"
                  aria-label={`${starValue} من 5: ${STAR_LABELS[starValue]}`}
                  onClick={() => handleStarSelect(currentQ.id, starValue)}
                  disabled={isClickLocked}
                  className={`w-14 h-16 sm:w-16 sm:h-20 rounded-2xl flex flex-col items-center justify-center gap-1 transition-all duration-150 transform active:scale-90 cursor-pointer ${
                    isSelected
                      ? 'bg-yellow-400/20 text-yellow-400 border-2 border-yellow-400 scale-105 shadow-[0_0_15px_rgba(250,204,21,0.3)]'
                      : 'bg-zinc-900/90 text-zinc-500 border border-zinc-800 hover:text-zinc-300'
                  }`}
                >
                  <span className={`text-[11px] font-mono font-extrabold ${isSelected ? 'text-yellow-400' : 'text-zinc-500'}`}>
                    {starValue}
                  </span>
                  <Star className={`w-7 h-7 sm:w-8 sm:h-8 ${isSelected ? 'fill-yellow-400 stroke-yellow-400' : 'stroke-zinc-600'}`} />
                </button>
              );
            })}
          </div>

          <div className="min-h-[28px] mt-4 flex items-center justify-center">
            {currentScore > 0 ? (
              <span className="text-sm font-semibold text-yellow-400 bg-yellow-400/10 px-3 py-1 rounded-full border border-yellow-400/20">
                {STAR_LABELS[currentScore]}
              </span>
            ) : (
              <span className="text-xs text-zinc-500">اختر تقييمك من 1 إلى 5 نجوم</span>
            )}
          </div>
        </div>

        <div className="pt-4 pb-2 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => navigateToStep(step - 1)}
            className="flex-1 py-3 px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-zinc-300 font-semibold text-sm border border-zinc-800 active:scale-95 transition-all flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
            <span>السابق</span>
          </button>

          {isAnswered && (
            <button
              type="button"
              onClick={() => navigateToStep(step < questions.length ? step + 1 : 5)}
              className="flex-1 py-3 px-4 rounded-xl bg-yellow-400/20 hover:bg-yellow-400/30 text-yellow-400 font-semibold text-sm border border-yellow-400/40 active:scale-95 transition-all flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <span>التالي</span>
              <ChevronLeft className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    );
  }

  // STEP 5: SUGGESTIONS / COMPLAINTS + CONTACT
  if (step === 5) {
    return (
      <div className="min-h-screen bg-black text-white flex flex-col justify-between p-4 max-w-md mx-auto" dir="rtl">
        <div>
          {renderHeader()}
          <div className="text-center mt-2 mb-4">
            <h2 className="text-xl font-bold text-yellow-400 mb-1">ملاحظاتك تهمنا</h2>
            <p className="text-xs text-zinc-400">ساعدنا بنصائحك ومقترحاتك لتقديم تجربة تليق بك دائمًا</p>
          </div>
        </div>

        <div className="flex-1 flex flex-col gap-4 py-2">
          <div className="flex flex-col">
            <label className="text-xs font-semibold text-zinc-300 mb-1.5">
              هل لديك أي اقتراح، ملاحظة، أو شكوى؟ (اختياري)
            </label>
            <div className="relative">
              <textarea
                value={comment}
                onChange={e => setComment(e.target.value.slice(0, 1000))}
                rows={4}
                placeholder="اكتب ملاحظاتك بحرية تامة..."
                className="w-full p-3.5 rounded-2xl bg-zinc-900 border border-zinc-800 text-white placeholder-zinc-500 text-sm focus:border-yellow-400 focus:outline-none transition-colors resize-none"
              />
              <span className="absolute bottom-2.5 left-3 text-[10px] text-zinc-500">{comment.length}/1000</span>
            </div>
          </div>

          <div className="space-y-3 pt-1">
            <div>
              <label className="text-xs font-semibold text-zinc-300 mb-1 block">الاسم الكريم (اختياري)</label>
              <input
                type="text"
                value={customerName}
                onChange={e => setCustomerName(e.target.value.slice(0, 60))}
                placeholder="مثال: أحمد محمد"
                className="w-full py-3 px-3.5 rounded-xl bg-zinc-900 border border-zinc-800 text-white placeholder-zinc-500 text-sm focus:border-yellow-400 focus:outline-none transition-colors"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-zinc-300 mb-1 block">رقم الموبايل (اختياري)</label>
              <input
                type="tel"
                dir="ltr"
                value={customerPhone}
                onChange={e => setCustomerPhone(e.target.value)}
                placeholder="01xxxxxxxxx"
                className="w-full py-3 px-3.5 rounded-xl bg-zinc-900 border border-zinc-800 text-white placeholder-zinc-500 text-sm text-left focus:border-yellow-400 focus:outline-none transition-colors"
              />
            </div>

            <p className="text-[11px] text-zinc-400 leading-normal bg-zinc-950 p-2.5 rounded-xl border border-zinc-900 flex items-start gap-1.5">
              <span className="text-yellow-400 text-xs">🔒</span>
              <span>تسجيل الاسم ورقم الموبايل اختياري تمامًا، ونستخدمهما فقط للتواصل معك بخصوص هذا التقييم.</span>
            </p>
          </div>

          {submitError && (
            <div className="p-3 rounded-xl bg-red-950/60 border border-red-800/80 text-red-200 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
              <span>{submitError}</span>
            </div>
          )}
        </div>

        <div className="pt-4 pb-2 flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigateToStep(4)}
            disabled={isSubmitting}
            className="w-28 py-3.5 px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-zinc-300 font-semibold text-sm border border-zinc-800 active:scale-95 transition-all flex items-center justify-center gap-1 cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
            <span>السابق</span>
          </button>

          <button
            type="button"
            onClick={handleSubmitReview}
            disabled={isSubmitting}
            className="flex-1 py-3.5 px-6 rounded-xl bg-yellow-400 hover:bg-yellow-300 disabled:bg-yellow-400/50 text-black font-extrabold text-base shadow-[0_0_20px_rgba(250,204,21,0.25)] active:scale-95 transition-all flex items-center justify-center gap-2 cursor-pointer"
          >
            {isSubmitting ? (
              <>
                <RefreshCw className="w-5 h-5 animate-spin" />
                <span>جاري الإرسال...</span>
              </>
            ) : (
              <>
                <Send className="w-4 h-4" />
                <span>إرسال التقييم</span>
              </>
            )}
          </button>
        </div>
      </div>
    );
  }

  // STEP 6A: EXCELLENT RATING SCREEN
  if (step === 6 && submittedReview?.category === 'ممتاز') {
    return (
      <div className="min-h-screen bg-black text-white flex flex-col justify-between p-4 max-w-md mx-auto text-center" dir="rtl">
        {renderHeader()}

        <div className="flex-1 flex flex-col items-center justify-center px-4 my-4">
          <div className="w-20 h-20 rounded-3xl bg-yellow-400/10 border border-yellow-400/30 flex items-center justify-center text-yellow-400 mb-6 shadow-[0_0_30px_rgba(250,204,21,0.2)]">
            <Star className="w-10 h-10 fill-yellow-400" />
          </div>

          <h2 className="text-2xl sm:text-3xl font-extrabold text-yellow-400 mb-3 leading-snug">
            {thankYouText}
          </h2>

          <p className="text-zinc-300 text-sm sm:text-base leading-relaxed mb-6">
            سعداء جدًا بأن الخدمة نالت إعجابك واستحسانك، نسعى دائمًا لنكون عند حسن ظنك!
          </p>

          <div className="w-full bg-zinc-950 border border-yellow-400/30 rounded-3xl p-5 shadow-xl mb-4">
            <h3 className="text-lg font-bold text-white mb-2">هل ترشحنا لأصدقائك؟ 💫</h3>
            <p className="text-xs text-zinc-400 mb-5">
              شارك تجربتك الجميلة مع أصحابك وأحبابك بضغطة زر واحدة عبر واتساب
            </p>

            <button
              type="button"
              onClick={handleWhatsAppClick}
              className="w-full py-4 px-6 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-white font-extrabold text-base shadow-[0_0_20px_rgba(16,185,129,0.3)] active:scale-95 transition-all flex items-center justify-center gap-2 mb-3 cursor-pointer"
            >
              <MessageCircle className="w-6 h-6 fill-current" />
              <span>رشّحنا عبر واتساب</span>
            </button>

            <button
              type="button"
              onClick={handleShareFallback}
              className="w-full py-2.5 px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-zinc-300 text-xs font-semibold border border-zinc-800 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              {copiedLink ? (
                <>
                  <Check className="w-4 h-4 text-emerald-400" />
                  <span className="text-emerald-400">تم نسخ نص الترشيح!</span>
                </>
              ) : (
                <>
                  <Share2 className="w-3.5 h-3.5 text-yellow-400" />
                  <span>مشاركة عبر تطبيق آخر أو نسخ الرسالة</span>
                </>
              )}
            </button>
          </div>
        </div>

        <div className="pt-4 pb-2">
          <button
            type="button"
            onClick={onClose}
            className="w-full py-3.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-zinc-300 font-semibold text-sm transition-colors cursor-pointer"
          >
            إنهاء التقييم والعودة للحجز
          </button>
        </div>
      </div>
    );
  }

  // STEP 6B: AVERAGE / POOR RATING SCREEN
  const hasExistingContact = Boolean(customerPhone || customerName);

  return (
    <div className="min-h-screen bg-black text-white flex flex-col justify-between p-4 max-w-md mx-auto text-center" dir="rtl">
      {renderHeader()}

      <div className="flex-1 flex flex-col items-center justify-center px-4 my-4">
        <div className="w-16 h-16 rounded-3xl bg-zinc-900 border border-zinc-800 flex items-center justify-center text-yellow-400 mb-5">
          <AlertCircle className="w-8 h-8" />
        </div>

        <h2 className="text-xl sm:text-2xl font-bold text-yellow-400 mb-3 leading-snug">
          نعتذر منك بصدق...
        </h2>

        <p className="text-zinc-300 text-sm leading-relaxed mb-6">
          نأسف لأن تجربتك لم تكن بالمستوى الذي نطمح إليه، ونسعى دائمًا للأفضل ونود فرصة لتصحيح الأمر.
        </p>

        {(hasExistingContact || contactUpdateDone) ? (
          <div className="w-full bg-zinc-950 border border-zinc-800 rounded-3xl p-6 text-center">
            <CheckCircle2 className="w-10 h-10 text-emerald-400 mx-auto mb-3" />
            <h3 className="text-base font-bold text-white mb-2">تم استلام ملاحظاتك باهتمام</h3>
            <p className="text-xs text-zinc-400 leading-relaxed">
              ستقوم إدارة الصالون بالتواصل معك شخصيًا في أقرب وقت لتفهم الأمر وتعويضك بما يليق بك.
            </p>
          </div>
        ) : (
          <div className="w-full bg-zinc-950 border border-zinc-800 rounded-3xl p-5 text-right">
            <h3 className="text-sm font-bold text-yellow-400 mb-1 text-center">دعنا نصحح الأمر من أجلك ✨</h3>
            <p className="text-xs text-zinc-400 mb-4 text-center leading-relaxed">
              فضلاً اترك لنا وسيلة تواصل لنتمكن من التواصل معك والاعتذار لك وتعويضك بما يناسب:
            </p>

            <div className="space-y-3">
              {!customerName && (
                <div>
                  <label className="text-xs text-zinc-400 mb-1 block">الاسم</label>
                  <input
                    type="text"
                    value={contactNameInput}
                    onChange={e => setContactNameInput(e.target.value)}
                    placeholder="اسمك الكريم"
                    className="w-full py-2.5 px-3 rounded-xl bg-zinc-900 border border-zinc-800 text-white text-sm focus:border-yellow-400 focus:outline-none"
                  />
                </div>
              )}

              {!customerPhone && (
                <div>
                  <label className="text-xs text-zinc-400 mb-1 block">رقم الموبايل</label>
                  <input
                    type="tel"
                    dir="ltr"
                    value={contactPhoneInput}
                    onChange={e => setContactPhoneInput(e.target.value)}
                    placeholder="01xxxxxxxxx"
                    className="w-full py-2.5 px-3 rounded-xl bg-zinc-900 border border-zinc-800 text-white text-sm text-left focus:border-yellow-400 focus:outline-none"
                  />
                </div>
              )}

              {contactUpdateError && <p className="text-xs text-red-400">{contactUpdateError}</p>}

              <div className="pt-2 flex flex-col gap-2">
                <button
                  type="button"
                  onClick={handleUpdateContact}
                  disabled={isUpdatingContact || (!contactPhoneInput.trim() && !contactNameInput.trim())}
                  className="w-full py-3 rounded-xl bg-yellow-400 hover:bg-yellow-300 disabled:opacity-50 text-black font-bold text-sm transition-all cursor-pointer"
                >
                  {isUpdatingContact ? 'جاري الحفظ...' : 'إرسال بيانات التواصل'}
                </button>

                <button
                  type="button"
                  onClick={onClose}
                  className="w-full py-2 rounded-xl text-zinc-500 hover:text-zinc-300 text-xs transition-colors cursor-pointer"
                >
                  تخطي والإنهاء
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="pt-4 pb-2">
        <button
          type="button"
          onClick={onClose}
          className="w-full py-3.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-zinc-300 font-semibold text-sm transition-colors cursor-pointer"
        >
          إنهاء والعودة للحجز
        </button>
      </div>
    </div>
  );
};
