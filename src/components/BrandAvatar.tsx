import { Globe } from 'lucide-react';
import agentAvatar1 from '../assets/images/agent_avatar_1_1797735420164.jpg';
import agentAvatar2 from '../assets/images/agent_avatar_2_1797735419228.jpg';
import agentAvatar3 from '../assets/images/agent_avatar_3_1797735420750.jpg';

const AGENT_AVATARS = [agentAvatar1, agentAvatar2, agentAvatar3];

function shuffleAvatars(list: string[]): string[] {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// Shuffle once per page visit so profile pictures appear randomly without flickering on re-renders
const SESSION_AVATARS = shuffleAvatars(AGENT_AVATARS);
const DOT_COLORS = ['bg-emerald-500', 'bg-emerald-500', 'bg-amber-400'];

export function BrandGlobeIcon({ size = 'md' }: { size?: 'sm' | 'md' | 'lg' }) {
  const dims =
    size === 'sm'
      ? 'w-8 h-8 rounded-lg'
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
    <img
      src={SESSION_AVATARS[0]}
      alt="Cv666 সাপোর্ট এজেন্ট"
      className="w-7 h-7 rounded-full object-cover object-top border border-[#d6d2ff] shadow-xs shrink-0"
    />
  );
}

export function SupportAvatarStack({ extraCount = 29 }: { extraCount?: number }) {
  return (
    <div className="flex items-center -space-x-2" aria-label={`${extraCount + 3} জন সাপোর্ট এজেন্ট`}>
      {SESSION_AVATARS.map((src, idx) => (
        <div
          key={src}
          className="relative w-9 h-9 rounded-full border-2 border-white shadow-xs overflow-hidden bg-slate-100"
        >
          <img
            src={src}
            alt="সাপোর্ট প্রতিনিধি"
            className="w-full h-full object-cover object-top"
          />
          <span
            className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full ${DOT_COLORS[idx] || 'bg-emerald-500'} border border-white`}
          />
        </div>
      ))}
      <div className="w-9 h-9 rounded-full border-2 border-white bg-[#7f82ff] text-white flex items-center justify-center text-[11px] font-bold tabular-nums shadow-xs">
        +{extraCount}
      </div>
    </div>
  );
}
