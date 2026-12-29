import type { Draft } from '../draftTypes'
import {
  createCoreStateAdapter,
  getRenamedIds,
  removeIdsFromState,
} from './entity_core'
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
        state.ids = Array.from(getRenamedIds(state, renamed, selectId))
      }
    },
  )
}
