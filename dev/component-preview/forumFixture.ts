import type { Author, Question, Reply } from './forumModel'

export const forumStudent: Author = { id: 'aisha', name: 'Aisha Tan', programme: 'Computer Science', role: 'student' }
export const forumAdmin: Author = { id: 'moderator', name: 'Nadia Rahman', programme: 'Academic Forum Management', role: 'administrator' }
const maya: Author = { id: 'maya', name: 'Maya Chen', programme: 'Data Science', role: 'student' }
const imran: Author = { id: 'imran', name: 'Imran Aziz', programme: 'Business Analytics', role: 'student' }
const sofia: Author = { id: 'sofia', name: 'Sofia Lim', programme: 'Design', role: 'student' }

const sampleId = 'research-sample'
const sampleReply = (id: string, parentId: string | null, author: Author, hour: string, body: string): Reply => ({
  id, questionId: sampleId, parentId, author, date: '2026-12-09T' + hour + ':00.000Z', body,
})

export const forumQuestions: Question[] = [
  {
    id: sampleId, title: 'How do you justify a small sample in a research proposal?',
    moduleCode: 'RES204', moduleName: 'Qualitative Research Methods', author: maya, date: '2026-12-09T01:30:00Z',
    body: "I’m drafting a proposal and can only interview six participants. How would you explain that choice in the methodology section?\n\nI’d like to be clear about what a small sample can tell us.",
    replies: [
      sampleReply('sample-scope', null, imran, '03:00', 'Start with the scope of your question and the depth you expect from each interview. Explain who you plan to recruit and where the findings may be limited.'),
      sampleReply('sample-perspectives', 'sample-scope', forumStudent, '06:00', 'Would you state when you’d revisit the sample size if an important perspective is missing?'),
      sampleReply('sample-review', 'sample-perspectives', maya, '06:30', 'Yes. I’ll note how I plan to review whether the interviews cover the main perspectives.'),
      sampleReply('sample-review-note', 'sample-review', imran, '07:00', 'Including a short note in your research log each time you review that will make the reasoning easy to trace.'),
      sampleReply('sample-note-format', 'sample-review-note', forumStudent, '07:15', 'A matrix with participants as rows and emerging topics as columns could help.'),
      sampleReply('sample-limitations', null, sofia, '08:00', 'A concise limitations paragraph can explain which groups or contexts the study leaves out.'),
    ],
  },
  {
    id: 'studio-critique', title: 'What makes feedback useful in a studio critique?',
    moduleCode: 'DES203', moduleName: 'Design Studio', author: sofia, date: '2026-12-08T05:20:00Z',
    body: 'I’m preparing a critique guide for our next studio session. Which questions lead to feedback you can use in the next draft?',
    replies: [{ id: 'critique-focus', questionId: 'studio-critique', parentId: null, author: forumStudent, date: '2026-12-08T08:00:00Z',
      body: 'I ask which part gives the clearest impression of the concept, and what the reviewer expected next.' }],
  },
  {
    id: 'stats-revision', title: 'How should we structure a statistics revision session?',
    moduleCode: 'STA102', moduleName: 'Applied Statistics', author: imran, date: '2026-12-07T08:40:00Z',
    body: 'Our study group wants to cover confidence intervals and hypothesis testing. Which practice problems are worth discussing together?',
    replies: [],
  },
  {
    id: 'literature-notes', title: 'What should we capture in our literature review notes?',
    moduleCode: 'RES204', moduleName: 'Qualitative Research Methods', author: forumStudent, date: '2026-12-06T02:00:00Z',
    body: 'Our group needs to record claims, sources and limitations. What else would be useful when we compare papers?',
    replies: [],
  },
  {
    id: 'archived-notes', title: 'Where can I find the revision guide for the November assessment?',
    moduleCode: 'STA102', moduleName: 'Applied Statistics', author: forumStudent, date: '2026-11-20T02:00:00Z',
    body: 'I’m looking for the worksheet with practice on confidence intervals from our November review session.',
    replies: [{ id: 'guide-reply', questionId: 'archived-notes', parentId: null, author: forumStudent, date: '2026-11-20T06:00:00Z',
      body: 'The worksheet was in the module’s revision materials. The worked examples were useful for checking my interpretation.' }],
    archive: { administrator: forumAdmin, reason: 'The November assessment is complete. Retained for reference.', date: '2026-12-04T04:15:00Z' },
  },
]

export const forumPath = '/academic-forums'
export const adminForumPath = '/admin/academic-forums'
const surfaces: Record<string, string> = {
  details: forumPath + '/question/' + sampleId,
  edit: forumPath + '/question/literature-notes/edit',
  archived: forumPath + '/question/archived-notes',
  'archived-feed': forumPath + '?status=archived',
  activity: forumPath + '/activity',
  replies: forumPath + '/activity?tab=replies',
  new: forumPath + '/new',
  admin: adminForumPath,
  'admin-detail': adminForumPath + '/question/' + sampleId,
  'admin-archive': adminForumPath + '/question/archived-notes',
}

export function forumPreviewPath(surface: string | null) { return surfaces[surface ?? ''] ?? forumPath }
