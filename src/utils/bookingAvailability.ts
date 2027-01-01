import { AppSettings, Employee, Booking, ServiceItem } from '../types';

const DAYS_MAP = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/**
 * Converts formatted Arabic/English time slot (e.g. "03:00 م", "10:30 ص", "15:00") into 24-hour minutes (0 - 1440)
 */
export function timeSlotToMinutes(timeStr: string): number {
  if (!timeStr) return 0;
  const clean = timeStr.trim();

  // Check if 24h format (e.g. "15:30" or "15:30:00")
  if (/^\d{1,2}:\d{2}(?::\d{2})?$/.test(clean)) {
    const [h, m] = clean.split(':').map(Number);
    return h * 60 + m;
  }

  // 12-hour format with Arabic markers ("ص" = AM, "م" = PM)
  const isPM = clean.includes('م') || clean.toLowerCase().includes('pm');
  const isAM = clean.includes('ص') || clean.toLowerCase().includes('am');

  const numbers = clean.replace(/[^\d:]/g, '').split(':');
  if (numbers.length < 2) return 0;

  let hours = parseInt(numbers[0], 10);
  const minutes = parseInt(numbers[1], 10);

  if (isPM && hours < 12) hours += 12;
  if (isAM && hours === 12) hours = 0;

  return hours * 60 + minutes;
}

/**
 * Converts minutes (e.g. 630) to formatted Arabic 12-hour string (e.g. "10:30 ص" or "02:00 م")
 */
export function minutesToFormattedSlot(totalMinutes: number): string {
  const normalized = ((totalMinutes % 1440) + 1440) % 1440;
  const hours24 = Math.floor(normalized / 60);
  const mins = normalized % 60;

  const isPM = hours24 >= 12;
  let hours12 = hours24 % 12;
  if (hours12 === 0) hours12 = 12;

  const padH = hours12 < 10 ? `0${hours12}` : `${hours12}`;
  const padM = mins < 10 ? `0${mins}` : `${mins}`;
  const marker = isPM ? 'م' : 'ص';

  return `${padH}:${padM} ${marker}`;
}

const ARABIC_DAYS_MAP: Record<string, string> = {
  'السبت': 'Saturday',
  'الأحد': 'Sunday',
  'الاحد': 'Sunday',
  'الإثنين': 'Monday',
  'الاثنين': 'Monday',
  'الثلاثاء': 'Tuesday',
  'الأربعاء': 'Wednesday',
  'الاربعاء': 'Wednesday',
  'الخميس': 'Thursday',
  'الجمعة': 'Friday'
};

/**
 * Returns the configured slot interval in minutes (15, 30, or 60; default 30).
 */
export function getSlotIntervalMinutes(settings?: AppSettings | null): 15 | 30 | 60 {
  const configured = Number(settings?.bookingRules?.slotIntervalMinutes);
  if (configured === 15 || configured === 30 || configured === 60) return configured;
  const maxPerStaff = settings?.bookingRules?.maxBookingsPerHour;
  if (maxPerStaff === 1) return 60;
  return 30;
}

/**
 * Rounds any service duration UP to full slot blocks.
 * Example: 45-min service on a 30-min interval -> 60 min (blocks 2 consecutive slots).
 */
export function getEffectiveBlockedMinutes(durationMinutes: number, slotInterval: number = 30): number {
  const safeInterval = slotInterval > 0 ? slotInterval : 30;
  const safeDuration = Number(durationMinutes) > 0 ? Number(durationMinutes) : safeInterval;
  return Math.ceil(safeDuration / safeInterval) * safeInterval;
}

/**
 * Calculates total blocked minutes for an existing booking, considering its services' durations
 * and rounding up to full slot intervals.
 */
