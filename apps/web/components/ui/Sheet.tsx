import type { ReactNode } from "react";
import styles from "./Sheet.module.css";

type SheetProps = {
  children: ReactNode;
  /** Grabber above the sheet: white on a gradient, dark on black, or none. */
  grabber?: "light" | "dark" | "none";
  className?: string;
  /** Rendered element; a sheet that holds a page's main list is a section. */
  as?: "section" | "div" | "main";
  labelledBy?: string;
};

/** The white sheet with 15 pt top corners and its grabber. */
export function Sheet({ children, grabber = "light", className, as: Tag = "section", labelledBy }: SheetProps) {
  return (
    <Tag className={[styles.sheet, className ?? ""].join(" ").trim()} aria-labelledby={labelledBy}>
      {grabber !== "none" ? <span className={[styles.grabber, styles[grabber]].join(" ")} aria-hidden="true" /> : null}
      {children}
    </Tag>
  );
}

type SectionHeaderProps = {
  title: string;
  id?: string;
  action?: ReactNode;
  level?: 2 | 3;
};

/** A sheet title with an optional link such as View all. */
export function SectionHeader({ title, id, action, level = 2 }: SectionHeaderProps) {
  const Heading = level === 2 ? "h2" : "h3";
  return (
    <div className={styles.header}>
      <Heading id={id} className={styles.title}>
        {title}
      </Heading>
      {action}
    </div>
  );
}
