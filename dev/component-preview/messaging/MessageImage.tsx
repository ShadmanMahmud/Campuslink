import { useEffect, useState } from 'react'
import { photos } from '../marketplaceFixture'
import type { ImageKey } from './model'
import { imageLabel } from './presentationData'

const notes = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 230"><rect width="400" height="230" fill="#c6d4df"/><rect x="94" y="24" width="212" height="183" rx="8" fill="#f8f5ea"/><path stroke="#427196" stroke-width="8" d="M119 62h160"/><path stroke="#aab9be" stroke-width="4" d="M120 91h149m-149 21h138m-138 21h149m-149 21h105m-105 21h135"/><path stroke="#d3a169" stroke-width="10" d="m310 184 38-83"/></svg>')
export function MessageImage({ image, decorative = false }: { image: ImageKey; decorative?: boolean }) {
  const [photo, setPhoto] = useState<{ image: ImageKey; url: string }>()
  useEffect(() => {
    if (image === 'study-notes') return
    let disposed = false, url = ''
    void photos.download('synthetic/' + image + '.png').then(result => {
      if (disposed || !result.data) return
      url = URL.createObjectURL(result.data)
      setPhoto({ image, url })
    })
    return () => { disposed = true; if (url) URL.revokeObjectURL(url) }
  }, [image])
  const src = image === 'study-notes' ? notes : photo?.image === image ? photo.url : undefined
  return src ? <img className="msg-image" src={src} alt={decorative ? '' : imageLabel(image)} /> :
    <span className="msg-image-placeholder" aria-hidden="true" />
}
