import { useEffect, useState } from 'react';
import { api } from './api.js';
import Login from './components/Login.jsx';
import DocList from './components/DocList.jsx';
import DocEditor from './components/DocEditor.jsx';
import Icon from './components/Icon.jsx';

/** Hash routing keeps the app a single static bundle: #/ or #/doc/:id */
function parseRoute() {
  const match = window.location.hash.match(/^#\/doc\/(\d+)/);
  return match ? { page: 'doc', id: Number(match[1]) } : { page: 'list' };
}

export function navigate(path) {
  window.location.hash = path;
}

export default function App() {
  const [user, setUser] = useState(undefined); // undefined = still checking
  const [route, setRoute] = useState(parseRoute);

  useEffect(() => {
    api.me().then((r) => setUser(r.user)).catch(() => setUser(null));
    const onHash = () => setRoute(parseRoute());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  async function signOut() {
    await api.logout().catch(() => {});
    setUser(null);
    navigate('/');
  }

  if (user === undefined) return <div className="center muted">Loading…</div>;
  if (!user) return <Login onSignedIn={setUser} />;

  return (
    <div className="app">
      <header className="topbar">
        <a className="brand" href="#/" aria-label="Ajaia Docs workspace">
          <span className="brand-mark"><Icon name="document" size={19} /></span>
          <span>Ajaia<span className="brand-light">Docs</span></span>
        </a>
        <div className="topbar-context">
          <span className="context-divider" />
          <span>Workspace</span>
          {route.page === 'doc' && <><Icon name="chevron" size={14} /><span>Document</span></>}
        </div>
        <div className="topbar-right">
          <span className="user-chip" title={user.email}>
            <span className="avatar" aria-hidden>{user.name[0]?.toUpperCase()}</span>
            <span>Hi, {user.name}</span>
          </span>
          <button className="btn btn-ghost sign-out" onClick={signOut} title="Sign out">
            <Icon name="logout" size={16} /><span>Sign out</span>
          </button>
        </div>
      </header>
      {route.page === 'doc'
        ? <DocEditor key={route.id} id={route.id} />
        : <DocList user={user} />}
    </div>
  );
}
