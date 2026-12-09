import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { categories, conditions, errorMessage, listingFields, validatePhotos, type Listing } from './listing'
import { createListing, getListing, safePhotoPaths, updateListing } from './marketplaceApi'
import ListingPhoto from './ListingPhoto'
import useMarketplaceLoad from './useMarketplaceLoad'

function ListingForm({ userId, listing }: { userId: string; listing?: Listing }) {
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [dirty, setDirty] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<Record<string,string>>({})
  const [previews, setPreviews] = useState<{url:string;name:string}[]>([])
  const [selected,setSelected] = useState<File[]>([])
  const submitting = useRef(false)
  const previewUrls = useRef<string[]>([])
  useEffect(() => () => previewUrls.current.forEach(url => URL.revokeObjectURL(url)), [])
  function previewFiles(files: File[]) {
    previewUrls.current.forEach(url => URL.revokeObjectURL(url))
    setSelected(files)
    const images = files.map(file => ({url:URL.createObjectURL(file),name:file.name}))
    previewUrls.current = images.map(image => image.url)
    setPreviews(images)
  }
  useEffect(() => {
    if (!dirty && !busy) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload',warn)
    return () => window.removeEventListener('beforeunload',warn)
  }, [dirty,busy])
  const fieldError = (name: string) => fieldErrors[name] ? <small id={`listing-error-${name}`} className="auth-error">{fieldErrors[name]}</small> : null

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting.current) return
    const form = new FormData(event.currentTarget)
    const files = selected
    submitting.current = true
    setError('')
    setBusy(true)
    try {
      const fields = listingFields(form)
      validatePhotos(files)
      if (listing) {
        await updateListing(userId, listing.id, fields)
      } else {
        await createListing(userId, fields, files)
      }
      navigate('/marketplace/mine', {
        state: { notice: listing ? 'Listing updated.' : 'Listing published.' },
        replace: true,
      })
    } catch (failure) {
      setError(errorMessage(failure, 'Could not save the listing. Please try again.'))
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }

  return (
    <section className="auth-panel listing-form-panel">
      <h1>{listing ? 'Edit listing' : 'Create a listing'}</h1>
      <form className="auth-form listing-form" onSubmit={submit} onChangeCapture={() => setDirty(true)} onInvalidCapture={event => { const field=event.target as HTMLInputElement;setFieldErrors(current=>({...current,[field.name]:field.validationMessage})) }} onInput={event => { const field=event.target as HTMLInputElement;setFieldErrors(current=>({...current,[field.name]:''})) }}>
        <fieldset disabled={busy}>
          <h2>Product photos</h2>
          {listing && <div className="listing-preview-grid" aria-label="Published photos">
            {safePhotoPaths(listing.seller_id, listing.image_paths).map((path, index) => <figure key={path}>
              <ListingPhoto path={path} alt={listing.title + ', photo ' + (index + 1)} />
              {index === 0 && <figcaption>Cover photo</figcaption>}
            </figure>)}
          </div>}
          {!listing && (
            <label className="listing-photo-field">Product photos (optional)
              <input name="photos" type="file" accept="image/jpeg,image/png,image/webp" multiple aria-describedby="photo-help" onChange={event => { const files=Array.from(event.currentTarget.files ?? []);try { validatePhotos(files);setError('');previewFiles(files) } catch(failure) { setError(errorMessage(failure,'Choose valid photos.')) } }} />
              <small id="photo-help">Up to 5 JPEG, PNG, or WebP files, 5 MB per file.</small>
            </label>
          )}
          {!!previews.length && <div className="listing-preview-grid" aria-label="Selected photos">{previews.map((image,index)=><figure key={image.url}><img src={image.url} alt={`Selected photo ${index+1}`} /><figcaption>{index === 0 && "Cover · "}{image.name}</figcaption><button type="button" aria-label={"Remove " + image.name} onClick={() => { setDirty(true); previewFiles(selected.filter((_, i) => i !== index)) }}>Remove</button></figure>)}</div>}
          <h2>Product information</h2>
          <label>Title
            <input name="title" aria-invalid={!!fieldErrors.title} aria-describedby={fieldErrors.title ? 'listing-error-title' : undefined} defaultValue={listing?.title} required minLength={3} maxLength={120} />{fieldError('title')}
          </label>
          <label>Description
            <textarea name="description" aria-invalid={!!fieldErrors.description} aria-describedby={fieldErrors.description ? 'listing-error-description' : undefined} defaultValue={listing?.description} required minLength={10} maxLength={3000} rows={4} />{fieldError('description')}
          </label>
          <label>Category
            <select name="category" aria-invalid={!!fieldErrors.category} aria-describedby={fieldErrors.category ? 'listing-error-category' : undefined} required defaultValue={listing?.category ?? ''}>
              <option value="" disabled>Choose a category</option>
              {categories.map((category) => <option key={category}>{category}</option>)}
            </select>{fieldError('category')}
          </label>
          <label>Condition
            <select name="condition" aria-invalid={!!fieldErrors.condition} aria-describedby={fieldErrors.condition ? 'listing-error-condition' : undefined} required defaultValue={listing?.item_condition ?? ''}>
              <option value="" disabled>Choose a condition</option>
              {conditions.map((condition) => <option key={condition}>{condition}</option>)}
            </select>{fieldError('condition')}
          </label>
          <h2>Pricing</h2>
          <label>Price (RM)
            <input name="price" aria-invalid={!!fieldErrors.price} aria-describedby={fieldErrors.price ? 'listing-error-price' : undefined} type="number" defaultValue={listing?.price} required min="0" max="99999999.99" step="0.01" />{fieldError('price')}
          </label>
          <label className="listing-checkbox">
            <input type="checkbox" name="negotiable" defaultChecked={listing?.is_negotiable} /> Price is negotiable
          </label>
          {error && <p className="auth-error" role="alert">{error}</p>}
          <div className="listing-form-actions"><button className="auth-button" type="submit" disabled={busy}>
            {busy ? 'Saving…' : listing ? 'Save changes' : 'Publish listing'}
          </button><button type="button" className="marketplace-secondary" disabled={busy} onClick={() => { if(!dirty || window.confirm('Discard your unsaved listing changes?')) navigate('/marketplace/mine') }}>Cancel</button></div>
        </fieldset>
      </form>
    </section>
  )
}

export function NewListing({ userId }: { userId: string }) {
  return <ListingForm userId={userId} />
}

export function EditListing({ userId }: { userId: string }) {
  const { listingId = '' } = useParams()
  const load = useCallback((signal: AbortSignal) => getListing(listingId, signal, userId), [listingId, userId])
  const result = useMarketplaceLoad(load, 'Could not load the listing for editing.')

  if (!result) return <p role="status">Loading listing…</p>
  if (result.error) return <p role="alert" className="auth-error">{result.error}</p>
  if (!result.data) return <p>This listing is unavailable. <Link to="/marketplace/mine">Go to My Listings</Link></p>

  return <ListingForm key={listingId} userId={userId} listing={result.data} />
}
