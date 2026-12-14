"use client";

import { type CSSProperties, type KeyboardEvent, useLayoutEffect, useRef, useState } from "react";
import { Icon, type IconName } from "./Icon";
import { RollingNumber } from "./RollingNumber";
import styles from "./Tabs.module.css";

export type TabItem = {
  id: string;
  label: string;
  count: number;
  icon: IconName;
  /** Colour of the round icon. */
  tone?: "words" | "stories" | "places";
  /** Read aloud with the count, for example "138 words". */
  countLabel?: string;
};

type TabsProps = {
  /** Accessible name of the tab list. */
  label: string;
  items: TabItem[];
  value: string;
  onChange: (id: string) => void;
  /** Id prefix used to connect each tab with its panel. */
  idPrefix?: string;
};

/**
 * Home's tabs on black: a round icon, a label in capitals and a rolling
 * count. A white underline slides to the chosen tab.
 */
export function Tabs({ label, items, value, onChange, idPrefix = "tab" }: TabsProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [indicator, setIndicator] = useState<{ x: number; w: number } | null>(null);

  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    const list = listRef.current;
    const active = list?.querySelector<HTMLElement>(`[data-tab-id="${CSS.escape(value)}"]`);
    if (!wrap || !list || !active) return;
    // The underline lives outside the scrolling list, so it can sit on the
    // hairline without being clipped. It follows the list as it scrolls.
    const measure = () => {
      const wr = wrap.getBoundingClientRect();
      const ar = active.getBoundingClientRect();
      setIndicator({ x: ar.left - wr.left, w: ar.width });
    };
    measure();
    // Older browsers without ResizeObserver still follow window resizes.
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    if (observer) observer.observe(list);
    else window.addEventListener("resize", measure);
    list.addEventListener("scroll", measure, { passive: true });
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
      list.removeEventListener("scroll", measure);
    };
  }, [value, items]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = items.findIndex((item) => item.id === value);
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
    const next = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1 }[event.key];
    let target = -1;
    if (next) target = (index + next + items.length) % items.length;
    if (event.key === "Home") target = 0;
    if (event.key === "End") target = items.length - 1;
    if (target < 0) return;
    event.preventDefault();
    onChange(items[target].id);
    listRef.current?.querySelector<HTMLElement>(`[data-tab-id="${CSS.escape(items[target].id)}"]`)?.focus();
  };

  const style = indicator
    ? ({ "--tab-x": `${indicator.x}px`, "--tab-w": `${indicator.w}` } as CSSProperties)
    : undefined;

  return (
    <div ref={wrapRef} className={styles.wrap} style={style}>
      <div ref={listRef} role="tablist" aria-label={label} className={styles.list} onKeyDown={onKeyDown}>
        {items.map((item) => {
          const selected = item.id === value;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              id={`${idPrefix}-${item.id}`}
              aria-selected={selected}
              aria-controls={`${idPrefix}-panel-${item.id}`}
              tabIndex={selected ? 0 : -1}
              data-tab-id={item.id}
              className={[styles.tab, selected ? styles.selected : ""].join(" ")}
              onClick={() => onChange(item.id)}
            >
              <span className={[styles.icon, styles[item.tone ?? "words"]].join(" ")} aria-hidden="true">
                <Icon name={item.icon} size={14} />
              </span>
              <span className={styles.text}>
                <span className={styles.label}>{item.label}</span>
                <RollingNumber className={styles.count} value={item.count} label={item.countLabel} />
              </span>
            </button>
          );
        })}
      </div>
      {indicator ? <span className={styles.indicator} aria-hidden="true" /> : null}
    </div>
  );
}
