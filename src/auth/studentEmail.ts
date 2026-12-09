export const studentEmailHint = 'Use your @sd.taylors.edu.my student email address.'

export function isStudentEmail(email: string | undefined): boolean {
  return /^[^\s@]+@sd\.taylors\.edu\.my$/i.test(email ?? '')
}
