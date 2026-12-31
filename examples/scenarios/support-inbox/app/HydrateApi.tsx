'use client'

import { useMemo, type ReactNode } from 'react'
import { useDispatch } from 'react-redux'
import { hydrate, type DehydratedStateFromApi } from '@reduxjs/toolkit/query'
import { api } from '../lib/api'
import type { AppDispatch } from '../lib/store'

export function HydrateApi({
  payload,
  children,
}: {
  payload: DehydratedStateFromApi<typeof api>
  children: ReactNode
}) {
  const dispatch = useDispatch<AppDispatch>()
  // Not an effect: this has to run before `children` render
  useMemo(() => dispatch(hydrate(api, payload)), [dispatch, payload])
  return children
}
