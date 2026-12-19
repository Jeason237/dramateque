import { useState } from 'react';
import { POSTER_IMAGES } from '../data/seedCatalog';
import type { KdramaItem, PosterTheme } from '../types/kdrama';

interface DramaPosterProps {
  drama: KdramaItem;
  className?: string;
}

const THEME_STYLES: Record<PosterTheme, { bg: string; glow: string; line: string }> = {
  jeju: {
    bg: 'from-[#2A1F18] via-[#1C2229] to-[#0F1319]',
    glow: 'radial-gradient(circle at 75% 20%, rgba(217, 136, 65, 0.28), transparent 60%)',
    line: 'border-amber-200/15',
  },
  melodrama: {
    bg: 'from-[#1B2230] via-[#141822] to-[#0D1016]',
    glow: 'radial-gradient(circle at 25% 15%, rgba(110, 145, 198, 0.24), transparent 60%)',
    line: 'border-sky-200/15',
  },
  palace: {
    bg: 'from-[#261920] via-[#181523] to-[#0D1017]',
    glow: 'radial-gradient(circle at 70% 25%, rgba(224, 79, 95, 0.24), transparent 60%)',
    line: 'border-rose-200/15',
  },
  youth: {
    bg: 'from-[#272026] via-[#1B1F29] to-[#10131A]',
    glow: 'radial-gradient(circle at 30% 80%, rgba(226, 150, 118, 0.22), transparent 60%)',
    line: 'border-orange-200/15',
  },
  thriller: {
    bg: 'from-[#182124] via-[#12161B] to-[#0B0D11]',
    glow: 'radial-gradient(circle at 50% 20%, rgba(105, 162, 166, 0.22), transparent 58%)',
    line: 'border-teal-200/15',
  },
  noir: {
    bg: 'from-[#1E2028] via-[#13151B] to-[#0A0C10]',
    glow: 'radial-gradient(circle at 78% 18%, rgba(160, 170, 195, 0.2), transparent 55%)',
    line: 'border-slate-200/15',
  },
  crimson: {
    bg: 'from-[#2C181E] via-[#1A151D] to-[#0E0F14]',
    glow: 'radial-gradient(circle at 65% 22%, rgba(224, 79, 95, 0.3), transparent 58%)',
    line: 'border-rose-300/15',
  },
  slate: {
    bg: 'from-[#1C2029] via-[#141720] to-[#0D0F14]',
    glow: 'radial-gradient(circle at 25% 20%, rgba(148, 163, 184, 0.2), transparent 58%)',
    line: 'border-white/12',
  },
};

export function DramaPoster({ drama, className = '' }: DramaPosterProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const resolvedImage = drama.imageUrl || (POSTER_IMAGES[drama.posterTheme] ?? undefined);
  const showImage = Boolean(resolvedImage) && !imgFailed && Boolean(drama.imageUrl);
  const theme = THEME_STYLES[drama.posterTheme] ?? THEME_STYLES.slate;

  if (showImage && resolvedImage) {
    return (
      <div className={`relative aspect-[3/4] w-full overflow-hidden bg-[#161922] ${className}`}>
        <img
          src={resolvedImage}
          alt={drama.title}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0E1015]/85 via-[#0E1015]/20 to-transparent"
        />
        <div className="pointer-events-none absolute bottom-3 left-3 right-3">
          <p className="text-[11px] font-medium tracking-wide text-white/80 truncate">
            {drama.originalTitle}
          </p>
        </div>
      </div>
    );
  }

  // Bespoke editorial typographic cinema poster for secondary / AI-discovered entries
  return (
    <div
      className={`relative aspect-[3/4] w-full overflow-hidden bg-gradient-to-b ${theme.bg} p-4 flex flex-col justify-between ${className}`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{ backgroundImage: theme.glow }}
      />
      <div className={`relative z-10 flex items-center justify-between text-[11px] text-white/60 font-mono tabular-nums border-b ${theme.line} pb-2`}>
        <span>{drama.year}</span>
        <span>{drama.network}</span>
      </div>
      <div className="relative z-10 my-auto py-2">
        <p className="text-lg font-medium text-white/75 tracking-wider mb-2 line-clamp-1">
          {drama.originalTitle}
        </p>
        <h4 className="font-display text-lg font-bold leading-snug text-white text-balance line-clamp-3">
          {drama.title}
        </h4>
      </div>
      <div className={`relative z-10 flex items-center justify-between text-[11px] text-white/60 border-t ${theme.line} pt-2`}>
        <span className="truncate">{drama.genres[0] || 'K-Drama'}</span>
        <span className="font-mono tabular-nums shrink-0 ml-2">{drama.totalEpisodes} ép.</span>
      </div>
    </div>
  );
}
