import {createInterface} from 'node:readline'
import {createMcpServer} from '../../src/portable/mcpServer'

const server = createMcpServer()
const rl = createInterface({input: process.stdin, crlfDelay: Infinity})
rl.on('line', line => {
  if (line.trim() === '') return
  void server.handleRaw(line).then(response => {
    if (response !== null) process.stdout.write(`${response}\n`)
  })
})
