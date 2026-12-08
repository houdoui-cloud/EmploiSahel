import { brand } from "@/lib/brand";

export function Logo() {
  return (
    <span className="brand">
      <svg className="mark" viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="8" fill="#1b4a38" />
        <circle cx="16" cy="12.5" r="4.5" fill="#f6edd9" />
        <path
          d="M5 24.5c3.4-4 6.6-4 10 0s6.6 4 10 0"
          fill="none"
          stroke="#e7a15a"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
      <span className="word">{brand.name}</span>
    </span>
  );
}
