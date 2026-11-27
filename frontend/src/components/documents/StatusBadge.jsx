import {
  FiAlertCircle,
  FiCheckCircle,
  FiClock,
  FiLoader,
  FiUploadCloud,
} from 'react-icons/fi';

export const DOCUMENT_STATUS_META = {
  queued: {
    label: 'Queued',
    badgeClass: 'border-slate-700 bg-slate-800/70 text-slate-300',
    icon: FiClock,
    spin: false,
  },
  uploading: {
    label: 'Uploading',
    badgeClass: 'border-blue-500/30 bg-blue-500/10 text-blue-300',
    icon: FiUploadCloud,
    spin: false,
  },
  uploaded: {
    label: 'Uploaded',
    badgeClass: 'border-blue-500/30 bg-blue-500/10 text-blue-300',
    icon: FiLoader,
    spin: true,
  },
  extracting: {
    label: 'Extracting Text',
    badgeClass: 'border-violet-500/30 bg-violet-500/10 text-violet-300',
    icon: FiLoader,
    spin: true,
  },
  analyzing: {
    label: 'Analyzing with AI',
    badgeClass: 'border-indigo-500/30 bg-indigo-500/10 text-indigo-300',
    icon: FiLoader,
    spin: true,
  },
  completed: {
    label: 'Completed',
    badgeClass: 'border-teal-500/30 bg-teal-500/10 text-teal-300',
    icon: FiCheckCircle,
    spin: false,
  },
  failed: {
    label: 'Failed',
    badgeClass: 'border-rose-500/30 bg-rose-500/10 text-rose-300',
    icon: FiAlertCircle,
    spin: false,
  },
};

export function isProcessingStatus(status) {
  return ['uploaded', 'extracting', 'analyzing'].includes(status);
}

export function StatusBadge({ status }) {
  const meta = DOCUMENT_STATUS_META[status] || DOCUMENT_STATUS_META.uploaded;
  const Icon = meta.icon;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${meta.badgeClass}`}
    >
      <Icon className={`h-3 w-3 shrink-0 ${meta.spin ? 'animate-spin' : ''}`} aria-hidden="true" />
      <span>{meta.label}</span>
    </span>
  );
}

export function formatFileSize(bytes = 0) {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

export function formatDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
