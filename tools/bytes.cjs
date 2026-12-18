'use strict';

/**
 * Bridge Node Buffer and the crypto input overload without copying bytes.
 * @param {unknown} source
 * @returns {Uint8Array}
 */
function byteView(source) {
  if (!ArrayBuffer.isView(source)) throw new TypeError('Expected a binary buffer view');
  return new Uint8Array(source.buffer, source.byteOffset, source.byteLength);
}

module.exports = { byteView };
