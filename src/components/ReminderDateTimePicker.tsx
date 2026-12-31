import React, { useMemo } from 'react';
import { Clock } from 'lucide-react';
import { MatteSelect } from './MatteSelect';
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
 * Clean, minimal Reminder Date/Time Picker (zero default preset chips, bespoke MatteSelect controls):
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
    return new Date(Number.isFinite(valueMs) ? valueMs : Date.now() + 3_600_000);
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

  return (
    <div className={compact ? 'space-y-2' : 'space-y-2.5'} data-testid="reminder-datetime-picker">
      {/* Row 1: Date (Day / Month / Year — all 3 values unclipped even on ultra-narrow viewports) */}
      <div className="grid grid-cols-[58px_minmax(0,1fr)_78px] items-center gap-1.5">
        <MatteSelect
          ariaLabel="Day"
          testId="reminder-picker-day"
          value={ymd.day}
          onChange={(d) => commitYmdTime(ymd.year, ymd.month, d, hour24, minute)}
          options={Array.from({ length: maxDays }, (_, idx) => ({
            value: idx + 1,
            label: numLabel(idx + 1),
          }))}
          compact
        />
        <MatteSelect
          ariaLabel="Month"
          testId="reminder-picker-month"
          value={ymd.month}
          onChange={(m) => commitYmdTime(ymd.year, m, ymd.day, hour24, minute)}
          options={monthNames.map((mName, idx) => ({ value: idx + 1, label: mName }))}
          className="min-w-0"
          compact
        />
        <MatteSelect
          ariaLabel="Year"
          testId="reminder-picker-year"
          value={ymd.year}
          onChange={(y) => commitYmdTime(y, ymd.month, ymd.day, hour24, minute)}
          options={yearOptions.map((y) => ({ value: y, label: numLabel(y) }))}
          menuAlign="end"
          compact
        />
      </div>

      {/* Row 2: Time (24h or 12h AM/PM) + Live Preview */}
      <div className="flex flex-wrap items-center gap-2">
        <Clock className="w-4 h-4 text-[var(--vc-amber)] shrink-0" aria-hidden="true" />
        {clockFormat === '12h' ? (
          <div dir="ltr" className="flex flex-wrap items-center gap-1.5">
            <MatteSelect
              ariaLabel="Hour"
              testId="reminder-picker-hour"
              value={hour12}
              onChange={(h12) => {
                const nextH24 = isPm ? (h12 === 12 ? 12 : h12 + 12) : h12 === 12 ? 0 : h12;
                commitYmdTime(ymd.year, ymd.month, ymd.day, nextH24, minute);
              }}
              options={Array.from({ length: 12 }, (_, idx) => ({
                value: idx + 1,
                label: numLabel(idx + 1),
              }))}
              className="w-[58px]"
              buttonClassName="font-timer"
              compact
            />
            <span className="text-xs font-semibold text-[var(--vc-text-faint)]">:</span>
            <MatteSelect
              ariaLabel="Minute"
              testId="reminder-picker-minute"
              value={minute}
              onChange={(min) => commitYmdTime(ymd.year, ymd.month, ymd.day, hour24, min)}
              options={Array.from({ length: 60 }, (_, idx) => ({
                value: idx,
                label: numLabel(pad2(idx)),
              }))}
              className="w-[58px]"
              buttonClassName="font-timer"
              compact
            />
            <div className="inline-flex h-10 rounded-xl border border-[var(--vc-border)] bg-[var(--vc-surface)] p-0.5 shrink-0">
              <button
                type="button"
                data-testid="reminder-picker-am"
                onClick={() => {
                  const nextH24 = hour24 >= 12 ? hour24 - 12 : hour24;
                  commitYmdTime(ymd.year, ymd.month, ymd.day, nextH24, minute);
                }}
                className={`px-2 rounded-lg text-xs transition-colors whitespace-nowrap ${
                  !isPm
                    ? 'bg-[var(--vc-amber)]/18 text-[var(--vc-amber)] font-semibold'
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
                className={`px-2 rounded-lg text-xs transition-colors whitespace-nowrap ${
                  isPm
                    ? 'bg-[var(--vc-amber)]/18 text-[var(--vc-amber)] font-semibold'
                    : 'text-[var(--vc-text-muted)]'
                }`}
              >
                {isFa ? 'ب.ظ' : 'PM'}
              </button>
            </div>
          </div>
        ) : (
          <div dir="ltr" className="flex items-center gap-1.5">
            <MatteSelect
              ariaLabel="Hour"
              testId="reminder-picker-hour"
              value={hour24}
              onChange={(h) => commitYmdTime(ymd.year, ymd.month, ymd.day, h, minute)}
              options={Array.from({ length: 24 }, (_, idx) => ({
                value: idx,
                label: numLabel(pad2(idx)),
              }))}
              className="w-[72px]"
              buttonClassName="px-2.5 font-timer"
            />
            <span className="text-xs font-semibold text-[var(--vc-text-faint)]">:</span>
            <MatteSelect
              ariaLabel="Minute"
              testId="reminder-picker-minute"
              value={minute}
              onChange={(min) => commitYmdTime(ymd.year, ymd.month, ymd.day, hour24, min)}
              options={Array.from({ length: 60 }, (_, idx) => ({
                value: idx,
                label: numLabel(pad2(idx)),
              }))}
              className="w-[72px]"
              buttonClassName="px-2.5 font-timer"
            />
          </div>
        )}

        <span
          dir="auto"
          data-testid="reminder-preview-badge"
          className="text-xs font-medium text-[var(--vc-amber)] ms-auto truncate"
        >
          {previewText}
        </span>
      </div>
    </div>
  );
};
