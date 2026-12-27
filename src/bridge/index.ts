import {
  createUniversalHostBridge,
  createUniversalStore,
  mountUniversalPlugin,
  type BridgeRpcResponse,
  type HarnessPlatform,
  type IpcChannelLike,
  type RuntimeSurface,
  type StorageEventTargetLike,
  type StorageLike,
  type UniversalHostBridge,
  type UniversalStore,
  type WebSocketLike,
} from '../host/universalBridge'
import {detectAgentEnvironment} from '../shared/agentAdapter'

export {createUniversalHostBridge, createUniversalStore, mountUniversalPlugin}
export {
  countAgentTokens,
  createAgentAdapter,
  createAgentAdapterRegistry,
  createAntigravityAdapter,
  createCodexAdapter,
  createHermesAdapter,
  createWorkBuddyAdapter,
  detectAgentEnvironment,
  getAgentAdapter,
} from '../shared/agentAdapter'
export type {
  AgentAdapter,
  AgentAdapterOptions,
  AgentAdapterRegistry,
  AgentContextQuery,
  AgentEnvironmentPlatform,
  AgentEnvironmentProbe,
  AgentSyncResult,
  AgentTokenCountInput,
  AgentTokenMessage,
  AgentTokenStats,
  DetectedAgentEnvironment,
} from '../shared/agentAdapter'
export type {
  AgentAdapterMode,
  AgentCapabilities,
  AgentConnectionStatus,
  AgentContextSnapshot,
  AgentDefaultConfig,
  AgentRuntimeState,
  AgentSystemId,
  AgentsRegistryState,
} from '../shared/agentsRegistry'
export type {
  BridgeLogger,
  BridgeRpcEvent,
  BridgeRpcMessage,
  BridgeRpcRequest,
  BridgeRpcResponse,
  BridgeRpcStore,
  DispatchResult,
  HarnessPlatform,
  IpcChannelLike,
  RegisteredBridgeRoute,
  RuntimeSurface,
  StorageEventTargetLike,
  StorageLike,
  UniversalContextLike,
  UniversalHostBridge,
  UniversalHostBridgeOptions,
  UniversalStore,
  WebSocketLike,
} from '../host/universalBridge'

export type RouteTransportFn = (route: string, body: unknown, signal?: AbortSignal) => Promise<Response>

export type UniversalClientTransportOptions =
  | {mode: 'bridge'; bridge: UniversalHostBridge}
  | {mode: 'http'; baseUrl?: string; fetchImpl?: typeof fetch; headers?: Record<string, string>}
  | {mode: 'websocket'; socket: WebSocketLike; timeoutMs?: number}
  | {mode: 'ipc'; ipc: IpcChannelLike; channel?: string; timeoutMs?: number}

const DEFAULT_RPC_TIMEOUT_MS = 15000
const DEFAULT_IPC_CHANNEL = 'dsh-context:bridge'

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
}

function parseRpcResponse(raw: unknown): BridgeRpcResponse | null {
  let value: unknown = raw
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw)
    } catch {
      return null
    }
  }
  const rec = asRecord(value)
  if (rec === null || rec.kind !== 'response' || typeof rec.id !== 'string' || typeof rec.status !== 'number') return null
  return {kind: 'response', id: rec.id, status: rec.status, ok: rec.ok === true, body: rec.body}
}

function joinBaseUrl(baseUrl: string | undefined, route: string): string {
  const cleanRoute = route.startsWith('/') ? route.slice(1) : route
  if (baseUrl === undefined || baseUrl === '') return cleanRoute
  return `${baseUrl.replace(/\/+$/, '')}/${cleanRoute}`
}