export function getBookingBlockedMinutes(
  booking: Booking,
  servicesCatalog: ServiceItem[] = [],
  slotInterval: number = 30
): number {
  if (booking.totalDurationMinutes && Number(booking.totalDurationMinutes) > 0) {
    return getEffectiveBlockedMinutes(Number(booking.totalDurationMinutes), slotInterval);
  }
  const services = booking.services || [];
  if (services.length === 0) return getEffectiveBlockedMinutes(slotInterval, slotInterval);

  let totalRaw = 0;
  for (const bs of services) {
    const qty = Math.max(1, Number(bs.quantity) || 1);
    if (bs.durationMinutes && Number(bs.durationMinutes) > 0) {
      totalRaw += Number(bs.durationMinutes) * qty;
    } else {
      const catalogItem = servicesCatalog.find(s => s.id === bs.serviceId || s.name === bs.serviceName);
      const dur = Number(catalogItem?.durationMinutes) > 0 ? Number(catalogItem?.durationMinutes) : slotInterval;
      totalRaw += dur * qty;
    }
  }
  return getEffectiveBlockedMinutes(totalRaw, slotInterval);
}

/**
 * Generates available time slots dynamically from salon opening time to closing time.
 * Supports standard daytime hours as well as night/overnight hours crossing midnight (e.g. 14:00 to 01:00 / 02:00).
 */
export function generateSalonTimeSlots(settings: AppSettings): string[] {
  const openingStr = settings.bookingRules?.openingTime || '10:00';
  const closingStr = settings.bookingRules?.closingTime || '23:00';

  let openingMin = timeSlotToMinutes(openingStr);
  let closingMin = timeSlotToMinutes(closingStr);

  if (closingMin <= openingMin) {
    closingMin += 1440; // Spans past midnight into next morning
  }

  const interval = getSlotIntervalMinutes(settings);
  const endLimitMin = closingMin - interval;

  const slots: string[] = [];
  for (let currentMin = openingMin; currentMin <= endLimitMin; currentMin += interval) {
    slots.push(minutesToFormattedSlot(currentMin));
  }

  if (slots.length === 0) {
    return [
      '10:00 ص', '10:30 ص', '11:00 ص', '11:30 ص', '12:00 م', '12:30 م',
      '01:00 م', '01:30 م', '02:00 م', '02:30 م', '03:00 م', '03:30 م',
      '04:00 م', '04:30 م', '05:00 م', '05:30 م', '06:00 م', '06:30 م',
      '07:00 م', '07:30 م', '08:00 م', '08:30 م', '09:00 م', '09:30 م', '10:00 م'
    ];
  }

  return slots;
}

/**
 * Checks if a specific entire date is blocked by administration
 */
export function isDateBlocked(dateStr: string, settings: AppSettings): boolean {
  if (!settings.bookingRules?.blockedDates || !Array.isArray(settings.bookingRules.blockedDates)) return false;
  return settings.bookingRules.blockedDates.some(b => b && b.date && b.date.trim() === (dateStr || '').trim());
}

/**
 * Checks if a specific time slot (or any slot covered by duration) on a date is blocked by administration
 */
export function isHourBlocked(
  dateStr: string,
  timeSlot: string,
  settings: AppSettings,
  durationMinutes?: number
): boolean {
  if (!settings.bookingRules?.blockedHours || !Array.isArray(settings.bookingRules.blockedHours)) return false;
  const interval = getSlotIntervalMinutes(settings);
  const blockedSpan = getEffectiveBlockedMinutes(durationMinutes || interval, interval);
  const reqStart = timeSlotToMinutes(timeSlot);
  const reqEnd = reqStart + blockedSpan;

  return settings.bookingRules.blockedHours.some(b => {
    if (!b || !b.date || !b.time) return false;
    if (b.date.trim() !== (dateStr || '').trim()) return false;
    if (b.time === timeSlot) return true;
    const bStart = timeSlotToMinutes(b.time);
    const bEnd = bStart + interval;
    return reqStart < bEnd && bStart < reqEnd;
  });
}

/**
 * Checks if an employee is working and available on a specific date:
 * 1. Explicit admin date-specific unavailability overrides.
 * 2. Blacklist / Inactive / End-of-Service.
 * 3. Approved/recorded full-day Leaves (`employee.leaveRecords`).
 * 4. Regular weekly days off (`employee.weeklyDaysOff`), UNLESS attendance/check-in was recorded.
 */
