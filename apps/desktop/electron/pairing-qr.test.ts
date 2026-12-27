import assert from "node:assert/strict";
import { test } from "node:test";

import { pairingQrDataUrl } from "./pairing-qr.js";

test("encodes pairing text as a PNG data URL", async () => {
  const dataUrl = await pairingQrDataUrl("sample-pairing-token");

  assert.match(dataUrl, /^data:image\/png;base64,iVBORw0KGgo/);
});
