import React, { useMemo } from 'react';
import { Calendar, Clock } from 'lucide-react';
import {
  formatDateWithPreferences,
  fromCalendarToGregorian,
  fromGregorianToCalendar,
  getCalendarMonthNames,
  getDaysInCalendarMonth,
  pad2,
  toPersianDigits,
} from '../core/calendar';
import type { CalendarSystem, ClockFormat } from '../types/voidcat';

interface ReminderDateTimePickerProps {
  valueMs: number;
  onChangeMs: (nextMs: number) => void;
  calendarSystem: CalendarSystem;
  clockFormat: ClockFormat;
  uiLanguage: string;
  compact?: boolean;
}

/**
 * Clean, zero-dependency, bug-free Reminder Date/Time Picker supporting:
 * - Gregorian (default), Jalali (Shamsi), and Hijri (Islamic) calendars
 * - 24-hour (default) and 12-hour AM/PM clocks
 * - Always emits canonical UTC epoch ms so AI and OS schedulers never conflict.
 */
export const ReminderDateTimePicker: React.FC<ReminderDateTimePickerProps> = ({
  valueMs,
  onChangeMs,
  calendarSystem,
  clockFormat,
  uiLanguage,
  compact = false,
}) => {
  const isFa = (uiLanguage || '').toLowerCase().startsWith('fa');
  const safeDate = useMemo(() => {
    const d = new Date(Number.isFinite(valueMs) ? valueMs : Date.now() + 3_600_000);
    return d;
  }, [valueMs]);

  const gy = safeDate.getFullYear();
  const gm = safeDate.getMonth() + 1;
  const gd = safeDate.getDate();
  const hour24 = safeDate.getHours();
  const minute = safeDate.getMinutes();

  const ymd = useMemo(
    () => fromGregorianToCalendar(gy, gm, gd, calendarSystem),
    [gy, gm, gd, calendarSystem]
  );

  const monthNames = useMemo(
    () => getCalendarMonthNames(calendarSystem, uiLanguage),
    [calendarSystem, uiLanguage]
  );
  const maxDays = getDaysInCalendarMonth(ymd.year, ymd.month, calendarSystem);
  const yearOptions = useMemo(() => {
    const list: number[] = [];
    for (let y = ymd.year; y <= ymd.year + 5; y++) list.push(y);
    return list;
  }, [ymd.year]);

  const commitYmdTime = (
    nextYear: number,
    nextMonth: number,
    nextDay: number,
    nextHour24: number,
    nextMinute: number
  ) => {
    const safeMonth = Math.max(1, Math.min(12, nextMonth));
    const maxD = getDaysInCalendarMonth(nextYear, safeMonth, calendarSystem);
    const safeDay = Math.max(1, Math.min(maxD, nextDay));
    const greg = fromCalendarToGregorian(
      { year: nextYear, month: safeMonth, day: safeDay },
      calendarSystem
    );
    const dt = new Date(
      greg.year,
      greg.month - 1,
      greg.day,
      Math.max(0, Math.min(23, nextHour24)),
      Math.max(0, Math.min(59, nextMinute)),
      0,
      0
    );
    if (Number.isFinite(dt.getTime())) {
      onChangeMs(dt.getTime());
    }
  };

  const applyPreset = (offsetType: '30m' | '1h' | 'tonight' | 'tomorrow') => {
    const now = new Date();
    if (offsetType === '30m') {
      const next = new Date(now.getTime() + 30 * 60_000);
      next.setSeconds(0, 0);
      onChangeMs(next.getTime());
    } else if (offsetType === '1h') {
      const next = new Date(now.getTime() + 60 * 60_000);
      next.setSeconds(0, 0);
      onChangeMs(next.getTime());
    } else if (offsetType === 'tonight') {
      const next = new Date(now);
      next.setHours(20, 0, 0, 0);
      if (next.getTime() <= now.getTime()) next.setDate(next.getDate() + 1);
      onChangeMs(next.getTime());
    } else {
      const next = new Date(now);
      next.setDate(next.getDate() + 1);
      next.setHours(9, 0, 0, 0);
      onChangeMs(next.getTime());
    }
  };

  const isPm = hour24 >= 12;
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;

  const isoDate = `${gy}-${pad2(gm)}-${pad2(gd)}`;
  const time24h = `${pad2(hour24)}:${pad2(minute)}`;
  const previewText = formatDateWithPreferences(isoDate, uiLanguage, {
    calendarSystem,
    clockFormat,
    time24h,
  });

  const numLabel = (n: number | string) => (isFa ? toPersianDigits(n) : String(n));
  const selectCls =
    'py-2 px-1.5 leading-5 rounded-lg border border-[var(--vc-border)] bg-[var(--vc-surface)] text-xs text-[var(--vc-text)] focus:outline-none focus:border-[var(--vc-amber)]';

  return (
    <div className={compact ? 'space-y-2' : 'space-y-2.5'} data-testid="reminder-datetime-picker">
      {/* Quick 1-tap presets */}
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => applyPreset('30m')}
          className="min-h-[30px] px-2.5 rounded-lg border border-[var(--vc-border)] bg-[var(--vc-surface)] text-xs text-[var(--vc-text-muted)] hover:border-[var(--vc-amber)] hover:text-[var(--vc-text)] transition-colors"
        >
          {isFa ? '+۳۰ دقیقه' : '+30m'}
        </button>
        <button
          type="button"
          onClick={() => applyPreset('1h')}
          className="min-h-[30px] px-2.5 rounded-lg border border-[var(--vc-border)] bg-[var(--vc-surface)] text-xs text-[var(--vc-text-muted)] hover:border-[var(--vc-amber)] hover:text-[var(--vc-text)] transition-colors"
        >
          {isFa ? '+۱ ساعت' : '+1h'}
        </button>
        <button
          type="button"
          onClick={() => applyPreset('tonight')}
          className="min-h-[30px] px-2.5 rounded-lg border border-[var(--vc-border)] bg-[var(--vc-surface)] text-xs text-[var(--vc-text-muted)] hover:border-[var(--vc-amber)] hover:text-[var(--vc-text)] transition-colors"
        >
          {isFa ? 'امشب ۲۰:۰۰' : clockFormat === '12h' ? '8 PM' : '20:00'}
        </button>
        <button
          type="button"
          onClick={() => applyPreset('tomorrow')}
          className="min-h-[30px] px-2.5 rounded-lg border border-[var(--vc-border)] bg-[var(--vc-surface)] text-xs text-[var(--vc-text-muted)] hover:border-[var(--vc-amber)] hover:text-[var(--vc-text)] transition-colors"
        >
          {isFa ? 'فردا' : 'Tomorrow'}
        </button>
      </div>

      {/* Date row: Year / Month / Day in selected calendar (single clean row even on narrow phones) */}
      <div className="grid grid-cols-[auto_56px_minmax(0,1fr)_72px] items-center gap-1.5">
        <Calendar className="w-3.5 h-3.5 text-[var(--vc-amber)] shrink-0" />
        <select
          aria-label="Day"
          data-testid="reminder-picker-day"
          value={ymd.day}
          onChange={(e) => commitYmdTime(ymd.year, ymd.month, Number(e.target.value), hour24, minute)}
          className={`${selectCls} w-full`}
        >
          {Array.from({ length: maxDays }, (_, idx) => idx + 1).map((d) => (
            <option key={d} value={d}>
              {numLabel(d)}
            </option>
          ))}
        </select>

        <select
          aria-label="Month"
          data-testid="reminder-picker-month"
          value={ymd.month}
          onChange={(e) => commitYmdTime(ymd.year, Number(e.target.value), ymd.day, hour24, minute)}
          className={`${selectCls} w-full min-w-0`}
        >
          {monthNames.map((mName, idx) => (
            <option key={mName} value={idx + 1}>
              {mName}
            </option>
          ))}
        </select>

        <select
          aria-label="Year"
          data-testid="reminder-picker-year"
          value={ymd.year}
          onChange={(e) => commitYmdTime(Number(e.target.value), ymd.month, ymd.day, hour24, minute)}
          className={`${selectCls} w-full`}
        >
          {yearOptions.map((y) => (
            <option key={y} value={y}>
              {numLabel(y)}
            </option>
          ))}
        </select>
      </div>

      {/* Time row: 24h OR 12h AM/PM */}
      <div className="flex items-center gap-1.5 flex-wrap">
        <Clock className="w-3.5 h-3.5 text-[var(--vc-amber)] shrink-0" />
        {clockFormat === '12h' ? (
          <>
            <select
              aria-label="Hour"
              data-testid="reminder-picker-hour"
              value={hour12}
              onChange={(e) => {
                const h12 = Number(e.target.value);
                const nextH24 = isPm ? (h12 === 12 ? 12 : h12 + 12) : h12 === 12 ? 0 : h12;
                commitYmdTime(ymd.year, ymd.month, ymd.day, nextH24, minute);
              }}
              className={`${selectCls} w-[66px]`}
            >
              {Array.from({ length: 12 }, (_, idx) => idx + 1).map((h) => (
                <option key={h} value={h}>
                  {numLabel(h)}
                </option>
              ))}
            </select>
            <span className="text-xs text-[var(--vc-text-faint)]">:</span>
            <select
              aria-label="Minute"
              data-testid="reminder-picker-minute"
              value={minute}
              onChange={(e) => commitYmdTime(ymd.year, ymd.month, ymd.day, hour24, Number(e.target.value))}
              className={`${selectCls} w-[66px]`}
            >
              {Array.from({ length: 60 }, (_, idx) => idx).map((m) => (
                <option key={m} value={m}>
                  {numLabel(pad2(m))}
                </option>
              ))}
            </select>
            <div className="inline-flex rounded-lg border border-[var(--vc-border)] bg-[var(--vc-surface)] p-0.5">
              <button
                type="button"
                data-testid="reminder-picker-am"
                onClick={() => {
                  const nextH24 = hour24 >= 12 ? hour24 - 12 : hour24;
                  commitYmdTime(ymd.year, ymd.month, ymd.day, nextH24, minute);
                }}
                className={`min-h-[32px] px-2.5 rounded-md text-xs transition-colors ${
                  !isPm
                    ? 'bg-[var(--vc-amber)]/18 text-[var(--vc-amber)] font-medium'
                    : 'text-[var(--vc-text-muted)]'
                }`}
              >
                {isFa ? 'ق.ظ' : 'AM'}
              </button>
              <button
                type="button"
                data-testid="reminder-picker-pm"
                onClick={() => {
                  const nextH24 = hour24 < 12 ? hour24 + 12 : hour24;
                  commitYmdTime(ymd.year, ymd.month, ymd.day, nextH24, minute);
                }}
                className={`min-h-[32px] px-2.5 rounded-md text-xs transition-colors ${
                  isPm
                    ? 'bg-[var(--vc-amber)]/18 text-[var(--vc-amber)] font-medium'
                    : 'text-[var(--vc-text-muted)]'
                }`}
              >
                {isFa ? 'ب.ظ' : 'PM'}
              </button>
            </div>
          </>
        ) : (
          <>
            <select
              aria-label="Hour"
              data-testid="reminder-picker-hour"
              value={hour24}
              onChange={(e) => commitYmdTime(ymd.year, ymd.month, ymd.day, Number(e.target.value), minute)}
              className={`${selectCls} w-[68px]`}
            >
              {Array.from({ length: 24 }, (_, idx) => idx).map((h) => (
                <option key={h} value={h}>
                  {numLabel(pad2(h))}
                </option>
              ))}
            </select>
            <span className="text-xs text-[var(--vc-text-faint)]">:</span>
            <select
              aria-label="Minute"
              data-testid="reminder-picker-minute"
              value={minute}
              onChange={(e) => commitYmdTime(ymd.year, ymd.month, ymd.day, hour24, Number(e.target.value))}
              className={`${selectCls} w-[68px]`}
            >
              {Array.from({ length: 60 }, (_, idx) => idx).map((m) => (
                <option key={m} value={m}>
                  {numLabel(pad2(m))}
                </option>
              ))}
            </select>
          </>
        )}

        <span
          data-testid="reminder-preview-badge"
          className="text-xs font-medium text-[var(--vc-amber)] ms-auto truncate"
        >
          {previewText}
        </span>
      </div>
    </div>
  );
};