export function createUniversalClientTransport(options: UniversalClientTransportOptions): RouteTransportFn {
  if (options.mode === 'bridge') {
    return async (route, body) => {
      const res = await options.bridge.dispatch(route, body)
      return Response.json(res.body, {status: res.status})
    }
  }
  if (options.mode === 'http') {
    const fetchFn = options.fetchImpl ?? fetch
    return (route, body, signal) =>
      fetchFn(joinBaseUrl(options.baseUrl, route), {
        method: 'POST',
        headers: {'content-type': 'application/json', ...options.headers},
        body: JSON.stringify(body),
        ...(signal === undefined ? {} : {signal}),
      })
  }

  let seq = 0
  const timeoutMs = options.timeoutMs ?? DEFAULT_RPC_TIMEOUT_MS

  if (options.mode === 'websocket') {
    const {socket} = options
    return (route, body, signal) =>
      new Promise<Response>((resolve, reject) => {
        const id = `ws-${++seq}`
        let done = false
        const cleanup = (): void => {
          clearTimeout(timer)
          socket.removeEventListener?.('message', onMessage)
          signal?.removeEventListener('abort', onAbort)
        }
        const onAbort = (): void => {
          if (done) return
          done = true
          cleanup()
          reject(new Error('dsh-context: websocket request aborted'))
        }
        const onMessage = (event: {data: unknown}): void => {
          const res = parseRpcResponse(event.data)
          if (res === null || res.id !== id || done) return
          done = true
          cleanup()
          resolve(Response.json(res.body, {status: res.status}))
        }
        const timer = setTimeout(() => {
          if (done) return
          done = true
          cleanup()
          reject(new Error(`dsh-context: websocket request timeout (${route})`))
        }, timeoutMs)
        if (signal?.aborted) {
          onAbort()
          return
        }
        signal?.addEventListener('abort', onAbort)
        socket.addEventListener?.('message', onMessage)
        socket.send(JSON.stringify({kind: 'request', id, path: route, body}))
      })
  }

  const {ipc} = options
  const channel = options.channel ?? DEFAULT_IPC_CHANNEL
  return async (route, body, signal) => {
    const id = `ipc-${++seq}`
    if (typeof ipc.invoke === 'function') {
      const raw = await ipc.invoke(channel, {kind: 'request', id, path: route, body})
      const parsed = parseRpcResponse(raw)
      if (parsed !== null) return Response.json(parsed.body, {status: parsed.status})
      return Response.json(raw, {status: 200})
    }
    return new Promise<Response>((resolve, reject) => {
      let done = false
      const registration: {unlisten?: () => void} = {}
      const cleanup = (): void => {
        clearTimeout(timer)
        const unlisten = registration.unlisten
        if (typeof unlisten === 'function') unlisten()
        else ipc.off?.(channel, onMessage)
        signal?.removeEventListener('abort', onAbort)
      }
      const onAbort = (): void => {
        if (done) return
        done = true
        cleanup()
        reject(new Error('dsh-context: ipc request aborted'))
      }
      const onMessage = (raw: unknown): void => {
        const res = parseRpcResponse(raw)
        if (res === null || res.id !== id || done) return
        done = true
        cleanup()
        resolve(Response.json(res.body, {status: res.status}))
      }
      const timer = setTimeout(() => {
        if (done) return
        done = true
        cleanup()
        reject(new Error(`dsh-context: ipc request timeout (${route})`))
      }, timeoutMs)
      if (signal?.aborted) {
        onAbort()
        return
      }
      signal?.addEventListener('abort', onAbort)
      const unlisten = ipc.on?.(channel, onMessage)
      if (typeof unlisten === 'function') registration.unlisten = unlisten
      const payload = {kind: 'request', id, path: route, body}
      if (typeof ipc.send === 'function') ipc.send(channel, payload)
      else ipc.postMessage?.({channel, payload})
    })
  }
}

export interface UniversalClientContextOptions {
  platform?: HarnessPlatform
  surface?: RuntimeSurface
  locale?: string
  storage?: StorageLike
  storagePrefix?: string
  eventTarget?: StorageEventTargetLike
  services?: Record<string, unknown>
}

export interface UniversalSlotEntry {
  registration: {name: string; id?: string; [key: string]: unknown}
  component: (props: Record<string, unknown>) => unknown
}

export interface UniversalClientContext {
  platform: HarnessPlatform
  surface: RuntimeSurface
  locale: {
    register(ns: string, dicts: Record<string, Record<string, string>>): () => void
    bind(ns: string): (key: string, params?: Record<string, string | number>) => string
    getLocale(): {active: string}
    setLocale(next: string): void
    subscribe(listener: () => void): () => void
  }
  slots: {
    inject(name: string, callback: () => unknown): () => void
    register(registration: {name: string; id?: string; [key: string]: unknown}, component: (props: Record<string, unknown>) => unknown): () => void
    entries(name: string): readonly UniversalSlotEntry[]
  }
  get(name: string): unknown
  provide(name: string, service: unknown): void
  inject(deps: readonly string[], callback: (ctx: UniversalClientContext) => unknown): () => void
  on(event: string, listener: (...args: unknown[]) => void): () => void
  emit(event: string, ...args: unknown[]): void
  effect(fn: () => unknown, label?: string): () => void
  createStore<T>(key: string, initialValue: T, options?: {syncTabs?: boolean}): UniversalStore<T>
  dispose(): void
}

