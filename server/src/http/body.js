export class BodyLimitError extends Error {}

export function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      if (size > limit) return;
      size += chunk.length;
      if (size > limit) {
        reject(new BodyLimitError());
        chunks.length = 0;
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (size <= limit) resolve(Buffer.concat(chunks, size));
    });
    req.on("error", reject);
  });
}
