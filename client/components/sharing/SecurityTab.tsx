'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Mail,
  RefreshCw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Unlock,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { showSuccessToast } from '@/lib/toast';
import { broadcastSharingMutation } from '@/hooks/useSharingData';
import {
  AccessRestrictionItem,
  SecurityIncidentItem,
  SecurityPreferencesConfig,
} from '@/types/sharing';
import ShareConfirmDialog from './ShareConfirmDialog';

interface SecurityTabProps {
  onError: (msg: string) => void;
}

function getRiskColor(risk: SecurityIncidentItem['riskLevel']): string {
  switch (risk) {
    case 'critical':
    case 'high':
      return 'var(--high)';
    case 'medium':
      return 'var(--pending)';
    default:
      return 'var(--text-muted)';
  }
}

export default function SecurityTab({ onError }: SecurityTabProps) {
  const [incidents, setIncidents] = useState<SecurityIncidentItem[]>([]);
  const [restrictions, setRestrictions] = useState<AccessRestrictionItem[]>([]);
  const [prefs, setPrefs] = useState<SecurityPreferencesConfig>({
    securityEmailAlerts: true,
    securityAlertEmail: '',
    autoProtectOnHighRisk: true,
    failedAttemptThreshold: 5,
  });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [unblockTarget, setUnblockTarget] = useState<AccessRestrictionItem | null>(null);

  const loadSecurity = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{
        incidents: SecurityIncidentItem[];
        restrictions: AccessRestrictionItem[];
        securityPreferences: SecurityPreferencesConfig;
      }>('/api/sharing/security/overview', { silent: true });
      setIncidents(res.incidents || []);
      setRestrictions(res.restrictions || []);
      if (res.securityPreferences) setPrefs(res.securityPreferences);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to load security overview.');
    } finally {
      setLoading(false);
    }
  }, [onError]);

  useEffect(() => {
    void loadSecurity();
  }, [loadSecurity]);

  const handleDismissIncident = async (id: string) => {
    setBusy(true);
    try {
      await apiFetch(`/api/sharing/security/incidents/${id}/dismiss`, { method: 'POST' });
      showSuccessToast('Security alert dismissed (active restrictions remain intact)');
      await loadSecurity();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to dismiss alert.');
    } finally {
      setBusy(false);
    }
  };

  const handleUnblock = async () => {
    if (!unblockTarget || busy) return;
    setBusy(true);
    try {
      await apiFetch(`/api/sharing/restrictions/${unblockTarget._id}/unblock`, {
        method: 'POST',
        body: { reason: 'Unblocked by owner' },
      });
      setUnblockTarget(null);
      showSuccessToast('Access restriction removed');
      await loadSecurity();
      broadcastSharingMutation();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to unblock access.');
    } finally {
      setBusy(false);
    }
  };

  const handleSavePrefs = async () => {
    setSavingPrefs(true);
    try {
      const res = await apiFetch<{ securityPreferences: SecurityPreferencesConfig }>(
        '/api/sharing/security/preferences',
        { method: 'PUT', body: prefs }
      );
      if (res.securityPreferences) setPrefs(res.securityPreferences);
      showSuccessToast('Security preferences saved');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to save security preferences.');
    } finally {
      setSavingPrefs(false);
    }
  };

  const openIncidents = incidents.filter((i) => i.status === 'open');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h2 className="share-subsection-title" style={{ margin: 0 }}>
            Security &amp; Protection
          </h2>
          <p className="share-subsection-desc" style={{ margin: '2px 0 0' }}>
            Monitor grouped suspicious activity alerts, manage link-specific blocks, and configure security notifications.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-ghost"
          onClick={() => void loadSecurity()}
          disabled={loading}
          style={{ fontSize: 12.5, padding: '7px 12px', gap: 6 }}
        >
          <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
          Refresh
        </button>
      </div>

      {/* Security Alerts */}
      <section className="share-section-card" aria-labelledby="security-alerts-heading">
        <div className="share-section-head" style={{ marginBottom: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div className="share-section-icon" data-active={openIncidents.length > 0 ? 'true' : 'false'}>
              <ShieldAlert size={17} />
            </div>
            <div>
              <h3 id="security-alerts-heading" className="share-subsection-title" style={{ fontSize: 14.5 }}>
                Security Alerts ({openIncidents.length})
              </h3>
              <p className="share-subsection-desc">
                Repeated attempts are grouped into one incident. Dismissing an alert does not remove active restrictions.
              </p>
            </div>
          </div>
        </div>

        {loading && incidents.length === 0 ? (
          <div style={{ padding: 16, fontSize: 13, color: 'var(--text-muted)' }}>Checking security alerts...</div>
        ) : openIncidents.length === 0 ? (
          <div style={{ padding: 20, display: 'flex', alignItems: 'center', gap: 10, color: 'var(--completed)', fontSize: 13 }}>
            <ShieldCheck size={18} />
            <span>No open security alerts. All sharing links are operating normally.</span>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {openIncidents.map((inc) => {
              const color = getRiskColor(inc.riskLevel);
              return (
                <div
                  key={inc._id}
                  style={{
                    padding: '12px 14px',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--border-subtle)',
                    borderLeft: `4px solid ${color}`,
                    background: 'var(--bg-elevated)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <AlertTriangle size={14} style={{ color }} />
                      <span style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-primary)' }}>
                        {inc.title}
                      </span>
                      <span
                        style={{
                          fontSize: 10.5,
                          fontWeight: 700,
                          textTransform: 'uppercase',
                          padding: '2px 7px',
                          borderRadius: 999,
                          border: `1px solid ${color}`,
                          color,
                        }}
                      >
                        {inc.riskLevel} · {inc.attemptCount}x
                      </span>
                    </div>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => void handleDismissIncident(inc._id)}
                      disabled={busy}
                      style={{ fontSize: 11.5, padding: '4px 9px' }}
                    >
                      Dismiss Alert
                    </button>
                  </div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>{inc.summary}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted)', display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                    {inc.affectedLinkLabel && <span>Scope: {inc.affectedLinkLabel}</span>}
                    {inc.evidence && <span>Evidence: {inc.evidence}</span>}
                    {inc.autoProtectionApplied && (
                      <span style={{ color: 'var(--pending)' }}>
                        Protection: {inc.autoProtectionReason || 'Temporary cooldown active'}
                      </span>
                    )}
                    <span>Last seen: {inc.lastSeenAtIST}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Blocked Access List */}
      <section className="share-section-card" aria-labelledby="blocked-access-heading">
        <div className="share-section-head" style={{ marginBottom: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div className="share-section-icon">
              <Ban size={17} />
            </div>
            <div>
              <h3 id="blocked-access-heading" className="share-subsection-title" style={{ fontSize: 14.5 }}>
                Blocked Access ({restrictions.length})
              </h3>
              <p className="share-subsection-desc">
                Link-specific persistent blocks. Unblocking restores eligibility for that link.
              </p>
            </div>
          </div>
        </div>

        {restrictions.length === 0 ? (
          <div style={{ padding: 16, fontSize: 13, color: 'var(--text-muted)' }}>
            No visitors or recipients are currently blocked.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {restrictions.map((r) => (
              <div
                key={r._id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  padding: '12px 14px',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border-subtle)',
                  background: 'var(--bg-elevated)',
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ minWidth: 0, flex: '1 1 240px' }}>
                  <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-primary)' }}>
                    {r.identityDisplay || r.identityValue}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 3 }}>
                    Link: {r.linkLabel} · Reason: {r.reason} · Blocked: {r.blockedAtIST}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setUnblockTarget(r)}
                  style={{ fontSize: 12, gap: 5, padding: '6px 10px' }}
                >
                  <Unlock size={13} />
                  Unblock
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Security Preferences */}
      <section className="share-section-card" aria-labelledby="security-prefs-heading">
        <div className="share-section-head" style={{ marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div className="share-section-icon">
              <Mail size={17} />
            </div>
            <div>
              <h3 id="security-prefs-heading" className="share-subsection-title" style={{ fontSize: 14.5 }}>
                Security Preferences
              </h3>
              <p className="share-subsection-desc">
                Configure automatic temporary protection and critical security alert emails.
              </p>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, cursor: 'pointer' }}>
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--text-primary)' }}>
                Email Alerts for Critical Security Incidents
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                Send an immediate email when a critical security incident is detected.
              </div>
            </div>
            <input
              type="checkbox"
              checked={prefs.securityEmailAlerts}
              onChange={(e) => setPrefs((p) => ({ ...p, securityEmailAlerts: e.target.checked }))}
            />
          </label>

          {prefs.securityEmailAlerts && (
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                Security Alert Email (optional — defaults to primary escalation manager)
              </label>
              <input
                type="email"
                className="input"
                placeholder="security@company.com"
                value={prefs.securityAlertEmail}
                onChange={(e) => setPrefs((p) => ({ ...p, securityAlertEmail: e.target.value }))}
                style={{ maxWidth: 360, width: '100%' }}
              />
            </div>
          )}

          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, cursor: 'pointer' }}>
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--text-primary)' }}>
                Automatic Temporary Protection on High Risk
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                Apply temporary cooldowns when repeated failed verification attempts occur. Never creates permanent bans silently.
              </div>
            </div>
            <input
              type="checkbox"
              checked={prefs.autoProtectOnHighRisk}
              onChange={(e) => setPrefs((p) => ({ ...p, autoProtectOnHighRisk: e.target.checked }))}
            />
          </label>

          <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: 4 }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void handleSavePrefs()}
              disabled={savingPrefs}
              style={{ fontSize: 12.5, padding: '8px 16px', gap: 6 }}
            >
              {savingPrefs ? <RefreshCw size={13} className="animate-spin" /> : <Save size={13} />}
              {savingPrefs ? 'Saving…' : 'Save Security Settings'}
            </button>
          </div>
        </div>
      </section>

      <ShareConfirmDialog
        open={unblockTarget !== null}
        title="Unblock Access?"
        description={`Allow ${unblockTarget?.identityDisplay || 'this identity'} to access ${unblockTarget?.linkLabel || 'this link'} again?`}
        confirmLabel="Unblock Access"
        variant="amber"
        loading={busy}
        onConfirm={() => void handleUnblock()}
        onCancel={() => !busy && setUnblockTarget(null)}
      />
    </div>
  );
}
