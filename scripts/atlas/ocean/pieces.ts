/** Calls `visit` with the pixels of each connected piece of `marked`. The list is reused: don't keep it. */
export function eachPiece(
  marked: Uint8Array,
  width: number,
  height: number,
  visit: (piece: Int32Array) => void,
): void {
  const n = width * height;
  const done = new Uint8Array(n);
  const queue = new Int32Array(n);
  let size = 0;
  const add = (i: number) => {
    if (!marked[i] || done[i]) return;
    done[i] = 1;
    queue[size++] = i;
  };
  for (let start = 0; start < n; start++) {
    if (!marked[start] || done[start]) continue;
    size = 0;
    add(start);
    for (let q = 0; q < size; q++) {
      const i = queue[q];
      const x = i % width;
      if (x > 0) add(i - 1);
      if (x < width - 1) add(i + 1);
      if (i >= width) add(i - width);
      if (i < n - width) add(i + width);
    }
    visit(queue.subarray(0, size));
  }
}
