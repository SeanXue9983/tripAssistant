<script setup lang="ts">
// 线性图标：name 对应 icons.ts 里的一条路径，颜色跟随文字颜色。
import { BRAND_ICONS, ICONS, type BrandIconName, type IconName } from '@/lib/icons';

const props = withDefaults(defineProps<{ name: IconName | BrandIconName; size?: number }>(), { size: 16 });

const markup = (name: IconName | BrandIconName): string =>
  (ICONS as Record<string, string>)[name] ?? (BRAND_ICONS as Record<string, string>)[name] ?? '';
</script>

<template>
  <svg
    class="app-icon"
    :width="props.size"
    :height="props.size"
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
    v-html="markup(props.name)"
  />
</template>

<style scoped>
.app-icon {
  display: inline-block;
  flex: 0 0 auto;
  vertical-align: -0.18em;
}
</style>
