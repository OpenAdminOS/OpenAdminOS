import QRCode from "qrcode";

export function pairingQrDataUrl(text: string, margin = 4): Promise<string> {
  return QRCode.toDataURL(text, {
    errorCorrectionLevel: "M",
    margin,
    width: 280,
    color: { dark: "#0f172a", light: "#ffffff" },
  });
}
