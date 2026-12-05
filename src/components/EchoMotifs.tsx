import React from 'react';
import { Check } from 'lucide-react';

/**
 * Lavender selection-box highlight with 4 tiny square corner handles.
 * Per Section 12.2: Use ONLY for AI-inferred or suggested text so the visual carries meaning.
 */
export function AiHighlight({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <span className={`ai-highlight ${className}`}>
      <span className="ai-handle-tr" aria-hidden="true" />
      <span className="ai-handle-bl" aria-hidden="true" />
      {children}
    </span>
  );
}

/**
 * Unified badge system (Section 12.3): Sourced, Inferred, Awaiting review (+ Boss Vault notice).
 */
export function EchoBadge({
  variant,
  label,
}: {
  variant: 'sourced' | 'inferred' | 'awaiting' | 'vault';
  label?: string;
}) {
  if (variant === 'sourced') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800/70 px-2.5 py-0.5 rounded-full whitespace-nowrap">
        <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400" aria-hidden="true" />
        {label || 'Sourced'}
      </span>
    );
  }
  if (variant === 'inferred') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-900 dark:text-neutral-200 bg-[#E6E3FA] dark:bg-[#262626] border border-indigo-300/80 dark:border-[#404040] px-2.5 py-0.5 rounded-full whitespace-nowrap">
        <span className="w-1.5 h-1.5 rounded-sm bg-[#E5352B] dark:bg-neutral-300" aria-hidden="true" />
        {label || 'Inferred'}
      </span>
    );
  }
  if (variant === 'awaiting') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-900 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800/70 px-2.5 py-0.5 rounded-full whitespace-nowrap">
        <span className="w-1.5 h-1.5 rounded-full bg-amber-600 dark:bg-amber-400" aria-hidden="true" />
        {label || 'Awaiting review'}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-800 dark:text-red-200 bg-red-50 dark:bg-red-950/70 border border-red-200 dark:border-red-800/70 px-2.5 py-0.5 rounded-full whitespace-nowrap">
      {label || 'Includes Hidden Vault content'}
    </span>
  );
}

/**
 * Hand-written Caveat annotation with a gentle curved SVG arrow.
 * Section 12.2: Use at most ONE per screen.
 */
export function HandwrittenAnnotation({
  text,
  className = '',
  flipArrow = false,
}: {
  text: string;
  className?: string;
  flipArrow?: boolean;
}) {
  return (
    <div className={`inline-flex items-center gap-1.5 select-none pointer-events-none ${className}`}>
      <span className="font-hand text-xl leading-none text-[#57544D] dark:text-neutral-300">{text}</span>
      <svg
        width="34"
        height="22"
        viewBox="0 0 34 22"
        fill="none"
        aria-hidden="true"
        className={`text-[#E5352B] dark:text-neutral-400 shrink-0 ${flipArrow ? '-scale-x-100' : ''}`}
      >
        <path
          d="M2 5C11 3 22 7 29 17M29 17L22.5 16.2M29 17L28.5 10.5"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

/**
 * Floating snippet preview card (Section 12.2) showing a mini 'Reopen this decision?'
 * selector with one option in a green selected state and a small coral-red pointer arrow.
 */
export function FloatingResurrectionSnippet({
  optionName,
  status,
  onSelectReopen,
  onSelectSave,
}: {
  optionName: string;
  status: string;
  onSelectReopen: () => void;
  onSelectSave: () => void;
}) {
  const isReopened = status === 'reopened';
  return (
    <div className="echo-float-card p-3.5 w-60 relative text-left">
      <p className="text-[11px] font-semibold text-[#57544D] dark:text-slate-300 mb-2">
        Reopen this decision?
      </p>
      <div className="space-y-1.5">
        <button
          type="button"
          onClick={onSelectReopen}
          className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-xs font-medium bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200 transition-colors hover:bg-emerald-100/80 dark:hover:bg-emerald-900/60"
        >
          <span className="flex items-center gap-2 truncate">
            <span className="w-4 h-4 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <Check className="w-2.5 h-2.5" />
            </span>
            <span className="truncate">{isReopened ? 'Reopened' : `Reopen ${optionName}`}</span>
          </span>
        </button>

        <button
          type="button"
          onClick={onSelectSave}
          className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-xl text-xs text-[#57544D] dark:text-slate-300 hover:bg-[#F5F4EF] dark:hover:bg-white/5 transition-colors"
        >
          <span className="w-4 h-4 rounded-full border border-[#D4CFC2] dark:border-white/25 shrink-0" />
          <span className="truncate">Save for architecture review</span>
        </button>
      </div>

      {/* Small coral-red pointer arrow cursor */}
      <svg
        width="18"
        height="18"
        viewBox="0 0 18 18"
        fill="none"
        aria-hidden="true"
        className="absolute -bottom-2 right-5 drop-shadow-sm"
      >
        <path
          d="M2.5 2L14.5 7.5L9.2 9.4L7.2 14.8L2.5 2Z"
          fill="#E5352B"
          stroke="#FFFFFF"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

/**
 * Thin dotted connector line with accent-red node dots (Section 12.2 connection motif).
 */
export function DottedConnector({ label }: { label?: string }) {
  return (
    <div className="flex items-center gap-3 py-1" aria-hidden="true">
      <span className="echo-dot-node" />
      <div className="flex-1 border-t border-dotted border-[#C9C4B7] dark:border-white/25" />
      {label && (
        <span className="text-[11px] font-mono text-[#78746B] dark:text-slate-400 whitespace-nowrap">
          {label}
        </span>
      )}
      <div className="flex-1 border-t border-dotted border-[#C9C4B7] dark:border-white/25" />
      <span className="echo-dot-node" />
    </div>
  );
}
