'use client';
import { getStatusBadgeConfig } from '@/lib/sharingUtils';

interface ShareStatusBadgeProps {
  status: string;
}

export default function ShareStatusBadge({ status }: ShareStatusBadgeProps) {
  const cfg = getStatusBadgeConfig(status);
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        fontSize: 11,
        fontWeight: 700,
        padding: '2px 9px',
        borderRadius: 999,
        color: cfg.color,
        background: cfg.bg,
        border: `1px solid ${cfg.border}`,
        whiteSpace: 'nowrap',
      }}
    >
      {cfg.label}
    </span>
  );
}
