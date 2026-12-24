import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

const slots = (count) => Array.from({ length: count }, (_, i) => i);

export const AUTOMATION_PREVIEW_LIMIT = 3;

function Lines({ short }) {
  return <div className="grid min-w-0 flex-1 gap-2">
    <Skeleton className={cn('h-3.5', short ? 'w-1/2' : 'w-3/4')} />
    <Skeleton className="h-3 w-1/3" />
  </div>;
}

export function AutomationSkeleton() {
  return <div aria-hidden="true">
    <Skeleton className="h-10" />
    <div className="divide-y">
      {slots(AUTOMATION_PREVIEW_LIMIT).map((i) => <div className="flex min-h-11 items-center gap-2 px-3 py-2" key={i}>
        <div className="grid min-w-0 flex-1 gap-1">
          <Skeleton className={cn('h-3', i === 1 ? 'w-1/2' : 'w-3/4')} />
          <Skeleton className="h-3 w-14 @sm:hidden" />
        </div>
        <div className="hidden w-1/4 @sm:block"><Skeleton className="h-3 w-16" /></div>
        <Skeleton className="ml-14 h-3 w-6 @sm:ml-20" />
      </div>)}
    </div>
  </div>;
}

export function AgendaSkeleton() {
  return <>
    <div aria-hidden="true">
      <Skeleton className="my-1 mb-4 h-4 w-40" />
      <div className="grid grid-cols-7 gap-1">
        {slots(7).map((i) => <Skeleton key={i} className="h-[4.375rem] rounded-xl 2xl:h-[4.875rem]" />)}
      </div>
    </div>
    <div aria-hidden="true" className="grid gap-3">
      <div className="flex items-center gap-4 px-3 py-3.5"><Lines /><Skeleton className="h-4 w-12" /></div>
      <Skeleton className="h-8" />
    </div>
  </>;
}

export function ListSkeleton({ activity = false }) {
  return <div aria-hidden="true" className={activity ? '-my-2' : ''}>
    {slots(activity ? 6 : 1).map((i) => <div key={i} className="flex items-center gap-3 py-2.5">
      <Skeleton className={cn('size-8', activity && 'rounded-full')} />
      <Lines short={i % 2 === 1} />
      <Skeleton className="h-3 w-12" />
    </div>)}
  </div>;
}

export function InsightsSkeleton() {
  return <>
    <div aria-hidden="true" className="grid grid-cols-3 divide-x border-b pb-5 2xl:pb-7">
      {slots(3).map((i) => <div key={i} className="flex min-w-0 flex-col gap-2 px-2 first:pl-0 last:pr-0 sm:px-5 2xl:px-8">
        <Skeleton className="h-5 w-4/5 max-w-28" />
        <Skeleton className="h-7 w-2/3 max-w-20 sm:h-9 2xl:h-10" />
      </div>)}
    </div>
    <div aria-hidden="true" className="insight-charts">
      <div>
        <div className="flex h-8 items-center justify-between gap-4">
          <Skeleton className="h-4 w-36" /><Skeleton className="h-3 w-20" />
        </div>
        <div className="mt-4 flex h-36 items-end justify-around border-b pb-3 2xl:h-44">
          {[58, 76, 48, 66, 90, 62, 78].map((height) =>
            <Skeleton key={height} className="w-[8%] max-w-12 rounded-b-none" style={{ height: height + '%' }} />)}
        </div>
      </div>
      <div className="audience">
        <Skeleton className="h-4 w-36 self-center" />
        <div className="flex items-center gap-5">
          <Skeleton className="grid size-28 shrink-0 place-items-center rounded-full 2xl:size-36">
            <div className="size-[82%] rounded-full bg-card" />
          </Skeleton>
          <div className="grid flex-1 gap-5"><Skeleton className="h-3.5" /><Skeleton className="h-3.5 w-4/5" /></div>
        </div>
      </div>
    </div>
  </>;
}

// Antes de validar la sesión solo se dibuja la estructura, sin consultar datos privados.
export function HomeSkeleton() {
  const panel = (name, content) => <div className={'home-panel ' + name}>
    <div className="home-heading"><Skeleton className="h-5 w-32" /><Skeleton className="h-8 w-24" /></div>
    {content}
  </div>;
  return <main className="home-loading flex min-h-svh" role="status">
    <span className="sr-only">Cargando inicio…</span>
    <div aria-hidden="true" className="hidden w-64 shrink-0 space-y-6 border-r bg-sidebar p-5 md:block">
      <Skeleton className="mb-10 h-8 w-32" />
      {slots(9).map((i) => <Skeleton key={i} className={cn('h-4', i % 2 ? 'w-3/4' : 'w-1/2')} />)}
    </div>
    <div aria-hidden="true" className="mx-auto w-full min-w-0 max-w-[144rem] px-4 pt-5 md:px-8 md:pt-8 2xl:px-[clamp(2rem,2.5vw,5rem)]">
      <div className="flex h-8 items-center justify-between"><Skeleton className="h-6 w-24" /><Skeleton className="h-8 w-32" /></div>
      <div className="dashboard pt-6">
        <div className="home-grid">
          <div className="home-main">
            {panel('insights', <InsightsSkeleton />)}
            {panel('automation', <AutomationSkeleton />)}
          </div>
          <div className="home-side">
            {panel('agenda', <AgendaSkeleton />)}
            {panel('content-plan', <ListSkeleton />)}
            {panel('activity', <ListSkeleton activity />)}
          </div>
        </div>
      </div>
    </div>
  </main>;
}
