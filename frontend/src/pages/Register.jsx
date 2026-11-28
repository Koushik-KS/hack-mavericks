import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FiArrowRight, FiCheck, FiLoader } from 'react-icons/fi';
import { useAuth } from '../hooks/useAuth.js';
import { extractApiError } from '../services/api.js';
import { AlertBanner } from '../components/common/AlertBanner.jsx';
import { BrandLogo } from '../components/common/BrandLogo.jsx';
import { PasswordInput } from '../components/common/PasswordInput.jsx';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function getPasswordStrength(password) {
  if (!password) {
    return { score: 0, label: '', barColor: 'bg-[#D4BE9D]', textColor: 'text-[#625644]' };
  }
  let score = 0;
  if (password.length >= 8) score += 1;
  if (/[A-Za-z]/.test(password) && /\d/.test(password)) score += 1;
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score += 1;
  if (/[^A-Za-z0-9]/.test(password) || password.length >= 12) score += 1;

  const levels = [
    { label: 'Weak', barColor: 'bg-rose-500', textColor: 'text-rose-700' },
    { label: 'Weak', barColor: 'bg-rose-500', textColor: 'text-rose-700' },
    { label: 'Fair', barColor: 'bg-amber-500', textColor: 'text-amber-700' },
    { label: 'Good', barColor: 'bg-blue-600', textColor: 'text-blue-700' },
    { label: 'Strong', barColor: 'bg-teal-600', textColor: 'text-teal-700' },
  ];

  return { score, ...levels[score] };
}

