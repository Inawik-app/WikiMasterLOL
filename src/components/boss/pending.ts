import { useSyncExternalStore } from "react";

// Whether this player has opened boosters since they last watched the boss: a dot next to "Boss"
// in the menu says there is something to see.
// shortcut: kept in the browser, so a booster opened on another device does not light it. Ask
// the server instead if somebody misses it; that is one more request on every page.
const KEY = "boss-pending";

export function setBossPending(pending: boolean) {
  try {
    if (pending) localStorage.setItem(KEY, "1");
    else localStorage.removeItem(KEY);
  } catch {
    // Storage is blocked: no dot.
  }
  window.dispatchEvent(new Event(KEY));
}

const subscribe = (changed: () => void) => {
  window.addEventListener(KEY, changed);
  window.addEventListener("storage", changed);
  return () => {
    window.removeEventListener(KEY, changed);
    window.removeEventListener("storage", changed);
  };
};
const read = () => {
  try {
    return localStorage.getItem(KEY) !== null;
  } catch {
    return false;
  }
};
export const useBossPending = () => useSyncExternalStore(subscribe, read, () => false);
