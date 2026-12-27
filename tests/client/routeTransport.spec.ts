// @vitest-environment node
import assert from 'node:assert/strict'
import {afterEach, describe, test, vi} from 'vitest'
import {getRouteTransport, postRoute, RouteError, setRouteTransport} from '../../src/client/route'

const decodeNumber = (value: unknown): number | null => (typeof value === 'number' ? value : null)

describe('route transport', () => {
  afterEach(() => {
    setRouteTransport(null)
    vi.unstubAllGlobals()
  })

  test('a custom transport replaces fetch for postRoute and clearing restores it', async () => {
    assert.equal(getRouteTransport(), null)
    const seen: {route: string; body: unknown; signal?: AbortSignal}[] = []
    const transport = async (route: string, body: unknown, signal?: AbortSignal): Promise<Response> => {
      seen.push({route, body, ...(signal === undefined ? {} : {signal})})
      return new Response(JSON.stringify({ok: true, value: 9}), {status: 200})
    }
    setRouteTransport(transport)
    assert.equal(getRouteTransport(), transport)
    let fetchCalls = 0
    vi.stubGlobal('fetch', async () => {
      fetchCalls += 1
      return new Response(JSON.stringify({ok: true, value: 1}), {status: 200})
    })
    const controller = new AbortController()
    const decoded = await postRoute('api/route', {sessionId: 's1'}, decodeNumber, {signal: controller.signal})
    assert.equal(decoded, 9)
    assert.equal(fetchCalls, 0, 'fetch is bypassed')
    assert.equal(seen.length, 1)
    assert.equal(seen[0].route, 'api/route')
    assert.deepEqual(seen[0].body, {sessionId: 's1'})
    assert.equal(seen[0].signal, controller.signal)
    setRouteTransport(null)
    assert.equal(getRouteTransport(), null)
    assert.equal(await postRoute('api/route', {}, decodeNumber), 1)
    assert.equal(fetchCalls, 1, 'clearing restores fetch')
  })

  test('a custom transport rejection propagates untouched', async () => {
    setRouteTransport(async () => {
      throw new RouteError('custom down', 503)
    })
    await assert.rejects(postRoute('api/route', {}, decodeNumber), /custom down/)
  })
})
