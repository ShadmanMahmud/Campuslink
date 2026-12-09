import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Camera, ImagePlus, Tag, TextCursorInput, X } from 'lucide-react'
import { useNavigate, useParams } from 'react-router-dom'
import { ActionButton, ResultState } from '../ui/InteractionControls'
import { IconButton } from '../ui/CompactControls'
import { categories, conditions, errorMessage, listingFields, validatePhotos, type Listing } from './listing'
import { createListing, getListing, safePhotoPaths, updateListing } from './marketplaceApi'
import ListingPhoto from './ListingPhoto'
import { MarketplaceBack } from './ListingPresentation'
import useMarketplaceLoad from './useMarketplaceLoad'

function ListingForm({ userId, listing }: { userId: string; listing?: Listing }) {
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [uploaded, setUploaded] = useState(0)
  const [error, setError] = useState('')
  const [photoError, setPhotoError] = useState('')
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
    setPhotoError('')
    setUploaded(0)
    setBusy(true)
    try {
      const fields = listingFields(form)
      validatePhotos(files)
      if (listing) {
        await updateListing(userId, listing.id, fields)
      } else {
        await createListing(userId, fields, files, setUploaded)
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

  const publishedPhotos = listing ? safePhotoPaths(listing.seller_id, listing.image_paths) : []
  const uploadPending = !listing && selected.length > 0 && uploaded < selected.length
  const savingMessage = uploadPending ? `Uploading photos · ${uploaded} of ${selected.length}` :
    listing ? 'Saving changes…' : 'Publishing listing…'

  function cancel() {
    if (!dirty || window.confirm('Discard your unsaved listing changes?')) navigate('/marketplace/mine')
  }

  return (
    <section className="listing-form-panel">
      <header className="listing-editor-heading">
        <h1>{listing ? 'Edit listing' : 'Create a listing'}</h1>
        <button className="listing-back" type="button" disabled={busy} onClick={cancel}>Back to My Listings</button>
      </header>
      <form className="listing-form" aria-busy={busy} onSubmit={submit} onChangeCapture={() => setDirty(true)}
        onInvalidCapture={event => { const field = event.target as HTMLInputElement; setFieldErrors(current => ({ ...current, [field.name]: field.validationMessage })) }}
        onInput={event => { const field = event.target as HTMLInputElement; setFieldErrors(current => ({ ...current, [field.name]: '' })) }}>
        <fieldset className="listing-editor-section" disabled={busy}>
          <legend><Camera size={18} aria-hidden="true" />Product photos</legend>
          {listing && <p className="listing-field-note">Published photos are read-only.</p>}
          {listing && (publishedPhotos.length ? <div className="listing-preview-grid" aria-label="Published photos">
            {publishedPhotos.map((path, index) => <figure key={path}>
              <ListingPhoto path={path} alt={listing.title + ', photo ' + (index + 1)} />
              {index === 0 && <figcaption>Cover photo</figcaption>}
            </figure>)}
          </div> : <p className="listing-field-note">No published photos.</p>)}
          {!listing && (
            <div className="listing-photo-field">
              <span className="listing-upload-icon"><ImagePlus size={23} aria-hidden="true" /></span>
              <div className="listing-photo-upload">
                <div className="listing-photo-picker">
                  <label htmlFor="listing-photos">{selected.length ? 'Replace selected photos' : 'Choose photos'}</label>
                  <input name="photos" id="listing-photos" type="file" accept="image/jpeg,image/png,image/webp" multiple
                    aria-invalid={Boolean(photoError)} aria-describedby={photoError ? 'photo-help listing-photo-error' : 'photo-help'}
                    onChange={event => {
                      const files = Array.from(event.currentTarget.files ?? [])
                      event.currentTarget.value = ''
                      if (!files.length) return
                      try {
                        validatePhotos(files)
                        setPhotoError('')
                        previewFiles(files)
                      } catch (failure) {
                        setPhotoError(errorMessage(failure, 'Choose valid photos.'))
                      }
                    }} />
                </div>
                <small id="photo-help">Up to 5 JPEG, PNG, or WebP files, 5 MB each. The first photo is the cover.</small>
              </div>
            </div>
          )}
          {photoError && <p id="listing-photo-error" className="marketplace-error" role="alert">{photoError}</p>}
          {!!previews.length && <>
            <p className="listing-field-note" role="status">{previews.length} of 5 photos selected.</p>
            <div className="listing-preview-grid" aria-label="Selected photos">{previews.map((image, index) => <figure key={image.url}>
              <img src={image.url} alt={`Selected photo ${index + 1}`} />
              <IconButton label={'Remove ' + image.name} onClick={() => {
                setDirty(true)
                setPhotoError('')
                previewFiles(selected.filter((_, i) => i !== index))
              }}><X size={16} aria-hidden="true" /></IconButton>
              <figcaption>{index === 0 && 'Cover · '}{image.name}</figcaption>
            </figure>)}</div>
          </>}
        </fieldset>
        <fieldset className="listing-editor-section listing-editor-grid" disabled={busy}>
          <legend><TextCursorInput size={18} aria-hidden="true" />Product information</legend>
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
        </fieldset>
        <fieldset className="listing-editor-section listing-editor-pricing" disabled={busy}>
          <legend><Tag size={18} aria-hidden="true" />Pricing</legend>
          <label>Price (RM)
            <input name="price" aria-invalid={!!fieldErrors.price} aria-describedby={fieldErrors.price ? 'listing-error-price' : undefined} type="number" defaultValue={listing?.price} required min="0" max="99999999.99" step="0.01" />{fieldError('price')}
          </label>
          <label className="listing-checkbox">
            <input type="checkbox" name="negotiable" defaultChecked={listing?.is_negotiable} /> Price is negotiable
          </label>
        </fieldset>
        {error && <p className="marketplace-error" role="alert">{error}</p>}
        <div className="listing-form-actions">
          <ActionButton type="submit" variant="primary" pending={busy} pendingLabel="Saving…">{listing ? 'Save changes' : 'Publish listing'}</ActionButton>
          <ActionButton disabled={busy} onClick={cancel}>Cancel</ActionButton>
        </div>
      </form>
      {busy && <div className="listing-save-progress" role="status">
        {savingMessage}
        {uploadPending && <progress value={uploaded} max={selected.length} aria-label="Photos uploaded" />}
      </div>}
    </section>
  )
}

export function NewListing({ userId }: { userId: string }) {
  return <ListingForm userId={userId} />
}

export function EditListing({ userId }: { userId: string }) {
  const { listingId = '' } = useParams()
  const [revision, setRevision] = useState(0)
  const load = useCallback((signal: AbortSignal) => getListing(listingId, signal, userId), [listingId, userId])
  const result = useMarketplaceLoad(load, 'Could not load the listing for editing.', revision)

  if (!result) return <><MarketplaceBack mine /><ResultState className="marketplace-state" kind="loading">Loading listing…</ResultState></>
  if (result.error) return <><MarketplaceBack mine /><ResultState className="marketplace-state" kind="error" retry={() => setRevision(value => value + 1)}>{result.error}</ResultState></>
  if (!result.data) return <><MarketplaceBack mine /><ResultState className="marketplace-state" kind="empty">This listing is unavailable.</ResultState></>

  return <ListingForm key={listingId} userId={userId} listing={result.data} />
}
