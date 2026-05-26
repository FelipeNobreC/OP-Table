import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { Navbar } from '@/components/layout/Navbar';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Calendar, Swords, Trophy, AlertTriangle } from 'lucide-react';

// Server component — fetch profile on server side
async function getProfileByNickname(nickname: string) {
  const supabase = await createClient();
  const { data: { session } } = await supabase.auth.getSession();

  const res = await fetch(
    `${process.env['NEXT_PUBLIC_API_URL'] ?? 'http://localhost:3001'}/api/users/${encodeURIComponent(nickname)}`,
    {
      headers: session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {},
      next: { revalidate: 30 },
    },
  );

  if (!res.ok) return null;
  const json = await res.json() as { data: { id: string; nickname: string; avatarUrl: string | null; createdAt: string; matchHistory?: unknown[] } };
  return json.data;
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'long' });
}

function resultBadge(result: string) {
  if (result === 'WIN') return <Badge variant="green">Win</Badge>;
  if (result === 'LOSS') return <Badge variant="red">Loss</Badge>;
  if (result === 'DRAW') return <Badge variant="blue">Draw</Badge>;
  return <Badge>Abandoned</Badge>;
}

export default async function ProfilePage({ params }: { params: Promise<{ nickname: string }> }) {
  const { nickname } = await params;
  const decodedNickname = decodeURIComponent(nickname);
  const profile = await getProfileByNickname(decodedNickname);

  if (!profile) notFound();

  const matchHistory = (profile.matchHistory as Array<{
    id: string;
    opponentNickname?: string;
    result: string;
    durationSeconds: number | null;
    playedAt: string;
  }>) ?? [];

  const wins   = matchHistory.filter((m) => m.result === 'WIN').length;
  const losses = matchHistory.filter((m) => m.result === 'LOSS').length;
  const total  = matchHistory.filter((m) => m.result !== 'ABANDONED').length;

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar />

      <main className="max-w-3xl mx-auto w-full px-4 py-10 flex flex-col gap-8">
        {/* Profile header */}
        <div className="flex items-start gap-6">
          <Avatar src={profile.avatarUrl} name={profile.nickname} size={80} />
          <div className="flex flex-col gap-1.5">
            <h1 className="text-3xl font-bold text-white">{profile.nickname}</h1>
            <p className="text-sm text-white/40 flex items-center gap-1.5">
              <Calendar size={13} />
              Joined {formatDate(profile.createdAt)}
            </p>
            <div className="flex items-center gap-2 mt-2">
              <Badge variant="green">{wins}W</Badge>
              <Badge variant="red">{losses}L</Badge>
              {total > 0 && (
                <Badge variant="gold">
                  {Math.round((wins / total) * 100)}% WR
                </Badge>
              )}
            </div>
          </div>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-3 gap-4">
          {[
            { label: 'Total Games', value: total, icon: Swords },
            { label: 'Wins',        value: wins,  icon: Trophy },
            { label: 'Losses',      value: losses, icon: AlertTriangle },
          ].map(({ label, value, icon: Icon }) => (
            <div key={label} className="glass rounded-2xl p-4 flex flex-col items-center gap-2">
              <Icon size={20} className="text-gold" />
              <span className="text-2xl font-bold text-white">{value}</span>
              <span className="text-xs text-white/40">{label}</span>
            </div>
          ))}
        </div>

        {/* Match history */}
        <section>
          <h2 className="text-lg font-semibold text-white mb-4">Recent Matches</h2>
          {matchHistory.length === 0 ? (
            <div className="glass rounded-2xl p-8 text-center text-white/30">
              No matches played yet
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {matchHistory.slice(0, 20).map((match) => (
                <div
                  key={match.id}
                  className="glass rounded-xl px-4 py-3 flex items-center justify-between"
                >
                  <div className="flex items-center gap-3">
                    {resultBadge(match.result)}
                    <span className="text-sm text-white/70">
                      vs <span className="text-white font-medium">{match.opponentNickname ?? 'Unknown'}</span>
                    </span>
                  </div>
                  <div className="flex items-center gap-3 text-xs text-white/40">
                    {match.durationSeconds && (
                      <span>{Math.round(match.durationSeconds / 60)}m</span>
                    )}
                    <span>{new Date(match.playedAt).toLocaleDateString()}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
