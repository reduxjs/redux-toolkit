import type { Draft } from '../draftTypes'
import { current, isDraft } from '../immerImports'
import type {
  DraftableEntityState,
  EntityId,
  IdSelector,
  RemoveManyFilter,
  Update,
} from './models'

export function selectIdValue<T, Id extends EntityId>(
  entity: T,
  selectId: IdSelector<T, Id>,
) {
  const key = selectId(entity)

  if (process.env.NODE_ENV !== 'production' && key === undefined) {
    console.warn(
      'The entity passed to the `selectId` implementation returned undefined.',
      'You should probably provide your own `selectId` implementation.',
      'The entity that was passed:',
      entity,
      'The `selectId` implementation:',
      selectId.toString(),
    )
  }

  return key
}

export function ensureEntitiesArray<T, Id extends EntityId>(
  entities: readonly T[] | Record<Id, T>,
): readonly T[] {
  if (!Array.isArray(entities)) {
    entities = Object.values(entities)
  }

  return entities
}

export function isRemoveManyFilter<T, Id extends EntityId>(
  keysOrFilter: readonly Id[] | RemoveManyFilter<T>,
): keysOrFilter is RemoveManyFilter<T> {
  return !Array.isArray(keysOrFilter)
}

export function getCurrent<T>(value: T | Draft<T>): T {
  return (isDraft(value) ? current(value as Draft<T>) : value) as T
}

// Building a `Set` of every ID is only worth it for more than one lookup.
export function createIdLookup<T, Id extends EntityId>(
  state: DraftableEntityState<T, Id>,
  lookupCount: number,
): (id: Id) => boolean {
  const ids = getCurrent(state.ids as Id[])
  if (lookupCount === 1) {
    return (id) => ids.includes(id)
  }
  const idSet = new Set(ids)
  return (id) => idSet.has(id)
}

export function splitAddedUpdatedEntities<T, Id extends EntityId>(
  newEntities: readonly T[] | Record<Id, T>,
  selectId: IdSelector<T, Id>,
  state: DraftableEntityState<T, Id>,
): [T[], Update<T, Id>[]] {
  newEntities = ensureEntitiesArray(newEntities)

  const added: T[] = []
  // `1` and `'1'` share a key in `entities`, so compare IDs as strings
  const addedKeys = new Set<string>()
  const updated: Update<T, Id>[] = []

  for (const entity of newEntities) {
    const id = selectIdValue(entity, selectId)
    if (id in state.entities || addedKeys.has(String(id))) {
      updated.push({ id, changes: entity })
    } else {
      addedKeys.add(String(id))
      added.push(entity)
    }
  }
  return [added, updated]
}
