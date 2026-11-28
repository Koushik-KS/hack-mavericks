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
    badgeClass: 'border-[#D4BE9D] bg-[#FAEFDD] text-[#625644]',
    icon: FiClock,
    spin: false,
  },
  uploading: {
    label: 'Uploading',
    badgeClass: 'border-blue-500/35 bg-blue-500/15 text-blue-800',
    icon: FiUploadCloud,
    spin: false,
  },
  uploaded: {
    label: 'Uploaded',
    badgeClass: 'border-blue-500/35 bg-blue-500/15 text-blue-800',
    icon: FiLoader,
    spin: true,
  },
  extracting: {
    label: 'Extracting Text',
    badgeClass: 'border-violet-500/35 bg-violet-500/15 text-violet-800',
    icon: FiLoader,
    spin: true,
  },
  analyzing: {
    label: 'Analyzing with AI',
    badgeClass: 'border-indigo-500/35 bg-indigo-500/15 text-indigo-800',
    icon: FiLoader,
    spin: true,
  },
  completed: {
    label: 'Completed',
    badgeClass: 'border-teal-600/35 bg-teal-500/15 text-teal-800',
    icon: FiCheckCircle,
    spin: false,
  },
  failed: {
    label: 'Failed',
    badgeClass: 'border-rose-500/35 bg-rose-500/15 text-rose-800',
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
