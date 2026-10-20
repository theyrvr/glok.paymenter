import { Hono } from 'hono'
import { actorOf, type AppEnv } from '../auth.js'
import { body } from '../lib/validate.js'
import {
  catalog, createIntegration, deleteIntegration, integrationDeliveries, integrationSchema, listIntegrations, testIntegration, updateIntegration, updateIntegrationSchema,
} from '../services/integrations.js'

// ── Integrações (Utmify, Meta, TikTok) ────────────────────────────────
export const integrationRoutes = new Hono<AppEnv>()

integrationRoutes.get('/integration-kinds', (c) => c.json({ object: 'list', data: catalog() }))
integrationRoutes.get('/integrations', async (c) => c.json({ object: 'list', data: await listIntegrations(c.get('auth').orgId) }))
integrationRoutes.post('/integrations', async (c) => c.json(await createIntegration(c.get('auth').orgId, await body(c, integrationSchema), actorOf(c.get('auth'))), 201))
integrationRoutes.patch('/integrations/:id', async (c) => c.json(await updateIntegration(c.get('auth').orgId, c.req.param('id'), await body(c, updateIntegrationSchema))))
integrationRoutes.delete('/integrations/:id', async (c) => c.json(await deleteIntegration(c.get('auth').orgId, c.req.param('id'))))
integrationRoutes.get('/integrations/:id/deliveries', async (c) => c.json(await integrationDeliveries(c.get('auth').orgId, c.req.param('id'))))
integrationRoutes.post('/integrations/:id/test', async (c) => c.json(await testIntegration(c.get('auth').orgId, c.req.param('id'))))
