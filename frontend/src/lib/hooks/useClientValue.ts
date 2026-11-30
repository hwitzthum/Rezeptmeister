"use client";

import { useSyncExternalStore } from "react";

// Kein externes Ereignis: der Wert wird nur einmal nach der Hydration gelesen.
const subscribeNothing = () => () => {};

/**
 * Ein Wert, den es nur im Browser gibt (`navigator`, `localStorage`, Portale).
 *
 * Server und erstes Client-Rendern bekommen `serverValue`, danach liest React
 * `getClientValue()`. So entsteht kein Hydration-Mismatch, und es braucht
 * keinen Effekt, der State nachtraeglich setzt (react-hooks/set-state-in-effect).
 * `getClientValue` muss bei gleichem Zustand denselben Wert liefern
 * (Primitive oder stabile Referenzen).
 */
export function useClientValue<T>(getClientValue: () => T, serverValue: T): T {
  return useSyncExternalStore(subscribeNothing, getClientValue, () => serverValue);
}
