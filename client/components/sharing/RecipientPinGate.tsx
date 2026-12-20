'use client';
import { useEffect, useState } from 'react';
import { Eye, EyeOff, KeyRound, Lock, Mail, ShieldAlert, Timer } from 'lucide-react';
import { BASE_URL } from '@/lib/api';

export interface AuthenticatedRecipientInfo {
  id?: string;
  name: string;
  email: string;
  expiresAt?: string | null;
  expiresAtIST?: string | null;
}

interface RecipientPinGateProps {
  initialEmail?: string;
  initialReason?: string | null;
  onSuccess: (recipient: AuthenticatedRecipientInfo) => void;
}

function formatCountdown(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  if (mins <= 0) return `${secs}s`;
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

export default function RecipientPinGate({
  initialEmail = '',
  initialReason = null,
  onSuccess,
}: RecipientPinGateProps) {
  const [email, setEmail] = useState(initialEmail);
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(initialReason);
  const [errorKind, setErrorKind] = useState<'invalid' | 'expired' | 'revoked' | 'locked' | null>(
    initialReason ? 'invalid' : null
  );
  const [lockoutSeconds, setLockoutSeconds] = useState<number>(0);

  useEffect(() => {
    setErrorMessage(initialReason);
    setErrorKind(initialReason ? 'invalid' : null);
  }, [initialReason]);

  useEffect(() => {
    if (initialEmail && !email) {
      setEmail(initialEmail);
    }
  }, [initialEmail, email]);

  useEffect(() => {
    if (lockoutSeconds <= 0) return;
    const timer = setInterval(() => {
      setLockoutSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [lockoutSeconds]);

  const handlePinChange = (value: string) => {
    const digitsOnly = value.replace(/\D/g, '').slice(0, 4);
    setPin(digitsOnly);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (lockoutSeconds > 0 || submitting) return;

    const normalizedEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setErrorKind('invalid');
      setErrorMessage('Please enter the authorized recipient email address.');
      return;
    }

    if (!/^\d{4}$/.test(pin)) {
      setErrorKind('invalid');
      setErrorMessage('Please enter your 4-digit Access PIN.');
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);
    setErrorKind(null);

    try {
      const response = await fetch(`${BASE_URL}/api/public/recipient/verify-pin`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: normalizedEmail,
          pin,
          rememberMe,
        }),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        if (response.status === 429 || data.locked) {
          const secs = Number(data.remainingSeconds) > 0 ? Number(data.remainingSeconds) : 900;
          setLockoutSeconds(secs);
          setErrorKind('locked');
          setErrorMessage(
            data.error || 'Too many failed attempts. Please wait before trying again.'
          );
          return;
        }

        if (data.status === 'revoked') {
          setErrorKind('revoked');
          setErrorMessage(
            data.error || 'Your access to this workspace has been revoked by the owner.'
          );
          return;
        }

        if (data.status === 'expired') {
          setErrorKind('expired');
          setErrorMessage(
            data.error || 'Your access period has expired. Please contact the workspace owner.'
          );
          return;
        }

        setErrorKind('invalid');
        const attemptsText =
          typeof data.remainingAttempts === 'number'
            ? ` (${data.remainingAttempts} ${
                data.remainingAttempts === 1 ? 'attempt' : 'attempts'
              } remaining)`
            : '';
        setErrorMessage(`${data.error || 'Invalid email or Access PIN.'}${attemptsText}`);
        return;
      }

      if (data.valid && data.recipient) {
        onSuccess(data.recipient);
      } else {
        setErrorKind('invalid');
        setErrorMessage('Unable to verify access. Please try again.');
      }
    } catch {
      setErrorKind('invalid');
      setErrorMessage('Network error while verifying your Access PIN. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      style={{
        width: '100%',
        flex: 1,
        minHeight: '100dvh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 'max(16px, env(safe-area-inset-top)) max(16px, env(safe-area-inset-right)) max(16px, env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left))',
        background: 'var(--bg-base)',
        color: 'var(--text-primary)',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 430,
          borderRadius: 16,
          background: 'var(--bg-surface)',
          border: '1px solid var(--border)',
          boxShadow: '0 18px 48px rgba(0, 0, 0, 0.22)',
          padding: 28,
          display: 'flex',
          flexDirection: 'column',
          gap: 18,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 12,
              background: 'rgba(16, 185, 129, 0.14)',
              border: '1px solid rgba(16, 185, 129, 0.35)',
              color: 'var(--completed)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <Lock size={20} />
          </div>
          <div>
            <h1 style={{ margin: 0, fontSize: 19, fontWeight: 700, color: 'var(--text-primary)' }}>
              TasksManager Shared Access
            </h1>
            <p style={{ margin: '3px 0 0', fontSize: 13, color: 'var(--text-secondary)' }}>
              Enter your authorized email and 4-digit Access PIN to view the shared board.
            </p>
          </div>
        </div>

        {errorMessage && (
          <div
            role="alert"
            style={{
              padding: '11px 13px',
              borderRadius: 10,
              fontSize: 13,
              display: 'flex',
              alignItems: 'flex-start',
              gap: 9,
              background:
                errorKind === 'locked' ? 'rgba(245, 158, 11, 0.12)' : 'var(--high-bg)',
              border: `1px solid ${
                errorKind === 'locked'
                  ? 'rgba(245, 158, 11, 0.35)'
                  : 'rgba(239, 68, 68, 0.35)'
              }`,
              color: errorKind === 'locked' ? 'var(--medium)' : 'var(--high)',
            }}
          >
            {errorKind === 'locked' ? (
              <Timer size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            ) : (
              <ShieldAlert size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            )}
            <div>
              <div>{errorMessage}</div>
              {lockoutSeconds > 0 && (
                <div style={{ marginTop: 4, fontWeight: 700 }}>
                  Try again in {formatCountdown(lockoutSeconds)}
                </div>
              )}
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <label
              htmlFor="recipient-gate-email"
              style={{
                display: 'block',
                fontSize: 12.5,
                fontWeight: 600,
                color: 'var(--text-secondary)',
                marginBottom: 6,
              }}
            >
              Authorized Email
            </label>
            <div style={{ position: 'relative' }}>
              <Mail
                size={15}
                style={{
                  position: 'absolute',
                  left: 12,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--text-muted)',
                }}
              />
              <input
                id="recipient-gate-email"
                type="email"
                autoComplete="email"
                required
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={lockoutSeconds > 0 || submitting}
                style={{
                  width: '100%',
                  padding: '10px 12px 10px 36px',
                  borderRadius: 9,
                  border: '1px solid var(--border)',
                  background: 'var(--bg-elevated)',
                  color: 'var(--text-primary)',
                  fontSize: 14,
                }}
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="recipient-gate-pin"
              style={{
                display: 'block',
                fontSize: 12.5,
                fontWeight: 600,
                color: 'var(--text-secondary)',
                marginBottom: 6,
              }}
            >
              4-Digit Access PIN
            </label>
            <div style={{ position: 'relative' }}>
              <KeyRound
                size={15}
                style={{
                  position: 'absolute',
                  left: 12,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--text-muted)',
                }}
              />
              <input
                id="recipient-gate-pin"
                type={showPin ? 'text' : 'password'}
                inputMode="numeric"
                pattern="\d{4}"
                maxLength={4}
                autoComplete="off"
                required
                placeholder="••••"
                value={pin}
                onChange={(e) => handlePinChange(e.target.value)}
                disabled={lockoutSeconds > 0 || submitting}
                style={{
                  width: '100%',
                  padding: '10px 40px 10px 36px',
                  borderRadius: 9,
                  border: '1px solid var(--border)',
                  background: 'var(--bg-elevated)',
                  color: 'var(--text-primary)',
                  fontSize: 18,
                  fontFamily: 'monospace',
                  letterSpacing: '0.35em',
                }}
              />
              <button
                type="button"
                onClick={() => setShowPin((prev) => !prev)}
                aria-label={showPin ? 'Hide Access PIN' : 'Show Access PIN'}
                style={{
                  position: 'absolute',
                  right: 10,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--text-muted)',
                  cursor: 'pointer',
                  padding: 4,
                }}
              >
                {showPin ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              fontSize: 13,
              color: 'var(--text-secondary)',
              cursor: 'pointer',
            }}
          >
            <input
              type="checkbox"
              checked={rememberMe}
              onChange={(e) => setRememberMe(e.target.checked)}
              disabled={lockoutSeconds > 0 || submitting}
            />
            <span>Keep me signed in on this device</span>
          </label>

          <button
            type="submit"
            disabled={lockoutSeconds > 0 || submitting}
            style={{
              marginTop: 4,
              width: '100%',
              padding: '11px 16px',
              borderRadius: 9,
              border: 'none',
              background: 'var(--completed)',
              color: '#ffffff',
              fontSize: 14,
              fontWeight: 700,
              cursor: lockoutSeconds > 0 || submitting ? 'not-allowed' : 'pointer',
              opacity: lockoutSeconds > 0 || submitting ? 0.65 : 1,
            }}
          >
            {submitting
              ? 'Verifying...'
              : lockoutSeconds > 0
              ? `Locked (${formatCountdown(lockoutSeconds)})`
              : 'Unlock Shared Board'}
          </button>
        </form>

        <div
          style={{
            paddingTop: 12,
            borderTop: '1px solid var(--border-subtle)',
            fontSize: 12,
            color: 'var(--text-muted)',
            textAlign: 'center',
          }}
        >
          Your reusable Access PIN remains valid until it expires, is regenerated, or is revoked.
        </div>
      </div>
    </div>
  );
}
