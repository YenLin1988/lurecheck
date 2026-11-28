export function BrandMark({ size = 30 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className="brand-mark"
    >
      <rect x="1.5" y="1.5" width="29" height="29" rx="7.5" fill="var(--ink-strong)" />
      <path
        d="M16 5.5L24.8 9.4V16.1C24.8 21.3 20.9 25.1 16 26.8C11.1 25.1 7.2 21.3 7.2 16.1V9.4L16 5.5Z"
        stroke="var(--on-device)"
        strokeWidth="2.2"
      />
      <path
        d="M12.2 16.1L14.9 18.8L20.4 13.3"
        stroke="var(--canvas-bg)"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
