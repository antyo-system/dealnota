import type { Clock } from "../src/domain/nota-engine";

export function createFakeClock(start = 0): Clock & { advance(ms: number): void } {
  let now = start;
  return {
    now() {
      return now;
    },
    advance(ms: number) {
      now += ms;
    },
  };
}
