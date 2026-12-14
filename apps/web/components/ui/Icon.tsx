// The design system's icons. Drawn on a 24 grid in the same language as the
// mark: one stroke weight, square ends, straight lines and 45 degree turns
// wherever a shape allows it. Icons are decorative unless given a label.

import type { ReactElement } from "react";

const S = { fill: "none", stroke: "currentColor" } as const;
const F = { fill: "currentColor", stroke: "none" } as const;

const ICONS = {
  search: (
    <>
      <circle {...S} cx="10.5" cy="10.5" r="6.5" />
      <path {...S} d="M15.4 15.4L21 21" />
    </>
  ),
  majlis: (
    <>
      <path {...S} d="M4 6V19H20V6" />
      <path {...S} d="M12 9.5L14.5 12L12 14.5L9.5 12Z" />
    </>
  ),
  passport: (
    <>
      <path {...S} d="M5 3H19V21H5Z" />
      <path {...S} d="M12 6.5L15 9.5L12 12.5L9 9.5Z" />
      <path {...S} d="M9 16.5H15" />
    </>
  ),
  listen: <path {...S} d="M2 12H7L12 7L17 12H22M7 12L12 17L17 12" />,
  voiceCard: (
    <>
      <path {...S} d="M3 5H21V19H3Z" />
      <path {...S} d="M7 12H9.5L12 9.5L14.5 12H17M9.5 12L12 14.5L14.5 12" />
    </>
  ),
  more: (
    <>
      <circle {...F} cx="5" cy="12" r="1.75" />
      <circle {...F} cx="12" cy="12" r="1.75" />
      <circle {...F} cx="19" cy="12" r="1.75" />
    </>
  ),
  home: (
    <>
      <path {...S} d="M4 10.5L12 3L20 10.5V21H4Z" />
      <path {...S} d="M10 21V15H14V21" />
    </>
  ),
  plus: <path {...S} d="M12 4V20M4 12H20" />,
  close: <path {...S} d="M5.5 5.5L18.5 18.5M18.5 5.5L5.5 18.5" />,
  back: <path {...S} d="M15 5L8 12L15 19" />,
  forward: <path {...S} d="M9 5L16 12L9 19" />,
  copy: (
    <>
      <path {...S} d="M8 8H20V20H8Z" />
      <path {...S} d="M16 8V4H4V16H8" />
    </>
  ),
  share: <path {...S} d="M12 15V3M7 8L12 3L17 8M5 11V21H19V11" />,
  qr: (
    <>
      <path {...S} d="M3 3H10V10H3ZM14 3H21V10H14ZM3 14H10V21H3Z" />
      <path {...F} d="M14 14H17V17H14ZM18 18H21V21H18ZM18 14H21V16H18ZM14 18H16V21H14Z" />
    </>
  ),
  play: <path {...F} d="M7 4L20 12L7 20Z" />,
  pause: <path {...F} d="M6 4H10V20H6ZM14 4H18V20H14Z" />,
  stop: <path {...F} d="M6 6H18V18H6Z" />,
  upload: <path {...S} d="M12 16V3M7 8L12 3L17 8M4 15V21H20V15" />,
  keypad: (
    <>
      {[5, 12, 19].flatMap((y) =>
        [5, 12, 19].map((x) => <circle key={`${x}-${y}`} {...F} cx={x} cy={y} r="1.6" />),
      )}
    </>
  ),
  language: (
    <>
      <circle {...S} cx="12" cy="12" r="9" />
      <path {...S} d="M3 12H21M12 3C9.5 6 8.5 9 8.5 12S9.5 18 12 21M12 3C14.5 6 15.5 9 15.5 12S14.5 18 12 21" />
    </>
  ),
  textSize: (
    <path {...S} d="M3 20L8.5 5L14 20M5.2 14.5H11.8M15 20L18 12L21 20M15.9 17.5H20.1" />
  ),
  check: <path {...S} d="M4.5 12.5L9.5 17.5L19.5 7.5" />,
  warning: (
    <>
      <path {...S} d="M12 3L22 20H2Z" />
      <path {...S} d="M12 9.5V14.5" />
      <circle {...F} cx="12" cy="17.25" r="1.25" />
    </>
  ),
  offline: (
    <>
      <circle {...S} cx="12" cy="12" r="9" />
      <path {...S} d="M5.6 5.6L18.4 18.4" />
    </>
  ),
  mic: (
    <>
      <path {...S} d="M9 3H15V14H9Z" />
      <path {...S} d="M5 11V14L8 17H16L19 14V11M12 17V21M8.5 21H15.5" />
    </>
  ),
  word: <path {...S} d="M12 6L3 4V18L12 20L21 18V4ZM12 6V20" />,
  place: (
    <>
      <path {...S} d="M12 21.5L5 12.5L12 2.5L19 12.5Z" />
      <circle {...S} cx="12" cy="11" r="2.5" />
    </>
  ),
  calendar: (
    <>
      <path {...S} d="M4 5H20V21H4ZM4 10H20" />
      <path {...S} d="M8 2.5V7M16 2.5V7" />
    </>
  ),
  story: <path {...S} d="M4 6H20M4 11H20M4 16H14" />,
  timer: (
    <>
      <circle {...S} cx="12" cy="13" r="8" />
      <path {...S} d="M12 13V9M9 2.5H15" />
    </>
  ),
  phone: (
    <>
      <path {...S} d="M7 2.5H17V21.5H7Z" />
      <path {...S} d="M10.5 18H13.5" />
    </>
  ),
  edit: <path {...S} d="M4 20V16L16 4L20 8L8 20ZM13.5 6.5L17.5 10.5" />,
  trash: <path {...S} d="M4 6.5H20M9 6.5V3.5H15V6.5M6 6.5L7 21H17L18 6.5M10 10.5V17M14 10.5V17" />,
  flip: <path {...S} d="M4 9H18L14 5M20 15H6L10 19" />,
  link: <path {...S} d="M10 14L14 10M8.5 11.5L5.5 14.5L9.5 18.5L12.5 15.5M11.5 8.5L14.5 5.5L18.5 9.5L15.5 12.5" />,
  message: <path {...S} d="M3 4H21V17H10L5 21V17H3Z" />,
  download: <path {...S} d="M12 3V16M7 11L12 16L17 11M4 15V21H20V15" />,
  person: (
    <>
      <circle {...S} cx="12" cy="7.5" r="4" />
      <path {...S} d="M4 21V18L7 15H17L20 18V21" />
    </>
  ),
} satisfies Record<string, ReactElement>;

export type IconName = keyof typeof ICONS;

export const ICON_NAMES = Object.keys(ICONS) as IconName[];

/** Icons that point along the reading direction and mirror in Arabic. */
const DIRECTIONAL: ReadonlySet<IconName> = new Set<IconName>(["back", "forward", "flip"]);

export type IconProps = {
  name: IconName;
  /** Size in CSS px. */
  size?: number;
  /** Stroke width on the 24 grid. */
  weight?: number;
  /** Accessible name. Without it the icon is hidden from assistive technology. */
  label?: string;
  className?: string;
};

export function Icon({ name, size = 17, weight = 2, label, className }: IconProps) {
  const classes = [DIRECTIONAL.has(name) ? "flip-rtl" : "", className ?? ""].join(" ").trim();
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      strokeWidth={weight}
      strokeLinecap="butt"
      strokeLinejoin="miter"
      className={classes || undefined}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
      style={{ display: "block", flex: "none" }}
    >
      {ICONS[name]}
    </svg>
  );
}
