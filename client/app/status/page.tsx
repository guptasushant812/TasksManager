'use client';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { BASE_URL } from '@/lib/api';
import { useVisitorPresence } from '@/hooks/useVisitorPresence';
import RecipientPinGate, { AuthenticatedRecipientInfo } from '@/components/sharing/RecipientPinGate';
import SharedStatusDashboard, { SharedTasksPayload } from '@/components/sharing/SharedStatusDashboard';
import SharedAccessNoticeCard from '@/components/sharing/SharedAccessNoticeCard';

function StatusPortalContent() {
  const [checkingSession, setCheckingSession] = useState(true);
  const [recipient, setRecipient] = useState<AuthenticatedRecipientInfo | null>(null);
  const [tasksData, setTasksData] = useState<SharedTasksPayload | null>(null);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);
  const [noticeReplaced, setNoticeReplaced] = useState(false);
  const [gateReason, setGateReason] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const hasTasksRef = useRef(false);
  hasTasksRef.current = Boolean(tasksData);

  const handleInvalidSession = useCallback(
    (status?: string, reason?: string | null, animate = false) => {
      const applyState = () => {
        setIsClosing(false);
        setRecipient(null);
        setTasksData(null);
        if (
          status === 'expired' ||
          status === 'revoked' ||
          status === 'session_replaced' ||
          status === 'scheduled'
        ) {
          setGateReason(null);
          setNoticeReplaced(status === 'session_replaced');
          setNoticeMessage(
            reason ||
              (status === 'session_replaced'
                ? 'Your session was replaced because you signed in from another tab or device.'
                : status === 'expired'
                ? 'Your access has expired. Please contact the workspace owner to request renewed access.'
                : 'Your access has ended. Please contact the workspace owner if you still need to view this board.')
          );
        } else {
          // Device logouts and PIN regenerations return cleanly to the login gate without a warning.
          setNoticeReplaced(false);
          setNoticeMessage(null);
          setGateReason(null);
        }
      };

      if (animate) {
        setIsClosing(true);
        setTimeout(applyState, 200);
      } else {
        applyState();
      }
    },
    []
  );

  const loadRecipientTasks = useCallback(
    async (recordVisit: boolean) => {
      if (recordVisit) {
        await fetch(`${BASE_URL}/api/public/recipient/visit`, {
          method: 'POST',
          credentials: 'include',
        }).catch(() => null);
      }

      const res = await fetch(`${BASE_URL}/api/public/recipient/tasks`, {
        credentials: 'include',
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        handleInvalidSession(errData.status, errData.error, hasTasksRef.current);
        return;
      }

      const data = await res.json();
      setNoticeMessage(null);
      setTasksData({
        all: data.all || [],
        today: data.today || [],
        inProgress: data.inProgress || [],
        pending: data.pending || [],
        completed: data.completed || [],
        counts: {
          all: data.counts?.all ?? data.counts?.total ?? (data.all ? data.all.length : 0),
          today: data.counts?.today ?? 0,
          inProgress: data.counts?.inProgress ?? 0,
          pending: data.counts?.pending ?? 0,
          completed: data.counts?.completed ?? 0,
        },
      });
      if (data.recipient) {
        setRecipient(data.recipient);
      }
    },
    [handleInvalidSession]
  );

  useEffect(() => {
    let active = true;
    async function bootstrap() {
      try {
        const sessionRes = await fetch(`${BASE_URL}/api/public/recipient/session`, {
          credentials: 'include',
        });
        const sessionData = await sessionRes.json().catch(() => ({ authenticated: false }));

        if (!active) return;

        if (sessionData.authenticated && sessionData.recipient) {
          setRecipient(sessionData.recipient);
          await loadRecipientTasks(true);
        } else {
          handleInvalidSession(sessionData.status, sessionData.reason, false);
        }
      } catch {
        if (active) {
          setGateReason('Unable to reach server. Please try again.');
        }
      } finally {
        if (active) setCheckingSession(false);
      }
    }
    bootstrap();
    return () => {
      active = false;
    };
  }, [loadRecipientTasks, handleInvalidSession]);

  // Live session & expiration check while the recipient dashboard is open
  useVisitorPresence({
    enabled: Boolean(recipient && tasksData),
    heartbeatPath: '/api/public/recipient/heartbeat',
    inactivePath: '/api/public/recipient/inactive',
  });

  useEffect(() => {
    if (!recipient || !tasksData) return;

    const verifyLiveSession = async () => {
      try {
        const res = await fetch(`${BASE_URL}/api/public/recipient/session`, {
          credentials: 'include',
        });
        const data = await res.json().catch(() => ({ authenticated: false }));
        if (!data.authenticated) {
          handleInvalidSession(data.status, data.reason, true);
        }
      } catch {
        // Ignore transient network errors during background polling
      }
    };

    const interval = setInterval(verifyLiveSession, 60_000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void verifyLiveSession();
    };
    window.addEventListener('focus', verifyLiveSession);
    document.addEventListener('visibilitychange', onVisibility);

    let expiryTimer: ReturnType<typeof setTimeout> | null = null;
    if (recipient.expiresAt) {
      const msUntilExpiry = new Date(recipient.expiresAt).getTime() - Date.now();
      if (msUntilExpiry <= 0) {
        void verifyLiveSession();
      } else if (msUntilExpiry < 2_147_483_647) {
        expiryTimer = setTimeout(() => void verifyLiveSession(), msUntilExpiry + 250);
      }
    }

    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', verifyLiveSession);
      document.removeEventListener('visibilitychange', onVisibility);
      if (expiryTimer) clearTimeout(expiryTimer);
    };
  }, [recipient, tasksData, handleInvalidSession]);

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel('tm_recipient_session');
    channel.onmessage = (event) => {
      if (event.data?.type === 'logged_out') {
        setRecipient(null);
        setTasksData(null);
        setNoticeMessage(null);
        setNoticeReplaced(false);
      } else if (event.data?.type === 'logged_in') {
        loadRecipientTasks(false).catch(() => null);
      }
    };
    return () => channel.close();
  }, [loadRecipientTasks]);

  const handlePinSuccess = async (authRecipient: AuthenticatedRecipientInfo) => {
    setGateReason(null);
    setNoticeMessage(null);
    setNoticeReplaced(false);
    setRecipient(authRecipient);
    setCheckingSession(true);
    try {
      await loadRecipientTasks(true);
      if (typeof BroadcastChannel !== 'undefined') {
        const channel = new BroadcastChannel('tm_recipient_session');
        channel.postMessage({ type: 'logged_in' });
        channel.close();
      }
    } finally {
      setCheckingSession(false);
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await loadRecipientTasks(false);
    } finally {
      setRefreshing(false);
    }
  };

  const handleLogout = async () => {
    await fetch(`${BASE_URL}/api/public/recipient/logout`, {
      method: 'POST',
      credentials: 'include',
    }).catch(() => null);
    setRecipient(null);
    setTasksData(null);
    setNoticeMessage(null);
    setNoticeReplaced(false);
    setGateReason(null);
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel('tm_recipient_session');
      channel.postMessage({ type: 'logged_out' });
      channel.close();
    }
  };

  if (checkingSession) {
    return (
      <div
        style={{
          width: '100%',
          flex: 1,
          minHeight: '100dvh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'var(--bg-base)',
          color: 'var(--text-secondary)',
          fontSize: 14,
        }}
      >
        Checking shared access...
      </div>
    );
  }

  if (noticeMessage) {
    return (
      <SharedAccessNoticeCard
        message={noticeMessage}
        actionLabel={noticeReplaced ? 'Sign In Again' : undefined}
        onAction={
          noticeReplaced
            ? () => {
                setNoticeMessage(null);
                setNoticeReplaced(false);
              }
            : undefined
        }
      />
    );
  }

  if (!recipient || !tasksData) {
    return <RecipientPinGate initialReason={gateReason} onSuccess={handlePinSuccess} />;
  }

  return (
    <div
      style={{
        width: '100%',
        flex: 1,
        display: 'flex',
        opacity: isClosing ? 0 : 1,
        transform: isClosing ? 'scale(0.985)' : 'scale(1)',
        transition: 'opacity 0.2s ease, transform 0.2s ease',
      }}
    >
      <SharedStatusDashboard
        accessMode="private_recipient"
        tasksData={tasksData}
        recipient={recipient}
        refreshing={refreshing}
        onRefresh={handleRefresh}
        onLogout={handleLogout}
      />
    </div>
  );
}

export default function StatusPage() {
  return (
    <Suspense
      fallback={
        <div
          style={{
            width: '100%',
            flex: 1,
            minHeight: '100dvh',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'var(--bg-base)',
            color: 'var(--text-secondary)',
            fontSize: 14,
          }}
        >
          Loading shared portal...
        </div>
      }
    >
      <StatusPortalContent />
    </Suspense>
  );
}
