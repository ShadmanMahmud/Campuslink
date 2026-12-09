// Mounted React regression tests. Supabase and Storage are mocked; no live calls.
import assert from 'node:assert/strict'
import { readFile, access } from 'node:fs/promises'
import path from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { Window } from 'happy-dom'
import { transformWithOxc } from 'vite'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
const require = createRequire(import.meta.url)
const window = new Window({ url: 'http://localhost' })
for (const name of ['window', 'document', 'HTMLElement', 'HTMLInputElement', 'Event', 'MouseEvent', 'FormData']) {
  Object.defineProperty(globalThis, name, { value: name === 'window' ? window : window[name], configurable: true })
}
let discard = false
window.confirm = () => discard
globalThis.IS_REACT_ACT_ENVIRONMENT = true
const intervals = new Map(); let intervalId = 0
window.setInterval = callback => { intervals.set(++intervalId, callback); return intervalId }
window.clearInterval = id => intervals.delete(id)
const createdUrls = []; const revokedUrls = []
const originalCreateUrl = URL.createObjectURL; const originalRevokeUrl = URL.revokeObjectURL
URL.createObjectURL = () => { const url = `blob:selection-${createdUrls.length}`; createdUrls.push(url); return url }
URL.revokeObjectURL = url => revokedUrls.push(url)
const png = name => new File([new Uint8Array([137,80,78,71,13,10,26,10])], name, { type: 'image/png' })
const jpeg = new File([new Uint8Array([255,216,255,1])], 'photo.jpg', { type: 'image/jpeg' })
const webp = new File(['RIFF0000WEBP'], 'photo.webp', { type: 'image/webp' })
const post = { post_id: 'post', club_id: 'club', title: 'Original title', body: 'Original body', visibility: 'public', version: 1, author_name: 'Student', created_at: '2026-11-24T00:00:00Z', like_count: 0, comment_count: 0, liked_by_me: false }
let pending = null; let releaseReads; let sequence = 0; let existing = []; let allowed = true
const saves = []; const uploads = []
let downloadFailure = null
globalThis.__selectionSupabase = {
  rpc(name, args) {
    const response = async single => {
      if (pending) await pending
      let data = []
      if (name === 'get_my_club_officer_permissions') data = { can_post: allowed, manage_members: false, manage_invitations: false }
      if (name === 'get_my_club_post_tools') data = true
      if (name === 'has_club_post_image_cleanup') data = false
      if (name === 'get_club_post') data = [{ ...post }]
      if (name === 'get_club_post_actions') data = [{ post_id: 'post', can_edit: allowed, can_delete: true, can_engage: true }]
      if (name === 'get_club_post_images') data = existing
      if (name === 'club_post_image_access') data = true
      if (name === 'reserve_club_post_image') data = [{ image_id: `new-${++sequence}`, path: `owner/new-${sequence}.png` }]
      if (name === 'create_club_post_with_images' || name === 'edit_club_post_with_images') { saves.push({ name, args }); data = 'post' }
      return { data: single ? data : data, error: null }
    }
    return { abortSignal() { return this }, single() { return response(true) }, then(resolve, reject) { return response(false).then(resolve, reject) } }
  },
  storage: { from() { return {
    async upload(imagePath, file) { uploads.push({ path: imagePath, file }); return { error: null } },
    async download() { return downloadFailure ? { data: null, error: downloadFailure } : { data: png('existing.png'), error: null } },
    async remove() { return { data: [], error: null } },
  } } },
}
const modules = new Map()
const dataUrl = code => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64')
async function compile(file) {
  file = path.resolve(file)
  if (file.endsWith(path.join('lib', 'supabase.ts'))) return dataUrl('export const supabase = globalThis.__selectionSupabase')
  if (modules.has(file)) return modules.get(file)
  let code = (await transformWithOxc(await readFile(file, 'utf8'), file, { jsx: { runtime: 'automatic' } })).code
  code = code.replace(/^import\s+["'][^"']+\.css["'];?\s*$/gm, '')
  const dependencies = [...code.matchAll(/from\s+["']([^"']+)["']/g)].map(match => match[1])
  for (const dependency of new Set(dependencies)) {
    let replacement
    if (dependency.startsWith('.')) {
      const resolved = path.resolve(path.dirname(file), dependency)
      let target
      for (const extension of ['', '.ts', '.tsx']) { try { await access(resolved + extension); target = resolved + extension; break } catch {} }
      if (!target) throw new Error(`Missing test module: ${resolved}`)
      replacement = await compile(target)
    } else replacement = pathToFileURL(require.resolve(dependency)).href
    code = code.replaceAll(JSON.stringify(dependency), JSON.stringify(replacement))
  }
  const result = dataUrl(code); modules.set(file, result); return result
}
const { PostsFeed, PostDetails } = await import(await compile('src/clubs/ClubPosts.tsx'))
const host = document.createElement('div'); document.body.append(host)
let root
async function settle() { await act(async () => { for (let i = 0; i < 12; i++) await Promise.resolve() }) }
async function mount(edit = false) {
  root = createRoot(host)
  await act(async () => root.render(React.createElement(MemoryRouter, { initialEntries: [edit ? { pathname: '/clubs/club/posts/post', state: { editPost: true } } : '/clubs/club/posts'] },
    React.createElement(Routes, null, React.createElement(Route, { path: edit ? '/clubs/:clubId/posts/:postId' : '/clubs/:clubId/posts', element: React.createElement(edit ? PostDetails : PostsFeed) })))))
  await settle()
}
const button = text => [...host.querySelectorAll('button')].find(item => (item.getAttribute('aria-label') ?? item.textContent) === text)
async function click(element) { assert.ok(element, 'Expected button'); await act(async () => element.click()); await settle() }
async function select(files) {
  const input = host.querySelector('input[type=file]'); assert.ok(input)
  Object.defineProperty(input, 'files', { value: files, configurable: true })
  await act(async () => input.dispatchEvent(new window.Event('change', { bubbles: true })))
  await settle()
}
async function beginRefresh() {
  pending = new Promise(resolve => { releaseReads = resolve })
  await act(async () => window.dispatchEvent(new window.Event('focus')))
}
async function finishRefresh() { await act(async () => { pending = null; releaseReads() }); await settle() }
try {
  await mount()
  await click(button('Create Post'))
  assert.ok(host.querySelector('.post-editor-panel'));assert.ok(!host.querySelector('.post-filters'));assert.equal(document.activeElement,host.querySelector('input[name=title]'))
  const form = host.querySelector('form.post-editor')
  assert.ok(form)
  // Native file pickers may return focus before delivering the change event.
  await beginRefresh()
  assert.equal(host.querySelector('form.post-editor'), form, 'Focus refresh must not unmount Create editor')
  await select([png('first.png'), jpeg, webp])
  assert.match(form.textContent, /3 of 5 images selected/)
  assert.match(form.textContent, /first.png/)
  assert.equal(form.querySelectorAll('img').length, 3)
  assert.ok(form.querySelector('img').src.startsWith('blob:'))
  await finishRefresh()
  assert.equal(host.querySelector('form.post-editor'), form)
  assert.match(form.textContent, /3 of 5 images selected/)
  await click(form.querySelector('[aria-label="Remove first.png"]'))
  assert.match(form.textContent, /2 of 5 images selected/)
  await select([png('first.png')])
  assert.match(form.textContent, /3 of 5 images selected/)
  await select([new File(['bad'], 'invalid.png', { type: 'image/png' })])
  assert.match(form.querySelector('[role=alert]').textContent, /does not match/)
  assert.match(form.textContent, /3 of 5 images selected/)
  await select([png('fourth.png'), png('fifth.png'), png('sixth.png')])
  assert.match(form.querySelector('[role=alert]').textContent, /at most five/)
  assert.match(form.textContent, /3 of 5 images selected/)
  // Same-parent rerenders and periodic access refreshes must preserve the draft.
  await act(async () => { for (const callback of intervals.values()) callback() })
  await settle()
  assert.equal(host.querySelector('form.post-editor'), form)
  assert.match(form.textContent, /3 of 5 images selected/)
  form.querySelector('[name=title]').value = 'New post'
  form.querySelector('[name=body]').value = 'Post with selected pictures'
  await act(async () => form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })))
  await settle()
  assert.equal(saves[0].name, 'create_club_post_with_images')
  assert.equal(saves[0].args.p_image_ids.length, 3)
  assert.deepEqual(uploads.slice(0,3).map(item => item.file.name), ['photo.jpg', 'photo.webp', 'first.png'])
  await click(button('Create Post'))
  assert.match(host.querySelector('form.post-editor').textContent, /0 of 5 images selected/)
  await select([png('discard-on-cancel.png')])
  const beforeLeave = new window.Event('beforeunload', { cancelable: true })
  window.dispatchEvent(beforeLeave); assert.equal(beforeLeave.defaultPrevented,true)
  const leaving = document.createElement('a');leaving.href='/another-page';document.body.append(leaving)
  const navClick = new window.MouseEvent('click',{bubbles:true,cancelable:true,button:0});leaving.dispatchEvent(navClick);assert.equal(navClick.defaultPrevented,true);leaving.remove()
  await click(button('Cancel'))
  assert.ok(host.querySelector('form.post-editor').textContent.includes('discard-on-cancel.png'),'Declining cancellation preserves the draft')
  discard = true
  await click(button('Cancel'))
  assert.equal(host.querySelector('form.post-editor'), null)
  discard = false
  await click(button('Create Post'))
  assert.match(host.querySelector('form.post-editor').textContent, /0 of 5 images selected/)
  assert.ok(!host.querySelector('form.post-editor').textContent.includes('discard-on-cancel.png'))
  await act(async () => root.unmount())

  existing = [{ image_id: 'existing', post_id: 'post', path: 'owner/existing.png' }]
  await mount(true)
  const editForm = host.querySelector('form.post-editor')
  assert.ok(editForm)
  assert.match(editForm.textContent, /1 of 5 images selected/)
  await select([png('edit-selected.png')])
  assert.match(editForm.textContent, /2 of 5 images selected/)
  await click([...editForm.querySelectorAll('button')].find(item => item.textContent === 'Remove image' && !item.hasAttribute('aria-label')))
  assert.match(editForm.textContent, /1 of 5 images selected/)
  await beginRefresh()
  assert.equal(host.querySelector('form.post-editor'), editForm, 'Focus refresh must not unmount Edit editor')
  post.version = 2
  post.title = 'Server changed title'
  await finishRefresh()
  assert.equal(host.querySelector('form.post-editor'), editForm)
  assert.equal(editForm.querySelector('[name=title]').value, 'Original title')
  assert.match(editForm.textContent, /1 of 5 images selected/)
  await act(async () => editForm.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })))
  await settle()
  const editSave = saves.find(item => item.name === 'edit_club_post_with_images')
  assert.equal(editSave.args.p_expected_version, 1, 'Keep original version so concurrent edits are detected by Supabase')
  assert.ok(!editSave.args.p_image_ids.includes('existing'), 'Removed existing attachments must not be restored by background refresh')
  assert.equal(editSave.args.p_image_ids.length, 1)
  await act(async () => root.unmount())
  assert.ok(revokedUrls.length >= 4, 'Removed/closed previews must revoke object URLs')
  const { PrivatePostImage } = await import(await compile('src/clubs/PostImages.tsx'))
  root = createRoot(host)
  downloadFailure = { statusCode: 404, message: 'Internal object path details' }
  const urlsBeforeFailure = createdUrls.length
  await act(async () => root.render(React.createElement(React.StrictMode, null,
    React.createElement(PrivatePostImage, { path: 'owner/existing.png', alt: 'Attachment' }))))
  await settle()
  assert.match(host.textContent, /Storage response 404; post access confirmed/)
  assert.equal(createdUrls.length, urlsBeforeFailure, 'Failed downloads must not create object URLs')
  downloadFailure = null
  await act(async () => window.dispatchEvent(new window.Event('focus')))
  await settle()
  const recoveredUrl = host.querySelector('img').src
  assert.ok(recoveredUrl.startsWith('blob:'))
  downloadFailure = { statusCode: 404 }
  await act(async () => window.dispatchEvent(new window.Event('focus')))
  await settle()
  assert.equal(host.querySelector('img'), null)
  assert.ok(revokedUrls.includes(recoveredUrl), 'Access recheck failures must revoke previous image URLs')
  console.log('PASS StrictMode image download failure, safe diagnostics, recovery and URL revocation after access failure')
  console.log('PASS mounted Create/Edit image selection, previews, filenames, counts, multiple selection/removal, validation, focus/timer persistence, upload payloads, cancellation, draft version and URL cleanup')
} finally {
  if (root) await act(async () => root.unmount())
  await window.happyDOM.close()
  URL.createObjectURL = originalCreateUrl; URL.revokeObjectURL = originalRevokeUrl
}
