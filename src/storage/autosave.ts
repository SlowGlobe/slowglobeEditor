/** Debounced save: many edits in a row become one write. `flush` forces it (before export or unload). */
export function createAutosaver(save: () => Promise<void>, delayMs = 800) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let running: Promise<void> = Promise.resolve()
  let dirty = false

  const run = () => {
    timer = undefined
    dirty = false
    running = running.then(save)
    return running
  }

  return {
    schedule() {
      dirty = true
      if (timer) clearTimeout(timer)
      timer = setTimeout(run, delayMs)
    },
    async flush() {
      if (timer) clearTimeout(timer)
      if (dirty) await run()
      else await running
    },
    get pending() {
      return dirty
    }
  }
}
