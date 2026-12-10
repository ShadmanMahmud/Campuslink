export const forumCategories = [
  { id: 'coursework', name: 'Coursework', tone: 'blue' },
  { id: 'research', name: 'Research', tone: 'sage' },
  { id: 'study-groups', name: 'Study groups', tone: 'amber' },
  { id: 'academic-skills', name: 'Academic skills', tone: 'neutral' },
] as const

export type DiscussionKind = 'Question' | 'Discussion'
export type Category = typeof forumCategories[number]['id']
export type Author = { name: string; programme: string }
export type Reply = {
  id: string; kind: 'Answer' | 'Comment'; author: Author; date: string; body: string
}
export type Discussion = {
  id: string; title: string; category: Category; kind: DiscussionKind
  author: Author; date: string; body: string; replies: Reply[]
}

export const forumStudent: Author = { name: 'Aisha Tan', programme: 'Computer Science' }
const maya: Author = { name: 'Maya Chen', programme: 'Data Science' }
const imran: Author = { name: 'Imran Aziz', programme: 'Business Analytics' }

export const forumDiscussions: Discussion[] = [
  {
    id: 'research-sample', title: 'How do you justify a small sample in a research proposal?',
    category: 'research', kind: 'Question', author: maya, date: '2026-12-09T01:30:00Z',
    body: "I’m drafting a proposal for a qualitative methods class and can only interview six participants. How would you explain that choice in the methodology section?\n\nI’m especially interested in how to be transparent about what a small sample can tell us.",
    replies: [
      { id: 'sample-answer', kind: 'Answer', author: imran, date: '2026-12-09T03:00:00Z',
        body: 'Start with the scope of your question and the depth you expect from each interview. Explain how you’ll recruit people with relevant experience, then state what your findings can support and where they may be limited.' },
      { id: 'sample-comment', kind: 'Comment', author: forumStudent, date: '2026-12-09T06:00:00Z',
        body: 'It may help to add a sentence about when you would revisit the sample size, especially if the first interviews leave an important perspective uncovered.' },
    ],
  },
  {
    id: 'studio-critique', title: 'What makes feedback useful in a studio critique?',
    category: 'coursework', kind: 'Discussion', author: { name: 'Sofia Lim', programme: 'Design' }, date: '2026-12-08T05:20:00Z',
    body: 'I’m putting together a short critique guide for our next studio session. What kinds of questions lead to feedback you can use in the next draft?',
    replies: [{ id: 'critique-comment', kind: 'Comment', author: forumStudent, date: '2026-12-08T08:00:00Z',
      body: 'I like asking which part of the work gives the clearest impression of the concept, and what the reviewer expected to happen next.' }],
  },
  {
    id: 'stats-revision', title: 'Statistics revision group for the January assessment',
    category: 'study-groups', kind: 'Discussion', author: imran, date: '2026-12-07T08:40:00Z',
    body: 'I’m looking for a small study group to work through confidence intervals and hypothesis testing. We could take turns explaining a practice problem.',
    replies: [],
  },
  {
    id: 'literature-notes', title: 'A shared format for literature review notes',
    category: 'academic-skills', kind: 'Discussion', author: forumStudent, date: '2026-12-06T02:00:00Z',
    body: 'Our project group is settling on a way to document claims, sources and limitations. I’ve drafted a short template and would appreciate suggestions for fields that are worth keeping.',
    replies: [],
  },
]

export const forumPath = '/academic-forums'

export function forumPreviewPath(surface: string | null) {
  if (surface === 'details') return forumPath + '/discussion/research-sample'
  if (surface === 'replies') return forumPath + '/activity?tab=replies'
  if (surface === 'new' || surface === 'activity') return forumPath + '/' + surface
  return forumPath
}
