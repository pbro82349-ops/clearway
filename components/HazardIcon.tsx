import { HAZARDS, type HazardType } from "@/lib/hazards";

export default function HazardIcon({ type, size = 22 }: { type: HazardType; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={HAZARDS[type].icon} />
    </svg>
  );
}
