import { Anchor } from 'lucide-react';

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-4 bg-sea-dark">
      {/* Background decoration */}
      <div
        className="absolute inset-0 opacity-5 pointer-events-none"
        style={{
          backgroundImage: 'radial-gradient(circle at 20% 50%, #d4a017 0%, transparent 50%), radial-gradient(circle at 80% 20%, #1a7fa8 0%, transparent 50%)',
        }}
      />

      {/* Logo */}
      <div className="mb-8 flex items-center gap-3">
        <Anchor size={32} className="text-gold" strokeWidth={2.5} />
        <span className="text-3xl font-bold text-gold tracking-tight">OP Table</span>
      </div>

      {/* Card */}
      <div className="w-full max-w-sm glass rounded-2xl p-8 relative z-10">
        {children}
      </div>

      <p className="mt-6 text-xs text-white/30 text-center">
        One Piece TCG Online — Play with your physical cards via webcam
      </p>
    </div>
  );
}
