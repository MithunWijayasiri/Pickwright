// Inline SVG icons (currentColor-driven) — replaces a Font Awesome dependency.

type IconProps = { className?: string };

const base = (className?: string) => ({
  className: className ?? 'icon',
  viewBox: '0 0 16 16',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.6,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
});

export const CrosshairsIcon = ({ className }: IconProps) => (
  <svg {...base(className)}>
    <circle cx="8" cy="8" r="4.2" />
    <path d="M8 1v2.2M8 12.8V15M1 8h2.2M12.8 8H15" />
  </svg>
);

export const StopIcon = ({ className }: IconProps) => (
  <svg {...base(className)} fill="currentColor" stroke="none">
    <rect x="3" y="3" width="10" height="10" rx="2" />
  </svg>
);

export const CheckIcon = ({ className }: IconProps) => (
  <svg {...base(className)}>
    <path d="M3 8.5l3.2 3.2L13 4.5" />
  </svg>
);

export const CopyIcon = ({ className }: IconProps) => (
  <svg {...base(className)}>
    <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
    <path d="M10.5 5.5V4a1.5 1.5 0 0 0-1.5-1.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5" />
  </svg>
);

export const HistoryIcon = ({ className }: IconProps) => (
  <svg {...base(className)}>
    <path d="M2.6 5.2A6 6 0 1 1 2 8" />
    <path d="M2 2.5V5.5H5" />
    <path d="M8 5v3l2 1.4" />
  </svg>
);

export const SettingsIcon = ({ className }: IconProps) => (
  <svg {...base(className)}>
    <line x1="2.5" y1="5" x2="13.5" y2="5" />
    <line x1="2.5" y1="11" x2="13.5" y2="11" />
    <circle cx="5.5" cy="5" r="2" fill="var(--surface-titlebar)" />
    <circle cx="10.5" cy="11" r="2" fill="var(--surface-titlebar)" />
  </svg>
);

export const BackIcon = ({ className }: IconProps) => (
  <svg {...base(className)}>
    <path d="M10 3 5 8l5 5" />
  </svg>
);

export const SidePanelIcon = ({ className }: IconProps) => (
  <svg {...base(className)}>
    <rect x="2" y="2.5" width="12" height="11" rx="1.5" />
    <line x1="10" y1="2.5" x2="10" y2="13.5" />
  </svg>
);

export const OpenWindowIcon = ({ className }: IconProps) => (
  <svg {...base(className)}>
    <path d="M7 3H4a1.5 1.5 0 0 0-1.5 1.5V12A1.5 1.5 0 0 0 4 13.5h7.5A1.5 1.5 0 0 0 13 12V9" />
    <path d="M9.5 2.5h4v4M13.5 2.5 7.5 8.5" />
  </svg>
);

export const StackIcon = ({ className }: IconProps) => (
  <svg {...base(className)}>
    <rect x="2.5" y="2.5" width="11" height="8" rx="1.5" />
    <path d="M3.5 11v1.5a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1V11" />
    <path d="M5 13.5V15a1 1 0 0 0 1 1h4a1 1 0 0 0 1-1v-1.5" />
  </svg>
);

export const ChevronIcon = ({ className }: IconProps) => (
  <svg {...base(className)}>
    <path d="M6 4l4 4-4 4" />
  </svg>
);
