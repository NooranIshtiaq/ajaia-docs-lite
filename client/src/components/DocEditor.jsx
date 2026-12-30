import { useCallback, useEffect, useRef, useState } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Placeholder } from '@tiptap/extension-placeholder';
import { api } from '../api.js';
import { timeAgo } from '../time.js';
import Toolbar from './Toolbar.jsx';
import ShareDialog from './ShareDialog.jsx';
import { roleLabel } from './DocList.jsx';
import Icon from './Icon.jsx';
import PresenceIndicator from './PresenceIndicator.jsx';
import { htmlToMarkdown } from '../markdown.js';

const AUTOSAVE_DELAY_MS = 800;

const STATUS_TEXT = {
  saved: 'All changes saved',
  dirty: 'Unsaved changes…',
  saving: 'Saving…',
  error: 'Couldn’t save',
  conflict: 'Out of date',
};

export default function DocEditor({ id }) {
  const [doc, setDoc] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    setDoc(null);
    setLoadError('');
    api.getDoc(id).then((r) => setDoc(r.document)).catch((e) => setLoadError(e.message));
  }, [id, reloadKey]);

  if (loadError) {
    return (
      <main className="page">
        <p className="error banner" role="alert">{loadError}</p>
        <a href="#/" className="btn btn-outline">← Back to documents</a>
      </main>
    );
  }
  if (!doc) return <main className="page muted">Loading document…</main>;
  return <LoadedEditor key={`${doc.id}-${reloadKey}`} initialDoc={doc} onReload={() => setReloadKey((k) => k + 1)} />;
}

