import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { compile } from '@earendil-works/pi-schema';
import { UserProfile, type UserProfile as UserProfileData } from '@trip/contract';

const Validator = compile(UserProfile);

const EMPTY: UserProfileData = {};

/** 读出保存的用户信息；文件不存在或内容不对，都当作没有填过。 */
function read(file: string): UserProfileData {
  if (!existsSync(file)) return EMPTY;
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as unknown;
    const result = Validator.validate(parsed);
    if (result.ok) {
      // 至少要有一项内容才算填过
      const profile = result.value;
      return profile.homePlace || profile.preferences ? profile : EMPTY;
    }
    return EMPTY;
  } catch {
    return EMPTY;
  }
}

/** 用户信息：常住地和默认偏好。保存在数据目录的 profile.json 里，不进版本库。 */
export class ProfileStore {
  private profile: UserProfileData;

  constructor(private readonly file: string) {
    this.profile = read(file);
  }

  get(): UserProfileData {
    return this.profile;
  }

  save(profile: UserProfileData): UserProfileData {
    const next: UserProfileData = {
      ...(profile.homePlace ? { homePlace: profile.homePlace } : {}),
      ...(profile.preferences ? { preferences: profile.preferences } : {}),
    };
    if (!next.homePlace && !next.preferences) {
      this.profile = EMPTY;
      rmSync(this.file, { force: true });
      return this.profile;
    }
    const validated = Validator.validate(next);
    if (!validated.ok) {
      const detail = validated.errors[0];
      throw new Error(`用户信息不正确：${detail ? `${detail.path.replace(/^\//, '')} ${detail.message}` : '格式不对'}`);
    }
    mkdirSync(dirname(this.file), { recursive: true });
    const temp = `${this.file}.tmp`;
    writeFileSync(temp, JSON.stringify(validated.value, null, 2), 'utf8');
    renameSync(temp, this.file);
    this.profile = validated.value;
    return this.profile;
  }
}
