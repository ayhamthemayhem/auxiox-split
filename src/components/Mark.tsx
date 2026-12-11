/** The Auxiox Split mark: one bar, split into four tempering bands. */
export function Mark({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 22 22" aria-hidden>
      <rect x="1" y="3" width="4" height="16" rx="1" fill="var(--stem-vocals)" />
      <rect x="6.5" y="3" width="4" height="16" rx="1" fill="var(--stem-drums)" />
      <rect x="12" y="3" width="4" height="16" rx="1" fill="var(--stem-bass)" />
      <rect x="17.5" y="3" width="4" height="16" rx="1" fill="var(--stem-guitar)" />
    </svg>
  );
}
