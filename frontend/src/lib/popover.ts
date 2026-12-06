// 弹出面板的定位：贴着锚点的下方展开，靠边时收进来，下方放不下时翻到上面。
export function placePopover(pop: HTMLElement, anchor: HTMLElement): void {
  const rect = anchor.getBoundingClientRect();
  const width = pop.offsetWidth;
  const height = pop.offsetHeight;
  let left = rect.left;
  let top = rect.bottom + 10;
  if (left + width > window.innerWidth - 12) left = window.innerWidth - 12 - width;
  if (left < 12) left = 12;
  if (top + height > window.innerHeight - 12) top = Math.max(12, rect.top - height - 10);
  pop.style.left = `${left}px`;
  pop.style.top = `${top}px`;
}
