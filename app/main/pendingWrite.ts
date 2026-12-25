/**
 * A write of the app that waits for the drive without holding the main process (Q506). Every request that comes
 * meanwhile starts after it, so requests still see each other's result in the order the window sent them.
 */
let pending: Promise<void> | undefined;

/** Resolves when no such write is going on. */
export async function writesDone(): Promise<void> {
  while (pending) await pending;
}

export function whilePending<T>(write: Promise<T>): Promise<T> {
  const mine: Promise<void> = write.then(() => {}, () => {}).then(() => { if (pending === mine) pending = undefined; });
  pending = mine;
  return write;
}
