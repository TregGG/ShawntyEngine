import { API_URL } from '../api';
import React, { useState, useEffect } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import { Users, Check, Clock, AlertCircle, Loader2, ArrowRight } from 'lucide-react';
import BrandMark from '../components/BrandMark';
import { editorApi } from '../editor/editorApi';

export default function Invite() {
  const { token } = useParams();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [invite, setInvite] = useState(null);
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);

  useEffect(() => {
    let alive = true;
    fetch(`${API_URL}/api/auth/me`, { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!alive) return;
        if (!data?.user) {
          navigate(`/login?next=${encodeURIComponent(`/invite/${token}`)}`, { replace: true });
          return;
        }
        return editorApi.inspectInvite(token)
          .then((info) => {
            if (!alive) return;
            setInvite(info);
            if (info.membership) {
              setResult({ status: info.membership.status, role: info.membership.role, projectId: info.projectId });
            }
          })
          .catch((err) => {
            if (alive) setError(err.message || 'Invalid or revoked invite link.');
          });
      })
      .catch(() => {
        if (alive) setError('Could not reach the server.');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => { alive = false; };
  }, [token, navigate]);

  const handleAccept = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const res = await editorApi.acceptInvite(token);
      setResult(res);
    } catch (err) {
      setError(err.message || 'Could not process invite.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="tf-auth-page">
      <header className="tf-auth-header">
        <Link to="/" className="tf-brand">
          <BrandMark size={32} />
          <span className="tf-brand-name">ShawntyEngine</span>
        </Link>
        <Link to="/dashboard" className="tf-nav-link-muted">Projects</Link>
      </header>

      <main className="tf-auth-main">
        <section className="tf-auth-card">
          <div className="tf-vermilion-hairline" aria-hidden="true" />
          <div className="tf-auth-card-inner">
            {loading ? (
              <div className="tf-auth-card-head">
                <h1>Checking invite...</h1>
                <p>Verifying collaboration link.</p>
              </div>
            ) : error ? (
              <>
                <div className="tf-alert" role="alert">
                  <AlertCircle size={16} strokeWidth={1.5} aria-hidden="true" />
                  <span>{error}</span>
                </div>
                <Link to="/dashboard" className="tf-btn-secondary tf-btn-full">
                  <span>Back to Projects</span>
                </Link>
              </>
            ) : result?.status === 'active' ? (
              <>
                <div className="tf-auth-card-head">
                  <h1>You have access</h1>
                  <p>
                    You are an approved <strong>{result.role}</strong> on <strong>{invite?.projectName}</strong>.
                  </p>
                </div>
                <Link to={`/editor/${result.projectId}`} className="tf-btn-primary tf-btn-full">
                  <Check size={16} strokeWidth={1.75} aria-hidden="true" />
                  <span>Open in Editor</span>
                </Link>
                <Link to="/dashboard" className="tf-btn-secondary tf-btn-full">
                  <span>Go to Projects</span>
                </Link>
              </>
            ) : result?.status === 'pending' ? (
              <>
                <div className="tf-auth-card-head">
                  <h1>Approval requested</h1>
                  <p>
                    Your request to join <strong>{invite?.projectName}</strong> as <strong>{result.role}</strong> is waiting for <strong>{invite?.ownerEmail}</strong> to approve it.
                  </p>
                </div>
                <div className="tf-alert" style={{ background: 'rgba(0, 76, 105, 0.3)', borderColor: 'rgba(123, 208, 255, 0.4)', color: '#C4E7FF' }}>
                  <Clock size={16} strokeWidth={1.5} aria-hidden="true" />
                  <span>Once approved, this project will appear under Collaborations in your dashboard and desktop client.</span>
                </div>
                <Link to="/dashboard" className="tf-btn-secondary tf-btn-full">
                  <span>Back to Projects</span>
                </Link>
              </>
            ) : (
              <>
                <div className="tf-auth-card-head">
                  <h1>Collaborate on {invite?.projectName}</h1>
                  <p>
                    Invited by <strong>{invite?.ownerEmail}</strong> as <strong>{invite?.role}</strong>.
                  </p>
                </div>
                <button
                  type="button"
                  className="tf-btn-primary tf-btn-full"
                  disabled={submitting}
                  onClick={handleAccept}
                >
                  {submitting
                    ? <Loader2 size={15} strokeWidth={1.75} className="se-spin" aria-hidden="true" />
                    : <Users size={16} strokeWidth={1.75} aria-hidden="true" />}
                  <span>
                    {invite?.requireApproval ? 'Request Collaborator Access' : 'Join Project'}
                  </span>
                  <ArrowRight size={15} strokeWidth={1.75} aria-hidden="true" />
                </button>
              </>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
