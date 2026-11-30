import React, { useId } from 'react';

interface LmtvShieldIconProps {
  className?: string;
}

export const LmtvShieldIcon: React.FC<LmtvShieldIconProps> = ({
  className = 'w-7 h-7',
}) => {
  const uid = useId().replace(/:/g, '');
  const metalId = `lmtvShieldMetal-${uid}`;
  const coreId = `lmtvShieldCore-${uid}`;
  const cyanId = `lmtvCyanAccent-${uid}`;

  return (
    <svg
      className={className}
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <defs>
        <linearGradient
          id={metalId}
          x1="6"
          y1="4"
          x2="42"
          y2="44"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#F8FAFC" />
          <stop offset="35%" stopColor="#94A3B8" />
          <stop offset="70%" stopColor="#475569" />
          <stop offset="100%" stopColor="#CBD5E1" />
        </linearGradient>
        <linearGradient
          id={coreId}
          x1="10"
          y1="8"
          x2="38"
          y2="40"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#0F172A" />
          <stop offset="100%" stopColor="#06101F" />
        </linearGradient>
        <linearGradient
          id={cyanId}
          x1="14"
          y1="14"
          x2="34"
          y2="34"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#7DD3FC" />
          <stop offset="100%" stopColor="#0284C7" />
        </linearGradient>
      </defs>
      {/* Outer metallic shield */}
      <path
        d="M24 3.5L40.5 9.8V22.4C40.5 32.8 33.4 40.9 24 44.5C14.6 40.9 7.5 32.8 7.5 22.4V9.8L24 3.5Z"
        fill={`url(#${metalId})`}
      />
      {/* Inner recessed dark core */}
      <path
        d="M24 6.8L37.4 11.9V22.2C37.4 30.8 31.6 37.6 24 40.8C16.4 37.6 10.6 30.8 10.6 22.2V11.9L24 6.8Z"
        fill={`url(#${coreId})`}
        stroke="#38BDF8"
        strokeOpacity="0.45"
        strokeWidth="0.9"
      />
      {/* Metallic center specular ridge */}
      <path
        d="M24 6.8V40.8"
        stroke="#94A3B8"
        strokeOpacity="0.18"
        strokeWidth="1"
      />
      {/* Precision calibration chevron / circuit mark */}
      <path
        d="M16.5 23.5L21.5 28.5L32 17.5"
        stroke={`url(#${cyanId})`}
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="16.5" cy="23.5" r="1.6" fill="#38BDF8" />
      <circle cx="32" cy="17.5" r="1.6" fill="#7DD3FC" />
    </svg>
  );
};
