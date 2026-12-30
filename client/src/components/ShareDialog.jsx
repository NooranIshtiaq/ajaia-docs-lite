import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import Icon from './Icon.jsx';

export default function ShareDialog({ doc, onClose, onSharesChange }) {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('editor');
  const [users, setUsers] = useState([]);
  const [requests, setRequests] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const dialogRef = useRef(null);

  useEffect(() => {
    dialogRef.current?.showModal();
    api.users().then((r) => setUsers(r.users)).catch(() => {});
    api.accessRequests(doc.id).then((r) => setRequests(r.requests)).catch(() => {});
  }, []);

  async function run(fn) {
    setError('');
    setBusy(true);
    try {
      const { shares } = await fn();
      onSharesChange(shares);
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function add(e) {
    e.preventDefault();
    if (await run(() => api.share(doc.id, email, role))) setEmail('');
  }

  async function resolveRequest(requestId, action) {
    setError('');
    setBusy(true);
    try {
      const result = await api.resolveAccessRequest(doc.id, requestId, action);
      setRequests(result.requests);
      onSharesChange(result.shares);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const sharedIds = new Set(doc.shares.map((s) => s.userId));
  const suggestions = users.filter((u) => !sharedIds.has(u.id));

  return (
    <dialog ref={dialogRef} className="dialog share-dialog" onClose={onClose} aria-labelledby="share-title">
      <div className="dialog-head">
        <div className="dialog-title-group">
          <span className="dialog-icon"><Icon name="share" size={19} /></span>
          <span><h2 id="share-title">Share document</h2><p>{doc.title}</p></span>
        </div>
        <button className="btn btn-icon" aria-label="Close" onClick={() => dialogRef.current.close()}><Icon name="close" size={18} /></button>
      </div>

      <form className="share-form" onSubmit={add}>
        <div className="share-input-wrap"><Icon name="mail" size={17} /><input type="email" placeholder="Add people by email" list="share-users" value={email}
          onChange={(e) => setEmail(e.target.value)} required aria-label="Email to share with" />
        </div>
        <datalist id="share-users">
          {suggestions.map((u) => <option key={u.id} value={u.email}>{u.name}</option>)}
        </datalist>
        <select value={role} onChange={(e) => setRole(e.target.value)} aria-label="Access level">
          <option value="editor">Can edit</option>
          <option value="viewer">Can view</option>
        </select>
        <button className="btn btn-primary" disabled={busy}><Icon name="share" size={16} /> Share</button>
      </form>
      {error && <p className="error" role="alert">{error}</p>}

      {requests.length > 0 && (
        <>
          <h3 className="share-section-title">Access requests <span>{requests.length}</span></h3>
          <ul className="share-list">
            {requests.map((request) => (
              <li key={request.id}>
                <span className="avatar">{request.name[0]}</span>
                <span className="share-who">
                  <strong>{request.name}</strong>
                  <span className="small muted">{request.email}</span>
                </span>
                <button className="btn btn-outline small" disabled={busy}
                  onClick={() => resolveRequest(request.id, 'deny')}>Deny</button>
                <button className="btn btn-primary small" disabled={busy}
                  onClick={() => resolveRequest(request.id, 'approve')}><Icon name="check" size={15} /> Approve</button>
              </li>
            ))}
          </ul>
        </>
      )}

      <h3 className="share-section-title">People with access</h3>
      <ul className="share-list">
        <li>
          <span className="avatar">{doc.owner.name[0]}</span>
          <span className="share-who"><strong>{doc.owner.name}</strong><span className="small muted">{doc.owner.email}</span></span>
          <span className="muted small">Owner</span>
        </li>
        {doc.shares.map((s) => (
          <li key={s.userId}>
            <span className="avatar">{s.name[0]}</span>
            <span className="share-who"><strong>{s.name}</strong><span className="small muted">{s.email}</span></span>
            <select value={s.role} disabled={busy} aria-label={`Access for ${s.name}`}
              onChange={(e) => run(() => api.share(doc.id, s.email, e.target.value))}>
              <option value="editor">Can edit</option>
              <option value="viewer">Can view</option>
            </select>
            <button className="btn btn-ghost small" disabled={busy}
              onClick={() => run(() => api.unshare(doc.id, s.userId))}>Remove</button>
          </li>
        ))}
      </ul>
      <p className="small muted">Demo users: alice@ajaia.test, bob@ajaia.test, carol@ajaia.test</p>
    </dialog>
  );
}
