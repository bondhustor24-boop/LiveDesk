import { Globe, Network, UserRound } from 'lucide-react';

export function BrandGlobeIcon({ size = 'md' }: { size?: 'sm' | 'md' | 'lg' }) {
  const dims =
    size === 'sm'
      ? 'w-7 h-7 rounded-lg'
      : size === 'lg'
        ? 'w-11 h-11 rounded-xl'
        : 'w-9 h-9 rounded-lg';
  const iconDims = size === 'sm' ? 'w-4 h-4' : size === 'lg' ? 'w-6 h-6' : 'w-5 h-5';

  return (
    <div
      className={`${dims} bg-[#2b95ff] text-white flex items-center justify-center shrink-0 shadow-xs`}
      aria-hidden="true"
    >
      <Globe className={iconDims} strokeWidth={1.85} />
    </div>
  );
}

export function LiveAgentIcon() {
  return (
    <div
      className="w-6 h-6 rounded-full bg-[#b9b4ff] text-[#3f37c9] flex items-center justify-center shrink-0"
      aria-hidden="true"
    >
      <Network className="w-3.5 h-3.5" strokeWidth={2} />
    </div>
  );
}

export function SupportAvatarStack({ extraCount = 29 }: { extraCount?: number }) {
  return (
    <div className="flex items-center -space-x-2" aria-label={`${extraCount + 3} জন সাপোর্ট এজেন্ট`}>
      <div className="relative w-8 h-8 rounded-full border-2 border-white bg-gradient-to-br from-rose-200 to-amber-100 flex items-center justify-center text-[11px] font-semibold text-rose-900">
        AN
        <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-slate-300 border border-white" />
      </div>
      <div className="relative w-8 h-8 rounded-full border-2 border-white bg-gradient-to-br from-sky-200 to-indigo-200 flex items-center justify-center text-[11px] font-semibold text-indigo-900">
        SR
        <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-500 border border-white" />
      </div>
      <div className="relative w-8 h-8 rounded-full border-2 border-white bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center">
        <UserRound className="w-4 h-4" />
        <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-slate-200 border border-white" />
      </div>
      <div className="w-8 h-8 rounded-full border-2 border-white bg-[#8e90ff] text-white flex items-center justify-center text-[11px] font-semibold tabular-nums">
        +{extraCount}
      </div>
    </div>
  );
}
