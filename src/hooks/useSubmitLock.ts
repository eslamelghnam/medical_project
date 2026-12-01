import { useCallback, useRef, useState } from 'react'

/** Prevents concurrent submissions even when two clicks happen in the same render tick. */
export function useSubmitLock() {
  const locked = useRef(false)
  const [submitting, setSubmitting] = useState(false)

  const runSubmit = useCallback(async (task: () => Promise<void>): Promise<void> => {
    if (locked.current) return
    locked.current = true
    setSubmitting(true)
    try {
      await task()
    } finally {
      locked.current = false
      setSubmitting(false)
    }
  }, [])

  return { submitting, runSubmit }
}
