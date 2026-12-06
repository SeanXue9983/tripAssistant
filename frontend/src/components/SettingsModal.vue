<script setup lang="ts">
// 设置弹窗：模型和高德的配置。密钥在输入框里是掩码，原样传回表示不修改；
// 测试连接和模型列表会把表单里还没保存的内容发给后端先试，不会落盘。
import { computed, ref, watch } from 'vue';
import type { ConnectionReport } from '@/lib/api';
import { api, messageOf } from '@/lib/api';
import { appConfig, reloadAppConfig } from '@/lib/app-config';
import { showToast } from '@/lib/toast';
import AppIcon from './AppIcon.vue';

const emit = defineEmits<{ close: [] }>();

const open = computed(() => appConfig.settingsOpen);

const fields = ref({
  llmBaseUrl: '',
  llmApiKey: '',
  llmModel: '',
  amapWebKey: '',
  amapWebSecret: '',
  amapJsKey: '',
  amapCode: '',
});
const revealed = ref<Record<string, boolean>>({});
const models = ref<string[]>([]);
const llmStatus = ref<ConnectionReport | null>(null);
const amapStatus = ref<ConnectionReport | null>(null);
const busy = ref<'none' | 'test' | 'save' | 'reset' | 'models'>('none');
const errorText = ref('');

/** 把表单里当前的内容整理成后端认的补丁。掩码原样传回表示不修改。 */
const patch = () => ({
  llm: { baseUrl: fields.value.llmBaseUrl.trim(), apiKey: fields.value.llmApiKey, model: fields.value.llmModel.trim() },
  amap: {
    webKey: fields.value.amapWebKey,
    webSecret: fields.value.amapWebSecret,
    jsKey: fields.value.amapJsKey,
    securityCode: fields.value.amapCode,
  },
});

function fillFromSettings(): void {
  const view = appConfig.settings;
  if (!view) return;
  fields.value = {
    llmBaseUrl: view.llm.baseUrl,
    llmApiKey: view.llm.apiKey.masked,
    llmModel: view.llm.model,
    amapWebKey: view.amap.webKey.masked,
    amapWebSecret: view.amap.webSecret.masked,
    amapJsKey: view.amap.jsKey.masked,
    amapCode: view.amap.securityCode.masked,
  };
  models.value = view.llm.model ? [view.llm.model] : [];
  revealed.value = {};
  llmStatus.value = null;
  amapStatus.value = null;
  errorText.value = '';
}

watch(open, (value) => {
  if (value) {
    fillFromSettings();
    // 模型列表在后台悄悄刷新一次，失败了不打扰（保持当前模型可选项）
    void refreshModels(false);
  }
});

async function refreshModels(manual = true): Promise<void> {
  busy.value = 'models';
  try {
    const { models: list } = await api.listModels(patch());
    models.value = list.length > 0 ? list : models.value;
    if (manual && list.length === 0) showToast('接口能连通，但没有返回可用模型');
    if (manual && !list.includes(fields.value.llmModel)) showToast(`可用模型里没有“${fields.value.llmModel}”`);
  } catch (reason) {
    if (manual) showToast(messageOf(reason));
  } finally {
    busy.value = 'none';
  }
}

async function testConnection(): Promise<void> {
  busy.value = 'test';
  errorText.value = '';
  try {
    const report = await api.testSettings(patch());
    llmStatus.value = report.llm;
    amapStatus.value = report.amap;
  } catch (reason) {
    showToast(messageOf(reason));
  } finally {
    busy.value = 'none';
  }
}

async function save(): Promise<void> {
  busy.value = 'save';
  errorText.value = '';
  try {
    await api.saveSettings(patch());
    await reloadAppConfig();
    fillFromSettings();
    appConfig.settingsOpen = false;
    showToast('设置已保存');
  } catch (reason) {
    errorText.value = messageOf(reason);
  } finally {
    busy.value = 'none';
  }
}

async function resetToEnv(): Promise<void> {
  busy.value = 'reset';
  errorText.value = '';
  try {
    await api.resetSettings();
    await reloadAppConfig();
    fillFromSettings();
    showToast('已恢复为 .env 配置');
  } catch (reason) {
    errorText.value = messageOf(reason);
  } finally {
    busy.value = 'none';
  }
}

function toggleReveal(name: string): void {
  revealed.value = { ...revealed.value, [name]: !revealed.value[name] };
}

const secretType = (name: string) => (revealed.value[name] ? 'text' : 'password');
const eyeName = (name: string) => (revealed.value[name] ? 'eyeOff' : 'eye');
const eyeLabel = (name: string) => (revealed.value[name] ? '隐藏' : '显示');

