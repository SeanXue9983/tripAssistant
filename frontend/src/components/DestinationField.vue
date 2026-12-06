<script setup lang="ts">
// 目的地/出发地输入框：带输入提示下拉（键盘可选），选中后由后端解析成带坐标的目的地。
import { nextTick, onBeforeUnmount, ref } from 'vue';
import type { Destination, Suggestion } from '@trip/contract';
import { api, messageOf } from '@/lib/api';
import type { BrandIconName, IconName } from '@/lib/icons';
import { showToast } from '@/lib/toast';
import AppIcon from './AppIcon.vue';

const props = withDefaults(
  defineProps<{
    destination: Destination | null;
    /** field：设计稿里的整块按钮样式；inline：只有输入框（放在别的弹层里用）。 */
    variant?: 'field' | 'inline';
    placeholder?: string;
  }>(),
  { variant: 'field', placeholder: '国家 / 城市 / 地标' },
);

const emit = defineEmits<{ select: [destination: Destination] }>();

const input = ref<HTMLInputElement | null>(null);
const text = ref('');
const suggestions = ref<Suggestion[]>([]);
const open = ref(false);
const searching = ref(false);
const failed = ref('');
const highlight = ref(-1);
const resolving = ref(false);

let debounce: ReturnType<typeof setTimeout> | undefined;
let searchId = 0;

const CATEGORY_LABELS: Record<string, string> = {
  city: '城市',
  sight: '景点',
  meal: '美食',
  lodging: '酒店',
  shopping: '购物',
  transport: '交通',
  other: '地点',
};

function iconOf(suggestion: Suggestion): IconName | BrandIconName {
  if (suggestion.kind === 'city') return 'city';
  if (suggestion.category === 'sight' || suggestion.category === 'meal' || suggestion.category === 'lodging' || suggestion.category === 'shopping') {
    return suggestion.category;
  }
  if (suggestion.category === 'transport') return 'trainStation';
  return 'pin';
}

function labelOf(suggestion: Suggestion): string {
  return CATEGORY_LABELS[suggestion.kind === 'city' ? 'city' : (suggestion.category ?? 'other')] ?? '地点';
}

function searchNow(keyword: string): void {
  const id = searchId + 1;
  searchId = id;
  searching.value = true;
  failed.value = '';
  api
    .suggest(keyword)
    .then(({ suggestions: list }) => {
      if (searchId !== id) return;
      suggestions.value = list;
      highlight.value = list.length > 0 ? 0 : -1;
      searching.value = false;
      open.value = true;
    })
    .catch((reason) => {
      if (searchId !== id) return;
      suggestions.value = [];
      searching.value = false;
      failed.value = messageOf(reason);
      open.value = true;
    });
}

function onInput(): void {
  clearTimeout(debounce);
  const keyword = text.value.trim();
  if (!keyword) {
    open.value = false;
    suggestions.value = [];
    searching.value = false;
    return;
  }
  searching.value = true;
  debounce = setTimeout(() => searchNow(keyword), 300);
}

async function choose(suggestion: Suggestion | null): Promise<void> {
  const keyword = text.value.trim();
  if (!keyword || resolving.value) return;
  open.value = false;
  clearTimeout(debounce);
  resolving.value = true;
  try {
    const hints = suggestion ? { poiId: suggestion.poiId ?? undefined, district: suggestion.district ?? undefined } : {};
    const { destination } = await api.resolve(keyword, hints);
    text.value = destination.name;
    emit('select', destination);
  } catch (reason) {
    showToast(messageOf(reason));
  } finally {
    resolving.value = false;
  }
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    open.value = false;
    return;
  }
  if (!open.value || suggestions.value.length === 0) {
    if (event.key === 'Enter') {
      event.preventDefault();
      void choose(null);
    }
    return;
  }
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    const delta = event.key === 'ArrowDown' ? 1 : -1;
    highlight.value = (highlight.value + delta + suggestions.value.length) % suggestions.value.length;
    return;
  }
  if (event.key === 'Enter') {
    event.preventDefault();
    const picked = suggestions.value[highlight.value];
    if (picked) void choose(picked);
  }
}

function onFocus(): void {
  if (text.value.trim() && suggestions.value.length > 0) open.value = true;
}

function focusInput(): void {
  input.value?.focus();
}

defineExpose({ focusInput });

onBeforeUnmount(() => clearTimeout(debounce));
</script>

