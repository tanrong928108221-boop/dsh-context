import {detectAgentEnvironment} from '../shared/agentAdapter'

export type HarnessPlatform = 'dsh' | 'hermes' | 'workbuddy' | 'codex' | 'antigravity' | 'standalone'

export type RuntimeSurface = 'web' | 'desktop' | 'node'

export interface BridgeLogger {
  error(...args: unknown[]): void
  warn(...args: unknown[]): void
  info(...args: unknown[]): void
  debug(...args: unknown[]): void
}

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export interface StorageEventTargetLike {
  addEventListener(type: string, listener: (event: unknown) => void): void
  removeEventListener(type: string, listener: (event: unknown) => void): void
}

export interface WebSocketLike {
  readyState?: number
  send(data: string): void
  addEventListener?(type: string, listener: (event: {data: unknown}) => void): void
  removeEventListener?(type: string, listener: (event: {data: unknown}) => void): void
  close?(): void
}

export interface IpcChannelLike {
  postMessage?(message: unknown): void
  send?(channel: string, payload: unknown): void
  on?(channel: string, listener: (payload: unknown) => void): (() => void) | void
  off?(channel: string, listener: (payload: unknown) => void): void
  invoke?(channel: string, payload: unknown): Promise<unknown>
}

export interface RegisteredBridgeRoute {
  path: string
  methods: readonly string[]
  requestBody?: string
  fetch: (request: Request) => Response | Promise<Response>
}

export interface BridgeRpcRequest {
  kind: 'request'
  id: string
  path: string
  body?: unknown
}

export interface BridgeRpcResponse {
  kind: 'response'
  id: string
  status: number
  ok: boolean
  body: unknown
}

export interface BridgeRpcEvent {
  kind: 'event'
  event: string
  args: unknown[]
}

export interface BridgeRpcStore {
  kind: 'store'
  key: string
  value: unknown
}

export type BridgeRpcMessage = BridgeRpcRequest | BridgeRpcResponse | BridgeRpcEvent | BridgeRpcStore

export interface UniversalStore<T> {
  getSnapshot(): T
  setState(next: T | ((prev: T) => T)): void
  subscribe(listener: () => void): () => void
  syncFromStorage(): boolean
  dispose(): void
}

export interface UniversalContextLike {
  get(name: string): unknown
  provide(name: string, service: unknown): void
  inject(deps: readonly string[], callback: (ctx: UniversalContextLike) => unknown): () => void
  on(event: string, listener: (...args: unknown[]) => void): () => void
  emit(event: string, ...args: unknown[]): void
  effect(fn: () => unknown, label?: string): () => void
  logger: BridgeLogger
  sessionProjections: {register(definition: unknown): () => void; stateOf(sessionId: string, name: string): unknown}
  connection: {fetch: {register(route: RegisteredBridgeRoute): () => void}}
}

export interface UniversalHostBridgeOptions {
  platform?: HarnessPlatform
  surface?: RuntimeSurface
  logger?: Partial<BridgeLogger>
  services?: Record<string, unknown>
  storage?: StorageLike
  storagePrefix?: string
  eventTarget?: StorageEventTargetLike
  ipcChannel?: string
}

export interface DispatchResult {
  status: number
  ok: boolean
  body: unknown
}

export interface UniversalHostBridge {
  platform: HarnessPlatform
  surface: RuntimeSurface
  ctx: UniversalContextLike
  routes: ReadonlyMap<string, RegisteredBridgeRoute>
  projections: ReadonlyMap<string, unknown>
  provide(name: string, service: unknown): void
  dispatch(path: string, body?: unknown, headers?: Record<string, string>): Promise<DispatchResult>
  handleRequest(request: Request): Promise<Response>
  createStore<T>(key: string, initialValue: T, options?: {syncTabs?: boolean}): UniversalStore<T>
  attachWebSocket(socket: WebSocketLike): () => void
  attachIpc(ipc: IpcChannelLike, channel?: string): () => void
  dispose(): void
}

