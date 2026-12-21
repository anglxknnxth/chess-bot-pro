// Hardware-aware engine defaults. Conservative: never all cores, never a huge hash.
export interface Hardware {
  cores: number;
  memoryGb: number | null; // navigator.deviceMemory (Chrome/Edge only, capped at 8 by the browser)
  mobile: boolean;
  threads: number;
  hash: number; // MB
}

export function detectHardware(): Hardware {
  const nav = (typeof navigator !== 'undefined' ? navigator : {}) as Navigator & { deviceMemory?: number };
  const cores = nav.hardwareConcurrency || 2;
  const memoryGb = typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null;
  const ua = nav.userAgent || '';
  const coarse = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (coarse && typeof innerWidth !== 'undefined' && innerWidth < 900);
  // Half the cores: leaves room for the page itself, the helper engine and the browser (no UI lag).
  const threads = mobile ? Math.max(1, Math.min(2, Math.floor(cores / 2))) : Math.max(1, Math.min(8, Math.floor(cores / 2)));
  let hash = 64;
  if (mobile) hash = memoryGb !== null && memoryGb >= 4 ? 32 : 16;
  else if (memoryGb === null) hash = 128;
  else hash = memoryGb >= 8 ? 256 : memoryGb >= 4 ? 128 : 64;
  return { cores, memoryGb, mobile, threads, hash };
}
