import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { Camera, ImagePlus, Tag, TextCursorInput, X } from 'lucide-react'
import { useNavigate, useParams } from 'react-router-dom'
import { ActionButton, ResultState } from '../ui/InteractionControls'
import { IconButton } from '../ui/CompactControls'
import { categories, conditions, errorMessage, listingEditPolicy, listingFields, maxPhotos, meetupWarning, validatePhotos, type Listing } from './listing'
import { createListing, getListing, meetupLocations, safePhotoPaths, sellingNotice, updateListing } from './marketplaceApi'
import ListingPhoto from './ListingPhoto'
import { MarketplaceBack } from './ListingPresentation'
import useMarketplaceLoad from './useMarketplaceLoad'

type SelectedPhoto = { file: File; url: string }

function photoKey(file: File) {
  return JSON.stringify([file.name, file.size, file.type, file.lastModified])
}

function ListingForm({ userId, listing }: { userId: string; listing?: Listing }) {
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [uploaded, setUploaded] = useState(0)
  const [error, setError] = useState('')
  const [photoError, setPhotoError] = useState('')
  const [duplicatesSkipped, setDuplicatesSkipped] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<Record<string,string>>({})
  const [selected, setSelected] = useState<SelectedPhoto[]>([])
  const [retained,setRetained]=useState(()=>listing ? safePhotoPaths(listing.seller_id,listing.image_paths) : [])
  const [location,setLocation]=useState(listing?.meetup_location_id??(listing?.meetup_other?'other':''))
  const locations=useMarketplaceLoad(meetupLocations,'Could not load campus meetup locations.')
  const selling=useMarketplaceLoad(sellingNotice,'Could not check your selling status.')
  const submitting = useRef(false)
  const previewUrls = useRef(new Set<string>())
  useEffect(() => {
    const urls = previewUrls.current
    return () => {
      urls.forEach(url => URL.revokeObjectURL(url))
      urls.clear()
    }
  }, [])

  function addPhotos(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.currentTarget.files ?? [])
    event.currentTarget.value = ''
    if (files.length === 0) return

    const seen = new Set(selected.map(photo => photoKey(photo.file)))
    const additions = files.filter(file => {
      const key = photoKey(file)
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    const remaining = maxPhotos - selected.length - retained.length
    setDuplicatesSkipped(false)
    if (additions.length > remaining) {
      setPhotoError(remaining === 0
        ? `You’ve reached the ${maxPhotos}-photo limit. Remove a photo before adding another.`
        : `You can add ${remaining} more ${remaining === 1 ? 'photo' : 'photos'} (maximum ${maxPhotos}). Select fewer files or remove photos first.`)
      return
    }

    try {
      validatePhotos(additions)
    } catch (failure) {
      setPhotoError(errorMessage(failure, 'Choose valid photos.'))
      return
    }

    setPhotoError('')
    setDuplicatesSkipped(additions.length < files.length)
    if (!additions.length) return
    const previews = additions.map(file => {
      const url = URL.createObjectURL(file)
      previewUrls.current.add(url)
      return { file, url }
    })
    setSelected([...selected, ...previews])
    setDirty(true)
  }

  function removePhoto(photo: SelectedPhoto) {
    URL.revokeObjectURL(photo.url)
    previewUrls.current.delete(photo.url)
    setSelected(selected.filter(item => item.url !== photo.url))
    setPhotoError('')
    setDuplicatesSkipped(false)
    setDirty(true)
  }
  useEffect(() => {
    if (!dirty && !busy) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload',warn)
    return () => window.removeEventListener('beforeunload',warn)
  }, [dirty,busy])
  const fieldError = (name: string) => fieldErrors[name] ? <small id={`listing-error-${name}`} className="auth-error">{fieldErrors[name]}</small> : null
  const editPolicy = listing ? listingEditPolicy(listing) : null
  const meetupOnly = editPolicy?.mode === 'meetup'
  const unavailableLocation = Boolean(location && location !== 'other' && locations?.data &&
    !locations.data.some(row => row.id === location))

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting.current) return
    if (!listing && selling?.data?.restricted) { setError('Selling is restricted for this account.'); return }
    if (unavailableLocation) { setError('Choose a currently approved campus meetup location.'); return }
    const form = new FormData(event.currentTarget)
    const files = selected.map(photo => photo.file)
    submitting.current = true
    setError('')
    setPhotoError('')
    setDuplicatesSkipped(false)
    setUploaded(0)
    setBusy(true)
    try {
      const meetup = {meetup_location_id:location==='other'?null:location,
        meetup_other:location==='other'?String(form.get('meetup_other')??'').trim():null,
        meetup_instructions:String(form.get('meetup_instructions')??'').trim()||null,
        meetup_acknowledged:form.has('meetup_acknowledged'),meetup_custom_declared:location==='other' && form.has('meetup_custom_declared')}
      validatePhotos(files)
      if (listing) {
        const fields = meetupOnly ? meetup : { ...listingFields(form), ...meetup }
        await updateListing(userId,listing,fields,files.length || retained.length!==safePhotoPaths(listing.seller_id,listing.image_paths).length ?
          {retained,files,onUpload:setUploaded} : undefined)
      } else {
        await createListing(userId, { ...listingFields(form), ...meetup }, files, setUploaded)
      }
      navigate('/marketplace/mine', {
        state: { notice: meetupOnly ? 'Campus meetup updated. The listing remains unavailable.' : listing ? 'Listing updated.' : 'Listing published.' },
        replace: true,
      })
    } catch (failure) {
      setError(errorMessage(failure, 'Could not save the listing. Please try again.'))
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }

  const uploadPending = selected.length > 0 && uploaded < selected.length
  const savingMessage = uploadPending ? `Uploading photos · ${uploaded} of ${selected.length}` :
    listing ? 'Saving changes…' : 'Publishing listing…'

  function cancel() {
    if (!dirty || window.confirm('Discard your unsaved listing changes?')) navigate('/marketplace/mine')
  }

  return (
    <section className="listing-form-panel">
      <header className="listing-editor-heading">
        <h1>{meetupOnly ? 'Update campus meetup' : listing ? 'Edit listing' : 'Create a listing'}</h1>
        <button className="listing-back" type="button" disabled={busy} onClick={cancel}>Back to My Listings</button>
      </header>
      {!listing && selling?.data?.restricted && <ResultState kind="error">Selling is restricted{selling.data.expires_at ? ` until ${new Date(selling.data.expires_at).toLocaleString('en-MY')}` : ''}. {selling.data.reason}</ResultState>}
      {meetupOnly && <p className="listing-field-note">{editPolicy.explanation}</p>}
      <form className="listing-form" aria-busy={busy} onSubmit={submit} onChangeCapture={event => {
        if (!(event.target instanceof HTMLInputElement && event.target.type === 'file')) setDirty(true)
      }}
        onInvalidCapture={event => { const field = event.target as HTMLInputElement; setFieldErrors(current => ({ ...current, [field.name]: field.validationMessage })) }}
        onInput={event => { const field = event.target as HTMLInputElement; setFieldErrors(current => ({ ...current, [field.name]: '' })) }}>
        {!meetupOnly && <fieldset className="listing-editor-section" disabled={busy}>
          <legend><Camera size={18} aria-hidden="true" />Product photos</legend>
          {listing && retained.length>0 && <div className="listing-preview-grid" aria-label="Photos to keep">
            {retained.map((path, index) => <figure key={path}>
              <ListingPhoto path={path} alt={listing.title + ', photo ' + (index + 1)} />
              <IconButton label={'Remove saved photo '+(index+1)} onClick={()=>{setRetained(prior=>prior.filter(value=>value!==path));setDirty(true);setPhotoError('')}}><X size={16} aria-hidden="true"/></IconButton>
              {index === 0 && <figcaption>Cover photo</figcaption>}
            </figure>)}
          </div>}
          {(
            <div className="listing-photo-field">
              <span className="listing-upload-icon"><ImagePlus size={23} aria-hidden="true" /></span>
              <div className="listing-photo-upload">
                <div className="listing-photo-picker">
                  <label htmlFor="listing-photos">{selected.length ? 'Add more photos' : 'Choose photos'}</label>
                  <input name="photos" id="listing-photos" type="file" accept="image/jpeg,image/png,image/webp" multiple
                    aria-invalid={Boolean(photoError)} aria-describedby={photoError ? 'photo-help listing-photo-error' : 'photo-help'}
                    onChange={addPhotos} />
                </div>
                <small id="photo-help">Choose up to {maxPhotos} JPEG, PNG, or WebP photos, 5 MB each. You can add photos in several selections. The first photo is the cover.</small>
              </div>
            </div>
          )}
          {photoError && <p id="listing-photo-error" className="marketplace-error" role="alert">{photoError}</p>}
          <p className="listing-field-note" role="status">
            {selected.length+retained.length}/{maxPhotos} photos selected.{duplicatesSkipped && ' Duplicate photos were skipped.'}
          </p>
          {selected.length > 0 && <div className="listing-preview-grid" aria-label="Selected photos">
            {selected.map((photo, index) => <figure key={photo.url}>
              <img src={photo.url} alt={`Selected photo ${index + 1}`} />
              <IconButton label={'Remove ' + photo.file.name} onClick={() => removePhoto(photo)}><X size={16} aria-hidden="true" /></IconButton>
              <figcaption>{index === 0 && retained.length===0 && 'Cover · '}{photo.file.name}</figcaption>
            </figure>)}
          </div>}
        </fieldset>}
        <fieldset className="listing-editor-section listing-editor-grid" disabled={busy}>
          <legend>Meetup &amp; Payment</legend>
          <label>Campus meetup location<select required value={unavailableLocation ? '' : location} onChange={event=>setLocation(event.target.value)}>
            <option value="">Choose a location</option>
            {locations?.data?.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}
            <option value="other">Other public on-campus location</option>
          </select></label>
          {unavailableLocation && <p role="status">The previous meetup location is no longer approved. Choose a new location.</p>}
          {locations?.error && <p role="status">{locations.error}</p>}
          {location==='other' && <label>Public campus location<input name="meetup_other" required minLength={3} maxLength={160} defaultValue={listing?.meetup_other??''}/></label>}
          {location==='other' && <label className="listing-checkbox"><input name="meetup_custom_declared" type="checkbox" required defaultChecked={listing?.meetup_custom_declared}/> I confirm this is a public location physically on Taylor’s University campus.</label>}
          <label>Meetup instructions (optional)<textarea name="meetup_instructions" maxLength={500} defaultValue={listing?.meetup_instructions??''}/></label>
          <p>{meetupWarning}</p>
          <label className="listing-checkbox"><input name="meetup_acknowledged" type="checkbox" required defaultChecked={listing?.meetup_policy_version === 2 && listing.meetup_acknowledged}/> I acknowledge the transaction safety guidelines.</label>
        </fieldset>
        {!meetupOnly && <fieldset className="listing-editor-section listing-editor-grid" disabled={busy}>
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
        </fieldset>}
        {!meetupOnly && <fieldset className="listing-editor-section listing-editor-pricing" disabled={busy}>
          <legend><Tag size={18} aria-hidden="true" />Pricing</legend>
          <label>Price (RM)
            <input name="price" aria-invalid={!!fieldErrors.price} aria-describedby={fieldErrors.price ? 'listing-error-price' : undefined} type="number" defaultValue={listing?.price} required min="0" max="99999999.99" step="0.01" />{fieldError('price')}
          </label>
          <label className="listing-checkbox">
            <input type="checkbox" name="negotiable" defaultChecked={listing?.is_negotiable} /> Price is negotiable
          </label>
        </fieldset>}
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
  const policy = listingEditPolicy(result.data)
  if (policy.mode === 'read') return <><MarketplaceBack mine /><ResultState className="marketplace-state" kind="empty">{policy.explanation}</ResultState></>

  return <ListingForm key={listingId} userId={userId} listing={result.data} />
}
