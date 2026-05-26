import Image from 'next/image';

interface AvatarProps {
  src?: string | null | undefined;
  name: string;
  size?: number | undefined;
  className?: string | undefined;
}

function getInitials(name: string): string {
  return name.slice(0, 2).toUpperCase();
}

function getColorFromName(name: string): string {
  const colors = [
    'bg-sea-light', 'bg-gold', 'bg-crimson',
    'bg-purple-600', 'bg-green-700', 'bg-blue-700',
  ];
  const idx = name.split('').reduce((acc, c) => acc + c.charCodeAt(0), 0) % colors.length;
  return colors[idx] ?? 'bg-sea-light';
}

export function Avatar({ src, name, size = 40, className = '' }: AvatarProps) {
  if (src) {
    return (
      <Image
        src={src}
        alt={name}
        width={size}
        height={size}
        className={`rounded-full object-cover ${className}`}
        style={{ width: size, height: size }}
      />
    );
  }

  return (
    <div
      className={`rounded-full flex items-center justify-center font-bold text-white select-none ${getColorFromName(name)} ${className}`}
      style={{ width: size, height: size, fontSize: size * 0.35 }}
      aria-label={name}
    >
      {getInitials(name)}
    </div>
  );
}
