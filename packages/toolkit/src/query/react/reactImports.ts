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
// package still loads with React 18.
type OptionalReactHooks = {
  use?: <T>(usable: PromiseLike<T>) => T
}
const optionalReactHooks: OptionalReactHooks = React

export const reactUse = optionalReactHooks.use
