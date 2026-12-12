// Cuts a vector tile down to what the story draws: only the layers the style uses, and
// no names in other languages (they are most of a low-zoom tile's weight).

function fields(buffer) {
  const found = [];
  let at = 0;
  const varint = () => {
    let value = 0n;
    for (let shift = 0n; ; shift += 7n) {
      const byte = buffer[at++];
      value |= BigInt(byte & 127) << shift;
      if (byte < 128) return value;
    }
  };
  while (at < buffer.length) {
    const start = at;
    const tag = Number(varint());
    const wire = tag & 7;
    let body = null;
    if (wire === 2) {
      const length = Number(varint());
      body = buffer.subarray(at, (at += length));
    } else if (wire === 0) varint();
    else at += wire === 5 ? 4 : 8;
    found.push({ number: tag >> 3, body, raw: buffer.subarray(start, at) });
  }
  return found;
}

function encode(value) {
  const bytes = [];
  for (let v = BigInt(value); ; v >>= 7n) {
    if (v < 128n) return Buffer.from([...bytes, Number(v)]);
    bytes.push(Number(v & 127n) | 128);
  }
}

const wrap = (number, body) => Buffer.concat([encode((number << 3) | 2), encode(body.length), body]);

function unpack(buffer) {
  const values = [];
  let value = 0;
  let shift = 0;
  for (const byte of buffer) {
    value += (byte & 127) * 2 ** shift;
    if (byte < 128) {
      values.push(value);
      value = shift = 0;
    } else shift += 7;
  }
  return values;
}

const foreign = (key) => /^name[:_]/.test(key) && !/^name([:_](latin|nonlatin|en|int))$/.test(key);

export function slimTile(tile, layers) {
  const out = [];
  for (const layer of fields(tile)) {
    if (layer.number !== 3) continue;
    const parts = fields(layer.body);
    const name = parts.find((p) => p.number === 1).body.toString();
    if (!layers.has(name)) continue;
    const keys = parts.filter((p) => p.number === 3).map((p) => p.body);
    const values = parts.filter((p) => p.number === 4).map((p) => p.body);
    const newKeys = new Map();
    const newValues = new Map();
    const index = (map, old) => map.get(old) ?? map.set(old, map.size).get(old);
    const features = parts
      .filter((p) => p.number === 2)
      .map((feature) =>
        wrap(
          2,
          Buffer.concat(
            fields(feature.body).map((field) => {
              if (field.number !== 2) return field.raw;
              const tags = unpack(field.body);
              const kept = [];
              for (let i = 0; i < tags.length; i += 2)
                if (!foreign(keys[tags[i]].toString())) kept.push(index(newKeys, tags[i]), index(newValues, tags[i + 1]));
              return wrap(2, Buffer.concat(kept.map(encode)));
            }),
          ),
        ),
      );
    out.push(
      wrap(
        3,
        Buffer.concat([
          ...parts.filter((p) => ![2, 3, 4].includes(p.number)).map((p) => p.raw),
          ...features,
          ...[...newKeys.keys()].map((old) => wrap(3, keys[old])),
          ...[...newValues.keys()].map((old) => wrap(4, values[old])),
        ]),
      ),
    );
  }
  return Buffer.concat(out);
}
