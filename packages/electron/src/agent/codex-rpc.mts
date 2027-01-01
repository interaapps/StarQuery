import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'

type Pending = { method: string; resolve: (value: any) => void; reject: (error: Error) => void }
type Handler = (method: string, params: any) => void

export function startCodex(path: string, cwd: string, env: NodeJS.ProcessEnv) {
  return startRpc('Codex', path, ['app-server', '--listen', 'stdio://'], cwd, env)
}

// Both App Server and ACP use newline-delimited RPC. ACP requires the JSON-RPC version on every packet.
export function startRpc(
  label: string,
  path: string,
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
  acp = false,
) {
  const child = spawn(path, args, {
    cwd,
    env,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'ignore'],
  })
  let nextId = 0
  let failure: Error | undefined
  let notify: Handler | undefined
  let onFailure: ((error: Error) => void) | undefined
  const pending = new Map<number, Pending>()
  const exited = new Promise<void>((resolve) => child.once('close', () => resolve()))

  function fail(error: Error) {
    if (failure) return
    failure = error
    for (const call of pending.values()) call.reject(error)
    pending.clear()
    onFailure?.(error)
    child.stdin.end()
    if (child.kill()) {
      const timer = setTimeout(() => child.kill('SIGKILL'), 2000)
      void exited.then(() => clearTimeout(timer))
    }
  }
  child.once('error', fail)
  child.stdin.on('error', fail)
  child.stdout.on('error', fail)
  child.once('exit', () =>
    fail(new Error(label + ' stopped. Reconnect to start a new conversation.')),
  )
  const send = (packet: object) =>
    child.stdin.write(JSON.stringify(acp ? { jsonrpc: '2.0', ...packet } : packet) + '\n')
  createInterface({ input: child.stdout }).on('line', (line) => {
    if (failure) return
    try {
      const { id, method, params, error, result } = JSON.parse(line)
      if (method) {
        if (id !== undefined) {
          // No shell approvals, file edits, external logins or arbitrary tool requests.
          if (acp && method === 'session/request_permission')
            send({ id, result: { outcome: { outcome: 'cancelled' } } })
          else send({ id, error: { code: -32601, message: 'Unsupported in StarQuery.' } })
        } else notify?.(method, params)
        return
      }
      const call = pending.get(id)
      if (!call) return
      pending.delete(id)
      if (error)
        call.reject(
          new Error(
            acp
              ? error.code === -32000
                ? 'Sign in with opencode auth login and reconnect.'
                : 'OpenCode failed during ' +
                  call.method +
                  '. Check the model, login and installed version.'
              : String(error.message ?? 'Codex request failed').slice(0, 600),
          ),
        )
      else call.resolve(result)
    } catch {
      fail(new Error('Invalid ' + label + ' protocol message. Check the installed CLI version.'))
    }
  })
  function request(method: string, params: object, timeout = 30000) {
    if (failure) return Promise.reject(failure)
    const id = ++nextId
    return new Promise<any>((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id)
        reject(new Error(label + ' timed out during ' + method + '.'))
      }, timeout)
      pending.set(id, {
        method,
        resolve(result) {
          clearTimeout(timer)
          resolve(result)
        },
        reject(error) {
          clearTimeout(timer)
          reject(error)
        },
      })
      send({ id, method, params })
    })
  }
  return {
    request,
    notify: (method: string, params: object) => {
      if (!failure) send({ method, params })
    },
    initialized: () => send({ method: 'initialized', params: {} }),
    listen(handler?: Handler, failed?: (error: Error) => void) {
      notify = handler
      onFailure = failed
      if (failure) failed?.(failure)
    },
    close() {
      fail(new Error('Session closed. Reconnect to start a new conversation.'))
      return exited
    },
  }
}
