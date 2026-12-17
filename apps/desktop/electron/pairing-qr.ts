import QRCode from "qrcode";

export function pairingQrDataUrl(text: string): Promise<string> {
  return QRCode.toDataURL(text, {
    errorCorrectionLevel: "M",
    margin: 4,
    width: 280,
    color: { dark: "#0f172a", light: "#ffffff" },
  });
}
