// 用户信息（常住地 + 默认偏好）：登录后一次读入，设置弹窗改完刷新。
import { reactive } from 'vue';
import type { Preferences, UserProfile } from '@trip/contract';
import { api, messageOf } from './api';

export const userProfile = reactive<{
  loaded: boolean;
  error: string;
  homePlace: UserProfile['homePlace'];
  preferences: Preferences | undefined;
}>({
  loaded: false,
  error: '',
  homePlace: undefined,
  preferences: undefined,
});

let pending: Promise<void> | null = null;

export async function loadUserProfile(): Promise<void> {
  if (userProfile.loaded) return;
  if (pending) return pending;
  pending = (async () => {
    const profile = await api.profile.get();
    userProfile.homePlace = profile.homePlace;
    userProfile.preferences = profile.preferences;
    userProfile.loaded = true;
  })();
  try {
    await pending;
    userProfile.error = '';
  } catch (error) {
    userProfile.error = messageOf(error);
  } finally {
    pending = null;
  }
}

/** 保存后用返回值刷新本地缓存。 */
export function applyProfile(profile: UserProfile): void {
  userProfile.homePlace = profile.homePlace;
  userProfile.preferences = profile.preferences;
  userProfile.loaded = true;
}
