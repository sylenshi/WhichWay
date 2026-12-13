import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import yauzl from "yauzl";
import { zipFiles } from "./zip.js";

async function unzipEntries(buffer) {
  const archive = await yauzl.fromBufferPromise(buffer, { autoClose: false });
  const files = {};
  try {
    for await (const entry of archive.eachEntry()) {
      const stream = await archive.openReadStreamPromise(entry);
      const chunks = [];
      for await (const chunk of stream) chunks.push(chunk);
      files[entry.fileName] = Buffer.concat(chunks);
    }
  } finally {
    archive.close();
  }
  return files;
}

test("zipFiles packs deflate and stored entries that unzip back intact", async () => {
  const csv = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from("id,kind\r\n1,usage\r\n", "utf8")]);
  const random = randomBytes(4096);
  const zip = zipFiles([
    { name: "积分流水.csv", data: csv },
    { name: "notes/readme.txt", data: Buffer.from("hello whichway") },
    { name: "large.txt", data: Buffer.from("问径".repeat(2000), "utf8") },
    // 随机内容压不小时应回退为存储模式，解压端同样能读回。
    { name: "random.bin", data: random },
  ]);
  assert.deepEqual([...zip.subarray(0, 4)], [0x50, 0x4b, 0x03, 0x04]);
  const files = await unzipEntries(zip);
  assert.deepEqual(files["积分流水.csv"], csv);
  assert.equal(files["notes/readme.txt"].toString("utf8"), "hello whichway");
  assert.equal(files["large.txt"].toString("utf8"), "问径".repeat(2000));
  assert.deepEqual(files["random.bin"], random);
});
