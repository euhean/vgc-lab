import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import { api } from '../api/client';
import { useAuth } from '../auth-context';

/** Account security: two-factor authentication with an authenticator app, and recovery codes. */
export default function AccountPage() {
  const { user, reloadUser } = useAuth();
  // Recovery codes are shown once, right after they are created.
  const [codes, setCodes] = useState<string[] | null>(null);

  const showCodes = async (created: string[]) => {
    setCodes(created);
    await reloadUser();
  };

  return (
    <div className="stack account">
      <div className="row">
        <Link to="/" className="ghost button">←</Link>
        <h2>Account</h2>
      </div>
      <p className="muted">{user!.username} · {user!.email}</p>

      {codes && <RecoveryCodes codes={codes} onDone={() => setCodes(null)} />}

      <section className="card stack">
        <div className="row between wrap">
          <h3>Two-factor authentication</h3>
          <span className={user!.two_factor_enabled ? 'badge-on' : 'muted'}>{user!.two_factor_enabled ? 'On' : 'Off'}</span>
        </div>
        <p className="muted small">
          Logging in also asks for a 6-digit code from an authenticator app on your phone, such as Google Authenticator,
          Microsoft Authenticator or Authy. A stolen password is then not enough to get into your account.
        </p>
        {user!.two_factor_enabled
          ? <TurnOff onDone={reloadUser} />
          : <SetUp onEnabled={showCodes} />}
      </section>

      <section className="card stack">
        <h3>Recovery codes</h3>
        <p className="muted small">
          Single-use codes to reset a forgotten password, or to log in without your phone. Keep them somewhere safe:
          without them, a forgotten password can&apos;t be recovered.
        </p>
        <p><strong>{user!.recovery_codes_left}</strong> unused codes.</p>
        <PasswordAction
          label={user!.recovery_codes_left > 0 ? 'Generate new codes' : 'Generate codes'}
          note={user!.recovery_codes_left > 0 ? 'Your current codes will stop working.' : ''}
          run={async (password) => showCodes((await api.generateRecoveryCodes(password)).recovery_codes)}
        />
      </section>
    </div>
  );
}

/** Asks for the password before a sensitive change, then runs it. */
function PasswordAction({ label, note, run }: { label: string; note: string; run: (password: string) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  if (!open) return <button className="ghost" onClick={() => setOpen(true)}>{label}</button>;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await run(password);
      setOpen(false);
      setPassword('');
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <form className="stack tight" onSubmit={submit}>
      <label>Confirm with your password{note && ` · ${note}`}
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoFocus />
      </label>
      {error && <p className="error small">{error}</p>}
      <div className="row">
        <button type="submit">{label}</button>
        <button type="button" className="ghost" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </form>
  );
}

function SetUp({ onEnabled }: { onEnabled: (codes: string[]) => Promise<void> }) {
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);

  if (!setup) return <PasswordAction label="Set up" note="" run={async (password) => setSetup(await api.setupTwoFactor(password))} />;

  return (
    <div className="stack">
      <ol className="setup-steps">
        <li>Open your authenticator app and scan this QR code.</li>
        <li>Then type the 6-digit code it shows.</li>
      </ol>
      <div className="row wrap qr-row">
        <div className="qr"><QRCodeSVG value={setup.uri} size={168} marginSize={2} title="Two-factor QR code" /></div>
        <div className="stack tight">
          <span className="muted small">Can&apos;t scan it? Enter this key in the app:</span>
          <code className="secret">{setup.secret.match(/.{1,4}/g)!.join(' ')}</code>
        </div>
      </div>
      <CodeForm
        label="Turn on"
        run={async (code) => onEnabled((await api.enableTwoFactor(code)).recovery_codes)}
      />
    </div>
  );
}

function TurnOff({ onDone }: { onDone: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  if (!open) return <button className="ghost" onClick={() => setOpen(true)}>Turn off</button>;
  return <CodeForm label="Turn off" run={async (code) => { await api.disableTwoFactor(code); await onDone(); }} />;
}

function CodeForm({ label, run }: { label: string; run: (code: string) => Promise<void> }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await run(code);
    } catch (err) {
      setError((err as Error).message);
    }
  };
  return (
    <form className="stack tight" onSubmit={submit}>
      <label>Code from the app
        <input value={code} onChange={(e) => setCode(e.target.value)} required autoFocus autoComplete="one-time-code" inputMode="numeric" />
      </label>
      {error && <p className="error small">{error}</p>}
      <div className="row"><button type="submit">{label}</button></div>
    </form>
  );
}

function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  const text = codes.join('\n');
  const download = `data:text/plain;charset=utf-8,${encodeURIComponent(`VGC Lab recovery codes\n\n${text}\n`)}`;
  return (
    <section className="card stack codes-card" role="status">
      <h3>Save your recovery codes</h3>
      <p className="small">They are shown only this once. Each one works a single time.</p>
      <ul className="recovery-codes">{codes.map((c) => <li key={c}><code>{c}</code></li>)}</ul>
      <div className="row wrap">
        <button className="ghost" onClick={async () => { await navigator.clipboard.writeText(text); setCopied(true); }}>
          {copied ? 'Copied' : 'Copy'}
        </button>
        <a className="ghost button" href={download} download="vgc-lab-recovery-codes.txt">Download</a>
        <button onClick={onDone}>I saved them</button>
      </div>
    </section>
  );
}
