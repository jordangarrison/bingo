import path from 'node:path'

import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import * as HttpRouter from 'effect/http/HttpRouter'
import * as HttpServerResponse from 'effect/http/HttpServerResponse'

import { ServerConfig } from './config'
import { jsonResponse } from './routes'

const serveDistFile = (pathname: string) =>
  Effect.gen(function* serveStatic() {
    const config = yield* ServerConfig
    const fs = yield* FileSystem.FileSystem
    const distRoot = path.resolve(config.distDir)
    const safeRelative = path
      .normalize(pathname)
      .replace(/^(?:\.\.(?:\/|\\|$))+/u, '')
      .replace(/^\/+/u, '')
    const candidate =
      safeRelative.length > 0 ? path.resolve(distRoot, safeRelative) : path.resolve(distRoot, 'index.html')

    const insideDist = candidate.startsWith(distRoot)
    const candidateExists = insideDist
      ? yield* fs.exists(candidate).pipe(Effect.catch(() => Effect.succeed(false)))
      : false
    const isFile = candidateExists
      ? yield* fs.stat(candidate).pipe(
          Effect.map((info) => info.type === 'File'),
          Effect.catch(() => Effect.succeed(false))
        )
      : false

    // A missing file must be a 404. Sending index.html for `/foo.png` makes
    // clients (and the iOS home screen icon fetch) cache HTML as an image.
    // Only extensionless paths fall back to the app shell.
    if (!isFile && path.extname(pathname).length > 0) {
      return jsonResponse({ error: 'Not found' }, 404)
    }

    const targetPath = isFile ? candidate : path.resolve(distRoot, 'index.html')
    const isImmutableAsset = isFile && pathname.startsWith('/assets/')
    const cacheControl = isImmutableAsset ? 'public, max-age=31536000, immutable' : 'no-cache'

    return yield* HttpServerResponse.file(targetPath, {
      headers: { 'cache-control': cacheControl },
    }).pipe(Effect.catch(() => Effect.succeed(jsonResponse({ error: 'Not found' }, 404))))
  })

// oxlint-disable-next-line react-hooks/rules-of-hooks -- HttpRouter.use registers routes.
export const StaticRoutes = HttpRouter.use((router) =>
  Effect.gen(function* registerStatic() {
    yield* router.add('GET', '/', (request) => {
      const url = new URL(request.originalUrl, 'http://localhost')
      return url.searchParams.has('join')
        ? Effect.succeed(HttpServerResponse.redirect(`/api/join${url.search}`, { status: 302 }))
        : serveDistFile('/')
    })
    yield* router.add('GET', '/*', (request) => {
      const url = new URL(request.originalUrl, 'http://localhost')
      return serveDistFile(url.pathname)
    })
  })
)
