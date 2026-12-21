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

// Existing items come first on ties, matching `insert()`.
function mergeSorted<T>(
  existing: T[],
  incoming: T[],
  comparer: Comparer<T>,
): T[] {
  const merged: T[] = []
  let index = 0
  for (const item of incoming) {
    while (index < existing.length && comparer(item, existing[index]) >= 0) {
      merged.push(existing[index++])
    }
    merged.push(item)
  }
  while (index < existing.length) {
    merged.push(existing[index++])
  }
  return merged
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

      const currentIds = getCurrent(state.ids as Id[])
      if (
        added.length === 1 &&
        updated.length === 0 &&
        removed.length === 0 &&
        Object.keys(renamed).length === 0
      ) {
        // Only the entities visited by binary search need a current snapshot.
        const entities = state.entities as Record<Id, T>
        const item = getCurrent(entities[added[0]])
        // `setAll` can replace an entity added as `1` with one whose ID is `'1'`.
        const id = selectIdValue(item, selectId)
        const index = findInsertIndex(currentIds, id, (_, existingId) =>
          comparer(item, getCurrent(entities[existingId])),
        )
        const ids = [...currentIds]
        ids.splice(index, 0, id)
        state.ids = ids
        return
      }
      const currentEntities = getCurrent(state.entities) as Record<Id, T>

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
        if (added.length <= 16) {
          for (const id of added) {
            insert(sortedEntities, currentEntities[id], comparer)
          }
        } else {
          sortedEntities = mergeSorted(
            sortedEntities,
            added.map((id) => currentEntities[id]).sort(comparer),
            comparer,
          )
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
