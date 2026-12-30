import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { navigate } from '../App.jsx';
import { timeAgo } from '../time.js';
import Icon from './Icon.jsx';

const ACCEPT = '.txt,.md,.docx';

export default function DocList({ user }) {
  const [docs, setDocs] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState('all');
  const [query, setQuery] = useState('');
  const [layout, setLayout] = useState('grid');
  const fileInput = useRef(null);

  const load = () => api.listDocs().then((result) => {
    setDocs(result);
    setError('');
  }).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  const filtered = useMemo(() => {
    if (!docs) return { owned: [], shared: [] };
    const matches = (doc) => doc.title.toLowerCase().includes(query.trim().toLowerCase());
    return {
      owned: view === 'shared' ? [] : docs.owned.filter(matches),
      shared: view === 'mine' ? [] : docs.shared.filter(matches),
    };
  }, [docs, query, view]);

  const totalCount = (docs?.owned.length ?? 0) + (docs?.shared.length ?? 0);
  const visibleCount = filtered.owned.length + filtered.shared.length;

  async function createDoc() {
    setBusy(true);
    setError('');
    try {
      const { document } = await api.createDoc();
      navigate(`/doc/${document.id}`);
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }

  async function importFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    if (file.size > 2 * 1024 * 1024) return setError('File is too large (2 MB limit).');
    setBusy(true);
    try {
      const { document } = await api.importDoc(file);
      navigate(`/doc/${document.id}`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  async function deleteDoc(doc) {
    if (!window.confirm(`Delete "${doc.title}"? People it is shared with will lose access too.`)) return;
    try {
      await api.deleteDoc(doc.id);
      await load();
    } catch (e) {
      setError(e.message);
    }
  }

  return (
    <main className="workspace">
      <aside className="workspace-sidebar">
        <div className="sidebar-label">WORKSPACE</div>
        <div className="workspace-identity">
          <span className="workspace-avatar">{user.name[0]?.toUpperCase()}</span>
          <span><strong>{user.name}'s space</strong><small>Personal workspace</small></span>
        </div>
        <div className="sidebar-label nav-caption">LIBRARY</div>
        <nav className="workspace-nav" aria-label="Document views">
          <NavItem active={view === 'all'} onClick={() => setView('all')} icon="grid" label="All documents" count={totalCount} />
          <NavItem active={view === 'mine'} onClick={() => setView('mine')} icon="document" label="My documents" count={docs?.owned.length} />
          <NavItem active={view === 'shared'} onClick={() => setView('shared')} icon="users" label="Shared with me" count={docs?.shared.length} />
        </nav>
        <div className="sidebar-note">
          <span className="note-icon"><Icon name="lock" size={16} /></span>
          <strong>Your work, safely saved</strong>
          <p>Documents save automatically and stay in your workspace.</p>
        </div>
        <div className="sidebar-footer">
          <span className="avatar">{user.name[0]?.toUpperCase()}</span>
          <span><strong>{user.name}</strong><small>{user.email}</small></span>
        </div>
      </aside>

      <div className="workspace-content">
        <section className="welcome-panel">
          <div className="welcome-copy">
            <div className="eyebrow"><Icon name="sparkle" size={14} /> YOUR WORKSPACE</div>
            <h1>Welcome back, {user.name.split(' ')[0]}</h1>
            <p>Pick up where you left off, or start something new.</p>
          </div>
          <div className="welcome-actions">
            <button className="btn btn-outline import-button" onClick={() => fileInput.current.click()} disabled={busy}>
              <Icon name="upload" size={17} /> Import file
            </button>
            <button className="btn btn-primary" onClick={createDoc} disabled={busy}>
              <Icon name="plus" size={18} /> New document
            </button>
            <input ref={fileInput} type="file" accept={ACCEPT} hidden onChange={importFile} />
          </div>
          <div className="welcome-orb orb-one" />
          <div className="welcome-orb orb-two" />
        </section>

        {error && <p className="error banner" role="alert">{error}</p>}

        <section className="library-section">
          <div className="library-heading">
            <div>
              <h2>{view === 'shared' ? 'Shared with me' : view === 'mine' ? 'My documents' : 'Your documents'}</h2>
              <p>{docs ? `${visibleCount} ${visibleCount === 1 ? 'document' : 'documents'}${query ? ' found' : ' in this view'}` : 'Your documents will appear here'}</p>
            </div>
            <div className="library-controls">
              <label className="search-field">
                <Icon name="search" size={17} />
                <input type="search" placeholder="Search documents" value={query}
                  onChange={(e) => setQuery(e.target.value)} aria-label="Search documents" />
                {query && <button className="clear-search" onClick={() => setQuery('')} aria-label="Clear search"><Icon name="close" size={15} /></button>}
              </label>
              <div className="view-toggle" aria-label="Document layout">
                <button className={layout === 'grid' ? 'selected' : ''} onClick={() => setLayout('grid')} aria-label="Grid view">
                  <Icon name="grid" size={17} />
                </button>
                <button className={layout === 'list' ? 'selected' : ''} onClick={() => setLayout('list')} aria-label="List view">
                  <Icon name="list" size={18} />
                </button>
              </div>
            </div>
          </div>

          {!docs && !error && <div className="loading-panel"><span className="loading-spinner" /> Loading your documents…</div>}
          {docs && filtered.owned.length + filtered.shared.length === 0 && (
            <div className="empty-library">
              <span className="empty-icon"><Icon name={query ? 'search' : 'document'} size={25} /></span>
              <h3>{query ? 'No matching documents' : 'A fresh page awaits'}</h3>
              <p>{query ? 'Try another search, or clear your search to see everything.' : 'Create a document or import a file to get started.'}</p>
              {!query && <button className="btn btn-primary" onClick={createDoc} disabled={busy}><Icon name="plus" size={17} /> Create a document</button>}
            </div>
          )}

          {docs && (
            <div className="document-groups">
              {filtered.owned.length > 0 && (
                <DocSection
                  title={view === 'all' ? 'Created by you' : null}
                  docs={filtered.owned}
                  layout={layout}
                  renderMeta={(d) => d.shareCount ? `Shared with ${d.shareCount} ${d.shareCount === 1 ? 'person' : 'people'}` : 'Only you'}
                  onDelete={deleteDoc}
                />
              )}
              {filtered.shared.length > 0 && (
                <DocSection
                  title={view === 'all' && filtered.owned.length ? 'Shared with you' : null}
                  docs={filtered.shared}
                  layout={layout}
                  renderMeta={(d) => `From ${d.owner.name}`}
                />
              )}
            </div>
          )}
          <p className="supported-files"><Icon name="upload" size={14} /> Import .txt, .md or .docx files up to 2 MB</p>
        </section>
      </div>
    </main>
  );
}

function NavItem({ active, onClick, icon, label, count }) {
  return (
    <button className={`nav-item${active ? ' active' : ''}`} onClick={onClick}>
      <Icon name={icon} size={18} />
      <span>{label}</span>
      <small>{count ?? 0}</small>
    </button>
  );
}

function DocSection({ title, docs, renderMeta, onDelete, layout }) {
  return (
    <section className="doc-section">
      {title && <h3 className="group-title">{title}<span>{docs.length}</span></h3>}
      <div className={`document-grid ${layout === 'list' ? 'list-layout' : ''}`}>
        {docs.map((doc, index) => (
          <article key={doc.id} className={`document-card card-accent-${index % 4}`}>
            <div className="card-topline">
              <span className={`document-type-icon type-${index % 4}`}><Icon name="document" size={19} /></span>
              <div className="card-actions">
                <span className={`badge badge-${doc.role}`}>{roleLabel(doc.role)}</span>
                {onDelete && (
                  <button className="btn btn-icon delete-button" title="Delete document" aria-label={`Delete ${doc.title}`}
                    onClick={() => onDelete(doc)}><Icon name="trash" size={16} /></button>
                )}
              </div>
            </div>
            <a href={`#/doc/${doc.id}`} className="document-card-link">
              <h3 className="doc-title">{doc.title}</h3>
              <p className="document-card-meta">{renderMeta(doc)}</p>
            </a>
            <div className="card-footer">
              <span className="card-person">
                <span className={`mini-avatar avatar-${index % 4}`}>{doc.role === 'owner' ? 'Y' : doc.owner?.name?.[0]?.toUpperCase()}</span>
                <span>{doc.role === 'owner' ? 'You' : doc.owner?.name}</span>
              </span>
              <span className="card-updated"><Icon name="clock" size={14} />{timeAgo(doc.updatedAt)}</span>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

export function roleLabel(role) {
  return { owner: 'Owner', editor: 'Can edit', viewer: 'View only' }[role];
}
