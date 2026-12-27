import express from 'express'
import type { Request, Response, NextFunction } from 'express'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { ZodError } from 'zod'
import { migrate } from './db.ts'
import { authRouter, requireUser, sameOrigin } from './auth.ts'
import { apiRouter } from './routes.ts'
import { HttpError } from './errors.ts'

const app = express()
app.disable('x-powered-by')
app.use(express.json({ limit: '50kb' }))

app.get('/api/health', (_req, res) => { res.json({ ok: true }) })
app.use('/api', sameOrigin)
app.use('/api/auth', authRouter)
app.use('/api', requireUser, apiRouter)
app.use('/api', (_req, res) => { res.status(404).json({ error: 'Not found.' }) })

// In production the built client is served from the same server.
const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist')
if (existsSync(dist)) {
  app.use(express.static(dist))
  app.get(/^(?!\/api).*/, (_req, res) => { res.sendFile(path.join(dist, 'index.html')) })
}

app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof ZodError) return res.status(400).json({ error: err.issues[0]?.message ?? 'Check what you entered.' })
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message })
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'The request was not valid JSON.' })
  console.error(err)
  res.status(500).json({ error: 'Something went wrong on the server. Try again.' })
})

const port = Number(process.env.API_PORT ?? 3001)
await migrate()
// Listens on this machine only unless API_HOST says otherwise (a container sets 0.0.0.0).
const host = process.env.API_HOST ?? 'localhost'
app.listen(port, host, () => console.log(`API listening on http://${host}:${port}`))
