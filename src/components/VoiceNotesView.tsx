import React, { useEffect, useRef, useState } from 'react';
import {
  apiFetch,
  formatDateTime,
  type ReminderItem,
  type VoiceNoteItem,
} from '../lib/api';
import { AiHighlight, EchoBadge } from './EchoMotifs';
import {
  AlertCircle,
  Bell,
  CheckCircle2,
  Circle,
  ExternalLink,
  MessageSquare,
  Mic,
  Sparkles,
  Square,
  Upload,
} from 'lucide-react';

interface VoiceNotesViewProps {
  isBoss: boolean;
  onOpenDocument: (docId: string) => void;
  onQuickAsk: (query: string) => void;
}

const SAMPLE_VOICE_NOTES = [
  'Our usual packaging supplier PackRight is increasing prices by 14% next month. Find alternative suppliers and compare quotes before our next order.',
  'Golden Harvest Mills confirmed they can hold our $24.50 per bag flour price if we commit to 40 bags before Friday. Remind me to confirm the purchase order.',
  'Returning customer Aarav Mehta asked for double-walled kraft boxes on his Friday morning pastry order and wants a replacement for last week’s crushed trays.',
];

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read audio recording'));
    reader.readAsDataURL(blob);
  });
}

export function VoiceNotesView({ isBoss, onOpenDocument, onQuickAsk }: VoiceNotesViewProps) {
  const [voiceNotes, setVoiceNotes] = useState<VoiceNoteItem[]>([]);
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Recorder & transcription states
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [transcribing, setTranscribing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [forceReminder, setForceReminder] = useState(true);
  const [markHidden, setMarkHidden] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  async function loadVoiceMemory() {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ voiceNotes: VoiceNoteItem[]; reminders: ReminderItem[] }>('/api/voice-notes');
      setVoiceNotes(res.voiceNotes);
      setReminders(res.reminders);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load voice notes');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadVoiceMemory();
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    };
  }, []);

  async function transcribeAudioBlob(blob: Blob, mimeType: string) {
    setTranscribing(true);
    setError(null);
    setNotice(null);
    try {
      const audioBase64 = await blobToBase64(blob);
      const res = await apiFetch<{ transcript: string }>('/api/voice-notes/transcribe', {
        method: 'POST',
        body: JSON.stringify({
          audioBase64,
          mimeType: mimeType || 'audio/webm',
        }),
      });
      setTranscript((prev) => (prev.trim() ? `${prev.trim()}\n${res.transcript}` : res.transcript));
      setNotice('Audio transcribed cleanly. Review or edit below, then extract into business memory.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to transcribe audio recording');
    } finally {
      setTranscribing(false);
    }
  }

  async function startRecording() {
    setError(null);
    setNotice(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setError('Microphone recording is not supported in this browser. Upload an audio clip or type/use a sample note.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredMime = MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : '';
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      audioChunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) audioChunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        if (timerRef.current) {
          window.clearInterval(timerRef.current);
          timerRef.current = null;
        }
        const mime = recorder.mimeType || preferredMime || 'audio/webm';
        const blob = new Blob(audioChunksRef.current, { type: mime });
        if (blob.size > 0) {
          void transcribeAudioBlob(blob, mime);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
      setRecordingSeconds(0);
      timerRef.current = window.setInterval(() => {
        setRecordingSeconds((s) => s + 1);
      }, 1000);
    } catch (err) {
      setError(
        err instanceof Error
          ? `Microphone access unavailable (${err.message}). You can upload an audio file or dictate/paste a note below.`
          : 'Unable to access microphone.'
      );
    }
  }

  function stopRecording() {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
  }

  async function handleAudioFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    await transcribeAudioBlob(file, file.type || 'audio/webm');
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  async function handleSaveVoiceNote(e: React.FormEvent) {
    e.preventDefault();
    if (!transcript.trim()) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{
        voiceNote: VoiceNoteItem;
        reminder: ReminderItem | null;
      }>('/api/voice-notes', {
        method: 'POST',
        body: JSON.stringify({
          transcript: transcript.trim(),
          forceReminder,
          markHidden: isBoss ? markHidden : false,
        }),
      });
      setTranscript('');
      setMarkHidden(false);
      setNotice(
        res.reminder
          ? `Saved "${res.voiceNote.title}" to business memory and created reminder: "${res.reminder.title}".`
          : `Saved "${res.voiceNote.title}" to searchable business memory.`
      );
      await loadVoiceMemory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save voice note');
    } finally {
      setSaving(false);
    }
  }

  async function toggleReminder(rem: ReminderItem) {
    const nextStatus = rem.status === 'done' ? 'open' : 'done';
    setError(null);
    try {
      await apiFetch(`/api/reminders/${rem.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      setReminders((prev) => prev.map((r) => (r.id === rem.id ? { ...r, status: nextStatus } : r)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update reminder');
    }
  }

  const openRemindersCount = reminders.filter((r) => r.status === 'open').length;

  function formatTimer(sec: number) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  return (
    <div className="space-y-6 echo-animate-in">
      <div className="space-y-1">
        <p className="text-xs font-medium text-[#78746B] dark:text-neutral-400">
          Hands-Free Capture · Transcribe, Extract Business Context &amp; Create Reminders
        </p>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#141413] dark:text-white">
          Voice Notes &amp; <AiHighlight>Actionable Reminders</AiHighlight>
        </h1>
        <p className="text-sm text-[#57544D] dark:text-neutral-300">
          Record a quick spoken note between customers or deliveries. NeXus transcribes it, extracts supplier, pricing,
          or operational context, stores it in business memory, and creates a follow-up task automatically.
        </p>
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-sm text-red-800 dark:text-red-200 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {notice}
          </span>
          <button type="button" onClick={() => setNotice(null)} className="text-xs underline">
            Dismiss
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Capture & Extraction Studio */}
        <section className="lg:col-span-7 echo-card-lg p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#141413] dark:text-white">Record or Upload Voice Note</h2>
              <p className="text-xs text-[#78746B] dark:text-neutral-400">
                Speak naturally — no forms or spreadsheets required.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!isRecording ? (
                <button
                  type="button"
                  disabled={transcribing}
                  onClick={() => void startRecording()}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#E5352B] dark:bg-white text-white dark:text-black text-xs font-semibold hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
                >
                  <Mic className="w-3.5 h-3.5" />
                  {transcribing ? 'Transcribing...' : 'Start recording'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopRecording}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-red-600 text-white text-xs font-semibold hover:opacity-90 whitespace-nowrap"
                >
                  <Square className="w-3 h-3 fill-current" />
                  Stop &amp; Transcribe ({formatTimer(recordingSeconds)})
                </button>
              )}

              <input
                ref={fileInputRef}
                type="file"
                accept="audio/*"
                onChange={(e) => void handleAudioFileUpload(e)}
                className="hidden"
              />
              <button
                type="button"
                disabled={transcribing || isRecording}
                onClick={() => fileInputRef.current?.click()}
                className="px-3.5 py-2 rounded-full border border-[#D4CFC2] dark:border-[#333333] text-xs font-medium text-[#141413] dark:text-neutral-200 hover:bg-[#EFEDE6] dark:hover:bg-[#1E1E1E] inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
              >
                <Upload className="w-3.5 h-3.5" />
                Upload audio
              </button>
            </div>
          </div>

          {isRecording && (
            <div className="p-3.5 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 flex items-center justify-between text-xs text-[#E5352B] dark:text-red-300">
              <span className="inline-flex items-center gap-2 font-medium">
                <span className="w-2.5 h-2.5 rounded-full bg-[#E5352B] animate-pulse" />
                Listening via microphone... speak clearly and click Stop when done.
              </span>
              <span className="font-mono tabular-nums font-semibold">{formatTimer(recordingSeconds)}</span>
            </div>
          )}

          <form onSubmit={handleSaveVoiceNote} className="space-y-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="voice-transcript"
                  className="text-xs font-semibold text-[#141413] dark:text-white"
                >
                  Transcript (auto-filled from mic or quick-type below)
                </label>
                {transcribing && (
                  <span className="text-[11px] text-[#E5352B] dark:text-neutral-300 animate-pulse">
                    Transcribing audio with Gemini...
                  </span>
                )}
              </div>
              <textarea
                id="voice-transcript"
                rows={4}
                required
                value={transcript}
                onChange={(e) => setTranscript(e.target.value)}
                placeholder='e.g., "Our usual packaging supplier is increasing prices next month. Find alternative suppliers."'
                className="w-full px-4 py-3 text-sm bg-[#F5F4EF] dark:bg-[#1A1A1A] border border-[#D4CFC2] dark:border-[#2E2E2E] rounded-2xl text-[#141413] dark:text-white placeholder:text-[#78746B] dark:placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              />
            </div>

            {/* Quick spoken sample triggers */}
            <div className="space-y-1.5">
              <p className="text-[11px] font-medium text-[#78746B] dark:text-neutral-400">
                Try a sample owner voice note:
              </p>
              <div className="flex flex-wrap gap-2">
                {SAMPLE_VOICE_NOTES.map((sample, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setTranscript(sample)}
                    className="text-left text-[11px] px-3 py-1.5 rounded-xl bg-[#F5F4EF] dark:bg-[#1C1C1C] border border-[#E6E3DA] dark:border-[#2E2E2E] text-[#57544D] dark:text-neutral-300 hover:border-[#141413] dark:hover:border-neutral-400 transition-colors"
                  >
                    &ldquo;{sample.slice(0, 68)}...&rdquo;
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E6E3DA] dark:border-[#262626]">
              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex items-center gap-2 text-xs text-[#57544D] dark:text-neutral-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={forceReminder}
                    onChange={(e) => setForceReminder(e.target.checked)}
                    className="rounded"
                  />
                  Create reminder / follow-up task
                </label>

                {isBoss && (
                  <label className="inline-flex items-center gap-2 text-xs text-[#57544D] dark:text-neutral-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={markHidden}
                      onChange={(e) => setMarkHidden(e.target.checked)}
                      className="rounded"
                    />
                    Store in Hidden Vault
                  </label>
                )}
              </div>

              <button
                type="submit"
                disabled={saving || transcribing || !transcript.trim()}
                className="echo-pill-dark inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold disabled:opacity-50 whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {saving ? 'Extracting & Saving...' : 'Extract & Save to Business Memory'}
              </button>
            </div>
          </form>
        </section>

        {/* Right: Actionable Reminders & Tasks */}
        <aside className="lg:col-span-5 echo-card-lg p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#E5352B] dark:text-neutral-200" />
              <h2 className="text-base font-bold text-[#141413] dark:text-white">Voice-Extracted Reminders</h2>
            </div>
            <span className="text-xs font-mono tabular-nums text-[#78746B] dark:text-neutral-400">
              {openRemindersCount} open
            </span>
          </div>

          {loading ? (
            <div className="h-48 animate-pulse rounded-2xl bg-[#F5F4EF] dark:bg-[#1C1C1C]" />
          ) : reminders.length === 0 ? (
            <p className="text-xs text-[#78746B] dark:text-neutral-400 py-6 text-center">
              No reminders yet. Record a voice note with an action item to create one automatically.
            </p>
          ) : (
            <div className="space-y-3 max-h-[430px] overflow-y-auto pr-0.5">
              {reminders.map((rem) => {
                const isDone = rem.status === 'done';
                const prioTone =
                  rem.priority === 'High'
                    ? 'text-[#E5352B] dark:text-red-400'
                    : rem.priority === 'Medium'
                      ? 'text-amber-700 dark:text-amber-300'
                      : 'text-emerald-700 dark:text-emerald-300';
                return (
                  <div
                    key={rem.id}
                    className={`p-3.5 rounded-2xl border transition-colors space-y-1.5 ${
                      isDone
                        ? 'bg-[#F5F4EF]/50 dark:bg-[#141414] border-[#E6E3DA] dark:border-[#222222] opacity-65'
                        : 'bg-[#F5F4EF] dark:bg-[#1A1A1A] border-[#E6E3DA] dark:border-[#2A2A2A]'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <button
                        type="button"
                        onClick={() => void toggleReminder(rem)}
                        aria-label={isDone ? 'Reopen reminder' : 'Mark reminder done'}
                        className="mt-0.5 shrink-0 text-[#57544D] dark:text-neutral-300 hover:text-[#E5352B] dark:hover:text-white"
                      >
                        {isDone ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <Circle className="w-4 h-4" />
                        )}
                      </button>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p
                            className={`text-xs font-semibold ${
                              isDone
                                ? 'line-through text-[#78746B] dark:text-neutral-500'
                                : 'text-[#141413] dark:text-white'
                            }`}
                          >
                            {rem.title}
                          </p>
                          <span className={`text-[10px] font-semibold uppercase ${prioTone}`}>
                            {rem.priority} · {rem.due_label}
                          </span>
                        </div>
                        <p className="text-xs text-[#57544D] dark:text-neutral-400 leading-relaxed">{rem.detail}</p>
                        {rem.source_document_id && (
                          <button
                            type="button"
                            onClick={() => onOpenDocument(rem.source_document_id!)}
                            className="text-[11px] font-medium text-[#141413] dark:text-neutral-200 hover:underline inline-flex items-center gap-1 pt-0.5"
                          >
                            Inspect voice source
                            <ExternalLink className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </aside>
      </div>

      {/* Saved Voice Memory Timeline */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-[#141413] dark:text-white">
            Stored Voice Memory ({voiceNotes.length})
          </h2>
          <span className="text-xs text-[#78746B] dark:text-neutral-400">
            Searchable immediately inside Ask NeXus
          </span>
        </div>

        {loading ? (
          <div className="echo-card-lg h-40 animate-pulse" />
        ) : voiceNotes.length === 0 ? (
          <div className="echo-card-lg p-8 text-center text-xs text-[#78746B] dark:text-neutral-400">
            No voice notes recorded yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {voiceNotes.map((note) => (
              <article key={note.id} className="echo-card-lg p-5 flex flex-col justify-between gap-4">
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <EchoBadge variant="sourced" label={note.category} />
                      <EchoBadge variant="inferred" label="Extracted" />
                      {isBoss && note.access_level === 'VAULT' && (
                        <EchoBadge variant="vault" label="Hidden Vault" />
                      )}
                    </div>
                    <span className="text-[11px] font-mono text-[#78746B] dark:text-neutral-400">
                      {formatDateTime(note.created_at)}
                    </span>
                  </div>

                  <div>
                    <h3 className="text-base font-bold text-[#141413] dark:text-white">{note.title}</h3>
                    <p className="text-xs text-[#57544D] dark:text-neutral-300 mt-1 leading-relaxed">
                      {note.extracted_summary}
                    </p>
                  </div>

                  <div className="p-3 rounded-xl bg-[#F5F4EF] dark:bg-[#1A1A1A] border border-[#E6E3DA] dark:border-[#2A2A2A] space-y-1">
                    <p className="text-[11px] font-semibold text-[#141413] dark:text-white">Key Business Context</p>
                    <p className="text-xs text-[#57544D] dark:text-neutral-300">{note.key_context}</p>
                  </div>

                  {note.extracted_entities.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {note.extracted_entities.map((ent, idx) => (
                        <span
                          key={`${note.id}-ent-${idx}`}
                          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] bg-[#EFEDE6] dark:bg-[#1F1F1F] border border-[#E6E3DA] dark:border-[#303030] text-[#141413] dark:text-neutral-200"
                        >
                          <span className="text-[#78746B] dark:text-neutral-400">{ent.type}:</span>
                          <span className="font-medium">{ent.value}</span>
                        </span>
                      ))}
                    </div>
                  )}

                  <blockquote className="text-xs italic text-[#78746B] dark:text-neutral-400 border-l-2 border-[#D4CFC2] dark:border-[#3A3A3A] pl-3">
                    &ldquo;{note.transcript}&rdquo;
                  </blockquote>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#E6E3DA] dark:border-[#262626]">
                  <span className="text-[11px] text-[#78746B] dark:text-neutral-500">
                    Recorded by {note.recorded_by}
                  </span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => onQuickAsk(`What do our records and notes say about ${note.title}?`)}
                      className="text-xs font-medium text-[#141413] dark:text-neutral-200 hover:underline inline-flex items-center gap-1"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      Ask NeXus
                    </button>
                    {note.source_document_id && (
                      <button
                        type="button"
                        onClick={() => onOpenDocument(note.source_document_id!)}
                        className="echo-pill-dark px-3 py-1 text-[11px] font-medium inline-flex items-center gap-1"
                      >
                        Open source
                        <ExternalLink className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
