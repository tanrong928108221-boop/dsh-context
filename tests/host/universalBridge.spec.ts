import {describe, expect, it} from 'bun:test'
import {
  createUniversalHostBridge,
  createUniversalStore,
  mountUniversalPlugin,
  type BridgeLogger,
  type StorageEventTargetLike,
  type StorageLike,
  type UniversalContextLike,
} from '../../src/host/universalBridge'
import {detectAgentEnvironment} from '../../src/shared/agentAdapter'

const tick = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 0))

function makeStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial))
  const rec = {
    map,
    failGet: false,
    failSet: false,
    getItem(key: string): string | null {
      if (rec.failGet) throw new Error('read failed')
      return map.get(key) ?? null
    },
    setItem(key: string, value: string): void {
      if (rec.failSet) throw new Error('write failed')
      map.set(key, value)
    },
    removeItem(key: string): void {
      map.delete(key)
    },
  }
  return rec
}

function makeEventTarget() {
  const listeners = new Map<string, ((event: unknown) => void)[]>()
  const rec = {
    listeners,
    addEventListener(type: string, listener: (event: unknown) => void): void {
      const list = listeners.get(type) ?? []
      list.push(listener)
      listeners.set(type, list)
    },
    removeEventListener(type: string, listener: (event: unknown) => void): void {
      const list = listeners.get(type)
      if (list === undefined) return
      const index = list.indexOf(listener)
      if (index >= 0) list.splice(index, 1)
    },
    emit(type: string, event: unknown): void {
      for (const listener of [...(listeners.get(type) ?? [])]) listener(event)
    },
    count(type: string): number {
      return (listeners.get(type) ?? []).length
    },
  }
  return rec
}

function makeSocket() {
  const sent: string[] = []
  const listeners = new Map<string, ((event: {data: unknown}) => void)[]>()
  const rec = {
    sent,
    addCalls: 0,
    removeCalls: 0,
    send(data: string): void {
      sent.push(data)
    },
    addEventListener(type: string, listener: (event: {data: unknown}) => void): void {
      rec.addCalls += 1
      const list = listeners.get(type) ?? []
      list.push(listener)
      listeners.set(type, list)
    },
    removeEventListener(type: string, listener: (event: {data: unknown}) => void): void {
      rec.removeCalls += 1
      const list = listeners.get(type)
      if (list === undefined) return
      const index = list.indexOf(listener)
      if (index >= 0) list.splice(index, 1)
    },
    emitMessage(data: unknown): void {
      for (const listener of [...(listeners.get('message') ?? [])]) listener({data})
    },
  }
  return rec
}

function echoRoute() {
  return {
    path: '/demo',
    methods: ['POST'],
    fetch: async (request: Request): Promise<Response> => {
      const text = await request.text()
      return Response.json({ok: true, url: request.url, method: request.method, header: request.headers.get('x-test'), body: text})
    },
  }
}

