import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { realpathSync } from 'node:fs'

// An unpacked extension without a manifest key gets its ID from its absolute
// path. Chrome uses UTF-16 on Windows. An explicit ID can override this.
const encoding = process.platform === 'win32' ? 'utf16le' : 'utf8'
const id = process.argv[2] || createHash('sha256').update(realpathSync.native('dist'), encoding)
  .digest('hex').slice(0, 32).replace(/./g, hex => String.fromCharCode(97 + parseInt(hex, 16)))
if (!/^[a-p]{32}$/.test(id)) throw new Error('Expected the extension ID from chrome://extensions')
const origin = 'chrome-extension://' + id
const host = '127.0.0.1:11435'

// Probe with the extension origin so a running but inaccessible server
// doesn't look like a successful start. Only bind if the port is free.
async function checkServer() {
  try {
    const response = await fetch('http://' + host + '/api/tags', {
      headers: { Origin: origin }, redirect: 'error', signal: AbortSignal.timeout(5000),
    })
    if (response.status === 403) {
      console.error(host + ' rejected ' + origin + '. Check the extension ID and the running server’s OLLAMA_ORIGINS.')
      return 'blocked'
    }
    if (response.ok && Array.isArray((await response.json())?.models)) return 'ready'
  } catch (error) {
    if (error.cause?.code === 'ECONNREFUSED') return 'free'
  }
  console.error('Could not verify Ollama at ' + host + '. Check which app is using port 11435.')
  return 'blocked'
}

const state = await checkServer()
if (state === 'blocked') process.exit(1)
if (state === 'ready') {
  console.log('Ollama is already running at ' + host + ' and accepts NoteDrop. You can close this terminal.')
  process.exit(0)
}

console.log('Starting local Ollama for ' + origin + ' on ' + host)
const server = spawn('ollama', ['serve'], {
  stdio: 'inherit',
  windowsHide: true,
  env: { ...process.env, OLLAMA_HOST: host, OLLAMA_ORIGINS: origin, OLLAMA_NO_CLOUD: '1' },
})
server.on('error', () => {
  console.error('Could not start Ollama. Install it and make sure ollama is on your PATH.')
  process.exitCode = 1
})
server.on('exit', code => { process.exitCode = code ?? 1 })
