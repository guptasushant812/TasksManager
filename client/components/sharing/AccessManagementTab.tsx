'use client';
import { useState } from 'react';
import { Check, Copy, Mail, ShieldAlert, X } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { copyToClipboard } from '@/lib/sharingUtils';
import { showSuccessToast } from '@/lib/toast';
import {
  EmailDeliveryResult,
  PublicLinkConfig,
  RecipientItem,
  ShareCreationMethod,
  TemporaryShareLinkItem,
} from '@/types/sharing';
import PublicLinkSection from './PublicLinkSection';
import TemporaryLinksPanel from './TemporaryLinksPanel';
import RecipientsPanel from './RecipientsPanel';
import RecipientAccessModal from './RecipientAccessModal';
import ShareConfirmDialog from './ShareConfirmDialog';

interface AccessManagementTabProps {
  publicLink: PublicLinkConfig | null;
  publicEnabled: boolean;
  recipients: RecipientItem[];
  temporaryLinks: TemporaryShareLinkItem[];
  onPublicUpdated: (updated: PublicLinkConfig) => void;
  onRefreshAll: () => Promise<void>;
  onError: (msg: string) => void;
  onOpenCreateShare: (method: ShareCreationMethod) => void;
  onOpenRecipientDetails: (recipient: RecipientItem) => void;
  onOpenTempLinkDetails: (link: TemporaryShareLinkItem) => void;
  onRequestRevokeRecipient: (recipient: RecipientItem) => void;
  onRequestRevokeTempLink: (link: TemporaryShareLinkItem) => void;
}

