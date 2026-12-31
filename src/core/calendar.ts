/**
 * Pure-JS bidirectional calendar & clock helpers (zero ICU failures across Android WebViews,
 * Linux WebKitGTK, Firefox, Safari, or stripped containers).
 * Internal storage & AI payloads ALWAYS remain canonical Gregorian epoch ms / ISO YYYY-MM-DDTHH:mm.
 */
import type { CalendarSystem, ClockFormat } from '../types/voidcat';

export interface CalendarYMD {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
}

export const GREGORIAN_MONTHS_EN = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];
export const GREGORIAN_MONTHS_FA = [
  'ژانویه', 'فوریه', 'مارس', 'آوریل', 'مه', 'ژوئن',
  'ژوئیه', 'اوت', 'سپتامبر', 'اکتبر', 'نوامبر', 'دسامبر',
];
export const JALALI_MONTHS_FA = [
  'فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور',
  'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند',
];
export const JALALI_MONTHS_EN = [
  'Farvardin', 'Ordibehesht', 'Khordad', 'Tir', 'Mordad', 'Shahrivar',
  'Mehr', 'Aban', 'Azar', 'Dey', 'Bahman', 'Esfand',
];
export const HIJRI_MONTHS_AR = [
  'محرم', 'صفر', 'ربيع الأول', 'ربيع الثاني', 'جمادى الأولى', 'جمادى الآخرة',
  'رجب', 'شعبان', 'رمضان', 'شوال', 'ذو القعدة', 'ذو الحجة',
];
export const HIJRI_MONTHS_EN = [
  'Muharram', 'Safar', 'Rabi I', 'Rabi II', 'Jumada I', 'Jumada II',
  'Rajab', 'Shaban', 'Ramadan', 'Shawwal', 'Dhu al-Qadah', 'Dhu al-Hijjah',
];

export function toPersianDigits(input: string | number): string {
  return String(input).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)] ?? d);
}

export function pad2(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(2, '0');
}

/* ==================== Gregorian <-> Julian Day ==================== */

function gregorianToJdn(gy: number, gm: number, gd: number): number {
  const a = Math.floor((14 - gm) / 12);
  const y = gy + 4800 - a;
  const m = gm + 12 * a - 3;
  return (
    gd +
    Math.floor((153 * m + 2) / 5) +
    365 * y +
    Math.floor(y / 4) -
    Math.floor(y / 100) +
    Math.floor(y / 400) -
    32045
  );
}

function jdnToGregorian(jdn: number): CalendarYMD {
  const a = jdn + 32044;
  const b = Math.floor((4 * a + 3) / 146097);
  const c = a - Math.floor((146097 * b) / 4);
  const d = Math.floor((4 * c + 3) / 1461);
  const e = c - Math.floor((1461 * d) / 4);
  const m = Math.floor((5 * e + 2) / 153);
  const day = e - Math.floor((153 * m + 2) / 5) + 1;
  const month = m + 3 - 12 * Math.floor(m / 10);
  const year = 100 * b + d - 4800 + Math.floor(m / 10);
  return { year, month, day };
}

