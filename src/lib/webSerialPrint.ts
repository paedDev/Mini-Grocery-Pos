import { isAndroidDevice } from './escpos';

interface SerialPortLike {
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
  open(options: {
    baudRate: number;
    dataBits?: number;
    stopBits?: number;
    parity?: 'none' | 'even' | 'odd';
    flowControl?: 'none' | 'hardware';
  }): Promise<void>;
  close(): Promise<void>;
}

interface SerialNavigatorLike {
  getPorts(): Promise<SerialPortLike[]>;
  requestPort(): Promise<SerialPortLike>;
}

function getSerialApi(): SerialNavigatorLike | null {
  if (typeof navigator === 'undefined') return null;
  const nav = navigator as Navigator & { serial?: SerialNavigatorLike };
  return nav.serial ?? null;
}

export function isWebSerialSupported(): boolean {
  return !isAndroidDevice() && getSerialApi() !== null;
}

export async function hasRememberedSerialPort(): Promise<boolean> {
  const serial = getSerialApi();
  if (!serial) return false;
  try {
    const ports = await serial.getPorts();
    return ports.length > 0;
  } catch {
    return false;
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Sends raw ESC/POS bytes straight to a Bluetooth SPP / USB thermal printer COM port
 * (e.g. POS58D on COM5), completely bypassing Windows XP-58 raster driver gaps.
 */
export async function printEscPosViaWebSerial(
  bytes: Uint8Array,
  forceSelectPort = false
): Promise<void> {
  const serial = getSerialApi();
  if (!serial) {
    throw new Error('Direct COM printing requires Chrome or Edge on desktop.');
  }

  let port: SerialPortLike | undefined;
  if (!forceSelectPort) {
    const existing = await serial.getPorts();
    port = existing[0];
  }
  if (!port) {
    port = await serial.requestPort();
  }

  let openedHere = false;
  if (!port.writable) {
    try {
      await port.open({
        baudRate: 9600,
        dataBits: 8,
        stopBits: 1,
        parity: 'none',
        flowControl: 'none',
      });
      openedHere = true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/already open/i.test(msg)) {
        // Port already open, proceed
      } else {
        throw new Error(
          `Could not open printer COM port (${msg}). Make sure POS58D is powered on and not connected to your phone.`
        );
      }
    }
  }

  if (!port.writable) {
    throw new Error('Printer COM port is not writable.');
  }

  const writer = port.writable.getWriter();
  try {
    // Write in small chunks so Bluetooth SPP COM5 buffer never overflows
    const chunkSize = 128;
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
      const slice = bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length));
      await writer.write(slice);
      if (offset + chunkSize < bytes.length) {
        await delay(20);
      }
    }
    // Give Bluetooth SPP time to flush remaining bytes before closing COM port
    await delay(200);
  } finally {
    try {
      writer.releaseLock();
    } catch {
      // ignore
    }
    if (openedHere) {
      try {
        await port.close();
      } catch {
        // ignore
      }
    }
  }
}