export function Register() {
  const { register } = useAuth();
  const navigate = useNavigate();

  const [formData, setFormData] = useState({
    name: '',
    email: '',
    password: '',
    confirmPassword: '',
  });
  const [fieldErrors, setFieldErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const strength = useMemo(() => getPasswordStrength(formData.password), [formData.password]);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    setFieldErrors((prev) => ({ ...prev, [name]: '' }));
    if (serverError) setServerError('');
  };

  const validate = () => {
    const errors = {};
    const name = formData.name.trim();
    const email = formData.email.trim();
    const password = formData.password;

    if (!name) {
      errors.name = 'Full name is required.';
    } else if (name.length < 2) {
      errors.name = 'Full name must be at least 2 characters.';
    } else if (name.length > 80) {
      errors.name = 'Full name must not exceed 80 characters.';
    }

    if (!email) {
      errors.email = 'Email address is required.';
    } else if (!EMAIL_REGEX.test(email)) {
      errors.email = 'Please enter a valid email address.';
    }

    if (!password) {
      errors.password = 'Password is required.';
    } else if (password.length < 8) {
      errors.password = 'Password must be at least 8 characters long.';
    } else if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
      errors.password = 'Password must include at least one letter and one number.';
    }

    if (!formData.confirmPassword) {
      errors.confirmPassword = 'Please confirm your password.';
    } else if (password !== formData.confirmPassword) {
      errors.confirmPassword = 'Passwords do not match.';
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
      await register({
        name: formData.name.trim(),
        email: formData.email.trim(),
        password: formData.password,
        confirmPassword: formData.confirmPassword,
      });
      setSuccessMessage('Account created. Redirecting to your dashboard...');
      navigate('/dashboard', { replace: true });
    } catch (error) {
      const parsed = extractApiError(error, 'Registration failed. Please review your details.');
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
            Create your KNOWORA account
          </h1>
          <p className="mt-1.5 text-sm text-[#625644]">
            Start organizing complex material into structured understanding.
          </p>
        </div>

        <div className="rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-6 shadow-md shadow-[#625644]/10 sm:p-7">
          {serverError && <AlertBanner variant="error" message={serverError} className="mb-5" />}
          {successMessage && (
            <AlertBanner variant="success" message={successMessage} className="mb-5" />
          )}

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            <div>
              <label htmlFor="register-name" className="mb-1.5 block text-sm font-medium text-[#171411]">
                Full name
              </label>
              <input
                id="register-name"
                name="name"
                type="text"
                value={formData.name}
                onChange={handleChange}
                placeholder="Aarav Sharma"
                autoComplete="name"
                disabled={isSubmitting}
                aria-invalid={Boolean(fieldErrors.name)}
                aria-describedby={fieldErrors.name ? 'register-name-error' : undefined}
                className={`w-full rounded-xl border bg-[#FAEFDD] px-3.5 py-2.5 text-sm text-[#171411] placeholder-[#8C7A62] transition focus:outline-none focus:ring-2 disabled:cursor-not-allowed disabled:opacity-60 ${
                  fieldErrors.name
                    ? 'border-rose-500/70 focus:border-rose-600 focus:ring-rose-500/20'
                    : 'border-[#D4BE9D] focus:border-violet-500/70 focus:ring-violet-500/20'
                }`}
              />
              {fieldErrors.name && (
                <p id="register-name-error" className="mt-1.5 text-xs text-rose-700">
                  {fieldErrors.name}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="register-email" className="mb-1.5 block text-sm font-medium text-[#171411]">
                Email address
              </label>
              <input
                id="register-email"
                name="email"
                type="email"
                value={formData.email}
                onChange={handleChange}
                placeholder="you@university.edu"
                autoComplete="email"
                disabled={isSubmitting}
                aria-invalid={Boolean(fieldErrors.email)}
                aria-describedby={fieldErrors.email ? 'register-email-error' : undefined}
                className={`w-full rounded-xl border bg-[#FAEFDD] px-3.5 py-2.5 text-sm text-[#171411] placeholder-[#8C7A62] transition focus:outline-none focus:ring-2 disabled:cursor-not-allowed disabled:opacity-60 ${
                  fieldErrors.email
                    ? 'border-rose-500/70 focus:border-rose-600 focus:ring-rose-500/20'
                    : 'border-[#D4BE9D] focus:border-violet-500/70 focus:ring-violet-500/20'
                }`}
              />
              {fieldErrors.email && (
                <p id="register-email-error" className="mt-1.5 text-xs text-rose-700">
                  {fieldErrors.email}
                </p>
              )}
            </div>

            <div>
              <PasswordInput
                id="register-password"
                name="password"
                label="Password"
                value={formData.password}
                onChange={handleChange}
                placeholder="At least 8 chars with letters & numbers"
                autoComplete="new-password"
                error={fieldErrors.password}
                disabled={isSubmitting}
              />

              {formData.password && (
                <div className="mt-2 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#625644]">Password strength</span>
                    <span className={`font-medium ${strength.textColor}`}>{strength.label}</span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {[1, 2, 3, 4].map((step) => (
                      <div
                        key={step}
                        className={`h-1 rounded-full transition-colors ${
                          strength.score >= step ? strength.barColor : 'bg-[#D4BE9D]'
                        }`}
                      />
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 pt-0.5 text-[11px] text-[#625644]">
                    <span
                      className={`inline-flex items-center gap-1 ${
                        formData.password.length >= 8 ? 'text-teal-700 font-medium' : ''
                      }`}
                    >
                      <FiCheck className="h-3 w-3" aria-hidden="true" />
                      8+ characters
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 ${
                        /[A-Za-z]/.test(formData.password) && /\d/.test(formData.password)
                          ? 'text-teal-700 font-medium'
                          : ''
                      }`}
                    >
                      <FiCheck className="h-3 w-3" aria-hidden="true" />
                      Letter & number
                    </span>
                  </div>
                </div>
              )}
            </div>

            <PasswordInput
              id="register-confirm-password"
              name="confirmPassword"
              label="Confirm password"
              value={formData.confirmPassword}
              onChange={handleChange}
              placeholder="Re-enter your password"
              autoComplete="new-password"
              error={fieldErrors.confirmPassword}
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
                  <span>Creating account...</span>
                </>
              ) : (
                <>
                  <span>Create account</span>
                  <FiArrowRight className="h-4 w-4" aria-hidden="true" />
                </>
              )}
            </button>
          </form>

          <div className="mt-6 border-t border-[#D4BE9D] pt-5 text-center text-sm text-[#625644]">
            Already have an account?{' '}
            <Link
              to="/login"
              className="font-medium text-violet-700 transition hover:text-violet-900"
            >
              Sign in
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
