interface BrandMarkProps {
  size?: 'sm' | 'md' | 'lg';
  active?: boolean;
}

export function BrandMark({ size = 'md', active = false }: BrandMarkProps) {
  const dims =
    size === 'lg'
      ? 'w-20 h-20 rounded-[26px]'
      : size === 'sm'
        ? 'w-9 h-9 rounded-xl'
        : 'w-11 h-11 rounded-2xl';

  const iconDims =
    size === 'lg' ? 'w-10 h-10' : size === 'sm' ? 'w-5 h-5' : 'w-6 h-6';

  return (
    <div
      className={`${dims} shrink-0 flex items-center justify-center border transition-colors ${
        active
          ? 'bg-teal-400/15 border-teal-300/40 text-sky-300'
          : 'bg-[#161C26] border-white/10 text-sky-300'
      }`}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={iconDims}
      >
        <rect
          x="6"
          y="5"
          width="16"
          height="19"
          rx="4"
          stroke="currentColor"
          strokeWidth="1.9"
        />
        <path
          d="M6 15H22"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
        />
        <circle cx="10" cy="19.5" r="1.35" fill="currentColor" />
        <circle cx="18" cy="19.5" r="1.35" fill="currentColor" />
        <path
          d="M9 24V26.5M19 24V26.5"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
        />
        <path
          d="M25 10.5C26.7 12.2 26.7 15.8 25 17.5"
          stroke="#5EEAD4"
          strokeWidth="1.9"
          strokeLinecap="round"
        />
        <path
          d="M27.8 8C30.4 10.8 30.4 17.2 27.8 20"
          stroke="#5EEAD4"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeOpacity="0.65"
        />
      </svg>
    </div>
  );
}
