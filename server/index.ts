import express from 'express'
import type { Request, Response, NextFunction } from 'express'
import { existsSync, readFileSync } from 'node:fs'
import https from 'node:https'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { ZodError } from 'zod'
import { migrate } from './db.ts'
import { authRouter, requireUser, sameOrigin } from './auth.ts'
import { apiRouter } from './routes.ts'
import { bankRouter } from './bank.ts'
import { HttpError } from './errors.ts'
import { BankError } from './enableBanking.ts'
import { bankMessage } from './bank.ts'

const app = express()
app.disable('x-powered-by')
app.use(express.json({ limit: '50kb' }))

app.get('/api/health', (_req, res) => { res.json({ ok: true }) })
app.use('/api', sameOrigin)
app.use('/api/auth', authRouter)
app.use('/api/bank', requireUser, bankRouter)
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
  if (err instanceof BankError) {
    console.error('Bank API error', err.status, err.code, err.message)
    return res.status(502).json({ error: bankMessage(err) })
  }
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'The request was not valid JSON.' })
  console.error(err)
  res.status(500).json({ error: 'Something went wrong on the server. Try again.' })
})

// Banks only send people back to an https address. This small listener gives the app one on this machine:
// it receives the return from the bank and passes it straight on to the app, address and query unchanged.
const certDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../.certs')
if (existsSync(path.join(certDir, 'localhost-cert.pem'))) {
  const appUrl = process.env.APP_URL ?? 'http://localhost:5173'
  const httpsPort = Number(process.env.HTTPS_RETURN_PORT ?? 5174)
  https.createServer(
    { key: readFileSync(path.join(certDir, 'localhost-key.pem')), cert: readFileSync(path.join(certDir, 'localhost-cert.pem')) },
    (req, res) => { res.writeHead(302, { Location: appUrl + (req.url ?? '/'), 'Cache-Control': 'no-store' }).end() },
  ).listen(httpsPort, process.env.API_HOST ?? 'localhost', () => console.log(`Secure return address on https://localhost:${httpsPort} -> ${appUrl}`))
}

const port = Number(process.env.API_PORT ?? 3001)
await migrate()
// Listens on this machine only unless API_HOST says otherwise (a container sets 0.0.0.0).
const host = process.env.API_HOST ?? 'localhost'
app.listen(port, host, () => console.log(`API listening on http://${host}:${port}`))
