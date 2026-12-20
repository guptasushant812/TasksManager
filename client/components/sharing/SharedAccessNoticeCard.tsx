'use client';
import { CalendarClock, Clock, EyeOff, Link2Off, RefreshCw, ShieldOff } from 'lucide-react';

interface SharedAccessNoticeCardProps {
  message?: string | null;
  actionLabel?: string;
  onAction?: () => void;
}

export default function SharedAccessNoticeCard({
  message,
  actionLabel,
  onAction,
}: SharedAccessNoticeCardProps) {
  const msg =
    message ||
    'This link is no longer active. Please contact the workspace owner for a new link.';

  const stateConfig = /replaced|another tab or device/i.test(msg)
    ? {
        title: 'Session Replaced',
        badge: 'Replaced',
        Icon: RefreshCw,
        color: 'var(--medium)',
        bg: 'linear-gradient(180deg, rgba(245, 158, 11, 0.16), rgba(245, 158, 11, 0.06))',
        border: 'rgba(245, 158, 11, 0.35)',
        glow: '0 0 28px rgba(245, 158, 11, 0.14)',
        line: 'linear-gradient(90deg, transparent, rgba(245, 158, 11, 0.65), transparent)',
      }
    : /scheduled to begin|scheduled to become/i.test(msg)
    ? {
        title: 'Scheduled Access',
        badge: 'Scheduled',
        Icon: CalendarClock,
        color: '#60a5fa',
        bg: 'linear-gradient(180deg, rgba(96, 165, 250, 0.16), rgba(96, 165, 250, 0.06))',
        border: 'rgba(96, 165, 250, 0.35)',
        glow: '0 0 28px rgba(96, 165, 250, 0.14)',
        line: 'linear-gradient(90deg, transparent, rgba(96, 165, 250, 0.65), transparent)',
      }
    : /has expired|expired/i.test(msg)
    ? {
        title: 'Link Expired',
        badge: 'Expired',
        Icon: Clock,
        color: 'var(--medium)',
        bg: 'linear-gradient(180deg, rgba(245, 158, 11, 0.16), rgba(245, 158, 11, 0.06))',
        border: 'rgba(245, 158, 11, 0.35)',
        glow: '0 0 28px rgba(245, 158, 11, 0.14)',
        line: 'linear-gradient(90deg, transparent, rgba(245, 158, 11, 0.65), transparent)',
      }
    : /turned off|disabled/i.test(msg)
    ? {
        title: 'Sharing Turned Off',
        badge: 'Paused',
        Icon: EyeOff,
        color: 'var(--text-secondary)',
        bg: 'linear-gradient(180deg, rgba(148, 163, 184, 0.16), rgba(148, 163, 184, 0.05))',
        border: 'var(--border)',
        glow: '0 0 24px rgba(148, 163, 184, 0.1)',
        line: 'linear-gradient(90deg, transparent, rgba(148, 163, 184, 0.45), transparent)',
      }
    : /ended|revoked/i.test(msg)
    ? {
        title: 'Access Ended',
        badge: 'Ended',
        Icon: ShieldOff,
        color: 'var(--high)',
        bg: 'linear-gradient(180deg, rgba(239, 68, 68, 0.16), rgba(239, 68, 68, 0.06))',
        border: 'rgba(239, 68, 68, 0.35)',
        glow: '0 0 28px rgba(239, 68, 68, 0.14)',
        line: 'linear-gradient(90deg, transparent, rgba(239, 68, 68, 0.65), transparent)',
      }
    : {
        title: 'Link Not Active',
        badge: 'Inactive',
        Icon: Link2Off,
        color: 'var(--medium)',
        bg: 'linear-gradient(180deg, rgba(245, 158, 11, 0.16), rgba(245, 158, 11, 0.06))',
        border: 'rgba(245, 158, 11, 0.35)',
        glow: '0 0 28px rgba(245, 158, 11, 0.14)',
        line: 'linear-gradient(90deg, transparent, rgba(245, 158, 11, 0.65), transparent)',
      };

  const StateIcon = stateConfig.Icon;

  return (
    <div
      className="animate-fade-in"
      style={{
        width: '100%',
        flex: 1,
        minHeight: '100dvh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding:
          'max(20px, env(safe-area-inset-top)) max(20px, env(safe-area-inset-right)) max(20px, env(safe-area-inset-bottom)) max(20px, env(safe-area-inset-left))',
        background:
          'radial-gradient(circle at 50% 30%, rgba(16, 185, 129, 0.05), transparent 55%), var(--bg-base)',
        color: 'var(--text-primary)',
      }}
    >
      <div
        className="animate-slide-up"
        style={{
          width: '100%',
          maxWidth: 430,
          borderRadius: 16,
          background: 'var(--bg-surface)',
          border: '1px solid var(--border)',
          boxShadow:
            '0 24px 64px -12px rgba(0, 0, 0, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.04)',
          overflow: 'hidden',
          userSelect: 'none',
          WebkitUserSelect: 'none',
        }}
      >
        <div style={{ height: 2, width: '100%', background: stateConfig.line }} />

        <div
          style={{
            padding: '12px 20px',
            borderBottom: '1px solid var(--border)',
            background: 'var(--bg-elevated)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/icon-192.png"
              alt=""
              width={22}
              height={22}
              style={{ width: 22, height: 22, borderRadius: 5, objectFit: 'contain' }}
            />
            <span
              style={{
                fontSize: 14,
                fontWeight: 800,
                letterSpacing: '-0.02em',
                color: 'var(--text-primary)',
              }}
            >
              TasksManager
            </span>
          </div>

          <span
            style={{
              fontSize: 11,
              fontWeight: 700,
              padding: '3px 9px',
              borderRadius: 999,
              color: stateConfig.color,
              background: stateConfig.bg,
              border: `1px solid ${stateConfig.border}`,
            }}
          >
            {stateConfig.badge}
          </span>
        </div>

        <div
          style={{
            padding: '32px 28px 30px',
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
          }}
        >
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: 16,
              background: stateConfig.bg,
              border: `1px solid ${stateConfig.border}`,
              boxShadow: stateConfig.glow,
              color: stateConfig.color,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: 18,
            }}
          >
            <StateIcon size={25} />
          </div>

          <h1
            style={{
              margin: 0,
              fontSize: 21,
              fontWeight: 800,
              letterSpacing: '-0.02em',
              color: 'var(--text-primary)',
            }}
          >
            {stateConfig.title}
          </h1>

          <p
            style={{
              margin: '10px 0 0',
              maxWidth: 340,
              fontSize: 13.5,
              color: 'var(--text-secondary)',
              lineHeight: 1.65,
              userSelect: 'text',
              WebkitUserSelect: 'text',
            }}
          >
            {msg}
          </p>

          {actionLabel && onAction && (
            <button
              type="button"
              onClick={onAction}
              className="btn btn-primary"
              style={{
                marginTop: 18,
                background: 'var(--accent)',
                color: '#000000',
                fontWeight: 800,
                fontSize: 13,
                padding: '8px 18px',
              }}
            >
              {actionLabel}
            </button>
          )}
        </div>

        <div
          style={{
            padding: '13px 24px',
            borderTop: '1px solid var(--border)',
            background: 'var(--bg-elevated)',
            textAlign: 'center',
            fontSize: 12,
            color: 'var(--text-muted)',
            lineHeight: 1.45,
          }}
        >
          Need access? Ask the person who shared this link with you.
        </div>
      </div>
    </div>
  );
}
