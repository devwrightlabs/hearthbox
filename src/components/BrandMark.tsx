interface BrandMarkProps {
  size?: number;
  className?: string;
}

export function BrandMark({ size = 36, className = '' }: BrandMarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <rect width="64" height="64" rx="16" fill="#B8502A" />
      <rect x="13" y="24" width="38" height="27" rx="6" fill="#FBF7F0" />
      <path
        d="M18 24V20C18 16.686 20.686 14 24 14H40C43.314 14 46 16.686 46 20V24"
        stroke="#FBF7F0"
        strokeWidth="3.5"
        strokeLinecap="round"
      />
      <path
        d="M32 30C29.3 33 27 35.3 27 38.4C27 41.2 29.2 43.2 32 43.2C34.8 43.2 37 41.2 37 38.4C37 35.3 34.7 33 32 30Z"
        fill="#B8502A"
      />
      <circle cx="32" cy="38.7" r="2.2" fill="#F3C969" />
    </svg>
  );
}
