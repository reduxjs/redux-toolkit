import * as React from 'react'

export {
  useEffect,
  useRef,
  useMemo,
  useContext,
  useCallback,
  useDebugValue,
  useLayoutEffect,
  useState,
} from 'react'

// `use` only exists in React 19, so it is looked up at runtime and the
// package still loads with React 18. The React 18 types have no `use`, so
// the cast goes through `unknown`.
type OptionalReactHooks = {
  use?: <T>(usable: PromiseLike<T>) => T
}

export const reactUse = (React as unknown as OptionalReactHooks).use
