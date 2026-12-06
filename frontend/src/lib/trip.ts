// 线路和它的可提交内容之间的转换。
import type { Trip, TripContent } from '@trip/contract';

/** 后端维护的编号、预算和保存时间之外，其余字段原样带回，用于整条保存。 */
export function tripToContent(trip: Trip): TripContent {
  return {
    title: trip.title,
    coverUrl: trip.coverUrl,
    destination: trip.destination,
    origin: trip.origin,
    schedule: trip.schedule,
    days: trip.days,
    advice: trip.advice,
    climateNote: trip.climateNote,
    status: trip.status,
    source: trip.source,
    preferences: trip.preferences,
  };
}
