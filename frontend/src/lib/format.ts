// 日期、金额、时长等的显示格式。日期一律按本地时间处理，不经过 UTC 的零点。
import type { Schedule } from '@trip/contract';

const pad = (value: number) => String(value).padStart(2, '0');

export const WEEKDAYS: readonly string[] = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

/** 把 YYYY-MM-DD 或完整的 ISO 时间读成本地时间的日期。 */
export function toDate(value: string): Date {
  if (value.includes('T')) {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  const [year = 1970, month = 1, day = 1] = value.split('-').map(Number);
  return new Date(year, month - 1, day);
}

export function formatDate(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

export function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** 从开始日到结束日一共几天（两头都算）。 */
export function daySpan(start: Date, end: Date): number {
  const a = Date.UTC(start.getFullYear(), start.getMonth(), start.getDate());
  const b = Date.UTC(end.getFullYear(), end.getMonth(), end.getDate());
  return Math.round((b - a) / 86_400_000) + 1;
}

/** 12月8日 */
export function shortDate(value: string | Date): string {
  const date = typeof value === 'string' ? toDate(value) : value;
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

export function weekdayLabel(value: string | Date): string {
  const date = typeof value === 'string' ? toDate(value) : value;
  return WEEKDAYS[date.getDay()] ?? '';
}

/** 2026年12月8日 */
export function longDate(value: string | Date): string {
  const date = typeof value === 'string' ? toDate(value) : value;
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
}

/** 一段行程一共几天。 */
export function scheduleDays(schedule: Schedule): number {
  return schedule.mode === 'fixed' ? daySpan(toDate(schedule.startDate), toDate(schedule.endDate)) : schedule.days;
}

/** 日期/时间那一栏显示的文字：12月8日 – 12月9日，或者 2 天 · 12 月。 */
export function scheduleLabel(schedule: Schedule): string {
  if (schedule.mode === 'fixed') {
    return schedule.endDate === schedule.startDate
      ? shortDate(schedule.startDate)
      : `${shortDate(schedule.startDate)} – ${shortDate(schedule.endDate)}`;
  }
  const months = (schedule.months ?? []).map((month) => `${month} 月`).join('、');
  return months ? `${schedule.days} 天 · ${months}` : `${schedule.days} 天`;
}

/** 线路卡片上的日期那一行。 */
export function scheduleFoot(schedule: Schedule): string {
  return schedule.mode === 'fixed' ? longDate(schedule.startDate) : `灵活时间 · ${schedule.days} 天`;
}

export function yuan(amount: number): string {
  return Number.isInteger(amount) ? `¥${amount}` : `¥${amount.toFixed(1)}`;
}

/** 约 1 小时 58 分；不到一小时就是“约 15 分钟”。 */
export function durationLabel(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `约 ${minutes} 分钟`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest > 0 ? `约 ${hours} 小时 ${rest} 分` : `约 ${hours} 小时`;
}

export function distanceLabel(meters: number): string {
  return meters >= 1000 ? `${Math.round(meters / 1000)} 公里` : `${Math.round(meters)} 米`;
}

/** 从 ISO 时间里取出 14:32。 */
export function clockLabel(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
