import { createCoreStateAdapter, removeIdsFromState } from './entity_core'
import type {
  IdSelector,
  Comparer,
  EntityStateAdapter,
  EntityId,
} from './models'
import { getCurrent, selectIdValue } from './utils'

// Borrowed from Replay
export function findInsertIndex<T>(
  sortedItems: T[],
  item: T,
  comparisonFunction: Comparer<T>,
): number {
  let lowIndex = 0
  let highIndex = sortedItems.length
  while (lowIndex < highIndex) {
    let middleIndex = (lowIndex + highIndex) >>> 1
    const currentItem = sortedItems[middleIndex]
    const res = comparisonFunction(item, currentItem)
    if (res >= 0) {
      lowIndex = middleIndex + 1
    } else {
      highIndex = middleIndex
    }
  }

  return lowIndex
}

export function insert<T>(
  sortedItems: T[],
  item: T,
  comparisonFunction: Comparer<T>,
): T[] {
  const insertAtIndex = findInsertIndex(sortedItems, item, comparisonFunction)

  sortedItems.splice(insertAtIndex, 0, item)

  return sortedItems
}

export function createSortedStateAdapter<T, Id extends EntityId>(
  selectId: IdSelector<T, Id>,
  comparer: Comparer<T>,
): EntityStateAdapter<T, Id> {
  return createCoreStateAdapter<T, Id>(
    selectId,
    (state, { added, updated, removed, renamed }) => {
      // Renames always appear in `updated` as well
      if (added.length === 0 && updated.length === 0) {
        removeIdsFromState(state, removed)
        return
      }

      const currentEntities = getCurrent(state.entities) as Record<Id, T>
      const currentIds = getCurrent(state.ids as Id[])

      // Removed entities are already gone from `entities`, so the lookup
      // below skips their IDs.
      const ids: Iterable<Id> =
        Object.keys(renamed).length > 0
          ? new Set(currentIds.map((id) => renamed[id] ?? id))
          : currentIds

      let sortedEntities: T[] = []
      for (const id of ids) {
        const entity = currentEntities[id]
        if (entity) {
          sortedEntities.push(entity)
        }
      }

      if (sortedEntities.length === 0) {
        sortedEntities = added.map((id) => currentEntities[id]).sort(comparer)
      } else {
        if (updated.length > 0) {
          // The array is mostly sorted already, and a stable sort keeps
          // entities that compare equal in their current order.
          sortedEntities.sort(comparer)
        }
        for (const id of added) {
          insert(sortedEntities, currentEntities[id], comparer)
        }
      }

      const newSortedIds = sortedEntities.map((entity) =>
        selectIdValue(entity, selectId),
      )

      if (
        newSortedIds.length !== currentIds.length ||
        newSortedIds.some((id, i) => id !== currentIds[i])
      ) {
        state.ids = newSortedIds
      }
    },
  )
}