function close(): void {
  appConfig.settingsOpen = false;
  emit('close');
}
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="settings-mask" @click.self="close()"></div>
    <div v-if="open" class="modal" role="dialog" aria-modal="true" aria-label="设置" @keydown.esc="close()">
      <div class="modal-head">
        <div>
          <h2>设置</h2>
          <p>模型与地图服务。配置保存在本机，不会进入版本库。</p>
        </div>
        <button class="icon-btn" type="button" title="关闭" aria-label="关闭" @click="close()">
          <AppIcon name="close" :size="16" />
        </button>
      </div>

      <div class="modal-body">
        <div class="fs">
          <div class="fh">
            <span class="ic"><AppIcon name="spark" :size="16" /></span>
            模型
            <span v-if="llmStatus" class="conn-status" :class="llmStatus.ok ? '' : 'bad'" :title="llmStatus.message">
              <span class="dot"></span>{{ llmStatus.ok ? '连接正常' : '连接失败' }}
            </span>
          </div>
          <div class="frow">
            <label for="llmUrl">接口地址</label>
            <input id="llmUrl" v-model="fields.llmBaseUrl" class="input mono" type="text" placeholder="https://api.example.com/v1" autocomplete="off" spellcheck="false" />
          </div>
          <div class="frow">
            <label for="llmKey">API Key</label>
            <div class="input-wrap">
              <input id="llmKey" v-model="fields.llmApiKey" class="input mono" :type="secretType('llmApiKey')" placeholder="" autocomplete="off" spellcheck="false" />
              <button class="eye" type="button" :title="eyeLabel('llmApiKey')" :aria-label="eyeLabel('llmApiKey')" @click="toggleReveal('llmApiKey')">
                <AppIcon :name="eyeName('llmApiKey')" :size="17" />
              </button>
            </div>
          </div>
          <div class="frow">
            <label for="llmModel">模型</label>
            <div class="sel-wrap">
              <select id="llmModel" v-model="fields.llmModel" class="input">
                <option v-if="!models.includes(fields.llmModel)" :value="fields.llmModel">{{ fields.llmModel || '未选择' }}</option>
                <option v-for="model in models" :key="model" :value="model">{{ model }}</option>
              </select>
              <button class="icon-btn sm" type="button" title="刷新列表" aria-label="刷新列表" :disabled="busy !== 'none'" @click="refreshModels()">
                <AppIcon name="refresh" :size="16" />
              </button>
            </div>
          </div>
        </div>

        <div class="fs">
          <div class="fh">
            <span class="ic"><AppIcon name="pin" :size="16" /></span>
            高德地图
            <span v-if="amapStatus" class="conn-status" :class="amapStatus.ok ? '' : 'bad'" :title="amapStatus.message">
              <span class="dot"></span>{{ amapStatus.ok ? '连接正常' : '连接失败' }}
            </span>
          </div>
          <div class="frow">
            <label for="amapWeb">Web 服务 Key</label>
            <div class="input-wrap">
              <input id="amapWeb" v-model="fields.amapWebKey" class="input mono" :type="secretType('amapWebKey')" autocomplete="off" spellcheck="false" />
              <button class="eye" type="button" :title="eyeLabel('amapWebKey')" :aria-label="eyeLabel('amapWebKey')" @click="toggleReveal('amapWebKey')">
                <AppIcon :name="eyeName('amapWebKey')" :size="17" />
              </button>
            </div>
          </div>
          <div class="frow">
            <label for="amapSig">数字签名私钥<span class="opt">选填</span></label>
            <div class="input-wrap">
              <input id="amapSig" v-model="fields.amapWebSecret" class="input mono" :type="secretType('amapWebSecret')" placeholder="2021-12 之后申请的 Key 才需要填写" autocomplete="off" spellcheck="false" />
              <button class="eye" type="button" :title="eyeLabel('amapWebSecret')" :aria-label="eyeLabel('amapWebSecret')" @click="toggleReveal('amapWebSecret')">
                <AppIcon :name="eyeName('amapWebSecret')" :size="17" />
              </button>
            </div>
          </div>
          <div class="frow">
            <label for="amapJs">JS API Key</label>
            <div class="input-wrap">
              <input id="amapJs" v-model="fields.amapJsKey" class="input mono" :type="secretType('amapJsKey')" autocomplete="off" spellcheck="false" />
              <button class="eye" type="button" :title="eyeLabel('amapJsKey')" :aria-label="eyeLabel('amapJsKey')" @click="toggleReveal('amapJsKey')">
                <AppIcon :name="eyeName('amapJsKey')" :size="17" />
              </button>
            </div>
          </div>
          <div class="frow">
            <label for="amapCode">安全密钥</label>
            <div class="input-wrap">
              <input id="amapCode" v-model="fields.amapCode" class="input mono" :type="secretType('amapCode')" autocomplete="off" spellcheck="false" />
              <button class="eye" type="button" :title="eyeLabel('amapCode')" :aria-label="eyeLabel('amapCode')" @click="toggleReveal('amapCode')">
                <AppIcon :name="eyeName('amapCode')" :size="17" />
              </button>
            </div>
          </div>
        </div>

        <div v-if="errorText" class="banner bad" role="alert">
          <span class="b-ic"><AppIcon name="alert" :size="16" /></span>
          <p>{{ errorText }}</p>
        </div>
      </div>

      <div class="modal-foot">
        <button class="link-btn" type="button" :disabled="busy !== 'none'" @click="resetToEnv()">恢复为 .env 配置</button>
        <button class="btn-outline" type="button" :disabled="busy !== 'none'" @click="testConnection()">
          {{ busy === 'test' ? '正在测试…' : '测试连接' }}
        </button>
        <button class="btn-confirm" type="button" :disabled="busy !== 'none'" @click="save()">
          {{ busy === 'save' ? '正在保存…' : '保存' }}
        </button>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.settings-mask {
  position: fixed;
  inset: 0;
  z-index: 60;
  background: rgba(17, 22, 32, 0.42);
}

