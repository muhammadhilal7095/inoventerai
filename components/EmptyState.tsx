"use client";

/** Clean centered start screen: one heading and the prompt box. */
export function EmptyState({ children, heading = "How can I help you today?" }: { children: React.ReactNode; heading?: string }) {
  return (
    <div className="thin-scroll flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center px-4 pb-[8vh] sm:px-6">
        <h1 className="animate-rise mb-7 text-center text-[26px] leading-tight font-medium tracking-tight text-fg sm:mb-8 sm:text-[32px]">
          {heading}
        </h1>
        {children}
      </div>
    </div>
  );
}
