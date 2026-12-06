// 全局提示条：一次只显示一条，过一会儿自己消失。
import { readonly, ref } from 'vue';

const current = ref({ text: '', visible: false });
let timer: ReturnType<typeof setTimeout> | undefined;

export function showToast(text: string, durationMs = 2000): void {
  current.value = { text, visible: true };
  clearTimeout(timer);
  timer = setTimeout(() => {
  current.value = { ...current.value, visible: false };
  }, durationMs);
}

export const toast = readonly(current);