describe('createUniversalStore', () => {
  it('works in memory without storage and supports direct, functional and no-op writes', () => {
    const store = createUniversalStore('counter', {count: 0})
    expect(store.getSnapshot()).toEqual({count: 0})
    const seen: number[] = []
    const off = store.subscribe(() => seen.push(store.getSnapshot().count))
    store.setState({count: 1})
    store.setState(prev => ({count: prev.count + 1}))
    store.setState(prev => prev)
    expect(store.getSnapshot()).toEqual({count: 2})
    expect(seen).toEqual([1, 2])
    off()
    store.setState({count: 3})
    expect(seen).toEqual([1, 2])
    expect(store.syncFromStorage()).toBe(false)
    store.dispose()
    store.dispose()
    store.setState({count: 9})
    expect(store.getSnapshot()).toEqual({count: 3})
    const noopUnsub = store.subscribe(() => {})
    noopUnsub()
  })

  it('hydrates from storage, survives hostile storage, and syncs external changes', () => {
    const storage = makeStorage({'pref:k': JSON.stringify({value: 7})})
    const store = createUniversalStore('k', {value: 0}, {storage, storagePrefix: 'pref:'})
    expect(store.getSnapshot()).toEqual({value: 7})
    store.setState({value: 8})
    expect(storage.map.get('pref:k')).toBe(JSON.stringify({value: 8}))
    storage.map.set('pref:k', JSON.stringify({value: 9}))
    expect(store.syncFromStorage()).toBe(true)
    expect(store.getSnapshot()).toEqual({value: 9})
    storage.map.delete('pref:k')
    expect(store.syncFromStorage()).toBe(false)
    store.dispose()

    const malformed = makeStorage({'pref:k': 'not-json'})
    expect(createUniversalStore('k', {value: 1}, {storage: malformed, storagePrefix: 'pref:'}).getSnapshot()).toEqual({value: 1})
    const empty = makeStorage()
    expect(createUniversalStore('k', 5, {storage: empty, storagePrefix: 'pref:'}).getSnapshot()).toBe(5)

    const failing = makeStorage({'pref:k': JSON.stringify(2)})
    failing.failGet = true
    const readFails = createUniversalStore('k', 1, {storage: failing, storagePrefix: 'pref:'})
    expect(readFails.getSnapshot()).toBe(1)
    failing.failGet = false
    failing.failSet = true
    readFails.setState(3)
    expect(readFails.getSnapshot()).toBe(3)
    readFails.dispose()
  })

  it('syncs cross-tab storage events, resets on removal, and ignores unrelated or malformed events', () => {
    const storage = makeStorage()
    const target = makeEventTarget()
    const store = createUniversalStore('sync', 0, {storage, eventTarget: target})
    expect(target.count('storage')).toBe(1)
    let changes = 0
    store.subscribe(() => {
      changes += 1
    })
    target.emit('storage', null)
    target.emit('storage', {key: 'other', newValue: '5'})
    expect(changes).toBe(0)
    target.emit('storage', {key: 'dsh-context:sync', newValue: 'not-json'})
    expect(changes).toBe(0)
    target.emit('storage', {key: 'dsh-context:sync', newValue: '5'})
    expect(store.getSnapshot()).toBe(5)
    expect(changes).toBe(1)
    target.emit('storage', {key: 'dsh-context:sync', newValue: '5'})
    expect(changes).toBe(1)
    target.emit('storage', {key: 'dsh-context:sync', newValue: null})
    expect(store.getSnapshot()).toBe(0)
    expect(changes).toBe(2)
    target.emit('storage', {key: 'dsh-context:sync', newValue: null})
    expect(changes).toBe(2)
    const listener = target.listeners.get('storage')?.[0]
    store.dispose()
    expect(target.count('storage')).toBe(0)
    listener?.({key: 'dsh-context:sync', newValue: '99'})
    expect(store.getSnapshot()).toBe(0)
  })

  it('skips the storage event subscription when syncTabs is false', () => {
    const target = makeEventTarget()
    const store = createUniversalStore('quiet', 0, {eventTarget: target, syncTabs: false})
    expect(target.count('storage')).toBe(0)
    store.dispose()
  })
})