export function isStaffAvailableOnDate(
  employee: Employee,
  dateStr: string,
  settings: AppSettings,
  hasAttendanceCheckIn: boolean = false
): { available: boolean; reason?: string } {
  const cleanDate = (dateStr || '').trim().split('T')[0];

  // 1. Explicit admin block for this staff member on this date
  const staffBlock = settings.bookingRules?.staffUnavailabilities?.find(
    s => s && s.employeeId === employee.id && s.date && s.date.trim() === cleanDate
  );
  if (staffBlock) {
    return { available: false, reason: staffBlock.reason || 'إجازة / غير متاح إدارياً' };
  }

  // 2. Check Blacklist or Terminated / Inactive
  if (employee.isBlacklisted || employee.isActive === false || employee.endOfService) {
    return { available: false, reason: 'الموظف غير نشط' };
  }

  // 3. Employee Leave Records Check (إجازات الموظف المسجلة في شؤون العاملين)
  if (Array.isArray(employee.leaveRecords) && employee.leaveRecords.length > 0 && cleanDate) {
    const activeLeave = employee.leaveRecords.find(lv => {
      if (!lv || !lv.startDate) return false;
      const start = lv.startDate.trim().split('T')[0];
      const end = (lv.endDate || lv.startDate).trim().split('T')[0];
      if (cleanDate < start || cleanDate > end) return false;
      // Full-day leaves (paid / unpaid / unspecified) block the entire day
      // Quarter-day / half-day leaves still allow partial availability unless attendance isn't present
      return lv.type !== 'quarter_day' && lv.type !== 'half_day';
    });
    if (activeLeave && !hasAttendanceCheckIn) {
      return {
        available: false,
        reason: activeLeave.reason ? `في إجازة (${activeLeave.reason})` : 'الموظف في إجازة مسجلة'
      };
    }
  }

  // 4. Weekly Day Off Check (Timezone-safe day of week parsing)
  let dayName = '';
  const parts = cleanDate.split('-');
  if (parts.length === 3) {
    const y = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10) - 1;
    const day = parseInt(parts[2], 10);
    const d = new Date(y, m, day);
    dayName = DAYS_MAP[d.getDay()];
  } else {
    const d = new Date(cleanDate);
    dayName = DAYS_MAP[d.getDay()];
  }

  const rawDaysOff = employee.weeklyDaysOff || ['Friday'];
  const isOffDay = rawDaysOff.some(off => {
    if (!off) return false;
    const clean = off.trim();
    if (clean.toLowerCase() === dayName.toLowerCase()) return true;
    if (ARABIC_DAYS_MAP[clean]?.toLowerCase() === dayName.toLowerCase()) return true;
    return false;
  });

  if (isOffDay) {
    if (hasAttendanceCheckIn) {
      return { available: true };
    }
    const dayLabel = dayName === 'Friday' ? 'الجمعة' : dayName === 'Saturday' ? 'السبت' : dayName === 'Sunday' ? 'الأحد' : dayName === 'Monday' ? 'الإثنين' : dayName === 'Tuesday' ? 'الثلاثاء' : dayName === 'Wednesday' ? 'الأربعاء' : 'الخميس';
    return { available: false, reason: `يوم إجازة أسبوعية للموظف (${dayLabel})` };
  }

  return { available: true };
}

/**
 * Checks if an employee's shift hours (and any approved permission/exit windows on dateStr)
 * cover the FULL requested appointment duration [slotStart, slotStart + durationMinutes].
 * Supports standard shifts (e.g. 09:00-22:00) and overnight shifts crossing midnight (e.g. 15:00-01:00).
 */
