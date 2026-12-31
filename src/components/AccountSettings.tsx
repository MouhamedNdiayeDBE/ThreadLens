import { useEffect, useState, type FormEvent } from 'react';
import { Icon } from './Icon';
import { useAuth } from './AuthProvider';

export function AccountSettings() {
  const { configured, user, account, updateAccount, signOut } = useAuth();
  const [displayName, setDisplayName] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    setDisplayName(account?.display_name ?? '');
  }, [account?.display_name]);

  if (!configured || !user) return null;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    setError('');
    try {
      await updateAccount({ display_name: displayName.trim() });
      setMessage('Ton profil est à jour.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossible d’enregistrer le profil.');
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    if (!window.confirm('Se déconnecter de ThreadLens sur cet appareil ? Ta bibliothèque restera associée à ton compte.')) return;
    setBusy(true);
    setError('');
    try {
      await signOut();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossible de fermer la session.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="account-settings" aria-labelledby="account-settings-title">
      <div className="account-settings-heading">
        <span className="account-settings-icon"><Icon name="user-round" size={19}/></span>
        <div><h2 id="account-settings-title">Ton compte ThreadLens</h2><p>Ton identité est vérifiée par e-mail et ta bibliothèque reste privée.</p></div>
      </div>
      <div className="account-settings-email"><Icon name="mail" size={16}/><span>{user.email}</span><span className="account-verified"><Icon name="check-circle" size={13}/> Vérifié</span></div>
      <form className="account-settings-form" onSubmit={(event) => void save(event)}>
        <label htmlFor="account-display-name">Nom affiché</label>
        <input id="account-display-name" value={displayName} onChange={(event) => setDisplayName(event.target.value)} maxLength={80} autoComplete="name" placeholder="Ton nom ou pseudo"/>
        <button className="button primary" type="submit" disabled={busy || displayName.trim() === (account?.display_name ?? '')}>{busy ? 'Enregistrement…' : 'Enregistrer le profil'}</button>
      </form>
      {message && <p className="success small" role="status">{message}</p>}
      {error && <p className="error small" role="alert">{error}</p>}
      <div className="account-settings-footer">
        <span><Icon name="shield-check" size={15}/> Session sécurisée · Supabase Auth</span>
        <button type="button" className="link-button" disabled={busy} onClick={() => void logout()}>Se déconnecter</button>
      </div>
    </section>
  );
}
