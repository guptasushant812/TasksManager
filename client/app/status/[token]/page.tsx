'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { BASE_URL } from '@/lib/api';
import { useVisitorPresence } from '@/hooks/useVisitorPresence';
import RecipientPinGate, { AuthenticatedRecipientInfo } from '@/components/sharing/RecipientPinGate';
import SharedStatusDashboard, {
  PublicStatusSkeleton,
  SharedTasksPayload,
} from '@/components/sharing/SharedStatusDashboard';
import SharedAccessNoticeCard from '@/components/sharing/SharedAccessNoticeCard';

interface LinkInfo {
  mode?: string;
  expiresAt?: string | null;
  expiresAtIST?: string | null;
}

const inFlightExchanges = new Map<string, Promise<{ ok: boolean; status: number; data: any }>>();

function exchangeTokenOnce(token: string) {
  const existing = inFlightExchanges.get(token);
  if (existing) return existing;
  const req = fetch(`${BASE_URL}/api/public/links/exchange`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  })
    .then(async (res) => {
      const data = await res.json().catch(() => ({}));
      return { ok: res.ok, status: res.status, data };
    })
    .finally(() => {
      setTimeout(() => inFlightExchanges.delete(token), 500);
    });
  inFlightExchanges.set(token, req);
  return req;
}

