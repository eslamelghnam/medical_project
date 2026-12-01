import { useCallback, useEffect, useRef, useState } from 'react'

export type ResourceState<T> = {
  status: 'loading' | 'ready' | 'error'
  data: T | null
  error: string
}

type Snapshot<T> = { key: string; state: ResourceState<T> }

/**
 * Small loading/empty/error helper for API-backed platform views.
 * `refreshKey` must change whenever the loader inputs change; the loader itself
 * is kept in a ref so it does not retrigger requests on every render.
 */
export function usePlatformResource<T>(loader: () => Promise<T>, refreshKey: string, enabled = true) {
  const loaderRef = useRef(loader)
  const [revision, setRevision] = useState(0)
  const requestKey = `${refreshKey}:${revision}`
  const [snapshot, setSnapshot] = useState<Snapshot<T>>({
    key: '',
    state: { status: 'loading', data: null, error: '' },
  })

  const reload = useCallback(() => setRevision((value) => value + 1), [])

  useEffect(() => {
    loaderRef.current = loader
  }, [loader])

  useEffect(() => {
    if (!enabled) return
    let active = true
    loaderRef.current()
      .then((data) => {
        if (active) setSnapshot({ key: requestKey, state: { status: 'ready', data, error: '' } })
      })
      .catch((cause: unknown) => {
        if (active) {
          setSnapshot({
            key: requestKey,
            state: {
              status: 'error',
              data: null,
              error: cause instanceof Error ? cause.message : 'تعذر تحميل البيانات.',
            },
          })
        }
      })
    return () => {
      active = false
    }
  }, [requestKey, enabled])

  // Derive the visible state from the request key so stale data is never shown
  // while a new query is in flight, without setting state synchronously in an effect.
  const state: ResourceState<T> =
    snapshot.key === requestKey ? snapshot.state : { status: 'loading', data: null, error: '' }

  const setData = useCallback((updater: (current: T | null) => T | null) => {
    setSnapshot((current) => ({ ...current, state: { ...current.state, data: updater(current.state.data) } }))
  }, [])

  return { state, reload, setData }
}
