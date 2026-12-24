import type { Draft } from '../draftTypes'
import { createCoreStateAdapter, removeIdsFromState } from './entity_core'
import type { EntityStateAdapter, IdSelector, EntityId } from './models'

export function createUnsortedStateAdapter<T, Id extends EntityId>(
  selectId: IdSelector<T, Id>,
): EntityStateAdapter<T, Id> {
  return createCoreStateAdapter<T, Id>(
    selectId,
    (state, { added, removed, renamed }) => {
      removeIdsFromState(state, removed)

      if (added.length > 0) {
        const { ids } = state
        for (const key of added) {
          ids.push(key as Id & Draft<Id>)
        }
      }

      if (Object.keys(renamed).length > 0) {
        // Swap each renamed ID in place to keep the existing order. Renaming
        // onto an ID that is already in use leaves only one entry for it.
        const ids = new Set<Id>()
        for (const id of state.ids as Id[]) {
          const newId = renamed[id] ?? id
          if (newId in state.entities) {
            ids.add(newId)
          }
        }
        state.ids = Array.from(ids)
      }
    },
  )
}
