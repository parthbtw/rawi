"use client";

import { type ReactNode, ViewTransition } from "react";

/**
 * Marks an element that carries over between screens, such as the small
 * card on Home that grows into the tall card, or a story row that opens
 * into its player. Give both ends the same name; the browser morphs one
 * into the other during a navigation. Where view transitions are not
 * supported the screens simply change.
 */
export function Morph({ name, children }: { name: string; children: ReactNode }) {
  return (
    <ViewTransition name={name} share="rawi-morph" default="none">
      {children}
    </ViewTransition>
  );
}
