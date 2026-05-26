import { Loader2 } from 'lucide-react';

interface SpinnerProps {
  size?: number;
  className?: string;
  label?: string;
}

export function Spinner({ size = 24, className = '', label = 'Loading…' }: SpinnerProps) {
  return (
    <div className={`flex items-center justify-center gap-2 text-white/50 ${className}`} role="status">
      <Loader2 size={size} className="animate-spin" />
      {label && <span className="text-sm">{label}</span>}
    </div>
  );
}

export function FullPageSpinner() {
  return (
    <div className="min-h-screen flex items-center justify-center">
      <Spinner size={32} label="Loading…" />
    </div>
  );
}