describe('createUniversalHostBridge: surface', () => {
  it('defaults platform and surface, wires logger overrides and exposed services', () => {
    const bridge = createUniversalHostBridge()
    expect(bridge.platform).toBe(detectAgentEnvironment().platform)
    expect(bridge.surface).toBe('node')
    bridge.ctx.logger.error('e')
    bridge.ctx.logger.warn('w')
    bridge.ctx.logger.info('i')
    bridge.ctx.logger.debug('d')
    expect(bridge.ctx.get('missing')).toBeUndefined()
    expect(bridge.routes.size).toBe(0)
    expect(bridge.projections.size).toBe(0)
    bridge.dispose()

    const calls: string[] = []
    const logger: BridgeLogger = {
      error: (...args) => calls.push(`error:${args.join(',')}`),
      warn: (...args) => calls.push(`warn:${args.join(',')}`),
      info: (...args) => calls.push(`info:${args.join(',')}`),
      debug: (...args) => calls.push(`debug:${args.join(',')}`),
    }
    const custom = createUniversalHostBridge({platform: 'codex', surface: 'web', logger, services: {alpha: 1}})
    expect(custom.platform).toBe('codex')
    expect(custom.surface).toBe('web')
    expect(custom.ctx.get('alpha')).toBe(1)
    custom.ctx.logger.info('hello')
    custom.ctx.logger.error('boom')
    custom.ctx.logger.warn('careful')
    custom.ctx.logger.debug('detail')
    expect(calls).toEqual(['info:hello', 'error:boom', 'warn:careful', 'debug:detail'])
    custom.dispose()
  })

  it('registers and withdraws fetch routes and session projections', () => {
    const bridge = createUniversalHostBridge()
    const first = bridge.ctx.connection.fetch.register(echoRoute())
    expect(bridge.routes.get('demo')?.path).toBe('demo')
    const secondFetch = (): Response => Response.json({second: true})
    const second = bridge.ctx.connection.fetch.register({path: 'demo', methods: ['POST'], fetch: secondFetch})
    first()
    expect(bridge.routes.get('demo')?.fetch).toBe(secondFetch)
    second()
    expect(bridge.routes.has('demo')).toBe(false)

    const defA = {name: 'stats', compute: () => 1}
    const disposeA = bridge.ctx.sessionProjections.register(defA)
    expect(bridge.projections.get('stats')).toBe(defA)
    const defB = {name: 'stats', compute: () => 2}
    const disposeB = bridge.ctx.sessionProjections.register(defB)
    disposeA()
    expect(bridge.projections.get('stats')).toBe(defB)
    disposeB()
    expect(bridge.projections.has('stats')).toBe(false)

    const unnamed = {compute: () => 3}
    const disposeUnnamed = bridge.ctx.sessionProjections.register(unnamed)
    expect(bridge.projections.has('projection-1')).toBe(true)
    disposeUnnamed()
    expect(bridge.projections.size).toBe(0)
    expect(bridge.ctx.sessionProjections.stateOf('s1', 'stats')).toBeUndefined()
    const disposeInvalidProjection = bridge.ctx.sessionProjections.register('not-an-object')
    disposeInvalidProjection()
    expect(bridge.projections.size).toBe(0)
    bridge.dispose()
  })
})

describe('createUniversalHostBridge: injections, events and effects', () => {
  it('runs immediate injections, flushes pending ones on provide, and honors cancellation', () => {
    const bridge = createUniversalHostBridge({services: {a: 1}})
    const order: string[] = []
    const unwrapImmediate = bridge.ctx.inject(['a'], ctx => {
      order.push(`immediate:${String(ctx.get('a'))}`)
      return () => {
        order.push('dispose-immediate')
      }
    })
    expect(typeof unwrapImmediate).toBe('function')
    unwrapImmediate()
    expect(order).toEqual(['immediate:1', 'dispose-immediate'])

    const plainResult = bridge.ctx.inject(['a'], () => {
      order.push('plain')
      return 42
    })
    expect(typeof plainResult).toBe('function')
    plainResult()

    const pendingUnwrap = bridge.ctx.inject(['a', 'b'], ctx => {
      order.push(`pending:${String(ctx.get('b'))}`)
      return () => {
        order.push('dispose-pending')
      }
    })
    bridge.provide('b', 2)
    expect(order).toContain('pending:2')
    pendingUnwrap()
    expect(order).not.toContain('dispose-pending')

    let cancelledRan = false
    const cancel = bridge.ctx.inject(['c'], () => {
      cancelledRan = true
    })
    cancel()
    bridge.provide('c', 3)
    expect(cancelledRan).toBe(false)
    expect(bridge.ctx.get('b')).toBe(2)
    bridge.dispose()
    expect(order).toContain('dispose-pending')
  })

  it('tracks event listeners and effect disposers and stays inert after dispose', () => {
    const bridge = createUniversalHostBridge()
    const seen: unknown[][] = []
    const off = bridge.ctx.on('evt', (...args) => {
      seen.push(args)
    })
    bridge.ctx.emit('evt', 1, 'two')
    bridge.ctx.emit('never-listened')
    expect(seen).toEqual([[1, 'two']])
    off()
    bridge.ctx.emit('evt', 3)
    expect(seen).toEqual([[1, 'two']])

    let cleaned = 0
    const unwrap = bridge.ctx.effect(() => () => {
      cleaned += 1
    })
    unwrap()
    expect(cleaned).toBe(1)
    const inert = bridge.ctx.effect(() => {
      cleaned += 10
    })
    expect(cleaned).toBe(11)
    expect(typeof inert).toBe('function')
    inert()

    const disposePending = bridge.ctx.inject(['later'], () => {
      cleaned += 100
    })
    bridge.dispose()
    bridge.dispose()
    bridge.provide('later', 1)
    expect(cleaned).toBe(11)
    disposePending()
    const lateInject = bridge.ctx.inject(['later'], () => {
      cleaned += 1000
    })
    expect(typeof lateInject).toBe('function')
    lateInject()
    const lateOff = bridge.ctx.on('evt', () => {
      cleaned += 1000
    })
    lateOff()
    bridge.ctx.emit('evt', 'ignored')
    const lateEffect = bridge.ctx.effect(() => {
      cleaned += 1000
    })
    lateEffect()
    expect(cleaned).toBe(11)
  })
})

