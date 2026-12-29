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
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div className="share-subsection-header">
        <div className="share-subsection-copy">
          <h2 className="share-subsection-title">Security &amp; Protection</h2>
          <p className="share-subsection-desc">
            Review security alerts, manage blocked visitors or emails, and set alert preferences.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-ghost share-compact-btn"
          onClick={() => void loadSecurity()}
          disabled={loading}
        >
          <RefreshCw size={13} strokeWidth={1.75} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
          <span>Refresh</span>
        </button>
      </div>

      {/* Security Alerts */}
      <section className="share-access-subsection" aria-labelledby="security-alerts-heading">
        <div className="share-subsection-header">
          <div className="share-subsection-copy">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <ShieldAlert size={15} strokeWidth={1.75} style={{ color: openIncidents.length > 0 ? 'var(--high)' : 'var(--text-muted)' }} aria-hidden="true" />
              <h3 id="security-alerts-heading" className="share-subsection-title">
                Security Alerts
              </h3>
              <span className="share-tab-count">{openIncidents.length}</span>
            </div>
            <p className="share-subsection-desc">
              Repeated attempts are grouped into one alert. Dismissing an alert does not unblock anyone.
            </p>
          </div>
        </div>

        {loading && incidents.length === 0 ? (
          <div className="share-empty-state">
            <div className="share-empty-copy">
              <p className="share-empty-desc">Checking security alerts...</p>
            </div>
          </div>
        ) : openIncidents.length === 0 ? (
          <div className="share-empty-state">
            <div className="share-empty-icon" style={{ color: 'var(--completed)' }} aria-hidden="true">
              <ShieldCheck size={16} strokeWidth={1.75} />
            </div>
            <div className="share-empty-copy">
              <p className="share-empty-title">No security alerts right now</p>
              <p className="share-empty-desc">Suspicious sign-in patterns and lockouts will appear here.</p>
            </div>
          </div>
        ) : (
          <div className="share-list-surface">
            {openIncidents.map((inc) => {
              const color = getRiskColor(inc.riskLevel);
              return (
                <div
                  key={inc._id}
                  className="share-list-row"
                  style={{ boxShadow: `inset 3px 0 0 ${color}` }}
                >
                  <div style={{ minWidth: 0, flex: '1 1 260px', display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <AlertTriangle size={14} strokeWidth={1.75} style={{ color }} aria-hidden="true" />
                      <span className="share-row-primary-text">{inc.title}</span>
                      <span
                        style={{
                          fontSize: 11,
                          fontWeight: 650,
                          padding: '2px 8px',
                          borderRadius: 999,
                          border: `1px solid ${color}`,
                          color,
                        }}
                      >
                        {inc.riskLevel} · {inc.attemptCount}x
                      </span>
                    </div>
                    <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>{inc.summary}</div>
                    <div className="share-row-meta">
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
                  <div className="share-row-actions">
                    <button
                      type="button"
                      className="btn btn-ghost share-compact-btn"
                      onClick={() => void handleDismissIncident(inc._id)}
                      disabled={busy}
                    >
                      Dismiss Alert
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Blocked Access List */}
      <section className="share-access-subsection" aria-labelledby="blocked-access-heading">
        <div className="share-subsection-header">
          <div className="share-subsection-copy">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Ban size={15} strokeWidth={1.75} style={{ color: restrictions.length > 0 ? 'var(--high)' : 'var(--text-muted)' }} aria-hidden="true" />
              <h3 id="blocked-access-heading" className="share-subsection-title">
                Blocked Access
              </h3>
              <span className="share-tab-count">{restrictions.length}</span>
            </div>
            <p className="share-subsection-desc">
              People or visitors blocked from specific links. Unblock them to allow access again.
            </p>
          </div>
        </div>

        {restrictions.length === 0 ? (
          <div className="share-empty-state">
            <div className="share-empty-icon" aria-hidden="true">
              <Ban size={16} strokeWidth={1.75} />
            </div>
            <div className="share-empty-copy">
              <p className="share-empty-title">No one is blocked right now</p>
              <p className="share-empty-desc">Blocked visitors or email recipients can be unblocked here anytime.</p>
            </div>
          </div>
        ) : (
          <div className="share-list-surface">
            {restrictions.map((r) => (
              <div key={r._id} className="share-list-row">
                <div style={{ minWidth: 0, flex: '1 1 240px' }}>
                  <div className="share-row-primary-text">
                    {r.identityDisplay || r.identityValue}
                  </div>
                  <div className="share-row-meta">
                    <span>Link: {r.linkLabel}</span>
                    <span>Reason: {r.reason}</span>
                    <span>Blocked: {r.blockedAtIST}</span>
                  </div>
                </div>
                <div className="share-row-actions">
                  <button
                    type="button"
                    className="btn btn-ghost share-compact-btn"
                    onClick={() => setUnblockTarget(r)}
                  >
                    <Unlock size={13} strokeWidth={1.75} aria-hidden="true" />
                    <span>Unblock</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Security Preferences */}
      <section className="share-access-subsection" aria-labelledby="security-prefs-heading">
        <div className="share-subsection-header">
          <div className="share-subsection-copy">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Mail size={15} strokeWidth={1.75} style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
              <h3 id="security-prefs-heading" className="share-subsection-title">
                Security Preferences
              </h3>
            </div>
            <p className="share-subsection-desc">
              Configure automatic temporary protection and critical security alert emails.
            </p>
          </div>
        </div>

        <div className="share-list-surface">
          <div className="share-pref-row">
            <div style={{ minWidth: 0 }}>
              <div id="security-email-alerts-label" style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--text-primary)' }}>
                Email alerts for critical security incidents
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 2 }}>
                Send an immediate email when a critical security incident is detected.
              </div>
            </div>
            <button
              id="security-email-alerts"
              type="button"
              role="switch"
              aria-checked={prefs.securityEmailAlerts}
              aria-labelledby="security-email-alerts-label"
              onClick={() => setPrefs((p) => ({ ...p, securityEmailAlerts: !p.securityEmailAlerts }))}
              className="share-toggle-switch"
              data-checked={prefs.securityEmailAlerts ? 'true' : 'false'}
            >
              <span className="share-toggle-thumb" />
            </button>
          </div>

          {prefs.securityEmailAlerts && (
            <div className="share-pref-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
              <label htmlFor="security-alert-email" className="share-field-label" style={{ marginBottom: 0 }}>
                Security alert email (optional — defaults to primary escalation manager)
              </label>
              <input
                id="security-alert-email"
                name="securityAlertEmail"
                type="email"
                className="input"
                placeholder="security@company.com"
                value={prefs.securityAlertEmail}
                onChange={(e) => setPrefs((p) => ({ ...p, securityAlertEmail: e.target.value }))}
                style={{ maxWidth: 380, width: '100%' }}
              />
            </div>
          )}

          <div className="share-pref-row">
            <div style={{ minWidth: 0 }}>
              <div id="security-auto-protect-label" style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--text-primary)' }}>
                Automatic temporary protection on high risk
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 2 }}>
                Temporarily pause sign-in attempts after repeated wrong PINs. Never blocks anyone permanently on its own.
              </div>
            </div>
            <button
              id="security-auto-protect"
              type="button"
              role="switch"
              aria-checked={prefs.autoProtectOnHighRisk}
              aria-labelledby="security-auto-protect-label"
              onClick={() => setPrefs((p) => ({ ...p, autoProtectOnHighRisk: !p.autoProtectOnHighRisk }))}
              className="share-toggle-switch"
              data-checked={prefs.autoProtectOnHighRisk ? 'true' : 'false'}
            >
              <span className="share-toggle-thumb" />
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button
            type="button"
            className="btn share-primary-btn"
            onClick={() => void handleSavePrefs()}
            disabled={savingPrefs}
          >
            {savingPrefs ? <RefreshCw size={14} className="animate-spin" aria-hidden="true" /> : <Save size={14} strokeWidth={1.75} aria-hidden="true" />}
            <span>{savingPrefs ? 'Saving…' : 'Save Security Settings'}</span>
          </button>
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
