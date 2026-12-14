export const studentDomain = import.meta.env?.VITE_CAMPUSLINK_STUDENT_DOMAIN || 'sd.taylors.edu.my'
export const studentEmailHint = 'Use your @' + studentDomain + ' student email address.'

export function isStudentEmail(email: string | undefined): boolean {
  return /^[^\s@]+@[^\s@]+$/.test(email ?? '') && email?.slice(email.indexOf('@') + 1).toLowerCase() === studentDomain
}
