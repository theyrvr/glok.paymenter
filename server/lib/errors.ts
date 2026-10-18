import type { ContentfulStatusCode } from 'hono/utils/http-status'

export type ErrorType = 'invalid_request' | 'authentication' | 'permission' | 'not_found' | 'conflict' | 'provider_error' | 'rate_limit' | 'api_error'

/** Every error leaves the API as { error: { type, message, code?, param? } } */
export class ApiError extends Error {
  constructor(
    public status: ContentfulStatusCode,
    public type: ErrorType,
    message: string,
    public extra: { code?: string; param?: string; details?: unknown } = {},
  ) {
    super(message)
  }
  toJSON() {
    return { error: { type: this.type, message: this.message, ...this.extra } }
  }
}

export const notFound = (what: string) => new ApiError(404, 'not_found', `Não encontramos: ${what.toLowerCase()}.`)
export const badRequest = (message: string, param?: string) => new ApiError(400, 'invalid_request', message, { param })
