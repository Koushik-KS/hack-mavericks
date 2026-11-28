import { Link } from 'react-router-dom';
import { FiArrowLeft, FiCompass } from 'react-icons/fi';

export function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#F3E4C8] px-4 text-center">
      <div className="max-w-md rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-8 shadow-sm">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-violet-500/30 bg-violet-500/12 text-violet-700">
          <FiCompass className="h-6 w-6" aria-hidden="true" />
        </div>
        <h1 className="mt-5 text-2xl font-semibold text-[#171411]">Page not found</h1>
        <p className="mt-2 text-sm text-[#625644]">
          The page you are looking for does not exist or has been moved.
        </p>
        <Link
          to="/dashboard"
          className="mt-6 inline-flex items-center gap-2 rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-violet-500"
        >
          <FiArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Back to Dashboard</span>
        </Link>
      </div>
    </div>
  );
}
