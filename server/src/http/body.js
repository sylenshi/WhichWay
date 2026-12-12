export class BodyLimitError extends Error {}
export class BodyTimeoutError extends Error {}

const idleMsDefault = 60_000;
const closeFallbackMs = 1_000;

export function readBody(req, limit, idleMs = idleMsDefault) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let settled = false;
    let idle;

    const settle = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(idle);
      if (!error) {
        resolve(value);
        return;
      }
      chunks.length = 0;
      req.pause();
      const fallback = setTimeout(() => {
        if (!req.destroyed) req.destroy();
      }, closeFallbackMs);
      fallback.unref?.();
      error.close = () => {
        clearTimeout(fallback);
        if (!req.destroyed) req.destroy();
      };
      reject(error);
    };

    const armIdle = () => {
      clearTimeout(idle);
      idle = setTimeout(() => settle(new BodyTimeoutError()), idleMs);
      idle.unref?.();
    };

    armIdle();
    req.on("data", (chunk) => {
      if (settled) return;
      armIdle();
      size += chunk.length;
      if (size > limit) {
        settle(new BodyLimitError());
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!settled && size <= limit) settle(null, Buffer.concat(chunks, size));
    });
    req.on("error", (error) => settle(error));
  });
}