.modal {
  position: fixed;
  z-index: 70;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  width: min(560px, calc(100vw - 28px));
  max-height: 74vh;
  background: #fff;
  border: 1px solid var(--line);
  border-radius: 16px;
  box-shadow: 0 30px 70px -24px rgba(24, 39, 75, 0.5);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  animation: modal-pop 0.18s ease-out;
}

@keyframes modal-pop {
  from {
    opacity: 0;
    transform: translate(-50%, -50%) translateY(-8px);
  }
  to {
    opacity: 1;
    transform: translate(-50%, -50%);
  }
}

.modal-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
  padding: 17px 20px 14px;
  border-bottom: 1px solid var(--line-soft);
}

.modal-head h2 {
  margin: 0;
  font-size: 18px;
  font-weight: 800;
  letter-spacing: 0.2px;
}

.modal-head p {
  margin: 6px 0 0;
  font-size: 12px;
  color: var(--muted);
  line-height: 1.5;
}

.modal-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  padding: 2px 20px 12px;
}

.fs {
  padding: 14px 0;
  border-bottom: 1px solid var(--line-soft);
}

.fs:last-of-type {
  border-bottom: 0;
}

.fh {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
  font-weight: 700;
  margin-bottom: 12px;
}

.fh .ic {
  display: grid;
  place-items: center;
  color: var(--blue);
}

.conn-status {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--green);
}

.conn-status .dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: currentColor;
  box-shadow: 0 0 0 3px rgba(23, 160, 107, 0.14);
}

.conn-status.bad {
  color: var(--red);
}

.conn-status.bad .dot {
  box-shadow: 0 0 0 3px rgba(229, 72, 77, 0.14);
}

.frow {
  display: grid;
  grid-template-columns: 100px 1fr;
  align-items: center;
  gap: 12px;
  margin-bottom: 11px;
}

.frow:last-child {
  margin-bottom: 0;
}

.frow > label {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink2);
  line-height: 1.4;
}

.frow .opt {
  display: block;
  font-size: 11px;
  font-weight: 500;
  color: var(--muted);
  margin-top: 1px;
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
  transition: border-color 0.16s, box-shadow 0.16s, background 0.16s;
}

.input:focus {
  border-color: var(--blue);
  box-shadow: 0 0 0 3px rgba(43, 110, 242, 0.1);
  background: #fff;
}

.input.mono {
  font-family: 'SFMono-Regular', ui-monospace, Menlo, Consolas, monospace;
  font-size: 12px;
  letter-spacing: 0.02em;
}

.input::placeholder {
  color: var(--muted);
}

.input-wrap {
  position: relative;
  display: flex;
  align-items: center;
}

.input-wrap .input {
  padding-right: 40px;
}

.eye {
  position: absolute;
  right: 5px;
  width: 30px;
  height: 30px;
  border: 0;
  background: transparent;
  border-radius: 7px;
  display: grid;
  place-items: center;
  cursor: pointer;
  color: #8b96a8;
  transition: background 0.14s, color 0.14s;
}

.eye:hover {
  background: #eef1f6;
  color: var(--ink2);
}

.sel-wrap {
  display: flex;
  align-items: center;
  gap: 8px;
}

.sel-wrap .input {
  flex: 1 1 auto;
}

select.input {
  appearance: none;
  cursor: pointer;
  padding-right: 30px;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none'%3E%3Cpath d='M6 9l6 6 6-6' stroke='%235a6472' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");
  background-repeat: no-repeat;
  background-position: right 10px center;
}

.icon-btn.sm {
  width: 34px;
  height: 34px;
}

.modal-foot {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 13px 20px;
  border-top: 1px solid var(--line-soft);
  background: #fcfdff;
}

.link-btn {
  margin-right: auto;
}

.modal-foot .btn-outline,
.modal-foot .btn-confirm {
  padding: 9px 16px;
  font-size: 13px;
}

.banner {
  margin: 4px 0 10px;
}
</style>
