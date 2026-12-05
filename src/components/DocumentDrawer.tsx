import React, { useEffect, useState } from 'react';
import { X, FileText, AlertCircle } from 'lucide-react';
import { apiFetch, formatDate, type DocumentDetail } from '../lib/api';
import { EchoBadge } from './EchoMotifs';

interface DocumentDrawerProps {
  documentId: string | null;
  isBoss: boolean;
  onClose: () => void;
}

export function DocumentDrawer({ documentId, isBoss, onClose }: DocumentDrawerProps) {
  const [doc, setDoc] = useState<DocumentDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!documentId) {
      setDoc(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    apiFetch<{ document: DocumentDetail }>(`/api/documents/${documentId}`)
      .then((res) => {
        if (!cancelled) setDoc(res.document);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Unable to load source');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [documentId]);

  if (!documentId) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-xs">
      <div className="w-full max-w-2xl bg-white dark:bg-[#121212] h-full border-l border-[#E6E3DA] dark:border-[#262626] flex flex-col shadow-2xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E6E3DA] dark:border-[#262626]">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#141413] dark:text-white">
            <FileText className="w-4 h-4 text-[#78746B] dark:text-neutral-400" />
            <span>Original Source</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close source drawer"
            className="p-2 text-[#57544D] dark:text-neutral-300 hover:text-[#141413] dark:hover:text-white rounded-full hover:bg-[#EFEDE6] dark:hover:bg-[#262626] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          {loading && (
            <div className="space-y-3 animate-pulse">
              <div className="h-6 bg-[#EFEDE6] dark:bg-white/10 rounded w-3/4" />
              <div className="h-4 bg-[#EFEDE6] dark:bg-white/10 rounded w-1/2" />
              <div className="h-32 bg-[#EFEDE6] dark:bg-white/10 rounded w-full mt-6" />
            </div>
          )}

          {error && (
            <div className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-sm text-red-800 dark:text-red-200 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {!loading && !error && doc && (
            <div className="space-y-6">
              <div className="space-y-2.5 border-b border-[#E6E3DA] dark:border-white/10 pb-5">
                <div className="flex flex-wrap items-center gap-2">
                  <EchoBadge variant="sourced" />
                  {isBoss && doc.access_level === 'VAULT' && (
                    <EchoBadge variant="vault" label="Hidden Vault Source" />
                  )}
                </div>
                <h3 className="text-xl font-bold text-[#141413] dark:text-white">{doc.title}</h3>
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#78746B] dark:text-slate-400">
                  <span>{doc.project_name || 'General'}</span>
                  <span aria-hidden="true">·</span>
                  <span>{doc.doc_type}</span>
                  <span aria-hidden="true">·</span>
                  <span>Author: {doc.author_name}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{formatDate(doc.created_at)}</span>
                </div>
              </div>

              <div className="text-sm text-[#141413] dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                {doc.content}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
