// <!-- AGENT: FRONTEND -->
import { cn } from '@/lib/utils';

/** Text wordmark: "Harvest Generation | People". `dark` is for the green sidebar. */
export function Brand({ dark = false, className }: { dark?: boolean; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2.5 font-heading whitespace-nowrap leading-none', className)}>
      <span className={cn('text-[17px] font-medium tracking-[-0.01em]', dark ? 'text-white' : 'text-[#0f1f17]')}>Harvest Generation</span>
      <span aria-hidden="true" className={cn('h-4 w-px', dark ? 'bg-[#3a6450]' : 'bg-[#cfd8d1]')} />
      <span className={cn('text-[15px] font-normal', dark ? 'text-[#a9c8b7]' : 'text-[#5b6b62]')}>People</span>
    </span>
  );
}