describe('createUniversalHostBridge: dispatch and requests', () => {
  it('dispatches JSON, empty and plain-text route replies with headers and bodies', async () => {
    const bridge = createUniversalHostBridge()
    bridge.ctx.connection.fetch.register(echoRoute())
    bridge.ctx.connection.fetch.register({path: 'empty', methods: ['POST'], fetch: () => new Response(null)})
    bridge.ctx.connection.fetch.register({path: 'plain', methods: ['POST'], fetch: () => new Response('plain text')})
    bridge.ctx.connection.fetch.register({path: 'fails', methods: ['POST'], fetch: () => new Response('nope', {status: 500})})

    const withBody = await bridge.dispatch('demo', {a: 1}, {'x-test': 'yes'})
    expect(withBody).toEqual({status: 200, ok: true, body: {ok: true, url: 'http://bridge.local/demo', method: 'POST', header: 'yes', body: '{"a":1}'}})
    const withoutBody = await bridge.dispatch('/demo')
    expect(withoutBody.body).toEqual({ok: true, url: 'http://bridge.local/demo', method: 'POST', header: null, body: ''})
    expect((await bridge.dispatch('empty')).body).toBeNull()
    expect((await bridge.dispatch('plain')).body).toBe('plain text')
    expect(await bridge.dispatch('fails')).toEqual({status: 500, ok: false, body: 'nope'})
    expect(await bridge.dispatch('missing')).toEqual({status: 404, ok: false, body: {ok: false, error: {code: 'dsh-context/not-found', message: 'route not found: missing'}}})
    bridge.dispose()
  })

  it('serves route requests through handleRequest and answers unknown routes with a 404 envelope', async () => {
    const bridge = createUniversalHostBridge()
    bridge.ctx.connection.fetch.register(echoRoute())
    const response = await bridge.handleRequest(new Request('http://bridge.local/demo', {method: 'POST', body: '{"x":1}', headers: {'content-type': 'application/json'}}))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ok: true, url: 'http://bridge.local/demo', method: 'POST', header: null, body: '{"x":1}'})
    const missing = await bridge.handleRequest(new Request('http://bridge.local/nope'))
    expect(missing.status).toBe(404)
    expect(await missing.json()).toEqual({ok: false, error: {code: 'dsh-context/not-found', message: 'route not found: nope'}})
    bridge.dispose()
  })
})

