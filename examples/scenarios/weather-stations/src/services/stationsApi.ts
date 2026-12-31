import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react'
import { API_URL } from '../config'

export type StationSummary = { id: string; name: string }
export type Station = StationSummary & { elevation: number; notice: string }
export type Reading = {
  stationId: string
  sequence: number
  temperature: number
}

export const stationsApi = createApi({
  reducerPath: 'stationsApi',
  baseQuery: fetchBaseQuery({ baseUrl: API_URL }),
  endpoints: (build) => ({
    getStations: build.query<StationSummary[], void>({
      query: () => 'stations',
    }),
    getStation: build.query<Station, string>({
      query: (id) => `stations/${id}`,
    }),
    getReading: build.query<Reading, string>({
      query: (id) => `readings/${id}`,
    }),
  }),
})

export const { useGetStationsQuery, useGetStationQuery, useGetReadingQuery } =
  stationsApi