<template>
  <div class="dest" :class="{ field: props.variant === 'field', filled: Boolean(props.destination) && text === props.destination?.name }">
    <span v-if="props.variant === 'field'" class="ic"><AppIcon name="pin" :size="18" /></span>
    <input
      ref="input"
      v-model="text"
      class="dest-input"
      type="text"
      :placeholder="props.placeholder"
      autocomplete="off"
      spellcheck="false"
      :aria-label="props.placeholder"
      @input="onInput()"
      @keydown="onKeydown($event)"
      @focus="onFocus()"
    />
    <AppIcon v-if="resolving" name="refresh" :size="15" class="dest-spin" />

    <div v-if="open" class="dest-pop" role="listbox">
      <div v-if="searching" class="dest-note"><span class="mini-spin" aria-hidden="true"></span>正在搜索…</div>
      <div v-else-if="failed" class="dest-note dest-note-bad">{{ failed }}</div>
      <div v-else-if="suggestions.length === 0" class="dest-note">没有找到相关地点，换个写法试试</div>
      <button
        v-for="(suggestion, index) in suggestions"
        v-else
        :key="`${suggestion.poiId ?? suggestion.name}-${index}`"
        class="dest-row"
        :class="{ on: index === highlight }"
        type="button"
        role="option"
        :aria-selected="index === highlight"
        @click="choose(suggestion)"
        @mousemove="highlight = index"
      >
        <span class="row-ic"><AppIcon :name="iconOf(suggestion)" :size="16" /></span>
        <span class="row-body">
          <span class="row-name">{{ suggestion.name }}</span>
          <span v-if="suggestion.district" class="row-district">{{ suggestion.district }}</span>
        </span>
        <span class="row-cat">{{ labelOf(suggestion) }}</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.dest {
  position: relative;
  min-width: 0;
}

.dest.field {
  display: flex;
  align-items: center;
  gap: 10px;
  text-align: left;
  border: 1px solid var(--line);
  background: #fff;
  border-radius: 11px;
  padding: 9px 12px;
  transition: border-color 0.18s, box-shadow 0.18s;
}

.dest.field:focus-within {
  border-color: var(--blue-line);
  box-shadow: 0 0 0 3px rgba(43, 110, 242, 0.06);
}

.dest.field .ic {
  color: #8b96a8;
  flex: 0 0 auto;
  display: grid;
  place-items: center;
}

.dest-input {
  border: 0;
  outline: none;
  background: transparent;
  padding: 0;
  width: 100%;
  font-size: 12.5px;
  color: var(--ink);
  min-width: 0;
}

.dest-input::placeholder {
  color: var(--muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.dest.field .dest-input {
  font-size: 13px;
  font-weight: 600;
}

.dest.filled .dest-input {
  color: var(--blue-d);
}

.dest-spin {
  color: var(--blue);
  animation: dest-rotate 0.9s linear infinite;
  flex: 0 0 auto;
}

@keyframes dest-rotate {
  to {
    transform: rotate(360deg);
  }
}

.dest-pop {
  position: absolute;
  left: 0;
  right: 0;
  top: calc(100% + 6px);
  z-index: 55;
  background: #fff;
  border: 1px solid var(--line);
  border-radius: 14px;
  box-shadow: var(--shadow-pop);
  overflow: auto;
  max-height: 320px;
  padding: 5px;
}

.dest-note {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 12px;
  font-size: 12.5px;
  color: var(--muted);
}

.dest-note-bad {
  color: var(--red-d);
}

.mini-spin {
  width: 14px;
  height: 14px;
  flex: 0 0 auto;
  border-radius: 50%;
  border: 2px solid var(--blue-line);
  border-top-color: var(--blue);
  animation: dest-rotate 0.9s linear infinite;
}

.dest-row {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  border: 0;
  background: transparent;
  border-radius: 10px;
  padding: 9px 10px;
  cursor: pointer;
  text-align: left;
}

.dest-row.on {
  background: var(--blue-soft);
}

.row-ic {
  flex: 0 0 auto;
  width: 28px;
  height: 28px;
  border-radius: 8px;
  background: #f4f6fa;
  color: #6b7685;
  display: grid;
  place-items: center;
}

.dest-row.on .row-ic {
  background: #fff;
  color: var(--blue);
}

.row-body {
  min-width: 0;
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.row-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--ink);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.row-district {
  font-size: 11.5px;
  color: var(--muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.row-cat {
  flex: 0 0 auto;
  font-size: 11px;
  font-weight: 600;
  color: var(--blue-d);
  background: var(--blue-soft);
  border-radius: 5px;
  padding: 2px 7px;
}
</style>
