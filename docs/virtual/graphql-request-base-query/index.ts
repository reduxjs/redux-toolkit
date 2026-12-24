import type { BaseQueryFn } from '@reduxjs/toolkit/query'

// The combined docs site only builds the toolkit package.
export declare function graphqlRequestBaseQuery(options: {
  url: string
}): BaseQueryFn<{ document: string; variables?: Record<string, unknown> }>
