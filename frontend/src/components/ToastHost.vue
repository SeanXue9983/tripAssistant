<script setup lang="ts">
// 全局提示条。
import { toast } from '@/lib/toast';
</script>

<template>
  <div class="toast" :class="{ show: toast.visible }" role="status">{{ toast.text }}</div>
</template>