export default function AccessManagementTab({
  publicLink,
  publicEnabled,
  recipients,
  temporaryLinks,
  onPublicUpdated,
  onRefreshAll,
  onError,
  onOpenCreateShare,
  onOpenRecipientDetails,
  onOpenTempLinkDetails,
  onRequestRevokeRecipient,
  onRequestRevokeTempLink,
}: AccessManagementTabProps) {
  const [accessEditState, setAccessEditState] = useState<{
    recipient: RecipientItem;
    mode: 'edit' | 'restore';
  } | null>(null);
  const [confirmAction, setConfirmAction] = useState<
    | { type: 'hide_recipient'; item: RecipientItem }
    | { type: 'hide_temp_link'; item: TemporaryShareLinkItem }
    | { type: 'regenerate_temp_link'; item: TemporaryShareLinkItem }
    | { type: 'restore_temp_link'; item: TemporaryShareLinkItem }
    | { type: 'reset_pin'; item: RecipientItem }
    | null
  >(null);
  const [busy, setBusy] = useState(false);
  const [resetPinResult, setResetPinResult] = useState<{
    name: string;
    email: string;
    pin: string;
    emailDelivery?: EmailDeliveryResult;
  } | null>(null);
  const [copiedPin, setCopiedPin] = useState(false);

  const handleConfirmedAction = async () => {
    if (!confirmAction) return;
    setBusy(true);
    try {
      if (confirmAction.type === 'hide_recipient') {
        await apiFetch(`/api/sharing/recipients/${confirmAction.item._id}/hide`, {
          method: 'POST',
        });
        setConfirmAction(null);
        await onRefreshAll();
        showSuccessToast(`${confirmAction.item.name} hidden from active list`);
      } else if (confirmAction.type === 'hide_temp_link') {
        await apiFetch(`/api/sharing/temporary-links/${confirmAction.item._id}/hide`, {
          method: 'POST',
        });
        setConfirmAction(null);
        await onRefreshAll();
        showSuccessToast('Temporary link hidden from list');
      } else if (confirmAction.type === 'regenerate_temp_link') {
        await apiFetch(`/api/sharing/temporary-links/${confirmAction.item._id}/regenerate`, {
          method: 'POST',
        });
        setConfirmAction(null);
        await onRefreshAll();
        showSuccessToast('Temporary link regenerated');
      } else if (confirmAction.type === 'restore_temp_link') {
        await apiFetch(`/api/sharing/temporary-links/${confirmAction.item._id}/restore`, {
          method: 'POST',
        });
        setConfirmAction(null);
        await onRefreshAll();
        showSuccessToast('Temporary link unrevoked');
      } else if (confirmAction.type === 'reset_pin') {
        const res = await apiFetch<{
          pin: string;
          generatedPin: string;
          emailDelivery?: EmailDeliveryResult;
        }>(`/api/sharing/recipients/${confirmAction.item._id}/regenerate-pin`, {
          method: 'POST',
        });
        setResetPinResult({
          name: confirmAction.item.name,
          email: confirmAction.item.email,
          pin: res.generatedPin || res.pin,
          emailDelivery: res.emailDelivery,
        });
        setConfirmAction(null);
        await onRefreshAll();
        showSuccessToast(`New Access PIN generated for ${confirmAction.item.name}`);
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
      {resetPinResult && (
        <div
          className="share-card-enter"
          style={{
            padding: 14,
            borderRadius: 'var(--radius-md)',
            background: 'var(--accent-subtle)',
            border: '1px solid color-mix(in srgb, var(--accent) 35%, transparent)',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--accent)' }}>
              New 4-Digit Access PIN for {resetPinResult.name}
            </span>
            <button
              type="button"
              onClick={() => setResetPinResult(null)}
              aria-label="Dismiss PIN notice"
              style={{
                background: 'transparent',
                border: 'none',
                color: 'var(--text-muted)',
                cursor: 'pointer',
              }}
            >
              <X size={15} />
            </button>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span className="share-pin-display">{resetPinResult.pin}</span>
            <button
              type="button"
              onClick={async () => {
                if (await copyToClipboard(resetPinResult.pin)) {
                  setCopiedPin(true);
                  showSuccessToast('Access PIN copied');
                  setTimeout(() => setCopiedPin(false), 2000);
                }
              }}
              className="btn btn-ghost"
              style={{ fontSize: 12, gap: 5 }}
            >
              {copiedPin ? <Check size={13} /> : <Copy size={13} />}
              {copiedPin ? 'Copied PIN' : 'Copy PIN'}
            </button>
          </div>
          {resetPinResult.emailDelivery && (
            <div
              style={{
                fontSize: 12,
                color: 'var(--text-secondary)',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              {resetPinResult.emailDelivery.status === 'sent' ? (
                <>
                  <Mail size={13} style={{ color: 'var(--accent)' }} />
                  <span>Updated Access PIN emailed to {resetPinResult.email}.</span>
                </>
              ) : (
                <>
                  <ShieldAlert size={13} style={{ color: 'var(--medium)' }} />
                  <span>
                    Email delivery {resetPinResult.emailDelivery.status}: share the new PIN manually.
                  </span>
                </>
              )}
            </div>
          )}
        </div>
      )}

      <PublicLinkSection
        publicLink={publicLink}
        onPublicUpdated={onPublicUpdated}
        onRefreshAll={onRefreshAll}
        onError={onError}
      />

      <TemporaryLinksPanel
        links={temporaryLinks}
        publicEnabled={publicEnabled}
        onCreateTempLink={() => onOpenCreateShare('temporary_link')}
        onOpenDetails={onOpenTempLinkDetails}
        onRequestRevoke={onRequestRevokeTempLink}
        onRequestRegenerate={(item) => setConfirmAction({ type: 'regenerate_temp_link', item })}
        onRequestRestore={(item) => setConfirmAction({ type: 'restore_temp_link', item })}
        onRequestHide={(item) => setConfirmAction({ type: 'hide_temp_link', item })}
        onLinkRepaired={onRefreshAll}
      />

      <RecipientsPanel
        recipients={recipients}
        onAddPerson={() => onOpenCreateShare('private_recipient')}
        onOpenDetails={onOpenRecipientDetails}
        onEditAccess={(recipient, mode) => setAccessEditState({ recipient, mode })}
        onRequestResetPin={(item) => setConfirmAction({ type: 'reset_pin', item })}
        onRequestRevoke={onRequestRevokeRecipient}
        onRequestHide={(item) => setConfirmAction({ type: 'hide_recipient', item })}
      />

      <RecipientAccessModal
        open={accessEditState !== null}
        mode={accessEditState?.mode || 'edit'}
        recipient={accessEditState?.recipient || null}
        onClose={() => setAccessEditState(null)}
        onSuccess={async (_updated, msg) => {
          await onRefreshAll();
          showSuccessToast(msg);
        }}
        onError={onError}
      />

      <ShareConfirmDialog
        open={confirmAction !== null}
        title={
          confirmAction?.type === 'reset_pin'
            ? `Reset Access PIN for ${confirmAction.item.name}?`
            : confirmAction?.type === 'hide_recipient'
            ? `Hide ${confirmAction.item.name} from List?`
            : confirmAction?.type === 'regenerate_temp_link'
            ? 'Regenerate Temporary Link?'
            : confirmAction?.type === 'restore_temp_link'
            ? 'Unrevoke Temporary Link?'
            : 'Hide Temporary Link from List?'
        }
        description={
          confirmAction?.type === 'reset_pin'
            ? 'A new 4-digit Access PIN will be generated, the previous PIN will stop working immediately, and any active session for this person will be signed out.'
            : confirmAction?.type === 'hide_recipient'
            ? 'This removes the revoked/expired recipient from the active list while preserving all historical audit records. Re-adding the same email later creates a fresh authorization without restoring previous access automatically.'
            : confirmAction?.type === 'regenerate_temp_link'
            ? 'A new URL will be created for this temporary link, the old URL will stop working immediately, and any active visitor sessions using it will be signed out.'
            : confirmAction?.type === 'restore_temp_link'
            ? 'This restores the revoked temporary link using its exact same URL without generating a new link.'
            : 'This removes the expired/revoked link from the list while preserving its audit history in the database.'
        }
        confirmLabel={
          confirmAction?.type === 'reset_pin'
            ? 'Reset PIN'
            : confirmAction?.type === 'hide_recipient'
            ? 'Hide Person'
            : confirmAction?.type === 'regenerate_temp_link'
            ? 'Regenerate Link'
            : confirmAction?.type === 'restore_temp_link'
            ? 'Unrevoke Link'
            : 'Hide Link'
        }
        variant="amber"
        loading={busy}
        onConfirm={handleConfirmedAction}
        onCancel={() => !busy && setConfirmAction(null)}
      />
    </div>
  );
}
