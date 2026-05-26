'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Anchor, LayoutGrid, Layers, LogOut, User } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { Avatar } from '@/components/ui/Avatar';
import { useQuery } from '@tanstack/react-query';
import { profileApi } from '@/lib/api';

const navLinks = [
  { href: '/',       label: 'Lobby',  icon: LayoutGrid },
  { href: '/decks',  label: 'Decks',  icon: Layers },
];

export function Navbar() {
  const { user, loading, signOut } = useAuth();
  const pathname = usePathname();

  const { data: profile } = useQuery({
    queryKey: ['profile', 'me'],
    queryFn: () => profileApi.getMe(),
    enabled: !!user,
    retry: 1,
  });

  if (loading) return null;
  if (!user) return null;

  const nickname = profile?.data?.nickname ?? user.email?.split('@')[0] ?? 'Pirate';

  return (
    <nav className="sticky top-0 z-50 h-14 flex items-center justify-between px-4 bg-sea-dark/95 backdrop-blur-md border-b border-white/10">
      {/* Logo */}
      <Link href="/" className="flex items-center gap-2 font-bold text-gold hover:text-gold-light transition-colors">
        <Anchor size={20} strokeWidth={2.5} />
        <span className="hidden sm:block">OP Table</span>
      </Link>

      {/* Nav links */}
      <div className="flex items-center gap-1">
        {navLinks.map(({ href, label, icon: Icon }) => {
          const active = href === '/' ? pathname === '/' : pathname.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              className={[
                'flex items-center gap-1.5 px-3 h-9 rounded-lg text-sm font-medium transition-colors',
                active
                  ? 'bg-white/10 text-white'
                  : 'text-white/60 hover:text-white hover:bg-white/5',
              ].join(' ')}
            >
              <Icon size={16} />
              <span className="hidden sm:block">{label}</span>
            </Link>
          );
        })}
      </div>

      {/* User section */}
      <div className="flex items-center gap-2">
        <Link
          href={`/profile/${encodeURIComponent(nickname)}`}
          className="flex items-center gap-2 px-2 py-1 rounded-lg hover:bg-white/10 transition-colors"
        >
          <Avatar src={profile?.data?.avatarUrl} name={nickname} size={28} />
          <span className="hidden md:block text-sm font-medium text-white/80 max-w-[120px] truncate">
            {nickname}
          </span>
        </Link>

        <button
          onClick={() => void signOut()}
          className="p-2 rounded-lg text-white/50 hover:text-white hover:bg-white/10 transition-colors"
          title="Sign out"
        >
          <LogOut size={16} />
        </button>
      </div>
    </nav>
  );
}
