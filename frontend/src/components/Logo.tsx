import React from 'react';

export function HuddleUpLogo({ className = '', iconOnly = false }: { className?: string; iconOnly?: boolean }) {
  return (
    <span className={`mp-logo ${className}`}>
      <svg viewBox="0 0 48 48" aria-hidden="true">
        <circle cx="18" cy="24" r="13" fill="currentColor" />
        <circle cx="30" cy="24" r="13" fill="#e56f4a" />
        <circle cx="24" cy="24" r="7" fill="var(--bg-canvas, #fbfaf7)" />
      </svg>
      {!iconOnly && (
        <span>
          huddleup<span className="mp-logo-dot">.</span>
        </span>
      )}
    </span>
  );
}

export const MeetPilotLogo = HuddleUpLogo;
