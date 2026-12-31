// A value that outlives its page: going to the gym page and back must not leave an old copy on
// screen. For useSyncExternalStore.
export function shared<T>(value: T) {
  const pages = new Set<() => void>()
  return {
    get: () => value,
    set: (next: T) => {
      value = next
      pages.forEach((f) => f())
    },
    subscribe: (f: () => void) => {
      pages.add(f)
      return () => void pages.delete(f)
    },
  }
}
