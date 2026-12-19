import { API_URL } from '../api';
import React, { useState, useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Mail,
  Lock,
  Eye,
  EyeOff,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import BrandMark from '../components/BrandMark';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function safeNextPath(raw) {
  if (!raw || typeof raw !== 'string') return '/dashboard';
  if (!raw.startsWith('/') || raw.startsWith('//')) return '/dashboard';
  return raw;
}

const Login = () => {
  const [searchParams] = useSearchParams();
  const initialMode = searchParams.get('mode') === 'register' ? 'register' : 'login';
  const nextPath = safeNextPath(searchParams.get('next'));

  const [mode, setMode] = useState(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [touched, setTouched] = useState({ email: false, password: false });
  const navigate = useNavigate();

  const isLogin = mode === 'login';

  useEffect(() => {
    fetch(`${API_URL}/api/auth/me`, { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.user) {
          localStorage.setItem('user', JSON.stringify(data.user));
          navigate(nextPath, { replace: true });
        }
      })
      .catch(() => {});
  }, [navigate, nextPath]);

  const trimmedEmail = email.trim();
  const emailError =
    touched.email && (!trimmedEmail || !EMAIL_RE.test(trimmedEmail))
      ? 'Enter a valid email address.'
      : null;

  const passwordError =
    touched.password && !isLogin && (password.length < 10 || password.length > 72)
      ? 'Password must be 10 to 72 characters.'
      : touched.password && isLogin && !password
        ? 'Enter your password.'
        : null;

  const switchMode = (nextMode) => {
    setMode(nextMode);
    setError(null);
    setTouched({ email: false, password: false });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setTouched({ email: true, password: true });
    setError(null);

    if (!trimmedEmail || !EMAIL_RE.test(trimmedEmail)) return;
    if (!password || (!isLogin && (password.length < 10 || password.length > 72))) return;

    setSubmitting(true);
    try {
      const endpoint = isLogin ? '/api/auth/login' : '/api/auth/register';
      const res = await fetch(`${API_URL}${endpoint}`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: trimmedEmail, password }),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setError(data.error || 'Authentication failed. Check your details and try again.');
        return;
      }

      if (data.user) {
        localStorage.setItem('user', JSON.stringify(data.user));
      }
      navigate(nextPath);
    } catch {
      setError('Could not reach the server. Check your connection and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="tf-auth-page">
      {/* Minimal Auth Header */}
      <header className="tf-auth-header">
        <Link to="/" className="tf-brand">
          <BrandMark size={32} />
          <span className="tf-brand-name">ShawntyEngine</span>
        </Link>
        <Link to="/docs" className="tf-nav-link-muted">Documentation</Link>
      </header>

      {/* Centered Auth Card */}
      <main className="tf-auth-main">
        <section className="tf-auth-card">
          <div className="tf-vermilion-hairline" aria-hidden="true" />
          <div className="tf-auth-card-inner">
            <header className="tf-auth-card-head">
              <h1>{isLogin ? 'Sign in to your studio' : 'Create your studio account'}</h1>
              <p>
                {isLogin
                  ? 'Access your 2D scenes, Python scripts, and live UDP rooms.'
                  : 'Start building and hosting 2D multiplayer games in the browser.'}
              </p>
            </header>

            <div className="tf-auth-tabs" role="tablist" aria-label="Account mode">
              <button
                type="button"
                role="tab"
                aria-selected={isLogin}
                className={`tf-auth-tab${isLogin ? ' is-active' : ''}`}
                onClick={() => switchMode('login')}
              >
                Sign In
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={!isLogin}
                className={`tf-auth-tab${!isLogin ? ' is-active' : ''}`}
                onClick={() => switchMode('register')}
              >
                Create Account
              </button>
            </div>

            {error && (
              <div className="tf-alert" role="alert">
                <AlertCircle size={16} strokeWidth={1.5} aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <form className="tf-auth-form" onSubmit={handleSubmit} noValidate>
              <div className="tf-field">
                <label htmlFor="auth-email">Developer email</label>
                <div className="tf-input-icon-wrap">
                  <Mail size={16} strokeWidth={1.5} className="tf-input-left-icon" aria-hidden="true" />
                  <input
                    id="auth-email"
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    placeholder="you@studio.dev"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (error) setError(null);
                    }}
                    onBlur={() => setTouched((t) => ({ ...t, email: true }))}
                    aria-invalid={Boolean(emailError)}
                    aria-describedby={emailError ? 'auth-email-err' : undefined}
                    required
                  />
                </div>
                {emailError && (
                  <span id="auth-email-err" className="tf-field-error" role="alert">
                    <AlertCircle size={13} strokeWidth={1.5} aria-hidden="true" />
                    <span>{emailError}</span>
                  </span>
                )}
              </div>

              <div className="tf-field">
                <label htmlFor="auth-password">Password</label>
                <div className="tf-input-icon-wrap">
                  <Lock size={16} strokeWidth={1.5} className="tf-input-left-icon" aria-hidden="true" />
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={isLogin ? 'current-password' : 'new-password'}
                    placeholder={isLogin ? 'Enter your password' : '10 to 72 characters'}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (error) setError(null);
                    }}
                    onBlur={() => setTouched((t) => ({ ...t, password: true }))}
                    aria-invalid={Boolean(passwordError)}
                    aria-describedby={
                      passwordError
                        ? 'auth-password-err'
                        : !isLogin
                          ? 'auth-password-hint'
                          : undefined
                    }
                    className="has-right-btn"
                    required
                  />
                  <button
                    type="button"
                    className="tf-input-right-btn"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword
                      ? <EyeOff size={16} strokeWidth={1.5} aria-hidden="true" />
                      : <Eye size={16} strokeWidth={1.5} aria-hidden="true" />}
                  </button>
                </div>
                {passwordError ? (
                  <span id="auth-password-err" className="tf-field-error" role="alert">
                    <AlertCircle size={13} strokeWidth={1.5} aria-hidden="true" />
                    <span>{passwordError}</span>
                  </span>
                ) : !isLogin ? (
                  <span id="auth-password-hint" className="tf-field-hint">
                    Use 10 to 72 characters.
                  </span>
                ) : null}
              </div>

              <button type="submit" className="tf-btn-primary tf-btn-full" disabled={submitting}>
                {submitting && <Loader2 size={15} strokeWidth={1.75} className="se-spin" aria-hidden="true" />}
                <span>
                  {submitting
                    ? isLogin
                      ? 'Signing in…'
                      : 'Creating account…'
                    : isLogin
                      ? 'Sign In to Workspace'
                      : 'Create Account'}
                </span>
              </button>
            </form>

            <footer className="tf-auth-card-foot">
              <span>{isLogin ? 'New to ShawntyEngine?' : 'Already have an account?'}</span>
              <button
                type="button"
                className="tf-sky-link"
                onClick={() => switchMode(isLogin ? 'register' : 'login')}
              >
                {isLogin ? 'Create an account' : 'Sign in'}
              </button>
            </footer>
          </div>
        </section>
      </main>

      <footer className="tf-auth-footer">
        <span>ShawntyEngine Cloud • 2D Multiplayer Studio</span>
      </footer>
    </div>
  );
};

export default Login;
