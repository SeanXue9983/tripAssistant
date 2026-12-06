// 规划任务的会话内状态：taskId 和当初的请求。刷新页面后请求还能从 sessionStorage 恢复（用于“重新规划”）。
import { reactive } from 'vue';
import type { PlanRequest } from '@trip/contract';

const KEY = 'trip-plan-request';

export const planning = reactive<{ taskId: string | null; request: PlanRequest | null }>({
  taskId: null,
  request: null,
});

export function savePlanningTask(taskId: string, request: PlanRequest): void {
  planning.taskId = taskId;
  planning.request = request;
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ taskId, request }));
  } catch {
    // 隐私模式存不了就算了
  }
}

export function loadPlanningTask(): void {
  if (planning.request) return;
  try {
    const saved = sessionStorage.getItem(KEY);
    if (!saved) return;
    const parsed = JSON.parse(saved) as { taskId: string; request: PlanRequest };
    planning.taskId = parsed.taskId;
    planning.request = parsed.request;
  } catch {
    // 坏数据当没有
  }
}

/** 结束后清掉会话记录（看线路去了，或从头再来）。 */
export function clearPlanningTask(): void {
  planning.taskId = null;
  planning.request = null;
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // 忽略
  }
}