describe('createUniversalHostBridge: websocket and ipc transports', () => {
  it('answers websocket RPC requests, ignores malformed frames, and reports route failures', async () => {
    const bridge = createUniversalHostBridge()
    bridge.ctx.connection.fetch.register(echoRoute())
    bridge.ctx.connection.fetch.register({
      path: 'boom',
      methods: ['POST'],
      fetch: () => {
        throw new Error('exploded')
      },
    })
    bridge.ctx.connection.fetch.register({
      path: 'raw',
      methods: ['POST'],
      fetch: () => {
        throw 'raw-failure'
      },
    })
    const socket = makeSocket()
    const dispose = bridge.attachWebSocket(socket)
    expect(socket.addCalls).toBe(1)
    socket.emitMessage('not-json')
    socket.emitMessage('{"kind":"event"}')
    socket.emitMessage('{"kind":"request","id":"","path":"demo"}')
    socket.emitMessage('{"kind":"request","id":"1","path":""}')
    socket.emitMessage({kind: 'request', id: 'ok', path: 'demo', body: {x: 1}})
    socket.emitMessage(JSON.stringify({kind: 'request', id: 'missing', path: 'nope'}))
    socket.emitMessage({kind: 'request', id: 'err', path: 'boom'})
    socket.emitMessage({kind: 'request', id: 'raw', path: 'raw'})
    await tick()
    const replies = socket.sent.map(raw => JSON.parse(raw) as {id: string; status: number; ok: boolean; body: unknown; kind: string})
    const byId = new Map(replies.map(reply => [reply.id, reply]))
    expect([...byId.keys()].sort()).toEqual(['err', 'missing', 'ok', 'raw'])
    expect(byId.get('ok')).toEqual({kind: 'response', id: 'ok', status: 200, ok: true, body: {ok: true, url: 'http://bridge.local/demo', method: 'POST', header: null, body: '{"x":1}'}})
    expect(byId.get('missing')?.status).toBe(404)
    expect(byId.get('err')).toEqual({kind: 'response', id: 'err', status: 500, ok: false, body: {ok: false, error: {code: 'dsh-context/internal', message: 'exploded'}}})
    expect(byId.get('raw')).toEqual({kind: 'response', id: 'raw', status: 500, ok: false, body: {ok: false, error: {code: 'dsh-context/internal', message: 'raw-failure'}}})
    dispose()
    expect(socket.removeCalls).toBe(1)

    const bareSent: string[] = []
    const bare = {send: (data: string) => bareSent.push(data)}
    const disposeBare = bridge.attachWebSocket(bare)
    disposeBare()
    expect(bareSent).toEqual([])
    bridge.dispose()
    const lateSocket = makeSocket()
    const lateDispose = bridge.attachWebSocket(lateSocket)
    expect(lateSocket.removeCalls).toBe(1)
    lateDispose()
  })

  it('answers ipc requests over send/on and postMessage/off channels with configurable channel names', async () => {
    const bridge = createUniversalHostBridge({ipcChannel: 'pref-channel'})
    bridge.ctx.connection.fetch.register(echoRoute())
    bridge.ctx.connection.fetch.register({
      path: 'boom',
      methods: ['POST'],
      fetch: () => {
        throw new Error('ipc failed')
      },
    })
    const sent: {channel: string; payload: unknown}[] = []
    const ipcState: {handler?: (payload: unknown) => void} = {}
    let unlistened = 0
    const ipc = {
      send: (channel: string, payload: unknown) => {
        sent.push({channel, payload})
      },
      on: (channel: string, listener: (payload: unknown) => void) => {
        expect(channel).toBe('pref-channel')
        ipcState.handler = listener
        return () => {
          unlistened += 1
        }
      },
    }
    const dispose = bridge.attachIpc(ipc)
    expect(typeof ipcState.handler).toBe('function')
    ipcState.handler?.('bad-json')
    ipcState.handler?.({kind: 'request', id: 'a', path: 'demo', body: {y: 2}})
    ipcState.handler?.({kind: 'request', id: 'b', path: 'boom'})
    await tick()
    expect(sent.map(entry => entry.channel)).toEqual(['pref-channel', 'pref-channel'])
    const byId = new Map(
      sent.map(entry => {
        const payload = entry.payload as {id: string}
        return [payload.id, entry.payload] as const
      }),
    )
    expect([...byId.keys()].sort()).toEqual(['a', 'b'])
    expect(byId.get('a')).toEqual({kind: 'response', id: 'a', status: 200, ok: true, body: {ok: true, url: 'http://bridge.local/demo', method: 'POST', header: null, body: '{"y":2}'}})
    expect(byId.get('b')).toEqual({kind: 'response', id: 'b', status: 500, ok: false, body: {ok: false, error: {code: 'dsh-context/internal', message: 'ipc failed'}}})
    dispose()
    expect(unlistened).toBe(1)

    const plainBridge = createUniversalHostBridge()
    plainBridge.ctx.connection.fetch.register(echoRoute())
    const posted: unknown[] = []
    const offs: {channel: string; listener: unknown}[] = []
    const ipcState2: {handler?: (payload: unknown) => void} = {}
    const ipc2 = {
      postMessage: (message: unknown) => {
        posted.push(message)
      },
      on: (channel: string, listener: (payload: unknown) => void) => {
        expect(channel).toBe('dsh-context:bridge')
        ipcState2.handler = listener
      },
      off: (channel: string, listener: unknown) => {
        offs.push({channel, listener})
      },
    }
    const dispose2 = plainBridge.attachIpc(ipc2)
    ipcState2.handler?.({kind: 'request', id: 'c', path: 'demo'})
    await tick()
    expect(posted).toEqual([
      {channel: 'dsh-context:bridge', payload: {kind: 'response', id: 'c', status: 200, ok: true, body: {ok: true, url: 'http://bridge.local/demo', method: 'POST', header: null, body: ''}}},
    ])
    dispose2()
    expect(offs).toEqual([{channel: 'dsh-context:bridge', listener: ipcState2.handler}])
    plainBridge.dispose()

    const empty = {}
    const disposeEmpty = bridge.attachIpc(empty, 'explicit')
    disposeEmpty()
    bridge.dispose()
  })
})

