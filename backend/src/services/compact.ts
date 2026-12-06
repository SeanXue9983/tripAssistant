/** 去掉值为 undefined 的字段，回给前端的 JSON 里不留空壳。 */
export function compact<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as T;
}
