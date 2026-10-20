import { meta } from './meta.js'
import type { IntegrationKind } from './types.js'
import { tiktok } from './tiktok.js'
import { utmify } from './utmify.js'

export const integrationKinds: Record<string, IntegrationKind> = { utmify, meta, tiktok }
export * from './types.js'
