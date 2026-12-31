export type Environment = 'production' | 'staging' | 'development'

export interface Flag {
  env: Environment
  key: string
  name: string
  description: string
  enabled: boolean
  rulesetId: string
}

export interface Rule {
  id: string
  segmentKey: string
  percent: number
}

export interface Segment {
  key: string
  name: string
}

export interface Usage {
  evaluations: number
  enabledPercent: number
}

export interface AuditEntry {
  id: number
  env: Environment
  message: string
}