export function isStaffAvailableAtTime(
  employee: Employee,
  timeSlot: string,
  durationMinutes: number = 30,
  dateStr?: string
): { available: boolean; reason?: string } {
  const slotMin = timeSlotToMinutes(timeSlot);
  const safeDur = Math.max(15, Number(durationMinutes) || 30);

  const shiftStartMin = timeSlotToMinutes(employee.checkInTime || '09:00');
  const shiftEndMin = timeSlotToMinutes(employee.checkOutTime || '23:00');

  // Case A: Standard shift within same calendar day
  if (shiftEndMin > shiftStartMin) {
    if (slotMin < shiftStartMin) {
      return {
        available: false,
        reason: `دوام الموظف يبدأ الساعة ${employee.checkInTime || '09:00'}`
      };
    }
    if (slotMin + safeDur > shiftEndMin) {
      return {
        available: false,
        reason: `الوقت غير كافٍ قبل نهاية دوام الموظف (${employee.checkOutTime || '23:00'})`
      };
    }
  } else {
    // Case B: Cross-midnight night shift (e.g. 15:00 to 02:00 AM -> normalize to [shiftStartMin, shiftEndMin + 1440])
    const normalizedShiftEnd = shiftEndMin + 1440;
    const normalizedSlotStart = slotMin < shiftStartMin ? slotMin + 1440 : slotMin;
    if (normalizedSlotStart < shiftStartMin || normalizedSlotStart + safeDur > normalizedShiftEnd) {
      return {
        available: false,
        reason: `خارج ساعات دوام الموظف (${employee.checkInTime || '09:00'} - ${employee.checkOutTime || '23:00'})`
      };
    }
  }

  // Case C: Check employee permission records (أذونات الاستئذان) on this date
  if (dateStr && Array.isArray(employee.permissionRecords) && employee.permissionRecords.length > 0) {
    const cleanDate = dateStr.trim().split('T')[0];
    const reqStart = slotMin;
    const reqEnd = slotMin + safeDur;

    const overlappingPerm = employee.permissionRecords.find(p => {
      if (!p || !p.date) return false;
      if (p.date.trim().split('T')[0] !== cleanDate) return false;
      if (!p.startTime || !p.endTime) return false;
      const pStart = timeSlotToMinutes(p.startTime);
      const pEnd = timeSlotToMinutes(p.endTime);
      if (pEnd <= pStart) return false;
      return reqStart < pEnd && pStart < reqEnd;
    });

    if (overlappingPerm) {
      return {
        available: false,
        reason: `الموظف في استئذان (${overlappingPerm.startTime} - ${overlappingPerm.endTime})`
      };
    }
  }

  return { available: true };
}

/**
 * Checks if a specific staff member has ANY overlapping active booking for the requested
 * time slot and duration (rounded up to slot interval blocks).
 *
 * - Cancelled bookings (`status === 'cancelled'`) are automatically ignored, so cancelling a booking
 *   immediately frees ALL slots it previously occupied (1, 2, or more consecutive slots).
 */
export function isStaffBookedAtSlot(
  staffId: string,
  dateStr: string,
  timeSlot: string,
  bookings: Booking[],
  settings: AppSettings,
  branchId?: string,
  requestedDurationMinutes?: number,
  servicesCatalog: ServiceItem[] = []
): { isBooked: boolean; bookingCode?: string; clientName?: string } {
  const interval = getSlotIntervalMinutes(settings);
  const reqBlockedMin = getEffectiveBlockedMinutes(requestedDurationMinutes || interval, interval);
  const reqStart = timeSlotToMinutes(timeSlot);
  const reqEnd = reqStart + reqBlockedMin;
  const cleanDate = (dateStr || '').trim().split('T')[0];

  const activeStaffBookings = (bookings || []).filter(b => {
    const st = String(b.status || '').toLowerCase();
    if (st === 'cancelled' || st === 'canceled') return false;
    if (branchId && b.branchId && b.branchId !== branchId) return false;
    if ((b.date || '').trim().split('T')[0] !== cleanDate) return false;
    return b.services?.some(s => s.technicianId === staffId);
  });

  const conflict = activeStaffBookings.find(b => {
    const bStart = timeSlotToMinutes(b.time);
    const bDuration = getBookingBlockedMinutes(b, servicesCatalog, interval);
    const bEnd = bStart + bDuration;
    return reqStart < bEnd && bStart < reqEnd;
  });

  if (conflict) {
    return {
      isBooked: true,
      bookingCode: conflict.bookingCode,
      clientName: conflict.clientName
    };
  }

  return { isBooked: false };
}
