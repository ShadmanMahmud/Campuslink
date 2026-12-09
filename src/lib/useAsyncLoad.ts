import { useEffect, useState } from 'react'

export default function useAsyncLoad<T>(
  load: (signal: AbortSignal) => Promise<T>,
  message: string,
  revision = 0,
  delay = 0,
  formatError?: (error: unknown) => string,
  keepPrevious = false,
  retainOnError: boolean | ((error: unknown) => boolean) = keepPrevious,
) {
  const [result, setResult] = useState<{ source: typeof load; revision: number; data?: T; error?: string }>()

  useEffect(() => {
    const controller = new AbortController()
    function run() {
      // A validator can throw before it returns a promise. Contain that error
      // like an asynchronous failure instead of crashing the React effect.
      Promise.resolve().then(() => {
        if (controller.signal.aborted) throw new DOMException('Aborted', 'AbortError')
        return load(controller.signal)
      }).then(
        (data) => {
          if (!controller.signal.aborted) setResult({ source: load, revision, data })
        },
        (error: unknown) => {
          if (!controller.signal.aborted) setResult(previous => ({ source: load, revision,
            data: (typeof retainOnError === 'function' ? retainOnError(error) : retainOnError) && previous?.source === load ? previous.data : undefined,
            error: formatError?.(error) ?? message,
          }))
        },
      )
    }
    const timer = delay > 0 ? setTimeout(run, delay) : undefined
    if (timer === undefined) run()
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [load, message, revision, delay, formatError, keepPrevious, retainOnError])

  return result?.source === load && (result.revision === revision || keepPrevious) ? result : undefined
}
