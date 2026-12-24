export const hasStatus = (error: unknown, status: number) =>
  typeof error === 'object' &&
  error !== null &&
  'status' in error &&
  error.status === status
