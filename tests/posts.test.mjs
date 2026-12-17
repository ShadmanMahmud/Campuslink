import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { transformWithOxc } from 'vite'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
const require = createRequire(import.meta.url)
const url = code => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64')
const calls = []
let response = { data: [], error: null }
globalThis.__postTestClient = { rpc(name, args) {
  calls.push({ name, args })
  return { abortSignal(signal) { assert.ok(signal instanceof AbortSignal); return Promise.resolve(response) }, then(resolve, reject) { return Promise.resolve(response).then(resolve, reject) } }
} }
const apiSource = (await readFile('src/clubs/postsApi.ts', 'utf8')).replace("import { supabase } from '../lib/supabase'", 'const supabase = globalThis.__postTestClient')
const apiUrl = url((await transformWithOxc(apiSource, 'postsApi.ts')).code)
const api = await import(apiUrl)
const signal = new AbortController().signal
await api.loadPosts(undefined, 2, signal)
assert.deepEqual(calls.pop(), { name: 'get_public_club_posts', args: { p_limit: 11, p_offset: 20 } })
await api.loadPosts('club-internal', 0, signal)
assert.deepEqual(calls.pop(), { name: 'search_club_posts_feed', args: { p_club_id: 'club-internal', p_search: '', p_oldest_first: false, p_author_id: null, p_limit: 11, p_offset: 0 } })
await api.loadPosts('club-internal', 3, signal, { search: '  SCIENCE ', oldest: true, author: 'author-internal' })
assert.deepEqual(calls.pop(), { name: 'search_club_posts_feed', args: { p_club_id: 'club-internal', p_search: 'SCIENCE', p_oldest_first: true, p_author_id: 'author-internal', p_limit: 11, p_offset: 30 } })
// Directory search stays inside the existing authenticated, active-club query.
const directoryCalls = []
globalThis.__postTestClient.from = name => {
  directoryCalls.push(['from', name])
  const chain = {}
  for (const method of ['select', 'eq', 'ilike', 'order', 'range']) chain[method] = (...args) => { directoryCalls.push([method, ...args]); return chain }
  chain.abortSignal = () => Promise.resolve({ data: [], error: null })
  return chain
}
const directorySource = (await readFile('src/clubs/clubsApi.ts', 'utf8')).replace("import { supabase } from '../lib/supabase'", 'const supabase = globalThis.__postTestClient')
const directoryApi = await import(url((await transformWithOxc(directorySource, 'clubsApi.ts')).code))
await directoryApi.getActiveClubs(2, signal, '  Sci%_ence  ')
assert.ok(directoryCalls.some(call => JSON.stringify(call) === JSON.stringify(['eq', 'status', 'active'])))
assert.ok(directoryCalls.some(call => JSON.stringify(call) === JSON.stringify(['ilike', 'name', '%Sci\\%\\_ence%'])))
assert.ok(directoryCalls.some(call => JSON.stringify(call) === JSON.stringify(['range', 40, 60])))
assert.ok(directoryCalls.findIndex(call => call[0] === 'ilike') < directoryCalls.findIndex(call => call[0] === 'range'))
response = { data: null, error: { code: '42501', message: 'Private internal error' } }
await assert.rejects(api.rpc('like_club_post', { p_post_id: 'internal' }), { code: '42501' })
assert.ok(!api.postError(response.error).includes('Private internal error'))
assert.match(api.postError({ code: 'PT409' }), /Reload/)
assert.match(api.postError({ code: 'PT422' }), /broader audience/)
assert.deepEqual(api.authoredPostLabels({ title: null, visibility: null }), { title: 'Your previous club post', visibility: 'Audience unavailable' })
assert.deepEqual(api.authoredPostLabels({ title: '  ', visibility: null }), { title: 'Your previous club post', visibility: 'Audience unavailable' })
assert.deepEqual(api.authoredPostLabels({ title: 'Readable title', visibility: 'officers' }), { title: 'Readable title', visibility: 'Officer-only' })
let card = (await transformWithOxc(await readFile('src/clubs/PostCard.tsx', 'utf8'), 'PostCard.tsx', { jsx: { runtime: 'automatic' } })).code
const linksUrl = url((await transformWithOxc(await readFile('src/clubs/postLinks.ts', 'utf8'), 'postLinks.ts')).code)
let richCode = (await transformWithOxc(await readFile('src/clubs/RichPostText.tsx', 'utf8'), 'RichPostText.tsx', { jsx: { runtime: 'automatic' } })).code
richCode = richCode.replaceAll('"./postLinks"', JSON.stringify(linksUrl)).replaceAll('"react/jsx-runtime"', JSON.stringify(pathToFileURL(require.resolve('react/jsx-runtime')).href))
const richUrl = url(richCode)
card = card.replaceAll('"./PostOptions"',JSON.stringify(url('export default function PostOptions(){return null}'))).replaceAll('"./postImagesApi"',JSON.stringify(url('export async function deletePostWithImages(){}'))).replaceAll('"./usePostRefresh"',JSON.stringify(url('export function notifyAnnouncementModeration(){}')))
card = card.replaceAll('"./AnnouncementInteractions"',JSON.stringify(url('export default function Interactions(){return null}')))
card = card.replaceAll('"./RichPostText"', JSON.stringify(richUrl)).replaceAll('"./PostImages"', JSON.stringify(url('export default function PostImages(){ return null }')))
card = card.replaceAll('"./postsApi"', JSON.stringify(apiUrl)).replaceAll("'./postsApi'", JSON.stringify(apiUrl))
const visuals = await transformWithOxc(await readFile('src/ui/VisualMedia.tsx', 'utf8'), 'VisualMedia.tsx', { jsx: { runtime: 'automatic' } })
let visualCode = visuals.code.replace(/^import ["']\.\/editorial\.css["'];?$/m, '')
for (const dependency of ['react/jsx-runtime', 'lucide-react', 'react']) {
  visualCode = visualCode.replaceAll(JSON.stringify(dependency), JSON.stringify(pathToFileURL(require.resolve(dependency)).href))
}
const avatarStub = `export { VisualAvatar as ClubPostPeerAvatar } from ${JSON.stringify(url(visualCode))}`
card = card.replaceAll('"../photos/PeerAvatar"', JSON.stringify(url(avatarStub)))
for (const dependency of ['react/jsx-runtime', 'react-router-dom', 'lucide-react', 'react']) {
  card = card.replaceAll(JSON.stringify(dependency), JSON.stringify(pathToFileURL(require.resolve(dependency)).href))
}
const { default: PostCard } = await import(url(card))
const post = { post_id: 'post-internal', club_id: 'club-internal', club_name: 'Science Club', author_name: '', title: 'Announcement', body: '<script>private markup</script>', visibility: 'club', created_at: '2026-11-20T00:00:00Z', is_edited: true, like_count: 2, comment_count: 3 }
const html = renderToStaticMarkup(React.createElement(MemoryRouter, null, React.createElement(PostCard, { post, showClub: true })))
assert.match(html, /Science Club/)
assert.match(html, /Name unavailable/)
assert.match(html, /Club-only/)
assert.match(html, /Edited/)
assert.match(html, /2 likes/)
assert.match(html, /3 comments/)
assert.ok(!html.includes('<script>'))
assert.match(html, /&lt;script&gt;/)
assert.match(html, /clubs\/club-internal\/posts\/post-internal/)
const studentHtml = renderToStaticMarkup(React.createElement(MemoryRouter, null, React.createElement(PostCard, { post, student: true })))
assert.match(studentHtml, /student-club-post/)
assert.match(studentHtml, /<time datetime="2026-11-20T00:00:00Z"/i)
assert.match(studentHtml, /data-audience="club">Club-only/)
console.log('PASS posts API routing, pagination, error privacy, conflict messages and post-card rendering')
// Authored-post buttons use explicit server permissions; deletion stays available.
const {frontendLoader}=await import('./helpers/frontendLoader.mjs')
const {default:AuthoredPostActions}=await import(await frontendLoader()('src/clubs/AuthoredPostActions.tsx'))
const renderActions = (canEdit, busy = false) => renderToStaticMarkup(React.createElement(MemoryRouter, null,
  React.createElement(AuthoredPostActions, { clubId: 'club', postId: 'post', canEdit, busy, remove() {} })))
const editableActions = renderActions(true)
assert.ok(editableActions.indexOf('Edit Post') < editableActions.indexOf('Delete Post'))
assert.ok(editableActions.includes('aria-label="More options"'))
assert.ok(!renderActions(false).includes('Edit Post'))
assert.ok(renderActions(false).includes('Delete Post'))
assert.ok(renderActions(true, true).includes('Edit Post'))
assert.match(renderActions(false, true), /disabled/)
console.log('PASS authored-post edit/delete visibility, ordering, destination and busy state')
const { linkParts } = await import(linksUrl)
assert.deepEqual(linkParts('https://forms.google.com,')[0], { text: 'https://forms.google.com', href: 'https://forms.google.com/' })
assert.ok(linkParts('javascript:alert(1) data:text/html,test').every(part => !part.href))
assert.ok(linkParts('https://user:password@example.com').every(part => !part.href))
assert.equal(linkParts('See https://drive.google.com\nNext line').map(part => part.text).join(''), 'See https://drive.google.com\nNext line')
const { default: RichText } = await import(richUrl)
const richHtml = renderToStaticMarkup(React.createElement(RichText, { text: 'Visit https://taylors.edu.my\n<script>bad</script> javascript:alert(1)' }))
assert.match(richHtml, /target="_blank"/)
assert.match(richHtml, /rel="noopener noreferrer"/)
assert.ok(!richHtml.includes('href="javascript:'))
assert.match(richHtml, /&lt;script&gt;/)
let imagesApiCode = (await transformWithOxc((await readFile('src/clubs/postImagesApi.ts', 'utf8')).replace("import { supabase } from '../lib/supabase'", 'const supabase = globalThis.__postTestClient'), 'postImagesApi.ts')).code
const protectedFilesSource = (await readFile('src/lib/protectedFiles.ts', 'utf8'))
  .replace("import { supabase } from './supabase'", 'const supabase = globalThis.__postTestClient')
const protectedFiles = url((await transformWithOxc(protectedFilesSource, 'protectedFiles.ts')).code)
imagesApiCode = imagesApiCode.replaceAll('"./postsApi"', JSON.stringify(apiUrl))
  .replaceAll('"../lib/protectedFiles"', JSON.stringify(protectedFiles))
const imageApi = await import(url(imagesApiCode))
const png = new File([new Uint8Array([137,80,78,71,13,10,26,10])], 'image.png', { type: 'image/png' })
let downloadResult = { data: png, error: null }
globalThis.__postTestClient.storage = { from(name) {
  assert.equal(name, 'club-post-images')
  return { async download(imagePath, options, parameters) {
    assert.equal(imagePath, 'owner/existing.png'); assert.equal(options, undefined)
    assert.equal(parameters.signal, signal); assert.equal(parameters.cache, 'no-store')
    return downloadResult
  } }
} }
assert.equal(await imageApi.downloadPostImage('owner/existing.png', signal), png)
downloadResult = { data: new Blob(['png'], { type: 'image/png; charset=binary' }), error: null }
assert.ok(await imageApi.downloadPostImage('owner/existing.png', signal))
downloadResult = { data: null, error: { statusCode: 404, message: 'Do not expose this internal message' } }
response = { data: true, error: null }
await assert.rejects(imageApi.downloadPostImage('owner/existing.png', signal), /Storage response 404; post access confirmed/)
assert.equal(calls.at(-1).name, 'club_post_image_access')
response = { data: false, error: null }
await assert.rejects(imageApi.downloadPostImage('owner/existing.png', signal), { message: 'Image unavailable (Storage response 404)' })
downloadResult = { data: new Blob([], { type: 'image/png' }), error: null }
await assert.rejects(imageApi.downloadPostImage('owner/existing.png', signal), /empty download/)
downloadResult = { data: new Blob(['bad'], { type: 'text/html' }), error: null }
await assert.rejects(imageApi.downloadPostImage('owner/existing.png', signal), /unexpected content type/)
console.log('PASS exact private bucket/path, authenticated SDK download options, MIME checks and safe 404 diagnostics')
await imageApi.validatePostImages([png], 4)
await assert.rejects(imageApi.validatePostImages([png], 5), /five/)
await assert.rejects(imageApi.validatePostImages([new File(['fake'], 'bad.png', { type: 'image/png' })], 0), /does not match/)
await assert.rejects(imageApi.validatePostImages([new File(['svg'], 'bad.svg', { type: 'image/svg+xml' })], 0), /JPEG/)
await assert.rejects(imageApi.validatePostImages([new File([new Uint8Array(imageApi.maxImageBytes + 1)], 'big.png', { type: 'image/png' })], 0), /5 MB/)
console.log('PASS HTTP(S) link safety, escaping, line breaks, image count/type/signature/size validation')
// Upload/save/cleanup orchestration against mocked Supabase; no network calls.
const uploadCalls = []
const imageRpcCalls = []
let uploadFails = false
let cleanupWasRemoved = false
let removed = []
globalThis.__postTestClient.storage = { from(bucket) {
  assert.equal(bucket, 'club-post-images')
  return {
    async upload(path, file, options) { uploadCalls.push({ path, file, options }); return { error: uploadFails ? { code: 'UPLOAD_FAILED' } : null } },
    async remove(paths) { removed = paths; cleanupWasRemoved = true; return { data: paths.map(name => ({ name })), error: null } },
  }
} }
globalThis.__postTestClient.rpc = (name, args) => {
  imageRpcCalls.push({ name, args })
  const data = name === 'reserve_club_post_image' ? [{ image_id: 'reserved-image', path: 'owner/reserved.png' }]
    : name === 'get_my_club_image_cleanup' ? uploadFails && !cleanupWasRemoved ? [{ path: 'owner/reserved.png' }] : [] : null
  return Promise.resolve({ data, error: null })
}
await imageApi.savePostWithImages({ p_club_id: 'club' }, 'club', undefined, [png], [])
assert.equal(uploadCalls[0].options.upsert, false)
assert.equal(uploadCalls[0].options.cacheControl, '0')
assert.deepEqual(imageRpcCalls.find(call => call.name === 'create_club_post_with_images').args.p_image_ids, ['reserved-image'])
imageRpcCalls.length = 0
uploadFails = true
await assert.rejects(imageApi.savePostWithImages({}, 'club', undefined, [png], []), { code: 'UPLOAD_FAILED' })
assert.ok(imageRpcCalls.some(call => call.name === 'abandon_club_post_images'))
assert.ok(!imageRpcCalls.some(call => call.name === 'create_club_post_with_images'))
assert.deepEqual(removed, ['owner/reserved.png'])
uploadFails = false
imageRpcCalls.length = 0
await imageApi.savePostWithImages({ p_post_id: 'post', p_expected_version: 7 }, 'club', 'post', [], [{ image_id: 'retained-image', path: 'existing.png', post_id: 'post' }])
assert.deepEqual(imageRpcCalls.find(call => call.name === 'edit_club_post_with_images').args.p_image_ids, ['retained-image'])
assert.equal(imageRpcCalls.find(call => call.name === 'edit_club_post_with_images').args.p_expected_version, 7)
console.log('PASS staged upload, immutable paths, attachment save, edit retention, failed-upload abandonment and cleanup')
// Drain more than one batch and tolerate another client completing a deletion.
let cleanupQueue = Array.from({ length: 205 }, (_, index) => ({ path: `orphan/${index}.png` }))
let cleanupBatches = 0
globalThis.__postTestClient.rpc = (name) => Promise.resolve({ data: name === 'has_club_post_image_cleanup' ? cleanupQueue.length > 0 : cleanupQueue.slice(0, 100), error: null })
globalThis.__postTestClient.storage.from = () => ({ async remove(paths) {
  cleanupBatches++
  cleanupQueue = cleanupQueue.filter(item => !paths.includes(item.path))
  return { data: [], error: null } // Another caller may have already removed them.
} })
assert.equal(await imageApi.hasPostImageCleanup('club'), true)
await imageApi.cleanupPostImages('club')
assert.equal(cleanupBatches, 3)
assert.equal(await imageApi.hasPostImageCleanup('club'), false)
cleanupQueue = [{ path: 'cannot-delete.png' }]
globalThis.__postTestClient.storage.from = () => ({ async remove() { return { data: [], error: null } } })
await assert.rejects(imageApi.cleanupPostImages('club'), { code: 'IMAGE_CLEANUP' })
console.log('PASS multi-batch cleanup, independent retry discovery, concurrent deletion and no-progress detection')