export default function PublicStatusTokenPage() {
  const params = useParams<{ token: string }>();
  const token = params?.token || '';

  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [tasksData, setTasksData] = useState<SharedTasksPayload | null>(null);
  const [linkInfo, setLinkInfo] = useState<LinkInfo | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [isClosing, setIsClosing] = useState(false);

  const [isPrivatePortal, setIsPrivatePortal] = useState(false);
  const [recipient, setRecipient] = useState<AuthenticatedRecipientInfo | null>(null);
  const hasTasksRef = useRef(false);
  hasTasksRef.current = Boolean(tasksData);
  const lastTasksJsonRef = useRef('');
  const lastLinkInfoJsonRef = useRef('');

  const handleInvalidRecipientSession = useCallback(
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
          setErrorMessage(
            reason ||
              (status === 'session_replaced'
                ? 'Your session was replaced because you signed in from another tab or device.'
                : status === 'expired'
                ? 'Your access has expired. Please contact the workspace owner to request renewed access.'
                : 'Your access has ended. Please contact the workspace owner if you still need to view this board.')
          );
        } else {
          setErrorMessage(null);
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

  const closePublicWithNotice = useCallback((reason?: string | null, animate = true) => {
    const applyState = () => {
      setIsClosing(false);
      setTasksData(null);
      setErrorMessage(
        reason ||
          'This link is no longer active. Please contact the workspace owner for a new link.'
      );
    };

    if (animate) {
      setIsClosing(true);
      setTimeout(applyState, 200);
    } else {
      applyState();
    }
  }, []);

  const normalizeTasksPayload = (data: any): SharedTasksPayload => ({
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

  const loadPublicTasks = useCallback(async () => {
    const res = await fetch(`${BASE_URL}/api/public/links/tasks`, {
      credentials: 'include',
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      closePublicWithNotice(errData.error, hasTasksRef.current);
      return false;
    }

    const data = await res.json().catch(() => null);
    if (!data) {
      closePublicWithNotice(undefined, hasTasksRef.current);
      return false;
    }
    const normalized = normalizeTasksPayload(data);
    const nextTasksJson = JSON.stringify(normalized);
    if (nextTasksJson !== lastTasksJsonRef.current) {
      lastTasksJsonRef.current = nextTasksJson;
      setTasksData(normalized);
    }
    const nextLinkInfo = data.linkInfo || null;
    const nextLinkInfoJson = JSON.stringify(nextLinkInfo);
    if (nextLinkInfoJson !== lastLinkInfoJsonRef.current) {
      lastLinkInfoJsonRef.current = nextLinkInfoJson;
      setLinkInfo(nextLinkInfo);
    }
    setErrorMessage(null);
    return true;
  }, [closePublicWithNotice]);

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
        handleInvalidRecipientSession(errData.status, errData.error, hasTasksRef.current);
        return;
      }

      const data = await res.json().catch(() => null);
      if (!data) {
        handleInvalidRecipientSession(undefined, undefined, hasTasksRef.current);
        return;
      }
      setErrorMessage(null);
      const normalized = normalizeTasksPayload(data);
      const nextTasksJson = JSON.stringify(normalized);
      if (nextTasksJson !== lastTasksJsonRef.current) {
        lastTasksJsonRef.current = nextTasksJson;
        setTasksData(normalized);
      }
      if (data.recipient) setRecipient(data.recipient);
    },
    [handleInvalidRecipientSession]
  );

  useEffect(() => {
    let active = true;
    async function exchangeAndLoad() {
      if (!token) {
        setErrorMessage('This link is no longer active. Please contact the workspace owner for a new link.');
        setLoading(false);
        return;
      }

      try {
        const { ok: exchangeOk, data: exchangeData } = await exchangeTokenOnce(token);
        if (!active) return;

        if (exchangeData.accessMode === 'private_recipient') {
          setIsPrivatePortal(true);
          const sessionRes = await fetch(`${BASE_URL}/api/public/recipient/session`, {
            credentials: 'include',
          });
          const sessionData = await sessionRes.json().catch(() => ({ authenticated: false }));
          if (!active) return;

          if (sessionData.authenticated && sessionData.recipient) {
            setRecipient(sessionData.recipient);
            await loadRecipientTasks(true);
          } else {
            handleInvalidRecipientSession(sessionData.status, sessionData.reason, false);
          }
          setLoading(false);
          return;
        }

        if (!exchangeOk || !exchangeData.valid) {
          setErrorMessage(
            exchangeData.error ||
              'This link is no longer active. Please contact the workspace owner for a new link.'
          );
          setLoading(false);
          return;
        }

        if (exchangeData.linkInfo) {
          setLinkInfo(exchangeData.linkInfo);
        }

        await loadPublicTasks();
      } catch {
        if (active) {
          setErrorMessage('Unable to connect to the server. Please try again later.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    exchangeAndLoad();
    return () => {
      active = false;
    };
  }, [token, loadPublicTasks, loadRecipientTasks, handleInvalidRecipientSession]);

  useVisitorPresence({
    enabled: Boolean(tasksData) && (!isPrivatePortal || Boolean(recipient)),
    heartbeatPath: isPrivatePortal ? '/api/public/recipient/heartbeat' : '/api/public/links/heartbeat',
    inactivePath: isPrivatePortal ? '/api/public/recipient/inactive' : '/api/public/links/inactive',
  });

  // Live session & expiration check while the dashboard is open
  useEffect(() => {
    if (!tasksData) return;

    const verifyLive = async () => {
      try {
        if (isPrivatePortal) {
          const res = await fetch(`${BASE_URL}/api/public/recipient/session`, {
            credentials: 'include',
          });
          const data = await res.json().catch(() => ({ authenticated: false }));
          if (!data.authenticated) {
            handleInvalidRecipientSession(data.status, data.reason, true);
          }
        } else {
          const res = await fetch(`${BASE_URL}/api/public/links/session`, {
            credentials: 'include',
          });
          if (!res.ok) return;
          const data = await res.json().catch(() => null);
          if (!data || data.authenticated) return;

          // Re-verify the URL token before locking the UI; only lock if the link itself is actually invalid/disabled/blocked.
          if (token) {
            const { ok: exOk, status: exStatus, data: exData } = await exchangeTokenOnce(token);
            if (exOk && exData?.valid) {
              await loadPublicTasks();
              return;
            }
            if (exStatus === 403 || (exData && exData.valid === false)) {
              closePublicWithNotice(exData?.error || data.reason, true);
              return;
            }
            return;
          }
          closePublicWithNotice(data.reason, true);
        }
      } catch {
        // Ignore transient network errors during background polling
      }
    };

    const interval = setInterval(verifyLive, 60_000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void verifyLive();
    };
    window.addEventListener('focus', verifyLive);
    document.addEventListener('visibilitychange', onVisibility);

    let expiryTimer: ReturnType<typeof setTimeout> | null = null;
    const expiryIso = isPrivatePortal ? recipient?.expiresAt : linkInfo?.expiresAt;
    if (expiryIso) {
      const msUntilExpiry = new Date(expiryIso).getTime() - Date.now();
      if (msUntilExpiry <= 0) {
        void verifyLive();
      } else if (msUntilExpiry < 2_147_483_647) {
        expiryTimer = setTimeout(() => void verifyLive(), msUntilExpiry + 250);
      }
    }

    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', verifyLive);
      document.removeEventListener('visibilitychange', onVisibility);
      if (expiryTimer) clearTimeout(expiryTimer);
    };
  }, [
    tasksData,
    token,
    isPrivatePortal,
    recipient?.expiresAt,
    linkInfo?.expiresAt,
    handleInvalidRecipientSession,
    closePublicWithNotice,
    loadPublicTasks,
  ]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      if (isPrivatePortal) {
        await loadRecipientTasks(false);
        return;
      }
      const ok = await loadPublicTasks();
      if (!ok && token) {
        const exchangeRes = await fetch(`${BASE_URL}/api/public/links/exchange`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token }),
        });
        if (exchangeRes.ok) {
          await loadPublicTasks();
        }
      }
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    if (!isPrivatePortal || typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel('tm_recipient_session');
    channel.onmessage = (event) => {
      if (event.data?.type === 'logged_out') {
        setRecipient(null);
        setTasksData(null);
        setErrorMessage(null);
      } else if (event.data?.type === 'logged_in') {
        loadRecipientTasks(false).catch(() => null);
      }
    };
    return () => channel.close();
  }, [isPrivatePortal, loadRecipientTasks]);

  const handleRecipientLogout = async () => {
    await fetch(`${BASE_URL}/api/public/recipient/logout`, {
      method: 'POST',
      credentials: 'include',
    }).catch(() => null);
    setRecipient(null);
    setTasksData(null);
    setErrorMessage(null);
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel('tm_recipient_session');
      channel.postMessage({ type: 'logged_out' });
      channel.close();
    }
  };

  if (loading) {
    return <PublicStatusSkeleton />;
  }

  if (errorMessage) {
    const isReplaced = /replaced|another tab or device/i.test(errorMessage);
    return (
      <SharedAccessNoticeCard
        message={errorMessage}
        actionLabel={isReplaced && isPrivatePortal ? 'Sign In Again' : undefined}
        onAction={isReplaced && isPrivatePortal ? () => setErrorMessage(null) : undefined}
      />
    );
  }

  if (isPrivatePortal) {
    if (!recipient || !tasksData) {
      return (
        <RecipientPinGate
          onSuccess={async (authRecipient) => {
            setErrorMessage(null);
            setRecipient(authRecipient);
            setLoading(true);
            try {
              await loadRecipientTasks(true);
              if (typeof BroadcastChannel !== 'undefined') {
                const channel = new BroadcastChannel('tm_recipient_session');
                channel.postMessage({ type: 'logged_in' });
                channel.close();
              }
            } finally {
              setLoading(false);
            }
          }}
        />
      );
    }

    return (
      <div
        style={{
          width: '100%',
          flex: 1,
          display: 'flex',
          opacity: isClosing ? 0 : 1,
          transform: isClosing ? 'scale(0.985)' : 'none',
          transition: 'opacity 0.2s ease, transform 0.2s ease',
        }}
      >
        <SharedStatusDashboard
          accessMode="private_recipient"
          tasksData={tasksData}
          recipient={recipient}
          refreshing={refreshing}
          onRefresh={handleRefresh}
          onLogout={handleRecipientLogout}
        />
      </div>
    );
  }

  if (!tasksData) {
    return <SharedAccessNoticeCard message={errorMessage} />;
  }

  return (
    <div
      style={{
        width: '100%',
        flex: 1,
        display: 'flex',
        opacity: isClosing ? 0 : 1,
        transform: isClosing ? 'scale(0.985)' : 'none',
        transition: 'opacity 0.2s ease, transform 0.2s ease',
      }}
    >
      <SharedStatusDashboard
        accessMode="public_link"
        tasksData={tasksData}
        linkInfo={linkInfo}
        refreshing={refreshing}
        onRefresh={handleRefresh}
      />
    </div>
  );
}
