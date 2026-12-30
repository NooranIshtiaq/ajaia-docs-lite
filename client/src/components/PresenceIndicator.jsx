import { useEffect, useState } from 'react';
import { api } from '../api.js';

const REFRESH_INTERVAL_MS = 15_000;

export default function PresenceIndicator({ documentId }) {
  const [users, setUsers] = useState([]);
  const [status, setStatus] = useState('connecting');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    async function heartbeat() {
      try {
        const result = await api.heartbeatPresence(documentId);
        if (active) {
          setUsers(result.users);
          setStatus('ready');
          setError('');
        }
      } catch (e) {
        if (active) {
          setStatus('error');
          setError(e.message);
        }
      }
    }

    heartbeat();
    const interval = window.setInterval(heartbeat, REFRESH_INTERVAL_MS);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [documentId]);

  const visibleUsers = users.slice(0, 3);
  const label = status === 'error'
    ? 'Presence unavailable'
    : status === 'connecting'
      ? 'Connecting…'
      : users.length === 1
        ? 'Just you'
        : `${users.length} here now`;
  const tooltip = status === 'error'
    ? error
    : users.map((user) => `${user.name}${user.isCurrentUser ? ' (you)' : ''}`).join(', ');

  return (
    <div className={`presence-indicator${status === 'error' ? ' presence-error' : ''}`}
      title={tooltip} aria-live="polite">
      <span className="presence-avatars">
        {visibleUsers.map((user, index) => (
          <span key={user.id}
            className={`presence-avatar presence-avatar-${index}${user.isCurrentUser ? ' is-self' : ''}`}
            title={`${user.name}${user.isCurrentUser ? ' (you)' : ''}`}>
            {user.name[0]?.toUpperCase()}
          </span>
        ))}
        {users.length > 3 && <span className="presence-overflow">+{users.length - 3}</span>}
        {status === 'connecting' && <span className="presence-pulse" />}
      </span>
      <span className="presence-label">{label}</span>
    </div>
  );
}
