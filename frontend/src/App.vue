<script setup lang="ts">
// App 外壳：路由出口 + 设置弹窗 + 提示条。
import SettingsModal from '@/components/SettingsModal.vue';
import ToastHost from '@/components/ToastHost.vue';
</script>

<template>
  <RouterView />
  <SettingsModal />
  <ToastHost />
</template>
