'use client';

import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
  maxWidth?: 'sm' | 'md' | 'lg' | 'xl';
}

const maxWidthMap = {
  sm: 'max-w-sm',
  md: 'max-w-md',
  lg: 'max-w-lg',
  xl: 'max-w-xl',
};

export function Modal({ open, onClose, title, children, maxWidth = 'md' }: ModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) dialog.showModal();
    else dialog.close();
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const handle = (e: Event) => {
      if (e.target === dialog) onClose();
    };
    dialog.addEventListener('click', handle);
    return () => dialog.removeEventListener('click', handle);
  }, [onClose]);

  return (
    <dialog
      ref={dialogRef}
      className={[
        'w-full rounded-2xl bg-sea-dark border border-white/10 text-white',
        'backdrop:bg-black/60 backdrop:backdrop-blur-sm',
        'p-0 shadow-2xl',
        maxWidthMap[maxWidth],
      ].join(' ')}
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
    >
      {title && (
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
          <h2 className="text-lg font-semibold text-gold">{title}</h2>
          <button
            onClick={onClose}
            className="text-white/50 hover:text-white transition-colors p-1 rounded-lg hover:bg-white/10"
          >
            <X size={18} />
          </button>
        </div>
      )}
      <div className="p-6">{children}</div>
    </dialog>
  );
}
