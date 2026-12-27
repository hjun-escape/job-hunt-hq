import { expect } from "vitest";

/**
 * The milliseconds that this thread has worked. On a busy computer it often waits, and that time does not count. Nor
 * does the work of Node's own threads, which can take twice as long there. Node before 23.9 counts them all.
 */
function worked() {
  const { threadCpuUsage = process.cpuUsage } = process as { threadCpuUsage?: () => NodeJS.CpuUsage };
  const { user, system } = threadCpuUsage.call(process);
  return (user + system) / 1_000;
}

/**
 * Work in proportion takes about 5 times as long for 5 MB as for 1 MB, and a loop within a loop 25 times. A limit in
 * milliseconds would say more about the computer than about the code. The only one here is wide, against a hang: 5
 * seconds for 5 MB.
 * @param prepare makes everything for that many megabytes, and gives back what is to be timed
 */
export function expectProportion(prepare: (megabytes: number) => () => unknown) {
  const timeOf = (megabytes: number) => {
    const run = prepare(megabytes);
    const before = worked();
    run();
    const time = worked() - before;
    expect(time).toBeLessThan(megabytes * 1_000);
    return time;
  };
  const small = Math.min(timeOf(1), timeOf(1), timeOf(1));
  // Below 5 milliseconds chance counts for more than the text.
  const most = 12 * Math.max(small, 5);
  // The best of three as well. When one is good enough, the others would change nothing.
  let large = timeOf(5);
  for (let left = 2; left > 0 && large >= most; left--) large = Math.min(large, timeOf(5));
  expect(large).toBeLessThan(most);
}
