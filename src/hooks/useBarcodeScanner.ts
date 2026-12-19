import { useEffect, useRef } from 'react';

interface UseBarcodeScannerOptions {
  enabled?: boolean;
  minLength?: number;
  maxIntervalMs?: number;
  onScan: (barcode: string) => void;
}

/**
 * Global keyboard-wedge listener for USB / Bluetooth HID barcode scanners.
 * Detects rapid bursts of printable keystrokes terminated by Enter without
 * disrupting normal human typing inside focused form inputs.
 */
export function useBarcodeScanner({
  enabled = true,
  minLength = 4,
  maxIntervalMs = 65,
  onScan,
}: UseBarcodeScannerOptions) {
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  useEffect(() => {
    if (!enabled) return;

    let buffer = '';
    let lastKeyTime = 0;

    function handleKeyDown(e: KeyboardEvent) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      const isTextInput =
        tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable;

      // Let regular form inputs work normally (the dedicated barcode search box handles Enter directly)
      if (isTextInput) {
        buffer = '';
        return;
      }

      const now = Date.now();

      if (e.key === 'Enter') {
        if (buffer.length >= minLength && now - lastKeyTime <= maxIntervalMs * 2) {
          e.preventDefault();
          const scanned = buffer.trim();
          buffer = '';
          if (scanned.length >= minLength) {
            onScanRef.current(scanned);
          }
        } else {
          buffer = '';
        }
        return;
      }

      if (e.key.length === 1) {
        if (now - lastKeyTime > maxIntervalMs) {
          buffer = e.key;
        } else {
          buffer += e.key;
        }
        lastKeyTime = now;
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [enabled, minLength, maxIntervalMs]);
}
