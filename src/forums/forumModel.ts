export type Module = { moduleCode: string; moduleName: string }
export type Draft = Module & { title: string; body: string }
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

export function threadOrder<Reply extends { id: string; parentId: string | null }>(question: { replies: Reply[] }) {
  const children = new Map<string | null, Reply[]>()
  const lookup = new Map(question.replies.map(reply => [reply.id, reply]))
  for (const reply of question.replies) {
    const parent = reply.parentId && lookup.has(reply.parentId) ? reply.parentId : null
    const siblings = children.get(parent) ?? []
    siblings.push(reply)
    children.set(parent, siblings)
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
