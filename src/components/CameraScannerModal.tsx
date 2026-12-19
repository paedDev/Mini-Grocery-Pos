import { useEffect, useId, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { Camera, X, AlertCircle } from 'lucide-react';

interface CameraScannerModalProps {
  open: boolean;
  onClose: () => void;
  onDetected: (barcode: string) => void;
  title?: string;
}

export function CameraScannerModal({
  open,
  onClose,
  onDetected,
  title = 'Scan Barcode with Camera',
}: CameraScannerModalProps) {
  const readerId = useId().replace(/:/g, '');
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;

    let cancelled = false;
    let scanner: Html5Qrcode | null = null;
    let fired = false;

    async function startCamera() {
      setError(null);
      setStarting(true);
      try {
        scanner = new Html5Qrcode(readerId, {
          verbose: false,
          formatsToSupport: [
            Html5QrcodeSupportedFormats.EAN_13,
            Html5QrcodeSupportedFormats.EAN_8,
            Html5QrcodeSupportedFormats.UPC_A,
            Html5QrcodeSupportedFormats.UPC_E,
            Html5QrcodeSupportedFormats.CODE_128,
            Html5QrcodeSupportedFormats.CODE_39,
            Html5QrcodeSupportedFormats.QR_CODE,
          ],
        });

        await scanner.start(
          { facingMode: 'environment' },
          {
            fps: 10,
            qrbox: { width: 260, height: 150 },
          },
          (decodedText) => {
            if (fired || cancelled) return;
            fired = true;
            const code = decodedText.trim();
            if (code) {
              onDetectedRef.current(code);
              onCloseRef.current();
            }
          },
          () => {
            // ignore continuous frame decode misses
          }
        );
      } catch (err) {
        if (!cancelled) {
          const msg =
            err instanceof Error
              ? err.message
              : 'Could not start camera. Check browser permissions or use a USB barcode scanner.';
          setError(msg);
        }
      } finally {
        if (!cancelled) setStarting(false);
      }
    }

    startCamera();

    return () => {
      cancelled = true;
      if (scanner) {
        scanner
          .stop()
          .then(() => scanner?.clear())
          .catch(() => {
            try {
              scanner?.clear();
            } catch {
              // ignore
            }
          });
      }
    };
  }, [open, readerId]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
      <div className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2 font-semibold text-slate-900">
            <Camera className="h-5 w-5 text-emerald-600" />
            <span>{title}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5">
          {error ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
              <div className="mb-1 flex items-center gap-2 font-semibold">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>Camera unavailable</span>
              </div>
              <p className="text-xs leading-relaxed text-rose-600">{error}</p>
              <p className="mt-2 text-xs text-slate-600">
                Tip: Camera scanning works on <code>http://localhost:3001</code>. You can also plug in any USB/Bluetooth barcode scanner or type the barcode directly.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="relative overflow-hidden rounded-xl bg-slate-950">
                <div id={readerId} className="min-h-[260px] w-full" />
                {starting && (
                  <div className="absolute inset-0 flex items-center justify-center bg-slate-950/70 text-sm text-white">
                    Starting camera...
                  </div>
                )}
              </div>
              <p className="text-center text-xs text-slate-500">
                Hold the item barcode steady inside the frame (supports EAN-13, UPC, Code-128, QR).
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
