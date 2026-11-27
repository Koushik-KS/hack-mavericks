import { FiLoader } from 'react-icons/fi';

export function LoadingSpinner({ label = 'Loading...', fullScreen = false }) {
  const content = (
    <div className="flex flex-col items-center justify-center gap-3 text-slate-300" role="status">
      <FiLoader className="h-6 w-6 animate-spin text-violet-400" aria-hidden="true" />
      <span className="text-sm font-medium text-slate-400">{label}</span>
    </div>
  );

  if (fullScreen) {
    return (
      <div className="flex min-h-screen w-full items-center justify-center bg-[#070913] px-4">
        {content}
      </div>
    );
  }

  return <div className="flex w-full items-center justify-center py-16">{content}</div>;
}