function LoadedEditor({ initialDoc, onReload }) {
  const [doc, setDoc] = useState(initialDoc);
  const [title, setTitle] = useState(initialDoc.title);
  const [status, setStatusState] = useState('saved');
  const [saveError, setSaveError] = useState('');
  const [sharing, setSharing] = useState(false);
  const [accessRequest, setAccessRequest] = useState(initialDoc.accessRequest ?? null);
  const [accessBusy, setAccessBusy] = useState(false);
  const [accessError, setAccessError] = useState('');
  const exportMenuRef = useRef(null);
  const canEdit = doc.role !== 'viewer';

  // Autosave plumbing: edits accumulate in `pending`, are flushed after a pause,
  // and only one request is in flight at a time so versions stay in order.
  const version = useRef(initialDoc.version);
  const pending = useRef({});
  const timer = useRef(null);
  const inFlight = useRef(false);
  const statusRef = useRef('saved');
  const setStatus = (value) => {
    statusRef.current = value;
    setStatusState(value);
  };

  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    if (inFlight.current || statusRef.current === 'conflict') return;
    const patch = pending.current;
    if (Object.keys(patch).length === 0) return;
    pending.current = {};
    inFlight.current = true;
    setStatus('saving');
    try {
      const { document } = await api.updateDoc(initialDoc.id, { ...patch, version: version.current });
      version.current = document.version;
      setDoc((d) => ({ ...d, updatedAt: document.updatedAt, title: document.title }));
      setSaveError('');
      setStatus(Object.keys(pending.current).length ? 'dirty' : 'saved');
    } catch (e) {
      if (e.status === 409) {
        setStatus('conflict');
      } else {
        pending.current = { ...patch, ...pending.current }; // keep newer edits, retry later
        setSaveError(e.message);
        setStatus('error');
      }
    } finally {
      inFlight.current = false;
    }
    if (Object.keys(pending.current).length && statusRef.current === 'dirty') flush();
  }, [initialDoc.id]);

  const queueSave = useCallback((patch) => {
    Object.assign(pending.current, patch);
    if (statusRef.current !== 'conflict') setStatus('dirty');
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, AUTOSAVE_DELAY_MS);
  }, [flush]);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] }, link: { openOnClick: !canEdit } }),
      Placeholder.configure({ placeholder: 'Start writing…' }),
    ],
    content: initialDoc.content,
    editable: canEdit,
    immediatelyRender: true,
    onUpdate: ({ editor: e }) => queueSave({ content: e.getHTML() }),
  });

  // Ctrl/Cmd+S saves now; warn before leaving with unsaved edits; flush on unmount.
  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        flush();
      }
    };
    const onBeforeUnload = (e) => {
      if (Object.keys(pending.current).length || inFlight.current) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('beforeunload', onBeforeUnload);
      flush();
    };
  }, [flush]);

  function onTitleChange(e) {
    setTitle(e.target.value);
    queueSave({ title: e.target.value });
  }

  function onTitleBlur() {
    if (!title.trim()) setTitle('Untitled document');
    flush();
  }

  async function requestAccess() {
    setAccessBusy(true);
    setAccessError('');
    try {
      const result = await api.requestAccess(initialDoc.id);
      setAccessRequest(result.accessRequest);
    } catch (e) {
      setAccessError(e.message);
    } finally {
      setAccessBusy(false);
    }
  }

  function downloadMarkdown() {
    const markdown = `# ${title.trim() || 'Untitled document'}\n\n${htmlToMarkdown(editor?.getHTML() ?? doc.content)}`.trimEnd() + '\n';
    const filename = (title.trim() || 'Untitled document').replace(/[<>:"/\\|?*\x00-\x1F]/g, '-');
    const url = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${filename}.md`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    if (exportMenuRef.current) exportMenuRef.current.open = false;
  }

  function printDocument() {
    if (exportMenuRef.current) exportMenuRef.current.open = false;
    window.print();
  }

  return (
    <main className="editor-page">
      <div className="doc-header">
        <a href="#/" className="btn btn-icon back-button" title="Back to documents" aria-label="Back to documents"><Icon name="arrowLeft" size={18} /></a>
        <div className="doc-header-main">
          <h1 className="print-document-title">{title}</h1>
          <input className="title-input" value={title} onChange={onTitleChange} onBlur={onTitleBlur}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            readOnly={!canEdit} maxLength={200} aria-label="Document title" />
          <div className="doc-sub small muted">
            <span className={`badge badge-${doc.role}`}>{roleLabel(doc.role)}</span>
            {doc.role !== 'owner' && <span>Owned by {doc.owner.name}</span>}
            <span>Last edited {timeAgo(doc.updatedAt)}</span>
            {canEdit && (
              <span className={`save-status save-${status}`} aria-live="polite">
                {STATUS_TEXT[status]}
                {status === 'error' && <button className="link-btn" onClick={flush}>Retry</button>}
              </span>
            )}
          </div>
        </div>
        <div className="doc-header-actions">
          <PresenceIndicator documentId={doc.id} />
          <details className="export-menu" ref={exportMenuRef}>
            <summary className="btn btn-outline"><Icon name="download" size={16} /> Export <Icon name="chevronDown" size={14} /></summary>
            <div className="export-popover">
              <button onClick={downloadMarkdown}><Icon name="document" size={16} /><span><strong>Markdown</strong><small>Download .md file</small></span></button>
              <button onClick={printDocument}><Icon name="print" size={16} /><span><strong>PDF / Print</strong><small>Choose “Save as PDF”</small></span></button>
            </div>
          </details>
          {doc.role === 'owner' && (
            <button className="btn btn-outline editor-share" onClick={() => setSharing(true)}>
              <Icon name="share" size={17} /> Share{doc.shares.length ? ` · ${doc.shares.length}` : ''}
            </button>
          )}
        </div>
      </div>

      {canEdit && editor && <Toolbar editor={editor} />}

      {status === 'error' && <p className="error banner" role="alert">{saveError} Your edits are kept here — retry when you are back online.</p>}
      {status === 'conflict' && (
        <div className="banner warn" role="alert">
          Someone else saved a newer version of this document while you were editing.
          <button className="btn btn-outline small" onClick={onReload}>Load latest version</button>
        </div>
      )}
      {!canEdit && (
        <div className="banner info access-banner">
          <span>You have view-only access.</span>
          {accessRequest?.status === 'pending' && (
            <strong>Access request pending approval from {doc.owner.name}.</strong>
          )}
          {accessRequest?.status === 'denied' && (
            <strong>Access denied by {doc.owner.name}.</strong>
          )}
          {accessRequest?.status === 'approved' && (
            <strong>Access approved. Reload the page to start editing.</strong>
          )}
          {!accessRequest?.status && (
            <button className="btn btn-outline small" disabled={accessBusy} onClick={requestAccess}>
              {accessBusy ? 'Requesting…' : 'Request edit access'}
            </button>
          )}
          {accessRequest?.status === 'denied' && (
            <button className="btn btn-outline small" disabled={accessBusy} onClick={requestAccess}>
              {accessBusy ? 'Requesting…' : 'Request again'}
            </button>
          )}
          {accessRequest?.status === 'approved' && (
            <button className="btn btn-outline small" onClick={onReload}>Reload</button>
          )}
          {accessError && <span className="error" role="alert">{accessError}</span>}
        </div>
      )}

      <div className="paper-wrap">
        <article className="paper">
          <EditorContent editor={editor} />
        </article>
      </div>

      {sharing && (
        <ShareDialog doc={doc} onClose={() => setSharing(false)}
          onSharesChange={(shares) => setDoc((d) => ({ ...d, shares }))} />
      )}
    </main>
  );
}
