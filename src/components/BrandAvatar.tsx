import { Globe } from 'lucide-react';
import agentAvatar1 from '../assets/images/agent_avatar_1_1797735420164.jpg';
import agentAvatar2 from '../assets/images/agent_avatar_2_1797735419228.jpg';
import agentAvatar3 from '../assets/images/agent_avatar_3_1797735420750.jpg';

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
      src={agentAvatar1}
      alt="Cv666 সাপোর্ট এজেন্ট"
      className="w-7 h-7 rounded-full object-cover object-top border border-[#d6d2ff] shadow-xs shrink-0"
    />
  );
}

export function SupportAvatarStack({ extraCount = 29 }: { extraCount?: number }) {
  return (
    <div className="flex items-center -space-x-2" aria-label={`${extraCount + 3} জন সাপোর্ট এজেন্ট`}>
      <div className="relative w-9 h-9 rounded-full border-2 border-white shadow-xs overflow-hidden bg-slate-100">
        <img
          src={agentAvatar1}
          alt="সাপোর্ট প্রতিনিধি"
          className="w-full h-full object-cover object-top"
        />
        <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-500 border border-white" />
      </div>
      <div className="relative w-9 h-9 rounded-full border-2 border-white shadow-xs overflow-hidden bg-slate-100">
        <img
          src={agentAvatar2}
          alt="সাপোর্ট প্রতিনিধি"
          className="w-full h-full object-cover object-top"
        />
        <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-500 border border-white" />
      </div>
      <div className="relative w-9 h-9 rounded-full border-2 border-white shadow-xs overflow-hidden bg-slate-100">
        <img
          src={agentAvatar3}
          alt="সাপোর্ট প্রতিনিধি"
          className="w-full h-full object-cover object-top"
        />
        <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-amber-400 border border-white" />
      </div>
      <div className="w-9 h-9 rounded-full border-2 border-white bg-[#7f82ff] text-white flex items-center justify-center text-[11px] font-bold tabular-nums shadow-xs">
        +{extraCount}
      </div>
    </div>
  );
}
