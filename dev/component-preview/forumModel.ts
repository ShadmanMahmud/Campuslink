export type Author = { id: string; name: string; programme: string; role: 'student' | 'administrator' }
export type Module = { moduleCode: string; moduleName: string }
export type Draft = Module & { title: string; body: string }
export type Reply = { id: string; questionId: string; parentId: string | null; author: Author; date: string; body: string; editedAt?: string }
export type Archive = { administrator: Author; reason: string; date: string }
export type Question = Draft & { id: string; author: Author; date: string; replies: Reply[]; archive?: Archive; editedAt?: string }
export type ForumCommand =
  | { type: 'create'; id: string; draft: Draft }
  | { type: 'edit-question'; id: string; draft: Draft }
  | { type: 'post-reply'; id: string; parentId: string | null; replyId: string; body: string }
  | { type: 'edit-reply'; id: string; replyId: string; body: string }
  | { type: 'archive'; id: string; reason: string }

export const questionFields = {
  title: { label: 'Question title', max: 140, message: 'Enter a question title.' },
  body: { label: 'Question description', max: 4000, message: 'Describe your question.' },
  moduleCode: { label: 'Module code', max: 32, message: 'Enter a module code.' },
  moduleName: { label: 'Course / Module name', max: 120, message: 'Enter a course or module name.' },
} satisfies Record<keyof Draft, { label: string; max: number; message: string }>

export function normalizeModuleCode(code: string) { return code.trim().toUpperCase() }
export function normalizeDraft(draft: Draft): Draft {
  return { title: draft.title.trim(), body: draft.body.trim(), moduleCode: normalizeModuleCode(draft.moduleCode), moduleName: draft.moduleName.trim() }
}

export function updateForum(questions: Question[], actor: Author, command: ForumCommand, date: string): Question[] {
  function validDraft(input: Draft) {
    const draft = normalizeDraft(input)
    for (const key of Object.keys(questionFields) as (keyof Draft)[]) {
      if (!draft[key] || draft[key].length > questionFields[key].max) throw Error(questionFields[key].message)
    }
    return draft
  }

  if (command.type === 'create') {
    if (actor.role !== 'student' || questions.some(question => question.id === command.id)) throw Error('Question creation is unavailable.')
    return [{ ...validDraft(command.draft), id: command.id, date, author: actor, replies: [] }, ...questions]
  }

  const question = questions.find(item => item.id === command.id)
  if (!question) throw Error('Question unavailable.')
  if (question.archive) throw Error('This discussion is archived and read-only.')

  let next: Question
  if (command.type === 'archive') {
    const reason = command.reason.trim()
    if (actor.role !== 'administrator' || !reason || reason.length > 2000) throw Error('An administrator and archive reason are required.')
    next = { ...question, archive: { administrator: actor, reason, date } }
  } else {
    if (actor.role !== 'student') throw Error('Only students can contribute to a question.')
    if (command.type === 'edit-question') {
      if (question.author.id !== actor.id) throw Error('Only the author can edit this question.')
      next = { ...question, ...validDraft(command.draft), editedAt: date }
    } else {
      const body = command.body.trim()
      if (!body || body.length > 2000) throw Error('Enter a reply of up to 2,000 characters.')
      if (command.type === 'post-reply') {
        const { parentId, replyId } = command
        if (parentId !== null && !question.replies.some(reply => reply.id === parentId && reply.questionId === question.id)) throw Error('Parent reply unavailable.')
        if (questions.some(item => item.replies.some(reply => reply.id === replyId))) throw Error('Reply already exists.')
        next = { ...question, replies: [...question.replies, { id: replyId, questionId: question.id, parentId, author: actor, body, date }] }
      } else {
        const reply = question.replies.find(item => item.id === command.replyId && item.questionId === question.id)
        if (!reply || reply.author.id !== actor.id) throw Error('Only the author can edit this reply.')
        next = { ...question, replies: question.replies.map(item => item.id === reply.id ? { ...item, body, editedAt: date } : item) }
      }
    }
  }
  return questions.map(item => item.id === question.id ? next : item)
}

export function questionMatches(question: Question, query: string, code: string, name: string) {
  const term = query.trim().toLowerCase()
  return (!code || question.moduleCode === normalizeModuleCode(code)) &&
    (!name || question.moduleName.toLowerCase() === name.trim().toLowerCase()) &&
    [question.title, question.body, question.moduleCode, question.moduleName].some(value => value.toLowerCase().includes(term))
}

export function threadOrder(question: Question) {
  const children = new Map<string | null, Reply[]>()
  const lookup = new Map(question.replies.map(reply => [reply.id, reply]))
  for (const reply of question.replies) {
    const siblings = children.get(reply.parentId) ?? []
    siblings.push(reply)
    children.set(reply.parentId, siblings)
  }
  const stack = (children.get(null) ?? []).map(reply => ({ reply, depth: 0 })).reverse()
  const ordered: { reply: Reply; depth: number; parent?: Reply }[] = []
  while (stack.length) {
    const { reply, depth } = stack.pop()!
    ordered.push({ reply, depth, parent: reply.parentId === null ? undefined : lookup.get(reply.parentId) })
    const branch = children.get(reply.id) ?? []
    for (let index = branch.length - 1; index >= 0; index--) stack.push({ reply: branch[index], depth: depth + 1 })
  }
  return ordered
}
