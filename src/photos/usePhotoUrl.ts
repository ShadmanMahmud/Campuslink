import { useEffect, useState } from 'react'

export default function usePhotoUrl(blob: Blob | undefined) {
  const [stored, setStored] = useState<{ source: Blob; url: string }>()
  useEffect(() => {
    if (!blob) return
    const url = URL.createObjectURL(blob)
    let current = true
    queueMicrotask(() => { if (current) setStored({ source: blob, url }) })
    return () => { current = false; URL.revokeObjectURL(url) }
  }, [blob])
  return stored?.source === blob ? stored?.url : undefined
}