export function createUniversalClientContext(options: UniversalClientContextOptions = {}): UniversalClientContext {
  const platform: HarnessPlatform = options.platform ?? detectAgentEnvironment().platform
  const surface: RuntimeSurface = options.surface ?? 'web'
  const dicts = new Map<string, Record<string, Record<string, string>>>()
  const localeListeners = new Set<() => void>()
  let activeLocale = options.locale ?? 'en'

  const slotEntries = new Map<string, UniversalSlotEntry[]>()
  const provided = new Map<string, unknown>(Object.entries(options.services ?? {}))
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>()
  const disposers: Array<() => void> = []
  const pendingInjections: Array<{deps: readonly string[]; callback: (ctx: UniversalClientContext) => unknown; active: boolean}> = []
  let disposed = false

  const trackDisposer = (fn: () => void): (() => void) => {
    if (disposed) {
      fn()
      return () => {}
    }
    disposers.push(fn)
    return () => {
      const idx = disposers.indexOf(fn)
      if (idx !== -1) disposers.splice(idx, 1)
      fn()
    }
  }

  const locale = {
    register(ns: string, nsDicts: Record<string, Record<string, string>>): () => void {
      dicts.set(ns, nsDicts)
      return () => {
        if (dicts.get(ns) === nsDicts) dicts.delete(ns)
      }
    },
    bind(ns: string) {
      return (key: string, params?: Record<string, string | number>): string => {
        const table: Record<string, Record<string, string> | undefined> | undefined = dicts.get(ns)
        if (table === undefined) return key
        const raw = table[activeLocale]?.[key] ?? table.en?.[key] ?? key
        if (params === undefined) return raw
        return raw.replace(/\{(\w+)\}/g, (_, token: string) => (token in params ? String(params[token]) : `{${token}}`))
      }
    },
    getLocale: () => ({active: activeLocale}),
    setLocale(next: string): void {
      if (activeLocale === next) return
      activeLocale = next
      for (const listener of [...localeListeners]) listener()
    },
    subscribe(listener: () => void): () => void {
      localeListeners.add(listener)
      return () => {
        localeListeners.delete(listener)
      }
    },
  }

  const slots = {
    inject(_name: string, callback: () => unknown): () => void {
      const result = callback()
      return typeof result === 'function' ? trackDisposer(result as () => void) : () => {}
    },
    register(registration: {name: string; id?: string; [key: string]: unknown}, component: (props: Record<string, unknown>) => unknown): () => void {
      const entry: UniversalSlotEntry = {registration, component}
      const list = slotEntries.get(registration.name) ?? []
      list.push(entry)
      slotEntries.set(registration.name, list)
      return () => {
        const current = slotEntries.get(registration.name)
        if (current === undefined) return
        const idx = current.indexOf(entry)
        if (idx !== -1) current.splice(idx, 1)
      }
    },
    entries: (name: string): readonly UniversalSlotEntry[] => slotEntries.get(name) ?? [],
  }

  const clientCtx: UniversalClientContext = {
    platform,
    surface,
    locale,
    slots,
    get: name => provided.get(name),
    provide(name, service) {
      if (disposed) return
      provided.set(name, service)
      for (const entry of pendingInjections) {
        if (!entry.active || !entry.deps.every(dep => provided.has(dep))) continue
        entry.active = false
        const res = entry.callback(clientCtx)
        if (typeof res === 'function') trackDisposer(res as () => void)
      }
    },
    inject(deps, callback) {
      if (disposed) return () => {}
      if (deps.every(dep => provided.has(dep))) {
        const res = callback(clientCtx)
        return typeof res === 'function' ? trackDisposer(res as () => void) : () => {}
      }
      const entry = {deps: [...deps], callback, active: true}
      pendingInjections.push(entry)
      return () => {
        entry.active = false
      }
    },
    on(event, listener) {
      if (disposed) return () => {}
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
      if (disposed) return () => {}
      const res = fn()
      return typeof res === 'function' ? trackDisposer(res as () => void) : () => {}
    },
    createStore<T>(key: string, initialValue: T, storeOptions?: {syncTabs?: boolean}): UniversalStore<T> {
      const store = createUniversalStore(key, initialValue, {storage: options.storage, storagePrefix: options.storagePrefix, eventTarget: options.eventTarget, syncTabs: storeOptions?.syncTabs})
      trackDisposer(() => {
        store.dispose()
      })
      return store
    },
    dispose() {
      if (disposed) return
      disposed = true
      for (const fn of disposers.splice(0).reverse()) fn()
      pendingInjections.length = 0
      listeners.clear()
      localeListeners.clear()
      slotEntries.clear()
      dicts.clear()
    },
  }

  return clientCtx
}
