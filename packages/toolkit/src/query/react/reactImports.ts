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

// `use` (React 19) and `useDeferredValue` (React 18) are looked up at runtime
// so the package still loads with older React versions.
type OptionalReactHooks = {
  use?: <T>(usable: PromiseLike<T>) => T
  useDeferredValue?: <T>(value: T) => T
}
const optionalReactHooks: OptionalReactHooks = React

export const reactUse = optionalReactHooks.use

const identity = <T>(value: T) => value
export const useDeferredValueIfAvailable =
  optionalReactHooks.useDeferredValue ?? identity
