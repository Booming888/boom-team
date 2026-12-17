"use client";

import React, { useRef } from "react";

interface OtpSixBoxInputProps {
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  ariaLabel?: string;
}

const DIGITS_COUNT = 6;

export function OtpSixBoxInput({
  value,
  onChange,
  disabled = false,
  ariaLabel = "6-digit verification code",
}: OtpSixBoxInputProps) {
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const clean = value.replace(/\D/g, "").slice(0, DIGITS_COUNT);
  const chars = Array.from({ length: DIGITS_COUNT }, (_, idx) => clean[idx] || "");

  function focusBox(index: number) {
    const clamped = Math.max(0, Math.min(DIGITS_COUNT - 1, index));
    inputRefs.current[clamped]?.focus();
    inputRefs.current[clamped]?.select();
  }

  function commitDigits(nextChars: string[], focusIndex?: number) {
    const joined = nextChars.join("").replace(/\D/g, "").slice(0, DIGITS_COUNT);
    onChange(joined);
    if (focusIndex !== undefined) {
      focusBox(focusIndex);
    }
  }

  function handleChange(index: number, raw: string) {
    const digitsOnly = raw.replace(/\D/g, "");
    if (!digitsOnly) {
      const next = [...chars];
      next[index] = "";
      commitDigits(next);
      return;
    }

    if (digitsOnly.length > 1) {
      // Multi-digit input (autofill or mobile SMS paste)
      const next = [...chars];
      let cursor = index;
      for (const ch of digitsOnly) {
        if (cursor >= DIGITS_COUNT) break;
        next[cursor] = ch;
        cursor += 1;
      }
      commitDigits(next, Math.min(DIGITS_COUNT - 1, cursor));
      return;
    }

    const next = [...chars];
    next[index] = digitsOnly;
    commitDigits(next, index < DIGITS_COUNT - 1 ? index + 1 : index);
  }

  function handleKeyDown(index: number, e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Backspace") {
      if (chars[index]) {
        const next = [...chars];
        next[index] = "";
        commitDigits(next);
      } else if (index > 0) {
        e.preventDefault();
        const next = [...chars];
        next[index - 1] = "";
        commitDigits(next, index - 1);
      }
    } else if (e.key === "ArrowLeft" && index > 0) {
      e.preventDefault();
      focusBox(index - 1);
    } else if (e.key === "ArrowRight" && index < DIGITS_COUNT - 1) {
      e.preventDefault();
      focusBox(index + 1);
    }
  }

  function handlePaste(e: React.ClipboardEvent<HTMLInputElement>) {
    const pasted = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, DIGITS_COUNT);
    if (!pasted) return;
    e.preventDefault();
    const next = Array.from({ length: DIGITS_COUNT }, (_, idx) => pasted[idx] || "");
    commitDigits(next, Math.min(DIGITS_COUNT - 1, pasted.length));
  }

  return (
    <div
      className="grid grid-cols-6 gap-2"
      role="group"
      aria-label={ariaLabel}
      data-testid="otp-six-box"
    >
      {chars.map((digit, idx) => (
        <input
          key={idx}
          ref={(el) => {
            inputRefs.current[idx] = el;
          }}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          enterKeyHint={idx === DIGITS_COUNT - 1 ? "done" : "next"}
          autoComplete={idx === 0 ? "one-time-code" : "off"}
          maxLength={DIGITS_COUNT}
          disabled={disabled}
          value={digit}
          data-testid={`otp-box-${idx}`}
          aria-label={`Digit ${idx + 1} of ${DIGITS_COUNT}`}
          onChange={(e) => handleChange(idx, e.target.value)}
          onKeyDown={(e) => handleKeyDown(idx, e)}
          onPaste={handlePaste}
          onFocus={(e) => e.currentTarget.select()}
          className={`w-full min-w-[44px] min-h-[52px] text-center text-lg sm:text-xl font-mono font-black tabular-nums rounded-xl border transition-all outline-none ${
            digit
              ? "border-[#FF6600] bg-[#FFF8F3] text-[#09090B]"
              : "border-[#E5E7EB] bg-[#F8F9FC] text-[#09090B]"
          } focus:border-[#FF6600] focus:bg-white focus:ring-2 focus:ring-[#FF6600]/20 disabled:opacity-50`}
        />
      ))}
    </div>
  );
}
