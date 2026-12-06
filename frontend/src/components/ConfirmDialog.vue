<script setup lang="ts">
// 通用的小确认对话框：删除线路、删除站点、改名等。带可选的输入框（改名用）。
import { ref, watch } from 'vue';

const props = withDefaults(
  defineProps<{
    open: boolean;
    title: string;
    body?: string;
    confirmText?: string;
    cancelText?: string;
    danger?: boolean;
    /** 提供后显示一个输入框，confirm 时把值带给 onConfirm。 */
    inputLabel?: string;
    inputValue?: string;
  }>(),
  { body: '', confirmText: '删除', cancelText: '取消', danger: true, inputLabel: '', inputValue: '' },
);

const emit = defineEmits<{ confirm: [value: string]; cancel: [] }>();

const text = ref(props.inputValue);

watch(
  () => props.open,
  (open) => {
    if (open) text.value = props.inputValue;
  },
);

function submit(): void {
  emit('confirm', text.value.trim());
}
</script>

<template>
  <Teleport to="body">
    <div v-if="props.open" class="confirm-mask" @click.self="emit('cancel')">
      <div class="confirm-box" role="dialog" aria-modal="true" :aria-label="props.title" @keydown.esc="emit('cancel')">
        <h3>{{ props.title }}</h3>
        <p v-if="props.body" class="confirm-body">{{ props.body }}</p>
        <input v-if="props.inputLabel" v-model="text" class="input confirm-input" type="text" :placeholder="props.inputLabel" :aria-label="props.inputLabel" />
        <div class="confirm-actions">
          <button class="btn" type="button" @click="emit('cancel')">{{ props.cancelText }}</button>
          <button class="btn" :class="props.danger ? 'btn-danger' : 'btn-primary'" type="button" @click="submit()">{{ props.confirmText }}</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.confirm-mask {
  position: fixed;
  inset: 0;
  z-index: 90;
  background: rgba(17, 22, 32, 0.42);
  display: grid;
  place-items: center;
  padding: 20px;
}

.confirm-box {
  width: min(400px, calc(100vw - 28px));
  background: #fff;
  border: 1px solid var(--line);
  border-radius: 16px;
  box-shadow: var(--shadow-pop);
  padding: 20px;
  animation: confirm-pop 0.18s ease-out;
}

@keyframes confirm-pop {
  from {
    opacity: 0;
    transform: translateY(-8px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

h3 {
  margin: 0;
  font-size: 16px;
  font-weight: 800;
}

.confirm-body {
  margin: 8px 0 0;
  font-size: 12.5px;
  color: var(--ink2);
  line-height: 1.6;
}

.confirm-input {
  margin-top: 14px;
}

.confirm-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 18px;
}

.confirm-actions .btn {
  padding: 8px 18px;
}

.input {
  width: 100%;
  border: 1px solid var(--line);
  border-radius: 9px;
  padding: 8px 11px;
  font-size: 12.5px;
  color: var(--ink);
  background: #fbfcfe;
  outline: none;
  transition: border-color 0.16s, box-shadow 0.16s;
}

.input:focus {
  border-color: var(--blue);
  box-shadow: 0 0 0 3px rgba(43, 110, 242, 0.1);
  background: #fff;
}
</style>
