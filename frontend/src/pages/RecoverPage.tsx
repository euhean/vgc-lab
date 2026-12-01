import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';

/** Forgotten password: a recovery code sets a new one. There is no email, so the codes are the only way back in. */
export default function RecoverPage() {
  const [login, setLogin] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setPending(true);
    try {
      await api.recover(login, code, password);
      setDone(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPending(false);
    }
  };

  if (done) {
    return (
      <div className="card auth" role="status">
        <h1>Password changed</h1>
        <p className="muted">Every device that was logged in has been logged out. That recovery code is now used up.</p>
        <Link to="/login" className="button">Log in</Link>
      </div>
    );
  }

  return (
    <form className="card auth" onSubmit={submit} aria-busy={pending}>
      <h1>Reset your password</h1>
      <p className="muted small">
        Use one of the recovery codes you saved from your account page. Without one, the password can&apos;t be reset.
      </p>
      <label>
        Username or email
        <input value={login} onChange={(e) => setLogin(e.target.value)} required autoFocus />
      </label>
      <label>
        Recovery code
        <input value={code} onChange={(e) => setCode(e.target.value)} required placeholder="XXXX-XXXX" />
      </label>
      <label>
        New password
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} />
      </label>
      {error && <p className="error">{error}</p>}
      <button type="submit" disabled={pending}>
        {pending && <span className="spinner" aria-hidden="true" />}
        {pending ? 'Resetting…' : 'Reset password'}
      </button>
      <Link to="/login" className="ghost button">Back to log in</Link>
    </form>
  );
}
