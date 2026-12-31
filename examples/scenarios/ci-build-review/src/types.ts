export type BuildStatus = 'passed' | 'failed' | 'running'

export interface BuildSummary {
  id: string
  title: string
  branch: string
  status: BuildStatus
  attempt: number
}

export interface BuildDetails extends BuildSummary {
  commit: string
  author: string
  durationSeconds: number
}

export interface BuildPage {
  builds: BuildSummary[]
  nextCursor: number | null
}

export interface BuildFilters {
  status: string
  branch: string
  q: string
}

export interface TestResults {
  buildId: string
  attempt: number
  passed: number
  failed: number
  failures: { name: string; message: string }[]
}

export interface BuildLog {
  buildId: string
  lines: string[]
}