const DEFAULT_IPC_CHANNEL = 'dsh-context:bridge'
const DEFAULT_STORAGE_PREFIX = 'dsh-context:'

const noop = (): void => {}

function normalizeRoutePath(path: string): string {
  return path.startsWith('/') ? path.slice(1) : path
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
}

function parseJsonSafe(raw: string): {ok: true; value: unknown} | {ok: false} {
  try {
    return {ok: true, value: JSON.parse(raw)}
  } catch {
    return {ok: false}
  }
}

function parseRpcRequest(raw: unknown): BridgeRpcRequest | null {
  const value = typeof raw === 'string' ? parseJsonSafe(raw) : {ok: true as const, value: raw}
  if (!value.ok) return null
  const rec = asRecord(value.value)
  if (rec === null || rec.kind !== 'request') return null
  if (typeof rec.id !== 'string' || rec.id === '' || typeof rec.path !== 'string' || rec.path === '') return null
  return {kind: 'request', id: rec.id, path: rec.path, ...(rec.body !== undefined ? {body: rec.body} : {})}
}

export function createUniversalStore<T>(
  key: string,
  initialValue: T,
  options: {storage?: StorageLike; storagePrefix?: string; eventTarget?: StorageEventTargetLike; syncTabs?: boolean} = {},
): UniversalStore<T> {
  const fullKey = `${options.storagePrefix ?? DEFAULT_STORAGE_PREFIX}${key}`
  const storage = options.storage
  const listeners = new Set<() => void>()
  let disposed = false

  const readStored = (): {hit: boolean; value?: T} => {
    if (storage === undefined) return {hit: false}
    try {
      const raw = storage.getItem(fullKey)
      if (raw === null) return {hit: false}
      const parsed = parseJsonSafe(raw)
      return parsed.ok ? {hit: true, value: parsed.value as T} : {hit: false}
    } catch {
      return {hit: false}
    }
  }

  const initial = readStored()
  let state: T = initial.hit ? (initial.value as T) : initialValue

  const notify = (): void => {
    for (const listener of [...listeners]) listener()
  }

  const writeStored = (value: T): void => {
    if (storage === undefined) return
    try {
      storage.setItem(fullKey, JSON.stringify(value))
    } catch {}
  }

  const onStorageEvent = (event: unknown): void => {
    if (disposed) return
    const rec = asRecord(event)
    if (rec === null || rec.key !== fullKey) return
    if (typeof rec.newValue === 'string') {
      const parsed = parseJsonSafe(rec.newValue)
      if (parsed.ok && !Object.is(state, parsed.value)) {
        state = parsed.value as T
        notify()
      }
      return
    }
    if (rec.newValue === null && !Object.is(state, initialValue)) {
      state = initialValue
      notify()
    }
  }

  const eventTarget = options.syncTabs !== false ? options.eventTarget : undefined
  eventTarget?.addEventListener('storage', onStorageEvent)

  return {
    getSnapshot: () => state,
    setState(next) {
      if (disposed) return
      const nextValue = typeof next === 'function' ? (next as (prev: T) => T)(state) : next
      if (Object.is(state, nextValue)) return
      state = nextValue
      writeStored(nextValue)
      notify()
    },
    subscribe(listener) {
      if (disposed) return noop
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    syncFromStorage() {
      if (disposed) return false
      const stored = readStored()
      if (!stored.hit || Object.is(state, stored.value)) return false
      state = stored.value as T
      notify()
      return true
    },
    dispose() {
      if (disposed) return
      disposed = true
      eventTarget?.removeEventListener('storage', onStorageEvent)
      listeners.clear()
    },
  }
}

export function createUniversalHostBridge(options: UniversalHostBridgeOptions = {}): UniversalHostBridge {
  const platform: HarnessPlatform = options.platform ?? detectAgentEnvironment().platform
  const surface: RuntimeSurface = options.surface ?? 'node'
  const logger: BridgeLogger = {error: noop, warn: noop, info: noop, debug: noop, ...options.logger}
  const provided = new Map<string, unknown>()
  const routes = new Map<string, RegisteredBridgeRoute>()
  const projections = new Map<string, unknown>()
  const projectionStates = new Map<string, Map<string, unknown>>()
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>()
  const disposers: Array<() => void> = []
  const pendingInjections: Array<{deps: readonly string[]; callback: (ctx: UniversalContextLike) => unknown; active: boolean}> = []
  let disposed = false

  const trackDisposer = (fn: () => void): (() => void) => {
    if (disposed) {
      fn()
      return noop
    }
    disposers.push(fn)
    return () => {
      const idx = disposers.indexOf(fn)
      if (idx !== -1) disposers.splice(idx, 1)
      fn()
    }
  }

  const connection = {
    fetch: {
      register(route: RegisteredBridgeRoute): () => void {
        const key = normalizeRoutePath(route.path)
        routes.set(key, {...route, path: key})
        return () => {
          if (routes.get(key)?.fetch === route.fetch) routes.delete(key)
        }
      },
    },
  }

  const sessionProjections = {
    register(definition: unknown): () => void {
      const rec = asRecord(definition)
      const name = typeof rec?.name === 'string' && rec.name !== '' ? rec.name : `projection-${projections.size + 1}`
      projections.set(name, definition)
      return () => {
        if (projections.get(name) === definition) projections.delete(name)
      }
    },
    stateOf(sessionId: string, name: string): unknown {
      return projectionStates.get(sessionId)?.get(name)
    },
  }

  provided.set('connection', connection)
  provided.set('sessionProjections', sessionProjections)
  if (options.services !== undefined) {
    for (const [name, service] of Object.entries(options.services)) provided.set(name, service)
  }

  const flushInjections = (): void => {
    for (const entry of pendingInjections) {
      if (!entry.active || !entry.deps.every(dep => provided.has(dep))) continue
      entry.active = false
      const result = entry.callback(ctx)
      if (typeof result === 'function') trackDisposer(result as () => void)
    }
  }

  const provide = (name: string, service: unknown): void => {
    if (disposed) return
    provided.set(name, service)
    flushInjections()
  }

  const ctx: UniversalContextLike = {
    get: name => provided.get(name),
    provide,
    inject(deps, callback) {
      if (disposed) return noop
      if (deps.every(dep => provided.has(dep))) {
        const result = callback(ctx)
        return typeof result === 'function' ? trackDisposer(result as () => void) : noop
      }
      const entry = {deps: [...deps], callback, active: true}
      pendingInjections.push(entry)
      return () => {
        entry.active = false
      }
    },
    on(event, listener) {
      if (disposed) return noop
      let set = listeners.get(event)
      if (set === undefined) {
        set = new Set()
        listeners.set(event, set)
      }
      const owned = set
      owned.add(listener)
      return () => {
        owned.delete(listener)
      }
    },
    emit(event, ...args) {
      if (disposed) return
      for (const listener of [...(listeners.get(event) ?? [])]) listener(...args)
    },
    effect(fn) {
      if (disposed) return noop
      const result = fn()
      return typeof result === 'function' ? trackDisposer(result as () => void) : noop
    },
    logger,
    sessionProjections,
    connection,
  }

  const readResponseBody = async (response: Response): Promise<unknown> => {
    const text = await response.text()
    if (text === '') return null
    const parsed = parseJsonSafe(text)
    return parsed.ok ? parsed.value : text
  }

  const dispatch = async (path: string, body?: unknown, headers: Record<string, string> = {}): Promise<DispatchResult> => {
    const key = normalizeRoutePath(path)
    const route = routes.get(key)
    if (route === undefined) {
      return {status: 404, ok: false, body: {ok: false, error: {code: 'dsh-context/not-found', message: `route not found: ${key}`}}}
    }
    const request = new Request(`http://bridge.local/${key}`, {method: 'POST', headers: {'content-type': 'application/json', ...headers}, ...(body === undefined ? {} : {body: JSON.stringify(body)})})
    const response = await route.fetch(request)
    return {status: response.status, ok: response.ok, body: await readResponseBody(response)}
  }

  const handleRequest = async (request: Request): Promise<Response> => {
    const url = new URL(request.url, 'http://bridge.local')
    const key = normalizeRoutePath(url.pathname)
    const route = routes.get(key)
    if (route === undefined) {
      return Response.json({ok: false, error: {code: 'dsh-context/not-found', message: `route not found: ${key}`}}, {status: 404})
    }
    return await route.fetch(request)
  }

  const attachWebSocket = (socket: WebSocketLike): (() => void) => {
    const onMessage = (event: {data: unknown}): void => {
      const req = parseRpcRequest(event.data)
      if (req === null) return
      void dispatch(req.path, req.body).then(
        res => {
          const payload: BridgeRpcResponse = {kind: 'response', id: req.id, status: res.status, ok: res.ok, body: res.body}
          socket.send(JSON.stringify(payload))
        },
        (err: unknown) => {
          const payload: BridgeRpcResponse = {
            kind: 'response',
            id: req.id,
            status: 500,
            ok: false,
            body: {ok: false, error: {code: 'dsh-context/internal', message: err instanceof Error ? err.message : String(err)}},
          }
          socket.send(JSON.stringify(payload))
        },
      )
    }
    socket.addEventListener?.('message', onMessage)
    return trackDisposer(() => {
      socket.removeEventListener?.('message', onMessage)
    })
  }

  const attachIpc = (ipc: IpcChannelLike, channel = options.ipcChannel ?? DEFAULT_IPC_CHANNEL): (() => void) => {
    const sendResponse = (payload: BridgeRpcResponse): void => {
      if (typeof ipc.send === 'function') {
        ipc.send(channel, payload)
        return
      }
      ipc.postMessage?.({channel, payload})
    }
    const listener = (raw: unknown): void => {
      const req = parseRpcRequest(raw)
      if (req === null) return
      void dispatch(req.path, req.body).then(
        res => {
          sendResponse({kind: 'response', id: req.id, status: res.status, ok: res.ok, body: res.body})
        },
        (err: unknown) => {
          sendResponse({kind: 'response', id: req.id, status: 500, ok: false, body: {ok: false, error: {code: 'dsh-context/internal', message: err instanceof Error ? err.message : String(err)}}})
        },
      )
    }
    const unlisten = ipc.on?.(channel, listener)
    return trackDisposer(() => {
      if (typeof unlisten === 'function') unlisten()
      else ipc.off?.(channel, listener)
    })
  }

  return {
    platform,
    surface,
    ctx,
    routes,
    projections,
    provide,
    dispatch,
    handleRequest,
    createStore<T>(key: string, initialValue: T, storeOptions?: {syncTabs?: boolean}): UniversalStore<T> {
      const store = createUniversalStore(key, initialValue, {storage: options.storage, storagePrefix: options.storagePrefix, eventTarget: options.eventTarget, syncTabs: storeOptions?.syncTabs})
      trackDisposer(() => {
        store.dispose()
      })
      return store
    },
    attachWebSocket,
    attachIpc,
    dispose() {
      if (disposed) return
      disposed = true
      for (const fn of disposers.splice(0).reverse()) fn()
      pendingInjections.length = 0
      listeners.clear()
      routes.clear()
      projections.clear()
      projectionStates.clear()
    },
  }
}

export function mountUniversalPlugin<C = Record<string, unknown>>(applyPlugin: (ctx: never, config: C) => void, config: C, options: UniversalHostBridgeOptions = {}): UniversalHostBridge {
  const bridge = createUniversalHostBridge(options)
  applyPlugin(bridge.ctx as never, config)
  return bridge
}
