import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { FiArrowRight, FiLoader, FiLock, FiShield } from 'react-icons/fi';
import { useAuth } from '../hooks/useAuth.js';
import { extractApiError } from '../services/api.js';
import { AlertBanner } from '../components/common/AlertBanner.jsx';
import { BrandLogo } from '../components/common/BrandLogo.jsx';
import { PasswordInput } from '../components/common/PasswordInput.jsx';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function Login() {
  const { login, sessionError } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const redirectPath = location.state?.from?.pathname || '/dashboard';

  const [formData, setFormData] = useState({ email: '', password: '' });
  const [fieldErrors, setFieldErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    setFieldErrors((prev) => ({ ...prev, [name]: '' }));
    if (serverError) setServerError('');
  };

  const validate = () => {
    const errors = {};
    const trimmedEmail = formData.email.trim();

    if (!trimmedEmail) {
      errors.email = 'Email address is required.';
    } else if (!EMAIL_REGEX.test(trimmedEmail)) {
      errors.email = 'Please enter a valid email address.';
    }

    if (!formData.password) {
      errors.password = 'Password is required.';
    }

    return errors;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const errors = validate();
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    setIsSubmitting(true);
    setServerError('');

    try {
      await login({
        email: formData.email.trim(),
        password: formData.password,
      });
      navigate(redirectPath, { replace: true });
    } catch (error) {
      const parsed = extractApiError(error, 'Unable to sign in. Please check your credentials.');
      setServerError(parsed.message);
      if (parsed.fieldErrors && Object.keys(parsed.fieldErrors).length > 0) {
        setFieldErrors((prev) => ({ ...prev, ...parsed.fieldErrors }));
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col justify-center bg-[#F3E4C8] px-4 py-10 sm:px-6">
      <div className="mx-auto w-full max-w-md">
        <div className="mb-8 flex flex-col items-center text-center">
          <BrandLogo showTagline />
          <h1 className="mt-6 text-2xl font-semibold tracking-tight text-[#171411]">
            Sign in to your workspace
          </h1>
          <p className="mt-1.5 text-sm text-[#625644]">
            Access your personal learning and knowledge discovery hub.
          </p>
        </div>

        <div className="rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-6 shadow-md shadow-[#625644]/10 sm:p-7">
          {sessionError && <AlertBanner variant="error" message={sessionError} className="mb-5" />}
          {serverError && <AlertBanner variant="error" message={serverError} className="mb-5" />}

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            <div>
              <label htmlFor="login-email" className="mb-1.5 block text-sm font-medium text-[#171411]">
                Email address
              </label>
              <input
                id="login-email"
                name="email"
                type="email"
                value={formData.email}
                onChange={handleChange}
                placeholder="you@university.edu"
                autoComplete="email"
                disabled={isSubmitting}
                aria-invalid={Boolean(fieldErrors.email)}
                aria-describedby={fieldErrors.email ? 'login-email-error' : undefined}
                className={`w-full rounded-xl border bg-[#FAEFDD] px-3.5 py-2.5 text-sm text-[#171411] placeholder-[#8C7A62] transition focus:outline-none focus:ring-2 disabled:cursor-not-allowed disabled:opacity-60 ${
                  fieldErrors.email
                    ? 'border-rose-500/70 focus:border-rose-600 focus:ring-rose-500/20'
                    : 'border-[#D4BE9D] focus:border-violet-500/70 focus:ring-violet-500/20'
                }`}
              />
              {fieldErrors.email && (
                <p id="login-email-error" className="mt-1.5 text-xs text-rose-700">
                  {fieldErrors.email}
                </p>
              )}
            </div>

            <PasswordInput
              id="login-password"
              name="password"
              label="Password"
              value={formData.password}
              onChange={handleChange}
              placeholder="Enter your password"
              autoComplete="current-password"
              error={fieldErrors.password}
              disabled={isSubmitting}
            />

            <button
              type="submit"
              disabled={isSubmitting}
              className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-medium text-white shadow-xs transition hover:bg-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-400/50 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting ? (
                <>
                  <FiLoader className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Signing in...</span>
                </>
              ) : (
                <>
                  <span>Sign in</span>
                  <FiArrowRight className="h-4 w-4" aria-hidden="true" />
                </>
              )}
            </button>
          </form>

          <div className="mt-6 border-t border-[#D4BE9D] pt-5 text-center text-sm text-[#625644]">
            New to KNOWORA?{' '}
            <Link
              to="/register"
              className="font-medium text-violet-700 transition hover:text-violet-900"
            >
              Create an account
            </Link>
          </div>
        </div>

        <div className="mt-5 flex items-center justify-center gap-4 text-xs text-[#625644]">
          <span className="inline-flex items-center gap-1.5">
            <FiLock className="h-3.5 w-3.5 text-[#625644]" aria-hidden="true" />
            HttpOnly JWT Session
          </span>
          <span className="inline-flex items-center gap-1.5">
            <FiShield className="h-3.5 w-3.5 text-[#625644]" aria-hidden="true" />
            Protected Workspace
          </span>
        </div>
      </div>
    </div>
  );
}
