import { type InputHTMLAttributes, forwardRef } from 'react';

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  hint?: string;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  function Input({ label, error, hint, className = '', id, ...props }, ref) {
    const inputId = id ?? label?.toLowerCase().replace(/\s+/g, '-');

    return (
      <div className="flex flex-col gap-1.5">
        {label && (
          <label htmlFor={inputId} className="text-sm font-medium text-white/80">
            {label}
          </label>
        )}
        <input
          ref={ref}
          id={inputId}
          className={[
            'h-10 px-3 rounded-xl bg-white/5 border text-white text-sm',
            'placeholder:text-white/30 outline-none transition-all',
            'focus:ring-2 focus:ring-gold/40 focus:border-gold/40',
            error ? 'border-crimson/60' : 'border-white/15',
            className,
          ].join(' ')}
          {...props}
        />
        {error && <p className="text-xs text-crimson-light">{error}</p>}
        {hint && !error && <p className="text-xs text-white/40">{hint}</p>}
      </div>
    );
  },
);
