import React, { useState } from 'react';
import { Sparkles, AlertCircle } from 'lucide-react';
import { parsePixelInput } from '../../services/pixelService';

export type PixelPlatform = 'facebook' | 'google' | 'tiktok' | 'pinterest';

interface PixelCodeInputProps {
  platform: PixelPlatform;
  value: string;
  onChange: (nextValue: string) => void;
  placeholder?: string;
  focusBorderClass?: string;
  rows?: number;
  className?: string;
}

/**
 * Paste-safe Pixel ID / Full <script> Code input.
 * Uses a <textarea> + explicit clipboardData.getData('text') handling so multi-line
 * Meta, Google, TikTok, and Pinterest scripts are NEVER truncated or deleted on paste.
 */
export const PixelCodeInput: React.FC<PixelCodeInputProps> = ({
  platform,
  value,
  onChange,
  placeholder,
  focusBorderClass = 'focus:border-[#F5A623]',
  rows = 1,
  className = '',
}) => {
  const [statusNote, setStatusNote] = useState<{
    type: 'extracted' | 'warning';
    text: string;
  } | null>(null);

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const pasted = e.clipboardData?.getData('text');
    if (!pasted) return;

    const parsed = parsePixelInput(platform, pasted);

    if (parsed.foundId && parsed.wasExtractedFromCode) {
      e.preventDefault();
      onChange(parsed.extractedId);
      setStatusNote({
        type: 'extracted',
        text: `Extracted Pixel ID from script: ${parsed.extractedId}`,
      });
      return;
    }

    if (parsed.foundId && !parsed.wasExtractedFromCode) {
      e.preventDefault();
      onChange(parsed.extractedId);
      setStatusNote(null);
      return;
    }

    // If user pasted a script snippet where no standard ID could be detected,
    // KEEP their full pasted code instead of deleting it, and show a helpful tip.
    e.preventDefault();
    const cleanedRaw = pasted.trim();
    onChange(cleanedRaw);
    if (cleanedRaw.includes('<script') || cleanedRaw.includes('<!--') || cleanedRaw.includes('\n')) {
      setStatusNote({
        type: 'warning',
        text: 'Pasted code kept — no standard ID was auto-detected. Make sure your Pixel ID is included in the code or paste just the Pixel ID.',
      });
    } else {
      setStatusNote(null);
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const raw = e.target.value;

    // Handle mobile/iOS pastes that sometimes fire onChange instead of onPaste
    if (raw.length > 24 && (raw.includes('<script') || raw.includes('fbq(') || raw.includes('gtag(') || raw.includes('ttq.') || raw.includes('pintrk(') || raw.includes('\n'))) {
      const parsed = parsePixelInput(platform, raw);
      if (parsed.foundId && parsed.wasExtractedFromCode) {
        onChange(parsed.extractedId);
        setStatusNote({
          type: 'extracted',
          text: `Extracted Pixel ID from script: ${parsed.extractedId}`,
        });
        return;
      }
    }

    if (!raw.trim()) {
      setStatusNote(null);
    }
    onChange(raw);
  };

  return (
    <div className="space-y-1">
      <textarea
        rows={rows}
        spellCheck={false}
        autoComplete="off"
        placeholder={placeholder}
        value={value}
        onPaste={handlePaste}
        onChange={handleChange}
        className={`w-full text-xs bg-white border border-gray-300 rounded-xl px-3 py-2 font-mono text-gray-900 focus:outline-none resize-y leading-snug ${focusBorderClass} ${className}`}
      />
      {statusNote?.type === 'extracted' && (
        <p className="text-[11px] font-bold text-emerald-700 flex items-center gap-1">
          <Sparkles className="w-3 h-3 shrink-0" />
          <span className="truncate">{statusNote.text}</span>
        </p>
      )}
      {statusNote?.type === 'warning' && (
        <p className="text-[11px] font-semibold text-amber-800 flex items-start gap-1">
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600" />
          <span>{statusNote.text}</span>
        </p>
      )}
    </div>
  );
};
