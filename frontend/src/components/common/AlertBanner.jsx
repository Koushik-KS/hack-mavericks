import { FiAlertCircle, FiCheckCircle, FiInfo } from 'react-icons/fi';

const VARIANT_STYLES = {
  error: {
    wrapper: 'border-rose-500/30 bg-rose-500/10 text-rose-200',
    icon: FiAlertCircle,
    iconColor: 'text-rose-400',
  },
  success: {
    wrapper: 'border-teal-500/30 bg-teal-500/10 text-teal-200',
    icon: FiCheckCircle,
    iconColor: 'text-teal-400',
  },
  info: {
    wrapper: 'border-blue-500/30 bg-blue-500/10 text-blue-200',
    icon: FiInfo,
    iconColor: 'text-blue-400',
  },
};

export function AlertBanner({ variant = 'info', message, action = null, className = '' }) {
  if (!message) return null;

  const config = VARIANT_STYLES[variant] || VARIANT_STYLES.info;
  const Icon = config.icon;

  return (
    <div
      role={variant === 'error' ? 'alert' : 'status'}
      className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${config.wrapper} ${className}`}
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${config.iconColor}`} aria-hidden="true" />
        <span className="leading-relaxed break-words">{message}</span>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}
