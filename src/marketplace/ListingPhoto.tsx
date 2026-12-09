import { useEffect, useState } from 'react'
import { ImageIcon } from 'lucide-react'
import { photos } from './marketplaceApi'
import { imageExtensions } from './listing'

export default function ListingPhoto({ path, alt }: { path?: string; alt: string }) {
  const [url, setUrl] = useState('')
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!path) return
    const controller = new AbortController()
    let objectUrl: string | undefined

    async function loadPhoto(photoPath: string) {
      try {
        const { data, error } = await photos.download(photoPath, undefined, {
          signal: controller.signal,
          cache: 'no-store',
        })
        if (controller.signal.aborted) return
        if (error || !imageExtensions.has(data.type)) {
          setFailed(true)
          return
        }
        objectUrl = URL.createObjectURL(data)
        setUrl(objectUrl)
      } catch {
        if (!controller.signal.aborted) setFailed(true)
      }
    }

    void loadPhoto(path)
    return () => {
      controller.abort()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [path])

  return (
    <div className="listing-photo" data-loading={Boolean(path && !url && !failed) || undefined}>
      {url && !failed ? (
        <img src={url} alt={alt} onError={() => setFailed(true)} />
      ) : (
        <span className="listing-photo-fallback"><ImageIcon size={20} aria-hidden="true" />
          <span>{failed ? 'Photo unavailable' : path ? 'Loading photo…' : 'No photo'}</span></span>
      )}
    </div>
  )
}
