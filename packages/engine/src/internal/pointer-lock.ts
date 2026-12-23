/**
 * Ask for pointer lock without letting a refusal surface as an error.
 * Browsers refuse a lock asked for right after the user left one (Esc, or a
 * menu that freed the mouse): "Pointer lock cannot be acquired immediately
 * after the user has exited the lock". The next click simply asks again.
 */
export function requestPointerLockSafe(el: Element | null | undefined): void {
  if (!el?.requestPointerLock) return;
  try {
    const result = el.requestPointerLock() as unknown;
    if (result && typeof (result as Promise<void>).catch === "function") {
      (result as Promise<void>).catch(() => {});
    }
  } catch {
    // refused: the next click retries
  }
}
