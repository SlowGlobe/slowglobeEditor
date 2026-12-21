import type { Trip } from '@/functions/trips'

/**
 * The editor never reads the engine's build-time trip list: drafts reach engine components through
 * the sgContent provider. `~` points at this folder so the engine's own imports of `~/allTrips` and
 * its `~/**\/images` globs resolve to nothing.
 */
export const allTrips: Trip[] = []
