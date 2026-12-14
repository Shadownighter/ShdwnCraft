import test from "node:test";
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { extractWorldSeed } from "../src/nbt";

function strBytes(s: string): Buffer {
  const b = Buffer.from(s, "utf8");
  const len = Buffer.alloc(2);
  len.writeUInt16BE(b.length, 0);
  return Buffer.concat([len, b]);
}

function tagLong(name: string, value: bigint): Buffer {
  const val = Buffer.alloc(8);
  val.writeBigInt64BE(value, 0);
  return Buffer.concat([Buffer.from([4]), strBytes(name), val]);
}

function tagCompound(name: string, children: Buffer[]): Buffer {
  return Buffer.concat([
    Buffer.from([10]),
    strBytes(name),
    ...children,
    Buffer.from([0]),
  ]);
}

test("NBT-парсер извлекает 64-битный ключ мира (WorldGenSettings.seed и RandomSeed)", () => {
  const seedModern = -8421094812039481234n;
  const modernNbt = gzipSync(
    tagCompound("", [
      tagCompound("Data", [
        tagCompound("WorldGenSettings", [tagLong("seed", seedModern)]),
      ]),
    ]),
  );
  assert.equal(extractWorldSeed(modernNbt), seedModern.toString());

  const seedLegacy = 12345678901234567n;
  const legacyNbt = gzipSync(
    tagCompound("", [tagCompound("Data", [tagLong("RandomSeed", seedLegacy)])]),
  );
  assert.equal(extractWorldSeed(legacyNbt), seedLegacy.toString());

  assert.equal(extractWorldSeed(Buffer.from("invalid-nbt")), null);
});
