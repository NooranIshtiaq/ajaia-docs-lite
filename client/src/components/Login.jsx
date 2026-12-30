import { useState } from 'react';
import { api } from '../api.js';
import Icon from './Icon.jsx';

const DEMO_ACCOUNTS = [
  { email: 'alice@ajaia.test', label: 'Alice', note: 'Personal workspace' },
  { email: 'bob@ajaia.test', label: 'Bob', note: 'Shared workspace' },
  { email: 'carol@ajaia.test', label: 'Carol', note: 'Shared workspace' },
];
const DEMO_PASSWORD = 'demo1234';

export default function Login({ onSignedIn }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function signIn(e, creds = { email, password }) {
    e?.preventDefault();
    setError('');
    setBusy(true);
    try {
      const { user } = await api.login(creds.email, creds.password);
      onSignedIn(user);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login">
      <section className="login-story">
        <a className="brand login-brand" href="#/">
          <span className="brand-mark"><Icon name="document" size={19} /></span>
          <span>Ajaia<span className="brand-light">Docs</span></span>
        </a>
        <div className="story-copy">
          <div className="eyebrow"><Icon name="sparkle" size={14} /> A CALMER WAY TO GET WORK DONE</div>
          <h1>Good ideas deserve<br /><span>a little space.</span></h1>
          <p>Write things down, bring your team in, and keep every important thought moving forward.</p>
        </div>
        <div className="login-preview" aria-hidden="true">
          <div className="preview-toolbar"><span /><span /><span /><i /></div>
          <div className="preview-page">
            <div className="preview-kicker">PROJECT NOTES</div>
            <div className="preview-line preview-title" />
            <div className="preview-line short" />
            <div className="preview-paragraph"><i /><i /><i /></div>
            <div className="preview-heading" />
            <div className="preview-check"><b><Icon name="check" size={11} /></b><i /></div>
            <div className="preview-check"><b><Icon name="check" size={11} /></b><i className="medium" /></div>
            <div className="preview-avatars"><span>A</span><span>B</span><span>C</span><small>Shared with your team</small></div>
          </div>
        </div>
        <div className="story-footer"><span><Icon name="check" size={15} /> Autosaved as you write</span><span><Icon name="lock" size={15} /> Shared on your terms</span></div>
      </section>

      <section className="login-panel">
        <div className="login-card">
          <div className="login-heading">
            <span className="login-icon"><Icon name="document" size={20} /></span>
            <h2>Welcome back</h2>
            <p>Sign in to continue to your workspace.</p>
          </div>
          <form onSubmit={signIn} className="stack">
            <label className="field">
              <span>Email address</span>
              <input type="email" autoComplete="username" placeholder="you@company.com" value={email}
                onChange={(e) => setEmail(e.target.value)} required />
            </label>
            <label className="field">
              <span>Password</span>
              <input type="password" autoComplete="current-password" placeholder="Enter your password" value={password}
                onChange={(e) => setPassword(e.target.value)} required />
            </label>
            {error && <p className="error login-error" role="alert">{error}</p>}
            <button className="btn btn-primary login-submit" disabled={busy}>
              {busy ? 'Signing in…' : 'Sign in'} {!busy && <Icon name="chevron" size={17} />}
            </button>
          </form>

          <div className="demo-accounts">
            <div className="demo-heading"><span>QUICK DEMO</span><span>Password <code>{DEMO_PASSWORD}</code></span></div>
            <div className="demo-grid">
              {DEMO_ACCOUNTS.map((a, index) => (
                <button key={a.email} className="demo-btn" disabled={busy}
                  onClick={() => signIn(null, { email: a.email, password: DEMO_PASSWORD })}>
                  <span className={`demo-avatar demo-avatar-${index}`}>{a.label[0]}</span>
                  <span className="demo-account-copy"><strong>{a.label}</strong><small>{a.note}</small></span>
                  <Icon name="chevron" size={15} />
                </button>
              ))}
            </div>
          </div>
          <p className="login-privacy"><Icon name="lock" size={13} /> Secure sign-in with private sessions</p>
        </div>
      </section>
    </main>
  );
}