export function isGregorianLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInGregorianMonth(year: number, month: number): number {
  if (month === 2) return isGregorianLeapYear(year) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/* ==================== Gregorian <-> Jalali (Shamsi) ==================== */

export function gregorianToJalaliYMD(gy: number, gm: number, gd: number): CalendarYMD {
  const gdm = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  const gy2 = gm > 2 ? gy + 1 : gy;
  let days =
    355666 +
    365 * gy +
    Math.floor((gy2 + 3) / 4) -
    Math.floor((gy2 + 99) / 100) +
    Math.floor((gy2 + 399) / 400) +
    gd +
    gdm[gm - 1];
  let jy = -1595 + 33 * Math.floor(days / 12053);
  days %= 12053;
  jy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    jy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  const jm = days < 186 ? 1 + Math.floor(days / 31) : 7 + Math.floor((days - 186) / 30);
  const jd = 1 + (days < 186 ? days % 31 : (days - 186) % 30);
  return { year: jy, month: jm, day: jd };
}

export function jalaliToGregorianYMD(jy: number, jm: number, jd: number): CalendarYMD {
  const jy1 = jy + 1595;
  let days =
    -355668 +
    365 * jy1 +
    Math.floor(jy1 / 33) * 8 +
    Math.floor(((jy1 % 33) + 3) / 4) +
    jd +
    (jm < 7 ? (jm - 1) * 31 : (jm - 7) * 30 + 186);
  let gy = 400 * Math.floor(days / 146097);
  days %= 146097;
  if (days > 36524) {
    gy += 100 * Math.floor(--days / 36524);
    days %= 36524;
    if (days >= 365) days++;
  }
  gy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    gy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  let gd = days + 1;
  const salA = [0, 31, isGregorianLeapYear(gy) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let gm = 1;
  while (gm <= 12 && gd > salA[gm]) {
    gd -= salA[gm];
    gm++;
  }
  return { year: gy, month: gm, day: gd };
}

export function isJalaliLeapYear(jy: number): boolean {
  const g1 = jalaliToGregorianYMD(jy, 12, 30);
  const back = gregorianToJalaliYMD(g1.year, g1.month, g1.day);
  return back.year === jy && back.month === 12 && back.day === 30;
}

export function daysInJalaliMonth(jy: number, jm: number): number {
  if (jm <= 6) return 31;
  if (jm <= 11) return 30;
  return isJalaliLeapYear(jy) ? 30 : 29;
}

/* ==================== Gregorian <-> Hijri (Islamic Civil / Tabular) ==================== */

export function gregorianToHijriYMD(gy: number, gm: number, gd: number): CalendarYMD {
  const jdn = gregorianToJdn(gy, gm, gd);
  let l = jdn - 1948440 + 10632;
  const n = Math.floor((l - 1) / 10631);
  l = l - 10631 * n + 354;
  const j =
    Math.floor((10985 - l) / 5316) * Math.floor((50 * l) / 17719) +
    Math.floor(l / 5670) * Math.floor((43 * l) / 15238);
  l =
    l -
    Math.floor((30 - j) / 15) * Math.floor((17719 * j) / 50) -
    Math.floor(j / 16) * Math.floor((15238 * j) / 43) +
    29;
  const month = Math.floor((24 * l) / 709);
  const day = l - Math.floor((709 * month) / 24);
  const year = 30 * n + j - 30;
  return { year, month, day };
}

export function hijriToGregorianYMD(hy: number, hm: number, hd: number): CalendarYMD {
  const jdn =
    Math.floor((11 * hy + 3) / 30) +
    354 * hy +
    30 * hm -
    Math.floor((hm - 1) / 2) +
    hd +
    1948440 -
    385;
  return jdnToGregorian(jdn);
}

export function isHijriLeapYear(hy: number): boolean {
  return (11 * hy + 14) % 30 < 11;
}

export function daysInHijriMonth(hy: number, hm: number): number {
  if (hm % 2 === 1) return 30;
  if (hm === 12 && isHijriLeapYear(hy)) return 30;
  return 29;
}

/* ==================== Unified Helpers ==================== */

export function fromGregorianToCalendar(
  gy: number,
  gm: number,
  gd: number,
  system: CalendarSystem
): CalendarYMD {
  if (system === 'jalali') return gregorianToJalaliYMD(gy, gm, gd);
  if (system === 'hijri') return gregorianToHijriYMD(gy, gm, gd);
  return { year: gy, month: gm, day: gd };
}

export function fromCalendarToGregorian(
  ymd: CalendarYMD,
  system: CalendarSystem
): CalendarYMD {
  if (system === 'jalali') return jalaliToGregorianYMD(ymd.year, ymd.month, ymd.day);
  if (system === 'hijri') return hijriToGregorianYMD(ymd.year, ymd.month, ymd.day);
  return ymd;
}

export function getDaysInCalendarMonth(
  year: number,
  month: number,
  system: CalendarSystem
): number {
  if (system === 'jalali') return daysInJalaliMonth(year, month);
  if (system === 'hijri') return daysInHijriMonth(year, month);
  return daysInGregorianMonth(year, month);
}

export function getCalendarMonthNames(
  system: CalendarSystem,
  uiLanguage: string
): string[] {
  const isFa = (uiLanguage || '').toLowerCase().startsWith('fa');
  const isAr = (uiLanguage || '').toLowerCase().startsWith('ar');
  if (system === 'jalali') return isFa ? JALALI_MONTHS_FA : JALALI_MONTHS_EN;
  if (system === 'hijri') return isFa || isAr ? HIJRI_MONTHS_AR : HIJRI_MONTHS_EN;
  return isFa ? GREGORIAN_MONTHS_FA : GREGORIAN_MONTHS_EN;
}

export function formatTimeByClockFormat(
  hour24: number,
  minute: number,
  clockFormat: ClockFormat,
  uiLanguage: string
): string {
  const h = Math.max(0, Math.min(23, Math.floor(hour24)));
  const m = Math.max(0, Math.min(59, Math.floor(minute)));
  const langLower = (uiLanguage || '').toLowerCase();
  const isFa = langLower.startsWith('fa');
  const isAr = langLower.startsWith('ar');
  const isRtl = isFa || isAr;
  if (clockFormat === '12h') {
    const isPm = h >= 12;
    const h12 = h % 12 === 0 ? 12 : h % 12;
    const suffix = isFa ? (isPm ? 'ب.ظ' : 'ق.ظ') : isPm ? 'PM' : 'AM';
    const hm = isFa ? toPersianDigits(`${h12}:${pad2(m)}`) : `${h12}:${pad2(m)}`;
    // Unicode LTR isolate keeps HH:MM strictly left-to-right inside Persian/Arabic RTL lines
    return isRtl ? `\u2066${hm}\u2069 ${suffix}` : `${hm} ${suffix}`;
  }
  const raw = `${pad2(h)}:${pad2(m)}`;
  const digits = isFa ? toPersianDigits(raw) : raw;
  return isRtl ? `\u2066${digits}\u2069` : digits;
}

export function formatDateWithPreferences(
  isoDate: string,
  uiLanguage: string,
  options?: {
    calendarSystem?: CalendarSystem;
    clockFormat?: ClockFormat;
    time24h?: string | null;
  }
): string {
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return options?.time24h ? `${isoDate} ${options.time24h}` : isoDate;
  const gy = Number(m[1]);
  const gm = Number(m[2]);
  const gd = Number(m[3]);
  const system: CalendarSystem = options?.calendarSystem ?? 'gregorian';
  const clockFormat: ClockFormat = options?.clockFormat ?? '24h';
  const isFa = (uiLanguage || '').toLowerCase().startsWith('fa');

  const ymd = fromGregorianToCalendar(gy, gm, gd, system);
  const months = getCalendarMonthNames(system, uiLanguage);
  const datePartRaw = `${ymd.day} ${months[ymd.month - 1] ?? ymd.month} ${ymd.year}`;
  const datePart = isFa ? toPersianDigits(datePartRaw) : datePartRaw;

  if (!options?.time24h) return datePart;
  const tm = options.time24h.match(/^(\d{1,2}):(\d{2})$/);
  if (!tm) return `${datePart} · ${options.time24h}`;
  const timePart = formatTimeByClockFormat(Number(tm[1]), Number(tm[2]), clockFormat, uiLanguage);
  return `${datePart} · ${timePart}`;
}
