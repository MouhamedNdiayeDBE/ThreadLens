import { useEffect, useState, type FormEvent } from 'react';
import { Icon } from './Icon';
import { useAuth } from './AuthProvider';

type AuthMode = 'login' | 'signup' | 'reset' | 'update';

function friendlyError(message: string): string {
  if (/invalid login credentials/i.test(message)) return 'Adresse e-mail ou mot de passe incorrect.';
  if (/user already registered/i.test(message)) return 'Cette adresse possède déjà un compte. Connecte-toi.';
  if (/password.*(weak|short)/i.test(message)) return 'Choisis un mot de passe plus robuste (8 caractères minimum).';
  if (/email not confirmed/i.test(message)) return 'Confirme ton adresse e-mail avant de te connecter.';
  if (/rate limit/i.test(message)) return 'Trop de tentatives. Réessaie un peu plus tard.';
  return message;
}

export function AuthScreen() {
  const auth = useAuth();
  const [mode, setMode] = useState<AuthMode>(auth.isRecoveringPassword ? 'update' : 'signup');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [localError, setLocalError] = useState('');

  useEffect(() => {
    if (auth.isRecoveringPassword) setMode('update');
  }, [auth.isRecoveringPassword]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLocalError('');
    setNotice('');
    if (mode !== 'update' && !email.trim()) {
      setLocalError('Saisis ton adresse e-mail.');
      return;
    }
    if (mode !== 'reset' && password.length < 8) {
      setLocalError('Le mot de passe doit contenir au moins 8 caractères.');
      return;
    }
    setBusy(true);
    try {
      if (mode === 'signup') {
        const result = await auth.signUp(email, password);
        setNotice(result.confirmationRequired
          ? 'Un e-mail de confirmation vient de partir. Confirme ton adresse, puis reviens te connecter.'
          : 'Ton compte est prêt. Ta bibliothèque personnelle est en cours de préparation.');
      } else if (mode === 'login') {
        await auth.signIn(email, password);
      } else if (mode === 'update') {
        await auth.updatePassword(password);
        setNotice('Mot de passe mis à jour. Ta bibliothèque est prête.');
      } else {
        await auth.sendPasswordReset(email);
        setNotice('Si un compte correspond à cette adresse, un lien de réinitialisation vient d’être envoyé.');
      }
    } catch (cause) {
      setLocalError(friendlyError(cause instanceof Error ? cause.message : 'Une erreur est survenue.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-screen">
      <section className="auth-layout" aria-labelledby="auth-title">
        <div className="auth-story">
          <a className="auth-brand" href="/" aria-label="ThreadLens — accueil">
            <img src="/assets/threadlens-play-icon-512.png" alt="" />
            <span>Thread<span>Lens</span></span>
          </a>
          <p className="auth-eyebrow"><i /> TA MÉMOIRE DU WEB</p>
          <h1 id="auth-title">{mode === 'login' ? 'Retrouve ton fil.' : mode === 'reset' || mode === 'update' ? 'On retrouve l’accès.' : 'Tes trouvailles ont leur place.'}</h1>
          <p className="auth-story-lead">Tes liens, tes notes et tes collections restent attachés à ton compte. Reprends ta bibliothèque sur tes appareils.</p>
          <div className="auth-object-stage" aria-hidden="true">
            <div className="auth-object-shadow" />
            <article className="auth-object-card">
              <div className="auth-object-bar"><span>THREADLENS / PRIVATE SHELF</span><i /></div>
              <div className="auth-object-icon"><Icon name="bookmark" size={21}/></div>
              <strong>Une idée à garder.</strong>
              <span className="auth-object-url">example.com / inspiration</span>
              <div className="auth-object-tags"><i>NOTE</i><i>À REVOIR</i></div>
            </article>
            <div className="auth-object-token"><Icon name="shield-check" size={15}/> ESPACE PERSONNEL</div>
          </div>
          <div className="auth-trust"><Icon name="lock" size={15}/> Un compte par personne. Une bibliothèque privée.</div>
        </div>

        <div className="auth-panel">
          <div className="auth-panel-top">
            <span className="auth-panel-step">{mode === 'signup' ? 'CRÉER UN COMPTE' : mode === 'login' ? 'BON RETOUR' : mode === 'update' ? 'NOUVEAU MOT DE PASSE' : 'RÉCUPÉRATION'}</span>
            <span className="auth-panel-secure"><Icon name="shield-check" size={14}/> CONNEXION SÉCURISÉE</span>
          </div>
          <div className="auth-heading">
            <h2>{mode === 'login' ? 'Content de te revoir.' : mode === 'reset' ? 'Réinitialiser le mot de passe' : mode === 'update' ? 'Choisis un nouveau mot de passe.' : 'Commence ta bibliothèque.'}</h2>
            <p>{mode === 'reset' ? 'Nous t’enverrons un lien à usage unique.' : mode === 'update' ? 'Choisis un mot de passe que tu n’utilises pas ailleurs.' : mode === 'login' ? 'Connecte-toi pour retrouver ton espace.' : 'Crée ton espace en moins d’une minute.'}</p>
          </div>

          <form className="auth-form" onSubmit={(event) => void submit(event)} noValidate>
            {mode !== 'update' && <>
              <label htmlFor="auth-email">Adresse e-mail</label>
              <div className="auth-input-wrap"><Icon name="mail" size={17}/><input id="auth-email" type="email" autoComplete="email" inputMode="email" placeholder="toi@exemple.com" value={email} onChange={(event) => setEmail(event.target.value)} required /></div>
            </>}
            {mode !== 'reset' && <>
              <div className="auth-password-label"><label htmlFor="auth-password">Mot de passe</label>{mode === 'login' && <button type="button" className="auth-text-button" onClick={() => { setMode('reset'); setLocalError(''); setNotice(''); }}>Oublié ?</button>}</div>
              <div className="auth-input-wrap"><Icon name="key-round" size={17}/><input id="auth-password" type={showPassword ? 'text' : 'password'} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} placeholder="8 caractères minimum" value={password} onChange={(event) => setPassword(event.target.value)} minLength={8} required /><button type="button" className="auth-reveal" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}><Icon name={showPassword ? 'eye-off' : 'eye'} size={16}/></button></div>
            </>}
            {localError && <p className="auth-message error" role="alert">{localError}</p>}
            {notice && <p className="auth-message success" role="status">{notice}</p>}
            {auth.error && <p className="auth-message error" role="alert">{auth.error}</p>}
            <button className="auth-submit" type="submit" disabled={busy}>
              {busy ? 'Un instant…' : mode === 'signup' ? 'Créer mon compte' : mode === 'login' ? 'Me connecter' : 'Envoyer le lien'}
              {!busy && <Icon name="arrow-right" size={17}/>}
            </button>
          </form>

          <div className="auth-switch">
            {mode === 'update' ? <>Le mot de passe est prêt ? <button type="button" onClick={() => { void auth.signOut(); setMode('login'); setNotice(''); setLocalError(''); }}>Revenir à la connexion</button></>
              : mode === 'signup' ? <>Déjà un compte ? <button type="button" onClick={() => { setMode('login'); setNotice(''); setLocalError(''); }}>Se connecter</button></>
              : mode === 'login' ? <>Pas encore de compte ? <button type="button" onClick={() => { setMode('signup'); setNotice(''); setLocalError(''); }}>Créer un compte</button></>
              : <>Tu as retrouvé ton mot de passe ? <button type="button" onClick={() => { setMode('login'); setNotice(''); setLocalError(''); }}>Retour à la connexion</button></>}
          </div>
          <p className="auth-legal">En continuant, tu acceptes les <a href="/terms/">conditions d’utilisation</a> et la <a href="/privacy">politique de confidentialité</a>.</p>
        </div>
      </section>
    </main>
  );
}
