/** The app's mark: a knight's head on a rounded green square. Colours come from the theme (styles.css). */
export function Logo() {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect className="logo-bg" width="32" height="32" rx="8" />
      <path className="logo-mark" d={KNIGHT} />
    </svg>
  );
}

/** A knight's head facing left, drawn on a 32 × 32 grid. Shared with web/public/favicon.svg. */
export const KNIGHT =
  "M10.5 26h12.5v-2.2c0-4.6-1.6-7.4-3.1-9.9 1.7-.9 2.6-2.6 2.2-4.9-.9-3.3-4.6-4.9-8.4-4.3l-1.4-1.9-1.5 3.1c-2.2 1.6-3.7 4.1-3.9 7.2l-.1 2.5c0 1.2 1.1 2 2.2 1.6l3.4-1.3c.9-.3 1.8-.1 2.1.6-2.4 2.3-4 5-4 8.3V26zm3.6-15.3a1.15 1.15 0 1 0 0-2.3 1.15 1.15 0 0 0 0 2.3z";
