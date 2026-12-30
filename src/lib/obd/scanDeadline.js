// Hard deadline for the auto-connect scan.
//
// The scan hook always checked its 120 s deadline *between* steps, so a
// single step whose promise never settled (a hung adapter read, a stalled
// network decode) froze the scan forever: the "Identifying Vehicle…" panel
// spun indefinitely and `scanning` never reset. Racing the whole run
// against a timer makes the deadline real — when it fires, the run is
// abandoned and the caller lands on a visible error state with a retry,
// no matter which step was stuck.

export class ScanTimeoutError extends Error {
  constructor(timeoutMs) {
    super(`Scan timed out after ${timeoutMs} ms`);
    this.name = "ScanTimeoutError";
    this.timeoutMs = timeoutMs;
  }
}

/**
 * Run `task` (a promise, or a function returning one) and reject with a
 * ScanTimeoutError if it has not settled within `timeoutMs`. A task that
 * settles in time passes its value or rejection through untouched, and the
 * timer is always cleared so it cannot reject after the fact.
 */
export function raceWithDeadline(task, timeoutMs) {
  const run = typeof task === "function" ? task : () => task;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new ScanTimeoutError(timeoutMs)), timeoutMs);
    Promise.resolve()
      .then(run)
      .then(
        (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        (error) => {
          clearTimeout(timer);
          reject(error);
        }
      );
  });
}
