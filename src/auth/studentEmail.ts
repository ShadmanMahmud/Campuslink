export const legacyStudentDomains = ['sd.taylors.edu.my'] as const
export const studentEmailHint = (domains: readonly string[]) =>
  domains.length ? 'Use your student email at ' + domains.map(domain => '@' + domain).join(' or ') + '.'
    : 'No student email domains are currently approved.'

export function isStudentEmail(email: string | undefined, domains: readonly string[] = legacyStudentDomains): boolean {
  return !!email && /^[^\s@]+@[^\s@]+$/.test(email) && domains.includes(email.slice(email.indexOf('@') + 1).toLowerCase())
}
