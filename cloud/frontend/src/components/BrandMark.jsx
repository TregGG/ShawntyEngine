import React from 'react';

export default function BrandMark({ size = 32 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className="se-brand-mark"
    >
      <rect width="32" height="32" rx="6" fill="#FF5451" />
      <path
        d="M8.5 11.5L16 7.25L23.5 11.5V20.5L16 24.75L8.5 20.5V11.5Z"
        stroke="#410004"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M8.5 11.5L16 15.75L23.5 11.5M16 15.75V24.75"
        stroke="#410004"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
    </svg>
  );
}
