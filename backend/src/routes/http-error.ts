/** 可以把提示直接给前端看的错误。其余错误的内部细节只进日志，前端只会看到笼统的一句话。 */
export class HttpError extends Error {
  constructor(
    /** HTTP 状态码。 */
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
  }
}