describe('createUniversalHostBridge: stores, disposal and plugin mounting', () => {
  it('creates tracked stores that dispose with the bridge and unwinds disposers in reverse order', () => {
    const storage = makeStorage()
    const target = makeEventTarget()
    const bridge = createUniversalHostBridge({storage, storagePrefix: 'p:', eventTarget: target})
    const store = bridge.createStore('state', {count: 0})
    store.setState({count: 1})
    expect(storage.map.get('p:state')).toBe(JSON.stringify({count: 1}))
    expect(target.count('storage')).toBe(1)
    const order: string[] = []
    bridge.ctx.effect(() => () => {
      order.push('first')
    })
    bridge.ctx.effect(() => () => {
      order.push('second')
    })
    bridge.ctx.connection.fetch.register(echoRoute())
    bridge.ctx.sessionProjections.register({name: 'proj'})
    bridge.dispose()
    expect(order).toEqual(['second', 'first'])
    expect(target.count('storage')).toBe(0)
    expect(bridge.routes.size).toBe(0)
    expect(bridge.projections.size).toBe(0)
    store.setState({count: 5})
    expect(store.getSnapshot()).toEqual({count: 1})
    const noopUnsub = store.subscribe(() => {})
    noopUnsub()
    bridge.dispose()
  })

  it('mounts a plugin against the bridge context with its config', () => {
    const captured: {ctx?: UniversalContextLike; config?: {flag: boolean}} = {}
    const bridge = mountUniversalPlugin<{flag: boolean}>(
      (ctx, config) => {
        captured.ctx = ctx as UniversalContextLike
        captured.config = config
        ;(ctx as UniversalContextLike).provide('svc', 5)
      },
      {flag: true},
      {platform: 'workbuddy'},
    )
    expect(captured.config).toEqual({flag: true})
    expect(captured.ctx).toBe(bridge.ctx)
    expect(bridge.ctx.get('svc')).toBe(5)
    expect(bridge.platform).toBe('workbuddy')
    bridge.dispose()
  })
})

describe('universalBridge storage interfaces', () => {
  it('accepts structural storage and event target implementations', () => {
    const storage: StorageLike = makeStorage()
    const target: StorageEventTargetLike = makeEventTarget()
    const store = createUniversalStore('typed', 1, {storage, eventTarget: target})
    expect(store.getSnapshot()).toBe(1)
    store.dispose()
  })
})
